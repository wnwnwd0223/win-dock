using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace GlassDock.Models;

public class DockAppItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];
    public string Name { get; set; } = "";
    public string Path { get; set; } = "";
    public string IconUrl { get; set; } = "";
}

public class DockEntry
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];
    /// <summary>"app" | "group" | "folder" | "spacer" | "search"</summary>
    public string Type { get; set; } = "app";
    public string Name { get; set; } = "";
    public string Path { get; set; } = "";
    public string IconUrl { get; set; } = "";
    public bool? CustomIcon { get; set; }
    public string? GroupColor { get; set; }
    /// <summary>For type == "folder": "modified" | "name"</summary>
    public string? FolderSort { get; set; }
    public List<DockAppItem>? Children { get; set; }
}

public class DockSettings
{
    [JsonPropertyName("theme")]
    public string? LegacyTheme { get; set; }

    public string ColorMode { get; set; } = "dark";
    public string Material { get; set; } = "ios-liquid";
    public string DockStyle { get; set; } = "glass-shelf";
    public string BackdropMode { get; set; } = "wallpaper";
    public string HoverEffect { get; set; } = "macos-wave";
    public string DrawerAnimation { get; set; } = "gsap-flip";
    public string FolderIconAnimation { get; set; } = "flap-3d";
    public string MotionFeel { get; set; } = "silky";
    public string CornerStyle { get; set; } = "rounded";
    /// <summary>"auto" | "high" | "eco"</summary>
    public string PerformanceMode { get; set; } = "auto";

    public bool AutoHide { get; set; }
    public bool AutoHideFullscreen { get; set; } = true;
    public bool ShowRunningIndicators { get; set; } = true;
    public bool ShowRecentApps { get; set; } = true;
    public int MaxRecentApps { get; set; } = 10;
    public bool ShowRecycleBin { get; set; } = true;
    public bool ShowReflection { get; set; } = true;
    public bool ShowTooltips { get; set; } = true;
    public bool GlobalHotkeyEnabled { get; set; } = true;

    public int IconSize { get; set; } = 48;
    public int BottomMargin { get; set; } = 12;
    public int DockOffsetX { get; set; }
    public bool DockLocked { get; set; }

    public double GlassOpacity { get; set; }
    public int BlurStrength { get; set; } = 6;
    public int RefractionStrength { get; set; } = 70;
    public int DispersionStrength { get; set; } = 20;
    public int SpecularIntensity { get; set; } = 100;
    public int SaturationBoost { get; set; } = 140;
    public double GlassElasticity { get; set; } = 0.12;

    public int ShelfLength { get; set; } = 32;
    public int ShelfDepth { get; set; } = 54;
    public int ShelfThickness { get; set; } = 7;
    public int ShelfTilt { get; set; } = 48;
    public int ShelfTaper { get; set; } = 50;
    public bool ShelfBottomGlow { get; set; }
    public bool ShelfCustomMaterial { get; set; }
    public string ShelfMaterial { get; set; } = "ios-liquid";
    public double ShelfOpacity { get; set; } = 0.28;
    public int ShelfBlur { get; set; } = 6;
    public int ShelfSpecular { get; set; } = 115;
    public int WaveIntensity { get; set; } = 100;
}

public class DockConfig
{
    public int Version { get; set; } = 2;
    public DockSettings Settings { get; set; } = new();
    public List<DockEntry> Items { get; set; } = new();
}

public class ScannedShortcut
{
    public string Name { get; set; } = "";
    public string Path { get; set; } = "";
    public string Source { get; set; } = "";
    public string IconUrl { get; set; } = "";
}

public class InteractiveRect
{
    public double X { get; set; }
    public double Y { get; set; }
    public double Width { get; set; }
    public double Height { get; set; }
}

public static class ConfigStore
{
    private static readonly object IoLock = new();

    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    public static DockConfig LoadOrCreate(string configPath, string iconsDir)
    {
        lock (IoLock)
        {
            if (TryReadConfig(configPath, out var primary))
            {
                if (UpgradeBrokenIconsIfNeeded(primary!, iconsDir))
                    SaveInternal(configPath, primary!);
                return primary!;
            }

            if (File.Exists(configPath))
            {
                try { File.Move(configPath, $"{configPath}.corrupt.{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}", overwrite: true); } catch { }
            }

            if (TryReadConfig(configPath + ".bak", out var recovered))
            {
                UpgradeBrokenIconsIfNeeded(recovered!, iconsDir);
                SaveInternal(configPath, recovered!);
                return recovered!;
            }

            var initial = CreateCleanDefault(iconsDir);
            SaveInternal(configPath, initial);
            return initial;
        }
    }

    private static bool TryReadConfig(string path, out DockConfig? config)
    {
        config = null;
        try
        {
            if (!File.Exists(path)) return false;
            var cfg = JsonSerializer.Deserialize<DockConfig>(File.ReadAllText(path), JsonOptions);
            if (cfg?.Items == null) return false;
            cfg.Settings ??= new DockSettings();
            Sanitize(cfg);
            config = cfg;
            return true;
        }
        catch { return false; }
    }

