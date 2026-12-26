import React, { useLayoutEffect, useState } from 'react'
import { motion } from 'motion/react'
import { AppWindow } from 'lucide-react'
import type {
  BackdropMode,
  CaptureRect,
  CornerStyle,
  GlassMaterial,
  MotionFeel,
  PerformanceTier,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel, getPointerStyle } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

/** Shared glass visual + viewport bundle passed to all glass overlays and surfaces. */
export interface GlassSurfaceConfig {
  material: GlassMaterial
  resolvedMode: ResolvedColorMode
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  glassOpacity: number
  blurStrength: number
  refractionStrength: number
  dispersionStrength: number
  specularIntensity: number
  saturationBoost: number
  cornerStyle: CornerStyle
  motionFeel: MotionFeel
  performanceTier: PerformanceTier
}

/** Shared light/dark Tailwind tone helpers to eliminate repeated ternary blocks. */
export const uiTone = (isLight: boolean) => ({
  text: isLight ? 'text-slate-800' : 'text-white/92',
  textStrong: isLight ? 'text-slate-900' : 'text-white',
  muted: isLight ? 'text-slate-600' : 'text-white/65',
  subtle: isLight ? 'text-slate-500' : 'text-white/55',
  border: isLight ? 'border-slate-900/10' : 'border-white/12',
  divider: isLight ? 'bg-slate-900/10' : 'bg-white/12',
  btn: isLight
    ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
    : 'bg-white/10 hover:bg-white/18 text-white/85',
  btnSubtle: isLight
    ? 'hover:bg-slate-900/10 text-slate-600'
    : 'hover:bg-white/15 text-white/75',
  input: isLight
    ? 'bg-white/65 border-slate-900/10 text-slate-800'
    : 'bg-white/8 border-white/14 text-white',
  card: isLight
    ? 'bg-white/55 hover:bg-white/80 border-slate-900/10'
    : 'bg-white/6 hover:bg-white/12 border-white/10',
  badge: isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/70',
})

/** Computes exact clamped source/dest crop rects for wallpaper or live DXGI backdrop canvases. */
export function computeBackdropCrop(
  r: { left: number; top: number; width: number; height: number },
  bleedPx: number,
  imgW: number,
  imgH: number,
  viewport: ViewportMetrics,
  backdropMode: BackdropMode,
  src: string | null,
  captureRect: CaptureRect | null
): { csx: number; csy: number; csw: number; csh: number; dx: number; dy: number; dw: number; dh: number } | null {
  const targetW = Math.max(2, Math.ceil(r.width + bleedPx * 2))
  const targetH = Math.max(2, Math.ceil(r.height + bleedPx * 2))
  const isLiveImg = Boolean(src && src.startsWith('https://glassdock.live/'))
  if (backdropMode === 'live' && isLiveImg && (!captureRect || captureRect.width <= 1 || captureRect.height <= 1)) {
    return null
  }

  let scaleX: number, scaleY: number, sx: number, sy: number
  if (backdropMode === 'live' && captureRect && captureRect.width > 1 && captureRect.height > 1) {
    const tol = 2
    if (
      r.left < captureRect.x - tol ||
      r.top < captureRect.y - tol ||
      r.left + r.width > captureRect.x + captureRect.width + tol ||
      r.top + r.height > captureRect.y + captureRect.height + tol
    ) {
      return null
    }
    scaleX = imgW / captureRect.width
    scaleY = imgH / captureRect.height
    sx = (r.left - bleedPx - captureRect.x) * scaleX
    sy = (r.top - bleedPx - captureRect.y) * scaleY
  } else {
    scaleX = imgW / Math.max(1, viewport.screenWidth)
    scaleY = imgH / Math.max(1, viewport.screenHeight)
    sx = (viewport.winLeft + r.left - bleedPx) * scaleX
    sy = (viewport.winTop + r.top - bleedPx) * scaleY
  }

  const sw = targetW * scaleX
  const sh = targetH * scaleY
  const csx = Math.max(0, Math.min(imgW - 1, sx))
  const csy = Math.max(0, Math.min(imgH - 1, sy))
  const csw = Math.max(1, Math.min(imgW - csx, sw - (csx - sx)))
  const csh = Math.max(1, Math.min(imgH - csy, sh - (csy - sy)))
  return {
    csx, csy, csw, csh,
    dx: (csx - sx) / Math.max(0.0001, scaleX),
    dy: (csy - sy) / Math.max(0.0001, scaleY),
    dw: csw / Math.max(0.0001, scaleX),
    dh: csh / Math.max(0.0001, scaleY),
  }
}

