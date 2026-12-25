using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using GlassDock.Models;
using GlassDock.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

namespace GlassDock;

public partial class MainWindow : Window
{
    private const string AutoStartRegistryKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string AutoStartAppName = "GlassDock";

    private readonly bool _isDev;
    private readonly string _rootDir;
    private readonly string _webDir;
    private readonly string _dataDir;
    private readonly string _assetsDir;
    private readonly string _iconsDir;
    private readonly string _configPath;

    private DockConfig _config = new();
    private IntPtr _hwnd = IntPtr.Zero;
    private double _dpiX = 1.0;
    private double _dpiY = 1.0;
    private int _screenWidthPx;
    private int _screenHeightPx;
    private int _winLeftPx;
    private int _winTopPx;
    private int _winWidthPx;
    private int _winHeightPx;

    private List<InteractiveRect> _interactiveRects = new();
    private bool _hasOpenOverlay = false;
    private bool _isDialogOpen = false;
    private bool _wasMouseDown = false;
    private bool _edgeTriggered = false;
    private string? _wallpaperUrl;

    private DispatcherTimer? _hitTestTimer;
    private WinForms.NotifyIcon? _trayIcon;
    private bool _reallyExit = false;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    public MainWindow(bool isDev)
    {
        _isDev = isDev;

        // Portable resolution: prefer sibling web/ for UI assets, but keep data/ at workspace root during dev/upgrades
        string exeDir = AppContext.BaseDirectory;
        _rootDir = ResolveDataRoot(exeDir);
        _webDir = ResolveWebDir(exeDir, _rootDir);
        _dataDir = Path.Combine(_rootDir, "data");
        _assetsDir = Path.Combine(_dataDir, "assets");
        _iconsDir = Path.Combine(_assetsDir, "icons");
        _configPath = Path.Combine(_dataDir, "config.json");

        Directory.CreateDirectory(_iconsDir);
        _config = ConfigStore.LoadOrCreate(_configPath, _iconsDir);

        InitializeComponent();
        SetupTrayIcon();
    }

    private static string ResolveDataRoot(string exeDir)
    {
        var dir = new DirectoryInfo(exeDir);
        for (int i = 0; i < 6 && dir != null; i++)
        {
            if (Directory.Exists(Path.Combine(dir.FullName, "ui")) &&
                Directory.Exists(Path.Combine(dir.FullName, "host")))
            {
                return dir.FullName;
            }
            dir = dir.Parent;
        }
        return exeDir;
    }

    private static string ResolveWebDir(string exeDir, string dataRoot)
    {
        string siblingWeb = Path.Combine(exeDir, "web");
        if (File.Exists(Path.Combine(siblingWeb, "index.html")))
            return siblingWeb;

        string distWeb = Path.Combine(dataRoot, "ui", "dist");
        if (File.Exists(Path.Combine(distWeb, "index.html")))
            return distWeb;

        return siblingWeb;
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        _hwnd = new WindowInteropHelper(this).Handle;
        Win32Interop.SetToolWindow(_hwnd);
        Win32Interop.SetWindowDisplayAffinity(_hwnd, Win32Interop.WDA_EXCLUDEFROMCAPTURE);

        PositionWindowOnPrimaryScreen();
        RefreshWallpaperAsset();

        SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
        SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;

        await InitializeWebViewAsync();
        StartHitTestLoop();
    }

    private void PositionWindowOnPrimaryScreen()
    {
        var dpi = VisualTreeHelper.GetDpi(this);
        _dpiX = dpi.DpiScaleX;
        _dpiY = dpi.DpiScaleY;

        var screen = WinForms.Screen.PrimaryScreen!;
        var bounds = screen.Bounds;
        var workArea = screen.WorkingArea;

        _screenWidthPx = bounds.Width;
        _screenHeightPx = bounds.Height;

        double targetHeightDip = Math.Min(640, (workArea.Height / _dpiY) * 0.78);
        double workWidthDip = workArea.Width / _dpiX;
        double workLeftDip = workArea.Left / _dpiX;
        double workBottomDip = workArea.Bottom / _dpiY;

        Left = workLeftDip;
        Width = workWidthDip;
        Height = targetHeightDip;
        Top = workBottomDip - Height;

        _winLeftPx = (int)Math.Round(Left * _dpiX);
        _winTopPx = (int)Math.Round(Top * _dpiY);
        _winWidthPx = (int)Math.Round(Width * _dpiX);
        _winHeightPx = (int)Math.Round(Height * _dpiY);
    }

    private void RefreshWallpaperAsset()
    {
        _wallpaperUrl = WallpaperService.PrepareWallpaperAsset(_assetsDir, _screenWidthPx, _screenHeightPx);
    }

