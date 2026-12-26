import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  BackdropMode,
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
  className?: string
  contentClassName?: string
  roundedClass?: string
  children: React.ReactNode
  surfaceRef?: React.RefObject<HTMLDivElement | null>
  allowOverflow?: boolean
  layoutKey?: string | number
  /** Pause continuous background animations (e.g. aurora) while hidden */
  paused?: boolean
  /** Notifies parent (e.g. App Win32 hit-rect sync) whenever surface mounts or changes size */
  onBoundsChange?: () => void
}

let cachedConvexLensMapUrl: string | null = null

/**
 * Generates an iOS 26 / macOS Tahoe style 256x256 SDF Rounded-Rectangle Convex Lens Bevel Normal Map.
 * - Center interior stays optically calm & crystal-clear (slight convex droplet magnification).
 * - Outer curved bevel rim bends incoming light radially like a thick polished liquid glass droplet.
 * Precomputed once on offscreen Canvas -> zero per-frame JS/CPU cost at 144Hz/240Hz.
 */
function getConvexLensMapUrl(): string {
  if (cachedConvexLensMapUrl) return cachedConvexLensMapUrl
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  const img = ctx.createImageData(size, size)
  const data = img.data

  const cornerR = 0.28
  const bezelWidth = 0.34

  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2 - 1
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1

      // Signed distance to rounded-rectangle outer boundary
      const ax = Math.abs(u) - (1 - cornerR)
      const ay = Math.abs(v) - (1 - cornerR)
      const ox = Math.max(ax, 0)
      const oy = Math.max(ay, 0)
      const sd = Math.hypot(ox, oy) + Math.min(Math.max(ax, ay), 0) - cornerR
      const distFromEdge = Math.max(0, -sd)

      // Outward surface normal
      let nx = 0
      let ny = 0
      if (ax > 0 && ay > 0) {
        const len = Math.hypot(ax, ay) || 1
        nx = Math.sign(u) * (ax / len)
        ny = Math.sign(v) * (ay / len)
      } else if (ax > ay) {
        nx = Math.sign(u)
        ny = 0
      } else {
        nx = 0
        ny = Math.sign(v)
      }

      // Smooth spherical convex bezel curve + subtle central lens crown
      let bezelMag = 0
      if (distFromEdge < bezelWidth) {
        const t = 1 - distFromEdge / bezelWidth
        bezelMag = Math.sin(t * Math.PI * 0.5) * Math.pow(t, 1.15)
      }

      // Subtle organic convex crown across the whole droplet
      const dx = nx * bezelMag * 0.92 + u * 0.08
      const dy = ny * bezelMag * 0.92 + v * 0.08

      const idx = (y * size + x) * 4
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 122)))
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 122)))
      data[idx + 2] = 128
      data[idx + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  cachedConvexLensMapUrl = canvas.toDataURL('image/png')
  return cachedConvexLensMapUrl
}

/**
 * Computes layout-space viewport coordinates completely immune to ancestor CSS transforms (scale/translate/rotateX).
 * Ensures wallpaper refraction is pixel-exact on Frame 0 with zero post-animation jump.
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

/**
 * Global SVG optical filters:
 * 1) #liquid-lens-classic: Convex droplet bevel refraction + subtle iOS 26 RGB chromatic dispersion
 * 2) #liquid-lens-prism: Vivid 3-channel RGB prism chromatic dispersion along curved glass edges
 */
