using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using ScreenCapture.NET;

namespace GlassDock.Native;

public readonly record struct LiveFrameMeta(long Seq, int ScreenX, int ScreenY, int WidthPx, int HeightPx);

/// <summary>
/// Real-time GPU Desktop Duplication (DXGI via ScreenCapture.NET.DX11) backdrop streamer with
/// dynamic capture region, pixel-hash dedup, adaptive frame-interval throttling, and zero-disk RAM JPEG ring.
/// </summary>
public sealed class LiveBackdropService : IDisposable
{
    private sealed record FramePacket(byte[] Bytes, LiveFrameMeta Meta);

    private readonly Action<LiveFrameMeta> _onFrameReady;
    private readonly object _lifecycleLock = new();
    private readonly object _ringLock = new();
    private readonly FramePacket?[] _ring = new FramePacket?[32];
    private readonly ManualResetEventSlim _resumeEvent = new(true);

    private CancellationTokenSource? _cts;
    private Thread? _workerThread;
    private FramePacket? _latestPacket;
    private long _frameSeq;
    private int _targetX, _targetY, _targetW, _targetH;
    private volatile int _minFrameIntervalMs = 33;
    private volatile bool _regionDirty, _forceNextFrame, _paused;
    private bool _disposed;

    public bool IsRunning => _workerThread is { IsAlive: true };
    public long CurrentFrameSeq => Interlocked.Read(ref _frameSeq);

    public LiveBackdropService(Action<LiveFrameMeta> onFrameReady) => _onFrameReady = onFrameReady;

    public byte[]? GetLatestFrameBytes() => Volatile.Read(ref _latestPacket)?.Bytes;
    public LiveFrameMeta? GetLatestFrameMeta() => Volatile.Read(ref _latestPacket)?.Meta;

