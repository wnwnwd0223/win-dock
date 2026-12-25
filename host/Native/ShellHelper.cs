using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using GlassDock.Models;

namespace GlassDock.Native;

public static class ShellHelper
{
    public static bool LaunchItem(string path)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        try
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            bool preserveShellWorkingDir = ext == ".lnk" || ext == ".url";

            var psi = new ProcessStartInfo
            {
                FileName = path,
                UseShellExecute = true,
                WorkingDirectory = !preserveShellWorkingDir && File.Exists(path)
                    ? Path.GetDirectoryName(path) ?? ""
                    : ""
            };
            using var proc = Process.Start(psi);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static void OpenInExplorer(string path)
    {
        if (string.IsNullOrWhiteSpace(path)) return;
        try
        {
            ProcessStartInfo? psi = null;
            if (File.Exists(path))
            {
                psi = new ProcessStartInfo("explorer.exe", $"/select,\"{path}\"") { UseShellExecute = true };
            }
            else if (Directory.Exists(path))
            {
                // Avoid trailing \" quote-escaping bug for drive roots like C:\
                string safeDir = path.EndsWith("\\") && path.Length > 3 ? path.TrimEnd('\\') : path;
                string arg = safeDir.EndsWith("\\") ? $"\"{safeDir}\\\"" : $"\"{safeDir}\"";
                psi = new ProcessStartInfo("explorer.exe", arg) { UseShellExecute = true };
            }

            if (psi != null)
            {
                using var proc = Process.Start(psi);
            }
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

    /// <summary>
    /// Must be called on an STA thread because IShellItemImageFactory is Shell COM.
    /// Keeps OneDrive cloud-placeholder .lnk files (ReparsePoint files) while skipping ReparsePoint directories to avoid symlink cycles.
    /// </summary>
    public static List<ScannedShortcut> ScanSystemShortcuts(string iconsDir)
    {
        const int MaxShortcuts = 180;
        var results = new List<ScannedShortcut>();
        var seenPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        var scanTargets = new (string Dir, string Source, bool Recursive)[]
        {
            (Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "桌面", false),
            (Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), "公共桌面", false),
            (Environment.GetFolderPath(Environment.SpecialFolder.Programs), "开始菜单", true),
            (Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), "公共开始菜单", true),
        };

        foreach (var (dir, source, recursive) in scanTargets)
        {
            if (results.Count >= MaxShortcuts) break;
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) continue;

            foreach (var file in EnumerateShortcutFilesSafe(dir, recursive))
            {
                if (results.Count >= MaxShortcuts) break;

                var ext = Path.GetExtension(file).ToLowerInvariant();
                if (ext != ".lnk" && ext != ".exe" && ext != ".url") continue;

                string displayName = GetDisplayName(file);
                if (string.IsNullOrWhiteSpace(displayName)) continue;
                if (displayName.Contains("uninstall", StringComparison.OrdinalIgnoreCase) ||
                    displayName.Contains("卸载", StringComparison.OrdinalIgnoreCase) ||
                    displayName.Contains("readme", StringComparison.OrdinalIgnoreCase) ||
                    displayName.Contains("help", StringComparison.OrdinalIgnoreCase))
                    continue;

                string fullPath;
                try { fullPath = Path.GetFullPath(file); } catch { continue; }
                if (!seenPaths.Add(fullPath)) continue;
                if (!seenNames.Add(displayName)) continue;

                string? iconUrl = IconExtractor.ExtractIconToCache(fullPath, iconsDir, 256);
                results.Add(new ScannedShortcut
                {
                    Name = displayName,
                    Path = fullPath,
                    Source = source,
                    IconUrl = iconUrl ?? ""
                });
            }
        }

        return results.OrderBy(r => r.Source != "桌面" && r.Source != "公共桌面").ThenBy(r => r.Name).ToList();
    }

    private static IEnumerable<string> EnumerateShortcutFilesSafe(string rootDir, bool recursive)
    {
        var stack = new Stack<string>();
        stack.Push(rootDir);

        while (stack.Count > 0)
        {
            string current = stack.Pop();
            IEnumerable<string> files;
            try
            {
                files = Directory.EnumerateFiles(current, "*.*", SearchOption.TopDirectoryOnly);
            }
            catch
            {
                continue;
            }

            foreach (var f in files)
            {
                yield return f;
            }

            if (!recursive) continue;

            IEnumerable<string> subDirs;
            try
            {
                subDirs = Directory.EnumerateDirectories(current, "*", SearchOption.TopDirectoryOnly);
            }
            catch
            {
                continue;
            }

            foreach (var sub in subDirs)
            {
                try
                {
                    var attr = File.GetAttributes(sub);
                    if ((attr & FileAttributes.ReparsePoint) != 0) continue;
                    stack.Push(sub);
                }
                catch { }
            }
        }
    }
}
