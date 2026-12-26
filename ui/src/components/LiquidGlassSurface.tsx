import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import LiquidGlass from 'liquid-glass-react'
import type {
  BackdropMode,
  CaptureRect,
  GlassMaterial,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getMaterialMeta } from '../theme/designTokens'

interface LiquidGlassSurfaceProps {
  material: GlassMaterial
  resolvedMode: ResolvedColorMode
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  opacity?: number
  blurStrength?: number
  refractionStrength?: number
  dispersionStrength?: number
  specularIntensity?: number
  saturationBoost?: number
  elasticity?: number
  className?: string
  contentClassName?: string
  roundedClass?: string
  children: React.ReactNode
  surfaceRef?: React.RefObject<HTMLDivElement | null>
  allowOverflow?: boolean
  layoutKey?: string | number
  /** Pause mouse tracking while hidden */
  paused?: boolean
  /** Temporarily bypass SVG refraction pass while scaling/animating */
  disableSvgRefract?: boolean
  /** Render blur+saturation directly on the backdrop canvas (pixel-identical to Genie WebGL snapshot, zero handoff jump!) */
  directBlurCanvas?: boolean
  /** Temporarily hold the current canvas frame (e.g. during Genie warp) so ending frame matches 1:1 before resuming live stream */
  freezeBackdrop?: boolean
  /** Notifies parent (e.g. App Win32 hit-rect sync) whenever surface mounts or changes size */
  onBoundsChange?: () => void
}

const STATIC_MOUSE = { x: 0, y: 0 }

// === Shared zero-flicker decoded backdrop store (feeds all LiquidGlassSurface canvases & genie-web with ZERO React re-renders!) ===
let latestBackdropImg: HTMLImageElement | null = null
let latestBackdropSrc: string | null = null
let latestBackdropCaptureRect: CaptureRect | null = null
const backdropListeners = new Set<() => void>()

export function publishDecodedBackdrop(
  img: HTMLImageElement,
  src?: string,
  captureRect?: CaptureRect | null
) {
  // Never allow a live DXGI stream frame without a paired captureRect to clobber the store
  // (otherwise every surface falls back to full-screen wallpaper mapping and stretches narrow strips).
  if (src && src.startsWith('https://glassdock.live/') && !captureRect) {
    return
  }
  latestBackdropImg = img
  if (src) latestBackdropSrc = src
  latestBackdropCaptureRect = captureRect ?? null
  backdropListeners.forEach((fn) => {
    try {
      fn()
    } catch {
      // ignore listener errors
    }
  })
}

export function getLatestDecodedBackdrop(): HTMLImageElement | null {
  return latestBackdropImg
}

export function getLatestDecodedBackdropInfo(): {
  img: HTMLImageElement | null
  src: string | null
  captureRect: CaptureRect | null
} {
  return { img: latestBackdropImg, src: latestBackdropSrc, captureRect: latestBackdropCaptureRect }
}

export function subscribeDecodedBackdrop(fn: () => void): () => void {
  backdropListeners.add(fn)
  return () => {
    backdropListeners.delete(fn)
  }
}

function ensureBackdropLoaded(url: string | null, backdropMode: BackdropMode) {
  if (!url) return
  // Live DXGI stream frames carry paired captureRects and are exclusively decoded & published by App.tsx::commitDecodedBackdrop.
  // Never re-fetch a stale live URL (e.g. initial ?v=1) when a new surface mounts!
  if (url.startsWith('https://glassdock.live/')) return
  // In live mode, once a decoded live frame is already active in the shared store, never clobber it with the static wallpaper.
  if (backdropMode === 'live' && latestBackdropSrc?.startsWith('https://glassdock.live/') && latestBackdropImg) {
    return
  }
  if (url === latestBackdropSrc && latestBackdropImg) return
  const requestedUrl = url
  latestBackdropSrc = requestedUrl
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'async'
  img.onload = () => {
    if (latestBackdropSrc !== requestedUrl) return
    const commit = () => {
      if (latestBackdropSrc !== requestedUrl) return
      publishDecodedBackdrop(img, requestedUrl, null)
    }
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {}).finally(commit)
    } else {
      commit()
    }
  }
  img.src = requestedUrl
}

