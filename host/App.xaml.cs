using System;
using System.Threading;
using System.Windows;
using GlassDock.Native;

namespace GlassDock;

public partial class App : System.Windows.Application
{
    private Mutex? _singleInstanceMutex;
    private bool _ownsMutex;
    private MainWindow? _mainWindow;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(true, "GlassDock_SingleInstance_Mutex_V1", out bool createdNew);
        _ownsMutex = createdNew;
        if (!createdNew)
        {
            Win32Interop.PostMessage(Win32Interop.HWND_BROADCAST, Win32Interop.WM_SHOW_EXISTING, IntPtr.Zero, IntPtr.Zero);
            Shutdown();
            return;
        }

        // Allow Windows shutdown / restart / logoff without blocking
        SessionEnding += (_, _) =>
        {
            _mainWindow?.ForceExitFromSystem();
        };

        bool isDev = Array.Exists(e.Args, a => a.Equals("--dev", StringComparison.OrdinalIgnoreCase)) ||
                     Environment.GetEnvironmentVariable("GLASSDOCK_DEV") == "1";

        _mainWindow = new MainWindow(isDev);
        _mainWindow.Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        if (_ownsMutex && _singleInstanceMutex != null)
        {
            try { _singleInstanceMutex.ReleaseMutex(); } catch { }
            _ownsMutex = false;
        }
        _singleInstanceMutex?.Dispose();
        _singleInstanceMutex = null;
        base.OnExit(e);
    }
}
