using System.Collections.Concurrent;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace GlassDock.Native;

public static class IconExtractor
{
    private const int SIIGBF_BIGGERSIZEOK = 0x00, SIIGBF_ICONONLY = 0x04, GCLP_HICON = -14, GCLP_HICONSM = -34;
    private const uint BI_RGB = 0, DIB_RGB_COLORS = 0, WM_GETICON = 0x007F, SMTO_ABORTIFHUNG = 0x0002;
    private const string IconAssetPrefix = "https://glassdock.assets/icons/";

    private static readonly ConcurrentDictionary<string, object> PathLocks = new();
    private static readonly HashSet<string> WindowIconPriorityExes = new(StringComparer.OrdinalIgnoreCase)
    {
        "applicationframehost.exe", "java.exe", "javaw.exe", "python.exe",
        "pythonw.exe", "electron.exe", "chrome_proxy.exe", "msedge_proxy.exe"
    };

    [StructLayout(LayoutKind.Sequential)] private struct ICONINFO { public bool fIcon; public int xHotspot, yHotspot; public IntPtr hbmMask, hbmColor; }
    [StructLayout(LayoutKind.Sequential)] private struct BITMAP { public int bmType, bmWidth, bmHeight, bmWidthBytes; public ushort bmPlanes, bmBitsPixel; public IntPtr bmBits; }
    [StructLayout(LayoutKind.Sequential)] private struct BITMAPINFOHEADER { public uint biSize; public int biWidth, biHeight; public ushort biPlanes, biBitCount; public uint biCompression, biSizeImage; public int biXPelsPerMeter, biYPelsPerMeter; public uint biClrUsed, biClrImportant; }

    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItemImageFactory
    {
        [PreserveSig] int GetImage([In, MarshalAs(UnmanagedType.Struct)] Win32Interop.SIZE size, [In] int flags, out IntPtr phbm);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    private static extern int SHCreateItemFromParsingName([In, MarshalAs(UnmanagedType.LPWStr)] string pszPath, [In] IntPtr pbc, [In, MarshalAs(UnmanagedType.LPStruct)] Guid riid, [Out, MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
    [DllImport("gdi32.dll")] private static extern int GetObject(IntPtr hObject, int cbBuffer, out BITMAP lpvObject);
    [DllImport("gdi32.dll")] private static extern int GetDIBits(IntPtr hdc, IntPtr hbm, uint start, uint cLines, [Out] byte[] lpvBits, ref BITMAPINFOHEADER lpbmi, uint usage);
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static extern bool DeleteObject(IntPtr hObject);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)] private static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);
    [DllImport("user32.dll", EntryPoint = "GetClassLongPtr")] private static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", EntryPoint = "GetClassLong")] private static extern uint GetClassLong32(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", SetLastError = true)][return: MarshalAs(UnmanagedType.Bool)] private static extern bool GetIconInfo(IntPtr hIcon, out ICONINFO piconinfo);

    private static IntPtr GetClassLongPtrSafe(IntPtr hWnd, int nIndex) =>
        IntPtr.Size == 8 ? GetClassLongPtr64(hWnd, nIndex) : new IntPtr(GetClassLong32(hWnd, nIndex));

    private static T WithIconInfo<T>(IntPtr hIcon, Func<ICONINFO, T> action, T fallback = default!)
    {
        if (!GetIconInfo(hIcon, out var info)) return fallback;
        try { return action(info); }
        finally
        {
            if (info.hbmColor != IntPtr.Zero) DeleteObject(info.hbmColor);
            if (info.hbmMask != IntPtr.Zero) DeleteObject(info.hbmMask);
        }
    }

    public static string? ExtractWindowIconToCache(IntPtr hWnd, string? exeFullPath, string appKey, string iconsDir, int size = 256)
    {
        try
        {
            Directory.CreateDirectory(iconsDir);
            string normalizedKey = (appKey ?? "").Trim().ToLowerInvariant();
            bool preferRaw = string.IsNullOrWhiteSpace(exeFullPath) || WindowIconPriorityExes.Contains(normalizedKey);
            IntPtr hIcon = TryGetWindowIconHandle(hWnd);
            int iconWidth = hIcon != IntPtr.Zero ? GetIconPixelWidth(hIcon) : 0;

            if (hIcon != IntPtr.Zero && (iconWidth >= 48 || preferRaw))
                if (SaveWindowHIconToCache(hIcon, normalizedKey, exeFullPath, iconsDir) is { Length: > 0 } saved) return saved;

            if (!string.IsNullOrWhiteSpace(exeFullPath) && File.Exists(exeFullPath))
                if (ExtractIconToCache(exeFullPath, iconsDir, size) is { Length: > 0 } fromExe) return fromExe;

            if (hIcon != IntPtr.Zero) return SaveWindowHIconToCache(hIcon, normalizedKey, exeFullPath, iconsDir);
        }
        catch { }
        return null;
    }

    private static IntPtr TryGetWindowIconHandle(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return IntPtr.Zero;
        IntPtr Query(int wParam) =>
            SendMessageTimeout(hWnd, WM_GETICON, new IntPtr(wParam), IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out var res) != IntPtr.Zero ? res : IntPtr.Zero;

        foreach (int wp in new[] { 1, 2 }) if (Query(wp) is var h && h != IntPtr.Zero) return h;
        if (GetClassLongPtrSafe(hWnd, GCLP_HICON) is var ch && ch != IntPtr.Zero) return ch;
        if (Query(0) is var sh && sh != IntPtr.Zero) return sh;
        return GetClassLongPtrSafe(hWnd, GCLP_HICONSM);
    }

    private static int GetIconPixelWidth(IntPtr hIcon)
    {
        try
        {
            return WithIconInfo(hIcon, info =>
            {
                if (info.hbmColor != IntPtr.Zero && GetObject(info.hbmColor, Marshal.SizeOf<BITMAP>(), out var bm) != 0)
                    return Math.Max(bm.bmWidth, bm.bmHeight);
                if (info.hbmMask != IntPtr.Zero && GetObject(info.hbmMask, Marshal.SizeOf<BITMAP>(), out var bmMask) != 0)
                    return bmMask.bmWidth;
                return 0;
            });
        }
        catch { return 0; }
    }

    private static bool SaveAtomic(string outputPath, Func<string, bool> writeTemp)
    {
        string tempPath = outputPath + ".tmp";
        try
        {
            if (!writeTemp(tempPath)) { TryDelete(tempPath); return false; }
            File.Move(tempPath, outputPath, overwrite: true);
            return true;
        }
        catch { TryDelete(tempPath); return false; }
    }

    private static void TryDelete(string path) { try { if (File.Exists(path)) File.Delete(path); } catch { } }

    private static string? SaveWindowHIconToCache(IntPtr hIcon, string normalizedKey, string? exeFullPath, string iconsDir)
    {
        string hash = ComputeHash($"win|{normalizedKey}|{(exeFullPath ?? "").Trim().ToLowerInvariant()}");
        lock (PathLocks.GetOrAdd("win_" + hash, _ => new object()))
        {
            string fileName = $"win_{hash}_256.png";
            string outputPath = Path.Combine(iconsDir, fileName);
            if (File.Exists(outputPath) && new FileInfo(outputPath).Length > 0) return IconAssetPrefix + fileName;

            bool ok = SaveAtomic(outputPath, tempPath =>
            {
                Bitmap? bmp = WithIconInfo(hIcon, info =>
                    info.hbmColor != IntPtr.Zero ? CreateTrueAlphaBitmapFromHBitmap(info.hbmColor, rejectOpaqueFallback: true) : null);
                if (bmp == null) { using var ico = Icon.FromHandle(hIcon); bmp = ico.ToBitmap(); }
                using (bmp) bmp.Save(tempPath, ImageFormat.Png);
                return true;
            });
            return ok ? IconAssetPrefix + fileName : null;
        }
    }

    public static string? ExtractIconToCache(string filePath, string iconsDir, int size = 256, bool forceRefresh = false)
    {
        if (string.IsNullOrWhiteSpace(filePath) || (!File.Exists(filePath) && !Directory.Exists(filePath))) return null;

        string normalizedPath;
        try { normalizedPath = Path.GetFullPath(filePath).TrimEnd('\\', '/'); }
        catch { normalizedPath = filePath.Trim(); }

        Directory.CreateDirectory(iconsDir);
        string hash = ComputeHash(normalizedPath.ToLowerInvariant());
        lock (PathLocks.GetOrAdd(hash, _ => new object()))
        {
            string stableFileName = $"{hash}_{size}.png";
            string stablePath = Path.Combine(iconsDir, stableFileName);

            if (!forceRefresh)
            {
                if (File.Exists(stablePath) && new FileInfo(stablePath).Length > 0) return IconAssetPrefix + stableFileName;
                try
                {
                    var latest = Directory.EnumerateFiles(iconsDir, $"{hash}_{size}_*.png")
                        .OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
                    if (latest != null && new FileInfo(latest).Length > 0) return IconAssetPrefix + Path.GetFileName(latest);
                }
                catch { }
            }

            string targetFileName = forceRefresh ? $"{hash}_{size}_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}.png" : stableFileName;
            string outputPath = Path.Combine(iconsDir, targetFileName);
            bool ok = SaveAtomic(outputPath, tempPath =>
                TryExtractWithShellFactory(normalizedPath, size, tempPath) || TryExtractWithAssociatedIcon(normalizedPath, tempPath));
            if (!ok) return File.Exists(stablePath) ? IconAssetPrefix + stableFileName : null;

            if (forceRefresh)
            {
                try
                {
                    foreach (var oldFile in Directory.EnumerateFiles(iconsDir, $"{hash}_*.png"))
                        if (!string.Equals(oldFile, outputPath, StringComparison.OrdinalIgnoreCase)) TryDelete(oldFile);
                }
                catch { }
            }
            return IconAssetPrefix + targetFileName;
        }
    }

    private static bool TryExtractWithShellFactory(string path, int size, string outputPath)
    {
        IShellItemImageFactory? factory = null;
        try
        {
            if (SHCreateItemFromParsingName(path, IntPtr.Zero, new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), out factory) != 0 || factory == null)
                return false;

            var desired = new Win32Interop.SIZE { cx = size, cy = size };
            IntPtr hBitmap = IntPtr.Zero;
            int hrImg = factory.GetImage(desired, SIIGBF_BIGGERSIZEOK | SIIGBF_ICONONLY, out hBitmap);
            if (hrImg != 0 || hBitmap == IntPtr.Zero)
            {
                if (hBitmap != IntPtr.Zero) { DeleteObject(hBitmap); hBitmap = IntPtr.Zero; }
                hrImg = factory.GetImage(desired, SIIGBF_BIGGERSIZEOK, out hBitmap);
            }
            if (hBitmap == IntPtr.Zero) return false;

            try
            {
                if (hrImg != 0) return false;
                bool isExeLike = Path.GetExtension(path).ToLowerInvariant() is ".exe" or ".lnk" or ".ico" or ".dll";
                using var bmp = CreateTrueAlphaBitmapFromHBitmap(hBitmap, rejectOpaqueFallback: isExeLike);
                if (bmp == null) return false;
                bmp.Save(outputPath, ImageFormat.Png);
                return true;
            }
            finally { DeleteObject(hBitmap); }
        }
        catch { return false; }
        finally { if (factory != null) { try { Marshal.ReleaseComObject(factory); } catch { } } }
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
        catch { return false; }
    }

    /// <summary>Reads 32bpp BGRA via GetDIBits, un-premultiplies Win11 PARGB to eliminate dark halos, and rejects black-boxed legacy bitmaps.</summary>
    private static Bitmap? CreateTrueAlphaBitmapFromHBitmap(IntPtr hBitmap, bool rejectOpaqueFallback)
    {
        if (GetObject(hBitmap, Marshal.SizeOf<BITMAP>(), out var bm) == 0) return null;
        if ((rejectOpaqueFallback && bm.bmBitsPixel < 32) || bm.bmWidth <= 0 || bm.bmHeight <= 0) return null;

        int width = bm.bmWidth, height = bm.bmHeight;
        var bmi = new BITMAPINFOHEADER
        {
            biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
            biWidth = width, biHeight = -height, biPlanes = 1, biBitCount = 32, biCompression = BI_RGB
        };

        byte[] pixels = new byte[width * height * 4];
        IntPtr hdc = GetDC(IntPtr.Zero);
        int lines;
        try { lines = GetDIBits(hdc, hBitmap, 0, (uint)height, pixels, ref bmi, DIB_RGB_COLORS); }
        finally { ReleaseDC(IntPtr.Zero, hdc); }
        if (lines == 0) return null;

        bool hasAlpha = false, hasAnyTransparent = false, hasSemiTransparent = false, exceedsAlpha = false;
        for (int i = 0; i < pixels.Length; i += 4)
        {
            byte b = pixels[i], g = pixels[i + 1], r = pixels[i + 2], a = pixels[i + 3];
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
            return null;
        else if (hasSemiTransparent && !exceedsAlpha)
        {
            for (int i = 0; i < pixels.Length; i += 4)
            {
                byte a = pixels[i + 3];
                if (a is > 0 and < 255)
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
            var data = dest.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            try
            {
                int rowBytes = width * 4;
                if (data.Stride == rowBytes) Marshal.Copy(pixels, 0, data.Scan0, pixels.Length);
                else for (int y = 0; y < height; y++) Marshal.Copy(pixels, y * rowBytes, IntPtr.Add(data.Scan0, y * data.Stride), rowBytes);
            }
            finally { dest.UnlockBits(data); }
            return dest;
        }
        catch { dest.Dispose(); return null; }
    }

    public static bool NeedsIconUpgrade(string? iconUrl, string iconsDir)
    {
        if (string.IsNullOrWhiteSpace(iconUrl)) return true;
        if (!iconUrl.StartsWith(IconAssetPrefix, StringComparison.OrdinalIgnoreCase)) return false;

        string fileName = iconUrl[IconAssetPrefix.Length..].Trim();
        if (string.IsNullOrWhiteSpace(fileName) || !fileName.Contains("_256", StringComparison.OrdinalIgnoreCase)) return true;

        string fullPath = Path.Combine(iconsDir, fileName);
        try { if (!File.Exists(fullPath) || new FileInfo(fullPath).Length == 0) return true; }
        catch { return true; }

        return IsOpaqueBlackBoxPng(fullPath);
    }

    public static bool IsOpaqueBlackBoxPng(string filePath)
    {
        try
        {
            using var bmp = new Bitmap(filePath);
            if (bmp.Width < 4 || bmp.Height < 4) return false;
            Color[] corners = [bmp.GetPixel(0, 0), bmp.GetPixel(bmp.Width - 1, 0), bmp.GetPixel(0, bmp.Height - 1), bmp.GetPixel(bmp.Width - 1, bmp.Height - 1)];
            return corners.All(c => c.A == 255 && c.R <= 3 && c.G <= 3 && c.B <= 3);
        }
        catch { return false; }
    }

    private static bool AreFourCornersBlack(byte[] bgra, int width, int height)
    {
        if (width < 2 || height < 2) return false;
        int[] offsets = [0, (width - 1) * 4, (height - 1) * width * 4, ((height - 1) * width + (width - 1)) * 4];
        return offsets.All(o => bgra[o] <= 3 && bgra[o + 1] <= 3 && bgra[o + 2] <= 3);
    }

    private static string ComputeHash(string input) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input)), 0, 8).ToLowerInvariant();
}
