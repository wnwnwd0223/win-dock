using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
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
    private const int HotkeySearchId = 9001;

    private readonly bool _isDev;
    private readonly string _rootDir;
    private readonly string _webDir;
    private readonly string _dataDir;
    private readonly string _assetsDir;
    private readonly string _iconsDir;
    private readonly string _configPath;
    private readonly uint _currentPid = (uint)Environment.ProcessId;
    private readonly SemaphoreSlim _liveCaptureGate = new(1, 1);

    private DockConfig _config = new();
    private IntPtr _hwnd = IntPtr.Zero;
    private double _dpiX = 1.0;
    private double _dpiY = 1.0;
    private int _screenWidthPx;
    private int _screenHeightPx;
    private int _workBottomPx;
    private int _winLeftPx;
    private int _winTopPx;
    private int _winWidthPx;
    private int _winHeightPx;

    private List<InteractiveRect> _interactiveRects = new();
    private bool _hasOpenOverlay = false;
    private bool _isDialogOpen = false;
    private bool _wasMouseDown = false;
    private bool _draggingInside = false;
    private bool _edgeTriggered = false;
    private bool _liveAffinityActive = false;
    private bool _isClickThrough = true;
    private long _clickThroughGraceUntil = 0;
    private int _lastCursorX = int.MinValue;
    private int _lastCursorY = int.MinValue;
    private int _idleTicks = 0;
    private int _wallpaperSeq = 0;
    private int _scanInFlight = 0;
    private string? _wallpaperUrl;
    private bool _isClosing = false;

    private DispatcherTimer? _hitTestTimer;
    private WinForms.NotifyIcon? _trayIcon;
    private WinForms.ContextMenuStrip? _trayMenu;
    private WinForms.ToolStripMenuItem? _trayAutoStartItem;
    private HwndSource? _hwndSource;
    private bool _hotkeyRegistered = false;
    private bool _reallyExit = false;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private sealed class Win32WindowOwner : WinForms.IWin32Window
    {
        public IntPtr Handle { get; }
        public Win32WindowOwner(IntPtr handle) => Handle = handle;
    }

    public MainWindow(bool isDev)
    {
        _isDev = isDev;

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

    public void ForceExitFromSystem()
    {
        _reallyExit = true;
        try { Close(); } catch { }
    }

    private static string ResolveDataRoot(string exeDir)
    {
        if (File.Exists(Path.Combine(exeDir, "portable.flag")))
            return exeDir;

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

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        _hwnd = new WindowInteropHelper(this).Handle;

        Win32Interop.SetToolWindow(_hwnd);
        SetClickThroughCached(true);
        SyncLiveDisplayAffinity(_config.Settings.BackdropMode == "live");

        _hwndSource = HwndSource.FromHwnd(_hwnd);
        _hwndSource?.AddHook(WndProc);
    }

    protected override void OnDpiChanged(DpiScale oldDpi, DpiScale newDpi)
    {
        base.OnDpiChanged(oldDpi, newDpi);
        PositionWindowOnPrimaryScreen(newDpi);
        Dispatcher.BeginInvoke(DispatcherPriority.Loaded, () =>
        {
            if (_isClosing) return;
            UpdateActualWindowPixelRect();
            RefreshWallpaperAssetAsync(pushEvent: true);
        });
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        PositionWindowOnPrimaryScreen();
        RefreshWallpaperAssetAsync(pushEvent: true);

        SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
        SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;

        bool webOk = await InitializeWebViewAsync();
        if (!webOk) return;

        // Register global hotkey only after WebView2 + HitTest loop are ready
        StartHitTestLoop();
        SyncGlobalHotkey();
    }

    private void SyncLiveDisplayAffinity(bool enableLive)
    {
        if (_hwnd == IntPtr.Zero) return;
        if (enableLive == _liveAffinityActive) return;

        if (enableLive)
        {
            if (Win32Interop.SetWindowDisplayAffinity(_hwnd, Win32Interop.WDA_EXCLUDEFROMCAPTURE))
                _liveAffinityActive = true;
        }
        else
        {
            Win32Interop.SetWindowDisplayAffinity(_hwnd, Win32Interop.WDA_NONE);
            _liveAffinityActive = false;
        }
    }

    private void SyncGlobalHotkey()
    {
        if (_hwnd == IntPtr.Zero) return;
        bool want = _config.Settings.GlobalHotkeyEnabled;
        if (want && !_hotkeyRegistered)
        {
            _hotkeyRegistered = Win32Interop.RegisterHotKey(
                _hwnd,
                HotkeySearchId,
                Win32Interop.MOD_ALT | Win32Interop.MOD_NOREPEAT,
                Win32Interop.VK_SPACE);
        }
        else if (!want && _hotkeyRegistered)
        {
            Win32Interop.UnregisterHotKey(_hwnd, HotkeySearchId);
            _hotkeyRegistered = false;
        }
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == Win32Interop.WM_HOTKEY && wParam == (IntPtr)HotkeySearchId)
        {
            handled = true;
            if (_isDialogOpen || _isClosing) return IntPtr.Zero;

            if (!IsVisible)
            {
                Show();
                PositionWindowOnPrimaryScreen();
            }
            Topmost = true;
            if (!_hasOpenOverlay)
            {
                _clickThroughGraceUntil = Environment.TickCount64 + 450;
                SetClickThroughCached(false);
                Activate();
                Win32Interop.SetForegroundWindow(_hwnd);
                WebView.Focus();
            }
            SendEvent("toggleSearch", new { });
        }
        else if (msg == Win32Interop.WM_SHOW_EXISTING)
        {
            handled = true;
            if (!IsVisible)
            {
                Show();
                PositionWindowOnPrimaryScreen();
            }
            Topmost = true;
            if (_config.Settings.AutoHide)
            {
                _edgeTriggered = true;
                _clickThroughGraceUntil = Environment.TickCount64 + 480;
            }
            SendEvent("edgeHover", new { active = true });
        }
        else if (msg == Win32Interop.WM_SETTINGCHANGE && wParam == (IntPtr)Win32Interop.SPI_SETWORKAREA)
        {
            Dispatcher.BeginInvoke(() =>
            {
                if (_isClosing) return;
                PositionWindowOnPrimaryScreen();
                SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
            });
        }
        return IntPtr.Zero;
    }

    private void PositionWindowOnPrimaryScreen(DpiScale? overrideDpi = null)
    {
        var screen = WinForms.Screen.PrimaryScreen;
        if (screen == null) return;

        var dpi = overrideDpi ?? VisualTreeHelper.GetDpi(this);
        _dpiX = dpi.DpiScaleX > 0 ? dpi.DpiScaleX : 1.0;
        _dpiY = dpi.DpiScaleY > 0 ? dpi.DpiScaleY : 1.0;

        var bounds = screen.Bounds;
        var workArea = screen.WorkingArea;

        _screenWidthPx = bounds.Width;
        _screenHeightPx = bounds.Height;
        _workBottomPx = workArea.Bottom;

        double targetHeightDip = Math.Min(660, (workArea.Height / _dpiY) * 0.8);
        double workWidthDip = workArea.Width / _dpiX;
        double workLeftDip = workArea.Left / _dpiX;
        double workBottomDip = workArea.Bottom / _dpiY;

        Left = workLeftDip;
        Width = workWidthDip;
        Height = targetHeightDip;
        Top = workBottomDip - Height;

        UpdateActualWindowPixelRect();
    }

    private void UpdateActualWindowPixelRect()
    {
        if (_hwnd != IntPtr.Zero && IsVisible &&
            Win32Interop.GetWindowRect(_hwnd, out var wr) && wr.Width > 0 && wr.Height > 0)
        {
            _winLeftPx = wr.Left;
            _winTopPx = wr.Top;
            _winWidthPx = wr.Width;
            _winHeightPx = wr.Height;
        }
        else
        {
            _winLeftPx = (int)Math.Round(Left * _dpiX);
            _winTopPx = (int)Math.Round(Top * _dpiY);
            _winWidthPx = (int)Math.Round(Width * _dpiX);
            _winHeightPx = (int)Math.Round(Height * _dpiY);
        }
    }

    private void RefreshWallpaperAssetAsync(bool pushEvent, string? reqId = null)
    {
        int w = _screenWidthPx;
        int h = _screenHeightPx;
        if (w <= 0 || h <= 0) return;

        int seq = Interlocked.Increment(ref _wallpaperSeq);
        Task.Run(() =>
        {
            string? url = WallpaperService.PrepareWallpaperAsset(_assetsDir, w, h);
            Dispatcher.BeginInvoke(() =>
            {
                if (_isClosing || seq != _wallpaperSeq) return;
                // Keep previous valid wallpaperUrl if a transient read error occurred
                if (!string.IsNullOrEmpty(url))
                {
                    _wallpaperUrl = url;
                }
                if (!string.IsNullOrEmpty(reqId))
                {
                    SendResponse(reqId, new
                    {
                        backdropUrl = _wallpaperUrl,
                        mode = "wallpaper",
                        viewport = GetViewportMetrics()
                    });
                }
                else if (pushEvent && !string.IsNullOrEmpty(_wallpaperUrl))
                {
                    SendEvent("backdropUpdated", new
                    {
                        backdropUrl = _wallpaperUrl,
                        viewport = GetViewportMetrics()
                    });
                }
            });
        });
    }

    private async Task<bool> InitializeWebViewAsync()
    {
        try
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
            core.NewWindowRequested += (_, args) => args.Handled = true;

            core.SetVirtualHostNameToFolderMapping(
                "glassdock.assets",
                _assetsDir,
                CoreWebView2HostResourceAccessKind.Allow);

            core.WebMessageReceived += Core_WebMessageReceived;

            if (_isDev)
            {
                core.Navigate("http://localhost:5173");
            }
            else if (File.Exists(Path.Combine(_webDir, "index.html")))
            {
                core.SetVirtualHostNameToFolderMapping(
                    "glassdock.app",
                    _webDir,
                    CoreWebView2HostResourceAccessKind.Allow);
                core.Navigate("https://glassdock.app/index.html");
            }
            else
            {
                System.Windows.MessageBox.Show(
                    "未找到前端界面资源 (web/index.html)，请先运行 Build-Release.bat 重新打包。",
                    "GlassDock 缺少界面文件",
                    MessageBoxButton.OK,
                    MessageBoxImage.Warning);
                _reallyExit = true;
                System.Windows.Application.Current.Shutdown();
                return false;
            }

            return true;
        }
        catch (WebView2RuntimeNotFoundException)
        {
            System.Windows.MessageBox.Show(
                "未检测到 Microsoft Edge WebView2 运行时，无法启动 GlassDock。\n请安装 WebView2 Runtime 后重试。",
                "GlassDock 启动提示",
                MessageBoxButton.OK,
                MessageBoxImage.Warning);
            _reallyExit = true;
            System.Windows.Application.Current.Shutdown();
            return false;
        }
        catch (Exception ex)
        {
            System.Windows.MessageBox.Show(
                $"初始化界面引擎失败：{ex.Message}",
                "GlassDock 启动错误",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
            _reallyExit = true;
            System.Windows.Application.Current.Shutdown();
            return false;
        }
    }

    private void Core_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string? reqId = null;
        try
        {
            string raw = e.TryGetWebMessageAsString();
            if (string.IsNullOrWhiteSpace(raw)) return;

            var node = JsonNode.Parse(raw);
            if (node == null) return;

            string? type = node["type"]?.GetValue<string>();
            reqId = node["id"]?.GetValue<string>();

            switch (type)
            {
                case "getInitState":
                    UpdateActualWindowPixelRect();
                    SendResponse(reqId, new
                    {
                        config = _config,
                        wallpaperUrl = _wallpaperUrl,
                        viewport = GetViewportMetrics(),
                        autoStart = IsAutoStartEnabled(),
                        systemLight = Win32Interop.IsSystemLightTheme(),
                        hotkeyRegistered = _hotkeyRegistered
                    });
                    break;

                case "saveConfig":
                    var cfgNode = node["payload"];
                    var updated = cfgNode?.Deserialize<DockConfig>(JsonOpts);
                    if (updated != null)
                    {
                        updated.Settings ??= new DockSettings();
                        updated.Items ??= new List<DockEntry>();
                        updated.Settings.IconSize = Math.Clamp(updated.Settings.IconSize, 32, 72);
                        updated.Settings.BottomMargin = Math.Clamp(updated.Settings.BottomMargin, 0, 80);
                        updated.Settings.GlassOpacity = Math.Clamp(updated.Settings.GlassOpacity, 0.16, 0.95);
                        updated.Settings.BlurStrength = Math.Clamp(updated.Settings.BlurStrength, 0, 48);
                        updated.Settings.RefractionStrength = Math.Clamp(updated.Settings.RefractionStrength, 0, 32);

                        bool prevAutoHide = _config.Settings.AutoHide;
                        _config = updated;
                        ConfigStore.Save(_configPath, _config);
                        SyncGlobalHotkey();
                        SyncLiveDisplayAffinity(_config.Settings.BackdropMode == "live");

                        if (prevAutoHide && !_config.Settings.AutoHide && _edgeTriggered)
                        {
                            _edgeTriggered = false;
                            SendEvent("edgeHover", new { active = false });
                        }
                        SendResponse(reqId, new { ok = true, hotkeyRegistered = _hotkeyRegistered });
                    }
                    else
                    {
                        SendResponse(reqId, new { ok = false, error = "invalid_config" });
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
                    // Dispatch off WebMessageReceived COM callback before opening modal dialog
                    string? pickFilesReqId = reqId;
                    Dispatcher.BeginInvoke(() =>
                    {
                        if (_isClosing) return;
                        var pickedFiles = PickFilesWithDialog(false);
                        RunBuildAppItemsOnStaThread(pickedFiles, items =>
                        {
                            SendResponse(pickFilesReqId, new { items });
                        });
                    });
                    break;

                case "pickFolder":
                    string? pickFolderReqId = reqId;
                    Dispatcher.BeginInvoke(() =>
                    {
                        if (_isClosing) return;
                        var pickedFolder = PickFolderWithDialog();
                        if (pickedFolder == null)
                        {
                            SendResponse(pickFolderReqId, new { items = new List<DockAppItem>() });
                            return;
                        }
                        RunBuildAppItemsOnStaThread(new[] { pickedFolder }, items =>
                        {
                            SendResponse(pickFolderReqId, new { items });
                        });
                    });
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
                    string? dropReqId = reqId;
                    RunBuildAppItemsOnStaThread(droppedPaths, builtItems =>
                    {
                        SendEvent("filesDropped", new { targetGroupId, items = builtItems });
                        SendResponse(dropReqId, new { items = builtItems });
                    });
                    break;

                case "scanShortcuts":
                    RunScanShortcutsOnStaThread(reqId);
                    break;

                case "refreshBackdrop":
                    string mode = node["payload"]?["mode"]?.GetValue<string>() ?? "wallpaper";
                    _ = HandleRefreshBackdropAsync(reqId, mode);
                    break;

                case "setAutoStart":
                    bool enable = node["payload"]?["enabled"]?.GetValue<bool>() ?? false;
                    SetAutoStart(enable);
                    SendResponse(reqId, new { enabled = IsAutoStartEnabled() });
                    break;

                case "refreshIcon":
                    string? iconTargetPath = node["payload"]?["path"]?.GetValue<string>();
                    string? refreshIconReqId = reqId;
                    RunStaTask(() =>
                    {
                        string? refreshed = !string.IsNullOrWhiteSpace(iconTargetPath)
                            ? IconExtractor.ExtractIconToCache(iconTargetPath, _iconsDir, 256, forceRefresh: true)
                            : null;
                        Dispatcher.BeginInvoke(() =>
                        {
                            if (_isClosing) return;
                            SendResponse(refreshIconReqId, new { iconUrl = refreshed ?? "" });
                        });
                    });
                    break;

                case "openDataFolder":
                    ShellHelper.OpenInExplorer(_dataDir);
                    SendResponse(reqId, new { ok = true });
                    break;

                case "exitApp":
                    // Escape WebView2 COM callback before disposing WebView2 & closing window
                    Dispatcher.BeginInvoke(() =>
                    {
                        _reallyExit = true;
                        Close();
                        System.Windows.Application.Current.Shutdown();
                    });
                    break;

                default:
                    SendResponse(reqId, new { ok = false, error = "unknown_type" });
                    break;
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"WebMessage error: {ex.Message}");
            if (!string.IsNullOrEmpty(reqId))
            {
                SendResponse(reqId, new { ok = false, error = ex.Message });
            }
        }
    }

    private static void RunStaTask(Action work)
    {
        var thread = new Thread(() =>
        {
            try { work(); } catch { }
        })
        {
            IsBackground = true
        };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    private void RunBuildAppItemsOnStaThread(IEnumerable<string> paths, Action<List<DockAppItem>> onDone)
    {
        var pathList = new List<string>(paths);
        RunStaTask(() =>
        {
            var items = BuildAppItems(pathList);
            Dispatcher.BeginInvoke(() =>
            {
                if (_isClosing) return;
                onDone(items);
            });
        });
    }

    private void RunScanShortcutsOnStaThread(string? reqId)
    {
        if (Interlocked.CompareExchange(ref _scanInFlight, 1, 0) != 0)
        {
            SendResponse(reqId, new { shortcuts = new List<ScannedShortcut>(), busy = true });
            return;
        }

        RunStaTask(() =>
        {
            List<ScannedShortcut> scanned;
            try
            {
                scanned = ShellHelper.ScanSystemShortcuts(_iconsDir);
            }
            catch
            {
                scanned = new List<ScannedShortcut>();
            }
            finally
            {
                Interlocked.Exchange(ref _scanInFlight, 0);
            }

            Dispatcher.BeginInvoke(() =>
            {
                if (_isClosing) return;
                SendResponse(reqId, new { shortcuts = scanned });
            });
        });
    }

    private async Task HandleRefreshBackdropAsync(string? reqId, string mode)
    {
        UpdateActualWindowPixelRect();
        if (mode != "live")
        {
            SyncLiveDisplayAffinity(false);
            RefreshWallpaperAssetAsync(pushEvent: false, reqId: reqId);
            return;
        }

        await _liveCaptureGate.WaitAsync();
        try
        {
            if (_isClosing) return;
            bool newlyEnabled = !_liveAffinityActive;
            SyncLiveDisplayAffinity(true);

            if (!_liveAffinityActive)
            {
                SendResponse(reqId, new { backdropUrl = _wallpaperUrl, mode = "live", viewport = GetViewportMetrics() });
                return;
            }

            // Wait 2 DWM composition frames after enabling WDA_EXCLUDEFROMCAPTURE so GlassDock itself is completely excluded
            if (newlyEnabled)
            {
                await Task.Run(() =>
                {
                    Win32Interop.DwmFlush();
                    Win32Interop.DwmFlush();
                });
            }

            if (_isClosing) return;
            UpdateActualWindowPixelRect();
            int x = _winLeftPx, y = _winTopPx, w = _winWidthPx, h = _winHeightPx;
            var metrics = GetViewportMetrics();

            string? liveUrl = await Task.Run(() =>
            {
                using var bmp = WallpaperService.CaptureScreenBitmap(x, y, w, h);
                return bmp != null ? WallpaperService.SaveLiveBitmapAsset(bmp, _assetsDir) : null;
            });

            if (!_isClosing)
            {
                SendResponse(reqId, new
                {
                    backdropUrl = liveUrl ?? _wallpaperUrl,
                    mode = "live",
                    viewport = metrics
                });
            }
        }
        finally
        {
            _liveCaptureGate.Release();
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
        bool prevTopmost = Topmost;
        Topmost = false;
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
            Topmost = prevTopmost;
            _isDialogOpen = false;
        }
    }

    private string? PickFolderWithDialog()
    {
        _isDialogOpen = true;
        bool prevTopmost = Topmost;
        Topmost = false;
        try
        {
            using var dlg = new WinForms.FolderBrowserDialog
            {
                Description = "选择要添加到 GlassDock 的文件夹",
                UseDescriptionForTitle = true
            };
            var owner = _hwnd != IntPtr.Zero ? new Win32WindowOwner(_hwnd) : null;
            return (owner != null ? dlg.ShowDialog(owner) : dlg.ShowDialog()) == WinForms.DialogResult.OK
                ? dlg.SelectedPath
                : null;
        }
        finally
        {
            Topmost = prevTopmost;
            _isDialogOpen = false;
        }
    }

    private object GetViewportMetrics()
    {
        return new
        {
            screenWidth = _screenWidthPx / _dpiX,
            screenHeight = _screenHeightPx / _dpiY,
            winLeft = _winLeftPx / _dpiX,
            winTop = _winTopPx / _dpiY,
            winWidth = _winWidthPx / _dpiX,
            winHeight = _winHeightPx / _dpiY,
            dpiScale = _dpiX
        };
    }

    private void SendResponse(string? reqId, object payload)
    {
        if (_isClosing || string.IsNullOrEmpty(reqId) || WebView.CoreWebView2 == null) return;
        string json = JsonSerializer.Serialize(new { type = "response", id = reqId, payload }, JsonOpts);
        WebView.CoreWebView2.PostWebMessageAsString(json);
    }

    private void SendEvent(string eventName, object payload)
    {
        if (_isClosing || WebView.CoreWebView2 == null) return;
        string json = JsonSerializer.Serialize(new { type = "event", name = eventName, payload }, JsonOpts);
        WebView.CoreWebView2.PostWebMessageAsString(json);
    }

    private void SetClickThroughCached(bool clickThrough)
    {
        if (_hwnd == IntPtr.Zero || _isClickThrough == clickThrough) return;
        _isClickThrough = clickThrough;
        Win32Interop.SetClickThrough(_hwnd, clickThrough);
    }

    private void StartHitTestLoop()
    {
        _hitTestTimer = new DispatcherTimer(DispatcherPriority.Render)
        {
            Interval = TimeSpan.FromMilliseconds(8)
        };
        _hitTestTimer.Tick += (_, _) =>
        {
            if (_isClosing || _hwnd == IntPtr.Zero || !IsVisible) return;
            if (!Win32Interop.GetCursorPos(out var pt)) return;

            bool isMouseDown = Win32Interop.IsMouseButtonDown();
            bool cursorMoved = pt.X != _lastCursorX || pt.Y != _lastCursorY;
            _lastCursorX = pt.X;
            _lastCursorY = pt.Y;

            // Keep 8ms crisp responsiveness whenever near bottom Dock zone (200 DIP), moving, or holding overlay;
            // only relax to 24ms after ~1.5s of total stillness away from Dock.
            int hotZonePx = (int)Math.Ceiling(200 * _dpiY);
            bool nearDockZone = pt.Y >= _workBottomPx - hotZonePx;
            if (!cursorMoved && !isMouseDown && !_hasOpenOverlay && !nearDockZone && Environment.TickCount64 > _clickThroughGraceUntil)
            {
                _idleTicks++;
                if (_idleTicks > 180 && _hitTestTimer.Interval.TotalMilliseconds < 20)
                {
                    _hitTestTimer.Interval = TimeSpan.FromMilliseconds(24);
                }
            }
            else
            {
                _idleTicks = 0;
                if (_hitTestTimer.Interval.TotalMilliseconds > 10)
                {
                    _hitTestTimer.Interval = TimeSpan.FromMilliseconds(8);
                }
            }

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

            if (isMouseDown && !_wasMouseDown && insideInteractive)
            {
                _draggingInside = true;
            }
            else if (!isMouseDown)
            {
                _draggingInside = false;
            }

            bool withinX = pt.X >= _winLeftPx && pt.X <= _winLeftPx + _winWidthPx;
            int triggerBandPx = (int)Math.Ceiling(6 * _dpiY);
            int hideOffsetPx = (int)Math.Ceiling(148 * _dpiY);
            bool atBottomTrigger = withinX && pt.Y >= _workBottomPx - triggerBandPx && pt.Y <= _workBottomPx + triggerBandPx;

            if (_config.Settings.AutoHide)
            {
                if (atBottomTrigger && !_edgeTriggered)
                {
                    _edgeTriggered = true;
                    _clickThroughGraceUntil = Environment.TickCount64 + 480;
                    SendEvent("edgeHover", new { active = true });
                }
                else if (_edgeTriggered && !insideInteractive && !_hasOpenOverlay &&
                         (!withinX || pt.Y < _workBottomPx - hideOffsetPx || pt.Y > _workBottomPx + triggerBandPx * 2))
                {
                    _edgeTriggered = false;
                    SendEvent("edgeHover", new { active = false });
                }
            }

            if (!_isDialogOpen && _hasOpenOverlay && isMouseDown && !_wasMouseDown && !insideInteractive &&
                Environment.TickCount64 > _clickThroughGraceUntil)
            {
                if (!IsPointOverOwnOrWebViewWindow(pt))
                {
                    SendEvent("outsideClick", new { });
                }
            }
            _wasMouseDown = isMouseDown;

            bool inGracePeriod = Environment.TickCount64 <= _clickThroughGraceUntil;
            bool shouldBlockClickThrough = _isDialogOpen || insideInteractive || _draggingInside || inGracePeriod;
            SetClickThroughCached(!shouldBlockClickThrough);
        };
        _hitTestTimer.Start();
    }

    private bool IsPointOverOwnOrWebViewWindow(Win32Interop.POINT pt)
    {
        try
        {
            IntPtr target = Win32Interop.WindowFromPoint(pt);
            if (target == IntPtr.Zero) return false;

            Win32Interop.GetWindowThreadProcessId(target, out uint pid);
            if (pid == _currentPid) return true;

            if (WebView.CoreWebView2 != null && pid == WebView.CoreWebView2.BrowserProcessId)
                return true;

            IntPtr rootOwner = Win32Interop.GetAncestor(target, Win32Interop.GA_ROOTOWNER);
            IntPtr root = Win32Interop.GetAncestor(target, Win32Interop.GA_ROOT);
            return rootOwner == _hwnd || root == _hwnd;
        }
        catch
        {
            return false;
        }
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e)
    {
        Dispatcher.BeginInvoke(() =>
        {
            if (_isClosing) return;
            PositionWindowOnPrimaryScreen();
            RefreshWallpaperAssetAsync(pushEvent: true);
        });
    }

    private void OnUserPreferenceChanged(object sender, UserPreferenceChangedEventArgs e)
    {
        if (e.Category == UserPreferenceCategory.Desktop)
        {
            Dispatcher.BeginInvoke(() =>
            {
                if (_isClosing) return;
                RefreshWallpaperAssetAsync(pushEvent: true);
            });
        }
        else if (e.Category == UserPreferenceCategory.General)
        {
            Dispatcher.BeginInvoke(() =>
            {
                if (_isClosing) return;
                SendEvent("systemThemeChanged", new { systemLight = Win32Interop.IsSystemLightTheme() });
            });
        }
    }

    private void SetupTrayIcon()
    {
        _trayMenu = new WinForms.ContextMenuStrip();

        var toggleShow = new WinForms.ToolStripMenuItem("显示 / 隐藏 GlassDock");
        toggleShow.Click += (_, _) => Dispatcher.BeginInvoke(() =>
        {
            if (_isClosing) return;
            if (IsVisible) Hide();
            else
            {
                Show();
                Topmost = true;
                PositionWindowOnPrimaryScreen();
            }
        });

        var refreshBg = new WinForms.ToolStripMenuItem("刷新壁纸背景");
        refreshBg.Click += (_, _) => Dispatcher.BeginInvoke(() =>
        {
            if (_isClosing) return;
            RefreshWallpaperAssetAsync(pushEvent: true);
        });

        var openData = new WinForms.ToolStripMenuItem("打开配置目录 (data)");
        openData.Click += (_, _) => ShellHelper.OpenInExplorer(_dataDir);

        _trayAutoStartItem = new WinForms.ToolStripMenuItem("开机自动启动")
        {
            CheckOnClick = true,
            Checked = IsAutoStartEnabled()
        };
        _trayAutoStartItem.Click += (_, _) =>
        {
            SetAutoStart(_trayAutoStartItem.Checked);
            bool actual = IsAutoStartEnabled();
            _trayAutoStartItem.Checked = actual;
            Dispatcher.BeginInvoke(() => SendEvent("autoStartChanged", new { enabled = actual }));
        };

        var exitItem = new WinForms.ToolStripMenuItem("退出 GlassDock");
        exitItem.Click += (_, _) => Dispatcher.BeginInvoke(() =>
        {
            _reallyExit = true;
            Close();
            System.Windows.Application.Current.Shutdown();
        });

        _trayMenu.Opening += (_, _) =>
        {
            if (_trayAutoStartItem != null)
                _trayAutoStartItem.Checked = IsAutoStartEnabled();
        };

        _trayMenu.Items.Add(toggleShow);
        _trayMenu.Items.Add(refreshBg);
        _trayMenu.Items.Add(openData);
        _trayMenu.Items.Add(new WinForms.ToolStripSeparator());
        _trayMenu.Items.Add(_trayAutoStartItem);
        _trayMenu.Items.Add(new WinForms.ToolStripSeparator());
        _trayMenu.Items.Add(exitItem);

        _trayIcon = new WinForms.NotifyIcon
        {
            Icon = SystemIcons.Application,
            Text = "GlassDock 液态玻璃桌面",
            Visible = true,
            ContextMenuStrip = _trayMenu
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.BeginInvoke(() =>
        {
            if (_isClosing) return;
            if (!IsVisible)
            {
                Show();
                PositionWindowOnPrimaryScreen();
            }
            Topmost = true;
        });
    }

    private static bool IsAutoStartEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(AutoStartRegistryKey, false);
            if (key?.GetValue(AutoStartAppName) is not string val || string.IsNullOrWhiteSpace(val))
                return false;

            string cleaned = val.Trim().Trim('"');
            string? currentExe = Environment.ProcessPath;
            return File.Exists(cleaned) &&
                   !string.IsNullOrWhiteSpace(currentExe) &&
                   string.Equals(Path.GetFullPath(cleaned), Path.GetFullPath(currentExe), StringComparison.OrdinalIgnoreCase);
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
                if (!string.IsNullOrWhiteSpace(exe) && File.Exists(exe))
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

        _isClosing = true;
        _hitTestTimer?.Stop();
        if (_hotkeyRegistered && _hwnd != IntPtr.Zero)
        {
            Win32Interop.UnregisterHotKey(_hwnd, HotkeySearchId);
            _hotkeyRegistered = false;
        }
        _hwndSource?.RemoveHook(WndProc);
        SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
        SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;

        if (_trayIcon != null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            _trayIcon = null;
        }
        _trayMenu?.Dispose();
        _trayMenu = null;
        WebView?.Dispose();
        _liveCaptureGate.Dispose();
    }
}