/**
 * Computes layout-space viewport coordinates immune to ancestor CSS transforms (scale/translate/rotateX).
 */
export function getUntransformedViewportRect(el: HTMLElement): {
  left: number
  top: number
  width: number
  height: number
} {
  let x = 0
  let y = 0
  let cur: HTMLElement | null = el
  while (cur) {
    if (cur === el) {
      x += cur.offsetLeft
      y += cur.offsetTop
    } else {
      x += cur.offsetLeft - cur.scrollLeft + cur.clientLeft
      y += cur.offsetTop - cur.scrollTop + cur.clientTop
    }
    cur = cur.offsetParent as HTMLElement | null
  }
  return {
    left: x,
    top: y,
    width: el.offsetWidth,
    height: el.offsetHeight,
  }
}

function parseCornerRadiusPx(roundedClass: string): number {
  const bracketMatches = [...roundedClass.matchAll(/rounded(?:-[a-z]+)?-\[(\d+)px\]/g)]
  if (bracketMatches.length > 0) {
    const sum = bracketMatches.reduce((acc, m) => acc + Number(m[1]), 0)
    return Math.round(sum / bracketMatches.length)
  }
  if (roundedClass.includes('rounded-full')) return 999
  if (roundedClass.includes('rounded-3xl')) return 24
  if (roundedClass.includes('rounded-2xl')) return 16
  if (roundedClass.includes('rounded-xl')) return 12
  return 22
}

export function getFrostedTintGradient(material: GlassMaterial, isLight: boolean, opacity: number): string {
  const a = Math.max(0.01, Math.min(0.96, opacity))

  if (material === 'frosted-acrylic') {
    return isLight
      ? `linear-gradient(180deg, rgba(248,250,252,${a}) 0%, rgba(235,240,248,${Math.min(0.96, a * 1.04)}) 100%)`
      : `linear-gradient(180deg, rgba(30,33,40,${a}) 0%, rgba(19,21,26,${Math.min(0.96, a * 1.06)}) 100%)`
  }

  if (material === 'mica-silk') {
    return isLight
      ? `linear-gradient(165deg, rgba(246,249,255,${a}) 0%, rgba(236,241,252,${a * 0.95}) 100%)`
      : `linear-gradient(165deg, rgba(28,33,46,${a}) 0%, rgba(20,23,33,${Math.min(0.96, a * 1.04)}) 100%)`
  }

  return isLight ? `rgba(255, 255, 255, ${a})` : `rgba(15, 23, 42, ${a})`
}

