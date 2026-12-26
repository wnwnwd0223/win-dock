using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;

namespace GlassDock.Native;

/// <summary>
/// Windows native Aero Peek live window preview.
/// Primary path uses Windows DWM's native Live Preview (exact same behavior as the Windows taskbar:
/// keeps the desktop wallpaper untouched, temporarily hides/fades all other windows, highlights only
/// the target window while keeping Win Dock on top, and restores everything cleanly on pointer exit).
/// Falls back gracefully to documented DwmRegisterThumbnail (without dimming the wallpaper) if DWM
/// rejects a specific window.
/// </summary>
public sealed class WindowPeekOverlay : IDisposable
{
    private const int WsExToolWindow = 0x00000080;
    private const int WsExTransparent = 0x00000020;
    private const int WsExNoActivate = 0x08000000;
    private const int SwHide = 0;
    private const int SwShowMaximized = 3;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpShowWindow = 0x0040;
    private const uint MonitorDefaultToNearest = 2;
    private const uint WpfRestoreToMaximized = 0x0002;

    private const int DwmwaTransitionsForceDisabled = 3;
    private const int DwmwaExtendedFrameBounds = 9;
    private const int DwmwaWindowCornerPreference = 33;
    private const int DwmwcpRound = 2;

    private const uint DwmTnpRectDestination = 0x00000001;
    private const uint DwmTnpOpacity = 0x00000004;
    private const uint DwmTnpVisible = 0x00000008;
    private const uint DwmTnpSourceClientAreaOnly = 0x00000010;

