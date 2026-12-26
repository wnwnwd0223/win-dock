using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using GlassDock.Models;

namespace GlassDock.Native;

public sealed record RunningWindowSnapshot(
    Dictionary<string, int> CountsByExe,
    Dictionary<string, List<IntPtr>> HandlesByExe);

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
    private const int GwlStyle = -16;
    private const int WsCaption = 0x00C00000;
    private const int WsThickFrame = 0x00040000;
    private const int SwMinimize = 6;
    private const int SwRestore = 9;
    private const int SwShow = 5;
    private const int WmClose = 0x0010;
    private const uint PwRenderFullContent = 0x00000002;
    private const int DwmwaCloaked = 14;
    private const uint MonitorDefaultToNearest = 2;
    private const uint ProcessQueryLimitedInfo = 0x1000;

    private static readonly ConcurrentDictionary<string, string> ShortcutExeCache = new(StringComparer.OrdinalIgnoreCase);

    private static readonly HashSet<string> ShellIgnoreClasses = new(StringComparer.OrdinalIgnoreCase)
    {
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "NotifyIconOverflowWindow",
        "Windows.UI.Core.CoreWindow",
        "MultitaskingViewFrame",
        "ForegroundStaging",
        "TaskListThumbnailWnd"
    };

    private static readonly System.Drawing.Imaging.ImageCodecInfo? JpegCodec =
        System.Drawing.Imaging.ImageCodecInfo.GetImageEncoders()
            .FirstOrDefault(c => c.FormatID == System.Drawing.Imaging.ImageFormat.Jpeg.Guid);

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfoStruct
    {
        public int CbSize;
        public Win32Interop.RECT RcMonitor;
        public Win32Interop.RECT RcWork;
        public uint DwFlags;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    private struct QueryRecycleInfo
    {
        public int CbSize;
        public long SizeBytes;
        public long ItemCount;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MonitorInfoStruct lpmi);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool LockWorkStation();

    [DllImport("powrprof.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr hObject);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHQueryRecycleBin(string? pszRootPath, ref QueryRecycleInfo pSHQueryRBInfo);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHEmptyRecycleBin(IntPtr hwnd, string? pszRootPath, uint dwFlags);

    /// <summary>
    /// Detects whether the current foreground app is running true fullscreen on the same monitor as the Dock.
    /// </summary>
    public static bool IsFullscreenForegroundActive(IntPtr dockHwnd, uint dockPid, uint webViewPid)
    {
        if (dockHwnd == IntPtr.Zero) return false;
        IntPtr fg = GetForegroundWindow();
        if (fg == IntPtr.Zero || fg == dockHwnd) return false;

        Win32Interop.GetWindowThreadProcessId(fg, out uint fgPid);
        if (fgPid == dockPid || (webViewPid != 0 && fgPid == webViewPid)) return false;

        var cls = new StringBuilder(96);
        if (GetClassName(fg, cls, cls.Capacity) > 0 && ShellIgnoreClasses.Contains(cls.ToString()))
            return false;

        IntPtr dockMon = MonitorFromWindow(dockHwnd, MonitorDefaultToNearest);
        IntPtr fgMon = MonitorFromWindow(fg, MonitorDefaultToNearest);
        if (dockMon == IntPtr.Zero || dockMon != fgMon) return false;

        var monInfo = new MonitorInfoStruct { CbSize = Marshal.SizeOf<MonitorInfoStruct>() };
        if (!GetMonitorInfo(fgMon, ref monInfo)) return false;
        if (!Win32Interop.GetWindowRect(fg, out var rect)) return false;

        bool coversMonitor =
            rect.Left <= monInfo.RcMonitor.Left + 2 &&
            rect.Top <= monInfo.RcMonitor.Top + 2 &&
            rect.Right >= monInfo.RcMonitor.Right - 2 &&
            rect.Bottom >= monInfo.RcMonitor.Bottom - 2;

        if (!coversMonitor) return false;

        // If Windows taskbar is auto-hidden, rcWork equals rcMonitor, so require borderless/captionless style
        bool workEqualsMonitor =
            monInfo.RcWork.Left == monInfo.RcMonitor.Left &&
            monInfo.RcWork.Top == monInfo.RcMonitor.Top &&
            monInfo.RcWork.Right == monInfo.RcMonitor.Right &&
            monInfo.RcWork.Bottom == monInfo.RcMonitor.Bottom;

        if (workEqualsMonitor)
        {
            int style = Win32Interop.GetWindowLong(fg, GwlStyle);
            bool hasNormalFrame = (style & WsCaption) == WsCaption && (style & WsThickFrame) == WsThickFrame;
            if (hasNormalFrame) return false;
        }

        return true;
    }

    public static IntPtr GetExternalForegroundWindow(IntPtr dockHwnd, uint dockPid, uint webViewPid)
    {
        IntPtr fg = GetForegroundWindow();
        if (fg == IntPtr.Zero || fg == dockHwnd) return IntPtr.Zero;

        Win32Interop.GetWindowThreadProcessId(fg, out uint fgPid);
        if (fgPid == 0 || fgPid == dockPid || (webViewPid != 0 && fgPid == webViewPid))
            return IntPtr.Zero;

        var cls = new StringBuilder(96);
        if (GetClassName(fg, cls, cls.Capacity) > 0 && ShellIgnoreClasses.Contains(cls.ToString()))
            return IntPtr.Zero;

        return fg;
    }

    public static bool IsValidExternalWindow(IntPtr hWnd)
    {
        return hWnd != IntPtr.Zero && IsWindow(hWnd) && IsWindowVisible(hWnd);
    }

    public static RunningWindowSnapshot SnapshotRunningApps(uint dockPid, uint webViewPid)
    {
        var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var handles = new Dictionary<string, List<IntPtr>>(StringComparer.OrdinalIgnoreCase);
        var pidExeCache = new Dictionary<uint, string?>();

        EnumWindows((hWnd, _) =>
        {
            if (!IsWindowVisible(hWnd)) return true;
            if (GetWindowTextLength(hWnd) <= 0) return true;

            int exStyle = Win32Interop.GetWindowLong(hWnd, Win32Interop.GWL_EXSTYLE);
            if ((exStyle & Win32Interop.WS_EX_TOOLWINDOW) != 0) return true;

            if (DwmGetWindowAttribute(hWnd, DwmwaCloaked, out int cloaked, sizeof(int)) == 0 && cloaked != 0)
                return true;

            Win32Interop.GetWindowThreadProcessId(hWnd, out uint pid);
            if (pid == 0 || pid == dockPid || (webViewPid != 0 && pid == webViewPid)) return true;

            var cls = new StringBuilder(96);
            string className = GetClassName(hWnd, cls, cls.Capacity) > 0 ? cls.ToString() : "";
            if (!string.IsNullOrEmpty(className) && ShellIgnoreClasses.Contains(className))
                return true;

            if (!pidExeCache.TryGetValue(pid, out var exeName))
            {
                exeName = TryGetProcessExeName(pid);
                pidExeCache[pid] = exeName;
            }
            if (string.IsNullOrEmpty(exeName)) return true;

            // For explorer.exe, ONLY count genuine File Explorer windows (ignore Desktop Progman, shell hosts, etc.)
            if (exeName.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase) &&
                !className.Equals("CabinetWClass", StringComparison.OrdinalIgnoreCase) &&
                !className.Equals("ExploreWClass", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            counts[exeName] = counts.TryGetValue(exeName, out int c) ? c + 1 : 1;
            if (!handles.TryGetValue(exeName, out var list))
            {
                list = new List<IntPtr>();
                handles[exeName] = list;
            }
            list.Add(hWnd);
            return true;
        }, IntPtr.Zero);

        return new RunningWindowSnapshot(counts, handles);
    }

    /// <summary>
    /// Resolves an item path (.exe or .lnk) to a lowercase process exe filename (e.g. "chrome.exe").
    /// </summary>
    public static string? ResolveExecutableKey(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        string trimmed = path.Trim();
        string ext = Path.GetExtension(trimmed).ToLowerInvariant();
        if (ext == ".exe")
        {
            return Path.GetFileName(trimmed).ToLowerInvariant();
        }
        if (ext == ".lnk")
        {
            return ShortcutExeCache.GetOrAdd(trimmed, ResolveLnkTargetExe);
        }
        return null;
    }

    private static string ResolveLnkTargetExe(string lnkPath)
    {
        try
        {
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return "";
            dynamic? shell = Activator.CreateInstance(shellType);
            if (shell == null) return "";
            try
            {
                dynamic shortcut = shell.CreateShortcut(lnkPath);
                string? target = shortcut.TargetPath as string;
                if (!string.IsNullOrWhiteSpace(target) &&
                    target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                {
                    return Path.GetFileName(target).ToLowerInvariant();
                }
            }
            finally
            {
                try { Marshal.FinalReleaseComObject(shell); } catch { }
            }
        }
        catch { }
        return "";
    }

    public static (bool Handled, string Action) TryActivateOrToggleApp(
        string itemPath,
        RunningWindowSnapshot snapshot,
        IntPtr lastExternalFg)
    {
        string? exeKey = ResolveExecutableKey(itemPath);
        if (string.IsNullOrEmpty(exeKey)) return (false, "none");
        if (!snapshot.HandlesByExe.TryGetValue(exeKey, out var list) || list.Count == 0)
            return (false, "none");

        IntPtr currentFg = GetForegroundWindow();
        IntPtr effectiveFg = list.Contains(currentFg)
            ? currentFg
            : list.Contains(lastExternalFg)
                ? lastExternalFg
                : IntPtr.Zero;

        // Single window: if it was active (foreground before clicking Dock) and not minimized -> minimize it!
        if (list.Count == 1)
        {
            IntPtr only = list[0];
            if (only == effectiveFg && !IsIconic(only))
            {
                ShowWindow(only, SwMinimize);
                return (true, "minimized");
            }
            if (IsIconic(only))
            {
                ShowWindow(only, SwRestore);
            }
            else
            {
                ShowWindow(only, SwShow);
            }
            Win32Interop.SetForegroundWindow(only);
            return (true, "activated");
        }

        // Multiple windows: cycle to the next window if one was active, otherwise bring the most recent (first) window to front
        int fgIdx = effectiveFg != IntPtr.Zero ? list.IndexOf(effectiveFg) : -1;
        IntPtr target = fgIdx >= 0
            ? list[(fgIdx + 1) % list.Count]
            : list[0];

        if (IsIconic(target))
        {
            ShowWindow(target, SwRestore);
        }
        else
        {
            ShowWindow(target, SwShow);
        }
        Win32Interop.SetForegroundWindow(target);
        return (true, "activated");
    }

    public static List<AppWindowInfo> ListAppWindows(
        string itemPath,
        RunningWindowSnapshot snapshot,
        IntPtr lastExternalFg)
    {
        var result = new List<AppWindowInfo>();
        string? exeKey = ResolveExecutableKey(itemPath);
        if (string.IsNullOrEmpty(exeKey)) return result;
        if (!snapshot.HandlesByExe.TryGetValue(exeKey, out var list) || list.Count == 0)
            return result;

        IntPtr currentFg = GetForegroundWindow();
        IntPtr effectiveFg = list.Contains(currentFg) ? currentFg : lastExternalFg;

        foreach (IntPtr hWnd in list.Take(10))
        {
            if (!IsWindow(hWnd)) continue;
            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString().Trim();
            if (string.IsNullOrEmpty(title)) continue;

            bool minimized = IsIconic(hWnd);
            string thumb = minimized ? "" : CaptureWindowThumbnailDataUrl(hWnd, 260, 156);

            result.Add(new AppWindowInfo
            {
                Hwnd = hWnd.ToInt64(),
                Title = title,
                IsMinimized = minimized,
                IsForeground = hWnd == effectiveFg && !minimized,
                ThumbnailDataUrl = thumb
            });
        }
        return result;
    }

    public static string ActivateOrToggleWindow(IntPtr hWnd, IntPtr lastExternalFg, bool toggleMinimize)
    {
        if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return "missing";
        IntPtr currentFg = GetForegroundWindow();
        bool wasActive = (hWnd == currentFg || hWnd == lastExternalFg) && !IsIconic(hWnd);
        if (toggleMinimize && wasActive)
        {
            ShowWindow(hWnd, SwMinimize);
            return "minimized";
        }
        if (IsIconic(hWnd))
        {
            ShowWindow(hWnd, SwRestore);
        }
        else
        {
            ShowWindow(hWnd, SwShow);
        }
        Win32Interop.SetForegroundWindow(hWnd);
        return "activated";
    }

    public static bool MinimizeWindow(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return false;
        return ShowWindow(hWnd, SwMinimize);
    }

    public static bool CloseWindow(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return false;
        return Win32Interop.PostMessage(hWnd, WmClose, IntPtr.Zero, IntPtr.Zero);
    }

    private static string CaptureWindowThumbnailDataUrl(IntPtr hWnd, int maxW, int maxH)
    {
        try
        {
            if (!Win32Interop.GetWindowRect(hWnd, out var rect)) return "";
            int w = rect.Width;
            int h = rect.Height;
            if (w < 32 || h < 32 || w > 8000 || h > 5000) return "";

            using var fullBmp = new System.Drawing.Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
            bool captured;
            using (var g = System.Drawing.Graphics.FromImage(fullBmp))
            {
                IntPtr hdc = g.GetHdc();
                try
                {
                    captured = PrintWindow(hWnd, hdc, PwRenderFullContent);
                    if (!captured)
                    {
                        captured = PrintWindow(hWnd, hdc, 0);
                    }
                }
                finally
                {
                    g.ReleaseHdc(hdc);
                }
            }
            if (!captured) return "";

            double scale = Math.Min((double)maxW / w, (double)maxH / h);
            int tw = Math.Max(1, (int)Math.Round(w * scale));
            int th = Math.Max(1, (int)Math.Round(h * scale));

            using var thumbBmp = new System.Drawing.Bitmap(tw, th, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
            using (var tg = System.Drawing.Graphics.FromImage(thumbBmp))
            {
                tg.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.Bilinear;
                tg.CompositingQuality = System.Drawing.Drawing2D.CompositingQuality.HighSpeed;
                tg.DrawImage(fullBmp, 0, 0, tw, th);
            }

            using var ms = new MemoryStream();
            if (JpegCodec != null)
            {
                using var ep = new System.Drawing.Imaging.EncoderParameters(1);
                ep.Param[0] = new System.Drawing.Imaging.EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 76L);
                thumbBmp.Save(ms, JpegCodec, ep);
            }
            else
            {
                thumbBmp.Save(ms, System.Drawing.Imaging.ImageFormat.Jpeg);
            }
            return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch
        {
            return "";
        }
    }

    private static string? TryGetProcessExeName(uint pid)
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
                    return Path.GetFileName(sb.ToString(0, len)).ToLowerInvariant();
                }
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        try
        {
            using var p = Process.GetProcessById((int)pid);
            return string.IsNullOrWhiteSpace(p.ProcessName) ? null : $"{p.ProcessName.ToLowerInvariant()}.exe";
        }
        catch
        {
            return null;
        }
    }

    public static RecycleBinInfo QueryRecycleBin()
    {
        try
        {
            var info = new QueryRecycleInfo { CbSize = Marshal.SizeOf<QueryRecycleInfo>() };
            if (SHQueryRecycleBin(null, ref info) == 0)
            {
                return new RecycleBinInfo(Math.Max(0, info.ItemCount), Math.Max(0, info.SizeBytes));
            }
        }
        catch { }
        return new RecycleBinInfo(0, 0);
    }

    public static void OpenRecycleBin()
    {
        try
        {
            using var _ = Process.Start(new ProcessStartInfo("explorer.exe", "shell:RecycleBinFolder")
            {
                UseShellExecute = true
            });
        }
        catch { }
    }

    public static bool EmptyRecycleBin()
    {
        try
        {
            // SHERB_NOCONFIRMATION (1) | SHERB_NOPROGRESSUI (2)
            int hr = SHEmptyRecycleBin(IntPtr.Zero, null, 0x00000003);
            return hr == 0;
        }
        catch
        {
            return false;
        }
    }

    public static int MovePathsToRecycleBin(IEnumerable<string> paths)
    {
        int count = 0;
        foreach (string raw in paths)
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            try
            {
                if (File.Exists(raw))
                {
                    Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(
                        raw,
                        Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs,
                        Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                    count++;
                }
                else if (Directory.Exists(raw))
                {
                    Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(
                        raw,
                        Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs,
                        Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                    count++;
                }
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
            string args = string.Join(" ", validFiles.Select(p => $"\"{p}\""));
            var psi = new ProcessStartInfo
            {
                FileName = appPath,
                Arguments = args,
                UseShellExecute = true,
                WorkingDirectory = File.Exists(appPath) ? Path.GetDirectoryName(appPath) ?? "" : ""
            };
            using var _ = Process.Start(psi);
            return true;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// Lists top-level entries inside a real local folder for live folder stacks.
    /// Must run on an STA thread because icon extraction uses Shell COM.
    /// </summary>
    public static (bool Exists, int TotalCount, List<DockAppItem> Items) ListFolderEntries(
        string folderPath,
        string iconsDir,
        string sortBy = "modified",
        int limit = 40)
    {
        if (string.IsNullOrWhiteSpace(folderPath) || !Directory.Exists(folderPath))
        {
            return (false, 0, new List<DockAppItem>());
        }

        try
        {
            var dirInfo = new DirectoryInfo(folderPath);
            var entries = new List<FileSystemInfo>();
            foreach (var entry in dirInfo.EnumerateFileSystemInfos("*", SearchOption.TopDirectoryOnly))
            {
                try
                {
                    var attr = entry.Attributes;
                    if ((attr & FileAttributes.Hidden) != 0 || (attr & FileAttributes.System) != 0)
                        continue;
                    if (entry.Name.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase) ||
                        entry.Name.Equals("thumbs.db", StringComparison.OrdinalIgnoreCase))
                        continue;
                    entries.Add(entry);
                }
                catch { }
            }

            int total = entries.Count;
            IEnumerable<FileSystemInfo> ordered = sortBy == "name"
                ? entries.OrderBy(e => (e.Attributes & FileAttributes.Directory) == 0).ThenBy(e => e.Name, StringComparer.OrdinalIgnoreCase)
                : entries.OrderByDescending(e => e.LastWriteTimeUtc);

            var result = new List<DockAppItem>();
            foreach (var entry in ordered.Take(Math.Clamp(limit, 4, 80)))
            {
                string fullPath = entry.FullName;
                string? iconUrl = IconExtractor.ExtractIconToCache(fullPath, iconsDir, 256);
                string displayName = entry is DirectoryInfo
                    ? entry.Name
                    : ShellHelper.GetDisplayName(fullPath);

                result.Add(new DockAppItem
                {
                    Id = $"fs-{Math.Abs(fullPath.ToLowerInvariant().GetHashCode()):x8}",
                    Name = displayName,
                    Path = fullPath,
                    IconUrl = iconUrl ?? ""
                });
            }

            return (true, total, result);
        }
        catch
        {
            return (true, 0, new List<DockAppItem>());
        }
    }

    public static bool RunSystemCommand(string command)
    {
        try
        {
            switch (command)
            {
                case "lock":
                    return LockWorkStation();
                case "sleep":
                    return SetSuspendState(false, false, false);
                case "openRecycleBin":
                    OpenRecycleBin();
                    return true;
                case "emptyRecycleBin":
                    return EmptyRecycleBin();
                case "snip":
                    using (var _ = Process.Start(new ProcessStartInfo("ms-screenclip:") { UseShellExecute = true })) { }
                    return true;
                case "restartExplorer":
                    foreach (var p in Process.GetProcessesByName("explorer"))
                    {
                        try { p.Kill(); } catch { }
                    }
                    using (var _ = Process.Start(new ProcessStartInfo("explorer.exe") { UseShellExecute = true })) { }
                    return true;
                case "shutdown":
                    using (var _ = Process.Start(new ProcessStartInfo("shutdown.exe", "/s /t 5")
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true
                    })) { }
                    return true;
                default:
                    return false;
            }
        }
        catch
        {
            return false;
        }
    }

    public static Dictionary<string, string> GetKnownFolders()
    {
        string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string downloads = Path.Combine(userProfile, "Downloads");
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        return new Dictionary<string, string>
        {
            ["downloads"] = Directory.Exists(downloads) ? downloads : userProfile,
            ["desktop"] = desktop,
            ["documents"] = documents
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
            string fileName = $"custom-{stamp}.png";
            string destPath = Path.Combine(iconsDir, fileName);

            if (ext == ".webp")
            {
                fileName = $"custom-{stamp}.webp";
                destPath = Path.Combine(iconsDir, fileName);
                File.Copy(sourceFile, destPath, overwrite: true);
                return $"https://assets.glassdock.local/icons/{fileName}";
            }

            if (ext == ".ico")
            {
                using var ico = new System.Drawing.Icon(sourceFile, 256, 256);
                using var bmp = ico.ToBitmap();
                bmp.Save(destPath, System.Drawing.Imaging.ImageFormat.Png);
                return $"https://assets.glassdock.local/icons/{fileName}";
            }

            using var img = System.Drawing.Image.FromFile(sourceFile);
            int maxDim = 256;
            int w = img.Width;
            int h = img.Height;
            if (w > maxDim || h > maxDim)
            {
                double ratio = Math.Min((double)maxDim / w, (double)maxDim / h);
                w = Math.Max(1, (int)Math.Round(w * ratio));
                h = Math.Max(1, (int)Math.Round(h * ratio));
            }
            using var canvas = new System.Drawing.Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
            using (var g = System.Drawing.Graphics.FromImage(canvas))
            {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.HighQuality;
                g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                g.DrawImage(img, 0, 0, w, h);
            }
            canvas.Save(destPath, System.Drawing.Imaging.ImageFormat.Png);
            return $"https://assets.glassdock.local/icons/{fileName}";
        }
        catch
        {
            return null;
        }
    }
}