/** Measures an anchored floating surface (drawer / preview) and keeps it clamped inside viewport. */
export function useAnchoredBounds(
  elRef: React.RefObject<HTMLDivElement | null>,
  anchorCenterX: number,
  estWidth: number,
  onSyncRects?: () => void,
  extraDep?: unknown
) {
  const clampLeft = (w: number) =>
    Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(anchorCenterX - w / 2)))

  const [bounds, setBounds] = useState(() => ({ left: clampLeft(estWidth), width: estWidth }))

  useLayoutEffect(() => {
    const el = elRef.current
    if (!el) return
    const update = () => {
      const w = el.offsetWidth || estWidth
      if (w > 10) {
        const left = clampLeft(w)
        setBounds((prev) =>
          Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - w) < 0.5 ? prev : { left, width: w }
        )
      }
      onSyncRects?.()
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elRef, anchorCenterX, estWidth, onSyncRects, extraDep])

  const pointerLeft = Math.max(28, Math.min(bounds.width - 28, anchorCenterX - bounds.left))
  return { bounds, pointerLeft }
}

/** Shared file drag-and-drop state & handlers for GroupDrawer and FolderFanStack. */
export function useFileDropTarget(enabled: boolean, onDropFiles: (files: FileList) => void) {
  const [dragOver, setDragOver] = useState(false)
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!enabled || !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      setDragOver(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
    },
    onDrop: (e: React.DragEvent) => {
      setDragOver(false)
      if (!enabled || !e.dataTransfer.files?.length) return
      e.preventDefault()
      e.stopPropagation()
      onDropFiles(e.dataTransfer.files)
    },
  }
  return { dragOver, dropProps }
}

export const AppIconFallback: React.FC<{
  iconUrl?: string
  alt?: string
  imgClassName?: string
  iconClassName?: string
  fallbackIcon?: React.ReactNode
}> = ({ iconUrl, alt = '', imgClassName = 'w-7 h-7 object-contain shrink-0', iconClassName = 'w-6 h-6 opacity-75 shrink-0', fallbackIcon }) =>
  iconUrl ? (
    <img src={iconUrl} alt={alt} draggable={false} className={imgClassName} />
  ) : (
    <>{fallbackIcon ?? <AppWindow className={iconClassName} />}</>
  )

export const GlassPointerArrow: React.FC<{
  pointerLeft: number
  material: GlassMaterial
  resolvedMode: ResolvedColorMode
  opacity: number
  className?: string
}> = ({ pointerLeft, material, resolvedMode, opacity, className = '' }) => {
  const style = getPointerStyle(material, resolvedMode, opacity)
  return (
    <div
      style={{ transform: `translate3d(${Math.round(pointerLeft - 10)}px, 0, 0)` }}
      className={`pointer-events-none relative h-[10px] w-[20px] -mt-[0.5px] ${className}`}
    >
      <svg width="20" height="10" viewBox="0 0 20 10" className="block overflow-visible">
        <polygon points="0,0 20,0 10,9.5" fill={style.background} />
        <polyline points="0.8,0.2 10,9.2 19.2,0.2" fill="none" stroke={style.edgeStroke} strokeWidth="1.15" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

export const GlassOverlayPanel: React.FC<{
  glass: GlassSurfaceConfig
  overlayRef: React.RefObject<HTMLDivElement | null>
  layoutKey?: string | number
  onBoundsChange?: () => void
  widthClass: string
  contentClassName?: string
  children: React.ReactNode
}> = ({ glass, overlayRef, layoutKey, onBoundsChange, widthClass, contentClassName = 'p-4', children }) => {
  const feel = getMotionFeel(glass.motionFeel)
  const degraded = glass.performanceTier !== 'normal'
  return (
    <motion.div
      initial={{ opacity: 0, y: degraded ? 6 : 16, scale: degraded ? 0.98 : 0.95 }}
      animate={{
        opacity: 1, y: 0, scale: 1,
        transition: degraded ? { duration: 0.1, ease: 'easeOut' } : { type: 'spring', ...feel.spring },
      }}
      exit={{ opacity: 0, y: degraded ? 4 : 10, scale: 0.96, transition: degraded ? { duration: 0.08 } : feel.fastExit }}
      style={{ willChange: 'transform, opacity' }}
      className={`pointer-events-auto ${widthClass}`}
    >
      <LiquidGlassSurface
        surfaceRef={overlayRef}
        material={glass.material}
        resolvedMode={glass.resolvedMode}
        backdropUrl={glass.backdropUrl}
        backdropMode={glass.backdropMode}
        viewport={glass.viewport}
        opacity={glass.glassOpacity}
        blurStrength={glass.blurStrength}
        refractionStrength={glass.refractionStrength}
        dispersionStrength={glass.dispersionStrength}
        specularIntensity={glass.specularIntensity}
        saturationBoost={glass.saturationBoost}
        performanceTier={glass.performanceTier}
        roundedClass={getCornerRadiusClass(glass.cornerStyle, 'panel')}
        layoutKey={layoutKey}
        onBoundsChange={onBoundsChange}
        contentClassName={contentClassName}
      >
        {children}
      </LiquidGlassSurface>
    </motion.div>
  )
}
