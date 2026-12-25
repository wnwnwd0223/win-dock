import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BackdropMode, GlassTheme, ViewportMetrics } from '../types/dock'

interface LiquidGlassSurfaceProps {
  theme: GlassTheme
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  opacity?: number
  className?: string
  contentClassName?: string
  roundedClass?: string
  children: React.ReactNode
  /** Optional external ref to inspect bounding box */
  surfaceRef?: React.RefObject<HTMLDivElement | null>
  /** Set true if content overflows (like dock icons scaling upward) */
  allowOverflow?: boolean
}

/**
 * Global SVG filters for Apple-style Liquid Glass optical refraction & micro-noise.
 * Mount once at app root.
 */
export const LiquidGlassFilterDefs: React.FC = () => (
  <svg
    aria-hidden="true"
    style={{ position: 'fixed', width: 0, height: 0, pointerEvents: 'none' }}
  >
    <defs>
      <filter id="liquid-glass-refract" x="-8%" y="-8%" width="116%" height="116%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.012 0.022"
          numOctaves="2"
          seed="7"
          result="noise"
        />
        <feGaussianBlur in="noise" stdDeviation="2.5" result="smoothNoise" />
        <feDisplacementMap
          in="SourceGraphic"
          in2="smoothNoise"
          scale="14"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </defs>
  </svg>
)