    private async Task InitializeWebViewAsync()
    {
        string userDataFolder = Path.Combine(_dataDir, "webview2-cache");
        var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
        await WebView.EnsureCoreWebView2Async(env);

        WebView.DefaultBackgroundColor = System.Drawing.Color.Transparent;

        var core = WebView.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = _isDev;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = _isDev;

        core.NavigationStarting += (_, navArgs) =>
        {
            if (navArgs.Uri.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
            {
                navArgs.Cancel = true;
            }
        };

        core.SetVirtualHostNameToFolderMapping(
            "glassdock.assets",
            _assetsDir,
            CoreWebView2HostResourceAccessKind.Allow);

        core.WebMessageReceived += Core_WebMessageReceived;

        if (_isDev)
        {
            core.Navigate("http://localhost:5173");
        }
        else
        {
            if (File.Exists(Path.Combine(_webDir, "index.html")))
            {
                core.SetVirtualHostNameToFolderMapping(
                    "glassdock.app",
                    _webDir,
                    CoreWebView2HostResourceAccessKind.Allow);
                core.Navigate("https://glassdock.app/index.html");
            }
            else
            {
                core.Navigate("http://localhost:5173");
            }
        }
    }

    private void Core_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            string raw = e.TryGetWebMessageAsString();
            if (string.IsNullOrWhiteSpace(raw)) return;

            var node = JsonNode.Parse(raw);
            if (node == null) return;

            string? type = node["type"]?.GetValue<string>();
            string? reqId = node["id"]?.GetValue<string>();

            switch (type)
            {
                case "getInitState":
                    SendResponse(reqId, new
                    {
                        config = _config,
                        wallpaperUrl = _wallpaperUrl,
                        viewport = GetViewportMetrics(),
                        autoStart = IsAutoStartEnabled()
                    });
                    break;

                case "saveConfig":
                    var cfgNode = node["payload"];
                    if (cfgNode != null)
                    {
                        var updated = cfgNode.Deserialize<DockConfig>(JsonOpts);
                        if (updated != null)
                        {
                            _config = updated;
                            ConfigStore.Save(_configPath, _config);
                            SendResponse(reqId, new { ok = true });
                        }
                    }
                    break;

                case "setInteractiveRects":
                    var rectsNode = node["payload"]?["rects"];
                    _hasOpenOverlay = node["payload"]?["hasOpenOverlay"]?.GetValue<bool>() ?? false;
                    if (rectsNode != null)
                    {
                        var parsed = rectsNode.Deserialize<List<InteractiveRect>>(JsonOpts);
                        if (parsed != null) _interactiveRects = parsed;
                    }
                    break;

                case "launch":
                    string? launchPath = node["payload"]?["path"]?.GetValue<string>();
                    bool launched = ShellHelper.LaunchItem(launchPath ?? "");
                    SendResponse(reqId, new { ok = launched });
                    break;

                case "openLocation":
                    string? locPath = node["payload"]?["path"]?.GetValue<string>();
                    ShellHelper.OpenInExplorer(locPath ?? "");
                    SendResponse(reqId, new { ok = true });
                    break;

                case "pickFiles":
                    var pickedFiles = PickFilesWithDialog(false);
                    SendResponse(reqId, new { items = BuildAppItems(pickedFiles) });
                    break;

                case "pickFolder":
                    var pickedFolder = PickFolderWithDialog();
                    SendResponse(reqId, new { items = pickedFolder != null ? BuildAppItems(new[] { pickedFolder }) : new List<DockAppItem>() });
                    break;

                case "dropFiles":
                    var droppedPaths = new List<string>();
                    if (e.AdditionalObjects != null)
                    {
                        foreach (var obj in e.AdditionalObjects)
                        {
                            if (obj is CoreWebView2File fileObj && !string.IsNullOrWhiteSpace(fileObj.Path))
                            {
                                droppedPaths.Add(fileObj.Path);
                            }
                        }
                    }
                    string? targetGroupId = node["payload"]?["targetGroupId"]?.GetValue<string>();
                    var builtItems = BuildAppItems(droppedPaths);
                    SendEvent("filesDropped", new { targetGroupId, items = builtItems });
                    if (reqId != null) SendResponse(reqId, new { items = builtItems });
                    break;

                case "scanShortcuts":
                    Task.Run(() =>
                    {
                        var scanned = ShellHelper.ScanSystemShortcuts(_iconsDir);
                        Dispatcher.Invoke(() => SendResponse(reqId, new { shortcuts = scanned }));
                    });
                    break;

                case "refreshBackdrop":
                    string mode = node["payload"]?["mode"]?.GetValue<string>() ?? "wallpaper";
                    if (mode == "live")
                    {
                        string? liveUrl = WallpaperService.CaptureRegionAsset(_assetsDir, _winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);
                        SendResponse(reqId, new { backdropUrl = liveUrl, mode = "live", viewport = GetViewportMetrics() });
                    }
                    else
                    {
                        RefreshWallpaperAsset();
                        SendResponse(reqId, new { backdropUrl = _wallpaperUrl, mode = "wallpaper", viewport = GetViewportMetrics() });
                    }
                    break;

                case "setAutoStart":
                    bool enable = node["payload"]?["enabled"]?.GetValue<bool>() ?? false;
                    SetAutoStart(enable);
                    SendResponse(reqId, new { enabled = IsAutoStartEnabled() });
                    break;

                case "openDataFolder":
                    ShellHelper.OpenInExplorer(_dataDir);
                    SendResponse(reqId, new { ok = true });
                    break;

                case "exitApp":
                    _reallyExit = true;
                    Close();
                    System.Windows.Application.Current.Shutdown();
                    break;
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"WebMessage error: {ex.Message}");
        }
    }

    private List<DockAppItem> BuildAppItems(IEnumerable<string> paths)
    {
        var list = new List<DockAppItem>();
        foreach (var rawPath in paths)
        {
            if (string.IsNullOrWhiteSpace(rawPath)) continue;
            if (!File.Exists(rawPath) && !Directory.Exists(rawPath)) continue;

            string name = ShellHelper.GetDisplayName(rawPath);
            string iconUrl = IconExtractor.ExtractIconToCache(rawPath, _iconsDir, 256) ?? "";
            list.Add(new DockAppItem
            {
                Id = Guid.NewGuid().ToString("N")[..10],
                Name = name,
                Path = rawPath,
                IconUrl = iconUrl
            });
        }
        return list;
    }

    private string[] PickFilesWithDialog(bool singleOnly)
    {
        _isDialogOpen = true;
        try
        {
            var dlg = new Microsoft.Win32.OpenFileDialog
            {
                Title = "选择要添加的程序或文件",
                Multiselect = !singleOnly,
                DereferenceLinks = false,
                Filter = "常用程序与快捷方式 (*.exe;*.lnk;*.bat;*.cmd;*.url)|*.exe;*.lnk;*.bat;*.cmd;*.url|所有文件 (*.*)|*.*"
            };
            return dlg.ShowDialog(this) == true ? dlg.FileNames : Array.Empty<string>();
        }
        finally
        {
            _isDialogOpen = false;
        }
    }

    private string? PickFolderWithDialog()
    {
        _isDialogOpen = true;
        try
        {
            using var dlg = new WinForms.FolderBrowserDialog
            {
                Description = "选择要添加到 GlassDock 的文件夹",
                UseDescriptionForTitle = true
            };
            return dlg.ShowDialog() == WinForms.DialogResult.OK ? dlg.SelectedPath : null;
        }
        finally
        {
            _isDialogOpen = false;
        }
    }

    private object GetViewportMetrics()
    {
        return new
        {
            screenWidth = _screenWidthPx / _dpiX,
            screenHeight = _screenHeightPx / _dpiY,
            winLeft = Left,
            winTop = Top,
            winWidth = Width,
            winHeight = Height,
            dpiScale = _dpiX
        };
    }

    private void SendResponse(string? reqId, object payload)
    {
        if (string.IsNullOrEmpty(reqId) || WebView.CoreWebView2 == null) return;
        string json = JsonSerializer.Serialize(new { type = "response", id = reqId, payload }, JsonOpts);
        WebView.CoreWebView2.PostWebMessageAsString(json);
    }

    private void SendEvent(string eventName, object payload)
    {
        if (WebView.CoreWebView2 == null) return;
        string json = JsonSerializer.Serialize(new { type = "event", name = eventName, payload }, JsonOpts);
        WebView.CoreWebView2.PostWebMessageAsString(json);
    }

    private void StartHitTestLoop()
    {
        _hitTestTimer = new DispatcherTimer(DispatcherPriority.Render)
        {
            Interval = TimeSpan.FromMilliseconds(16)
        };
        _hitTestTimer.Tick += (_, _) =>
        {
            if (_hwnd == IntPtr.Zero || !IsVisible) return;
            if (!Win32Interop.GetCursorPos(out var pt)) return;

            double dipX = (pt.X - _winLeftPx) / _dpiX;
            double dipY = (pt.Y - _winTopPx) / _dpiY;

            bool insideInteractive = false;
            foreach (var r in _interactiveRects)
            {
                if (dipX >= r.X && dipX <= r.X + r.Width &&
                    dipY >= r.Y && dipY <= r.Y + r.Height)
                {
                    insideInteractive = true;
                    break;
                }
            }

            // Bottom edge trigger for auto-hide
            int bottomEdgePx = _winTopPx + _winHeightPx;
            bool atBottomEdge = pt.Y >= bottomEdgePx - 5 && pt.Y <= _screenHeightPx;
            if (_config.Settings.AutoHide && atBottomEdge)
            {
                if (!_edgeTriggered)
                {
                    _edgeTriggered = true;
                    SendEvent("edgeHover", new { active = true });
                }
            }
            else if (_edgeTriggered && !insideInteractive && pt.Y < bottomEdgePx - 140)
            {
                _edgeTriggered = false;
                SendEvent("edgeHover", new { active = false });
            }

            // Click outside open drawer/search/menu -> collapse gracefully
            bool isMouseDown = Win32Interop.IsMouseButtonDown();
            if (!_isDialogOpen && _hasOpenOverlay && isMouseDown && !_wasMouseDown && !insideInteractive)
            {
                SendEvent("outsideClick", new { });
            }
            _wasMouseDown = isMouseDown;

            Win32Interop.SetClickThrough(_hwnd, !_isDialogOpen && !insideInteractive);
        };
        _hitTestTimer.Start();
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e)
    {
        Dispatcher.Invoke(() =>
        {
            PositionWindowOnPrimaryScreen();
            RefreshWallpaperAsset();
            SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
        });
    }

    private void OnUserPreferenceChanged(object sender, UserPreferenceChangedEventArgs e)
    {
        if (e.Category == UserPreferenceCategory.Desktop)
        {
            Dispatcher.Invoke(() =>
            {
                RefreshWallpaperAsset();
                SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
            });
        }
    }

    private void SetupTrayIcon()
    {
        var menu = new WinForms.ContextMenuStrip();

        var toggleShow = new WinForms.ToolStripMenuItem("显示 / 隐藏 GlassDock");
        toggleShow.Click += (_, _) => Dispatcher.Invoke(() =>
        {
            if (IsVisible) Hide();
            else { Show(); Topmost = true; }
        });

        var refreshBg = new WinForms.ToolStripMenuItem("刷新壁纸背景");
        refreshBg.Click += (_, _) => Dispatcher.Invoke(() =>
        {
            RefreshWallpaperAsset();
            SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
        });

        var openData = new WinForms.ToolStripMenuItem("打开配置目录 (data)");
        openData.Click += (_, _) => ShellHelper.OpenInExplorer(_dataDir);

        var autoStartItem = new WinForms.ToolStripMenuItem("开机自动启动")
        {
            CheckOnClick = true,
            Checked = IsAutoStartEnabled()
        };
        autoStartItem.Click += (_, _) => SetAutoStart(autoStartItem.Checked);

        var exitItem = new WinForms.ToolStripMenuItem("退出 GlassDock");
        exitItem.Click += (_, _) => Dispatcher.Invoke(() =>
        {
            _reallyExit = true;
            Close();
            System.Windows.Application.Current.Shutdown();
        });

        menu.Items.Add(toggleShow);
        menu.Items.Add(refreshBg);
        menu.Items.Add(openData);
        menu.Items.Add(new WinForms.ToolStripSeparator());
        menu.Items.Add(autoStartItem);
        menu.Items.Add(new WinForms.ToolStripSeparator());
        menu.Items.Add(exitItem);

        _trayIcon = new WinForms.NotifyIcon
        {
            Icon = SystemIcons.Application,
            Text = "GlassDock 液态玻璃桌面",
            Visible = true,
            ContextMenuStrip = menu
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(() =>
        {
            if (!IsVisible) Show();
            Topmost = true;
        });
    }

    private static bool IsAutoStartEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(AutoStartRegistryKey, false);
            return key?.GetValue(AutoStartAppName) is string s && !string.IsNullOrWhiteSpace(s);
        }
        catch { return false; }
    }

    private static void SetAutoStart(bool enabled)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(AutoStartRegistryKey, true);
            if (key == null) return;
            if (enabled)
            {
                string? exe = Environment.ProcessPath;
                if (!string.IsNullOrWhiteSpace(exe))
                    key.SetValue(AutoStartAppName, $"\"{exe}\"");
            }
            else
            {
                key.DeleteValue(AutoStartAppName, false);
            }
        }
        catch { }
    }

    private void MainWindow_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (!_reallyExit)
        {
            e.Cancel = true;
            Hide();
            return;
        }

        _hitTestTimer?.Stop();
        SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
        SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
        if (_trayIcon != null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
        }
    }
}
