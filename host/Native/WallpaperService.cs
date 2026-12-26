using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace GlassDock.Native;

public static class WallpaperService
{
    private static readonly ImageCodecInfo? JpegCodec =
        ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);

    /// <summary>
    /// Thread-safe pure WIC pipeline (can run on background thread without blocking WPF UI!).
    /// Supports WebP/PNG/JPG/BMP, honors EXIF orientation, avoids file locks, and writes atomically.
    /// </summary>
    public static string? PrepareWallpaperAsset(string assetsDir, int targetWidth, int targetHeight)
    {
        if (targetWidth <= 0 || targetHeight <= 0) return null;
        Directory.CreateDirectory(assetsDir);

        string? sourcePath = GetCurrentWallpaperPath();
        if (string.IsNullOrWhiteSpace(sourcePath) || !File.Exists(sourcePath))
            return null;

        long stamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        string fileName = $"wallpaper-{stamp}.jpg";
        string outputPath = Path.Combine(assetsDir, fileName);
        string tempPath = outputPath + ".tmp";

        try
        {
            using var ms = new MemoryStream();
            using (var fs = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                fs.CopyTo(ms);
            }
            if (ms.Length == 0) return null;
            ms.Position = 0;

            var decoder = BitmapDecoder.Create(ms, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            BitmapSource source = decoder.Frames[0];

            // Apply EXIF Orientation if present (e.g., portrait camera photos)
            source = ApplyExifOrientation(source);

            // Cover-fill scale + center crop in pure WIC (no UI-thread RenderTargetBitmap needed!)
            double scaleX = (double)targetWidth / source.PixelWidth;
            double scaleY = (double)targetHeight / source.PixelHeight;
            double scale = Math.Max(scaleX, scaleY);

            var scaled = new TransformedBitmap(source, new ScaleTransform(scale, scale));
            int cropW = Math.Min(targetWidth, scaled.PixelWidth);
            int cropH = Math.Min(targetHeight, scaled.PixelHeight);
            int cropX = Math.Max(0, (scaled.PixelWidth - cropW) / 2);
            int cropY = Math.Max(0, (scaled.PixelHeight - cropH) / 2);

            BitmapSource finalImg = (cropX > 0 || cropY > 0 || cropW != scaled.PixelWidth || cropH != scaled.PixelHeight)
                ? new CroppedBitmap(scaled, new Int32Rect(cropX, cropY, cropW, cropH))
                : scaled;

            var encoder = new JpegBitmapEncoder { QualityLevel = 88 };
            encoder.Frames.Add(BitmapFrame.Create(finalImg));

            using (var outStream = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                encoder.Save(outStream);
            }

            File.Move(tempPath, outputPath, overwrite: true);
            CleanupOldAssets(assetsDir, "wallpaper-*.jpg", outputPath);
            return $"https://glassdock.assets/{fileName}";
        }
        catch
        {
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
            try { if (File.Exists(outputPath)) File.Delete(outputPath); } catch { }
            return null;
        }
    }

    private static BitmapSource ApplyExifOrientation(BitmapSource source)
    {
        try
        {
            if (source.Metadata is BitmapMetadata meta && meta.ContainsQuery("System.Photo.Orientation"))
            {
                object? val = meta.GetQuery("System.Photo.Orientation");
                if (val is ushort orientation)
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

    public static string? SaveLiveBitmapAsset(Bitmap bmp, string assetsDir)
    {
        Directory.CreateDirectory(assetsDir);
        long stamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        string fileName = $"live-backdrop-{stamp}.jpg";
        string outputPath = Path.Combine(assetsDir, fileName);
        string tempPath = outputPath + ".tmp";

        Bitmap? scaled = null;
        try
        {
            // Downscale high-res live captures (>1280px wide) by 0.5x -> 4x faster encode/decode/GPU blur with identical frosted glass visuals
            Bitmap toSave = bmp;
            if (bmp.Width > 1280)
            {
                int sw = Math.Max(1, bmp.Width / 2);
                int sh = Math.Max(1, bmp.Height / 2);
                scaled = new Bitmap(sw, sh, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
                using (var g = Graphics.FromImage(scaled))
                {
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.Bilinear;
                    g.CompositingQuality = System.Drawing.Drawing2D.CompositingQuality.HighSpeed;
                    g.DrawImage(bmp, 0, 0, sw, sh);
                }
                toSave = scaled;
            }

            if (JpegCodec != null)
            {
                using var encParams = new EncoderParameters(1);
                encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 82L);
                toSave.Save(tempPath, JpegCodec, encParams);
            }
            else
            {
                toSave.Save(tempPath, ImageFormat.Jpeg);
            }

            File.Move(tempPath, outputPath, overwrite: true);
            CleanupOldAssets(assetsDir, "live-backdrop-*.jpg", outputPath);
            return $"https://glassdock.assets/{fileName}";
        }
        catch
        {
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
            try { if (File.Exists(outputPath)) File.Delete(outputPath); } catch { }
            return null;
        }
        finally
        {
            scaled?.Dispose();
        }
    }

    private static void CleanupOldAssets(string assetsDir, string pattern, string keepPath)
    {
        try
        {
            foreach (var f in Directory.EnumerateFiles(assetsDir, pattern))
            {
                if (!string.Equals(f, keepPath, StringComparison.OrdinalIgnoreCase))
                {
                    try { File.Delete(f); } catch { }
                }
            }
        }
        catch { }
    }

    private static string? GetCurrentWallpaperPath()
    {
        // Prefer TranscodedWallpaper when it's newer (Spotlight / slideshow updates TranscodedWallpaper cleanly)
        string transcoded = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            @"Microsoft\Windows\Themes\TranscodedWallpaper");

        string? regPath = null;
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop");
            string? val = key?.GetValue("WallPaper") as string;
            if (!string.IsNullOrWhiteSpace(val) && File.Exists(val))
                regPath = val;
        }
        catch { }

        bool hasTranscoded = File.Exists(transcoded);
        if (hasTranscoded && regPath != null)
        {
            try
            {
                return File.GetLastWriteTimeUtc(transcoded) >= File.GetLastWriteTimeUtc(regPath)
                    ? transcoded
                    : regPath;
            }
            catch
            {
                return regPath;
            }
        }

        return regPath ?? (hasTranscoded ? transcoded : null);
    }
}
