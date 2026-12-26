using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

namespace GlassDock.Native;

public readonly record struct PerformanceState(string Tier, int CpuPercent, int GpuPercent, int MemoryPercent, bool OnBattery, bool PowerSaver);

public sealed class SystemLoadMonitor : IDisposable
{
    private const uint PdhFmtDouble = 0x00000200;
    private const uint PdhMoreData = 0x800007D2;

    [StructLayout(LayoutKind.Explicit, Size = 16)]
    private struct PDH_FMT_COUNTERVALUE { [FieldOffset(0)] public uint CStatus; [FieldOffset(8)] public double DoubleValue; }

    [StructLayout(LayoutKind.Sequential)]
    private struct PDH_FMT_COUNTERVALUE_ITEM { public IntPtr szName; public PDH_FMT_COUNTERVALUE FmtValue; }

    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] private static extern uint PdhOpenQueryW(string? szDataSource, IntPtr dwUserData, out IntPtr phQuery);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] private static extern uint PdhAddEnglishCounterW(IntPtr hQuery, string szFullCounterPath, IntPtr dwUserData, out IntPtr phCounter);
    [DllImport("pdh.dll")] private static extern uint PdhCollectQueryData(IntPtr hQuery);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] private static extern uint PdhGetFormattedCounterArrayW(IntPtr hCounter, uint dwFormat, ref uint lpdwBufferSize, out uint lpdwItemCount, IntPtr itemBuffer);
    [DllImport("pdh.dll")] private static extern uint PdhCloseQuery(IntPtr hQuery);

    private ulong _prevIdle, _prevKernel, _prevUser;
    private bool _hasBaseline, _gpuQueryReady, _gpuHasBaseline;
    private IntPtr _pdhQuery, _pdhGpuCounter;
    private int _gpuSampleDivider, _lastGpuPercent;
    private string _tier = "normal";
    private int _highReducedStreak, _highMinimalStreak, _recoverStreak;

    public PerformanceState Sample(string mode)
    {
        int cpu = ReadCpuPercent();
        int gpu = ReadGpuPercent();
        int mem = ReadMemoryPercent();
        var (onBattery, powerSaver, batteryPct) = ReadPowerStatus();

        if (mode == "high")
        {
            _tier = "normal";
            _highReducedStreak = _highMinimalStreak = _recoverStreak = 0;
        }
        else if (mode == "eco")
        {
            _tier = "minimal";
            _highReducedStreak = _highMinimalStreak = _recoverStreak = 0;
        }
        else
        {
            bool extremeGpu = gpu >= 92;
            bool minimalCond = extremeGpu || gpu >= 80 || cpu >= 88 || mem >= 90 || powerSaver;
            bool reducedCond = minimalCond || gpu >= 62 || cpu >= 70 || mem >= 82 || (onBattery && batteryPct <= 30);

            if (_tier == "normal")
            {
                _highMinimalStreak = minimalCond ? _highMinimalStreak + 1 : 0;
                _highReducedStreak = reducedCond ? _highReducedStreak + 1 : 0;
                _recoverStreak = 0;
                if (extremeGpu || _highMinimalStreak >= 2) { _tier = "minimal"; _highMinimalStreak = _highReducedStreak = 0; }
                else if (_highReducedStreak >= 2) { _tier = "reduced"; _highReducedStreak = 0; }
            }
            else if (_tier == "reduced")
            {
                _highMinimalStreak = minimalCond ? _highMinimalStreak + 1 : 0;
                bool coolNormal = gpu <= 48 && cpu <= 55 && mem <= 75 && !powerSaver && (!onBattery || batteryPct > 35);
                _recoverStreak = coolNormal ? _recoverStreak + 1 : 0;
                if (extremeGpu || _highMinimalStreak >= 2) { _tier = "minimal"; _highMinimalStreak = _recoverStreak = 0; }
                else if (_recoverStreak >= 5) { _tier = "normal"; _recoverStreak = 0; }
            }
            else
            {
                bool coolFromMinimal = gpu <= 65 && cpu <= 72 && mem <= 84 && !powerSaver;
                _recoverStreak = coolFromMinimal ? _recoverStreak + 1 : 0;
                if (_recoverStreak >= 5)
                {
                    bool stillReduced = gpu > 48 || cpu > 55 || mem > 75 || (onBattery && batteryPct <= 35);
                    _tier = stillReduced ? "reduced" : "normal";
                    _recoverStreak = _highReducedStreak = _highMinimalStreak = 0;
                }
            }
        }

        return new PerformanceState(_tier, cpu, gpu, mem, onBattery, powerSaver);
    }

    private int ReadGpuPercent()
    {
        try
        {
            if (!_gpuQueryReady)
            {
                _gpuQueryReady = true;
                if (PdhOpenQueryW(null, IntPtr.Zero, out _pdhQuery) == 0 &&
                    PdhAddEnglishCounterW(_pdhQuery, @"\GPU Engine(*)\Utilization Percentage", IntPtr.Zero, out _pdhGpuCounter) == 0)
                {
                    PdhCollectQueryData(_pdhQuery);
                    _gpuHasBaseline = true;
                }
                return 0;
            }
            if (!_gpuHasBaseline || _pdhQuery == IntPtr.Zero || _pdhGpuCounter == IntPtr.Zero) return 0;
            // Sample PDH GPU engines every 2nd tick (~1.9s) to keep background CPU near 0%
            if ((_gpuSampleDivider++ & 1) == 1) return _lastGpuPercent;
            if (PdhCollectQueryData(_pdhQuery) != 0) return _lastGpuPercent;

            uint bufSize = 0;
            uint status = PdhGetFormattedCounterArrayW(_pdhGpuCounter, PdhFmtDouble, ref bufSize, out uint count, IntPtr.Zero);
            if (status != PdhMoreData || bufSize == 0) return _lastGpuPercent;

            IntPtr buf = Marshal.AllocHGlobal((int)bufSize);
            try
            {
                if (PdhGetFormattedCounterArrayW(_pdhGpuCounter, PdhFmtDouble, ref bufSize, out count, buf) != 0)
                    return _lastGpuPercent;

                var engineTotals = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                int itemSize = Marshal.SizeOf<PDH_FMT_COUNTERVALUE_ITEM>();
                for (uint i = 0; i < count; i++)
                {
                    var item = Marshal.PtrToStructure<PDH_FMT_COUNTERVALUE_ITEM>(IntPtr.Add(buf, (int)(i * itemSize)));
                    if (item.FmtValue.CStatus is not (0u or 1u) || item.szName == IntPtr.Zero) continue;
                    double v = item.FmtValue.DoubleValue;
                    if (v <= 0.05 || double.IsNaN(v)) continue;
                    string name = Marshal.PtrToStringUni(item.szName) ?? "";
                    int luidIdx = name.IndexOf("luid_", StringComparison.OrdinalIgnoreCase);
                    string engKey = luidIdx >= 0 ? name[luidIdx..] : name;
                    engineTotals[engKey] = engineTotals.TryGetValue(engKey, out double prev) ? prev + v : v;
                }

                double maxEngine = 0;
                foreach (double sum in engineTotals.Values) if (sum > maxEngine) maxEngine = sum;
                _lastGpuPercent = Math.Clamp((int)Math.Round(maxEngine), 0, 100);
            }
            finally { Marshal.FreeHGlobal(buf); }
        }
        catch { }
        return _lastGpuPercent;
    }

    public void Dispose()
    {
        if (_pdhQuery != IntPtr.Zero) { try { PdhCloseQuery(_pdhQuery); } catch { } _pdhQuery = IntPtr.Zero; _pdhGpuCounter = IntPtr.Zero; }
    }

    private int ReadCpuPercent()
    {
        if (!Win32Interop.GetSystemTimes(out ulong idle, out ulong kernel, out ulong user)) return 0;
        if (!_hasBaseline)
        {
            _prevIdle = idle; _prevKernel = kernel; _prevUser = user; _hasBaseline = true;
            return 0;
        }
        ulong dIdle = idle - _prevIdle, dKernel = kernel - _prevKernel, dUser = user - _prevUser;
        _prevIdle = idle; _prevKernel = kernel; _prevUser = user;
        ulong dTotal = dKernel + dUser;
        if (dTotal == 0 || dIdle > dTotal) return 0;
        return (int)Math.Clamp((long)((dTotal - dIdle) * 100UL / dTotal), 0, 100);
    }

    private static int ReadMemoryPercent()
    {
        var mem = new Win32Interop.MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<Win32Interop.MEMORYSTATUSEX>() };
        return Win32Interop.GlobalMemoryStatusEx(ref mem) ? (int)Math.Clamp(mem.dwMemoryLoad, 0u, 100u) : 0;
    }

    private static (bool OnBattery, bool PowerSaver, int BatteryPercent) ReadPowerStatus()
    {
        if (!Win32Interop.GetSystemPowerStatus(out var sps)) return (false, false, 100);
        bool onBattery = sps.ACLineStatus == 0;
        bool powerSaver = (sps.SystemStatusFlag & 1) != 0;
        int pct = sps.BatteryLifePercent <= 100 ? sps.BatteryLifePercent : 100;
        return (onBattery, powerSaver, pct);
    }
}