    [StructLayout(LayoutKind.Sequential)]
    private struct PSIZE
    {
        public int cx;
        public int cy;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct DWM_THUMBNAIL_PROPERTIES
    {
        public uint dwFlags;
        public Win32Interop.RECT rcDestination;
        public Win32Interop.RECT rcSource;
        public byte opacity;
        [MarshalAs(UnmanagedType.Bool)]
        public bool fVisible;
        [MarshalAs(UnmanagedType.Bool)]
        public bool fSourceClientAreaOnly;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WINDOWPLACEMENT
    {
        public int length;
        public uint flags;
        public uint showCmd;
        public Win32Interop.POINT ptMinPosition;
        public Win32Interop.POINT ptMaxPosition;
        public Win32Interop.RECT rcNormalPosition;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MONITORINFO
    {
        public int cbSize;
        public Win32Interop.RECT rcMonitor;
        public Win32Interop.RECT rcWork;
        public uint dwFlags;
    }

    // Native Windows 10/11 DWM Live Preview (Aero Peek) — same API used by Windows Taskbar thumbnails
    [DllImport("dwmapi.dll", EntryPoint = "#113", PreserveSig = true)]
    private static extern int DwmpActivateLivePreview(
        uint fActivate,
        IntPtr hWnd,
        IntPtr hTopMost,
        uint uPeekType,
        IntPtr pReserved,
        uint uReserved);

    [DllImport("dwmapi.dll")]
    private static extern int DwmRegisterThumbnail(IntPtr hwndDestination, IntPtr hwndSource, out IntPtr phThumbnailId);

    [DllImport("dwmapi.dll")]
    private static extern int DwmUnregisterThumbnail(IntPtr hThumbnailId);

    [DllImport("dwmapi.dll")]
    private static extern int DwmQueryThumbnailSourceSize(IntPtr hThumbnail, out PSIZE pSize);

    [DllImport("dwmapi.dll")]
    private static extern int DwmUpdateThumbnailProperties(IntPtr hThumbnailId, ref DWM_THUMBNAIL_PROPERTIES ptnProperties);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out Win32Interop.RECT pvAttribute, int cbAttribute);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(
        IntPtr hWnd,
        IntPtr hWndInsertAfter,
        int X,
        int Y,
        int cx,
        int cy,
        uint uFlags);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

    private bool _nativePeekSupported = true;
    private bool _nativePeekActive = false;
    private IntPtr _lastDockHwnd = IntPtr.Zero;
    private IntPtr _currentTarget = IntPtr.Zero;

    // Fallback pure-DWM thumbnail window (only used if native Aero Peek fails on a specific window)
    private Window? _fallbackPeekWindow;
    private IntPtr _fallbackPeekHwnd = IntPtr.Zero;
    private IntPtr _fallbackThumbHandle = IntPtr.Zero;
    private bool _fallbackVisible = false;
    private bool _disposed = false;

    public void ShowPeek(IntPtr targetHwnd, IntPtr dockHwnd)
    {
        if (_disposed) return;
        if (targetHwnd == IntPtr.Zero || !IsWindow(targetHwnd) || targetHwnd == dockHwnd)
        {
            HidePeek();
            return;
        }

        if (_currentTarget == targetHwnd && (_nativePeekActive || _fallbackVisible))
        {
            return;
        }

        _lastDockHwnd = dockHwnd;

        // 1. Primary: Native Windows Aero Peek (keeps wallpaper intact, hides only other windows!)
        if (_nativePeekSupported)
        {
            try
            {
                HideFallbackOverlay();
                int hr = DwmpActivateLivePreview(1, targetHwnd, dockHwnd, 1, IntPtr.Zero, 0);
                if (hr == 0)
                {
                    _nativePeekActive = true;
                    _currentTarget = targetHwnd;
                    return;
                }
            }
            catch (EntryPointNotFoundException)
            {
                _nativePeekSupported = false;
            }
            catch
            {
                // Fall through to official DwmRegisterThumbnail fallback
            }
        }

        // 2. Fallback: Official DwmRegisterThumbnail directly over target window rect (zero dark scrim!)
        ShowFallbackThumbnailPeek(targetHwnd, dockHwnd);
    }

    public void HidePeek()
    {
        if (_nativePeekActive)
        {
            _nativePeekActive = false;
            try
            {
                DwmpActivateLivePreview(0, IntPtr.Zero, _lastDockHwnd, 1, IntPtr.Zero, 0);
            }
            catch { }
        }

        HideFallbackOverlay();
        _currentTarget = IntPtr.Zero;
    }

    private void EnsureFallbackWindowCreated()
    {
        if (_disposed || _fallbackPeekWindow != null) return;

        _fallbackPeekWindow = new Window
        {
            WindowStyle = WindowStyle.None,
            ResizeMode = ResizeMode.NoResize,
            ShowInTaskbar = false,
            ShowActivated = false,
            AllowsTransparency = false,
            Topmost = true,
            Background = System.Windows.Media.Brushes.Black,
            Left = -32000,
            Top = -32000,
            Width = 1,
            Height = 1
        };
        var helper = new WindowInteropHelper(_fallbackPeekWindow);
        _fallbackPeekHwnd = helper.EnsureHandle();
        if (_fallbackPeekHwnd != IntPtr.Zero)
        {
            int ex = Win32Interop.GetWindowLong(_fallbackPeekHwnd, Win32Interop.GWL_EXSTYLE);
            Win32Interop.SetWindowLong(
                _fallbackPeekHwnd,
                Win32Interop.GWL_EXSTYLE,
                ex | WsExToolWindow | WsExTransparent | WsExNoActivate);

            int disableTransitions = 1;
            DwmSetWindowAttribute(_fallbackPeekHwnd, DwmwaTransitionsForceDisabled, ref disableTransitions, sizeof(int));

            int round = DwmwcpRound;
            DwmSetWindowAttribute(_fallbackPeekHwnd, DwmwaWindowCornerPreference, ref round, sizeof(int));
        }
        _fallbackPeekWindow.Show();
        if (_fallbackPeekHwnd != IntPtr.Zero) ShowWindow(_fallbackPeekHwnd, SwHide);
    }

    private void ShowFallbackThumbnailPeek(IntPtr targetHwnd, IntPtr dockHwnd)
    {
        EnsureFallbackWindowCreated();
        if (_fallbackPeekHwnd == IntPtr.Zero || targetHwnd == _fallbackPeekHwnd)
        {
            HideFallbackOverlay();
            return;
        }

        if (!TryComputeTargetRect(targetHwnd, dockHwnd, out var targetRect))
        {
            HideFallbackOverlay();
            return;
        }

        UnregisterFallbackThumbnail();

        int hr = DwmRegisterThumbnail(_fallbackPeekHwnd, targetHwnd, out IntPtr thumb);
        if (hr != 0 || thumb == IntPtr.Zero)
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

        int w = Math.Max(64, targetRect.Width);
        int h = Math.Max(64, targetRect.Height);

        IntPtr insertAfterDock = dockHwnd != IntPtr.Zero ? dockHwnd : IntPtr.Zero;
        SetWindowPos(_fallbackPeekHwnd, insertAfterDock, targetRect.Left, targetRect.Top, w, h, SwpNoActivate | SwpShowWindow);

        var props = new DWM_THUMBNAIL_PROPERTIES
        {
            dwFlags = DwmTnpRectDestination | DwmTnpVisible | DwmTnpOpacity | DwmTnpSourceClientAreaOnly,
            rcDestination = new Win32Interop.RECT { Left = 0, Top = 0, Right = w, Bottom = h },
            opacity = 255,
            fVisible = true,
            fSourceClientAreaOnly = false
        };
        DwmUpdateThumbnailProperties(_fallbackThumbHandle, ref props);
        _fallbackVisible = true;
    }

    private void HideFallbackOverlay()
    {
        UnregisterFallbackThumbnail();
        if (_fallbackVisible)
        {
            _fallbackVisible = false;
            if (_fallbackPeekHwnd != IntPtr.Zero) ShowWindow(_fallbackPeekHwnd, SwHide);
        }
    }

    private void UnregisterFallbackThumbnail()
    {
        if (_fallbackThumbHandle != IntPtr.Zero)
        {
            try { DwmUnregisterThumbnail(_fallbackThumbHandle); } catch { }
            _fallbackThumbHandle = IntPtr.Zero;
        }
    }

    private static bool TryComputeTargetRect(IntPtr targetHwnd, IntPtr dockHwnd, out Win32Interop.RECT targetRect)
    {
        targetRect = default;

        IntPtr hMon = MonitorFromWindow(
            IsIconic(targetHwnd) && dockHwnd != IntPtr.Zero ? dockHwnd : targetHwnd,
            MonitorDefaultToNearest);
        var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        bool hasMon = hMon != IntPtr.Zero && GetMonitorInfo(hMon, ref mi);

        if (!IsIconic(targetHwnd))
        {
            if (DwmGetWindowAttribute(targetHwnd, DwmwaExtendedFrameBounds, out var frameRect, Marshal.SizeOf<Win32Interop.RECT>()) == 0 &&
                frameRect.Width >= 48 && frameRect.Height >= 48)
            {
                targetRect = frameRect;
                return true;
            }
            if (Win32Interop.GetWindowRect(targetHwnd, out var winRect) &&
                winRect.Width >= 48 && winRect.Height >= 48)
            {
                targetRect = winRect;
                return true;
            }
            return false;
        }

        var wp = new WINDOWPLACEMENT { length = Marshal.SizeOf<WINDOWPLACEMENT>() };
        if (GetWindowPlacement(targetHwnd, ref wp))
        {
            if ((wp.flags & WpfRestoreToMaximized) != 0 || wp.showCmd == SwShowMaximized)
            {
                if (hasMon)
                {
                    targetRect = mi.rcWork;
                    return targetRect.Width >= 48 && targetRect.Height >= 48;
                }
            }

            var norm = wp.rcNormalPosition;
            if (hasMon)
            {
                int offX = mi.rcWork.Left - mi.rcMonitor.Left;
                int offY = mi.rcWork.Top - mi.rcMonitor.Top;
                norm.Left += offX;
                norm.Right += offX;
                norm.Top += offY;
                norm.Bottom += offY;
            }
            if (norm.Width >= 48 && norm.Height >= 48)
            {
                targetRect = norm;
                return true;
            }
        }

        return false;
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
