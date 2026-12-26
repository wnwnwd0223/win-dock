using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace GlassDock.Models;

public class DockAppItem
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("path")]
    public string Path { get; set; } = "";

    [JsonPropertyName("iconUrl")]
    public string IconUrl { get; set; } = "";
}

public class DockEntry
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];

    /// <summary>
    /// "app" | "group" | "folder" | "spacer" | "search"
    /// </summary>
    [JsonPropertyName("type")]
    public string Type { get; set; } = "app";

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("path")]
    public string Path { get; set; } = "";

    [JsonPropertyName("iconUrl")]
    public string IconUrl { get; set; } = "";

    [JsonPropertyName("customIcon")]
    public bool? CustomIcon { get; set; }

    [JsonPropertyName("groupColor")]
    public string? GroupColor { get; set; }

    /// <summary>
    /// For type == "folder": "modified" | "name"
    /// </summary>
    [JsonPropertyName("folderSort")]
    public string? FolderSort { get; set; }

    [JsonPropertyName("children")]
    public List<DockAppItem>? Children { get; set; }
}

public class DockSettings
{
    /// <summary>
    /// Legacy v1 field kept for smooth migration
    /// </summary>
    [JsonPropertyName("theme")]
    public string? LegacyTheme { get; set; }

    /// <summary>
    /// "dark" | "light" | "system"
    /// </summary>
    [JsonPropertyName("colorMode")]
    public string ColorMode { get; set; } = "dark";

    /// <summary>
    /// "ios-liquid" | "liquid-mercury" | "liquid-prism" | "liquid-frost" | "crystal-clear" | "frosted-acrylic" | "mica-silk" | "aurora-prism" | "obsidian-ceramic"
    /// </summary>
    [JsonPropertyName("material")]
    public string Material { get; set; } = "ios-liquid";

    /// <summary>
    /// "glass-shelf" (3D glass tabletop like RuanMei Desk) | "floating-pill"
    /// </summary>
    [JsonPropertyName("dockStyle")]
    public string DockStyle { get; set; } = "glass-shelf";

    /// <summary>
    /// "wallpaper" | "live"
    /// </summary>
    [JsonPropertyName("backdropMode")]
    public string BackdropMode { get; set; } = "wallpaper";

    /// <summary>
    /// "macos-wave" | "jelly-bounce" | "float-glow" | "tilt-3d" | "minimal-scale"
    /// </summary>
    [JsonPropertyName("hoverEffect")]
    public string HoverEffect { get; set; } = "macos-wave";

    /// <summary>
    /// "gsap-flip" | "genie-webgl" | "gsap-elastic" | "gsap-ribbon" | "gsap-3d-flip" | "macos-fan" | "gsap-snappy"
    /// </summary>
    [JsonPropertyName("drawerAnimation")]
    public string DrawerAnimation { get; set; } = "gsap-flip";

    /// <summary>
    /// "flap-3d" | "ios-shrink" | "genie-beam" | "minimal"
    /// </summary>
    [JsonPropertyName("folderIconAnimation")]
    public string FolderIconAnimation { get; set; } = "flap-3d";

    /// <summary>
    /// "silky" | "bouncy" | "crisp"
    /// </summary>
    [JsonPropertyName("motionFeel")]
    public string MotionFeel { get; set; } = "silky";

    /// <summary>
    /// "pill" | "rounded" | "sharp"
    /// </summary>
    [JsonPropertyName("cornerStyle")]
    public string CornerStyle { get; set; } = "rounded";

    [JsonPropertyName("autoHide")]
    public bool AutoHide { get; set; } = false;

    [JsonPropertyName("autoHideFullscreen")]
    public bool AutoHideFullscreen { get; set; } = true;

    [JsonPropertyName("showRunningIndicators")]
    public bool ShowRunningIndicators { get; set; } = true;

    [JsonPropertyName("showRecentApps")]
    public bool ShowRecentApps { get; set; } = true;

    [JsonPropertyName("maxRecentApps")]
    public int MaxRecentApps { get; set; } = 10;

    [JsonPropertyName("showRecycleBin")]
    public bool ShowRecycleBin { get; set; } = true;

    [JsonPropertyName("showReflection")]
    public bool ShowReflection { get; set; } = true;

    [JsonPropertyName("showTooltips")]
    public bool ShowTooltips { get; set; } = true;

    [JsonPropertyName("globalHotkeyEnabled")]
    public bool GlobalHotkeyEnabled { get; set; } = true;

    [JsonPropertyName("iconSize")]
    public int IconSize { get; set; } = 48;

    [JsonPropertyName("bottomMargin")]
    public int BottomMargin { get; set; } = 12;

