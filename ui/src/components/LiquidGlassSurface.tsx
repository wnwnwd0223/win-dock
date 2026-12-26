import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import LiquidGlass from 'liquid-glass-react'
import type {
  BackdropMode,
  CaptureRect,
  GlassMaterial,
  PerformanceTier,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getMaterialMeta } from '../theme/designTokens'
import { computeBackdropCrop } from './glassShared'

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
  performanceTier?: PerformanceTier
  className?: string
  contentClassName?: string
  roundedClass?: string
  children: React.ReactNode
  surfaceRef?: React.RefObject<HTMLDivElement | null>
  allowOverflow?: boolean
  layoutKey?: string | number
  paused?: boolean
  disableSvgRefract?: boolean
  directBlurCanvas?: boolean
  freezeBackdrop?: boolean
  suppressOuterShadow?: boolean
  smoothOuterShadow?: boolean
  onBoundsChange?: () => void
}

const STATIC_MOUSE = { x: 0, y: 0 }

let latestBackdropImg: HTMLImageElement | null = null
let latestBackdropSrc: string | null = null
let latestBackdropCaptureRect: CaptureRect | null = null
const backdropListeners = new Set<() => void>()

export function publishDecodedBackdrop(img: HTMLImageElement, src?: string, captureRect?: CaptureRect | null) {
  if (src?.startsWith('https://glassdock.live/') && !captureRect) return
  latestBackdropImg = img
  if (src) latestBackdropSrc = src
  latestBackdropCaptureRect = captureRect ?? null
  backdropListeners.forEach((fn) => { try { fn() } catch { /* ignore */ } })
}

export const getLatestDecodedBackdropInfo = () => ({
  img: latestBackdropImg,
  src: latestBackdropSrc,
  captureRect: latestBackdropCaptureRect,
})

export function subscribeDecodedBackdrop(fn: () => void): () => void {
  backdropListeners.add(fn)
  return () => { backdropListeners.delete(fn) }
}

function ensureBackdropLoaded(url: string | null, backdropMode: BackdropMode) {
  if (!url || url.startsWith('https://glassdock.live/')) return
  if (backdropMode === 'live' && latestBackdropSrc?.startsWith('https://glassdock.live/') && latestBackdropImg) return
  if (url === latestBackdropSrc && latestBackdropImg) return
  const requestedUrl = url
  latestBackdropSrc = requestedUrl
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'async'
  img.onload = () => {
    if (latestBackdropSrc !== requestedUrl) return
    const commit = () => { if (latestBackdropSrc === requestedUrl) publishDecodedBackdrop(img, requestedUrl, null) }
    if (typeof img.decode === 'function') img.decode().catch(() => {}).finally(commit)
    else commit()
  }
  img.src = requestedUrl
}

/** Computes layout-space viewport coordinates immune to ancestor CSS transforms. */
export function getUntransformedViewportRect(el: HTMLElement) {
  let x = 0, y = 0, cur: HTMLElement | null = el
  while (cur) {
    x += cur === el ? cur.offsetLeft : cur.offsetLeft - cur.scrollLeft + cur.clientLeft
    y += cur === el ? cur.offsetTop : cur.offsetTop - cur.scrollTop + cur.clientTop
    cur = cur.offsetParent as HTMLElement | null
  }
  return { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight }
}

function parseCornerRadiusPx(roundedClass: string): number {
  const matches = [...roundedClass.matchAll(/rounded(?:-[a-z]+)?-\[(\d+)px\]/g)]
  if (matches.length > 0) return Math.round(matches.reduce((s, m) => s + Number(m[1]), 0) / matches.length)
  if (roundedClass.includes('rounded-full')) return 999
  if (roundedClass.includes('rounded-3xl')) return 24
  if (roundedClass.includes('rounded-2xl')) return 16
  if (roundedClass.includes('rounded-xl')) return 12
  return 22
}

