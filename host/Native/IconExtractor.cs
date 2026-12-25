using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace GlassDock.Native;

public static class IconExtractor
{
    private const int SIIGBF_BIGGERSIZEOK = 0x00;
    private const int SIIGBF_ICONONLY = 0x04;

    [StructLayout(LayoutKind.Sequential)]
    private struct SIZE
    {
        public int cx;
        public int cy;
    }

    [ComImport]
    [Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItemImageFactory
    {
        [PreserveSig]
        int GetImage([In, MarshalAs(UnmanagedType.Struct)] SIZE size, [In] int flags, out IntPtr phbm);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    private static extern int SHCreateItemFromParsingName(
        [In, MarshalAs(UnmanagedType.LPWStr)] string pszPath,
        [In] IntPtr pbc,
        [In, MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        [Out, MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeleteObject(IntPtr hObject);

    public static string? ExtractIconToCache(string filePath, string iconsDir, int size = 256)
    {
        if (string.IsNullOrWhiteSpace(filePath)) return null;
        if (!File.Exists(filePath) && !Directory.Exists(filePath)) return null;

        Directory.CreateDirectory(iconsDir);
        string hash = ComputeHash(filePath.ToLowerInvariant());
        string fileName = $"{hash}.png";
        string outputPath = Path.Combine(iconsDir, fileName);

        if (File.Exists(outputPath) && new FileInfo(outputPath).Length > 0)
        {
            return $"https://glassdock.assets/icons/{fileName}";
        }

        try
        {
            var factoryGuid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
            int hr = SHCreateItemFromParsingName(filePath, IntPtr.Zero, factoryGuid, out var factory);
            if (hr == 0 && factory != null)
            {
                try
                {
                    var desired = new SIZE { cx = size, cy = size };
                    int hrImg = factory.GetImage(desired, SIIGBF_BIGGERSIZEOK | SIIGBF_ICONONLY, out IntPtr hBitmap);
                    if (hrImg != 0 || hBitmap == IntPtr.Zero)
                    {
                        hrImg = factory.GetImage(desired, SIIGBF_BIGGERSIZEOK, out hBitmap);
                    }

                    if (hrImg == 0 && hBitmap != IntPtr.Zero)
                    {
                        try
                        {
                            using var bmp = CreateAlphaBitmapFromHBitmap(hBitmap);
                            bmp.Save(outputPath, ImageFormat.Png);
                            return $"https://glassdock.assets/icons/{fileName}";
                        }
                        finally
                        {
                            DeleteObject(hBitmap);
                        }
                    }
                }
                finally
                {
                    Marshal.ReleaseComObject(factory);
                }
            }
        }
        catch
        {
            // Fallback below
        }

        try
        {
            if (File.Exists(filePath))
            {
                using var ico = Icon.ExtractAssociatedIcon(filePath);
                if (ico != null)
                {
                    using var bmp = ico.ToBitmap();
                    bmp.Save(outputPath, ImageFormat.Png);
                    return $"https://glassdock.assets/icons/{fileName}";
                }
            }
        }
        catch
        {
            // Ignore extraction error
        }

        return null;
    }

    private static Bitmap CreateAlphaBitmapFromHBitmap(IntPtr hBitmap)
    {
        using var src = Image.FromHbitmap(hBitmap);
        var bounds = new Rectangle(0, 0, src.Width, src.Height);
        var srcData = src.LockBits(bounds, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var dest = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb);
            var destData = dest.LockBits(bounds, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            try
            {
                int byteCount = Math.Abs(srcData.Stride) * src.Height;
                byte[] buffer = new byte[byteCount];
                Marshal.Copy(srcData.Scan0, buffer, 0, byteCount);

                bool hasAlpha = false;
                for (int i = 3; i < buffer.Length; i += 4)
                {
                    if (buffer[i] != 0)
                    {
                        hasAlpha = true;
                        break;
                    }
                }

                if (!hasAlpha)
                {
                    for (int i = 3; i < buffer.Length; i += 4)
                    {
                        buffer[i] = 255;
                    }
                }

                Marshal.Copy(buffer, 0, destData.Scan0, byteCount);
            }
            finally
            {
                dest.UnlockBits(destData);
            }
            return dest;
        }
        finally
        {
            src.UnlockBits(srcData);
        }
    }

    private static string ComputeHash(string input)
    {
        byte[] bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(bytes, 0, 8).ToLowerInvariant();
    }
}
