using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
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
    private readonly string _rootDir, _webDir, _dataDir, _assetsDir, _iconsDir, _configPath;
    private readonly uint _currentPid = (uint)Environment.ProcessId;
    private readonly SemaphoreSlim _liveCaptureGate = new(1, 1);
    private readonly List<string> _recentAppOrder = [];
    private readonly ConcurrentDictionary<string, string> _recentIconCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _recentOrderLock = new();
    private readonly WindowPeekOverlay _windowPeekOverlay = new();
    private readonly SystemLoadMonitor _loadMonitor = new();

    private DockConfig _config = new();
    private LiveBackdropService? _liveBackdropService;
    private DispatcherTimer? _hitTestTimer, _systemStateTimer;
    private WinForms.NotifyIcon? _trayIcon;
    private WinForms.ContextMenuStrip? _trayMenu;
    private WinForms.ToolStripMenuItem? _trayAutoStartItem;
    private HwndSource? _hwndSource;
    private List<InteractiveRect> _interactiveRects = [];

    private IntPtr _hwnd, _lastExternalForegroundHwnd;
    private double _dpiX = 1.0, _dpiY = 1.0;
    private int _screenWidthPx, _screenHeightPx, _workBottomPx, _winLeftPx, _winTopPx, _winWidthPx, _winHeightPx;
    private int _lastCursorX = int.MinValue, _lastCursorY = int.MinValue, _idleTicks, _wallpaperSeq, _scanInFlight, _livePushPending, _systemStateScanInFlight;
    private long _fullCaptureUntilTick, _edgeRetriggerBlockedUntil, _clickThroughGraceUntil, _lastRecycleCount = -1, _lastRecycleBytes = -1;
    private bool _hasOpenOverlay, _isDialogOpen, _wasMouseDown, _wasInsideInteractive, _draggingInside, _edgeTriggered;
    private bool _liveAffinityActive, _isClickThrough = true, _isClosing, _isFullscreenActive, _dockVisibleForLive = true, _isPeekActive, _hotkeyRegistered, _reallyExit;
    private string? _wallpaperUrl;
    private string _lastRunningSig = "", _lastRecentSig = "";
    private PerformanceState _perfState = new("normal", 0, 0, 0, false, false);

    private uint WebViewPid => WebView.CoreWebView2?.BrowserProcessId ?? 0;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private sealed class Win32WindowOwner(IntPtr handle) : WinForms.IWin32Window { public IntPtr Handle { get; } = handle; }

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

    public void ForceExitFromSystem() { _reallyExit = true; try { Close(); } catch { } }

    private void PostUi(Action action, DispatcherPriority priority = DispatcherPriority.Normal) =>
        Dispatcher.BeginInvoke(priority, () => { if (!_isClosing) action(); });

    private void ShutdownApp()
    {
        _reallyExit = true;
        Close();
        System.Windows.Application.Current.Shutdown();
    }

    private void EnsureWindowShown()
    {
        if (!IsVisible) { Show(); PositionWindowOnPrimaryScreen(); }
        Topmost = true;
    }

    private void HideWindowPeek()
    {
        _windowPeekOverlay.HidePeek();
        if (_isPeekActive)
        {
            _isPeekActive = false;
            UpdateLiveBackdropPauseState();
        }
    }

    private void UpdateLiveBackdropPauseState()
    {
        if (_liveBackdropService == null) return;
        // Pause DXGI capture completely when GPU is busy (>=60%) or in minimal tier so we never fight GPU shaders/video interpolation
        bool paused = !_dockVisibleForLive || _isPeekActive || _isFullscreenActive || _perfState.Tier == "minimal" || _perfState.GpuPercent >= 60;
        _liveBackdropService.SetFrameIntervalMs(_perfState.Tier == "reduced" ? 125 : 33);
        _liveBackdropService.SetPaused(paused);
    }

    private static object BuildPerfPayload(PerformanceState s) => new
    {
        tier = s.Tier, cpu = s.CpuPercent, gpu = s.GpuPercent, mem = s.MemoryPercent, onBattery = s.OnBattery, powerSaver = s.PowerSaver
    };

    private void ApplyPerformanceState(PerformanceState next, bool forcePush = false)
    {
        bool tierChanged = next.Tier != _perfState.Tier;
        bool gpuCrossedThreshold = (next.GpuPercent >= 60) != (_perfState.GpuPercent >= 60);
        bool significantDelta = Math.Abs(next.CpuPercent - _perfState.CpuPercent) >= 6 ||
                                Math.Abs(next.GpuPercent - _perfState.GpuPercent) >= 5 ||
                                Math.Abs(next.MemoryPercent - _perfState.MemoryPercent) >= 4 ||
                                next.OnBattery != _perfState.OnBattery ||
                                next.PowerSaver != _perfState.PowerSaver;
        _perfState = next;

        if (tierChanged || gpuCrossedThreshold)
        {
            UpdateLiveBackdropPauseState();
            if (tierChanged && _systemStateTimer != null)
            {
                int ms = next.Tier switch { "minimal" => 1500, "reduced" => 1200, _ => 950 };
                _systemStateTimer.Interval = TimeSpan.FromMilliseconds(ms);
            }
        }

        if (tierChanged || forcePush || (_hasOpenOverlay && significantDelta))
            SendEvent("performanceStateChanged", BuildPerfPayload(next));
    }

    private static string ResolveDataRoot(string exeDir)
    {
        if (File.Exists(Path.Combine(exeDir, "portable.flag"))) return exeDir;
        var dir = new DirectoryInfo(exeDir);
        for (int i = 0; i < 6 && dir != null; i++, dir = dir.Parent)
            if (Directory.Exists(Path.Combine(dir.FullName, "ui")) && Directory.Exists(Path.Combine(dir.FullName, "host")))
                return dir.FullName;
        return exeDir;
    }

    private static string ResolveWebDir(string exeDir, string dataRoot)
    {
        string siblingWeb = Path.Combine(exeDir, "web");
        if (File.Exists(Path.Combine(siblingWeb, "index.html"))) return siblingWeb;
        string distWeb = Path.Combine(dataRoot, "ui", "dist");
        return File.Exists(Path.Combine(distWeb, "index.html")) ? distWeb : siblingWeb;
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
        PostUi(() =>
        {
            UpdateActualWindowPixelRect();
            UpdateLiveCaptureRegionFromState();
            RefreshWallpaperAssetAsync(pushEvent: true);
        }, DispatcherPriority.Loaded);
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        PositionWindowOnPrimaryScreen();
        RefreshWallpaperAssetAsync(pushEvent: true);
        SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
        SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;

        if (!await InitializeWebViewAsync()) return;

        Win32Interop.EnsureWebViewCompanionWindowsClickThrough(WebViewPid);
        UpdateActualWindowPixelRect();
        _liveBackdropService = new LiveBackdropService(OnLiveBackdropFrameReady);

        StartHitTestLoop();
        StartSystemStateLoop();
        SyncGlobalHotkey();
        _perfState = _loadMonitor.Sample(_config.Settings.PerformanceMode);
        SyncLiveBackdropStreaming(_config.Settings.BackdropMode == "live");
    }

    private void SyncLiveDisplayAffinity(bool enableLive)
    {
        if (_hwnd == IntPtr.Zero || enableLive == _liveAffinityActive) return;
        if (enableLive)
        {
            if (Win32Interop.SetWindowDisplayAffinity(_hwnd, Win32Interop.WDA_EXCLUDEFROMCAPTURE)) _liveAffinityActive = true;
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
        UpdateLiveBackdropPauseState();
    }

    private (int x, int y, int w, int h) ComputeDesiredLiveCaptureRegionPx()
    {
        if (Environment.TickCount64 < _fullCaptureUntilTick || _hasOpenOverlay ||
            _interactiveRects.Count == 0 || _winWidthPx <= 0 || _winHeightPx <= 0)
            return (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);

        double minX = double.MaxValue, minY = double.MaxValue, maxX = double.MinValue, maxY = double.MinValue;
        foreach (var r in _interactiveRects)
        {
            if (r.Width <= 0 || r.Height <= 0) continue;
            minX = Math.Min(minX, r.X); minY = Math.Min(minY, r.Y);
            maxX = Math.Max(maxX, r.X + r.Width); maxY = Math.Max(maxY, r.Y + r.Height);
        }
        if (minX >= maxX || minY >= maxY) return (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);

        const double pad = 64.0, quant = 32.0;
        double winWdip = _winWidthPx / Math.Max(0.5, _dpiX), winHdip = _winHeightPx / Math.Max(0.5, _dpiY);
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
        if (_config.Settings.BackdropMode != "live" || _liveBackdropService is not { IsRunning: true }) return;
        var (cx, cy, cw, ch) = ComputeDesiredLiveCaptureRegionPx();
        _liveBackdropService.UpdateRegion(cx, cy, cw, ch);
    }

    private object? BuildCaptureRectPayload(LiveFrameMeta? meta)
    {
        if (meta == null) return null;
        double dx = Math.Max(0.5, _dpiX), dy = Math.Max(0.5, _dpiY);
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

        PostUi(() =>
        {
            Interlocked.Exchange(ref _livePushPending, 0);
            if (_config.Settings.BackdropMode != "live") return;
            var latestMeta = _liveBackdropService?.GetLatestFrameMeta() ?? meta;
            SendEvent("backdropUpdated", new
            {
                backdropUrl = $"https://glassdock.live/frame.jpg?v={latestMeta.Seq}",
                mode = "live",
                viewport = GetViewportMetrics(),
                captureRect = BuildCaptureRectPayload(latestMeta)
            });
        }, DispatcherPriority.Background);
    }

    private void SyncGlobalHotkey()
    {
        if (_hwnd == IntPtr.Zero) return;
        bool want = _config.Settings.GlobalHotkeyEnabled;
        if (want && !_hotkeyRegistered)
            _hotkeyRegistered = Win32Interop.RegisterHotKey(_hwnd, HotkeySearchId, Win32Interop.MOD_ALT | Win32Interop.MOD_NOREPEAT, Win32Interop.VK_SPACE);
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
            EnsureWindowShown();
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
            EnsureWindowShown();
            if (_config.Settings.AutoHide)
            {
                _edgeTriggered = true;
                _clickThroughGraceUntil = Environment.TickCount64 + 480;
            }
            SendEvent("edgeHover", new { active = true });
        }
        else if (msg == Win32Interop.WM_SETTINGCHANGE && wParam == (IntPtr)Win32Interop.SPI_SETWORKAREA)
        {
            PostUi(() =>
            {
                PositionWindowOnPrimaryScreen();
                if (_config.Settings.BackdropMode == "live")
                {
                    UpdateLiveCaptureRegionFromState();
                    _liveBackdropService?.RequestFreshFrame();
                    SendEvent("backdropUpdated", new { viewport = GetViewportMetrics() });
                }
                else SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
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
        var work = screen.WorkingArea;
        _screenWidthPx = bounds.Width;
        _screenHeightPx = bounds.Height;
        _workBottomPx = work.Bottom;

        double workHeightDip = work.Height / _dpiY;
        Left = work.Left / _dpiX;
        Width = work.Width / _dpiX;
        Height = Math.Min(workHeightDip, Math.Max(740, workHeightDip * 0.88));
        Top = work.Bottom / _dpiY - Height;
        UpdateActualWindowPixelRect();
    }

    private void UpdateActualWindowPixelRect()
    {
        if (_hwnd != IntPtr.Zero && IsVisible && Win32Interop.GetWindowRect(_hwnd, out var wr) && wr.Width > 0 && wr.Height > 0)
            (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx) = (wr.Left, wr.Top, wr.Width, wr.Height);
        else
            (_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx) = (
                (int)Math.Round(Left * _dpiX), (int)Math.Round(Top * _dpiY),
                (int)Math.Round(Width * _dpiX), (int)Math.Round(Height * _dpiY));
    }

    private void RefreshWallpaperAssetAsync(bool pushEvent, string? reqId = null)
    {
        int w = _screenWidthPx, h = _screenHeightPx;
        if (w <= 0 || h <= 0) return;
        int seq = Interlocked.Increment(ref _wallpaperSeq);
        Task.Run(() =>
        {
            string? url = WallpaperService.PrepareWallpaperAsset(_assetsDir, w, h);
            PostUi(() =>
            {
                if (seq != _wallpaperSeq) return;
                if (!string.IsNullOrEmpty(url)) _wallpaperUrl = url;
                if (!string.IsNullOrEmpty(reqId))
                    SendResponse(reqId, new { backdropUrl = _wallpaperUrl, mode = "wallpaper", viewport = GetViewportMetrics() });
                else if (pushEvent && !string.IsNullOrEmpty(_wallpaperUrl) && _config.Settings.BackdropMode != "live")
                    SendEvent("backdropUpdated", new { backdropUrl = _wallpaperUrl, viewport = GetViewportMetrics() });
            });
        });
    }

    private bool AbortStartup(string title, string message, MessageBoxImage icon)
    {
        System.Windows.MessageBox.Show(message, title, MessageBoxButton.OK, icon);
        _reallyExit = true;
        System.Windows.Application.Current.Shutdown();
        return false;
    }

    private async Task<bool> InitializeWebViewAsync()
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_dataDir, "webview2-cache"));
            await WebView.EnsureCoreWebView2Async(env);
            WebView.DefaultBackgroundColor = System.Drawing.Color.Transparent;

            var core = WebView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = _isDev;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = _isDev;
            core.NavigationStarting += (_, a) => { if (a.Uri.StartsWith("file://", StringComparison.OrdinalIgnoreCase)) a.Cancel = true; };
            core.NewWindowRequested += (_, a) => a.Handled = true;
            core.SetVirtualHostNameToFolderMapping("glassdock.assets", _assetsDir, CoreWebView2HostResourceAccessKind.Allow);

            core.AddWebResourceRequestedFilter("https://glassdock.live/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (_, reqArgs) =>
            {
                if (!reqArgs.Request.Uri.StartsWith("https://glassdock.live/", StringComparison.OrdinalIgnoreCase)) return;
                int vIdx = reqArgs.Request.Uri.IndexOf("v=", StringComparison.Ordinal);
                long reqSeq = 0;
                bool hasExplicitSeq = vIdx >= 0 && long.TryParse(reqArgs.Request.Uri.AsSpan(vIdx + 2), out reqSeq);
                byte[]? bytes = hasExplicitSeq
                    ? _liveBackdropService?.GetFrameBytesBySeq(reqSeq)
                    : _liveBackdropService?.GetLatestFrameBytes();

                if (bytes == null || bytes.Length == 0)
                {
                    reqArgs.Response = core.Environment.CreateWebResourceResponse(
                        Stream.Null, 404, hasExplicitSeq ? "Frame Evicted" : "Not Found", "Cache-Control: no-store");
                    return;
                }
                reqArgs.Response = core.Environment.CreateWebResourceResponse(
                    new MemoryStream(bytes, writable: false), 200, "OK",
                    "Content-Type: image/jpeg\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
            };

            core.WebMessageReceived += Core_WebMessageReceived;

            if (_isDev) core.Navigate("http://localhost:5173");
            else if (File.Exists(Path.Combine(_webDir, "index.html")))
            {
                core.SetVirtualHostNameToFolderMapping("glassdock.app", _webDir, CoreWebView2HostResourceAccessKind.Allow);
                core.Navigate("https://glassdock.app/index.html");
            }
            else return AbortStartup("GlassDock 缺少界面文件", "未找到前端界面资源 (web/index.html)，请先运行 Build-Release.bat 重新打包。", MessageBoxImage.Warning);

            return true;
        }
        catch (WebView2RuntimeNotFoundException)
        {
            return AbortStartup("GlassDock 启动提示", "未检测到 Microsoft Edge WebView2 运行时，无法启动 GlassDock。\n请安装 WebView2 Runtime 后重试。", MessageBoxImage.Warning);
        }
        catch (Exception ex)
        {
            return AbortStartup("GlassDock 启动错误", $"初始化界面引擎失败：{ex.Message}", MessageBoxImage.Error);
        }
    }

    private void Core_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string? reqId = null;
        try
        {
            string raw = e.TryGetWebMessageAsString();
            if (string.IsNullOrWhiteSpace(raw) || JsonNode.Parse(raw) is not { } node) return;

            string? type = node["type"]?.GetValue<string>();
            reqId = node["id"]?.GetValue<string>();
            var payload = node["payload"];

            switch (type)
            {
                case "getInitState":
                {
                    UpdateActualWindowPixelRect();
                    var rb = SystemDesktopHelper.QueryRecycleBin();
                    (_lastRecycleCount, _lastRecycleBytes) = (rb.ItemCount, rb.SizeBytes);
                    var snap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, WebViewPid);
                    var runningMap = BuildRunningDockMap(snap);
                    var recentApps = _config.Settings.ShowRecentApps ? BuildRecentRunningApps(snap) : [];
                    _lastRunningSig = SerializeRunningSig(runningMap);
                    _lastRecentSig = SerializeRecentSig(recentApps);
                    _perfState = _loadMonitor.Sample(_config.Settings.PerformanceMode);
                    UpdateLiveBackdropPauseState();
                    SendResponse(reqId, new
                    {
                        config = _config,
                        wallpaperUrl = _wallpaperUrl,
                        viewport = GetViewportMetrics(),
                        autoStart = IsAutoStartEnabled(),
                        systemLight = Win32Interop.IsSystemLightTheme(),
                        hotkeyRegistered = _hotkeyRegistered,
                        recycleBin = new { itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes },
                        knownFolders = SystemDesktopHelper.GetKnownFolders(),
                        runningApps = runningMap,
                        recentApps,
                        fullscreen = _isFullscreenActive,
                        performanceState = BuildPerfPayload(_perfState)
                    });
                    break;
                }

                case "saveConfig":
                {
                    var updated = payload?.Deserialize<DockConfig>(JsonOpts);
                    if (updated == null) { SendResponse(reqId, new { ok = false, error = "invalid_config" }); break; }

                    updated.Settings ??= new DockSettings();
                    updated.Items ??= [];
                    ConfigStore.Sanitize(updated);

                    bool prevAutoHide = _config.Settings.AutoHide;
                    _config = updated;
                    ConfigStore.Save(_configPath, _config);
                    SyncGlobalHotkey();
                    SyncLiveBackdropStreaming(_config.Settings.BackdropMode == "live");
                    ApplyPerformanceState(_loadMonitor.Sample(_config.Settings.PerformanceMode), forcePush: true);

                    if (prevAutoHide && !_config.Settings.AutoHide && _edgeTriggered)
                    {
                        _edgeTriggered = false;
                        SendEvent("edgeHover", new { active = false });
                    }
                    SendResponse(reqId, new { ok = true, hotkeyRegistered = _hotkeyRegistered });
                    TriggerBackgroundSystemStateScan(includeFullscreenAndRecycle: false);
                    break;
                }

                case "setInteractiveRects":
                    _hasOpenOverlay = payload?["hasOpenOverlay"]?.GetValue<bool>() ?? false;
                    if (payload?["rects"]?.Deserialize<List<InteractiveRect>>(JsonOpts) is { } parsedRects)
                        _interactiveRects = parsedRects;
                    UpdateLiveCaptureRegionFromState();
                    break;

                case "setDockVisibility":
                    _dockVisibleForLive = payload?["visible"]?.GetValue<bool>() ?? true;
                    UpdateLiveBackdropPauseState();
                    break;

                case "launch":
                {
                    HideWindowPeek();
                    string? launchPath = payload?["path"]?.GetValue<string>();
                    bool forceNew = payload?["forceNew"]?.GetValue<bool>() ?? false;
                    if (!forceNew && _config.Settings.ShowRunningIndicators && !string.IsNullOrWhiteSpace(launchPath))
                    {
                        var snap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, WebViewPid);
                        var (handled, action) = SystemDesktopHelper.TryActivateOrToggleApp(launchPath, snap, _lastExternalForegroundHwnd);
                        if (handled)
                        {
                            if (action == "minimized") _lastExternalForegroundHwnd = IntPtr.Zero;
                            SendResponse(reqId, new { ok = true, action });
                            break;
                        }
                    }
                    SendResponse(reqId, new { ok = ShellHelper.LaunchItem(launchPath ?? ""), action = "launched" });
                    break;
                }

                case "listAppWindows":
                {
                    string? path = payload?["path"]?.GetValue<string>(), appKey = payload?["appKey"]?.GetValue<string>();
                    string? id = reqId;
                    uint webPid = WebViewPid;
                    IntPtr fg = _lastExternalForegroundHwnd;
                    _ = Task.Run(() =>
                    {
                        var snap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, webPid);
                        var windows = !string.IsNullOrWhiteSpace(appKey) ? SystemDesktopHelper.ListAppWindowsByKey(appKey, snap, fg)
                            : !string.IsNullOrWhiteSpace(path) ? SystemDesktopHelper.ListAppWindows(path, snap, fg) : [];
                        PostUi(() => SendResponse(id, new { windows }));
                    });
                    break;
                }

                case "activateAppByKey":
                {
                    HideWindowPeek();
                    string? appKey = payload?["appKey"]?.GetValue<string>();
                    if (string.IsNullOrWhiteSpace(appKey)) { SendResponse(reqId, new { ok = false, action = "none" }); break; }
                    var snap = SystemDesktopHelper.SnapshotRunningApps(_currentPid, WebViewPid);
                    var (handled, action) = SystemDesktopHelper.TryActivateOrToggleAppByKey(appKey, snap, _lastExternalForegroundHwnd);
                    if (action == "minimized") _lastExternalForegroundHwnd = IntPtr.Zero;
                    SendResponse(reqId, new { ok = handled, action });
                    break;
                }

                case "closeAppWindows":
                {
                    HideWindowPeek();
                    string? appKey = payload?["appKey"]?.GetValue<string>();
                    int closed = string.IsNullOrWhiteSpace(appKey) ? 0
                        : SystemDesktopHelper.CloseAllAppWindows(appKey, SystemDesktopHelper.SnapshotRunningApps(_currentPid, WebViewPid));
                    SendResponse(reqId, new { ok = closed > 0, closed });
                    break;
                }

                case "peekWindow":
                {
                    long hwndVal = payload?["hwnd"]?.GetValue<long>() ?? 0;
                    if (hwndVal != 0 && !_isClosing)
                    {
                        _isPeekActive = true;
                        UpdateLiveBackdropPauseState();
                        _windowPeekOverlay.ShowPeek(new IntPtr(hwndVal), _hwnd);
                    }
                    else HideWindowPeek();
                    break;
                }

                case "endWindowPeek":
                    HideWindowPeek();
                    break;

                case "activateWindow":
                {
                    HideWindowPeek();
                    IntPtr h = new(payload?["hwnd"]?.GetValue<long>() ?? 0);
                    string res = SystemDesktopHelper.ActivateOrToggleWindow(h, _lastExternalForegroundHwnd, payload?["toggleMinimize"]?.GetValue<bool>() ?? true);
                    if (res == "minimized") _lastExternalForegroundHwnd = IntPtr.Zero;
                    else if (res == "activated") _lastExternalForegroundHwnd = h;
                    SendResponse(reqId, new { ok = res != "missing", action = res });
                    break;
                }

                case "minimizeWindow":
                case "closeWindow":
                {
                    HideWindowPeek();
                    IntPtr h = new(payload?["hwnd"]?.GetValue<long>() ?? 0);
                    bool ok = type == "minimizeWindow" ? SystemDesktopHelper.MinimizeWindow(h) : SystemDesktopHelper.CloseWindow(h);
                    if (ok && _lastExternalForegroundHwnd == h) _lastExternalForegroundHwnd = IntPtr.Zero;
                    SendResponse(reqId, new { ok });
                    break;
                }

                case "openLocation":
                    ShellHelper.OpenInExplorer(payload?["path"]?.GetValue<string>() ?? "");
                    SendResponse(reqId, new { ok = true });
                    break;

                case "pickFiles":
                {
                    string? id = reqId;
                    PostUi(() => RunBuildAppItemsOnStaThread(PickFilesWithDialog(), items => SendResponse(id, new { items })));
                    break;
                }

                case "pickFolder":
                {
                    string? id = reqId;
                    PostUi(() =>
                    {
                        if (PickFolderWithDialog() is not { } folder) { SendResponse(id, new { items = new List<DockAppItem>() }); return; }
                        RunBuildAppItemsOnStaThread([folder], items => SendResponse(id, new { items }));
                    });
                    break;
                }

                case "dropFiles":
                {
                    var droppedPaths = e.AdditionalObjects?.OfType<CoreWebView2File>()
                        .Where(f => !string.IsNullOrWhiteSpace(f.Path)).Select(f => f.Path).ToList() ?? [];
                    string? dropAction = payload?["dropAction"]?.GetValue<string>();
                    string? targetGroupId = payload?["targetGroupId"]?.GetValue<string>();
                    string? targetAppPath = payload?["targetAppPath"]?.GetValue<string>();
                    string? id = reqId;

                    if (dropAction == "openWithApp" && !string.IsNullOrWhiteSpace(targetAppPath))
                    {
                        bool okOpen = SystemDesktopHelper.LaunchAppWithFiles(targetAppPath, droppedPaths);
                        SendEvent("filesOpenedWithApp", new { ok = okOpen, count = droppedPaths.Count });
                        SendResponse(id, new { ok = okOpen, count = droppedPaths.Count });
                        break;
                    }
                    if (dropAction == "recycle")
                    {
                        RunStaUi(() => (Moved: SystemDesktopHelper.MovePathsToRecycleBin(droppedPaths), Rb: SystemDesktopHelper.QueryRecycleBin()), res =>
                        {
                            PushRecycleBinState(res.Rb);
                            SendEvent("filesRecycled", new { count = res.Moved });
                            SendResponse(id, new { ok = res.Moved > 0, count = res.Moved });
                        });
                        break;
                    }
                    RunBuildAppItemsOnStaThread(droppedPaths, built =>
                    {
                        SendEvent("filesDropped", new { targetGroupId, items = built });
                        SendResponse(id, new { items = built });
                    });
                    break;
                }

                case "listFolder":
                {
                    string folderPath = payload?["path"]?.GetValue<string>() ?? "";
                    string folderSort = payload?["sortBy"]?.GetValue<string>() ?? "modified";
                    int folderLimit = payload?["limit"]?.GetValue<int>() ?? 40;
                    string? id = reqId;
                    RunStaUi(() => SystemDesktopHelper.ListFolderEntries(folderPath, _iconsDir, folderSort, folderLimit),
                        r => SendResponse(id, new { exists = r.Exists, totalCount = r.TotalCount, items = r.Items }));
                    break;
                }

                case "openRecycleBin":
                    SystemDesktopHelper.OpenRecycleBin();
                    SendResponse(reqId, new { ok = true });
                    break;

                case "emptyRecycleBin":
                    RunEmptyRecycleBinAsync(reqId, includeStats: true);
                    break;

                case "runSystemCommand":
                {
                    string sysCmd = payload?["command"]?.GetValue<string>() ?? "";
                    if (sysCmd == "emptyRecycleBin") RunEmptyRecycleBinAsync(reqId, includeStats: false);
                    else SendResponse(reqId, new { ok = SystemDesktopHelper.RunSystemCommand(sysCmd) });
                    break;
                }

                case "pickCustomIcon":
                {
                    string? id = reqId;
                    PostUi(() =>
                    {
                        string? picked = PickCustomIconWithDialog();
                        string imported = string.IsNullOrWhiteSpace(picked) ? "" : SystemDesktopHelper.ImportCustomIconToCache(picked, _iconsDir) ?? "";
                        SendResponse(id, new { iconUrl = imported });
                    });
                    break;
                }

                case "scanShortcuts":
                    RunScanShortcutsOnStaThread(reqId);
                    break;

                case "refreshBackdrop":
                    _ = HandleRefreshBackdropAsync(reqId, payload?["mode"]?.GetValue<string>() ?? "wallpaper", payload?["fullWindow"]?.GetValue<bool>() ?? false);
                    break;

                case "setAutoStart":
                    SetAutoStart(payload?["enabled"]?.GetValue<bool>() ?? false);
                    SendResponse(reqId, new { enabled = IsAutoStartEnabled() });
                    break;

                case "refreshIcon":
                {
                    string? iconPath = payload?["path"]?.GetValue<string>(), id = reqId;
                    RunStaUi(() => !string.IsNullOrWhiteSpace(iconPath) ? IconExtractor.ExtractIconToCache(iconPath, _iconsDir, 256, forceRefresh: true) ?? "" : "",
                        url => SendResponse(id, new { iconUrl = url }));
                    break;
                }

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
                    PostUi(ShutdownApp);
                    break;

                default:
                    SendResponse(reqId, new { ok = false, error = "unknown_type" });
                    break;
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"WebMessage error: {ex.Message}");
            if (!string.IsNullOrEmpty(reqId)) SendResponse(reqId, new { ok = false, error = ex.Message });
        }
    }

    private void PushRecycleBinState(RecycleBinInfo rb)
    {
        _lastRecycleCount = rb.ItemCount;
        _lastRecycleBytes = rb.SizeBytes;
        SendEvent("recycleBinChanged", new { itemCount = rb.ItemCount, sizeBytes = rb.SizeBytes });
    }

    private void RunEmptyRecycleBinAsync(string? reqId, bool includeStats) =>
        RunStaUi(() => (Ok: SystemDesktopHelper.EmptyRecycleBin(), Rb: SystemDesktopHelper.QueryRecycleBin()), res =>
        {
            PushRecycleBinState(res.Rb);
            if (includeStats) SendResponse(reqId, new { ok = res.Ok, itemCount = res.Rb.ItemCount, sizeBytes = res.Rb.SizeBytes });
            else SendResponse(reqId, new { ok = res.Ok });
        });

    private static void RunStaTask(Action work)
    {
        var thread = new Thread(() => { try { work(); } catch { } }) { IsBackground = true };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    private void RunStaUi<T>(Func<T> work, Action<T> onDone) =>
        RunStaTask(() => { var res = work(); PostUi(() => onDone(res)); });

    private void RunBuildAppItemsOnStaThread(IEnumerable<string> paths, Action<List<DockAppItem>> onDone)
    {
        var list = new List<string>(paths);
        RunStaUi(() => BuildAppItems(list), onDone);
    }

    private void RunScanShortcutsOnStaThread(string? reqId)
    {
        if (Interlocked.CompareExchange(ref _scanInFlight, 1, 0) != 0)
        {
            SendResponse(reqId, new { shortcuts = new List<ScannedShortcut>(), busy = true });
            return;
        }
        RunStaUi(() =>
        {
            try { return ShellHelper.ScanSystemShortcuts(_iconsDir); }
            catch { return new List<ScannedShortcut>(); }
            finally { Interlocked.Exchange(ref _scanInFlight, 0); }
        }, scanned => SendResponse(reqId, new { shortcuts = scanned }));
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
        // Under heavy GPU load or minimal mode, return static wallpaper in 0ms instead of blocking on DwmFlush / DXGI!
        if (_perfState.Tier == "minimal" || _perfState.GpuPercent >= 60)
        {
            SendResponse(reqId, new { backdropUrl = _wallpaperUrl, mode = "live", viewport = GetViewportMetrics() });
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
            if (newlyEnabled) await Task.Run(() => { Win32Interop.DwmFlush(); Win32Interop.DwmFlush(); });
            if (_isClosing) return;
            UpdateActualWindowPixelRect();

            long startSeq = _liveBackdropService?.CurrentFrameSeq ?? 0;
            if (fullWindow)
            {
                _fullCaptureUntilTick = Environment.TickCount64 + 2500;
                _liveBackdropService?.UpdateRegion(_winLeftPx, _winTopPx, _winWidthPx, _winHeightPx);
                _liveBackdropService?.RequestFreshFrame();
            }
            else UpdateLiveCaptureRegionFromState();

            for (int wait = 0; wait < 45 && _perfState.Tier != "minimal"; wait++)
            {
                var meta = _liveBackdropService?.GetLatestFrameMeta();
                bool hasBytes = _liveBackdropService?.GetLatestFrameBytes() != null;
                bool isFresh = !fullWindow || (meta != null && meta.Value.Seq > startSeq);
                bool matchesSize = !fullWindow || (meta != null && meta.Value.HeightPx >= _winHeightPx - 32 && meta.Value.WidthPx >= _winWidthPx - 32);
                if (hasBytes && matchesSize && isFresh) break;
                await Task.Delay(18);
            }

            if (_isClosing) return;
            var latestMeta = _liveBackdropService?.GetLatestFrameMeta();
            long seq = latestMeta?.Seq ?? 0;
            SendResponse(reqId, new
            {
                backdropUrl = seq > 0 ? $"https://glassdock.live/frame.jpg?v={seq}" : _wallpaperUrl,
                mode = "live",
                viewport = GetViewportMetrics(),
                captureRect = BuildCaptureRectPayload(latestMeta)
            });
        }
        finally { _liveCaptureGate.Release(); }
    }

    private List<DockAppItem> BuildAppItems(IEnumerable<string> paths) =>
        paths.Where(p => !string.IsNullOrWhiteSpace(p) && (File.Exists(p) || Directory.Exists(p)))
             .Select(p => new DockAppItem
             {
                 Id = Guid.NewGuid().ToString("N")[..10],
                 Name = ShellHelper.GetDisplayName(p),
                 Path = p,
                 IconUrl = IconExtractor.ExtractIconToCache(p, _iconsDir, 256) ?? ""
             }).ToList();

    private T RunModalDialog<T>(Func<T> show)
    {
        _isDialogOpen = true;
        bool prevTopmost = Topmost;
        Topmost = false;
        try { return show(); }
        finally { Topmost = prevTopmost; _isDialogOpen = false; }
    }

    private string[] PickFilesWithDialog() => RunModalDialog(() =>
    {
        var dlg = new Microsoft.Win32.OpenFileDialog
        {
            Title = "选择要添加的程序或文件", Multiselect = true, DereferenceLinks = false,
            Filter = "常用程序与快捷方式 (*.exe;*.lnk;*.bat;*.cmd;*.url)|*.exe;*.lnk;*.bat;*.cmd;*.url|所有文件 (*.*)|*.*"
        };
        return dlg.ShowDialog(this) == true ? dlg.FileNames : [];
    });

    private string? PickFolderWithDialog() => RunModalDialog(() =>
    {
        using var dlg = new WinForms.FolderBrowserDialog { Description = "选择要添加到 GlassDock 的文件夹", UseDescriptionForTitle = true };
        var owner = _hwnd != IntPtr.Zero ? new Win32WindowOwner(_hwnd) : null;
        return (owner != null ? dlg.ShowDialog(owner) : dlg.ShowDialog()) == WinForms.DialogResult.OK ? dlg.SelectedPath : null;
    });

    private string? PickCustomIconWithDialog() => RunModalDialog(() =>
    {
        var dlg = new Microsoft.Win32.OpenFileDialog
        {
            Title = "选择自定义图标图片", Multiselect = false,
            Filter = "图片与图标 (*.png;*.ico;*.jpg;*.jpeg;*.webp;*.bmp)|*.png;*.ico;*.jpg;*.jpeg;*.webp;*.bmp"
        };
        return dlg.ShowDialog(this) == true ? dlg.FileName : null;
    });

    private Dictionary<string, int> BuildRunningDockMap(RunningWindowSnapshot snap, List<DockEntry>? itemsSnapshot = null)
    {
        var map = new Dictionary<string, int>();
        foreach (var entry in itemsSnapshot ?? _config?.Items?.ToList() ?? [])
        {
            if (entry.Type is "app" or "search" && !string.IsNullOrWhiteSpace(entry.Path))
            {
                if (SystemDesktopHelper.ResolveExecutableKey(entry.Path) is { Length: > 0 } exe && snap.CountsByExe.TryGetValue(exe, out int cnt) && cnt > 0)
                    map[entry.Id] = cnt;
            }
            else if (entry.Type == "group" && entry.Children != null)
            {
                int groupRunning = 0;
                foreach (var child in entry.Children)
                {
                    if (SystemDesktopHelper.ResolveExecutableKey(child.Path) is { Length: > 0 } exe && snap.CountsByExe.TryGetValue(exe, out int cnt) && cnt > 0)
                    { map[child.Id] = cnt; groupRunning += cnt; }
                }
                if (groupRunning > 0) map[entry.Id] = groupRunning;
            }
        }
        return map;
    }

    private static string SerializeRunningSig(Dictionary<string, int> map) =>
        map.Count == 0 ? "" : string.Join(";", map.Keys.OrderBy(k => k, StringComparer.Ordinal).Select(k => $"{k}:{map[k]}"));

    private List<RunningAppSummary> BuildRecentRunningApps(
        RunningWindowSnapshot snap, List<DockEntry>? itemsSnapshot = null, int? maxRecentSetting = null, IntPtr? lastExternalFg = null)
    {
        var items = itemsSnapshot ?? _config?.Items?.ToList() ?? [];
        var pinnedMainExes = items
            .Where(e => e.Type is "app" or "search" && !string.IsNullOrWhiteSpace(e.Path))
            .Select(e => SystemDesktopHelper.ResolveExecutableKey(e.Path))
            .Where(k => !string.IsNullOrEmpty(k))
            .ToHashSet(StringComparer.OrdinalIgnoreCase)!;

        var activeKeys = snap.CountsByExe.Where(kv => kv.Value > 0 && !pinnedMainExes.Contains(kv.Key))
            .Select(kv => kv.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);

        List<string> ordered;
        lock (_recentOrderLock)
        {
            _recentAppOrder.RemoveAll(k => !activeKeys.Contains(k));
            foreach (var key in snap.HandlesByExe.Keys)
                if (activeKeys.Contains(key) && !_recentAppOrder.Contains(key, StringComparer.OrdinalIgnoreCase))
                    _recentAppOrder.Add(key);
            ordered = [.. _recentAppOrder];
        }

        int maxItems = Math.Clamp(maxRecentSetting ?? _config?.Settings.MaxRecentApps ?? 10, 4, 16);
        IntPtr fgFallback = lastExternalFg ?? _lastExternalForegroundHwnd;
        IntPtr effectiveFg = snap.ForegroundHwnd != IntPtr.Zero && snap.ForegroundHwnd != _hwnd ? snap.ForegroundHwnd : fgFallback;

        var list = new List<RunningAppSummary>();
        foreach (string key in ordered)
        {
            if (list.Count >= maxItems) break;
            if (!snap.HandlesByExe.TryGetValue(key, out var handles) || handles.Count == 0) continue;

            IntPtr primaryHwnd = handles[0];
            snap.ExePathsByKey.TryGetValue(key, out string? exePath);
            if (!_recentIconCache.TryGetValue(key, out string? iconUrl) || string.IsNullOrEmpty(iconUrl))
            {
                iconUrl = IconExtractor.ExtractWindowIconToCache(primaryHwnd, exePath, key, _iconsDir, 256) ?? "";
                if (!string.IsNullOrEmpty(iconUrl)) _recentIconCache[key] = iconUrl;
            }

            list.Add(new RunningAppSummary
            {
                AppKey = key,
                Name = SystemDesktopHelper.ResolveFriendlyAppName(key, exePath, primaryHwnd),
                ExePath = exePath ?? "",
                IconUrl = iconUrl,
                WindowCount = handles.Count,
                HasForeground = effectiveFg != IntPtr.Zero && handles.Contains(effectiveFg),
                PrimaryHwnd = primaryHwnd.ToInt64()
            });
        }
        return list;
    }

    private static string SerializeRecentSig(List<RunningAppSummary> apps) =>
        apps.Count == 0 ? "" : string.Join("|", apps.Select(a => $"{a.AppKey}:{a.WindowCount}:{(a.HasForeground ? 1 : 0)}:{a.IconUrl}"));

    private void TriggerBackgroundSystemStateScan(bool includeFullscreenAndRecycle)
    {
        if (_isClosing || _hwnd == IntPtr.Zero || !IsVisible) return;
        if (Interlocked.Exchange(ref _systemStateScanInFlight, 1) == 1) return;

        uint webPid = WebViewPid;
        IntPtr dockHwnd = _hwnd, lastFg = _lastExternalForegroundHwnd;
        var s = _config.Settings;
        bool isDialogOpen = _isDialogOpen, autoHideFs = s.AutoHideFullscreen, needRunning = s.ShowRunningIndicators;
        bool needRecent = s.ShowRecentApps, showRb = s.ShowRecycleBin;
        int maxRecent = s.MaxRecentApps;
        string perfMode = s.PerformanceMode;
        var itemsSnapshot = _config.Items.ToList();

        _ = Task.Run(() =>
        {
            try
            {
                if (includeFullscreenAndRecycle) Win32Interop.EnsureWebViewCompanionWindowsClickThrough(webPid);

                bool? nextFs = includeFullscreenAndRecycle
                    ? autoHideFs && !isDialogOpen && SystemDesktopHelper.IsFullscreenForegroundActive(dockHwnd, _currentPid, webPid)
                    : null;
                PerformanceState? nextPerf = includeFullscreenAndRecycle ? _loadMonitor.Sample(perfMode) : null;
                var snap = (needRunning || needRecent) ? SystemDesktopHelper.SnapshotRunningApps(_currentPid, webPid) : null;
                var runningMap = needRunning && snap != null ? BuildRunningDockMap(snap, itemsSnapshot) : null;
                string runningSig = runningMap != null ? SerializeRunningSig(runningMap) : "";
                var recentList = needRecent && snap != null ? BuildRecentRunningApps(snap, itemsSnapshot, maxRecent, lastFg) : null;
                string recentSig = recentList != null ? SerializeRecentSig(recentList) : "";
                RecycleBinInfo? rb = includeFullscreenAndRecycle && showRb ? SystemDesktopHelper.QueryRecycleBin() : null;

                PostUi(() =>
                {
                    if (nextFs.HasValue && nextFs.Value != _isFullscreenActive)
                    {
                        _isFullscreenActive = nextFs.Value;
                        UpdateLiveBackdropPauseState();
                        SendEvent("fullscreenChanged", new { active = _isFullscreenActive });
                    }
                    if (nextPerf.HasValue) ApplyPerformanceState(nextPerf.Value);

                    if (needRunning && runningMap != null)
                    {
                        if (runningSig != _lastRunningSig) { _lastRunningSig = runningSig; SendEvent("runningAppsChanged", new { apps = runningMap }); }
                    }
                    else if (!string.IsNullOrEmpty(_lastRunningSig))
                    { _lastRunningSig = ""; SendEvent("runningAppsChanged", new { apps = new Dictionary<string, int>() }); }

                    if (needRecent && recentList != null)
                    {
                        if (recentSig != _lastRecentSig) { _lastRecentSig = recentSig; SendEvent("recentAppsChanged", new { apps = recentList }); }
                    }
                    else if (!string.IsNullOrEmpty(_lastRecentSig))
                    {
                        _lastRecentSig = "";
                        lock (_recentOrderLock) _recentAppOrder.Clear();
                        SendEvent("recentAppsChanged", new { apps = new List<RunningAppSummary>() });
                    }

                    if (rb != null && (rb.ItemCount != _lastRecycleCount || rb.SizeBytes != _lastRecycleBytes))
                        PushRecycleBinState(rb);
                }, DispatcherPriority.Normal);
            }
            catch { }
            finally { Interlocked.Exchange(ref _systemStateScanInFlight, 0); }
        });
    }

    private void StartSystemStateLoop()
    {
        _systemStateTimer = new DispatcherTimer(DispatcherPriority.Normal) { Interval = TimeSpan.FromMilliseconds(950) };
        _systemStateTimer.Tick += (_, _) => TriggerBackgroundSystemStateScan(includeFullscreenAndRecycle: true);
        _systemStateTimer.Start();
    }

    private object GetViewportMetrics() => new
    {
        screenWidth = _screenWidthPx / _dpiX, screenHeight = _screenHeightPx / _dpiY,
        winLeft = _winLeftPx / _dpiX, winTop = _winTopPx / _dpiY,
        winWidth = _winWidthPx / _dpiX, winHeight = _winHeightPx / _dpiY, dpiScale = _dpiX
    };

    private void PostWebMessage(object message)
    {
        if (_isClosing || WebView.CoreWebView2 == null) return;
        WebView.CoreWebView2.PostWebMessageAsString(JsonSerializer.Serialize(message, JsonOpts));
    }

    private void SendResponse(string? reqId, object payload)
    {
        if (!string.IsNullOrEmpty(reqId)) PostWebMessage(new { type = "response", id = reqId, payload });
    }

    private void SendEvent(string eventName, object payload) =>
        PostWebMessage(new { type = "event", name = eventName, payload });

    private void SetClickThroughCached(bool clickThrough)
    {
        if (_hwnd == IntPtr.Zero || _isClickThrough == clickThrough) return;
        _isClickThrough = clickThrough;
        Win32Interop.SetClickThrough(_hwnd, clickThrough);
    }

    private void StartHitTestLoop()
    {
        // Use Input priority (NOT Render) so mouse hit-testing & click-through never stall when GPU is at 99%!
        _hitTestTimer = new DispatcherTimer(DispatcherPriority.Input) { Interval = TimeSpan.FromMilliseconds(8) };
        _hitTestTimer.Tick += (_, _) =>
        {
            if (_isClosing || _hwnd == IntPtr.Zero || !IsVisible) return;

            IntPtr extFg = SystemDesktopHelper.GetExternalForegroundWindow(_hwnd, _currentPid, WebViewPid);
            if (extFg != IntPtr.Zero) _lastExternalForegroundHwnd = extFg;
            if (!Win32Interop.GetCursorPos(out var pt)) return;

            bool isMouseDown = Win32Interop.IsMouseButtonDown();
            bool cursorMoved = pt.X != _lastCursorX || pt.Y != _lastCursorY;
            (_lastCursorX, _lastCursorY) = (pt.X, pt.Y);

            int hotZonePx = (int)Math.Ceiling(200 * _dpiY);
            bool nearDock = pt.Y >= _workBottomPx - hotZonePx;
            if (!cursorMoved && !isMouseDown && !_hasOpenOverlay && !nearDock && Environment.TickCount64 > _clickThroughGraceUntil)
            {
                if (++_idleTicks > 180 && _hitTestTimer.Interval.TotalMilliseconds < 20)
                    _hitTestTimer.Interval = TimeSpan.FromMilliseconds(24);
            }
            else
            {
                _idleTicks = 0;
                if (_hitTestTimer.Interval.TotalMilliseconds > 10) _hitTestTimer.Interval = TimeSpan.FromMilliseconds(8);
            }

            double dipX = (pt.X - _winLeftPx) / _dpiX, dipY = (pt.Y - _winTopPx) / _dpiY;
            bool insideInteractive = _interactiveRects.Any(r => dipX >= r.X && dipX <= r.X + r.Width && dipY >= r.Y && dipY <= r.Y + r.Height);

            if (isMouseDown && !_wasMouseDown && insideInteractive) _draggingInside = true;
            else if (!isMouseDown) _draggingInside = false;

            if (_wasInsideInteractive && !insideInteractive && !_draggingInside)
            {
                HideWindowPeek();
                SendEvent("pointerLeftDock", new { });
            }
            _wasInsideInteractive = insideInteractive;

            bool withinX = pt.X >= _winLeftPx && pt.X <= _winLeftPx + _winWidthPx;
            int triggerBandPx = (int)Math.Ceiling(6 * _dpiY);
            int hideOffsetPx = (int)Math.Ceiling(Math.Max(148.0, _config.Settings.BottomMargin + _config.Settings.IconSize + 96.0) * _dpiY);
            bool atBottomTrigger = withinX && pt.Y >= _workBottomPx - triggerBandPx && pt.Y <= _workBottomPx + triggerBandPx;

            if (_config.Settings.AutoHide)
            {
                if (atBottomTrigger && !_edgeTriggered && Environment.TickCount64 >= _edgeRetriggerBlockedUntil)
                {
                    _edgeTriggered = true;
                    _clickThroughGraceUntil = Environment.TickCount64 + 480;
                    _dockVisibleForLive = true;
                    UpdateLiveBackdropPauseState();
                    SendEvent("edgeHover", new { active = true });
                }
                else if (_edgeTriggered && !insideInteractive && !_hasOpenOverlay &&
                         (!withinX || pt.Y < _workBottomPx - hideOffsetPx || pt.Y > _workBottomPx + triggerBandPx * 2))
                {
                    _edgeTriggered = false;
                    SendEvent("edgeHover", new { active = false });
                }
            }

            bool shouldBlockClickThrough = _isDialogOpen || insideInteractive || _draggingInside || Environment.TickCount64 <= _clickThroughGraceUntil;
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
                    HideWindowPeek();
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
        try { return _trayMenu is { Visible: true } && _trayMenu.Bounds.Contains(pt.X, pt.Y); }
        catch { return false; }
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e) =>
        PostUi(() => { PositionWindowOnPrimaryScreen(); RefreshWallpaperAssetAsync(pushEvent: true); });

    private void OnUserPreferenceChanged(object sender, UserPreferenceChangedEventArgs e)
    {
        if (e.Category == UserPreferenceCategory.Desktop) PostUi(() => RefreshWallpaperAssetAsync(pushEvent: true));
        else if (e.Category == UserPreferenceCategory.General) PostUi(() => SendEvent("systemThemeChanged", new { systemLight = Win32Interop.IsSystemLightTheme() }));
    }

    private static Stream? OpenEmbeddedAppIconStream() =>
        System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("GlassDock.Assets.app.ico");

    private void SetupTrayIcon()
    {
        try
        {
            using var s = OpenEmbeddedAppIconStream();
            if (s != null) Icon = System.Windows.Media.Imaging.BitmapFrame.Create(s, System.Windows.Media.Imaging.BitmapCreateOptions.None, System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);
        }
        catch { }

        _trayMenu = new WinForms.ContextMenuStrip();
        WinForms.ToolStripMenuItem AddItem(string text, Action click)
        {
            var item = new WinForms.ToolStripMenuItem(text);
            item.Click += (_, _) => click();
            _trayMenu.Items.Add(item);
            return item;
        }

        AddItem("显示 / 隐藏 Win Dock", () => PostUi(() => { if (IsVisible) Hide(); else EnsureWindowShown(); }));
        AddItem("刷新壁纸背景", () => PostUi(() => RefreshWallpaperAssetAsync(pushEvent: true)));
        AddItem("打开配置目录 (data)", () => ShellHelper.OpenInExplorer(_dataDir));
        _trayMenu.Items.Add(new WinForms.ToolStripSeparator());

        _trayAutoStartItem = new WinForms.ToolStripMenuItem("开机自动启动") { CheckOnClick = true, Checked = IsAutoStartEnabled() };
        _trayAutoStartItem.Click += (_, _) =>
        {
            SetAutoStart(_trayAutoStartItem.Checked);
            bool actual = IsAutoStartEnabled();
            _trayAutoStartItem.Checked = actual;
            PostUi(() => SendEvent("autoStartChanged", new { enabled = actual }));
        };
        _trayMenu.Items.Add(_trayAutoStartItem);
        _trayMenu.Items.Add(new WinForms.ToolStripSeparator());
        AddItem("退出 Win Dock", () => PostUi(ShutdownApp));
        _trayMenu.Opening += (_, _) => { if (_trayAutoStartItem != null) _trayAutoStartItem.Checked = IsAutoStartEnabled(); };

        Icon trayIconImg;
        try { using var s = OpenEmbeddedAppIconStream(); trayIconImg = s != null ? new Icon(s) : SystemIcons.Application; }
        catch { trayIconImg = SystemIcons.Application; }

        _trayIcon = new WinForms.NotifyIcon { Icon = trayIconImg, Text = "Win Dock 液态玻璃桌面", Visible = true, ContextMenuStrip = _trayMenu };
        _trayIcon.DoubleClick += (_, _) => PostUi(EnsureWindowShown);
    }

    private static bool IsAutoStartEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(AutoStartRegistryKey, false);
            if (key?.GetValue(AutoStartAppName) is not string val || string.IsNullOrWhiteSpace(val)) return false;
            string cleaned = val.Trim().Trim('"');
            string? currentExe = Environment.ProcessPath;
            return File.Exists(cleaned) && !string.IsNullOrWhiteSpace(currentExe) &&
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
            if (enabled && Environment.ProcessPath is { Length: > 0 } exe && File.Exists(exe))
                key.SetValue(AutoStartAppName, $"\"{exe}\"");
            else if (!enabled)
                key.DeleteValue(AutoStartAppName, false);
        }
        catch { }
    }

    private void MainWindow_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (!_reallyExit)
        {
            e.Cancel = true;
            HideWindowPeek();
            Hide();
            return;
        }

        _isClosing = true;
        _loadMonitor.Dispose();
        _windowPeekOverlay.Dispose();
        _hitTestTimer?.Stop();
        _systemStateTimer?.Stop();
        if (_hotkeyRegistered && _hwnd != IntPtr.Zero) { Win32Interop.UnregisterHotKey(_hwnd, HotkeySearchId); _hotkeyRegistered = false; }
        _hwndSource?.RemoveHook(WndProc);
        SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
        SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;

        if (_trayIcon != null) { _trayIcon.Visible = false; _trayIcon.Dispose(); _trayIcon = null; }
        _trayMenu?.Dispose(); _trayMenu = null;
        _liveBackdropService?.Dispose(); _liveBackdropService = null;
        WebView?.Dispose();
        _liveCaptureGate.Dispose();
    }
}
