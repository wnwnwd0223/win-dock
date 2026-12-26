using System.Drawing;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace GlassDock.Native;

public static class WallpaperService
{
    /// <summary>
    /// Thread-safe pure WIC pipeline: supports WebP/PNG/JPG/BMP, honors EXIF orientation, avoids file locks, writes atomically.
    /// </summary>
    public static string? PrepareWallpaperAsset(string assetsDir, int targetWidth, int targetHeight)
    {
        if (targetWidth <= 0 || targetHeight <= 0) return null;
        Directory.CreateDirectory(assetsDir);

        string? sourcePath = GetCurrentWallpaperPath();
        if (string.IsNullOrWhiteSpace(sourcePath) || !File.Exists(sourcePath)) return null;

        string fileName = $"wallpaper-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}.jpg";
        string outputPath = Path.Combine(assetsDir, fileName);
        string tempPath = outputPath + ".tmp";

        try
        {
            using var ms = new MemoryStream();
            using (var fs = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                fs.CopyTo(ms);
            if (ms.Length == 0) return null;
            ms.Position = 0;

            BitmapSource source = ApplyExifOrientation(
                BitmapDecoder.Create(ms, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad).Frames[0]);

            double scale = Math.Max((double)targetWidth / source.PixelWidth, (double)targetHeight / source.PixelHeight);
            var scaled = new TransformedBitmap(source, new ScaleTransform(scale, scale));
            int cropW = Math.Min(targetWidth, scaled.PixelWidth);
            int cropH = Math.Min(targetHeight, scaled.PixelHeight);
            int cropX = Math.Max(0, (scaled.PixelWidth - cropW) / 2);
            int cropY = Math.Max(0, (scaled.PixelHeight - cropH) / 2);

            BitmapSource finalImg = cropX > 0 || cropY > 0 || cropW != scaled.PixelWidth || cropH != scaled.PixelHeight
                ? new CroppedBitmap(scaled, new Int32Rect(cropX, cropY, cropW, cropH))
                : scaled;

            var encoder = new JpegBitmapEncoder { QualityLevel = 88 };
            encoder.Frames.Add(BitmapFrame.Create(finalImg));
            using (var outStream = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None))
                encoder.Save(outStream);

            File.Move(tempPath, outputPath, overwrite: true);
            CleanupOldAssets(assetsDir, "wallpaper-*.jpg", outputPath);
            return $"https://glassdock.assets/{fileName}";
        }
        catch
        {
            TryDelete(tempPath);
            TryDelete(outputPath);
            return null;
        }
    }

    private static BitmapSource ApplyExifOrientation(BitmapSource source)
    {
        try
        {
            if (source.Metadata is BitmapMetadata meta &&
                meta.ContainsQuery("System.Photo.Orientation") &&
                meta.GetQuery("System.Photo.Orientation") is ushort orientation)
            {
                Transform? t = orientation switch
                {
                    2 => new ScaleTransform(-1, 1),
                    3 => new RotateTransform(180),
                    4 => new ScaleTransform(1, -1),
                    6 => new RotateTransform(90),
                    8 => new RotateTransform(270),
                    _ => null
                };
                if (t != null) return new TransformedBitmap(source, t);
            }
        }
        catch { }
        return source;
    }

    public static Bitmap? CaptureScreenBitmap(int x, int y, int width, int height)
    {
        if (width <= 0 || height <= 0) return null;
        var bmp = new Bitmap(width, height, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
        try
        {
            using var g = Graphics.FromImage(bmp);
            g.CopyFromScreen(x, y, 0, 0, new System.Drawing.Size(width, height), CopyPixelOperation.SourceCopy);
            return bmp;
        }
        catch
        {
            bmp.Dispose();
            return null;
        }
    }

    private static void CleanupOldAssets(string assetsDir, string pattern, string keepPath)
    {
        try
        {
            foreach (var f in Directory.EnumerateFiles(assetsDir, pattern))
                if (!string.Equals(f, keepPath, StringComparison.OrdinalIgnoreCase)) TryDelete(f);
        }
        catch { }
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }

    private static string? GetCurrentWallpaperPath()
    {
        string transcoded = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            @"Microsoft\Windows\Themes\TranscodedWallpaper");

        string? regPath = null;
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop");
            if (key?.GetValue("WallPaper") is string val && !string.IsNullOrWhiteSpace(val) && File.Exists(val))
                regPath = val;
        }
        catch { }

        bool hasTranscoded = File.Exists(transcoded);
        if (hasTranscoded && regPath != null)
        {
            try { return File.GetLastWriteTimeUtc(transcoded) >= File.GetLastWriteTimeUtc(regPath) ? transcoded : regPath; }
            catch { return regPath; }
        }
        return regPath ?? (hasTranscoded ? transcoded : null);
    }
}
