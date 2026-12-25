using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using Microsoft.Win32;

namespace GlassDock.Native;

public static class WallpaperService
{
    public static string? PrepareWallpaperAsset(string assetsDir, int targetWidth, int targetHeight)
    {
        Directory.CreateDirectory(assetsDir);
        string? sourcePath = GetCurrentWallpaperPath();
        if (string.IsNullOrWhiteSpace(sourcePath) || !File.Exists(sourcePath))
            return null;

        string outputPath = Path.Combine(assetsDir, "wallpaper.jpg");
        try
        {
            using var original = Image.FromFile(sourcePath);
            using var canvas = new Bitmap(targetWidth, targetHeight, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(canvas))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.CompositingQuality = CompositingQuality.HighQuality;

                // Cover fill matching Windows default "Fill" mode
                double scaleX = (double)targetWidth / original.Width;
                double scaleY = (double)targetHeight / original.Height;
                double scale = Math.Max(scaleX, scaleY);

                int drawW = (int)Math.Ceiling(original.Width * scale);
                int drawH = (int)Math.Ceiling(original.Height * scale);
                int offsetX = (targetWidth - drawW) / 2;
                int offsetY = (targetHeight - drawH) / 2;

                g.DrawImage(original, offsetX, offsetY, drawW, drawH);
            }

            canvas.Save(outputPath, ImageFormat.Jpeg);
            long stamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            return $"https://glassdock.assets/wallpaper.jpg?t={stamp}";
        }
        catch
        {
            return null;
        }
    }

    public static string? CaptureRegionAsset(string assetsDir, int x, int y, int width, int height)
    {
        if (width <= 0 || height <= 0) return null;
        Directory.CreateDirectory(assetsDir);
        string outputPath = Path.Combine(assetsDir, "live-backdrop.jpg");
        try
        {
            using var bmp = new Bitmap(width, height, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(bmp))
            {
                g.CopyFromScreen(x, y, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
            }
            bmp.Save(outputPath, ImageFormat.Jpeg);
            long stamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            return $"https://glassdock.assets/live-backdrop.jpg?t={stamp}";
        }
        catch
        {
            return null;
        }
    }

    private static string? GetCurrentWallpaperPath()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop");
            string? path = key?.GetValue("WallPaper") as string;
            if (!string.IsNullOrWhiteSpace(path) && File.Exists(path))
                return path;
        }
        catch { }

        string transcoded = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            @"Microsoft\Windows\Themes\TranscodedWallpaper");
        return File.Exists(transcoded) ? transcoded : null;
    }
}