    public static void Sanitize(DockConfig cfg)
    {
        var s = cfg.Settings ??= new DockSettings();
        if (cfg.Version < 2)
        {
            if (!string.IsNullOrWhiteSpace(s.LegacyTheme))
            {
                (s.ColorMode, s.Material) = s.LegacyTheme switch
                {
                    "liquid-light" => ("light", "ios-liquid"),
                    "acrylic-dark" => ("dark", "frosted-acrylic"),
                    _ => ("dark", "ios-liquid")
                };
            }
            s.LegacyTheme = null;
            cfg.Version = 2;
        }

        if (string.IsNullOrWhiteSpace(s.Material) || s.Material == "liquid-glass") s.Material = "ios-liquid";
        if (string.IsNullOrWhiteSpace(s.DockStyle)) s.DockStyle = "glass-shelf";
        if (string.IsNullOrWhiteSpace(s.ShelfMaterial) || s.ShelfMaterial == "liquid-glass") s.ShelfMaterial = "ios-liquid";
        if (s.PerformanceMode is not ("auto" or "high" or "eco")) s.PerformanceMode = "auto";

        s.IconSize = Math.Clamp(s.IconSize, 32, 72);
        s.BottomMargin = Math.Clamp(s.BottomMargin, 0, 280);
        s.DockOffsetX = Math.Clamp(s.DockOffsetX, -2400, 2400);
        s.GlassOpacity = Math.Clamp(s.GlassOpacity, 0, 0.96);
        s.BlurStrength = Math.Clamp(s.BlurStrength, 0, 48);
        s.RefractionStrength = Math.Clamp(s.RefractionStrength, 0, 140);
        s.DispersionStrength = Math.Clamp(s.DispersionStrength, 0, 100);
        s.SpecularIntensity = Math.Clamp(s.SpecularIntensity, 0, 200);
        s.SaturationBoost = s.SaturationBoost < 80 ? 220 : Math.Clamp(s.SaturationBoost, 80, 260);
        s.GlassElasticity = Math.Clamp(s.GlassElasticity, 0, 0.5);
        s.ShelfLength = Math.Clamp(s.ShelfLength, 0, 120);
        s.ShelfDepth = s.ShelfDepth < 32 ? 54 : Math.Clamp(s.ShelfDepth, 32, 96);
        s.ShelfThickness = s.ShelfThickness < 0 ? 7 : Math.Clamp(s.ShelfThickness, 0, 20);
        s.ShelfTilt = s.ShelfTilt < 24 ? 48 : Math.Clamp(s.ShelfTilt, 24, 72);
        s.ShelfTaper = Math.Clamp(s.ShelfTaper, 0, 100);
        s.ShelfOpacity = Math.Clamp(s.ShelfOpacity, 0, 0.96);
        s.ShelfBlur = Math.Clamp(s.ShelfBlur, 0, 48);
        s.ShelfSpecular = Math.Clamp(s.ShelfSpecular, 0, 200);
        s.WaveIntensity = s.WaveIntensity < 40 ? 100 : Math.Clamp(s.WaveIntensity, 40, 180);
        s.MaxRecentApps = s.MaxRecentApps is < 4 or > 16 ? 10 : s.MaxRecentApps;
    }

    private static bool UpgradeBrokenIconsIfNeeded(DockConfig cfg, string iconsDir)
    {
        bool changed = false;
        string TryUpgrade(string path, string currentUrl)
        {
            if (string.IsNullOrWhiteSpace(path) || !Native.IconExtractor.NeedsIconUpgrade(currentUrl, iconsDir))
                return currentUrl;
            string? upgraded = Native.IconExtractor.ExtractIconToCache(path, iconsDir, 256, forceRefresh: true);
            if (!string.IsNullOrWhiteSpace(upgraded) && upgraded != currentUrl)
            {
                changed = true;
                return upgraded;
            }
            return currentUrl;
        }

        foreach (var entry in cfg.Items)
        {
            if (entry.Type == "app" && entry.CustomIcon != true)
                entry.IconUrl = TryUpgrade(entry.Path, entry.IconUrl);

            if (entry.Children == null) continue;
            foreach (var child in entry.Children)
                child.IconUrl = TryUpgrade(child.Path, child.IconUrl);
        }
        return changed;
    }

    public static void Save(string configPath, DockConfig config)
    {
        lock (IoLock) SaveInternal(configPath, config);
    }

    private static void SaveInternal(string configPath, DockConfig config)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(configPath)!);
        config.Settings.LegacyTheme = null;
        string tempPath = configPath + ".tmp";
        string bakPath = configPath + ".bak";
        File.WriteAllText(tempPath, JsonSerializer.Serialize(config, JsonOptions));

        if (!File.Exists(configPath))
        {
            File.Move(tempPath, configPath, overwrite: true);
            return;
        }

        for (int attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                File.Replace(tempPath, configPath, bakPath, ignoreMetadataErrors: true);
                return;
            }
            catch { Thread.Sleep(30); }
        }

        try { File.Copy(configPath, bakPath, true); } catch { }
        File.Move(tempPath, configPath, overwrite: true);
    }

    private static DockConfig CreateCleanDefault(string iconsDir)
    {
        string explorerPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
        return new DockConfig
        {
            Version = 2,
            Settings = new DockSettings(),
            Items =
            [
                new()
                {
                    Id = "sys-explorer",
                    Type = "app",
                    Name = "文件资源管理器",
                    Path = explorerPath,
                    IconUrl = Native.IconExtractor.ExtractIconToCache(explorerPath, iconsDir, 256) ?? ""
                },
                new()
                {
                    Id = "grp-default",
                    Type = "group",
                    Name = "常用分组",
                    GroupColor = "amber",
                    Children = []
                },
                new() { Id = "sys-search", Type = "search", Name = "搜索" }
            ]
        };
    }
}