    public byte[]? GetFrameBytesBySeq(long seq)
    {
        lock (_ringLock)
        {
            var p = _ring[(int)(seq % _ring.Length)];
            return p != null && p.Meta.Seq == seq ? p.Bytes : null;
        }
    }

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
        if (_targetX == screenX && _targetY == screenY && _targetW == widthPx && _targetH == heightPx) return;
        Volatile.Write(ref _targetX, screenX);
        Volatile.Write(ref _targetY, screenY);
        Volatile.Write(ref _targetW, widthPx);
        Volatile.Write(ref _targetH, heightPx);
        _regionDirty = true;
        _forceNextFrame = true;
    }

    public void RequestFreshFrame() { _regionDirty = true; _forceNextFrame = true; }

    public void SetFrameIntervalMs(int ms) => _minFrameIntervalMs = Math.Clamp(ms, 16, 1000);

    public void SetPaused(bool paused)
    {
        if (_disposed || _paused == paused) return;
        _paused = paused;
        if (paused) _resumeEvent.Reset();
        else { _forceNextFrame = true; _resumeEvent.Set(); }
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
            try { threadToJoin.Join(600); } catch { }
    }

    private bool WaitWhilePaused(WaitHandle[] pauseHandles, CancellationToken ct, ref ulong lastHash)
    {
        if (!_paused) return true;
        int signaled = WaitHandle.WaitAny(pauseHandles);
        if (signaled == 0 || ct.IsCancellationRequested) return false;
        lastHash = 0;
        _forceNextFrame = true;
        return true;
    }

    private void RunLoop(CancellationToken ct)
    {
        if (DX11ScreenCaptureService.IsSupported() && (!RunDx11Loop(ct) || ct.IsCancellationRequested)) return;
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
        var pauseHandles = new[] { ct.WaitHandle, _resumeEvent.WaitHandle };

        try
        {
            service = new DX11ScreenCaptureService(new DX11CaptureOptions
            {
                Timeout = TimeSpan.FromMilliseconds(120), DrawCursor = false, CaptureHdr = false
            });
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
                if (!WaitWhilePaused(pauseHandles, ct, ref lastFrameHash)) break;

                if (_regionDirty)
                {
                    _regionDirty = false;
                    lastFrameHash = 0;
                    var updated = ComputeLocalRegion(screenCapture.Display);
                    try { screenCapture.UpdateCaptureZone(zone, updated.region, updated.downscale); currentSpec = updated; }
                    catch { }
                }

                CaptureResult result = screenCapture.CaptureScreen();
                bool mustEmit = !hasFirstFrame || _forceNextFrame;

                if (result == CaptureResult.NewFrame || (mustEmit && result is CaptureResult.NoChange or CaptureResult.Timeout))
                {
                    unavailableStreak = 0;
                    int interval = _minFrameIntervalMs;
                    long elapsed = sw.ElapsedMilliseconds - lastEmitMs;
                    if (!mustEmit && elapsed < interval)
                        if (ct.WaitHandle.WaitOne((int)Math.Max(2, interval - elapsed))) break;

                    using var frame = zone.AcquireFrame();
                    if (frame.Width <= 0 || frame.Height <= 0 || frame.RawBuffer.Length == 0) continue;

                    double expAspect = (double)currentSpec.absW / Math.Max(1, currentSpec.absH);
                    double gotAspect = (double)frame.Width / Math.Max(1, frame.Height);
                    if (Math.Abs(gotAspect - expAspect) / expAspect > 0.03)
                    {
                        _forceNextFrame = true;
                        if (ct.WaitHandle.WaitOne(10)) break;
                        continue;
                    }

                    ulong frameHash = QuickHash(frame.RawBuffer, 512);
                    if (!mustEmit && frameHash == lastFrameHash) continue;
                    lastFrameHash = frameHash;
                    _forceNextFrame = false;

                    EncodeFrameToRamJpeg(frame, ref reusableBmp, ref rowScratch, jpegStream);
                    if (jpegStream.Length > 0)
                    {
                        PublishJpeg(jpegStream.ToArray(), currentSpec.absX, currentSpec.absY, currentSpec.absW, currentSpec.absH);
                        lastEmitMs = sw.ElapsedMilliseconds;
                        hasFirstFrame = true;
                    }
                }
                else if (result is CaptureResult.Unavailable or CaptureResult.Failed)
                {
                    if (++unavailableStreak >= 8) return true;
                    if (ct.WaitHandle.WaitOne(180)) break;
                }
            }
            return false;
        }
        catch { return !ct.IsCancellationRequested; }
        finally
        {
            reusableBmp?.Dispose();
            try { if (screenCapture != null && zone != null) screenCapture.UnregisterCaptureZone(zone); } catch { }
            try { screenCapture?.Dispose(); } catch { }
            try { service?.Dispose(); } catch { }
        }
    }

    private void RunGdiFallbackLoop(CancellationToken ct)
    {
        using var jpegStream = new MemoryStream(65536);
        ulong lastHash = 0;
        var pauseHandles = new[] { ct.WaitHandle, _resumeEvent.WaitHandle };

        while (!ct.IsCancellationRequested)
        {
            if (!WaitWhilePaused(pauseHandles, ct, ref lastHash)) break;
            int x = Volatile.Read(ref _targetX), y = Volatile.Read(ref _targetY);
            int w = Volatile.Read(ref _targetW), h = Volatile.Read(ref _targetH);
            bool forced = _forceNextFrame;

            if (w > 16 && h > 16)
            {
                try
                {
                    using var bmp = WallpaperService.CaptureScreenBitmap(x, y, w, h);
                    if (bmp != null)
                    {
                        Bitmap? scaled = null;
                        try
                        {
                            Bitmap toEncode = bmp;
                            if (bmp.Width > 1280)
                            {
                                int sw = Math.Max(1, bmp.Width / 2), sh = Math.Max(1, bmp.Height / 2);
                                scaled = new Bitmap(sw, sh, PixelFormat.Format24bppRgb);
                                using var g = Graphics.FromImage(scaled);
                                g.InterpolationMode = InterpolationMode.Bilinear;
                                g.CompositingQuality = CompositingQuality.HighSpeed;
                                g.DrawImage(bmp, 0, 0, sw, sh);
                                toEncode = scaled;
                            }

                            Win32Interop.SaveJpeg(toEncode, jpegStream, 78L);
                            if (jpegStream.Length > 0)
                            {
                                var bytes = jpegStream.ToArray();
                                ulong hash = QuickHash(bytes, 256);
                                if (forced || hash != lastHash)
                                {
                                    lastHash = hash;
                                    _forceNextFrame = false;
                                    PublishJpeg(bytes, x, y, w, h);
                                }
                            }
                        }
                        finally { scaled?.Dispose(); }
                    }
                }
                catch { }
            }

            if (ct.WaitHandle.WaitOne(Math.Max(180, _minFrameIntervalMs * 2))) break;
        }
    }

    private Display? FindTargetDisplay(IScreenCaptureService service)
    {
        int cx = Volatile.Read(ref _targetX) + Volatile.Read(ref _targetW) / 2;
        int cy = Volatile.Read(ref _targetY) + Volatile.Read(ref _targetH) / 2;
        Display? firstAny = null;
        foreach (var card in service.GetGraphicsCards())
            foreach (var d in service.GetDisplays(card))
            {
                firstAny ??= d;
                if (cx >= d.X && cx < d.X + d.Width && cy >= d.Y && cy < d.Y + d.Height) return d;
            }
        return firstAny;
    }

    private (CaptureRegion region, int downscale, int absX, int absY, int absW, int absH) ComputeLocalRegion(Display display)
    {
        int tx = Volatile.Read(ref _targetX), ty = Volatile.Read(ref _targetY);
        int tw = Volatile.Read(ref _targetW), th = Volatile.Read(ref _targetH);
        int lx = Math.Clamp(tx - display.X, 0, Math.Max(0, display.Width - 1));
        int ly = Math.Clamp(ty - display.Y, 0, Math.Max(0, display.Height - 1));
        int lw = Math.Clamp(tw > 0 ? tw : display.Width, 1, Math.Max(1, display.Width - lx));
        int lh = Math.Clamp(th > 0 ? th : display.Height, 1, Math.Max(1, display.Height - ly));
        return (new CaptureRegion(lx, ly, lw, lh), lw > 1280 ? 1 : 0, display.X + lx, display.Y + ly, lw, lh);
    }

    private static void EncodeFrameToRamJpeg(CaptureFrame frame, ref Bitmap? bmp, ref byte[]? rowScratch, MemoryStream output)
    {
        int w = frame.Width, h = frame.Height;
        if (bmp == null || bmp.Width != w || bmp.Height != h)
        {
            bmp?.Dispose();
            bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        }

        var bmpData = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        try
        {
            ReadOnlySpan<byte> src = frame.RawBuffer;
            int srcStride = frame.Stride, dstStride = bmpData.Stride, copyBytes = Math.Min(srcStride, dstStride);
            if (rowScratch == null || rowScratch.Length < copyBytes) rowScratch = new byte[copyBytes];
            IntPtr dstPtr = bmpData.Scan0;
            for (int y = 0; y < h; y++)
            {
                int srcOffset = y * srcStride;
                if (srcOffset + copyBytes > src.Length) break;
                src.Slice(srcOffset, copyBytes).CopyTo(rowScratch);
                Marshal.Copy(rowScratch, 0, dstPtr + y * dstStride, copyBytes);
            }
        }
        finally { bmp.UnlockBits(bmpData); }

        Win32Interop.SaveJpeg(bmp, output, 80L);
    }

    private void PublishJpeg(byte[] bytes, int absX, int absY, int absW, int absH)
    {
        long seq = Interlocked.Increment(ref _frameSeq);
        var meta = new LiveFrameMeta(seq, absX, absY, absW, absH);
        var packet = new FramePacket(bytes, meta);
        lock (_ringLock) _ring[(int)(seq % _ring.Length)] = packet;
        Volatile.Write(ref _latestPacket, packet);
        try { _onFrameReady(meta); } catch { }
    }

    private static ulong QuickHash(ReadOnlySpan<byte> data, int samples)
    {
        ulong h = 14695981039346656037UL;
        int step = Math.Max(samples >= 512 ? 4 : 1, data.Length / samples);
        for (int i = 0; i < data.Length; i += step) { h ^= data[i]; h *= 1099511628211UL; }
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