export const LiquidGlassFilterDefs: React.FC<{ refractionStrength: number }> = React.memo(
  ({ refractionStrength }) => {
    const lensMapUrl = useMemo(() => getConvexLensMapUrl(), [])
    const s = Math.max(0, Math.min(34, refractionStrength))
    const rClassic = +(s * 1.16).toFixed(2)
    const gClassic = +s.toFixed(2)
    const bClassic = +(s * 0.84).toFixed(2)

    const rPrism = +(s * 1.46).toFixed(2)
    const gPrism = +(s * 1.04).toFixed(2)
    const bPrism = +(s * 0.62).toFixed(2)

    return (
      <svg
        aria-hidden="true"
        style={{ position: 'fixed', width: 0, height: 0, pointerEvents: 'none' }}
      >
        <defs>
          {/* Phone-grade iOS 26 Convex Lens + Subtle Chromatic Dispersion */}
          <filter
            id="liquid-lens-classic"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feImage
              href={lensMapUrl}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              result="lensMap"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale={rClassic}
              xChannelSelector="R"
              yChannelSelector="G"
              result="dispR"
            />
            <feColorMatrix
              in="dispR"
              type="matrix"
              values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
              result="redOnly"
            />

            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale={gClassic}
              xChannelSelector="R"
              yChannelSelector="G"
              result="dispG"
            />
            <feColorMatrix
              in="dispG"
              type="matrix"
              values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
              result="greenOnly"
            />

            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale={bClassic}
              xChannelSelector="R"
              yChannelSelector="G"
              result="dispB"
            />
            <feColorMatrix
              in="dispB"
              type="matrix"
              values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
              result="blueOnly"
            />

            <feBlend in="redOnly" in2="greenOnly" mode="screen" result="rg" />
            <feBlend in="rg" in2="blueOnly" mode="screen" />
          </filter>

          {/* Crystal Rainbow Prism Chromatic Dispersion */}
          <filter
            id="liquid-lens-prism"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feImage
              href={lensMapUrl}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              result="lensMap"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale={rPrism}
              xChannelSelector="R"
              yChannelSelector="G"
              result="dispR"
            />
            <feColorMatrix
              in="dispR"
              type="matrix"
              values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
              result="redOnly"
            />

            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale={gPrism}
              xChannelSelector="R"
              yChannelSelector="G"
              result="dispG"
            />
            <feColorMatrix
              in="dispG"
              type="matrix"
              values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
              result="greenOnly"
            />

            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale={bPrism}
              xChannelSelector="R"
              yChannelSelector="G"
              result="dispB"
            />
            <feColorMatrix
              in="dispB"
              type="matrix"
              values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
              result="blueOnly"
            />

            <feBlend in="redOnly" in2="greenOnly" mode="screen" result="rg" />
            <feBlend in="rg" in2="blueOnly" mode="screen" />
          </filter>
        </defs>
      </svg>
    )
  }
)

function getRimClass(material: GlassMaterial, isLight: boolean): string {
  switch (material) {
    case 'crystal-clear':
      return isLight ? 'rim-crystal-light' : 'rim-crystal-dark'
    case 'frosted-acrylic':
      return isLight ? 'rim-acrylic-light' : 'rim-acrylic-dark'
    case 'mica-silk':
      return isLight ? 'rim-mica-light' : 'rim-mica-dark'
    case 'aurora-prism':
    case 'liquid-prism':
      return isLight ? 'rim-aurora-light' : 'rim-aurora-dark'
    case 'obsidian-ceramic':
      return isLight ? 'rim-ceramic-light' : 'rim-ceramic-dark'
    default:
      return isLight ? 'rim-liquid-light' : 'rim-liquid-dark'
  }
}

function getFresnelClass(material: GlassMaterial, isLight: boolean): string {
  if (material === 'liquid-mercury') return 'fresnel-rim-mercury'
  if (material === 'liquid-prism' || material === 'aurora-prism') return 'fresnel-rim-prism'
  return isLight ? 'fresnel-rim-light' : 'fresnel-rim-dark'
}