export function getTintStops(material: GlassMaterial, isLight: boolean, opacity: number): [string, string] {
  const a = Math.max(0.01, Math.min(0.96, opacity))
  if (material === 'frosted-acrylic') {
    return isLight
      ? [`rgba(248,250,252,${a})`, `rgba(235,240,248,${Math.min(0.96, a * 1.04)})`]
      : [`rgba(30,33,40,${a})`, `rgba(19,21,26,${Math.min(0.96, a * 1.06)})`]
  }
  if (material === 'mica-silk') {
    return isLight
      ? [`rgba(246,249,255,${a})`, `rgba(236,241,252,${a * 0.95})`]
      : [`rgba(28,33,46,${a})`, `rgba(20,23,33,${Math.min(0.96, a * 1.04)})`]
  }
  const solid = isLight ? `rgba(255, 255, 255, ${a})` : `rgba(15, 23, 42, ${a})`
  return [solid, solid]
}

export function getFrostedTintGradient(material: GlassMaterial, isLight: boolean, opacity: number): string {
  const [c0, c1] = getTintStops(material, isLight, opacity)
  if (material === 'frosted-acrylic') return `linear-gradient(180deg, ${c0} 0%, ${c1} 100%)`
  if (material === 'mica-silk') return `linear-gradient(165deg, ${c0} 0%, ${c1} 100%)`
  return c0
}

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
    performanceTier = 'normal',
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
    suppressOuterShadow = false,
    smoothOuterShadow = false,
    onBoundsChange,
  }) => {
    const internalRef = useRef<HTMLDivElement | null>(null)
    const containerRef = surfaceRef ?? internalRef
    const bgCanvasRef = useRef<HTMLCanvasElement | null>(null)
    const measuredRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(null)
    const onBoundsChangeRef = useRef(onBoundsChange)
    onBoundsChangeRef.current = onBoundsChange
    const freezeRef = useRef(freezeBackdrop)
    freezeRef.current = freezeBackdrop
    const pausedRef = useRef(paused)
    pausedRef.current = paused

    const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
    const [canvasFallbackTint, setCanvasFallbackTint] = useState(false)

    const isLight = resolvedMode === 'light'
    const isDegraded = performanceTier !== 'normal'
    const isMinimal = performanceTier === 'minimal'
    const meta = getMaterialMeta(material)
    const isOfficialLiquid = meta.category === 'liquid'
    const cornerRadiusPx = parseCornerRadiusPx(roundedClass)

    const rawBlur = Math.min(42, Math.max(0, Math.round(blurStrength)))
    const effectiveBlur = isMinimal ? Math.min(rawBlur, 6) : isDegraded ? Math.min(rawBlur, 12) : rawBlur
    const effectiveSat = Math.max(80, Math.min(280, Math.round(saturationBoost ?? meta.saturatePercent)))
    const specFactor = Math.max(0, Math.min(1.5, specularIntensity / 100))
    const bleedPx = Math.max(36, effectiveBlur + 24)
    const useDirectCanvas = directBlurCanvas || isDegraded

    const drawBackdropCanvas = useCallback(
      (forceRepaint = false) => {
        if (isMinimal) return
        const canvas = bgCanvasRef.current
        if (!canvas) return
        if ((freezeRef.current || pausedRef.current) && !forceRepaint && canvas.dataset.painted === '1') return

        const el = containerRef.current
        if (el) {
          const fresh = getUntransformedViewportRect(el)
          if (fresh.width >= 10 && fresh.height >= 10) measuredRectRef.current = fresh
        }
        const r = measuredRectRef.current
        const { img, src, captureRect } = getLatestDecodedBackdropInfo()
        if (!r || !viewport || !img || !img.complete || img.naturalWidth === 0) {
          if (isMinimal && !canvas.dataset.painted) setCanvasFallbackTint(true)
          return
        }

        const crop = computeBackdropCrop(r, bleedPx, img.naturalWidth, img.naturalHeight, viewport, backdropMode, src, captureRect)
        if (!crop) {
          if (isMinimal && !canvas.dataset.painted) setCanvasFallbackTint(true)
          return
        }

        const targetW = Math.max(2, Math.ceil(r.width + bleedPx * 2))
        const targetH = Math.max(2, Math.ceil(r.height + bleedPx * 2))
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }
        const ctx = canvas.getContext('2d', { alpha: false })
        if (!ctx) return

        ctx.filter = 'none'
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, targetW, targetH)
        if (useDirectCanvas) ctx.filter = `blur(${effectiveBlur}px) saturate(${effectiveSat}%)`
        ctx.drawImage(img, crop.csx, crop.csy, crop.csw, crop.csh, crop.dx, crop.dy, crop.dw, crop.dh)
        ctx.filter = 'none'
        canvas.dataset.painted = '1'
        canvas.dataset.blurred = useDirectCanvas ? '1' : '0'
        setCanvasFallbackTint(false)
      },
      [viewport, backdropMode, bleedPx, useDirectCanvas, effectiveBlur, effectiveSat, isMinimal, containerRef]
    )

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
      if (prev && Math.abs(prev.left - r.left) < 1 && Math.abs(prev.top - r.top) < 1 &&
          Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1) return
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
      return () => { ro.disconnect(); window.removeEventListener('resize', measureRect) }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viewport, backdropMode])

    const didMount = useRef(false)
    useLayoutEffect(() => {
      if (!didMount.current) { didMount.current = true; return }
      measureRect()
      const raf = requestAnimationFrame(measureRect)
      return () => cancelAnimationFrame(raf)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roundedClass, layoutKey, paused])

    useEffect(() => { ensureBackdropLoaded(backdropUrl, backdropMode) }, [backdropUrl, backdropMode])
    useLayoutEffect(() => {
      drawBackdropCanvas()
      return subscribeDecodedBackdrop(() => drawBackdropCanvas(false))
    }, [drawBackdropCanvas, rect, backdropUrl])
    useEffect(() => { if (!freezeBackdrop && !paused) drawBackdropCanvas(false) }, [freezeBackdrop, paused, drawBackdropCanvas])

    const liquidBlurAmount = +((effectiveBlur - (isLight ? 12 : 4)) / 32).toFixed(4)
    const supportsRefract = meta.refractKind !== 'none' && !isDegraded
    const baseDisplacement = supportsRefract ? Math.max(0, Math.min(140, Math.round(refractionStrength))) : 0
    const baseAberration = supportsRefract ? +Math.max(0, Math.min(6, dispersionStrength / 10)).toFixed(2) : 0

    const skipRefract = disableSvgRefract || isDegraded
    const [refractRamp, setRefractRamp] = useState(skipRefract ? 0 : 1)
    const refractRampRef = useRef(refractRamp)
    useEffect(() => {
      if (isDegraded) { refractRampRef.current = 0; setRefractRamp(0); return }
      const to = skipRefract ? 0 : 1
      const from = refractRampRef.current
      if (from === to) return
      const dur = to === 0 ? 60 : 420
      const t0 = performance.now()
      let raf = 0
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / dur)
        const v = from + (to - from) * (k * k * (3 - 2 * k))
        refractRampRef.current = v
        setRefractRamp(v)
        if (k < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf)
    }, [skipRefract, isDegraded])

    const displacementScale = Math.round(baseDisplacement * refractRamp)
    const aberrationIntensity = +(baseAberration * refractRamp).toFixed(2)
    const effectiveElasticity = paused || !isOfficialLiquid || isDegraded ? 0 : Math.max(0, Math.min(0.35, elasticity))

    const effectiveTintOpacity = isMinimal
      ? Math.max(0.84, opacity)
      : canvasFallbackTint ? Math.max(0.76, opacity) : isDegraded ? Math.max(0.48, opacity) : opacity
    const tintBackground = effectiveTintOpacity > 0.01 ? getFrostedTintGradient(material, isLight, effectiveTintOpacity) : undefined
    const outerShadowClass = suppressOuterShadow
      ? 'shadow-[0_18px_48px_-12px_rgba(0,0,0,0)]'
      : isMinimal
        ? isLight ? 'shadow-md' : 'shadow-lg'
        : isOfficialLiquid
          ? isLight ? 'shadow-[0_16px_42px_-12px_rgba(15,23,42,0.24)]' : 'shadow-[0_18px_48px_-12px_rgba(0,0,0,0.48)]'
          : material === 'frosted-acrylic'
            ? isLight ? 'rim-acrylic-light' : 'rim-acrylic-dark'
            : isLight ? 'rim-mica-light' : 'rim-mica-dark'

    const needsTextLegibilityShadow = !isMinimal && (effectiveTintOpacity < 0.45 || effectiveBlur < 12)
    const glassW = rect ? Math.ceil(rect.width) : 0
    const glassH = rect ? Math.ceil(rect.height) : 0

    return (
      <div
        ref={containerRef}
        className={`relative ${roundedClass} ${outerShadowClass} ${smoothOuterShadow ? 'transition-[box-shadow] duration-[160ms] ease-out' : ''} ${isLight ? 'text-slate-800' : 'text-white/95'} ${className}`}
        style={{ overflow: allowOverflow ? 'visible' : 'clip', overflowClipMargin: allowOverflow ? undefined : '56px' }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{ isolation: 'isolate', clipPath: `inset(0 round ${cornerRadiusPx}px)` }}
        >
          {/* In minimal tier (e.g. GPU 80-100% under video interpolation): ZERO canvas/blur/SVG/WebGL work -> pure CSS zero-stall glass! */}
          {!isMinimal && glassW > 0 && glassH > 0 && (
            <canvas
              ref={bgCanvasRef}
              data-lg-bg="1"
              className="absolute"
              style={{
                top: -bleedPx, left: -bleedPx, width: glassW + bleedPx * 2, height: glassH + bleedPx * 2,
                transform: 'translate3d(0, 0, 0)', backfaceVisibility: 'hidden',
              }}
            />
          )}

          {isMinimal ? (
            <div
              className="absolute inset-0"
              style={{
                borderRadius: `${cornerRadiusPx}px`,
                background: isLight
                  ? 'linear-gradient(180deg, rgba(248,250,252,0.92) 0%, rgba(236,242,250,0.90) 100%)'
                  : 'linear-gradient(180deg, rgba(24,30,44,0.88) 0%, rgba(16,20,30,0.90) 100%)',
                boxShadow: isLight
                  ? 'inset 0 0 0 1px rgba(15,23,42,0.12)'
                  : 'inset 0 0 0 1px rgba(255,255,255,0.18)',
              }}
            />
          ) : useDirectCanvas && glassW > 12 && glassH > 12 ? (
            <>
              {isLight && !canvasFallbackTint && (
                <>
                  <div className="absolute inset-0 bg-black/20" />
                  <div className="absolute inset-0 bg-black mix-blend-overlay" />
                </>
              )}
              {tintBackground && <div className="absolute inset-0" style={{ background: tintBackground }} />}
              <div
                className="absolute inset-0"
                style={{
                  borderRadius: `${cornerRadiusPx}px`,
                  padding: '1.5px',
                  opacity: Math.max(0.55, Math.min(1, 0.72 + specFactor * 0.25)),
                  WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                  WebkitMaskComposite: 'xor',
                  maskComposite: 'exclude',
                  background: 'linear-gradient(135deg, rgba(255,255,255,0.52) 0%, rgba(255,255,255,0.16) 40%, rgba(255,255,255,0.34) 75%, rgba(255,255,255,0.62) 100%)',
                }}
              />
            </>
          ) : (
            <>
              {tintBackground && <div className="absolute inset-0" style={{ background: tintBackground }} />}
              {glassW > 12 && glassH > 12 && (
                <div className="lgr-fill absolute inset-0" style={{ opacity: Math.max(0.7, Math.min(1, 0.78 + specFactor * 0.22)) }}>
                  <LiquidGlass
                    key={`${Math.round(glassW / 24)}x${Math.round(glassH / 24)}-${meta.liquidMode}`}
                    displacementScale={displacementScale}
                    blurAmount={liquidBlurAmount}
                    saturation={effectiveSat}
                    aberrationIntensity={aberrationIntensity}
                    elasticity={effectiveElasticity}
                    cornerRadius={cornerRadiusPx}
                    overLight={isLight}
                    mode={meta.liquidMode}
                    padding="0px"
                    mouseContainer={null}
                    globalMousePos={STATIC_MOUSE}
                    mouseOffset={STATIC_MOUSE}
                    style={{ position: 'absolute', top: '50%', left: '50%' }}
                  >
                    <div style={{ width: glassW, height: glassH }} />
                  </LiquidGlass>
                </div>
              )}
            </>
          )}

          {meta.usesGrain && !isDegraded && (
            <div className="acrylic-grain-overlay absolute inset-0" style={{ opacity: isLight ? 0.045 : 0.055 }} />
          )}
        </div>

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
