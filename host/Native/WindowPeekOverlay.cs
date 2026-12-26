using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;

namespace GlassDock.Native;

/// <summary>
/// Windows native Aero Peek (DwmpActivateLivePreview) with zero-scrim DwmRegisterThumbnail fallback.
/// </summary>
public sealed class WindowPeekOverlay : IDisposable
{
    private const uint SwpNoActivate = 0x0010, SwpShowWindow = 0x0040, WpfRestoreToMaximized = 0x0002;
    private const int DwmwaTransitionsForceDisabled = 3, DwmwaExtendedFrameBounds = 9, DwmwaWindowCornerPreference = 33, DwmwcpRound = 2;
    private const uint DwmTnpRectDestination = 0x0001, DwmTnpOpacity = 0x0004, DwmTnpVisible = 0x0008, DwmTnpSourceClientAreaOnly = 0x0010;

    [StructLayout(LayoutKind.Sequential)]
    private struct DWM_THUMBNAIL_PROPERTIES
    {
        public uint dwFlags;
        public Win32Interop.RECT rcDestination, rcSource;
        public byte opacity;
        [MarshalAs(UnmanagedType.Bool)] public bool fVisible, fSourceClientAreaOnly;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WINDOWPLACEMENT
    {
        public int length;
        public uint flags, showCmd;
        public Win32Interop.POINT ptMinPosition, ptMaxPosition;
        public Win32Interop.RECT rcNormalPosition;
    }