function getTintGradient(
  material: GlassMaterial,
  isLight: boolean,
  effectiveOpacity: number
): string {
  const a = Math.max(0.12, Math.min(0.95, effectiveOpacity))

  switch (material) {
    case 'ios-liquid':
      return isLight
        ? `linear-gradient(155deg, rgba(255,255,255,${Math.min(0.68, a * 1.15)}) 0%, rgba(240,248,255,${a * 0.72}) 52%, rgba(255,255,255,${Math.min(0.62, a * 0.98)}) 100%)`
        : `linear-gradient(155deg, rgba(255,255,255,${Math.min(0.24, a * 0.42)}) 0%, rgba(16,22,36,${Math.min(0.62, a * 1.05)}) 48%, rgba(255,255,255,${Math.min(0.16, a * 0.3)}) 100%)`

    case 'liquid-mercury':
      return isLight
        ? `linear-gradient(150deg, rgba(255,255,255,${Math.min(0.84, a * 1.25)}) 0%, rgba(226,232,240,${a * 0.85}) 48%, rgba(255,255,255,${Math.min(0.78, a * 1.15)}) 100%)`
        : `linear-gradient(150deg, rgba(241,245,249,${Math.min(0.32, a * 0.56)}) 0%, rgba(22,28,42,${Math.min(0.68, a * 1.1)}) 50%, rgba(203,213,225,${Math.min(0.24, a * 0.44)}) 100%)`

    case 'liquid-prism':
      return isLight
        ? `linear-gradient(142deg, rgba(255,255,255,${Math.min(0.66, a * 1.12)}) 0%, rgba(224,242,254,${a * 0.7}) 46%, rgba(245,232,255,${a * 0.78}) 100%)`
        : `linear-gradient(142deg, rgba(56,189,248,${Math.min(0.2, a * 0.44)}) 0%, rgba(18,20,38,${Math.min(0.58, a * 1.02)}) 50%, rgba(232,121,249,${Math.min(0.18, a * 0.4)}) 100%)`

    case 'liquid-frost':
      return isLight
        ? `linear-gradient(160deg, rgba(255,255,255,${Math.min(0.82, a * 1.08)}) 0%, rgba(238,245,255,${Math.min(0.76, a * 0.94)}) 55%, rgba(255,255,255,${Math.min(0.8, a * 1.02)}) 100%)`
        : `linear-gradient(160deg, rgba(36,44,64,${Math.min(0.78, a * 0.98)}) 0%, rgba(18,22,34,${Math.min(0.84, a * 1.06)}) 55%, rgba(28,36,54,${Math.min(0.76, a * 0.94)}) 100%)`

    case 'crystal-clear':
      return isLight
        ? `linear-gradient(150deg, rgba(255,255,255,${a * 0.85}) 0%, rgba(240,249,255,${a * 0.52}) 50%, rgba(255,255,255,${a * 0.74}) 100%)`
        : `linear-gradient(150deg, rgba(255,255,255,${a * 0.24}) 0%, rgba(15,23,42,${a * 0.8}) 55%, rgba(255,255,255,${a * 0.16}) 100%)`

    case 'frosted-acrylic':
      return isLight
        ? `linear-gradient(180deg, rgba(248,250,252,${Math.min(0.92, a * 0.96)}) 0%, rgba(235,240,248,${Math.min(0.94, a * 1.0)}) 100%)`
        : `linear-gradient(180deg, rgba(30,33,40,${Math.min(0.92, a * 1.02)}) 0%, rgba(19,21,26,${Math.min(0.95, a * 1.08)}) 100%)`

    case 'mica-silk':
      return isLight
        ? `linear-gradient(165deg, rgba(246,249,255,${Math.min(0.92, a * 0.98)}) 0%, rgba(236,241,252,${Math.min(0.9, a * 0.92)}) 100%)`
        : `linear-gradient(165deg, rgba(28,33,46,${Math.min(0.92, a * 0.98)}) 0%, rgba(20,23,33,${Math.min(0.94, a * 1.04)}) 100%)`

    case 'aurora-prism':
      return isLight
        ? `linear-gradient(140deg, rgba(255,255,255,${Math.min(0.82, a * 1.02)}) 0%, rgba(224,242,254,${a * 0.8}) 48%, rgba(243,232,255,${a * 0.86}) 100%)`
        : `linear-gradient(140deg, rgba(26,34,58,${Math.min(0.84, a * 0.96)}) 0%, rgba(24,18,46,${Math.min(0.86, a * 1.02)}) 52%, rgba(36,20,44,${Math.min(0.82, a * 0.94)}) 100%)`

    case 'obsidian-ceramic':
    default:
      return isLight
        ? `linear-gradient(170deg, rgba(255,255,255,${Math.min(0.97, a + 0.16)}) 0%, rgba(241,245,249,${Math.min(0.96, a + 0.12)}) 100%)`
        : `linear-gradient(170deg, rgba(28,30,36,${Math.min(0.96, a + 0.16)}) 0%, rgba(12,13,17,${Math.min(0.98, a + 0.2)}) 100%)`
  }
}