/**
 * Authentic `rdev/liquid-glass-react` surface backed by a persistent zero-flicker `<canvas>`:
 * - Atomic GPU drawImage updates on the same canvas -> mathematically zero blank-frame flicker during 20 FPS DXGI streaming!
 * - Official 4 modes (`standard` / `prominent` / `polar` / `shader`) with 0% unobstructed tint by default
 * - Direct 1:1 mapping of official props (`displacementScale`, `blurAmount`, `aberrationIntensity`, `saturation`, `elasticity`, `overLight`)
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = React.memo(
  ({
    material,
    resolvedMode,
    backdropUrl,
    backdropMode,
    viewport,
    opacity = 0,
    blurStrength = 6,
    refractionStrength = 70,
    dispersionStrength = 20,
    specularIntensity = 100,
    saturationBoost,
    elasticity = 0,
    className = '',
    contentClassName = '',
    roundedClass = 'rounded-[24px]',
    children,
    surfaceRef,
    allowOverflow = false,
    layoutKey,
    paused = false,
    disableSvgRefract = false,
    directBlurCanvas = false,
    freezeBackdrop = false,
    onBoundsChange,
  }) => {
    const internalRef = useRef<HTMLDivElement | null>(null)
    const containerRef = surfaceRef ?? internalRef
    const bgCanvasRef = useRef<HTMLCanvasElement | null>(null)
    const measuredRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
      null
    )
    const onBoundsChangeRef = useRef(onBoundsChange)
    onBoundsChangeRef.current = onBoundsChange
    const freezeBackdropRef = useRef(freezeBackdrop)
    freezeBackdropRef.current = freezeBackdrop

    const [rect, setRect] = useState<{
      left: number
      top: number
      width: number
      height: number
    } | null>(null)

    const isLight = resolvedMode === 'light'
    const meta = getMaterialMeta(material)
    const isOfficialLiquid = meta.category === 'liquid'
    const cornerRadiusPx = parseCornerRadiusPx(roundedClass)

    const effectiveBlur = Math.min(42, Math.max(0, Math.round(blurStrength)))
    const effectiveSat = Math.max(80, Math.min(280, Math.round(saturationBoost ?? meta.saturatePercent)))
    const specFactor = Math.max(0, Math.min(1.5, specularIntensity / 100))
    const bleedPx = Math.max(36, effectiveBlur + 24)

    const drawBackdropCanvas = useCallback(
      (forceRepaint = false) => {
        const canvas = bgCanvasRef.current
        if (!canvas) return
        // While Genie is animating, hold the already-painted takeoff frame so the live surface matches the snapshot 1:1 on arrival
        if (freezeBackdropRef.current && !forceRepaint && canvas.dataset.painted === '1') return

        const el = containerRef.current
        if (el) {
          const fresh = getUntransformedViewportRect(el)
          if (fresh.width >= 10 && fresh.height >= 10) {
            measuredRectRef.current = fresh
          }
        }
        const r = measuredRectRef.current
        const { img, src, captureRect } = getLatestDecodedBackdropInfo()
        if (!r || !viewport || !img || !img.complete || img.naturalWidth === 0) return

        const targetW = Math.max(2, Math.ceil(r.width + bleedPx * 2))
        const targetH = Math.max(2, Math.ceil(r.height + bleedPx * 2))

        const imgW = img.naturalWidth
        const imgH = img.naturalHeight

        let scaleX: number
        let scaleY: number
        let sx: number
        let sy: number

        const isLiveImg = Boolean(src && src.startsWith('https://glassdock.live/'))
        if (backdropMode === 'live' && isLiveImg && (!captureRect || captureRect.width <= 1 || captureRect.height <= 1)) {
          // Defensive guard: never stretch a live DXGI frame without a valid captureRect across the entire screen
          return
        }

        if (backdropMode === 'live' && captureRect && captureRect.width > 1 && captureRect.height > 1) {
          // The frame must FULLY cover the glass body (bleed may overhang). Otherwise (e.g. DXGI still narrowed to the Dock strip)
          // keep the previous complete pixels instead of stretching/clamping a partial frame into the surface (= mis-pasted corners).
          const surfLeft = r.left - bleedPx
          const surfTop = r.top - bleedPx
          const capRight = captureRect.x + captureRect.width
          const capBottom = captureRect.y + captureRect.height
          const tol = 2
          const firstPaint = false // never paint a frame that does not fully cover the bubble (a strip frame clamped into the bubble = stretched taskbar icons)
          if (
            !firstPaint &&
            (r.left < captureRect.x - tol ||
              r.top < captureRect.y - tol ||
              r.left + r.width > capRight + tol ||
              r.top + r.height > capBottom + tol)
          ) {
            return
          }
          scaleX = imgW / captureRect.width
          scaleY = imgH / captureRect.height
          sx = (surfLeft - captureRect.x) * scaleX
          sy = (surfTop - captureRect.y) * scaleY
        } else {
          // Image without a captureRect is ALWAYS the screen-sized wallpaper (also while live mode waits for its first DXGI frame)
          const refW = viewport.screenWidth
          const refH = viewport.screenHeight
          const absX = viewport.winLeft + r.left - bleedPx
          const absY = viewport.winTop + r.top - bleedPx
          scaleX = imgW / Math.max(1, refW)
          scaleY = imgH / Math.max(1, refH)
          sx = absX * scaleX
          sy = absY * scaleY
        }

        // Only resize canvas when dimensions actually change (avoids clearing pixels between live frames!)
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }

        const ctx = canvas.getContext('2d', { alpha: false })
        if (!ctx) return

        const sw = targetW * scaleX
        const sh = targetH * scaleY

        // Clamp source rectangle cleanly within image bounds
        const csx = Math.max(0, Math.min(imgW - 1, sx))
        const csy = Math.max(0, Math.min(imgH - 1, sy))
        const csw = Math.max(1, Math.min(imgW - csx, sw - (csx - sx)))
        const csh = Math.max(1, Math.min(imgH - csy, sh - (csy - sy)))
        const dx = (csx - sx) / Math.max(0.0001, scaleX)
        const dy = (csy - sy) / Math.max(0.0001, scaleY)
        const dw = csw / Math.max(0.0001, scaleX)
        const dh = csh / Math.max(0.0001, scaleY)

        // Atomic repaint: clear stale pixels first (same task => no visible blank frame), so nothing from a previous frame survives
        ctx.filter = 'none'
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, targetW, targetH)
        if (directBlurCanvas) {
          ctx.filter = `blur(${effectiveBlur}px) saturate(${effectiveSat}%)`
        }
        ctx.drawImage(img, csx, csy, csw, csh, dx, dy, dw, dh)
        ctx.filter = 'none'
        canvas.dataset.painted = '1'
        canvas.dataset.blurred = directBlurCanvas ? '1' : '0'
      },
      [viewport, backdropMode, bleedPx, directBlurCanvas, effectiveBlur, effectiveSat]
    )

    // Let the genie snapshot force a synchronous repaint of this exact canvas (never snapshot an unpainted/blank backdrop => no white veil)
    useLayoutEffect(() => {
      const c = bgCanvasRef.current as (HTMLCanvasElement & { __repaint?: () => void }) | null
      if (c) c.__repaint = () => drawBackdropCanvas(true)
    })

    const measureRect = () => {
      const el = containerRef.current
      if (!el) return
      const r = getUntransformedViewportRect(el)
      if (r.width < 10 || r.height < 10) return
      const prev = measuredRectRef.current
      if (
        prev &&
        Math.abs(prev.left - r.left) < 1 &&
        Math.abs(prev.top - r.top) < 1 &&
        Math.abs(prev.width - r.width) < 1 &&
        Math.abs(prev.height - r.height) < 1
      ) {
        return
      }
      onBoundsChangeRef.current?.()
      measuredRectRef.current = r
      setRect(r)
    }

    useLayoutEffect(() => {
      const el = containerRef.current
      if (!el) return

      measureRect()
      const ro = new ResizeObserver(measureRect)
      ro.observe(el)
      window.addEventListener('resize', measureRect)
      // ResizeObserver does NOT fire when the bubble merely MOVES (switching folders changes its left offset, same size),
      // which left the canvas painted with the previous position => stale/shifted background. Poll position every frame (cheap, only updates on change).
      let raf = 0
      const loop = () => {
        measureRect()
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
      return () => {
        cancelAnimationFrame(raf)
        ro.disconnect()
        window.removeEventListener('resize', measureRect)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viewport, backdropMode])

    const didMountLayoutEffect = useRef(false)
    useEffect(() => {
      if (!didMountLayoutEffect.current) {
        didMountLayoutEffect.current = true
        return
      }
      const raf = requestAnimationFrame(measureRect)
      return () => cancelAnimationFrame(raf)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roundedClass, layoutKey])

    // Ensure initial static wallpaper loads into shared store (never re-fetches live stream URLs)
    useEffect(() => {
      ensureBackdropLoaded(backdropUrl, backdropMode)
    }, [backdropUrl, backdropMode])

    // Paint immediately when layout/viewport changes AND subscribe to zero-flicker live DXGI frames
    useLayoutEffect(() => {
      drawBackdropCanvas()
      return subscribeDecodedBackdrop(() => drawBackdropCanvas(false))
    }, [drawBackdropCanvas, rect, backdropUrl])

    // When unfreezing after Genie finishes, smoothly resume drawing latest live frames without any jump
    useEffect(() => {
      if (!freezeBackdrop) {
        drawBackdropCanvas(false)
      }
    }, [freezeBackdrop, drawBackdropCanvas])

    // Exact 1:1 mapping to liquid-glass-react's internal `blur((overLight ? 12 : 4) + blurAmount * 32)`
    const blurBase = isLight ? 12 : 4
    const liquidBlurAmount = +((effectiveBlur - blurBase) / 32).toFixed(4)

    const supportsRefract = meta.refractKind !== 'none'
    const baseDisplacement = supportsRefract ? Math.max(0, Math.min(140, Math.round(refractionStrength))) : 0
    const baseAberration = supportsRefract ? +Math.max(0, Math.min(6, dispersionStrength / 10)).toFixed(2) : 0

    // Smoothly ramp refraction in/out (instead of popping) so genie/animation hand-off never shows a sudden edge distortion
    const [refractRamp, setRefractRamp] = useState(disableSvgRefract ? 0 : 1)
    const refractRampRef = useRef(refractRamp)
    useEffect(() => {
      const to = disableSvgRefract ? 0 : 1
      const from = refractRampRef.current
      if (from === to) return
      const dur = to === 0 ? 60 : 420
      const t0 = performance.now()
      let raf = 0
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / dur)
        const eased = k * k * (3 - 2 * k)
        const v = from + (to - from) * eased
        refractRampRef.current = v
        setRefractRamp(v)
        if (k < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf)
    }, [disableSvgRefract])

    const displacementScale = Math.round(baseDisplacement * refractRamp)
    const aberrationIntensity = +(baseAberration * refractRamp).toFixed(2)
    const effectiveElasticity =
      paused || !isOfficialLiquid ? 0 : Math.max(0, Math.min(0.35, elasticity))
    const liquidMode = meta.liquidMode

    const showOptionalTint = opacity > 0.01
    const tintBackground = showOptionalTint ? getFrostedTintGradient(material, isLight, opacity) : undefined
    const outerShadowClass = isOfficialLiquid
      ? isLight
        ? 'shadow-[0_16px_42px_-12px_rgba(15,23,42,0.24)]'
        : 'shadow-[0_18px_48px_-12px_rgba(0,0,0,0.48)]'
      : material === 'frosted-acrylic'
        ? isLight
          ? 'rim-acrylic-light'
          : 'rim-acrylic-dark'
        : isLight
          ? 'rim-mica-light'
          : 'rim-mica-dark'

    const needsTextLegibilityShadow = opacity < 0.45 || effectiveBlur < 12
    const glassW = rect ? Math.ceil(rect.width) : 0
    const glassH = rect ? Math.ceil(rect.height) : 0

    return (
      <div
        ref={containerRef}
        className={`relative ${roundedClass} ${outerShadowClass} ${
          isLight ? 'text-slate-800' : 'text-white/95'
        } ${className}`}
        style={{
          overflow: allowOverflow ? 'visible' : 'clip',
          overflowClipMargin: allowOverflow ? undefined : '56px',
        }}
      >
        {/* Clipped optical glass stack: clip-path (NOT overflow:hidden) clips the finished group, so the displacement ring still samples real desktop pixels at the 4 corners */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ isolation: 'isolate', clipPath: `inset(0 round ${cornerRadiusPx}px)` }}
        >
          {/* Persistent zero-flicker desktop wallpaper / live DXGI canvas behind <LiquidGlass> */}
          {glassW > 0 && glassH > 0 && (
            <canvas
              ref={bgCanvasRef}
              data-lg-bg="1"
              className="absolute"
              style={{
                top: -bleedPx,
                left: -bleedPx,
                width: glassW + bleedPx * 2,
                height: glassH + bleedPx * 2,
                transform: 'translate3d(0, 0, 0)',
                backfaceVisibility: 'hidden',
              }}
            />
          )}

          {/* Direct-blur mode (used by Genie drawer): 100% pixel-identical to Genie WebGL snapshot — zero blur/color/border jump on handoff! */}
          {directBlurCanvas && glassW > 12 && glassH > 12 ? (
            <>
              {isLight && (
                <>
                  <div className="absolute inset-0 bg-black/20" />
                  <div className="absolute inset-0 bg-black mix-blend-overlay" />
                </>
              )}
              {tintBackground && (
                <div className="absolute inset-0" style={{ background: tintBackground }} />
              )}
              {/* Matching diagonal Fresnel luminous rim */}
              <div
                className="absolute inset-0"
                style={{
                  borderRadius: `${cornerRadiusPx}px`,
                  padding: '1.5px',
                  opacity: Math.max(0.55, Math.min(1, 0.72 + specFactor * 0.25)),
                  WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                  WebkitMaskComposite: 'xor',
                  maskComposite: 'exclude',
                  background:
                    'linear-gradient(135deg, rgba(255,255,255,0.52) 0%, rgba(255,255,255,0.16) 40%, rgba(255,255,255,0.34) 75%, rgba(255,255,255,0.62) 100%)',
                }}
              />
            </>
          ) : (
            <>
              {/* Optional tint ONLY when opacity > 0.01 (0% by default on all 4 official liquid presets!) */}
              {tintBackground && (
                <div className="absolute inset-0" style={{ background: tintBackground }} />
              )}

              {/* Authentic rdev/liquid-glass-react component (unobstructed!) */}
              {glassW > 12 && glassH > 12 && (
                <div
                  className="lgr-fill absolute inset-0"
                  style={{ opacity: Math.max(0.7, Math.min(1, 0.78 + specFactor * 0.22)) }}
                >
                  <LiquidGlass
                    key={`${Math.round(glassW / 24)}x${Math.round(glassH / 24)}-${liquidMode}`}
                    displacementScale={displacementScale}
                    blurAmount={liquidBlurAmount}
                    saturation={effectiveSat}
                    aberrationIntensity={aberrationIntensity}
                    elasticity={effectiveElasticity}
                    cornerRadius={cornerRadiusPx}
                    overLight={isLight}
                    mode={liquidMode}
                    padding="0px"
                    mouseContainer={null}
                    globalMousePos={STATIC_MOUSE}
                    mouseOffset={STATIC_MOUSE}
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                    }}
                  >
                    <div style={{ width: glassW, height: glassH }} />
                  </LiquidGlass>
                </div>
              )}
            </>
          )}

          {meta.usesGrain && (
            <div
              className="acrylic-grain-overlay absolute inset-0"
              style={{ opacity: isLight ? 0.045 : 0.055 }}
            />
          )}
        </div>

        {/* Foreground content */}
        <div
          className={`relative z-10 ${contentClassName}`}
          style={
            needsTextLegibilityShadow
              ? {
                  textShadow: isLight
                    ? '0 1px 3px rgba(255,255,255,0.85), 0 0 8px rgba(255,255,255,0.45)'
                    : '0 1px 4px rgba(0,0,0,0.75), 0 0 10px rgba(0,0,0,0.35)',
                }
              : undefined
          }
        >
          {children}
        </div>
      </div>
    )
  }
)
