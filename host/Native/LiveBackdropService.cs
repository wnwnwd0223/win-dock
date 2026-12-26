using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using ScreenCapture.NET;

namespace GlassDock.Native;

public readonly record struct LiveFrameMeta(
    long Seq,
    int ScreenX,
    int ScreenY,
    int WidthPx,
    int HeightPx);

/// <summary>
/// Real-time GPU Desktop Duplication (DXGI via open-source ScreenCapture.NET.DX11) backdrop streamer.
/// - Dynamically narrows capture zone to the Dock strip when idle (~85% fewer pixels, native 1:1 sharpness, 30 FPS)
///   and expands to full window immediately when any drawer/overlay opens
/// - Pixel-hash deduplication drops to 0 FPS / ~0% CPU whenever pixels behind the Dock are static
/// - Zero disk writes: serves latest JPEG directly from RAM via WebView2 WebResourceRequested
/// </summary>
public sealed class LiveBackdropService : IDisposable
{
    private sealed class FramePacket
    {
        public required byte[] Bytes { get; init; }
        public required LiveFrameMeta Meta { get; init; }
    }

    private static readonly ImageCodecInfo? JpegCodec =
        ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);

    private readonly Action<LiveFrameMeta> _onFrameReady;
    private readonly object _lifecycleLock = new();

    private CancellationTokenSource? _cts;
    private Thread? _workerThread;
    private FramePacket? _latestPacket;
    private readonly FramePacket?[] _ring = new FramePacket?[32];
    private readonly object _ringLock = new();
    private long _frameSeq;

    private int _targetX;
    private int _targetY;
    private int _targetW;
    private int _targetH;
    private volatile bool _regionDirty;
    private volatile bool _forceNextFrame;
    private volatile bool _paused;
    private readonly ManualResetEventSlim _resumeEvent = new(true);
    private bool _disposed;

    public bool IsRunning => _workerThread is { IsAlive: true };
    public long CurrentFrameSeq => Interlocked.Read(ref _frameSeq);

    public LiveBackdropService(Action<LiveFrameMeta> onFrameReady)
    {
        _onFrameReady = onFrameReady;
    }

    public byte[]? GetLatestFrameBytes() => Volatile.Read(ref _latestPacket)?.Bytes;

    /// <summary>Returns the exact JPEG for a given seq (so image pixels always match the captureRect sent with that seq). Falls back to latest.</summary>
    public byte[]? GetFrameBytesBySeq(long seq)
    {
        lock (_ringLock)
        {
            var p = _ring[(int)(seq % _ring.Length)];
            if (p != null && p.Meta.Seq == seq) return p.Bytes;
        }
        return null;
    }

    public LiveFrameMeta? GetLatestFrameMeta() => Volatile.Read(ref _latestPacket)?.Meta;

    public void Start(int screenX, int screenY, int widthPx, int heightPx)
    {
        if (_disposed) return;
        UpdateRegion(screenX, screenY, widthPx, heightPx);

        lock (_lifecycleLock)
        {
            if (_disposed || _workerThread is { IsAlive: true }) return;
            _cts = new CancellationTokenSource();
            var token = _cts.Token;
            _workerThread = new Thread(() => RunLoop(token))
            {
                IsBackground = true,
                Priority = ThreadPriority.BelowNormal,
                Name = "WinDock-DXGI-LiveBackdrop"
            };
            _workerThread.Start();
        }
    }

    public void UpdateRegion(int screenX, int screenY, int widthPx, int heightPx)
    {
        if (widthPx <= 0 || heightPx <= 0) return;
        if (_targetX == screenX && _targetY == screenY && _targetW == widthPx && _targetH == heightPx)
            return;

        Volatile.Write(ref _targetX, screenX);
        Volatile.Write(ref _targetY, screenY);
        Volatile.Write(ref _targetW, widthPx);
        Volatile.Write(ref _targetH, heightPx);
        _regionDirty = true;
        _forceNextFrame = true;
    }

    /// <summary>Forces the worker to re-grab and publish a brand-new frame (never reuse a frame captured before this call).</summary>
    public void RequestFreshFrame()
    {
        _regionDirty = true;
        _forceNextFrame = true;
    }

    /// <summary>Pauses DXGI capture cleanly (0% CPU/GPU) while the Dock is hidden or avoided in fullscreen.</summary>
    public void SetPaused(bool paused)
    {
        if (_disposed || _paused == paused) return;
        _paused = paused;
        if (paused)
        {
            _resumeEvent.Reset();
        }
        else
        {
            _forceNextFrame = true;
            _resumeEvent.Set();
        }
    }

    public void Stop()
    {
        Thread? threadToJoin;
        lock (_lifecycleLock)
        {
            if (_cts != null)
            {
                try { _cts.Cancel(); } catch { }
                _cts.Dispose();
                _cts = null;
            }
            threadToJoin = _workerThread;
            _workerThread = null;
        }

        if (threadToJoin is { IsAlive: true } && threadToJoin != Thread.CurrentThread)
        {
            try { threadToJoin.Join(600); } catch { }
        }
    }

    private void RunLoop(CancellationToken ct)
    {
        if (DX11ScreenCaptureService.IsSupported())
        {
            bool fellBack = RunDx11Loop(ct);
            if (!fellBack || ct.IsCancellationRequested) return;
        }

        RunGdiFallbackLoop(ct);
    }

    private bool RunDx11Loop(CancellationToken ct)
    {
        IScreenCaptureService? service = null;
        IScreenCapture? screenCapture = null;
        ICaptureZone? zone = null;
        Bitmap? reusableBmp = null;
        byte[]? rowScratch = null;
        using var jpegStream = new MemoryStream(65536);

        try
        {
            var options = new DX11CaptureOptions
            {
                Timeout = TimeSpan.FromMilliseconds(120),
                DrawCursor = false,
                CaptureHdr = false
            };
            service = new DX11ScreenCaptureService(options);

            var display = FindTargetDisplay(service);
            if (display == null) return true;

            screenCapture = service.GetScreenCapture(display.Value);
            var currentSpec = ComputeLocalRegion(display.Value);
            zone = screenCapture.RegisterCaptureZone(currentSpec.region, currentSpec.downscale);
            _regionDirty = false;

            var sw = Stopwatch.StartNew();
            long lastEmitMs = -1000;
            bool hasFirstFrame = false;
            int unavailableStreak = 0;
            ulong lastFrameHash = 0;

            while (!ct.IsCancellationRequested)
            {
                if (_paused)
                {
                    int signaled = WaitHandle.WaitAny(new[] { ct.WaitHandle, _resumeEvent.WaitHandle });
                    if (signaled == 0 || ct.IsCancellationRequested) break;
                    lastFrameHash = 0;
                    _forceNextFrame = true;
                }

                if (_regionDirty)
                {
                    _regionDirty = false;
                    lastFrameHash = 0;
                    var updatedSpec = ComputeLocalRegion(screenCapture.Display);
                    try
                    {
                        screenCapture.UpdateCaptureZone(zone, updatedSpec.region, updatedSpec.downscale);
                        currentSpec = updatedSpec;
                    }
                    catch { }
                }

                CaptureResult result = screenCapture.CaptureScreen();
                bool mustEmit = !hasFirstFrame || _forceNextFrame;

                if (result == CaptureResult.NewFrame || (mustEmit && (result == CaptureResult.NoChange || result == CaptureResult.Timeout)))
                {
                    unavailableStreak = 0;
                    long nowMs = sw.ElapsedMilliseconds;
                    if (!mustEmit && nowMs - lastEmitMs < 33)
                    {
                        // Smooth 30 FPS cap for live liquid glass
                        int sleepMs = (int)Math.Max(2, 33 - (nowMs - lastEmitMs));
                        if (ct.WaitHandle.WaitOne(sleepMs)) break;
                    }

                    using var frame = zone.AcquireFrame();
                    if (frame.Width > 0 && frame.Height > 0 && frame.RawBuffer.Length > 0)
                    {
                        // The zone buffer is resized lazily after UpdateCaptureZone: never publish a frame whose pixel size does not match
                        // the region we are about to tag it with (strip image + full-window rect = stretched/mis-pasted background).
                        double expAspect = (double)currentSpec.absW / Math.Max(1, currentSpec.absH);
                        double gotAspect = (double)frame.Width / Math.Max(1, frame.Height);
                        if (Math.Abs(gotAspect - expAspect) / expAspect > 0.03)
                        {
                            _forceNextFrame = true;
                            if (ct.WaitHandle.WaitOne(10)) break;
                            continue;
                        }
                        ulong frameHash = QuickHashSpan(frame.RawBuffer);
                        if (!mustEmit && frameHash == lastFrameHash)
                        {
                            continue;
                        }
                        lastFrameHash = frameHash;
                        _forceNextFrame = false;

                        EncodeFrameToRamJpeg(frame, ref reusableBmp, ref rowScratch, jpegStream);
                        if (jpegStream.Length > 0)
                        {
                            PublishJpeg(
                                jpegStream.ToArray(),
                                currentSpec.absX,
                                currentSpec.absY,
                                currentSpec.absW,
                                currentSpec.absH);
                            lastEmitMs = sw.ElapsedMilliseconds;
                            hasFirstFrame = true;
                        }
                    }
                }
                else if (result == CaptureResult.Unavailable || result == CaptureResult.Failed)
                {
                    unavailableStreak++;
                    if (unavailableStreak >= 8)
                    {
                        return true;
                    }
                    if (ct.WaitHandle.WaitOne(180)) break;
                }
            }

            return false;
        }
        catch
        {
            return !ct.IsCancellationRequested;
        }
        finally
        {
            reusableBmp?.Dispose();
            try
            {
                if (screenCapture != null && zone != null)
                    screenCapture.UnregisterCaptureZone(zone);
            }
            catch { }
            try { screenCapture?.Dispose(); } catch { }
            try { service?.Dispose(); } catch { }
        }
    }

    private void RunGdiFallbackLoop(CancellationToken ct)
    {
        using var jpegStream = new MemoryStream(65536);
        ulong lastHash = 0;

        while (!ct.IsCancellationRequested)
        {
            if (_paused)
            {
                int signaled = WaitHandle.WaitAny(new[] { ct.WaitHandle, _resumeEvent.WaitHandle });
                if (signaled == 0 || ct.IsCancellationRequested) break;
                lastHash = 0;
                _forceNextFrame = true;
            }

            int x = Volatile.Read(ref _targetX);
            int y = Volatile.Read(ref _targetY);
            int w = Volatile.Read(ref _targetW);
            int h = Volatile.Read(ref _targetH);
            bool forced = _forceNextFrame;

            if (w > 16 && h > 16)
            {
                try
                {
                    using var bmp = WallpaperService.CaptureScreenBitmap(x, y, w, h);
                    if (bmp != null)
                    {
                        Bitmap toEncode = bmp;
                        Bitmap? scaled = null;
                        try
                        {
                            if (bmp.Width > 1280)
                            {
                                int sw = Math.Max(1, bmp.Width / 2);
                                int sh = Math.Max(1, bmp.Height / 2);
                                scaled = new Bitmap(sw, sh, PixelFormat.Format24bppRgb);
                                using var g = Graphics.FromImage(scaled);
                                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.Bilinear;
                                g.CompositingQuality = System.Drawing.Drawing2D.CompositingQuality.HighSpeed;
                                g.DrawImage(bmp, 0, 0, sw, sh);
                                toEncode = scaled;
                            }

                            SaveJpegToStream(toEncode, jpegStream, 78L);
                            if (jpegStream.Length > 0)
                            {
                                var bytes = jpegStream.ToArray();
                                ulong hash = QuickHash(bytes);
                                if (forced || hash != lastHash)
                                {
                                    lastHash = hash;
                                    _forceNextFrame = false;
                                    PublishJpeg(bytes, x, y, w, h);
                                }
                            }
                        }
                        finally
                        {
                            scaled?.Dispose();
                        }
                    }
                }
                catch { }
            }

            if (ct.WaitHandle.WaitOne(180)) break;
        }
    }

    private Display? FindTargetDisplay(IScreenCaptureService service)
    {
        int cx = Volatile.Read(ref _targetX) + Volatile.Read(ref _targetW) / 2;
        int cy = Volatile.Read(ref _targetY) + Volatile.Read(ref _targetH) / 2;

        Display? firstAny = null;
        foreach (var card in service.GetGraphicsCards())
        {
            foreach (var d in service.GetDisplays(card))
            {
                firstAny ??= d;
                if (cx >= d.X && cx < d.X + d.Width && cy >= d.Y && cy < d.Y + d.Height)
                    return d;
            }
        }
        return firstAny;
    }

    private (CaptureRegion region, int downscale, int absX, int absY, int absW, int absH) ComputeLocalRegion(Display display)
    {
        int tx = Volatile.Read(ref _targetX);
        int ty = Volatile.Read(ref _targetY);
        int tw = Volatile.Read(ref _targetW);
        int th = Volatile.Read(ref _targetH);

        int lx = Math.Clamp(tx - display.X, 0, Math.Max(0, display.Width - 1));
        int ly = Math.Clamp(ty - display.Y, 0, Math.Max(0, display.Height - 1));
        int lw = Math.Clamp(tw > 0 ? tw : display.Width, 1, Math.Max(1, display.Width - lx));
        int lh = Math.Clamp(th > 0 ? th : display.Height, 1, Math.Max(1, display.Height - ly));

        // Native 1:1 sharpness for local Dock strip (<=1280px wide), 0.5x GPU downscale for full screen
        int downscale = lw > 1280 ? 1 : 0;
        return (new CaptureRegion(lx, ly, lw, lh), downscale, display.X + lx, display.Y + ly, lw, lh);
    }

    private static void EncodeFrameToRamJpeg(
        CaptureFrame frame,
        ref Bitmap? bmp,
        ref byte[]? rowScratch,
        MemoryStream output)
    {
        int w = frame.Width;
        int h = frame.Height;
        if (bmp == null || bmp.Width != w || bmp.Height != h)
        {
            bmp?.Dispose();
            bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        }

        var rect = new Rectangle(0, 0, w, h);
        var bmpData = bmp.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        try
        {
            ReadOnlySpan<byte> src = frame.RawBuffer;
            int srcStride = frame.Stride;
            int dstStride = bmpData.Stride;
            int copyBytes = Math.Min(srcStride, dstStride);
            if (rowScratch == null || rowScratch.Length < copyBytes)
                rowScratch = new byte[copyBytes];

            IntPtr dstPtr = bmpData.Scan0;
            for (int y = 0; y < h; y++)
            {
                int srcOffset = y * srcStride;
                if (srcOffset + copyBytes > src.Length) break;
                src.Slice(srcOffset, copyBytes).CopyTo(rowScratch);
                Marshal.Copy(rowScratch, 0, dstPtr + y * dstStride, copyBytes);
            }
        }
        finally
        {
            bmp.UnlockBits(bmpData);
        }

        SaveJpegToStream(bmp, output, 80L);
    }

    private static void SaveJpegToStream(Bitmap bmp, MemoryStream ms, long quality)
    {
        ms.SetLength(0);
        if (JpegCodec != null)
        {
            using var encParams = new EncoderParameters(1);
            encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            bmp.Save(ms, JpegCodec, encParams);
        }
        else
        {
            bmp.Save(ms, ImageFormat.Jpeg);
        }
    }

    private void PublishJpeg(byte[] bytes, int absX, int absY, int absW, int absH)
    {
        long seq = Interlocked.Increment(ref _frameSeq);
        var meta = new LiveFrameMeta(seq, absX, absY, absW, absH);
        var packet = new FramePacket { Bytes = bytes, Meta = meta };
        lock (_ringLock) { _ring[(int)(seq % _ring.Length)] = packet; }
        Volatile.Write(ref _latestPacket, packet);
        try
        {
            _onFrameReady(meta);
        }
        catch { }
    }

    private static ulong QuickHashSpan(ReadOnlySpan<byte> data)
    {
        ulong h = 14695981039346656037UL;
        int step = Math.Max(4, data.Length / 512);
        for (int i = 0; i < data.Length; i += step)
        {
            h ^= data[i];
            h *= 1099511628211UL;
        }
        return h ^ (ulong)data.Length;
    }

    private static ulong QuickHash(byte[] data)
    {
        ulong h = 14695981039346656037UL;
        int step = Math.Max(1, data.Length / 256);
        for (int i = 0; i < data.Length; i += step)
        {
            h ^= data[i];
            h *= 1099511628211UL;
        }
        return h ^ (ulong)data.Length;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _paused = false;
        try { _resumeEvent.Set(); } catch { }
        Stop();
        try { _resumeEvent.Dispose(); } catch { }
        Volatile.Write(ref _latestPacket, null);
    }
}