    [DllImport("dwmapi.dll", EntryPoint = "#113", PreserveSig = true)]
    private static extern int DwmpActivateLivePreview(uint fActivate, IntPtr hWnd, IntPtr hTopMost, uint uPeekType, IntPtr pReserved, uint uReserved);
    [DllImport("dwmapi.dll")] private static extern int DwmRegisterThumbnail(IntPtr hwndDestination, IntPtr hwndSource, out IntPtr phThumbnailId);
    [DllImport("dwmapi.dll")] private static extern int DwmUnregisterThumbnail(IntPtr hThumbnailId);
    [DllImport("dwmapi.dll")] private static extern int DwmQueryThumbnailSourceSize(IntPtr hThumbnail, out Win32Interop.SIZE pSize);
    [DllImport("dwmapi.dll")] private static extern int DwmUpdateThumbnailProperties(IntPtr hThumbnailId, ref DWM_THUMBNAIL_PROPERTIES ptnProperties);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);
    [DllImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);
    [DllImport("user32.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    private bool _nativePeekSupported = true, _nativePeekActive, _fallbackVisible, _disposed;
    private IntPtr _lastDockHwnd, _currentTarget, _fallbackPeekHwnd, _fallbackThumbHandle;
    private Window? _fallbackPeekWindow;

    public void ShowPeek(IntPtr targetHwnd, IntPtr dockHwnd)
    {
        if (_disposed) return;
        if (targetHwnd == IntPtr.Zero || !Win32Interop.IsWindow(targetHwnd) || targetHwnd == dockHwnd) { HidePeek(); return; }
        if (_currentTarget == targetHwnd && (_nativePeekActive || _fallbackVisible)) return;

        _lastDockHwnd = dockHwnd;

        if (_nativePeekSupported)
        {
            try
            {
                HideFallbackOverlay();
                if (DwmpActivateLivePreview(1, targetHwnd, dockHwnd, 1, IntPtr.Zero, 0) == 0)
                {
                    _nativePeekActive = true;
                    _currentTarget = targetHwnd;
                    return;
                }
            }
            catch (EntryPointNotFoundException) { _nativePeekSupported = false; }
            catch { }
        }

        ShowFallbackThumbnailPeek(targetHwnd, dockHwnd);
    }

    public void HidePeek()
    {
        if (_nativePeekActive)
        {
            _nativePeekActive = false;
            try { DwmpActivateLivePreview(0, IntPtr.Zero, _lastDockHwnd, 1, IntPtr.Zero, 0); } catch { }
        }
        HideFallbackOverlay();
        _currentTarget = IntPtr.Zero;
    }

    private void EnsureFallbackWindowCreated()
    {
        if (_disposed || _fallbackPeekWindow != null) return;
        _fallbackPeekWindow = new Window
        {
            WindowStyle = WindowStyle.None, ResizeMode = ResizeMode.NoResize, ShowInTaskbar = false,
            ShowActivated = false, AllowsTransparency = false, Topmost = true,
            Background = System.Windows.Media.Brushes.Black, Left = -32000, Top = -32000, Width = 1, Height = 1
        };
        _fallbackPeekHwnd = new WindowInteropHelper(_fallbackPeekWindow).EnsureHandle();
        if (_fallbackPeekHwnd != IntPtr.Zero)
        {
            int ex = Win32Interop.GetWindowLong(_fallbackPeekHwnd, Win32Interop.GWL_EXSTYLE);
            Win32Interop.SetWindowLong(_fallbackPeekHwnd, Win32Interop.GWL_EXSTYLE,
                ex | Win32Interop.WS_EX_TOOLWINDOW | Win32Interop.WS_EX_TRANSPARENT | Win32Interop.WS_EX_NOACTIVATE);
            int one = 1, round = DwmwcpRound;
            DwmSetWindowAttribute(_fallbackPeekHwnd, DwmwaTransitionsForceDisabled, ref one, sizeof(int));
            DwmSetWindowAttribute(_fallbackPeekHwnd, DwmwaWindowCornerPreference, ref round, sizeof(int));
        }
        _fallbackPeekWindow.Show();
        if (_fallbackPeekHwnd != IntPtr.Zero) Win32Interop.ShowWindow(_fallbackPeekHwnd, Win32Interop.SW_HIDE);
    }

    private void ShowFallbackThumbnailPeek(IntPtr targetHwnd, IntPtr dockHwnd)
    {
        EnsureFallbackWindowCreated();
        if (_fallbackPeekHwnd == IntPtr.Zero || targetHwnd == _fallbackPeekHwnd || !TryComputeTargetRect(targetHwnd, dockHwnd, out var targetRect))
        {
            HideFallbackOverlay();
            return;
        }

        UnregisterFallbackThumbnail();
        if (DwmRegisterThumbnail(_fallbackPeekHwnd, targetHwnd, out IntPtr thumb) != 0 || thumb == IntPtr.Zero)
        {
            HideFallbackOverlay();
            return;
        }
        if (DwmQueryThumbnailSourceSize(thumb, out var srcSize) != 0 || srcSize.cx < 24 || srcSize.cy < 24)
        {
            DwmUnregisterThumbnail(thumb);
            HideFallbackOverlay();
            return;
        }

        _fallbackThumbHandle = thumb;
        _currentTarget = targetHwnd;
        int w = Math.Max(64, targetRect.Width), h = Math.Max(64, targetRect.Height);

        SetWindowPos(_fallbackPeekHwnd, dockHwnd, targetRect.Left, targetRect.Top, w, h, SwpNoActivate | SwpShowWindow);
        var props = new DWM_THUMBNAIL_PROPERTIES
        {
            dwFlags = DwmTnpRectDestination | DwmTnpVisible | DwmTnpOpacity | DwmTnpSourceClientAreaOnly,
            rcDestination = new Win32Interop.RECT { Right = w, Bottom = h },
            opacity = 255, fVisible = true, fSourceClientAreaOnly = false
        };
        DwmUpdateThumbnailProperties(_fallbackThumbHandle, ref props);
        _fallbackVisible = true;
    }

    private void HideFallbackOverlay()
    {
        UnregisterFallbackThumbnail();
        if (!_fallbackVisible) return;
        _fallbackVisible = false;
        if (_fallbackPeekHwnd != IntPtr.Zero) Win32Interop.ShowWindow(_fallbackPeekHwnd, Win32Interop.SW_HIDE);
    }

    private void UnregisterFallbackThumbnail()
    {
        if (_fallbackThumbHandle == IntPtr.Zero) return;
        try { DwmUnregisterThumbnail(_fallbackThumbHandle); } catch { }
        _fallbackThumbHandle = IntPtr.Zero;
    }

    private static bool TryComputeTargetRect(IntPtr targetHwnd, IntPtr dockHwnd, out Win32Interop.RECT targetRect)
    {
        targetRect = default;
        bool iconic = Win32Interop.IsIconic(targetHwnd);
        IntPtr hMon = Win32Interop.MonitorFromWindow(iconic && dockHwnd != IntPtr.Zero ? dockHwnd : targetHwnd, Win32Interop.MONITOR_DEFAULTTONEAREST);
        var mi = new Win32Interop.MONITORINFO { cbSize = Marshal.SizeOf<Win32Interop.MONITORINFO>() };
        bool hasMon = hMon != IntPtr.Zero && Win32Interop.GetMonitorInfo(hMon, ref mi);

        if (!iconic)
        {
            if (Win32Interop.DwmGetWindowAttribute(targetHwnd, DwmwaExtendedFrameBounds, out Win32Interop.RECT frameRect, Marshal.SizeOf<Win32Interop.RECT>()) == 0 && frameRect.Width >= 48 && frameRect.Height >= 48)
            { targetRect = frameRect; return true; }
            if (Win32Interop.GetWindowRect(targetHwnd, out var winRect) && winRect.Width >= 48 && winRect.Height >= 48)
            { targetRect = winRect; return true; }
            return false;
        }

        var wp = new WINDOWPLACEMENT { length = Marshal.SizeOf<WINDOWPLACEMENT>() };
        if (!GetWindowPlacement(targetHwnd, ref wp)) return false;

        if (((wp.flags & WpfRestoreToMaximized) != 0 || wp.showCmd == Win32Interop.SW_SHOWMAXIMIZED) && hasMon)
        {
            targetRect = mi.rcWork;
            return targetRect.Width >= 48 && targetRect.Height >= 48;
        }

        var norm = wp.rcNormalPosition;
        if (hasMon)
        {
            int offX = mi.rcWork.Left - mi.rcMonitor.Left, offY = mi.rcWork.Top - mi.rcMonitor.Top;
            norm.Left += offX; norm.Right += offX; norm.Top += offY; norm.Bottom += offY;
        }
        if (norm.Width < 48 || norm.Height < 48) return false;
        targetRect = norm;
        return true;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        HidePeek();
        try { _fallbackPeekWindow?.Close(); } catch { }
        _fallbackPeekWindow = null;
        _fallbackPeekHwnd = IntPtr.Zero;
    }
}
