using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using GlassDock.Models;

namespace GlassDock.Native;

public sealed record RunningWindowSnapshot(
    Dictionary<string, int> CountsByExe,
    Dictionary<string, List<IntPtr>> HandlesByExe,
    Dictionary<string, string> ExePathsByKey,
    IntPtr ForegroundHwnd);

public sealed class RunningAppSummary
{
    public string AppKey { get; set; } = "";
    public string Name { get; set; } = "";
    public string ExePath { get; set; } = "";
    public string IconUrl { get; set; } = "";
    public int WindowCount { get; set; }
    public bool HasForeground { get; set; }
    public long PrimaryHwnd { get; set; }
}

public sealed class AppWindowInfo
{
    public long Hwnd { get; set; }
    public string Title { get; set; } = "";
    public bool IsMinimized { get; set; }
    public bool IsForeground { get; set; }
    public string ThumbnailDataUrl { get; set; } = "";
}

public sealed record RecycleBinInfo(long ItemCount, long SizeBytes);

public static class SystemDesktopHelper
{
    private const int GwlStyle = -16, WsCaption = 0x00C00000, WsThickFrame = 0x00040000;
    private const int WmClose = 0x0010, DwmwaCloaked = 14, WsExAppWindow = 0x00040000;
    private const uint PwRenderFullContent = 0x00000002, ProcessQueryLimitedInfo = 0x1000, GwOwner = 4;

    private static readonly ConcurrentDictionary<string, string> ShortcutExeCache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentDictionary<string, string> FriendlyNameCache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentDictionary<long, (string DataUrl, long TickMs)> LastThumbnailCache = new();

    private static readonly HashSet<string> ShellIgnoreExes = new(StringComparer.OrdinalIgnoreCase)
    {
        "textinputhost.exe", "searchhost.exe", "searchapp.exe", "startmenuexperiencehost.exe",
        "shellexperiencehost.exe", "lockapp.exe", "systemsettingsbroker.exe", "applicationframehost.exe",
        "nvidia overlay.exe", "gamebar.exe", "widgets.exe", "widgetservice.exe", "crossdeviceresume.exe"
    };