public static class Win32Interop
{
    public const int GWL_EXSTYLE = -20;
    public const int WS_EX_TRANSPARENT = 0x00000020;
    public const int WS_EX_TOOLWINDOW = 0x00000080;
    public const int WS_EX_NOACTIVATE = 0x08000000;
    public const uint WDA_NONE = 0x00000000;
    public const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;
    public const int VK_LBUTTON = 0x01;
    public const int VK_RBUTTON = 0x02;
    public const int WM_SETTINGCHANGE = 0x001A;
    public const int SPI_SETWORKAREA = 0x002F;
    public const int WM_HOTKEY = 0x0312;
    public const uint MOD_ALT = 0x0001;
    public const uint MOD_NOREPEAT = 0x4000;
    public const uint VK_SPACE = 0x20;
    public const uint MONITOR_DEFAULTTONEAREST = 2;
    public const int SW_HIDE = 0, SW_SHOWMAXIMIZED = 3, SW_SHOW = 5, SW_MINIMIZE = 6, SW_RESTORE = 9;

    public static readonly IntPtr HWND_BROADCAST = new(0xffff);
    public static readonly int WM_SHOW_EXISTING = RegisterWindowMessage("GlassDock_ShowExistingInstance_V1");

    private static readonly ImageCodecInfo? JpegCodec =
        ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);

    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx, cy; }
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left, Top, Right, Bottom;
        public int Width => Right - Left;
        public int Height => Bottom - Top;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor, rcWork;
        public uint dwFlags;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct MEMORYSTATUSEX
    {
        public uint dwLength, dwMemoryLoad;
        public ulong ullTotalPhys, ullAvailPhys, ullTotalPageFile, ullAvailPageFile, ullTotalVirtual, ullAvailVirtual, ullAvailExtendedVirtual;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct SYSTEM_POWER_STATUS
    {
        public byte ACLineStatus, BatteryFlag, BatteryLifePercent, SystemStatusFlag;
        public int BatteryLifeTime, BatteryFullLifeTime;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", SetLastError = true)] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] public static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);
    [DllImport("user32.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
    [DllImport("user32.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string lpString);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);
    [DllImport("dwmapi.dll")] public static extern int DwmFlush();
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    [DllImport("kernel32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool GetSystemTimes(out ulong idleTime, out ulong kernelTime, out ulong userTime);
    [DllImport("kernel32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);
    [DllImport("kernel32.dll")][return: MarshalAs(UnmanagedType.Bool)] public static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS lpSystemPowerStatus);

    public static void SetToolWindow(IntPtr hWnd) =>
        SetWindowLong(hWnd, GWL_EXSTYLE, GetWindowLong(hWnd, GWL_EXSTYLE) | WS_EX_TOOLWINDOW);

    public static void SetClickThrough(IntPtr hWnd, bool clickThrough)
    {
        int exStyle = GetWindowLong(hWnd, GWL_EXSTYLE);
        if (((exStyle & WS_EX_TRANSPARENT) != 0) == clickThrough) return;
        SetWindowLong(hWnd, GWL_EXSTYLE, clickThrough ? exStyle | WS_EX_TRANSPARENT : exStyle & ~WS_EX_TRANSPARENT);
    }

    /// <summary>Marks unowned WebView2 companion windows click-through so desktop clicks are never blocked.</summary>
    public static void EnsureWebViewCompanionWindowsClickThrough(uint browserPid)
    {
        if (browserPid == 0) return;
        var sb = new StringBuilder(64);
        EnumWindows((hWnd, _) =>
        {
            GetWindowThreadProcessId(hWnd, out uint pid);
            if (pid != browserPid || GetParent(hWnd) != IntPtr.Zero) return true;
            sb.Clear();
            GetClassName(hWnd, sb, sb.Capacity);
            if (sb.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal))
            {
                int exStyle = GetWindowLong(hWnd, GWL_EXSTYLE);
                if ((exStyle & WS_EX_TRANSPARENT) == 0)
                    SetWindowLong(hWnd, GWL_EXSTYLE, exStyle | WS_EX_TRANSPARENT);
            }
            return true;
        }, IntPtr.Zero);
    }

    public static bool IsMouseButtonDown() =>
        (GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0 || (GetAsyncKeyState(VK_RBUTTON) & 0x8000) != 0;

    public static bool IsSystemLightTheme()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            if (key?.GetValue("AppsUseLightTheme") is int intVal) return intVal != 0;
        }
        catch { }
        return false;
    }

    public static void SaveJpeg(Bitmap bmp, MemoryStream ms, long quality)
    {
        ms.SetLength(0);
        if (JpegCodec != null)
        {
            using var ep = new EncoderParameters(1);
            ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            bmp.Save(ms, JpegCodec, ep);
        }
        else bmp.Save(ms, ImageFormat.Jpeg);
    }
}