    [JsonPropertyName("dockOffsetX")]
    public int DockOffsetX { get; set; } = 0;

    [JsonPropertyName("dockLocked")]
    public bool DockLocked { get; set; } = false;

    [JsonPropertyName("glassOpacity")]
    public double GlassOpacity { get; set; } = 0;

    [JsonPropertyName("blurStrength")]
    public int BlurStrength { get; set; } = 6;

    [JsonPropertyName("refractionStrength")]
    public int RefractionStrength { get; set; } = 70;

    [JsonPropertyName("dispersionStrength")]
    public int DispersionStrength { get; set; } = 20;

    [JsonPropertyName("specularIntensity")]
    public int SpecularIntensity { get; set; } = 100;

    [JsonPropertyName("saturationBoost")]
    public int SaturationBoost { get; set; } = 140;

    [JsonPropertyName("glassElasticity")]
    public double GlassElasticity { get; set; } = 0.12;

    [JsonPropertyName("shelfLength")]
    public int ShelfLength { get; set; } = 32;

    [JsonPropertyName("shelfDepth")]
    public int ShelfDepth { get; set; } = 54;

    [JsonPropertyName("shelfThickness")]
    public int ShelfThickness { get; set; } = 7;

    [JsonPropertyName("shelfTilt")]
    public int ShelfTilt { get; set; } = 48;

    [JsonPropertyName("shelfTaper")]
    public int ShelfTaper { get; set; } = 50;

    [JsonPropertyName("shelfBottomGlow")]
    public bool ShelfBottomGlow { get; set; } = false;

    [JsonPropertyName("shelfCustomMaterial")]
    public bool ShelfCustomMaterial { get; set; } = false;

    [JsonPropertyName("shelfMaterial")]
    public string ShelfMaterial { get; set; } = "ios-liquid";

    [JsonPropertyName("shelfOpacity")]
    public double ShelfOpacity { get; set; } = 0.28;

    [JsonPropertyName("shelfBlur")]
    public int ShelfBlur { get; set; } = 6;

    [JsonPropertyName("shelfSpecular")]
    public int ShelfSpecular { get; set; } = 115;

    [JsonPropertyName("waveIntensity")]
    public int WaveIntensity { get; set; } = 100;
}

public class DockConfig
{
    [JsonPropertyName("version")]
    public int Version { get; set; } = 2;

    [JsonPropertyName("settings")]
    public DockSettings Settings { get; set; } = new();

    [JsonPropertyName("items")]
    public List<DockEntry> Items { get; set; } = new();
}

public class ScannedShortcut
{
    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("path")]
    public string Path { get; set; } = "";

    [JsonPropertyName("source")]
    public string Source { get; set; } = "";

    [JsonPropertyName("iconUrl")]
    public string IconUrl { get; set; } = "";
}

public class InteractiveRect
{
    [JsonPropertyName("x")]
    public double X { get; set; }

    [JsonPropertyName("y")]
    public double Y { get; set; }

    [JsonPropertyName("width")]
    public double Width { get; set; }

    [JsonPropertyName("height")]
    public double Height { get; set; }
}

