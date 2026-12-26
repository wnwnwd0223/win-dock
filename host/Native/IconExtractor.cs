using System;
using System.Collections.Concurrent;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace GlassDock.Native;

public static class IconExtractor
{
    private const int SIIGBF_BIGGERSIZEOK = 0x00;
    private const int SIIGBF_ICONONLY = 0x04;
    private const uint BI_RGB = 0;
    private const uint DIB_RGB_COLORS = 0;
    private const uint WM_GETICON = 0x007F;
    private const uint SMTO_ABORTIFHUNG = 0x0002;
    private const int GCLP_HICON = -14;
    private const int GCLP_HICONSM = -34;

    private static readonly ConcurrentDictionary<string, object> PathLocks = new();

    private static readonly System.Collections.Generic.HashSet<string> WindowIconPriorityExes =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "applicationframehost.exe",
            "java.exe",
            "javaw.exe",
            "python.exe",
            "pythonw.exe",
            "electron.exe",
            "chrome_proxy.exe",
            "msedge_proxy.exe"
        };

    [StructLayout(LayoutKind.Sequential)]
    private struct ICONINFO
    {
        public bool fIcon;
        public int xHotspot;
        public int yHotspot;
        public IntPtr hbmMask;
        public IntPtr hbmColor;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SIZE
    {
        public int cx;
        public int cy;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAP
    {
        public int bmType;
        public int bmWidth;
        public int bmHeight;
        public int bmWidthBytes;
        public ushort bmPlanes;
        public ushort bmBitsPixel;
        public IntPtr bmBits;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public uint biSize;
        public int biWidth;
        public int biHeight;
        public ushort biPlanes;
        public ushort biBitCount;
        public uint biCompression;
        public uint biSizeImage;
        public int biXPelsPerMeter;
        public int biYPelsPerMeter;
        public uint biClrUsed;
        public uint biClrImportant;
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
    private static extern int GetObject(IntPtr hObject, int cbBuffer, out BITMAP lpvObject);

    [DllImport("gdi32.dll")]
    private static extern int GetDIBits(
        IntPtr hdc,
        IntPtr hbm,
        uint start,
        uint cLines,
        [Out] byte[] lpvBits,
        ref BITMAPINFOHEADER lpbmi,
        uint usage);

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeleteObject(IntPtr hObject);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    private static extern IntPtr SendMessageTimeout(
        IntPtr hWnd,
        uint Msg,
        IntPtr wParam,
        IntPtr lParam,
        uint fuFlags,
        uint uTimeout,
        out IntPtr lpdwResult);

    [DllImport("user32.dll", EntryPoint = "GetClassLongPtr")]
    private static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "GetClassLong")]
    private static extern uint GetClassLong32(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetIconInfo(IntPtr hIcon, out ICONINFO piconinfo);

    private static IntPtr GetClassLongPtrSafe(IntPtr hWnd, int nIndex) =>
        IntPtr.Size == 8 ? GetClassLongPtr64(hWnd, nIndex) : new IntPtr(GetClassLong32(hWnd, nIndex));

    /// <summary>
    /// Extracts a live window's own icon (WM_GETICON / GCLP_HICON) into PNG cache,
    /// upgrading blurry &lt;48px legacy Win32 icons via high-DPI 256px Shell extraction when available.
    /// </summary>
    public static string? ExtractWindowIconToCache(
        IntPtr hWnd,
        string? exeFullPath,
        string appKey,
        string iconsDir,
        int size = 256)
    {
        try
        {
            Directory.CreateDirectory(iconsDir);
            string normalizedKey = (appKey ?? "").Trim().ToLowerInvariant();
            bool preferRawWindowIcon =
                string.IsNullOrWhiteSpace(exeFullPath) ||
                WindowIconPriorityExes.Contains(normalizedKey);

            IntPtr hIcon = TryGetWindowIconHandle(hWnd);
            int iconWidth = hIcon != IntPtr.Zero ? GetIconPixelWidth(hIcon) : 0;

            // Use the window's own HICON directly when it's high-res (>=48px) or for runtime/UWP hosts
            if (hIcon != IntPtr.Zero && (iconWidth >= 48 || preferRawWindowIcon))
            {
                string? saved = SaveWindowHIconToCache(hIcon, normalizedKey, exeFullPath, iconsDir);
                if (!string.IsNullOrWhiteSpace(saved)) return saved;
            }

            // For standard Win32 apps whose WM_GETICON is tiny (<48px) or absent, prefer crisp 256px exe icon
            if (!string.IsNullOrWhiteSpace(exeFullPath) && File.Exists(exeFullPath))
            {
                string? fromExe = ExtractIconToCache(exeFullPath, iconsDir, size);
                if (!string.IsNullOrWhiteSpace(fromExe)) return fromExe;
            }

            // Final fallback: save whatever HICON the window provided
            if (hIcon != IntPtr.Zero)
            {
                return SaveWindowHIconToCache(hIcon, normalizedKey, exeFullPath, iconsDir);
            }
        }
        catch { }

        return null;
    }

    private static IntPtr TryGetWindowIconHandle(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return IntPtr.Zero;
        IntPtr hIcon = IntPtr.Zero;

        if (SendMessageTimeout(hWnd, WM_GETICON, new IntPtr(1), IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out hIcon) != IntPtr.Zero &&
            hIcon != IntPtr.Zero)
            return hIcon;

        if (SendMessageTimeout(hWnd, WM_GETICON, new IntPtr(2), IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out hIcon) != IntPtr.Zero &&
            hIcon != IntPtr.Zero)
            return hIcon;

        hIcon = GetClassLongPtrSafe(hWnd, GCLP_HICON);
        if (hIcon != IntPtr.Zero) return hIcon;

        if (SendMessageTimeout(hWnd, WM_GETICON, IntPtr.Zero, IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out hIcon) != IntPtr.Zero &&
            hIcon != IntPtr.Zero)
            return hIcon;

        return GetClassLongPtrSafe(hWnd, GCLP_HICONSM);
    }

    private static int GetIconPixelWidth(IntPtr hIcon)
    {
        try
        {
            if (!GetIconInfo(hIcon, out var info)) return 0;
            try
            {
                if (info.hbmColor != IntPtr.Zero &&
                    GetObject(info.hbmColor, Marshal.SizeOf<BITMAP>(), out var bm) != 0)
                {
                    return Math.Max(bm.bmWidth, bm.bmHeight);
                }
                if (info.hbmMask != IntPtr.Zero &&
                    GetObject(info.hbmMask, Marshal.SizeOf<BITMAP>(), out var bmMask) != 0)
                {
                    return bmMask.bmWidth;
                }
            }
            finally
            {
                if (info.hbmColor != IntPtr.Zero) DeleteObject(info.hbmColor);
                if (info.hbmMask != IntPtr.Zero) DeleteObject(info.hbmMask);
            }
        }
        catch { }
        return 0;
    }

    private static string? SaveWindowHIconToCache(IntPtr hIcon, string normalizedKey, string? exeFullPath, string iconsDir)
    {
        string seed = $"win|{normalizedKey}|{(exeFullPath ?? "").Trim().ToLowerInvariant()}";
        string hash = ComputeHash(seed);
        var gate = PathLocks.GetOrAdd("win_" + hash, _ => new object());

        lock (gate)
        {
            string fileName = $"win_{hash}_256.png";
            string outputPath = Path.Combine(iconsDir, fileName);
            if (File.Exists(outputPath) && new FileInfo(outputPath).Length > 0)
            {
                return $"https://glassdock.assets/icons/{fileName}";
            }

            string tempPath = outputPath + ".tmp";
            try
            {
                Bitmap? bmp = null;
                if (GetIconInfo(hIcon, out var info))
                {
                    try
                    {
                        if (info.hbmColor != IntPtr.Zero)
                        {
                            bmp = CreateTrueAlphaBitmapFromHBitmap(info.hbmColor, rejectOpaqueFallback: true);
                        }
                    }
                    finally
                    {
                        if (info.hbmColor != IntPtr.Zero) DeleteObject(info.hbmColor);
                        if (info.hbmMask != IntPtr.Zero) DeleteObject(info.hbmMask);
                    }
                }

                if (bmp == null)
                {
                    using var ico = Icon.FromHandle(hIcon);
                    bmp = ico.ToBitmap();
                }

                using (bmp)
                {
                    bmp.Save(tempPath, ImageFormat.Png);
                }
                File.Move(tempPath, outputPath, overwrite: true);
                return $"https://glassdock.assets/icons/{fileName}";
            }
            catch
            {
                try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
                return null;
            }
        }
    }

    public static string? ExtractIconToCache(string filePath, string iconsDir, int size = 256, bool forceRefresh = false)
    {
        if (string.IsNullOrWhiteSpace(filePath)) return null;
        if (!File.Exists(filePath) && !Directory.Exists(filePath)) return null;

        string normalizedPath;
        try
        {
            normalizedPath = Path.GetFullPath(filePath).TrimEnd('\\', '/');
        }
        catch
        {
            normalizedPath = filePath.Trim();
        }

        Directory.CreateDirectory(iconsDir);
        string hash = ComputeHash(normalizedPath.ToLowerInvariant());
        var gate = PathLocks.GetOrAdd(hash, _ => new object());

        lock (gate)
        {
            string stableFileName = $"{hash}_{size}.png";
            string stablePath = Path.Combine(iconsDir, stableFileName);

            if (!forceRefresh)
            {
                // O(1) fast path for standard cache file; fall back to refreshed timestamped file only if missing
                if (File.Exists(stablePath) && new FileInfo(stablePath).Length > 0)
                {
                    return $"https://glassdock.assets/icons/{stableFileName}";
                }
                try
                {
                    var latest = Directory.EnumerateFiles(iconsDir, $"{hash}_{size}_*.png")
                        .OrderByDescending(File.GetLastWriteTimeUtc)
                        .FirstOrDefault();
                    if (latest != null && new FileInfo(latest).Length > 0)
                    {
                        return $"https://glassdock.assets/icons/{Path.GetFileName(latest)}";
                    }
                }
                catch { }
            }

            string targetFileName = forceRefresh
                ? $"{hash}_{size}_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}.png"
                : stableFileName;
            string outputPath = Path.Combine(iconsDir, targetFileName);
            string tempPath = outputPath + ".tmp";

            bool extracted = TryExtractWithShellFactory(normalizedPath, size, tempPath)
                          || TryExtractWithAssociatedIcon(normalizedPath, tempPath);

            if (!extracted)
            {
                try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
                return File.Exists(stablePath) ? $"https://glassdock.assets/icons/{stableFileName}" : null;
            }

            try
            {
                File.Move(tempPath, outputPath, overwrite: true);
            }
            catch
            {
                try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
                return null;
            }

            if (forceRefresh)
            {
                // Best-effort cleanup of older cached versions for this hash
                try
                {
                    foreach (var oldFile in Directory.EnumerateFiles(iconsDir, $"{hash}_*.png"))
                    {
                        if (!string.Equals(oldFile, outputPath, StringComparison.OrdinalIgnoreCase))
                        {
                            try { File.Delete(oldFile); } catch { }
                        }
                    }
                }
                catch { }
            }

            return $"https://glassdock.assets/icons/{targetFileName}";
        }
    }

    private static bool TryExtractWithShellFactory(string path, int size, string outputPath)
    {
        IShellItemImageFactory? factory = null;
        try
        {
            var factoryGuid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
            int hr = SHCreateItemFromParsingName(path, IntPtr.Zero, factoryGuid, out factory);
            if (hr != 0 || factory == null) return false;

            var desired = new SIZE { cx = size, cy = size };
            IntPtr hBitmap = IntPtr.Zero;
            int hrImg = factory.GetImage(desired, SIIGBF_BIGGERSIZEOK | SIIGBF_ICONONLY, out hBitmap);
            if (hrImg != 0 || hBitmap == IntPtr.Zero)
            {
                if (hBitmap != IntPtr.Zero)
                {
                    DeleteObject(hBitmap);
                    hBitmap = IntPtr.Zero;
                }
                hrImg = factory.GetImage(desired, SIIGBF_BIGGERSIZEOK, out hBitmap);
            }

            if (hrImg == 0 && hBitmap != IntPtr.Zero)
            {
                try
                {
                    string ext = Path.GetExtension(path).ToLowerInvariant();
                    bool isExecutableLike = ext == ".exe" || ext == ".lnk" || ext == ".ico" || ext == ".dll";
                    using var bmp = CreateTrueAlphaBitmapFromHBitmap(hBitmap, rejectOpaqueFallback: isExecutableLike);
                    if (bmp != null)
                    {
                        bmp.Save(outputPath, ImageFormat.Png);
                        return true;
                    }
                }
                finally
                {
                    DeleteObject(hBitmap);
                }
            }
            else if (hBitmap != IntPtr.Zero)
            {
                DeleteObject(hBitmap);
            }
        }
        catch
        {
            // Fallback to associated icon
        }
        finally
        {
            if (factory != null)
            {
                try { Marshal.ReleaseComObject(factory); } catch { }
            }
        }
        return false;
    }

    private static bool TryExtractWithAssociatedIcon(string path, string outputPath)
    {
        try
        {
            if (!File.Exists(path)) return false;
            using var ico = Icon.ExtractAssociatedIcon(path);
            if (ico == null) return false;
            using var bmp = ico.ToBitmap();
            bmp.Save(outputPath, ImageFormat.Png);
            return true;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// Reads raw 32bpp BGRA pixels via GetDIBits, detects and un-premultiplies Win11 PARGB icons
    /// so semi-transparent shadows have zero dark halo, and lets legacy alpha-less .exe icons
    /// fall back to ExtractAssociatedIcon instead of painting a black opaque square.
    /// </summary>
    private static Bitmap? CreateTrueAlphaBitmapFromHBitmap(IntPtr hBitmap, bool rejectOpaqueFallback)
    {
        if (GetObject(hBitmap, Marshal.SizeOf<BITMAP>(), out var bm) == 0)
            return null;

        if (rejectOpaqueFallback && bm.bmBitsPixel < 32)
            return null;

        int width = bm.bmWidth;
        int height = bm.bmHeight;
        if (width <= 0 || height <= 0) return null;

        var bmi = new BITMAPINFOHEADER
        {
            biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
            biWidth = width,
            biHeight = -height, // top-down DIB
            biPlanes = 1,
            biBitCount = 32,
            biCompression = BI_RGB
        };

        byte[] pixels = new byte[width * height * 4];
        IntPtr hdc = GetDC(IntPtr.Zero);
        int lines;
        try
        {
            lines = GetDIBits(hdc, hBitmap, 0, (uint)height, pixels, ref bmi, DIB_RGB_COLORS);
        }
        finally
        {
            ReleaseDC(IntPtr.Zero, hdc);
        }

        if (lines == 0) return null;

        bool hasAlpha = false;
        bool hasAnyTransparent = false;
        bool hasSemiTransparent = false;
        bool exceedsAlpha = false;

        for (int i = 0; i < pixels.Length; i += 4)
        {
            byte b = pixels[i];
            byte g = pixels[i + 1];
            byte r = pixels[i + 2];
            byte a = pixels[i + 3];
            if (a != 0) hasAlpha = true;
            if (a < 255) hasAnyTransparent = true;
            if (a > 0 && a < 255) hasSemiTransparent = true;
            if (r > a || g > a || b > a) exceedsAlpha = true;
        }

        if (!hasAlpha)
        {
            if (rejectOpaqueFallback) return null;
            for (int i = 3; i < pixels.Length; i += 4) pixels[i] = 255;
        }
        else if (!hasAnyTransparent && rejectOpaqueFallback && AreFourCornersBlack(pixels, width, height))
        {
            // Legacy/GDI 32bpp bitmap with all-255 alpha and solid black background corners
            return null;
        }
        else if (hasSemiTransparent && !exceedsAlpha)
        {
            // Un-premultiply PARGB -> straight ARGB for clean PNG output
            for (int i = 0; i < pixels.Length; i += 4)
            {
                byte a = pixels[i + 3];
                if (a > 0 && a < 255)
                {
                    pixels[i] = (byte)Math.Min(255, (pixels[i] * 255 + (a >> 1)) / a);
                    pixels[i + 1] = (byte)Math.Min(255, (pixels[i + 1] * 255 + (a >> 1)) / a);
                    pixels[i + 2] = (byte)Math.Min(255, (pixels[i + 2] * 255 + (a >> 1)) / a);
                }
            }
        }

        var dest = new Bitmap(width, height, PixelFormat.Format32bppArgb);
        try
        {
            var rect = new Rectangle(0, 0, width, height);
            var data = dest.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            try
            {
                int rowBytes = width * 4;
                if (data.Stride == rowBytes)
                {
                    Marshal.Copy(pixels, 0, data.Scan0, pixels.Length);
                }
                else
                {
                    for (int y = 0; y < height; y++)
                    {
                        Marshal.Copy(pixels, y * rowBytes, IntPtr.Add(data.Scan0, y * data.Stride), rowBytes);
                    }
                }
            }
            finally
            {
                dest.UnlockBits(data);
            }
            return dest;
        }
        catch
        {
            dest.Dispose();
            return null;
        }
    }

    public static bool NeedsIconUpgrade(string? iconUrl, string iconsDir)
    {
        if (string.IsNullOrWhiteSpace(iconUrl)) return true;

        const string prefix = "https://glassdock.assets/icons/";
        if (!iconUrl.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return false;

        string fileName = iconUrl[prefix.Length..].Trim();
        if (string.IsNullOrWhiteSpace(fileName)) return true;

        // Legacy pre-true-alpha cache files lacked the "_256" size suffix (e.g. "4cee57f2a02b5c67.png")
        if (!fileName.Contains("_256", StringComparison.OrdinalIgnoreCase)) return true;

        string fullPath = Path.Combine(iconsDir, fileName);
        if (!File.Exists(fullPath)) return true;

        try
        {
            var fi = new FileInfo(fullPath);
            if (fi.Length == 0) return true;
        }
        catch
        {
            return true;
        }

        return IsOpaqueBlackBoxPng(fullPath);
    }

    public static bool IsOpaqueBlackBoxPng(string filePath)
    {
        try
        {
            using var bmp = new Bitmap(filePath);
            if (bmp.Width < 4 || bmp.Height < 4) return false;
            var corners = new[]
            {
                bmp.GetPixel(0, 0),
                bmp.GetPixel(bmp.Width - 1, 0),
                bmp.GetPixel(0, bmp.Height - 1),
                bmp.GetPixel(bmp.Width - 1, bmp.Height - 1)
            };
            return corners.All(c => c.A == 255 && c.R <= 3 && c.G <= 3 && c.B <= 3);
        }
        catch
        {
            return false;
        }
    }

    private static bool AreFourCornersBlack(byte[] bgra, int width, int height)
    {
        if (width < 2 || height < 2) return false;
        int[] offsets =
        {
            0,
            (width - 1) * 4,
            (height - 1) * width * 4,
            ((height - 1) * width + (width - 1)) * 4
        };
        foreach (int o in offsets)
        {
            if (bgra[o] > 3 || bgra[o + 1] > 3 || bgra[o + 2] > 3) return false;
        }
        return true;
    }

    private static string ComputeHash(string input)
    {
        byte[] bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(bytes, 0, 8).ToLowerInvariant();
    }
}
