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
    /// "app" | "group" | "search"
    /// </summary>
    [JsonPropertyName("type")]
    public string Type { get; set; } = "app";

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("path")]
    public string Path { get; set; } = "";

    [JsonPropertyName("iconUrl")]
    public string IconUrl { get; set; } = "";

    [JsonPropertyName("groupColor")]
    public string? GroupColor { get; set; }

    [JsonPropertyName("children")]
    public List<DockAppItem>? Children { get; set; }
}

public class DockSettings
{
    /// <summary>
    /// "liquid-dark" | "liquid-light" | "acrylic-dark"
    /// </summary>
    [JsonPropertyName("theme")]
    public string Theme { get; set; } = "liquid-dark";

    /// <summary>
    /// "wallpaper" | "live"
    /// </summary>
    [JsonPropertyName("backdropMode")]
    public string BackdropMode { get; set; } = "wallpaper";

    [JsonPropertyName("autoHide")]
    public bool AutoHide { get; set; } = false;

    [JsonPropertyName("magnification")]
    public bool Magnification { get; set; } = true;

    [JsonPropertyName("iconSize")]
    public int IconSize { get; set; } = 48;

    [JsonPropertyName("bottomMargin")]
    public int BottomMargin { get; set; } = 12;

    [JsonPropertyName("glassOpacity")]
    public double GlassOpacity { get; set; } = 0.72;
}

public class DockConfig
{
    [JsonPropertyName("version")]
    public int Version { get; set; } = 1;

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
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    public static DockConfig LoadOrCreate(string configPath, string iconsDir)
    {
        try
        {
            if (File.Exists(configPath))
            {
                string json = File.ReadAllText(configPath);
                var cfg = JsonSerializer.Deserialize<DockConfig>(json, JsonOptions);
                if (cfg != null && cfg.Items != null)
                {
                    cfg.Settings ??= new DockSettings();
                    return cfg;
                }
            }
        }
        catch { }

        var initial = CreateCleanDefault(iconsDir);
        Save(configPath, initial);
        return initial;
    }

    public static void Save(string configPath, DockConfig config)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(configPath)!);
        if (File.Exists(configPath))
        {
            try { File.Copy(configPath, configPath + ".bak", true); } catch { }
        }
        string json = JsonSerializer.Serialize(config, JsonOptions);
        File.WriteAllText(configPath, json);
    }

    private static DockConfig CreateCleanDefault(string iconsDir)
    {
        string explorerPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            "explorer.exe");
        string explorerIcon = Native.IconExtractor.ExtractIconToCache(explorerPath, iconsDir, 256) ?? "";

        return new DockConfig
        {
            Version = 1,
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
