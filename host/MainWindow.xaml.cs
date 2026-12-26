using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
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
    private long _fullCaptureUntilTick;
    private LiveBackdropService? _liveBackdropService;
    private int _livePushPending;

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
    private bool _wasInsideInteractive = false;
    private bool _draggingInside = false;
    private bool _edgeTriggered = false;
    private long _edgeRetriggerBlockedUntil = 0;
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
    private DispatcherTimer? _systemStateTimer;
    private IntPtr _lastExternalForegroundHwnd = IntPtr.Zero;
    private bool _isFullscreenActive = false;
    private string _lastRunningSig = "";
    private string _lastRecentSig = "";
    private readonly List<string> _recentAppOrder = new();
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> _recentIconCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _recentOrderLock = new();
    private readonly WindowPeekOverlay _windowPeekOverlay = new();
    private int _systemStateScanInFlight = 0;
    private bool _dockVisibleForLive = true;
    private long _lastRecycleCount = -1;
    private long _lastRecycleBytes = -1;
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
            UpdateLiveCaptureRegionFromState();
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

        Win32Interop.EnsureWebViewCompanionWindowsClickThrough(WebView.CoreWebView2?.BrowserProcessId ?? 0);
        UpdateActualWindowPixelRect();
        _liveBackdropService = new LiveBackdropService(OnLiveBackdropFrameReady);

        // Register global hotkey only after WebView2 + HitTest loop are ready
        StartHitTestLoop();
        StartSystemStateLoop();
        SyncGlobalHotkey();
        SyncLiveBackdropStreaming(_config.Settings.BackdropMode == "live");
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

    private void SyncLiveBackdropStreaming(bool enableLive)
    {
        if (_isClosing) return;
        if (!enableLive)
        {
            _liveBackdropService?.Stop();
            SyncLiveDisplayAffinity(false);
            return;
        }

        SyncLiveDisplayAffinity(true);
        if (!_liveAffinityActive) return;

        UpdateActualWindowPixelRect();
        var (cx, cy, cw, ch) = ComputeDesiredLiveCaptureRegionPx();
        _liveBackdropService?.Start(cx, cy, cw, ch);
        _liveBackdropService?.SetPaused(!_dockVisibleForLive);
    }

    private (int x, int y, int w, int h) ComputeDesiredLiveCaptureRegionPx()
    {
        // After an overlay asked for a full-window frame, hold the full region until the overlay's rects are registered,
        // otherwise a rect sync in between shrinks DXGI back to the Dock strip and the bubble gets a non-covering frame for ~1s.
        if (Environment.TickCount64 < _fullCaptureUntilTick)
        {
            return (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);
        }

        // When any overlay/drawer/settings/preview is open, capture full window for instant coverage
        if (_hasOpenOverlay || _interactiveRects.Count == 0 || _winWidthPx <= 0 || _winHeightPx <= 0)
        {
            return (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);
        }

        double minX = double.MaxValue;
        double minY = double.MaxValue;
        double maxX = double.MinValue;
        double maxY = double.MinValue;
        foreach (var r in _interactiveRects)
        {
            if (r.Width <= 0 || r.Height <= 0) continue;
            if (r.X < minX) minX = r.X;
            if (r.Y < minY) minY = r.Y;
            if (r.X + r.Width > maxX) maxX = r.X + r.Width;
            if (r.Y + r.Height > maxY) maxY = r.Y + r.Height;
        }

        if (minX >= maxX || minY >= maxY)
        {
            return (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);
        }

        // Quantize to 32px CSS grid + 64px safety margin so icon wave hover never thrashes DXGI zone updates
        const double pad = 64.0;
        const double quant = 32.0;
        double winWdip = _winWidthPx / Math.Max(0.5, _dpiX);
        double winHdip = _winHeightPx / Math.Max(0.5, _dpiY);

        double qLeft = Math.Max(0, Math.Floor((minX - pad) / quant) * quant);
        double qTop = Math.Max(0, Math.Floor((minY - pad) / quant) * quant);
        double qRight = Math.Min(winWdip, Math.Ceiling((maxX + pad) / quant) * quant);
        double qBottom = Math.Min(winHdip, Math.Ceiling((maxY + pad) / quant) * quant);

        int pxLeft = _winLeftPx + Math.Clamp((int)Math.Floor(qLeft * _dpiX), 0, Math.Max(0, _winWidthPx - 16));
        int pxTop = _winTopPx + Math.Clamp((int)Math.Floor(qTop * _dpiY), 0, Math.Max(0, _winHeightPx - 16));
        int pxRight = _winLeftPx + Math.Clamp((int)Math.Ceiling(qRight * _dpiX), pxLeft - _winLeftPx + 16, _winWidthPx);
        int pxBottom = _winTopPx + Math.Clamp((int)Math.Ceiling(qBottom * _dpiY), pxTop - _winTopPx + 16, _winHeightPx);

        return (pxLeft, pxTop, Math.Max(16, pxRight - pxLeft), Math.Max(16, pxBottom - pxTop));
    }

    private void UpdateLiveCaptureRegionFromState()
    {
        if (_config.Settings.BackdropMode != "live" || _liveBackdropService == null || !_liveBackdropService.IsRunning)
            return;
        var (cx, cy, cw, ch) = ComputeDesiredLiveCaptureRegionPx();
        _liveBackdropService.UpdateRegion(cx, cy, cw, ch);
    }

    private object? BuildCaptureRectPayload(LiveFrameMeta? meta)
    {
        if (meta == null) return null;
        double dx = Math.Max(0.5, _dpiX);
        double dy = Math.Max(0.5, _dpiY);
        return new
        {
            x = (meta.Value.ScreenX - _winLeftPx) / dx,
            y = (meta.Value.ScreenY - _winTopPx) / dy,
            width = meta.Value.WidthPx / dx,
            height = meta.Value.HeightPx / dy
        };
    }

    private void OnLiveBackdropFrameReady(LiveFrameMeta meta)
    {
        if (_isClosing || _config.Settings.BackdropMode != "live") return;
        if (Interlocked.Exchange(ref _livePushPending, 1) == 1) return;

        Dispatcher.BeginInvoke(DispatcherPriority.Background, () =>
        {
            Interlocked.Exchange(ref _livePushPending, 0);
            if (_isClosing || _config.Settings.BackdropMode != "live") return;
            var latestMeta = _liveBackdropService?.GetLatestFrameMeta() ?? meta;
            SendEvent("backdropUpdated", new
            {
                backdropUrl = $"https://glassdock.live/frame.jpg?v={latestMeta.Seq}",
                mode = "live",
                viewport = GetViewportMetrics(),
                captureRect = BuildCaptureRectPayload(latestMeta)
            });
        });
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
                if (_config.Settings.BackdropMode == "live")
                {
                    UpdateLiveCaptureRegionFromState();
                    _liveBackdropService?.RequestFreshFrame();
                    SendEvent("backdropUpdated", new { viewport = GetViewportMetrics() });
                }
                else
                {
                    SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
                }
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

        double workHeightDip = workArea.Height / _dpiY;
        double targetHeightDip = Math.Min(workHeightDip, Math.Max(740, workHeightDip * 0.88));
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
                else if (pushEvent && !string.IsNullOrEmpty(_wallpaperUrl) && _config.Settings.BackdropMode != "live")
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

            // Serve real-time DXGI live backdrop frames straight from RAM (<0.3ms, zero disk I/O)
            core.AddWebResourceRequestedFilter(
                "https://glassdock.live/*",
                CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (_, reqArgs) =>
            {
                if (!reqArgs.Request.Uri.StartsWith("https://glassdock.live/", StringComparison.OrdinalIgnoreCase))
                    return;

                byte[]? bytes = null;
                bool hasExplicitSeq = false;
                var vIdx = reqArgs.Request.Uri.IndexOf("v=", StringComparison.Ordinal);
                if (vIdx >= 0 && long.TryParse(reqArgs.Request.Uri.AsSpan(vIdx + 2), out long reqSeq))
                {
                    hasExplicitSeq = true;
                    bytes = _liveBackdropService?.GetFrameBytesBySeq(reqSeq);
                }
                else
                {
                    bytes = _liveBackdropService?.GetLatestFrameBytes();
                }
                if (bytes == null || bytes.Length == 0)
                {
                    // When a specific seq has already been evicted from the ring buffer, return 404 instead of
                    // serving a newer frame with a different captureRect (which causes stretched/misaligned backdrops).
                    reqArgs.Response = core.Environment.CreateWebResourceResponse(
                        Stream.Null,
                        404,
                        hasExplicitSeq ? "Frame Evicted" : "Not Found",
                        "Cache-Control: no-store");
                    return;
                }

                var ms = new MemoryStream(bytes, writable: false);
                reqArgs.Response = core.Environment.CreateWebResourceResponse(
                    ms,
                    200,
                    "OK",
                    "Content-Type: image/jpeg\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
            };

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
                    var initRecycle = SystemDesktopHelper.QueryRecycleBin();
                    _lastRecycleCount = initRecycle.ItemCount;
                    _lastRecycleBytes = initRecycle.SizeBytes;
                    uint initWebPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
                    var initSnap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, initWebPid);
                    var initRunningMap = BuildRunningDockMap(initSnap);
                    var initRecentApps = _config.Settings.ShowRecentApps
                        ? BuildRecentRunningApps(initSnap)
                        : new List<RunningAppSummary>();
                    _lastRunningSig = SerializeRunningSig(initRunningMap);
                    _lastRecentSig = SerializeRecentSig(initRecentApps);
                    SendResponse(reqId, new
                    {
                        config = _config,
                        wallpaperUrl = _wallpaperUrl,
                        viewport = GetViewportMetrics(),
                        autoStart = IsAutoStartEnabled(),
                        systemLight = Win32Interop.IsSystemLightTheme(),
                        hotkeyRegistered = _hotkeyRegistered,
                        recycleBin = new { itemCount = initRecycle.ItemCount, sizeBytes = initRecycle.SizeBytes },
                        knownFolders = SystemDesktopHelper.GetKnownFolders(),
                        runningApps = initRunningMap,
                        recentApps = initRecentApps,
                        fullscreen = _isFullscreenActive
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
                        updated.Settings.BottomMargin = Math.Clamp(updated.Settings.BottomMargin, 0, 280);
                        updated.Settings.DockOffsetX = Math.Clamp(updated.Settings.DockOffsetX, -2400, 2400);
                        updated.Settings.GlassOpacity = Math.Clamp(updated.Settings.GlassOpacity, 0.0, 0.95);
                        updated.Settings.BlurStrength = Math.Clamp(updated.Settings.BlurStrength, 0, 48);
                        updated.Settings.RefractionStrength = Math.Clamp(updated.Settings.RefractionStrength, 0, 140);
                        updated.Settings.GlassElasticity = Math.Clamp(updated.Settings.GlassElasticity, 0.0, 0.35);
                        updated.Settings.MaxRecentApps = Math.Clamp(updated.Settings.MaxRecentApps, 4, 16);

                        bool prevAutoHide = _config.Settings.AutoHide;
                        _config = updated;
                        ConfigStore.Save(_configPath, _config);
                        SyncGlobalHotkey();
                        SyncLiveBackdropStreaming(_config.Settings.BackdropMode == "live");

                        if (prevAutoHide && !_config.Settings.AutoHide && _edgeTriggered)
                        {
                            _edgeTriggered = false;
                            SendEvent("edgeHover", new { active = false });
                        }
                        SendResponse(reqId, new { ok = true, hotkeyRegistered = _hotkeyRegistered });
                        PushRunningAndRecentStateNow();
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
                    UpdateLiveCaptureRegionFromState();
                    break;

                case "setDockVisibility":
                    bool vis = node["payload"]?["visible"]?.GetValue<bool>() ?? true;
                    _dockVisibleForLive = vis;
                    _liveBackdropService?.SetPaused(!vis);
                    break;

                case "launch":
                    _windowPeekOverlay.HidePeek();
                    string? launchPath = node["payload"]?["path"]?.GetValue<string>();
                    bool forceNew = node["payload"]?["forceNew"]?.GetValue<bool>() ?? false;
                    if (!forceNew && _config.Settings.ShowRunningIndicators && !string.IsNullOrWhiteSpace(launchPath))
                    {
                        uint webPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
                        var snap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, webPid);
                        var (handled, action) = SystemDesktopHelper.TryActivateOrToggleApp(
                            launchPath,
                            snap,
                            _lastExternalForegroundHwnd);
                        if (handled)
                        {
                            if (action == "minimized") _lastExternalForegroundHwnd = IntPtr.Zero;
                            SendResponse(reqId, new { ok = true, action });
                            break;
                        }
                    }
                    bool launched = ShellHelper.LaunchItem(launchPath ?? "");
                    SendResponse(reqId, new { ok = launched, action = "launched" });
                    break;

                case "listAppWindows":
                    string? listWinPath = node["payload"]?["path"]?.GetValue<string>();
                    string? listWinAppKey = node["payload"]?["appKey"]?.GetValue<string>();
                    string? listWinReqId = reqId;
                    uint listWinWebPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
                    IntPtr snapFg = _lastExternalForegroundHwnd;
                    _ = Task.Run(() =>
                    {
                        var snap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, listWinWebPid);
                        var windows = !string.IsNullOrWhiteSpace(listWinAppKey)
                            ? SystemDesktopHelper.ListAppWindowsByKey(listWinAppKey, snap, snapFg)
                            : !string.IsNullOrWhiteSpace(listWinPath)
                                ? SystemDesktopHelper.ListAppWindows(listWinPath, snap, snapFg)
                                : new List<AppWindowInfo>();
                        Dispatcher.BeginInvoke(() =>
                        {
                            if (_isClosing) return;
                            SendResponse(listWinReqId, new { windows });
                        });
                    });
                    break;

                case "activateAppByKey":
                    _windowPeekOverlay.HidePeek();
                    string? actAppKey = node["payload"]?["appKey"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(actAppKey))
                    {
                        uint actWebPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
                        var actSnap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, actWebPid);
                        var (handled, actKeyAction) = SystemDesktopHelper.TryActivateOrToggleAppByKey(
                            actAppKey,
                            actSnap,
                            _lastExternalForegroundHwnd);
                        if (actKeyAction == "minimized") _lastExternalForegroundHwnd = IntPtr.Zero;
                        SendResponse(reqId, new { ok = handled, action = actKeyAction });
                    }
                    else
                    {
                        SendResponse(reqId, new { ok = false, action = "none" });
                    }
                    break;

                case "closeAppWindows":
                    _windowPeekOverlay.HidePeek();
                    string? closeAppKey = node["payload"]?["appKey"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(closeAppKey))
                    {
                        uint closeWebPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
                        var closeSnap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, closeWebPid);
                        int closedCount = SystemDesktopHelper.CloseAllAppWindows(closeAppKey, closeSnap);
                        SendResponse(reqId, new { ok = closedCount > 0, closed = closedCount });
                    }
                    else
                    {
                        SendResponse(reqId, new { ok = false, closed = 0 });
                    }
                    break;

                case "peekWindow":
                    long peekHwndVal = node["payload"]?["hwnd"]?.GetValue<long>() ?? 0;
                    if (peekHwndVal != 0 && !_isClosing)
                    {
                        _liveBackdropService?.SetPaused(true);
                        _windowPeekOverlay.ShowPeek(new IntPtr(peekHwndVal), _hwnd);
                    }
                    else
                    {
                        _windowPeekOverlay.HidePeek();
                        _liveBackdropService?.SetPaused(!_dockVisibleForLive);
                    }
                    break;

                case "endWindowPeek":
                    _windowPeekOverlay.HidePeek();
                    _liveBackdropService?.SetPaused(!_dockVisibleForLive);
                    break;

                case "activateWindow":
                    _windowPeekOverlay.HidePeek();
                    long actHwndVal = node["payload"]?["hwnd"]?.GetValue<long>() ?? 0;
                    bool toggleMin = node["payload"]?["toggleMinimize"]?.GetValue<bool>() ?? true;
                    IntPtr actHwnd = new IntPtr(actHwndVal);
                    string actResult = SystemDesktopHelper.ActivateOrToggleWindow(
                        actHwnd,
                        _lastExternalForegroundHwnd,
                        toggleMin);
                    if (actResult == "minimized")
                    {
                        _lastExternalForegroundHwnd = IntPtr.Zero;
                    }
                    else if (actResult == "activated")
                    {
                        _lastExternalForegroundHwnd = actHwnd;
                    }
                    SendResponse(reqId, new { ok = actResult != "missing", action = actResult });
                    break;

                case "minimizeWindow":
                    _windowPeekOverlay.HidePeek();
                    long minHwndVal = node["payload"]?["hwnd"]?.GetValue<long>() ?? 0;
                    IntPtr minHwnd = new IntPtr(minHwndVal);
                    bool minOk = SystemDesktopHelper.MinimizeWindow(minHwnd);
                    if (minOk && _lastExternalForegroundHwnd == minHwnd)
                        _lastExternalForegroundHwnd = IntPtr.Zero;
                    SendResponse(reqId, new { ok = minOk });
                    break;

                case "closeWindow":
                    _windowPeekOverlay.HidePeek();
                    long clsHwndVal = node["payload"]?["hwnd"]?.GetValue<long>() ?? 0;
                    IntPtr clsHwnd = new IntPtr(clsHwndVal);
                    bool clsOk = SystemDesktopHelper.CloseWindow(clsHwnd);
                    if (clsOk && _lastExternalForegroundHwnd == clsHwnd)
                        _lastExternalForegroundHwnd = IntPtr.Zero;
                    SendResponse(reqId, new { ok = clsOk });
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
                    string? dropAction = node["payload"]?["dropAction"]?.GetValue<string>();
                    string? targetGroupId = node["payload"]?["targetGroupId"]?.GetValue<string>();
                    string? targetAppPath = node["payload"]?["targetAppPath"]?.GetValue<string>();
                    string? dropReqId = reqId;

                    if (dropAction == "openWithApp" && !string.IsNullOrWhiteSpace(targetAppPath))
                    {
                        bool okOpen = SystemDesktopHelper.LaunchAppWithFiles(targetAppPath, droppedPaths);
                        SendEvent("filesOpenedWithApp", new { ok = okOpen, count = droppedPaths.Count });
                        SendResponse(dropReqId, new { ok = okOpen, count = droppedPaths.Count });
                        break;
                    }
                    if (dropAction == "recycle")
                    {
                        RunStaTask(() =>
                        {
                            int moved = SystemDesktopHelper.MovePathsToRecycleBin(droppedPaths);
                            var rb = SystemDesktopHelper.QueryRecycleBin();
                            Dispatcher.BeginInvoke(() =>
                            {
                                if (_isClosing) return;
                                _lastRecycleCount = rb.ItemCount;
                                _lastRecycleBytes = rb.SizeBytes;
                                SendEvent("recycleBinChanged", new { itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes });
                                SendEvent("filesRecycled", new { count = moved });
                                SendResponse(dropReqId, new { ok = moved > 0, count = moved });
                            });
                        });
                        break;
                    }

                    RunBuildAppItemsOnStaThread(droppedPaths, builtItems =>
                    {
                        SendEvent("filesDropped", new { targetGroupId, items = builtItems });
                        SendResponse(dropReqId, new { items = builtItems });
                    });
                    break;

                case "listFolder":
                    string? folderPath = node["payload"]?["path"]?.GetValue<string>();
                    string folderSort = node["payload"]?["sortBy"]?.GetValue<string>() ?? "modified";
                    int folderLimit = node["payload"]?["limit"]?.GetValue<int>() ?? 40;
                    string? listFolderReqId = reqId;
                    RunStaTask(() =>
                    {
                        var (exists, totalCount, entries) = SystemDesktopHelper.ListFolderEntries(
                            folderPath ?? "",
                            _iconsDir,
                            folderSort,
                            folderLimit);
                        Dispatcher.BeginInvoke(() =>
                        {
                            if (_isClosing) return;
                            SendResponse(listFolderReqId, new { exists, totalCount, items = entries });
                        });
                    });
                    break;

                case "openRecycleBin":
                    SystemDesktopHelper.OpenRecycleBin();
                    SendResponse(reqId, new { ok = true });
                    break;

                case "emptyRecycleBin":
                    string? emptyRbReqId = reqId;
                    RunStaTask(() =>
                    {
                        bool okEmpty = SystemDesktopHelper.EmptyRecycleBin();
                        var rb = SystemDesktopHelper.QueryRecycleBin();
                        Dispatcher.BeginInvoke(() =>
                        {
                            if (_isClosing) return;
                            _lastRecycleCount = rb.ItemCount;
                            _lastRecycleBytes = rb.SizeBytes;
                            SendEvent("recycleBinChanged", new { itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes });
                            SendResponse(emptyRbReqId, new { ok = okEmpty, itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes });
                        });
                    });
                    break;

                case "runSystemCommand":
                    string? sysCmd = node["payload"]?["command"]?.GetValue<string>();
                    string? sysCmdReqId = reqId;
                    if (sysCmd == "emptyRecycleBin")
                    {
                        RunStaTask(() =>
                        {
                            bool okCmd = SystemDesktopHelper.EmptyRecycleBin();
                            var rb = SystemDesktopHelper.QueryRecycleBin();
                            Dispatcher.BeginInvoke(() =>
                            {
                                if (_isClosing) return;
                                _lastRecycleCount = rb.ItemCount;
                                _lastRecycleBytes = rb.SizeBytes;
                                SendEvent("recycleBinChanged", new { itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes });
                                SendResponse(sysCmdReqId, new { ok = okCmd });
                            });
                        });
                    }
                    else
                    {
                        bool okCmd = SystemDesktopHelper.RunSystemCommand(sysCmd ?? "");
                        SendResponse(sysCmdReqId, new { ok = okCmd });
                    }
                    break;

                case "pickCustomIcon":
                    string? pickIconReqId = reqId;
                    Dispatcher.BeginInvoke(() =>
                    {
                        if (_isClosing) return;
                        string? picked = PickCustomIconWithDialog();
                        if (string.IsNullOrWhiteSpace(picked))
                        {
                            SendResponse(pickIconReqId, new { iconUrl = "" });
                            return;
                        }
                        string? imported = SystemDesktopHelper.ImportCustomIconToCache(picked, _iconsDir);
                        SendResponse(pickIconReqId, new { iconUrl = imported ?? "" });
                    });
                    break;

                case "scanShortcuts":
                    RunScanShortcutsOnStaThread(reqId);
                    break;

                case "refreshBackdrop":
                    string mode = node["payload"]?["mode"]?.GetValue<string>() ?? "wallpaper";
                    bool fullWindow = node["payload"]?["fullWindow"]?.GetValue<bool>() ?? false;
                    _ = HandleRefreshBackdropAsync(reqId, mode, fullWindow);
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

                case "dismissAutoHideDock":
                    _edgeTriggered = false;
                    _clickThroughGraceUntil = 0;
                    _edgeRetriggerBlockedUntil = Environment.TickCount64 + 500;
                    SendEvent("edgeHover", new { active = false });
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

    private async Task HandleRefreshBackdropAsync(string? reqId, string mode, bool fullWindow = false)
    {
        UpdateActualWindowPixelRect();
        if (mode != "live")
        {
            SyncLiveBackdropStreaming(false);
            RefreshWallpaperAssetAsync(pushEvent: false, reqId: reqId);
            return;
        }

        await _liveCaptureGate.WaitAsync();
        try
        {
            if (_isClosing) return;
            bool newlyEnabled = !_liveAffinityActive;
            SyncLiveBackdropStreaming(true);

            if (!_liveAffinityActive)
            {
                SendResponse(reqId, new { backdropUrl = _wallpaperUrl, mode = "live", viewport = GetViewportMetrics() });
                return;
            }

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

            // When opening a drawer/overlay, immediately expand DXGI capture to full window and wait for that full frame
            // so the drawer & Genie animation never sample the narrow Dock strip or jump twice!
            long startSeq = _liveBackdropService?.CurrentFrameSeq ?? 0;
            if (fullWindow)
            {
                _fullCaptureUntilTick = Environment.TickCount64 + 2500;
                _liveBackdropService?.UpdateRegion(_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);
                _liveBackdropService?.RequestFreshFrame();
            }
            else
            {
                UpdateLiveCaptureRegionFromState();
            }

            for (int wait = 0; wait < 45; wait++)
            {
                var meta = _liveBackdropService?.GetLatestFrameMeta();
                bool hasBytes = _liveBackdropService?.GetLatestFrameBytes() != null;
                bool isFresh = !fullWindow || (meta != null && meta.Value.Seq > startSeq);
                bool matchesSize = !fullWindow || (meta != null && meta.Value.HeightPx >= _winHeightPx - 32 && meta.Value.WidthPx >= _winWidthPx - 32);
                if (hasBytes && matchesSize && isFresh) break;
                await Task.Delay(18);
            }

            if (_isClosing) return;
            var metrics = GetViewportMetrics();
            var latestMeta = _liveBackdropService?.GetLatestFrameMeta();
            long seq = latestMeta?.Seq ?? 0;

            string? liveUrl = seq > 0 ? $"https://glassdock.live/frame.jpg?v={seq}" : _wallpaperUrl;

            SendResponse(reqId, new
            {
                backdropUrl = liveUrl,
                mode = "live",
                viewport = metrics,
                captureRect = BuildCaptureRectPayload(latestMeta)
            });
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

    private string? PickCustomIconWithDialog()
    {
        _isDialogOpen = true;
        bool prevTopmost = Topmost;
        Topmost = false;
        try
        {
            var dlg = new Microsoft.Win32.OpenFileDialog
            {
                Title = "选择自定义图标图片",
                Multiselect = false,
                Filter = "图片与图标 (*.png;*.ico;*.jpg;*.jpeg;*.webp;*.bmp)|*.png;*.ico;*.jpg;*.jpeg;*.webp;*.bmp"
            };
            return dlg.ShowDialog(this) == true ? dlg.FileName : null;
        }
        finally
        {
            Topmost = prevTopmost;
            _isDialogOpen = false;
        }
    }

    private Dictionary<string, int> BuildRunningDockMap(RunningWindowSnapshot snap, List<DockEntry> itemsSnapshot)
    {
        var map = new Dictionary<string, int>();
        foreach (var entry in itemsSnapshot)
        {
            if ((entry.Type == "app" || entry.Type == "search") && !string.IsNullOrWhiteSpace(entry.Path))
            {
                string? exe = SystemDesktopHelper.ResolveExecutableKey(entry.Path);
                if (!string.IsNullOrEmpty(exe) && snap.CountsByExe.TryGetValue(exe, out int cnt) && cnt > 0)
                {
                    map[entry.Id] = cnt;
                }
            }
            else if (entry.Type == "group" && entry.Children != null)
            {
                int groupRunning = 0;
                foreach (var child in entry.Children)
                {
                    string? exe = SystemDesktopHelper.ResolveExecutableKey(child.Path);
                    if (!string.IsNullOrEmpty(exe) && snap.CountsByExe.TryGetValue(exe, out int cnt) && cnt > 0)
                    {
                        map[child.Id] = cnt;
                        groupRunning += cnt;
                    }
                }
                if (groupRunning > 0)
                {
                    map[entry.Id] = groupRunning;
                }
            }
        }
        return map;
    }

    private Dictionary<string, int> BuildRunningDockMap(RunningWindowSnapshot snap) =>
        BuildRunningDockMap(snap, _config?.Items?.ToList() ?? new List<DockEntry>());

    private static string SerializeRunningSig(Dictionary<string, int> map)
    {
        if (map.Count == 0) return "";
        var keys = new List<string>(map.Keys);
        keys.Sort(StringComparer.Ordinal);
        return string.Join(";", keys.ConvertAll(k => $"{k}:{map[k]}"));
    }

    private List<RunningAppSummary> BuildRecentRunningApps(
        RunningWindowSnapshot snap,
        List<DockEntry> itemsSnapshot,
        int maxRecentSetting,
        IntPtr lastExternalFg)
    {
        var pinnedMainExes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in itemsSnapshot)
        {
            // Exclude apps (and external search app bound to search icon) pinned on the left main Dock bar
            if ((entry.Type == "app" || entry.Type == "search") && !string.IsNullOrWhiteSpace(entry.Path))
            {
                string? exe = SystemDesktopHelper.ResolveExecutableKey(entry.Path);
                if (!string.IsNullOrEmpty(exe)) pinnedMainExes.Add(exe);
            }
        }

        var activeKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var kv in snap.CountsByExe)
        {
            if (kv.Value > 0 && !pinnedMainExes.Contains(kv.Key))
            {
                activeKeys.Add(kv.Key);
            }
        }

        List<string> orderedSnapshot;
        lock (_recentOrderLock)
        {
            // Preserve stable launch order: drop exited apps, append newly launched apps at the end
            _recentAppOrder.RemoveAll(k => !activeKeys.Contains(k));
            foreach (var kv in snap.HandlesByExe)
            {
                if (activeKeys.Contains(kv.Key) && !_recentAppOrder.Contains(kv.Key, StringComparer.OrdinalIgnoreCase))
                {
                    _recentAppOrder.Add(kv.Key);
                }
            }
            orderedSnapshot = new List<string>(_recentAppOrder);
        }

        int maxItems = Math.Clamp(maxRecentSetting, 4, 16);
        IntPtr effectiveFg = snap.ForegroundHwnd != IntPtr.Zero && snap.ForegroundHwnd != _hwnd
            ? snap.ForegroundHwnd
            : lastExternalFg;

        var list = new List<RunningAppSummary>();
        foreach (string key in orderedSnapshot)
        {
            if (list.Count >= maxItems) break;
            if (!snap.HandlesByExe.TryGetValue(key, out var handles) || handles.Count == 0) continue;

            IntPtr primaryHwnd = handles[0];
            snap.ExePathsByKey.TryGetValue(key, out string? exePath);

            if (!_recentIconCache.TryGetValue(key, out string? iconUrl) || string.IsNullOrEmpty(iconUrl))
            {
                iconUrl = IconExtractor.ExtractWindowIconToCache(primaryHwnd, exePath, key, _iconsDir, 256) ?? "";
                if (!string.IsNullOrEmpty(iconUrl))
                {
                    _recentIconCache[key] = iconUrl;
                }
            }

            string name = SystemDesktopHelper.ResolveFriendlyAppName(key, exePath, primaryHwnd);
            bool hasFg = effectiveFg != IntPtr.Zero && handles.Contains(effectiveFg);

            list.Add(new RunningAppSummary
            {
                AppKey = key,
                Name = name,
                ExePath = exePath ?? "",
                IconUrl = iconUrl,
                WindowCount = handles.Count,
                HasForeground = hasFg,
                PrimaryHwnd = primaryHwnd.ToInt64()
            });
        }

        return list;
    }

    private List<RunningAppSummary> BuildRecentRunningApps(RunningWindowSnapshot snap) =>
        BuildRecentRunningApps(
            snap,
            _config?.Items?.ToList() ?? new List<DockEntry>(),
            _config?.Settings.MaxRecentApps ?? 10,
            _lastExternalForegroundHwnd);

    private static string SerializeRecentSig(List<RunningAppSummary> apps)
    {
        if (apps.Count == 0) return "";
        return string.Join("|", apps.ConvertAll(a => $"{a.AppKey}:{a.WindowCount}:{(a.HasForeground ? 1 : 0)}:{a.IconUrl}"));
    }

    private void PushRunningAndRecentStateNow()
    {
        TriggerBackgroundSystemStateScan(includeFullscreenAndRecycle: false);
    }

    private void TriggerBackgroundSystemStateScan(bool includeFullscreenAndRecycle)
    {
        if (_isClosing || _hwnd == IntPtr.Zero || !IsVisible) return;
        if (Interlocked.Exchange(ref _systemStateScanInFlight, 1) == 1) return;

        // Capture lightweight immutable inputs on UI thread (<0.05ms)
        uint webPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
        IntPtr dockHwnd = _hwnd;
        IntPtr lastFg = _lastExternalForegroundHwnd;
        bool isDialogOpen = _isDialogOpen;
        bool autoHideFullscreen = _config.Settings.AutoHideFullscreen;
        bool needRunning = _config.Settings.ShowRunningIndicators;
        bool needRecent = _config.Settings.ShowRecentApps;
        bool showRecycleBin = _config.Settings.ShowRecycleBin;
        int maxRecent = _config.Settings.MaxRecentApps;
        var itemsSnapshot = _config?.Items?.ToList() ?? new List<DockEntry>();

        _ = Task.Run(() =>
        {
            try
            {
                if (includeFullscreenAndRecycle)
                {
                    Win32Interop.EnsureWebViewCompanionWindowsClickThrough(webPid);
                }

                bool? nextFs = null;
                if (includeFullscreenAndRecycle)
                {
                    nextFs = autoHideFullscreen &&
                             !isDialogOpen &&
                             SystemDesktopHelper.IsFullscreenForegroundActive(dockHwnd, _currentPid, webPid);
                }

                RunningWindowSnapshot? snap = (needRunning || needRecent)
                    ? SystemDesktopHelper.SnapshotRunningApps(_currentPid, webPid)
                    : null;

                Dictionary<string, int>? runningMap = null;
                string runningSig = "";
                if (needRunning && snap != null)
                {
                    runningMap = BuildRunningDockMap(snap, itemsSnapshot);
                    runningSig = SerializeRunningSig(runningMap);
                }

                List<RunningAppSummary>? recentList = null;
                string recentSig = "";
                if (needRecent && snap != null)
                {
                    recentList = BuildRecentRunningApps(snap, itemsSnapshot, maxRecent, lastFg);
                    recentSig = SerializeRecentSig(recentList);
                }

                RecycleBinInfo? rb = null;
                if (includeFullscreenAndRecycle && showRecycleBin)
                {
                    rb = SystemDesktopHelper.QueryRecycleBin();
                }

                Dispatcher.BeginInvoke(DispatcherPriority.Background, () =>
                {
                    if (_isClosing) return;

                    if (nextFs.HasValue && nextFs.Value != _isFullscreenActive)
                    {
                        _isFullscreenActive = nextFs.Value;
                        SendEvent("fullscreenChanged", new { active = _isFullscreenActive });
                    }

                    if (needRunning && runningMap != null)
                    {
                        if (runningSig != _lastRunningSig)
                        {
                            _lastRunningSig = runningSig;
                            SendEvent("runningAppsChanged", new { apps = runningMap });
                        }
                    }
                    else if (!string.IsNullOrEmpty(_lastRunningSig))
                    {
                        _lastRunningSig = "";
                        SendEvent("runningAppsChanged", new { apps = new Dictionary<string, int>() });
                    }

                    if (needRecent && recentList != null)
                    {
                        if (recentSig != _lastRecentSig)
                        {
                            _lastRecentSig = recentSig;
                            SendEvent("recentAppsChanged", new { apps = recentList });
                        }
                    }
                    else if (!string.IsNullOrEmpty(_lastRecentSig))
                    {
                        _lastRecentSig = "";
                        lock (_recentOrderLock) { _recentAppOrder.Clear(); }
                        SendEvent("recentAppsChanged", new { apps = new List<RunningAppSummary>() });
                    }

                    if (rb != null && (rb.ItemCount != _lastRecycleCount || rb.SizeBytes != _lastRecycleBytes))
                    {
                        _lastRecycleCount = rb.ItemCount;
                        _lastRecycleBytes = rb.SizeBytes;
                        SendEvent("recycleBinChanged", new { itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes });
                    }
                });
            }
            catch { }
            finally
            {
                Interlocked.Exchange(ref _systemStateScanInFlight, 0);
            }
        });
    }

    private void StartSystemStateLoop()
    {
        _systemStateTimer = new DispatcherTimer(DispatcherPriority.Background)
        {
            Interval = TimeSpan.FromMilliseconds(950)
        };
        _systemStateTimer.Tick += (_, _) =>
        {
            TriggerBackgroundSystemStateScan(includeFullscreenAndRecycle: true);
        };
        _systemStateTimer.Start();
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

            // Continuously remember the last active non-Dock foreground window so clicking a Dock icon
            // (which briefly activates WebView2) still knows whether to minimize that app!
            uint curWebPid = WebView.CoreWebView2?.BrowserProcessId ?? 0;
            IntPtr extFg = SystemDesktopHelper.GetExternalForegroundWindow(_hwnd, _currentPid, curWebPid);
            if (extFg != IntPtr.Zero)
            {
                _lastExternalForegroundHwnd = extFg;
            }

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

            // Notify WebView2 whenever cursor truly leaves interactive Dock/overlay bounds so
            // hover waves/tooltips never get stuck after switching the window back to click-through!
            if (_wasInsideInteractive && !insideInteractive && !_draggingInside)
            {
                _windowPeekOverlay.HidePeek();
                SendEvent("pointerLeftDock", new { });
            }
            _wasInsideInteractive = insideInteractive;

            bool withinX = pt.X >= _winLeftPx && pt.X <= _winLeftPx + _winWidthPx;
            int triggerBandPx = (int)Math.Ceiling(6 * _dpiY);
            double hideOffsetDip = Math.Max(148.0, _config.Settings.BottomMargin + _config.Settings.IconSize + 96.0);
            int hideOffsetPx = (int)Math.Ceiling(hideOffsetDip * _dpiY);
            bool atBottomTrigger = withinX && pt.Y >= _workBottomPx - triggerBandPx && pt.Y <= _workBottomPx + triggerBandPx;

            if (_config.Settings.AutoHide)
            {
                if (atBottomTrigger && !_edgeTriggered && Environment.TickCount64 >= _edgeRetriggerBlockedUntil)
                {
                    _edgeTriggered = true;
                    _clickThroughGraceUntil = Environment.TickCount64 + 480;
                    _dockVisibleForLive = true;
                    _liveBackdropService?.SetPaused(false);
                    SendEvent("edgeHover", new { active = true });
                }
                else if (_edgeTriggered && !insideInteractive && !_hasOpenOverlay &&
                         (!withinX || pt.Y < _workBottomPx - hideOffsetPx || pt.Y > _workBottomPx + triggerBandPx * 2))
                {
                    _edgeTriggered = false;
                    SendEvent("edgeHover", new { active = false });
                }
            }

            bool inGracePeriod = Environment.TickCount64 <= _clickThroughGraceUntil;
            bool shouldBlockClickThrough = _isDialogOpen || insideInteractive || _draggingInside || inGracePeriod;

            // Global click-outside dismissal: dismiss overlays AND auto-hidden Dock immediately (0ms delay),
            // even when user clicked the Dock base first and then clicks beside the Dock near screen bottom!
            bool dockVisibleUnderAutoHide = _config.Settings.AutoHide && (_edgeTriggered || _interactiveRects.Count > 0);
            if (!_isDialogOpen && (_hasOpenOverlay || dockVisibleUnderAutoHide) && isMouseDown && !_wasMouseDown && !insideInteractive)
            {
                if (!IsPointOverTrayMenu(pt))
                {
                    if (_config.Settings.AutoHide)
                    {
                        _edgeTriggered = false;
                        _clickThroughGraceUntil = 0;
                        _edgeRetriggerBlockedUntil = Environment.TickCount64 + 380;
                        shouldBlockClickThrough = false;
                        SendEvent("edgeHover", new { active = false });
                    }
                    _windowPeekOverlay.HidePeek();
                    SendEvent("outsideClick", new { dismissDock = _config.Settings.AutoHide });
                }
            }
            _wasMouseDown = isMouseDown;

            SetClickThroughCached(!shouldBlockClickThrough);
        };
        _hitTestTimer.Start();
    }

    private bool IsPointOverTrayMenu(Win32Interop.POINT pt)
    {
        try
        {
            if (_trayMenu != null && _trayMenu.Visible)
            {
                return _trayMenu.Bounds.Contains(pt.X, pt.Y);
            }
        }
        catch { }
        return false;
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

    private static Icon LoadEmbeddedAppIcon()
    {
        try
        {
            var asm = System.Reflection.Assembly.GetExecutingAssembly();
            using var stream = asm.GetManifestResourceStream("GlassDock.Assets.app.ico");
            if (stream != null)
            {
                return new Icon(stream);
            }
        }
        catch { }
        return SystemIcons.Application;
    }

    private void ApplyWindowIcon()
    {
        try
        {
            var asm = System.Reflection.Assembly.GetExecutingAssembly();
            using var stream = asm.GetManifestResourceStream("GlassDock.Assets.app.ico");
            if (stream != null)
            {
                Icon = System.Windows.Media.Imaging.BitmapFrame.Create(
                    stream,
                    System.Windows.Media.Imaging.BitmapCreateOptions.None,
                    System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);
            }
        }
        catch { }
    }

    private void SetupTrayIcon()
    {
        ApplyWindowIcon();
        _trayMenu = new WinForms.ContextMenuStrip();

        var toggleShow = new WinForms.ToolStripMenuItem("显示 / 隐藏 Win Dock");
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

        var exitItem = new WinForms.ToolStripMenuItem("退出 Win Dock");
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
            Icon = LoadEmbeddedAppIcon(),
            Text = "Win Dock 液态玻璃桌面",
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
            _windowPeekOverlay.HidePeek();
            Hide();
            return;
        }

        _isClosing = true;
        _windowPeekOverlay.Dispose();
        _hitTestTimer?.Stop();
        _systemStateTimer?.Stop();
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
        _liveBackdropService?.Dispose();
        _liveBackdropService = null;
        WebView?.Dispose();
        _liveCaptureGate.Dispose();
    }
}
