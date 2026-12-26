using System.Diagnostics;
using System.IO;
using GlassDock.Models;

namespace GlassDock.Native;

public static class ShellHelper
{
    private static readonly string[] IgnoredShortcutTokens = ["uninstall", "卸载", "readme", "help"];

    public static bool LaunchItem(string path)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        try
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            bool preserveShellWorkingDir = ext is ".lnk" or ".url";
            using var _ = Process.Start(new ProcessStartInfo
            {
                FileName = path,
                UseShellExecute = true,
                WorkingDirectory = !preserveShellWorkingDir && File.Exists(path) ? Path.GetDirectoryName(path) ?? "" : ""
            });
            return true;
        }
        catch { return false; }
    }

    public static void OpenInExplorer(string path)
    {
        if (string.IsNullOrWhiteSpace(path)) return;
        try
        {
            string? args = null;
            if (File.Exists(path))
                args = $"/select,\"{path}\"";
            else if (Directory.Exists(path))
            {
                string safeDir = path.EndsWith("\\") && path.Length > 3 ? path.TrimEnd('\\') : path;
                args = safeDir.EndsWith("\\") ? $"\"{safeDir}\\\"" : $"\"{safeDir}\"";
            }

            if (args != null)
                using (Process.Start(new ProcessStartInfo("explorer.exe", args) { UseShellExecute = true })) { }
        }
        catch { }
    }

    public static string GetDisplayName(string path)
    {
        if (Directory.Exists(path))
        {
            var dirInfo = new DirectoryInfo(path);
            return string.IsNullOrEmpty(dirInfo.Name) ? path : dirInfo.Name;
        }
        string name = Path.GetFileNameWithoutExtension(path);
        return string.IsNullOrWhiteSpace(name) ? Path.GetFileName(path) : name;
    }

    /// <summary>Must run on STA thread (IShellItemImageFactory COM). Skips directory ReparsePoints to avoid symlink loops.</summary>
    public static List<ScannedShortcut> ScanSystemShortcuts(string iconsDir)
    {
        const int MaxShortcuts = 180;
        var results = new List<ScannedShortcut>();
        var seenPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        (Environment.SpecialFolder Folder, string Source, bool Recursive)[] scanTargets =
        [
            (Environment.SpecialFolder.DesktopDirectory, "桌面", false),
            (Environment.SpecialFolder.CommonDesktopDirectory, "公共桌面", false),
            (Environment.SpecialFolder.Programs, "开始菜单", true),
            (Environment.SpecialFolder.CommonPrograms, "公共开始菜单", true)
        ];

        foreach (var (folder, source, recursive) in scanTargets)
        {
            if (results.Count >= MaxShortcuts) break;
            string dir = Environment.GetFolderPath(folder);
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) continue;

            foreach (var file in EnumerateShortcutFilesSafe(dir, recursive))
            {
                if (results.Count >= MaxShortcuts) break;
                if (Path.GetExtension(file).ToLowerInvariant() is not (".lnk" or ".exe" or ".url")) continue;

                string displayName = GetDisplayName(file);
                if (string.IsNullOrWhiteSpace(displayName) ||
                    IgnoredShortcutTokens.Any(t => displayName.Contains(t, StringComparison.OrdinalIgnoreCase)))
                    continue;

                string fullPath;
                try { fullPath = Path.GetFullPath(file); } catch { continue; }
                if (!seenPaths.Add(fullPath) || !seenNames.Add(displayName)) continue;

                results.Add(new ScannedShortcut
                {
                    Name = displayName,
                    Path = fullPath,
                    Source = source,
                    IconUrl = IconExtractor.ExtractIconToCache(fullPath, iconsDir, 256) ?? ""
                });
            }
        }

        return results.OrderBy(r => r.Source is not ("桌面" or "公共桌面")).ThenBy(r => r.Name).ToList();
    }

    private static IEnumerable<string> EnumerateShortcutFilesSafe(string rootDir, bool recursive)
    {
        var stack = new Stack<string>();
        stack.Push(rootDir);

        while (stack.Count > 0)
        {
            string current = stack.Pop();
            IEnumerable<string> files;
            try { files = Directory.EnumerateFiles(current, "*.*", SearchOption.TopDirectoryOnly); }
            catch { continue; }

            foreach (var f in files) yield return f;
            if (!recursive) continue;

            IEnumerable<string> subDirs;
            try { subDirs = Directory.EnumerateDirectories(current, "*", SearchOption.TopDirectoryOnly); }
            catch { continue; }

            foreach (var sub in subDirs)
            {
                try
                {
                    if ((File.GetAttributes(sub) & FileAttributes.ReparsePoint) == 0) stack.Push(sub);
                }
                catch { }
            }
        }
    }
}