public static class ConfigStore
{
    private static readonly object IoLock = new();

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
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
                {
                    SaveInternal(configPath, primary!);
                }
                return primary!;
            }

            string bakPath = configPath + ".bak";
            if (File.Exists(configPath))
            {
                try
                {
                    string corruptPath = $"{configPath}.corrupt.{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}";
                    File.Move(configPath, corruptPath, overwrite: true);
                }
                catch { }
            }

            if (TryReadConfig(bakPath, out var recovered))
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
            string json = File.ReadAllText(path);
            var cfg = JsonSerializer.Deserialize<DockConfig>(json, JsonOptions);
            if (cfg != null && cfg.Items != null)
            {
                cfg.Settings ??= new DockSettings();
                MigrateIfNeeded(cfg);
                config = cfg;
                return true;
            }
        }
        catch { }
        return false;
    }

    private static void MigrateIfNeeded(DockConfig cfg)
    {
        if (cfg.Version < 2)
        {
            if (!string.IsNullOrWhiteSpace(cfg.Settings.LegacyTheme))
            {
                switch (cfg.Settings.LegacyTheme)
                {
                    case "liquid-light":
                        cfg.Settings.ColorMode = "light";
                        cfg.Settings.Material = "liquid-glass";
                        break;
                    case "acrylic-dark":
                        cfg.Settings.ColorMode = "dark";
                        cfg.Settings.Material = "frosted-acrylic";
                        break;
                    default:
                        cfg.Settings.ColorMode = "dark";
                        cfg.Settings.Material = "liquid-glass";
                        break;
                }
            }
            cfg.Settings.LegacyTheme = null;
            cfg.Version = 2;
        }
        if (cfg.Settings.Material == "liquid-glass")
        {
            cfg.Settings.Material = "ios-liquid";
        }
        if (string.IsNullOrWhiteSpace(cfg.Settings.DockStyle))
        {
            cfg.Settings.DockStyle = "glass-shelf";
        }
        if (string.IsNullOrWhiteSpace(cfg.Settings.ShelfMaterial) || cfg.Settings.ShelfMaterial == "liquid-glass")
        {
            cfg.Settings.ShelfMaterial = "ios-liquid";
        }
        if (cfg.Settings.SaturationBoost < 80) cfg.Settings.SaturationBoost = 220;
        if (cfg.Settings.ShelfDepth < 32) cfg.Settings.ShelfDepth = 54;
        if (cfg.Settings.ShelfThickness < 0) cfg.Settings.ShelfThickness = 7;
        if (cfg.Settings.ShelfTilt < 24) cfg.Settings.ShelfTilt = 48;
        if (cfg.Settings.WaveIntensity < 40) cfg.Settings.WaveIntensity = 100;
        if (cfg.Settings.MaxRecentApps < 4 || cfg.Settings.MaxRecentApps > 16) cfg.Settings.MaxRecentApps = 10;
    }

    private static bool UpgradeBrokenIconsIfNeeded(DockConfig cfg, string iconsDir)
    {
        bool changed = false;
        foreach (var entry in cfg.Items)
        {
            if (entry.Type == "app" && entry.CustomIcon != true && !string.IsNullOrWhiteSpace(entry.Path))
            {
                if (Native.IconExtractor.NeedsIconUpgrade(entry.IconUrl, iconsDir))
                {
                    string? upgraded = Native.IconExtractor.ExtractIconToCache(entry.Path, iconsDir, 256, forceRefresh: true);
                    if (!string.IsNullOrWhiteSpace(upgraded) && upgraded != entry.IconUrl)
                    {
                        entry.IconUrl = upgraded;
                        changed = true;
                    }
                }
            }

            if (entry.Children != null)
            {
                foreach (var child in entry.Children)
                {
                    if (!string.IsNullOrWhiteSpace(child.Path) && Native.IconExtractor.NeedsIconUpgrade(child.IconUrl, iconsDir))
                    {
                        string? upgraded = Native.IconExtractor.ExtractIconToCache(child.Path, iconsDir, 256, forceRefresh: true);
                        if (!string.IsNullOrWhiteSpace(upgraded) && upgraded != child.IconUrl)
                        {
                            child.IconUrl = upgraded;
                            changed = true;
                        }
                    }
                }
            }
        }
        return changed;
    }

    public static void Save(string configPath, DockConfig config)
    {
        lock (IoLock)
        {
            SaveInternal(configPath, config);
        }
    }

    private static void SaveInternal(string configPath, DockConfig config)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(configPath)!);
        config.Settings.LegacyTheme = null;
        string json = JsonSerializer.Serialize(config, JsonOptions);

        string tempPath = configPath + ".tmp";
        string bakPath = configPath + ".bak";
        File.WriteAllText(tempPath, json);

        if (File.Exists(configPath))
        {
            bool replaced = false;
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    File.Replace(tempPath, configPath, bakPath, ignoreMetadataErrors: true);
                    replaced = true;
                    break;
                }
                catch
                {
                    System.Threading.Thread.Sleep(30);
                }
            }
            if (!replaced)
            {
                try { File.Copy(configPath, bakPath, true); } catch { }
                File.Move(tempPath, configPath, overwrite: true);
            }
        }
        else
        {
            File.Move(tempPath, configPath, overwrite: true);
        }
    }

    private static DockConfig CreateCleanDefault(string iconsDir)
    {
        string explorerPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            "explorer.exe");
        string explorerIcon = Native.IconExtractor.ExtractIconToCache(explorerPath, iconsDir, 256) ?? "";

        return new DockConfig
        {
            Version = 2,
            Settings = new DockSettings(),
            Items = new List<DockEntry>
            {
                new()
                {
                    Id = "sys-explorer",
                    Type = "app",
                    Name = "文件资源管理器",
                    Path = explorerPath,
                    IconUrl = explorerIcon
                },
                new()
                {
                    Id = "grp-default",
                    Type = "group",
                    Name = "常用分组",
                    GroupColor = "amber",
                    Children = new List<DockAppItem>()
                },
                new()
                {
                    Id = "sys-search",
                    Type = "search",
                    Name = "搜索"
                }
            }
        };
    }
}