export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = React.memo(
  ({
    material,
    resolvedMode,
    backdropUrl,
    backdropMode,
    viewport,
    opacity = 0.42,
    blurStrength = 14,
    refractionStrength = 20,
    className = '',
    contentClassName = '',
    roundedClass = 'rounded-[24px]',
    children,
    surfaceRef,
    allowOverflow = false,
    layoutKey,
    paused = false,
    onBoundsChange,
  }) => {
    const internalRef = useRef<HTMLDivElement | null>(null)
    const containerRef = surfaceRef ?? internalRef
    const glowRef = useRef<HTMLDivElement | null>(null)
    const measuredRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
      null
    )
    const glowBoxRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
      null
    )
    const onBoundsChangeRef = useRef(onBoundsChange)
    onBoundsChangeRef.current = onBoundsChange

    const [rect, setRect] = useState<{
      left: number
      top: number
      width: number
      height: number
    } | null>(null)

    const measureRect = () => {
      const el = containerRef.current
      if (!el) return
      const r = getUntransformedViewportRect(el)
      if (r.width < 10 || r.height < 10) return
      glowBoxRef.current = r
      onBoundsChangeRef.current?.()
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
      return () => {
        ro.disconnect()
        window.removeEventListener('resize', measureRect)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viewport, backdropUrl, backdropMode])

    useEffect(() => {
      const raf = requestAnimationFrame(measureRect)
      return () => cancelAnimationFrame(raf)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roundedClass, layoutKey])

    const isLight = resolvedMode === 'light'
    const meta = getMaterialMeta(material)
    const isPhoneLiquid = meta.category === 'liquid'
    const effectiveBlur = Math.min(42, Math.max(2, Math.round(blurStrength * meta.blurMultiplier)))
    const effectiveOpacity = Math.max(0.14, Math.min(0.95, opacity * meta.tintScale))
    const useRefract = meta.refractKind !== 'none' && refractionStrength > 0
    const refractFilterId =
      meta.refractKind === 'prism' ? 'liquid-lens-prism' : 'liquid-lens-classic'
    const bleedPx = Math.max(24, effectiveBlur + 10)

    let bgStyle: React.CSSProperties | undefined
    if (backdropUrl && viewport && rect) {
      if (backdropMode === 'live') {
        bgStyle = {
          backgroundImage: `url("${backdropUrl}")`,
          backgroundSize: `${viewport.winWidth}px ${viewport.winHeight}px`,
          backgroundPosition: `${-rect.left + bleedPx}px ${-rect.top + bleedPx}px`,
          backgroundRepeat: 'no-repeat',
        }
      } else {
        const absX = viewport.winLeft + rect.left
        const absY = viewport.winTop + rect.top
        bgStyle = {
          backgroundImage: `url("${backdropUrl}")`,
          backgroundSize: `${viewport.screenWidth}px ${viewport.screenHeight}px`,
          backgroundPosition: `${-absX + bleedPx}px ${-absY + bleedPx}px`,
          backgroundRepeat: 'no-repeat',
        }
      }
    }

    const filterChain = `${useRefract ? `url(#${refractFilterId}) ` : ''}blur(${effectiveBlur}px) saturate(${meta.saturatePercent}%) brightness(${
      isLight ? 1.08 : isPhoneLiquid ? 0.98 : 0.92
    })`
    const tintBackground = getTintGradient(material, isLight, effectiveOpacity)
    const rimClass = getRimClass(material, isLight)
    const fresnelClass = getFresnelClass(material, isLight)

    // Pure-GPU cursor specular sheen using transform-immune layout coords
    const handleMouseEnter = () => {
      const el = containerRef.current
      if (el) {
        glowBoxRef.current = getUntransformedViewportRect(el)
      }
      if (glowRef.current) glowRef.current.style.opacity = '1'
    }

    const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      const glow = glowRef.current
      const box = glowBoxRef.current
      if (!glow || !box) return
      const x = e.clientX - box.left - 260
      const y = e.clientY - box.top - 260
      glow.style.transform = `translate3d(${x}px, ${y}px, 0)`
    }

    const handleMouseLeave = () => {
      if (glowRef.current) glowRef.current.style.opacity = '0'
    }

    const needsTextLegibilityShadow =
      material === 'ios-liquid' ||
      material === 'liquid-prism' ||
      material === 'liquid-mercury' ||
      material === 'crystal-clear'

    return (
      <div
        ref={containerRef}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={`relative transition-shadow duration-300 ${roundedClass} ${rimClass} ${
          isLight ? 'text-slate-800' : 'text-white/95'
        } ${className}`}
        style={{ overflow: allowOverflow ? 'visible' : 'hidden' }}
      >
        {/* Clipped optical glass layer stack */}
        <div className={`pointer-events-none absolute inset-0 overflow-hidden ${roundedClass}`}>
          {/* Layer 1: GPU-isolated desktop wallpaper with SDF convex-lens refraction + RGB chromatic dispersion + blur */}
          {bgStyle && (
            <div
              className="absolute"
              style={{
                top: -bleedPx,
                right: -bleedPx,
                bottom: -bleedPx,
                left: -bleedPx,
                ...bgStyle,
                filter: filterChain,
                transform: 'translateZ(0)',
                backfaceVisibility: 'hidden',
                contain: 'strict',
              }}
            />
          )}

          {/* Layer 2: Material optical tint */}
          <div
            className="absolute inset-0 transition-colors duration-200"
            style={
              bgStyle
                ? { background: tintBackground }
                : {
                    background: tintBackground,
                    backdropFilter: `blur(${Math.max(8, effectiveBlur)}px) saturate(${meta.saturatePercent}%)`,
                    WebkitBackdropFilter: `blur(${Math.max(8, effectiveBlur)}px) saturate(${meta.saturatePercent}%)`,
                  }
            }
          />

          {/* Layer 3: Animated iridescent aurora sheen (auto-paused when hidden) */}
          {meta.usesAurora && (
            <div
              className="aurora-drift absolute -inset-8"
              style={{
                opacity: isLight ? 0.44 : 0.34,
                animationPlayState: paused ? 'paused' : 'running',
                background: isLight
                  ? 'radial-gradient(60% 70% at 18% 20%, rgba(56,189,248,0.45), transparent 60%), radial-gradient(55% 75% at 82% 80%, rgba(192,132,252,0.42), transparent 60%), radial-gradient(50% 60% at 52% 10%, rgba(244,114,182,0.34), transparent 58%)'
                  : 'radial-gradient(60% 70% at 18% 20%, rgba(56,189,248,0.48), transparent 60%), radial-gradient(55% 75% at 82% 80%, rgba(167,139,250,0.44), transparent 60%), radial-gradient(50% 60% at 55% 15%, rgba(244,114,182,0.35), transparent 58%)',
              }}
            />
          )}

          {/* Layer 4: Zero-GPU-cost tiled Win11 Acrylic micro-grain */}
          {meta.usesGrain && (
            <div
              className="acrylic-grain-overlay absolute inset-0"
              style={{ opacity: isLight ? 0.045 : 0.055 }}
            />
          )}

          {/* Layer 5: Phone-grade curved top specular dome reflection */}
          {(isPhoneLiquid || material === 'crystal-clear' || material === 'aurora-prism') && (
            <div
              className="absolute inset-x-0 top-0 h-[48%]"
              style={{
                background:
                  material === 'liquid-mercury'
                    ? isLight
                      ? 'linear-gradient(180deg, rgba(255,255,255,0.92) 0%, rgba(241,245,249,0.34) 42%, rgba(255,255,255,0) 100%)'
                      : 'linear-gradient(180deg, rgba(255,255,255,0.42) 0%, rgba(226,232,240,0.12) 42%, rgba(255,255,255,0) 100%)'
                    : isLight
                      ? 'linear-gradient(180deg, rgba(255,255,255,0.82) 0%, rgba(255,255,255,0.22) 46%, rgba(255,255,255,0) 100%)'
                      : 'linear-gradient(180deg, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0.07) 46%, rgba(255,255,255,0) 100%)',
              }}
            />
          )}

          {/* Layer 6: Inner bottom caustic light concentration (signature phone Liquid Glass depth!) */}
          {meta.usesCaustic && (
            <div
              className="absolute inset-x-0 bottom-0 h-[38%]"
              style={{
                background:
                  material === 'liquid-prism'
                    ? isLight
                      ? 'radial-gradient(85% 90% at 24% 100%, rgba(56,189,248,0.28), transparent 65%), radial-gradient(85% 90% at 76% 100%, rgba(244,114,182,0.26), transparent 65%)'
                      : 'radial-gradient(85% 90% at 24% 100%, rgba(56,189,248,0.26), transparent 65%), radial-gradient(85% 90% at 76% 100%, rgba(232,121,249,0.24), transparent 65%)'
                    : material === 'liquid-mercury'
                      ? isLight
                        ? 'radial-gradient(95% 90% at 50% 100%, rgba(255,255,255,0.68), transparent 70%)'
                        : 'radial-gradient(95% 90% at 50% 100%, rgba(226,232,240,0.24), transparent 70%)'
                      : isLight
                        ? 'radial-gradient(92% 90% at 50% 100%, rgba(255,255,255,0.58), transparent 68%)'
                        : 'radial-gradient(92% 90% at 50% 100%, rgba(186,230,253,0.18), transparent 68%)',
              }}
            />
          )}

          {/* Layer 7: 45-deg masked Fresnel double specular rim */}
          {meta.usesFresnelRim && (
            <div className={`pointer-events-none absolute inset-0 ${roundedClass} ${fresnelClass}`} />
          )}

          {/* Layer 8: Pure-GPU compositor cursor sheen (fixed 520x520 moved via translate3d -> 0 Paint!) */}
          <div
            ref={glowRef}
            className="pointer-events-none absolute top-0 left-0 w-[520px] h-[520px] transition-opacity duration-200"
            style={{
              opacity: 0,
              willChange: 'transform, opacity',
              background: isLight
                ? 'radial-gradient(circle, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0) 64%)'
                : 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 64%)',
            }}
          />
        </div>

        {/* Foreground content */}
        <div
          className={`relative z-10 ${contentClassName}`}
          style={
            needsTextLegibilityShadow
              ? {
                  textShadow: isLight
                    ? '0 1px 2px rgba(255,255,255,0.72)'
                    : '0 1px 3px rgba(0,0,0,0.62)',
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
