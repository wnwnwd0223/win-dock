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
            var psi = new ProcessStartInfo
            {
                FileName = path,
                UseShellExecute = true,
                WorkingDirectory = File.Exists(path) ? Path.GetDirectoryName(path) ?? "" : ""
            };
            Process.Start(psi);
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
            if (File.Exists(path))
            {
                Process.Start("explorer.exe", $"/select,\"{path}\"");
            }
            else if (Directory.Exists(path))
            {
                Process.Start("explorer.exe", $"\"{path}\"");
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

    public static List<ScannedShortcut> ScanSystemShortcuts(string iconsDir)
    {
        var results = new List<ScannedShortcut>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        var scanTargets = new (string Dir, string Source, bool Recursive)[]
        {
            (Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "桌面", false),
            (Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), "公共桌面", false),
            (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs)), "开始菜单", true),
            (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms)), "公共开始菜单", true),
        };

        foreach (var (dir, source, recursive) in scanTargets)
        {
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) continue;

            IEnumerable<string> files;
            try
            {
                files = Directory.EnumerateFiles(
                    dir,
                    "*.*",
                    recursive ? SearchOption.AllDirectories : SearchOption.TopDirectoryOnly)
                    .Where(f =>
                    {
                        var ext = Path.GetExtension(f).ToLowerInvariant();
                        return ext == ".lnk" || ext == ".exe" || ext == ".url";
                    });
            }
            catch
            {
                continue;
            }

            foreach (var file in files)
            {
                string displayName = GetDisplayName(file);
                if (string.IsNullOrWhiteSpace(displayName)) continue;
                if (displayName.Contains("uninstall", StringComparison.OrdinalIgnoreCase) ||
                    displayName.Contains("卸载", StringComparison.OrdinalIgnoreCase) ||
                    displayName.Contains("readme", StringComparison.OrdinalIgnoreCase) ||
                    displayName.Contains("help", StringComparison.OrdinalIgnoreCase))
                    continue;

                if (!seen.Add(displayName)) continue;

                string? iconUrl = IconExtractor.ExtractIconToCache(file, iconsDir, 128);
                results.Add(new ScannedShortcut
                {
                    Name = displayName,
                    Path = file,
                    Source = source,
                    IconUrl = iconUrl ?? ""
                });

                if (results.Count >= 180) break;
            }
        }

        return results.OrderBy(r => r.Source != "桌面").ThenBy(r => r.Name).ToList();
    }
}