    private static readonly Dictionary<string, string> KnownAppFriendlyNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ["explorer.exe"] = "文件资源管理器", ["notepad.exe"] = "记事本", ["mspaint.exe"] = "画图",
        ["calc.exe"] = "计算器", ["calculatorapp.exe"] = "计算器", ["systemsettings.exe"] = "设置",
        ["windowsterminal.exe"] = "终端", ["cmd.exe"] = "命令提示符", ["powershell.exe"] = "PowerShell",
        ["pwsh.exe"] = "PowerShell", ["taskmgr.exe"] = "任务管理器", ["snippingtool.exe"] = "截图工具",
        ["screenclippinghost.exe"] = "截图工具", ["photos.exe"] = "照片", ["microsoft.photos.exe"] = "照片",
        ["winstore.app.exe"] = "Microsoft Store"
    };

    private static readonly HashSet<string> ShellIgnoreClasses = new(StringComparer.OrdinalIgnoreCase)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "NotifyIconOverflowWindow",
        "Windows.UI.Core.CoreWindow", "MultitaskingViewFrame", "ForegroundStaging", "TaskListThumbnailWnd"
    };

    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    private struct QueryRecycleInfo { public int CbSize; public long SizeBytes, ItemCount; }

    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static extern bool EnumChildWindows(IntPtr hWndParent, Win32Interop.EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static extern bool LockWorkStation();
    [DllImport("powrprof.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] private static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);
    [DllImport("kernel32.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] private static extern bool CloseHandle(IntPtr hObject);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern int SHQueryRecycleBin(string? pszRootPath, ref QueryRecycleInfo pSHQueryRBInfo);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern int SHEmptyRecycleBin(IntPtr hwnd, string? pszRootPath, uint dwFlags);

    private static string GetWindowClass(IntPtr hWnd)
    {
        var sb = new StringBuilder(96);
        return Win32Interop.GetClassName(hWnd, sb, sb.Capacity) > 0 ? sb.ToString() : "";
    }

    private static bool IsOwnProcess(uint pid, uint dockPid, uint webViewPid) =>
        pid == 0 || pid == dockPid || (webViewPid != 0 && pid == webViewPid);

    private static void BringToFront(IntPtr hWnd)
    {
        Win32Interop.ShowWindow(hWnd, Win32Interop.IsIconic(hWnd) ? Win32Interop.SW_RESTORE : Win32Interop.SW_SHOW);
        Win32Interop.SetForegroundWindow(hWnd);
    }

    /// <summary>Detects whether the current foreground app is running true fullscreen on the same monitor as the Dock.</summary>
    public static bool IsFullscreenForegroundActive(IntPtr dockHwnd, uint dockPid, uint webViewPid)
    {
        if (dockHwnd == IntPtr.Zero) return false;
        IntPtr fg = GetExternalForegroundWindow(dockHwnd, dockPid, webViewPid);
        if (fg == IntPtr.Zero) return false;

        IntPtr dockMon = Win32Interop.MonitorFromWindow(dockHwnd, Win32Interop.MONITOR_DEFAULTTONEAREST);
        IntPtr fgMon = Win32Interop.MonitorFromWindow(fg, Win32Interop.MONITOR_DEFAULTTONEAREST);
        if (dockMon == IntPtr.Zero || dockMon != fgMon) return false;

        var mi = new Win32Interop.MONITORINFO { cbSize = Marshal.SizeOf<Win32Interop.MONITORINFO>() };
        if (!Win32Interop.GetMonitorInfo(fgMon, ref mi) || !Win32Interop.GetWindowRect(fg, out var rect)) return false;

        bool covers = rect.Left <= mi.rcMonitor.Left + 2 && rect.Top <= mi.rcMonitor.Top + 2 &&
                      rect.Right >= mi.rcMonitor.Right - 2 && rect.Bottom >= mi.rcMonitor.Bottom - 2;
        if (!covers) return false;

        bool workEqualsMon = mi.rcWork.Left == mi.rcMonitor.Left && mi.rcWork.Top == mi.rcMonitor.Top &&
                             mi.rcWork.Right == mi.rcMonitor.Right && mi.rcWork.Bottom == mi.rcMonitor.Bottom;
        if (workEqualsMon)
        {
            int style = Win32Interop.GetWindowLong(fg, GwlStyle);
            if ((style & WsCaption) == WsCaption && (style & WsThickFrame) == WsThickFrame) return false;
        }
        return true;
    }

    public static IntPtr GetExternalForegroundWindow(IntPtr dockHwnd, uint dockPid, uint webViewPid)
    {
        IntPtr fg = GetForegroundWindow();
        if (fg == IntPtr.Zero || fg == dockHwnd) return IntPtr.Zero;
        Win32Interop.GetWindowThreadProcessId(fg, out uint fgPid);
        if (IsOwnProcess(fgPid, dockPid, webViewPid)) return IntPtr.Zero;
        string cls = GetWindowClass(fg);
        return !string.IsNullOrEmpty(cls) && ShellIgnoreClasses.Contains(cls) ? IntPtr.Zero : fg;
    }

    public static RunningWindowSnapshot SnapshotRunningApps(uint dockPid, uint webViewPid)
    {
        var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var handles = new Dictionary<string, List<IntPtr>>(StringComparer.OrdinalIgnoreCase);
        var exePaths = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var pidCache = new Dictionary<uint, (string? ExeName, string? FullPath)>();
        IntPtr fgHwnd = GetForegroundWindow();

        (string? ExeName, string? FullPath) GetProc(uint p) =>
            pidCache.TryGetValue(p, out var info) ? info : pidCache[p] = TryGetProcessInfo(p);

        Win32Interop.EnumWindows((hWnd, _) =>
        {
            if (!IsWindowVisible(hWnd) || GetWindowTextLength(hWnd) <= 0) return true;

            int exStyle = Win32Interop.GetWindowLong(hWnd, Win32Interop.GWL_EXSTYLE);
            if ((exStyle & Win32Interop.WS_EX_TOOLWINDOW) != 0) return true;
            bool isAppWindow = (exStyle & WsExAppWindow) != 0;
            if (!isAppWindow && ((exStyle & Win32Interop.WS_EX_NOACTIVATE) != 0 || GetWindow(hWnd, GwOwner) != IntPtr.Zero))
                return true;
            if (Win32Interop.DwmGetWindowAttribute(hWnd, DwmwaCloaked, out int cloaked, sizeof(int)) == 0 && cloaked != 0)
                return true;

            Win32Interop.GetWindowThreadProcessId(hWnd, out uint pid);
            if (IsOwnProcess(pid, dockPid, webViewPid)) return true;

            string className = GetWindowClass(hWnd);
            if (!string.IsNullOrEmpty(className) && ShellIgnoreClasses.Contains(className)) return true;

            var (exeName, fullPath) = GetProc(pid);
            if (string.IsNullOrEmpty(exeName)) return true;

            // Unwrap UWP/WinUI apps hosted inside ApplicationFrameHost.exe via their CoreWindow child PID
            if (exeName.Equals("applicationframehost.exe", StringComparison.OrdinalIgnoreCase))
            {
                uint realPid = TryResolveUwpRealProcessId(hWnd, pid);
                if (realPid == 0) return true;
                (exeName, fullPath) = GetProc(realPid);
                if (string.IsNullOrEmpty(exeName)) return true;
            }

            if (ShellIgnoreExes.Contains(exeName)) return true;
            if (exeName.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase) &&
                !className.Equals("CabinetWClass", StringComparison.OrdinalIgnoreCase) &&
                !className.Equals("ExploreWClass", StringComparison.OrdinalIgnoreCase))
                return true;

            counts[exeName] = counts.TryGetValue(exeName, out int c) ? c + 1 : 1;
            if (!handles.TryGetValue(exeName, out var list)) handles[exeName] = list = [];
            list.Add(hWnd);
            if (!string.IsNullOrEmpty(fullPath)) exePaths.TryAdd(exeName, fullPath);
            return true;
        }, IntPtr.Zero);

        return new RunningWindowSnapshot(counts, handles, exePaths, fgHwnd);
    }

    private static uint TryResolveUwpRealProcessId(IntPtr frameHwnd, uint hostPid)
    {
        uint foundPid = 0;
        EnumChildWindows(frameHwnd, (child, _) =>
        {
            Win32Interop.GetWindowThreadProcessId(child, out uint cpid);
            if (cpid != 0 && cpid != hostPid) { foundPid = cpid; return false; }
            return true;
        }, IntPtr.Zero);
        return foundPid;
    }

    public static string ResolveFriendlyAppName(string appKey, string? exeFullPath, IntPtr primaryHwnd)
    {
        if (string.IsNullOrWhiteSpace(appKey)) return "应用程序";
        if (KnownAppFriendlyNames.TryGetValue(appKey, out var known)) return known;

        string cacheKey = !string.IsNullOrWhiteSpace(exeFullPath) ? exeFullPath : appKey;
        if (FriendlyNameCache.TryGetValue(cacheKey, out var cached) && !string.IsNullOrWhiteSpace(cached))
            return cached;

        string? resolved = null;
        if (!string.IsNullOrWhiteSpace(exeFullPath) && File.Exists(exeFullPath))
        {
            try
            {
                var vi = FileVersionInfo.GetVersionInfo(exeFullPath);
                string? desc = vi.FileDescription?.Trim(), prod = vi.ProductName?.Trim();
                resolved = !string.IsNullOrWhiteSpace(desc) && desc.Length <= 40 ? desc
                    : !string.IsNullOrWhiteSpace(prod) && prod.Length <= 40 ? prod : null;
            }
            catch { }
        }

        if (string.IsNullOrWhiteSpace(resolved) && primaryHwnd != IntPtr.Zero && Win32Interop.IsWindow(primaryHwnd))
        {
            var sb = new StringBuilder(256);
            if (GetWindowText(primaryHwnd, sb, sb.Capacity) > 0)
            {
                string title = sb.ToString().Trim();
                if (!string.IsNullOrWhiteSpace(title))
                {
                    int sep = title.LastIndexOf(" - ", StringComparison.Ordinal);
                    resolved = sep > 0 && sep + 3 < title.Length ? title[(sep + 3)..].Trim() : title;
                    if (resolved.Length > 36) resolved = resolved[..36];
                }
            }
        }

        resolved = string.IsNullOrWhiteSpace(resolved) ? Path.GetFileNameWithoutExtension(appKey) : resolved;
        if (!string.IsNullOrWhiteSpace(resolved)) FriendlyNameCache[cacheKey] = resolved;
        return resolved;
    }

    public static string? ResolveExecutableKey(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        string trimmed = path.Trim();
        return Path.GetExtension(trimmed).ToLowerInvariant() switch
        {
            ".exe" => Path.GetFileName(trimmed).ToLowerInvariant(),
            ".lnk" => ShortcutExeCache.GetOrAdd(trimmed, ResolveLnkTargetExe),
            _ => null
        };
    }

    private static string ResolveLnkTargetExe(string lnkPath)
    {
        try
        {
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            dynamic? shell = shellType != null ? Activator.CreateInstance(shellType) : null;
            if (shell == null) return "";
            try
            {
                string? target = shell.CreateShortcut(lnkPath).TargetPath as string;
                if (!string.IsNullOrWhiteSpace(target) && target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                    return Path.GetFileName(target).ToLowerInvariant();
            }
            finally { try { Marshal.FinalReleaseComObject(shell); } catch { } }
        }
        catch { }
        return "";
    }

    public static (bool Handled, string Action) TryActivateOrToggleApp(string itemPath, RunningWindowSnapshot snapshot, IntPtr lastExternalFg) =>
        ResolveExecutableKey(itemPath) is { Length: > 0 } key
            ? TryActivateOrToggleAppByKey(key, snapshot, lastExternalFg)
            : (false, "none");

    public static (bool Handled, string Action) TryActivateOrToggleAppByKey(string exeKey, RunningWindowSnapshot snapshot, IntPtr lastExternalFg)
    {
        if (string.IsNullOrEmpty(exeKey) || !snapshot.HandlesByExe.TryGetValue(exeKey, out var list) || list.Count == 0)
            return (false, "none");

        IntPtr currentFg = GetForegroundWindow();
        IntPtr effectiveFg = list.Contains(currentFg) ? currentFg : list.Contains(lastExternalFg) ? lastExternalFg : IntPtr.Zero;

        if (list.Count == 1)
        {
            IntPtr only = list[0];
            if (only == effectiveFg && !Win32Interop.IsIconic(only))
            {
                CacheThumbnailBeforeMinimize(only);
                Win32Interop.ShowWindow(only, Win32Interop.SW_MINIMIZE);
                return (true, "minimized");
            }
            BringToFront(only);
            return (true, "activated");
        }

        int fgIdx = effectiveFg != IntPtr.Zero ? list.IndexOf(effectiveFg) : -1;
        BringToFront(fgIdx >= 0 ? list[(fgIdx + 1) % list.Count] : list[0]);
        return (true, "activated");
    }

    public static List<AppWindowInfo> ListAppWindows(string itemPath, RunningWindowSnapshot snapshot, IntPtr lastExternalFg) =>
        ResolveExecutableKey(itemPath) is { Length: > 0 } key
            ? ListAppWindowsByKey(key, snapshot, lastExternalFg)
            : [];

    public static List<AppWindowInfo> ListAppWindowsByKey(string exeKey, RunningWindowSnapshot snapshot, IntPtr lastExternalFg)
    {
        if (string.IsNullOrEmpty(exeKey) || !snapshot.HandlesByExe.TryGetValue(exeKey, out var list) || list.Count == 0)
            return [];

        IntPtr currentFg = GetForegroundWindow();
        IntPtr effectiveFg = list.Contains(currentFg) ? currentFg : lastExternalFg;
        long nowTick = Environment.TickCount64;

        var candidates = new List<(IntPtr Hwnd, long Key, string Title, bool Minimized, bool Foreground)>();
        var sb = new StringBuilder(256);
        foreach (IntPtr hWnd in list.Take(10))
        {
            if (!Win32Interop.IsWindow(hWnd)) continue;
            sb.Clear();
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString().Trim();
            if (string.IsNullOrEmpty(title)) continue;
            bool minimized = Win32Interop.IsIconic(hWnd);
            candidates.Add((hWnd, hWnd.ToInt64(), title, minimized, hWnd == effectiveFg && !minimized));
        }

        var thumbs = new string[candidates.Count];
        var needCapture = new List<int>();
        for (int i = 0; i < candidates.Count; i++)
        {
            var c = candidates[i];
            if (c.Minimized)
                thumbs[i] = LastThumbnailCache.TryGetValue(c.Key, out var cached) ? cached.DataUrl : "";
            else if (LastThumbnailCache.TryGetValue(c.Key, out var cached) && !string.IsNullOrEmpty(cached.DataUrl) && nowTick - cached.TickMs < 1500)
                thumbs[i] = cached.DataUrl;
            else
                needCapture.Add(i);
        }

        void CaptureIndex(int idx)
        {
            var c = candidates[idx];
            string thumb = CaptureWindowThumbnailDataUrl(c.Hwnd, 260, 156);
            if (!string.IsNullOrEmpty(thumb)) StoreCachedThumbnail(c.Key, thumb);
            thumbs[idx] = thumb;
        }

        if (needCapture.Count == 1) CaptureIndex(needCapture[0]);
        else if (needCapture.Count > 1)
            Parallel.ForEach(needCapture, new ParallelOptions { MaxDegreeOfParallelism = 3 }, CaptureIndex);

        return candidates.Select((c, i) => new AppWindowInfo
        {
            Hwnd = c.Key, Title = c.Title, IsMinimized = c.Minimized,
            IsForeground = c.Foreground, ThumbnailDataUrl = thumbs[i] ?? ""
        }).ToList();
    }

    public static int CloseAllAppWindows(string appKey, RunningWindowSnapshot snapshot) =>
        !string.IsNullOrWhiteSpace(appKey) && snapshot.HandlesByExe.TryGetValue(appKey, out var list)
            ? list.Count(CloseWindow) : 0;

    private static void CacheThumbnailBeforeMinimize(IntPtr hWnd)
    {
        try
        {
            if (hWnd == IntPtr.Zero || !Win32Interop.IsWindow(hWnd) || Win32Interop.IsIconic(hWnd)) return;
            string thumb = CaptureWindowThumbnailDataUrl(hWnd, 260, 156);
            if (!string.IsNullOrEmpty(thumb)) StoreCachedThumbnail(hWnd.ToInt64(), thumb);
        }
        catch { }
    }

    private static void StoreCachedThumbnail(long hwndKey, string thumbDataUrl)
    {
        LastThumbnailCache[hwndKey] = (thumbDataUrl, Environment.TickCount64);
        if (LastThumbnailCache.Count <= 64) return;
        foreach (long key in LastThumbnailCache.Keys.ToList())
            if (!Win32Interop.IsWindow(new IntPtr(key))) LastThumbnailCache.TryRemove(key, out _);
    }

    public static string ActivateOrToggleWindow(IntPtr hWnd, IntPtr lastExternalFg, bool toggleMinimize)
    {
        if (hWnd == IntPtr.Zero || !Win32Interop.IsWindow(hWnd)) return "missing";
        IntPtr currentFg = GetForegroundWindow();
        if (toggleMinimize && (hWnd == currentFg || hWnd == lastExternalFg) && !Win32Interop.IsIconic(hWnd))
        {
            Win32Interop.ShowWindow(hWnd, Win32Interop.SW_MINIMIZE);
            return "minimized";
        }
        BringToFront(hWnd);
        return "activated";
    }

    public static bool MinimizeWindow(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero || !Win32Interop.IsWindow(hWnd)) return false;
        CacheThumbnailBeforeMinimize(hWnd);
        return Win32Interop.ShowWindow(hWnd, Win32Interop.SW_MINIMIZE);
    }

    public static bool CloseWindow(IntPtr hWnd) =>
        hWnd != IntPtr.Zero && Win32Interop.IsWindow(hWnd) && Win32Interop.PostMessage(hWnd, WmClose, IntPtr.Zero, IntPtr.Zero);

    private static string CaptureWindowThumbnailDataUrl(IntPtr hWnd, int maxW, int maxH)
    {
        try
        {
            if (!Win32Interop.GetWindowRect(hWnd, out var rect)) return "";
            int w = rect.Width, h = rect.Height;
            if (w < 32 || h < 32 || w > 8000 || h > 5000) return "";

            using var fullBmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
            bool captured;
            using (var g = Graphics.FromImage(fullBmp))
            {
                IntPtr hdc = g.GetHdc();
                try { captured = PrintWindow(hWnd, hdc, PwRenderFullContent) || PrintWindow(hWnd, hdc, 0); }
                finally { g.ReleaseHdc(hdc); }
            }
            if (!captured) return "";

            double scale = Math.Min((double)maxW / w, (double)maxH / h);
            int tw = Math.Max(1, (int)Math.Round(w * scale)), th = Math.Max(1, (int)Math.Round(h * scale));
            using var thumbBmp = new Bitmap(tw, th, PixelFormat.Format24bppRgb);
            using (var tg = Graphics.FromImage(thumbBmp))
            {
                tg.InterpolationMode = InterpolationMode.Bilinear;
                tg.CompositingQuality = CompositingQuality.HighSpeed;
                tg.DrawImage(fullBmp, 0, 0, tw, th);
            }

            using var ms = new MemoryStream();
            Win32Interop.SaveJpeg(thumbBmp, ms, 76L);
            return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch { return ""; }
    }

    private static (string? ExeName, string? FullPath) TryGetProcessInfo(uint pid)
    {
        IntPtr hProc = OpenProcess(ProcessQueryLimitedInfo, false, pid);
        if (hProc != IntPtr.Zero)
        {
            try
            {
                var sb = new StringBuilder(512);
                int len = sb.Capacity;
                if (QueryFullProcessImageName(hProc, 0, sb, ref len) && len > 0)
                {
                    string full = sb.ToString(0, len);
                    return (Path.GetFileName(full).ToLowerInvariant(), full);
                }
            }
            finally { CloseHandle(hProc); }
        }

        try
        {
            using var p = Process.GetProcessById((int)pid);
            string? exe = string.IsNullOrWhiteSpace(p.ProcessName) ? null : $"{p.ProcessName.ToLowerInvariant()}.exe";
            string? full = null;
            try { full = p.MainModule?.FileName; } catch { }
            return (exe, full);
        }
        catch { return (null, null); }
    }

    public static RecycleBinInfo QueryRecycleBin()
    {
        try
        {
            var info = new QueryRecycleInfo { CbSize = Marshal.SizeOf<QueryRecycleInfo>() };
            if (SHQueryRecycleBin(null, ref info) == 0)
                return new RecycleBinInfo(Math.Max(0, info.ItemCount), Math.Max(0, info.SizeBytes));
        }
        catch { }
        return new RecycleBinInfo(0, 0);
    }

    public static void OpenRecycleBin() => StartDetached("explorer.exe", "shell:RecycleBinFolder", true);

    public static bool EmptyRecycleBin()
    {
        try { return SHEmptyRecycleBin(IntPtr.Zero, null, 0x00000003) == 0; }
        catch { return false; }
    }

    public static int MovePathsToRecycleBin(IEnumerable<string> paths)
    {
        int count = 0;
        const Microsoft.VisualBasic.FileIO.UIOption ui = Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs;
        const Microsoft.VisualBasic.FileIO.RecycleOption rec = Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin;
        foreach (string raw in paths)
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            try
            {
                if (File.Exists(raw)) { Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(raw, ui, rec); count++; }
                else if (Directory.Exists(raw)) { Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(raw, ui, rec); count++; }
            }
            catch { }
        }
        return count;
    }

    public static bool LaunchAppWithFiles(string appPath, IEnumerable<string> filePaths)
    {
        if (string.IsNullOrWhiteSpace(appPath)) return false;
        var validFiles = filePaths.Where(p => !string.IsNullOrWhiteSpace(p)).ToList();
        if (validFiles.Count == 0) return ShellHelper.LaunchItem(appPath);
        try
        {
            using var _ = Process.Start(new ProcessStartInfo
            {
                FileName = appPath,
                Arguments = string.Join(" ", validFiles.Select(p => $"\"{p}\"")),
                UseShellExecute = true,
                WorkingDirectory = File.Exists(appPath) ? Path.GetDirectoryName(appPath) ?? "" : ""
            });
            return true;
        }
        catch { return false; }
    }

    /// <summary>Lists top-level entries inside a local folder (must run on STA thread for Shell COM icon extraction).</summary>
    public static (bool Exists, int TotalCount, List<DockAppItem> Items) ListFolderEntries(
        string folderPath, string iconsDir, string sortBy = "modified", int limit = 40)
    {
        if (string.IsNullOrWhiteSpace(folderPath) || !Directory.Exists(folderPath)) return (false, 0, []);
        try
        {
            var entries = new List<FileSystemInfo>();
            foreach (var entry in new DirectoryInfo(folderPath).EnumerateFileSystemInfos("*", SearchOption.TopDirectoryOnly))
            {
                try
                {
                    if ((entry.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                    if (entry.Name.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase) ||
                        entry.Name.Equals("thumbs.db", StringComparison.OrdinalIgnoreCase)) continue;
                    entries.Add(entry);
                }
                catch { }
            }

            IEnumerable<FileSystemInfo> ordered = sortBy == "name"
                ? entries.OrderBy(e => (e.Attributes & FileAttributes.Directory) == 0).ThenBy(e => e.Name, StringComparer.OrdinalIgnoreCase)
                : entries.OrderByDescending(e => e.LastWriteTimeUtc);

            var result = ordered.Take(Math.Clamp(limit, 4, 80)).Select(entry => new DockAppItem
            {
                Id = $"fs-{Math.Abs(entry.FullName.ToLowerInvariant().GetHashCode()):x8}",
                Name = entry is DirectoryInfo ? entry.Name : ShellHelper.GetDisplayName(entry.FullName),
                Path = entry.FullName,
                IconUrl = IconExtractor.ExtractIconToCache(entry.FullName, iconsDir, 256) ?? ""
            }).ToList();

            return (true, entries.Count, result);
        }
        catch { return (true, 0, []); }
    }

    public static bool RunSystemCommand(string command)
    {
        try
        {
            switch (command)
            {
                case "lock": return LockWorkStation();
                case "sleep": return SetSuspendState(false, false, false);
                case "openRecycleBin": OpenRecycleBin(); return true;
                case "emptyRecycleBin": return EmptyRecycleBin();
                case "snip": return StartDetached("ms-screenclip:", "", true);
                case "restartExplorer":
                    foreach (var p in Process.GetProcessesByName("explorer")) { try { p.Kill(); } catch { } }
                    return StartDetached("explorer.exe", "", true);
                case "shutdown": return StartDetached("shutdown.exe", "/s /t 5", false, createNoWindow: true);
                default: return false;
            }
        }
        catch { return false; }
    }

    private static bool StartDetached(string file, string args, bool shellExec, bool createNoWindow = false)
    {
        try
        {
            using var _ = Process.Start(new ProcessStartInfo(file, args) { UseShellExecute = shellExec, CreateNoWindow = createNoWindow });
            return true;
        }
        catch { return false; }
    }

    public static Dictionary<string, string> GetKnownFolders()
    {
        string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string downloads = Path.Combine(userProfile, "Downloads");
        return new Dictionary<string, string>
        {
            ["downloads"] = Directory.Exists(downloads) ? downloads : userProfile,
            ["desktop"] = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            ["documents"] = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments)
        };
    }

    public static string? ImportCustomIconToCache(string sourceFile, string iconsDir)
    {
        if (string.IsNullOrWhiteSpace(sourceFile) || !File.Exists(sourceFile)) return null;
        try
        {
            Directory.CreateDirectory(iconsDir);
            string ext = Path.GetExtension(sourceFile).ToLowerInvariant();
            string stamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString("x");
            string fileName = ext == ".webp" ? $"custom-{stamp}.webp" : $"custom-{stamp}.png";
            string destPath = Path.Combine(iconsDir, fileName);

            if (ext == ".webp")
                File.Copy(sourceFile, destPath, overwrite: true);
            else if (ext == ".ico")
            {
                using var ico = new Icon(sourceFile, 256, 256);
                using var bmp = ico.ToBitmap();
                bmp.Save(destPath, ImageFormat.Png);
            }
            else
            {
                using var img = Image.FromFile(sourceFile);
                int w = img.Width, h = img.Height;
                if (w > 256 || h > 256)
                {
                    double ratio = Math.Min(256.0 / w, 256.0 / h);
                    w = Math.Max(1, (int)Math.Round(w * ratio));
                    h = Math.Max(1, (int)Math.Round(h * ratio));
                }
                using var canvas = new Bitmap(w, h, PixelFormat.Format32bppArgb);
                using (var g = Graphics.FromImage(canvas))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.DrawImage(img, 0, 0, w, h);
                }
                canvas.Save(destPath, ImageFormat.Png);
            }

            return $"https://glassdock.assets/icons/{fileName}";
        }
        catch { return null; }
    }
}