export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = ({
  theme,
  backdropUrl,
  backdropMode,
  viewport,
  opacity = 0.72,
  className = '',
  contentClassName = '',
  roundedClass = 'rounded-[26px]',
  children,
  surfaceRef,
  allowOverflow = false,
}) => {
  const internalRef = useRef<HTMLDivElement | null>(null)
  const containerRef = surfaceRef ?? internalRef
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const [mousePos, setMousePos] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  })

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return

    const update = () => {
      const r = el.getBoundingClientRect()
      setRect((prev) => {
        if (
          prev &&
          Math.abs(prev.left - r.left) < 0.5 &&
          Math.abs(prev.top - r.top) < 0.5 &&
          Math.abs(prev.width - r.width) < 0.5 &&
          Math.abs(prev.height - r.height) < 0.5
        ) {
          return prev
        }
        return { left: r.left, top: r.top, width: r.width, height: r.height }
      })
    }

    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    const raf = requestAnimationFrame(update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
      cancelAnimationFrame(raf)
    }
  }, [containerRef, viewport, backdropUrl])

  // Also refresh rect gently when layout shifts
  useEffect(() => {
    const id = window.setTimeout(() => {
      const el = containerRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setRect({ left: r.left, top: r.top, width: r.width, height: r.height })
    }, 80)
    return () => window.clearTimeout(id)
  }, [containerRef, children])

  const isLight = theme === 'liquid-light'
  const isLiquid = theme === 'liquid-dark' || theme === 'liquid-light'

  // Calculate exact pixel-aligned desktop wallpaper/live backdrop coordinates
  let bgStyle: React.CSSProperties | undefined
  if (backdropUrl && viewport && rect) {
    if (backdropMode === 'live') {
      // Live capture covers the exact window rectangle
      bgStyle = {
        backgroundImage: `url("${backdropUrl}")`,
        backgroundSize: `${viewport.winWidth}px ${viewport.winHeight}px`,
        backgroundPosition: `${-rect.left}px ${-rect.top}px`,
        backgroundRepeat: 'no-repeat',
      }
    } else {
      // Wallpaper covers the entire primary monitor
      const absX = viewport.winLeft + rect.left
      const absY = viewport.winTop + rect.top
      bgStyle = {
        backgroundImage: `url("${backdropUrl}")`,
        backgroundSize: `${viewport.screenWidth}px ${viewport.screenHeight}px`,
        backgroundPosition: `${-absX}px ${-absY}px`,
        backgroundRepeat: 'no-repeat',
      }
    }
  }

  const tintAlpha = Math.max(0.18, Math.min(0.88, opacity))
  const tintBackground =
    theme === 'liquid-light'
      ? `linear-gradient(155deg, rgba(255,255,255,${Math.min(0.76, tintAlpha * 0.85)}) 0%, rgba(235,244,255,${Math.min(0.58, tintAlpha * 0.65)}) 52%, rgba(255,255,255,${Math.min(0.66, tintAlpha * 0.72)}) 100%)`
      : theme === 'liquid-dark'
        ? `linear-gradient(155deg, rgba(32,38,54,${tintAlpha * 0.74}) 0%, rgba(16,20,30,${tintAlpha * 0.82}) 55%, rgba(28,34,48,${tintAlpha * 0.72}) 100%)`
        : `linear-gradient(180deg, rgba(26,28,34,${Math.min(0.9, tintAlpha * 0.96)}) 0%, rgba(18,20,24,${Math.min(0.94, tintAlpha * 1.02)}) 100%)`

  const rimClass =
    theme === 'liquid-light'
      ? 'liquid-rim-light'
      : theme === 'liquid-dark'
        ? 'liquid-rim-dark'
        : 'acrylic-rim-dark'

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = containerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setMousePos({ x: e.clientX - r.left, y: e.clientY - r.top, active: true })
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setMousePos((p) => ({ ...p, active: false }))}
      className={`relative ${roundedClass} ${rimClass} ${className}`}
      style={{ overflow: allowOverflow ? 'visible' : 'hidden' }}
    >
      {/* Clipped glass visual stack so backdrop blur & refraction stay crisp inside radius */}
      <div className={`pointer-events-none absolute inset-0 overflow-hidden ${roundedClass}`}>
        {/* Layer 1: Aligned real desktop wallpaper / live screen capture with optical refraction + blur */}
        {bgStyle && (
          <div
            className="absolute -inset-6"
            style={{
              ...bgStyle,
              backgroundPosition:
                bgStyle.backgroundPosition && rect && viewport
                  ? backdropMode === 'live'
                    ? `${-rect.left + 24}px ${-rect.top + 24}px`
                    : `${-(viewport.winLeft + rect.left) + 24}px ${-(viewport.winTop + rect.top) + 24}px`
                  : bgStyle.backgroundPosition,
              filter: isLiquid
                ? isLight
                  ? 'url(#liquid-glass-refract) blur(18px) saturate(180%) brightness(1.08)'
                  : 'url(#liquid-glass-refract) blur(20px) saturate(175%) brightness(0.92)'
                : 'blur(26px) saturate(135%) brightness(0.84)',
            }}
          />
        )}

        {/* Layer 2: Translucent glass tint + CSS backdrop fallback */}
        <div
          className="absolute inset-0"
          style={{
            background: tintBackground,
            backdropFilter: isLiquid ? 'blur(22px) saturate(180%)' : 'blur(28px) saturate(130%)',
            WebkitBackdropFilter: isLiquid ? 'blur(22px) saturate(180%)' : 'blur(28px) saturate(130%)',
          }}
        />

        {/* Layer 3: Liquid Glass top curved specular sheen */}
        {isLiquid && (
          <div
            className="absolute inset-x-0 top-0 h-[44%]"
            style={{
              background: isLight
                ? 'linear-gradient(180deg, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0.14) 58%, rgba(255,255,255,0) 100%)'
                : 'linear-gradient(180deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.04) 55%, rgba(255,255,255,0) 100%)',
            }}
          />
        )}

        {/* Layer 4: Subtle chromatic liquid edge glow */}
        {isLiquid && (
          <div
            className={`absolute inset-0 ${roundedClass}`}
            style={{
              background: isLight
                ? 'radial-gradient(120% 80% at 15% 0%, rgba(125,211,252,0.24), transparent 55%), radial-gradient(110% 80% at 88% 100%, rgba(196,181,253,0.22), transparent 55%)'
                : 'radial-gradient(120% 80% at 15% 0%, rgba(96,165,250,0.16), transparent 52%), radial-gradient(110% 80% at 88% 100%, rgba(167,139,250,0.14), transparent 55%)',
            }}
          />
        )}

        {/* Layer 5: Cursor-following specular highlight */}
        <div
          className="absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: mousePos.active ? 1 : 0,
            background: isLight
              ? `radial-gradient(240px circle at ${mousePos.x}px ${mousePos.y}px, rgba(255,255,255,0.52), transparent 68%)`
              : `radial-gradient(260px circle at ${mousePos.x}px ${mousePos.y}px, rgba(255,255,255,0.16), transparent 68%)`,
          }}
        />
      </div>

      {/* Actual foreground content */}
      <div className={`relative z-10 ${contentClassName}`}>{children}</div>
    </div>
  )
}
