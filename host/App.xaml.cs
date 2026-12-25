using System;
using System.Threading;
using System.Windows;

namespace GlassDock;

public partial class App : System.Windows.Application
{
    private Mutex? _singleInstanceMutex;
    private MainWindow? _mainWindow;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(true, "GlassDock_SingleInstance_Mutex_V1", out bool createdNew);
        if (!createdNew)
        {
            Shutdown();
            return;
        }

        bool isDev = Array.Exists(e.Args, a => a.Equals("--dev", StringComparison.OrdinalIgnoreCase)) ||
                     Environment.GetEnvironmentVariable("GLASSDOCK_DEV") == "1";

        _mainWindow = new MainWindow(isDev);
        _mainWindow.Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _singleInstanceMutex?.ReleaseMutex();
        _singleInstanceMutex?.Dispose();
        base.OnExit(e);
    }
}
