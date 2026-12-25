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

        try
        {
            // Non-locking read into memory stream + WPF WIC decoder (supports WebP / PNG / JPG / BMP on Win11!)
            byte[] fileBytes;
            using (var fs = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                fileBytes = new byte[fs.Length];
                fs.ReadExactly(fileBytes, 0, fileBytes.Length);
            }

            using var ms = new MemoryStream(fileBytes);
            var decoder = BitmapDecoder.Create(ms, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            var frame = decoder.Frames[0];

            double scaleX = (double)targetWidth / frame.PixelWidth;
            double scaleY = (double)targetHeight / frame.PixelHeight;
            double scale = Math.Max(scaleX, scaleY);

            double drawW = frame.PixelWidth * scale;
            double drawH = frame.PixelHeight * scale;
            double offsetX = (targetWidth - drawW) / 2.0;
            double offsetY = (targetHeight - drawH) / 2.0;

            var dv = new DrawingVisual();
            using (var dc = dv.RenderOpen())
            {
                dc.DrawImage(frame, new Rect(offsetX, offsetY, drawW, drawH));
            }

            var rtb = new RenderTargetBitmap(targetWidth, targetHeight, 96, 96, PixelFormats.Pbgra32);
            rtb.Render(dv);

            var encoder = new JpegBitmapEncoder { QualityLevel = 88 };
            encoder.Frames.Add(BitmapFrame.Create(rtb));

            using (var outStream = new FileStream(outputPath, FileMode.Create, FileAccess.Write, FileShare.Read))
            {
                encoder.Save(outStream);
            }

            CleanupOldAssets(assetsDir, "wallpaper-*.jpg", outputPath);
            return $"https://glassdock.assets/{fileName}";
        }
        catch
        {
            try { if (File.Exists(outputPath)) File.Delete(outputPath); } catch { }
            return null;
        }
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

        try
        {
            if (JpegCodec != null)
            {
                using var encParams = new EncoderParameters(1);
                encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 86L);
                bmp.Save(outputPath, JpegCodec, encParams);
            }
            else
            {
                bmp.Save(outputPath, ImageFormat.Jpeg);
            }

            CleanupOldAssets(assetsDir, "live-backdrop-*.jpg", outputPath);
            return $"https://glassdock.assets/{fileName}";
        }
        catch
        {
            try { if (File.Exists(outputPath)) File.Delete(outputPath); } catch { }
            return null;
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
