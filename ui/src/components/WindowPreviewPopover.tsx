import React, { useEffect, useLayoutEffect, useState } from 'react'
import { motion } from 'motion/react'
import { AppWindow, Minus, Plus, X } from 'lucide-react'
import type {
  AppWindowInfo,
  BackdropMode,
  CornerStyle,
  GlassMaterial,
  MotionFeel,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel, getPointerStyle } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

export interface WindowPreviewHeader {
  id: string
  name: string
  iconUrl: string
  path: string
  appKey?: string
  isRecent?: boolean
}

interface WindowPreviewPopoverProps {
  entry: WindowPreviewHeader
  anchorCenterX: number
  windows: AppWindowInfo[]
  loading: boolean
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
  layoutKey?: string | number
  popoverRef: React.RefObject<HTMLDivElement | null>
  onMouseEnter: () => void
  onMouseLeave: () => void
  onSyncRects: () => void
  onSelectWindow: (win: AppWindowInfo) => void
  onMinimizeWindow: (win: AppWindowInfo) => void
  onCloseWindow: (win: AppWindowInfo) => void
  onPeekWindow?: (win: AppWindowInfo) => void
  onEndPeek?: (immediate?: boolean) => void
  onNewWindow: () => void
}

export const WindowPreviewPopover: React.FC<WindowPreviewPopoverProps> = ({
  entry,
  anchorCenterX,
  windows,
  loading,
  material,
  resolvedMode,
  backdropUrl,
  backdropMode,
  viewport,
  glassOpacity,
  blurStrength,
  refractionStrength,
  dispersionStrength,
  specularIntensity,
  saturationBoost,
  cornerStyle,
  motionFeel,
  layoutKey,
  popoverRef,
  onMouseEnter,
  onMouseLeave,
  onSyncRects,
  onSelectWindow,
  onMinimizeWindow,
  onCloseWindow,
  onPeekWindow,
  onEndPeek,
  onNewWindow,
}) => {
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(motionFeel)
  const roundedClass = getCornerRadiusClass(cornerStyle, 'drawer')
  const pointerStyle = getPointerStyle(material, resolvedMode, glassOpacity)

  const count = Math.max(1, windows.length)
  const cardW = 196
  const estWidth = Math.min(window.innerWidth - 24, Math.max(248, count * (cardW + 10) + 28))

  const computeLeft = (w: number) =>
    Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(anchorCenterX - w / 2)))

  const [bounds, setBounds] = useState<{ left: number; width: number }>({
    left: computeLeft(estWidth),
    width: estWidth,
  })

  useLayoutEffect(() => {
    const el = popoverRef.current
    if (!el) return
    const update = () => {
      const w = el.offsetWidth || estWidth
      if (w > 10) {
        const left = Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(anchorCenterX - w / 2)))
        setBounds((prev) =>
          Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - w) < 0.5
            ? prev
            : { left, width: w }
        )
      }
      onSyncRects()
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [popoverRef, anchorCenterX, estWidth, windows.length, onSyncRects])

  const pointerLeft = Math.max(28, Math.min(bounds.width - 28, anchorCenterX - bounds.left))

  useEffect(() => {
    return () => {
      onEndPeek?.(true)
    }
  }, [onEndPeek])

  return (
    <div className="w-full flex justify-start pointer-events-none">
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.95 }}
        animate={{
          opacity: 1,
          y: 0,
          scale: 1,
          transition: {
            type: 'spring',
            stiffness: feel.spring.stiffness * 1.1,
            damping: feel.spring.damping,
            mass: 0.68,
          },
        }}
        exit={{ opacity: 0, y: 8, scale: 0.96, transition: { duration: 0.11, ease: [0.32, 0.72, 0, 1] } }}
        onMouseEnter={onMouseEnter}
        onMouseLeave={() => {
          onEndPeek?.(false)
          onMouseLeave()
        }}
        style={{
          marginLeft: bounds.left,
          transformOrigin: `${pointerLeft}px bottom`,
          willChange: 'transform, opacity',
        }}
        className="pointer-events-auto relative max-w-[calc(100vw-24px)]"
      >
        <LiquidGlassSurface
          surfaceRef={popoverRef}
          material={material}
          resolvedMode={resolvedMode}
          backdropUrl={backdropUrl}
          backdropMode={backdropMode}
          viewport={viewport}
          opacity={Math.max(0.46, glassOpacity)}
          blurStrength={blurStrength}
          refractionStrength={refractionStrength}
          dispersionStrength={dispersionStrength}
          specularIntensity={specularIntensity}
          saturationBoost={saturationBoost}
          roundedClass={roundedClass}
          layoutKey={`${layoutKey ?? ''}-${Math.round(bounds.left)}-${entry.id}`}
          disableSvgRefract
          onBoundsChange={onSyncRects}
          contentClassName="px-3.5 pt-2.5 pb-3"
        >
          {/* Compact Header */}
          <div className="flex items-center justify-between gap-4 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              {entry.iconUrl ? (
                <img src={entry.iconUrl} alt="" draggable={false} className="w-4 h-4 object-contain shrink-0" />
              ) : (
                <AppWindow className="w-4 h-4 shrink-0 opacity-80" />
              )}
              <span className={`text-[12.5px] font-semibold truncate ${isLight ? 'text-slate-800' : 'text-white/95'}`}>
                {entry.name}
              </span>
              <span
                className={`text-[10.5px] px-1.5 py-[1px] rounded-full shrink-0 ${
                  isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/12 text-white/70'
                }`}
              >
                {windows.length} 个窗口
              </span>
            </div>

            {entry.path && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onNewWindow()
                }}
                title="新建一个窗口"
                className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors shrink-0 ${
                  isLight
                    ? 'bg-slate-900/7 hover:bg-slate-900/14 text-slate-700'
                    : 'bg-white/10 hover:bg-white/20 text-white/85'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>新窗口</span>
              </button>
            )}
          </div>

          {/* Horizontal Live Window Preview Cards */}
          {loading && windows.length === 0 ? (
            <div className={`py-6 px-8 text-[12px] text-center ${isLight ? 'text-slate-500' : 'text-white/60'}`}>
              正在获取窗口预览...
            </div>
          ) : (
            <div className="flex items-stretch gap-2.5 overflow-x-auto glass-scroll pb-0.5 max-w-[calc(100vw-60px)]">
              {windows.map((win) => (
                <div
                  key={win.hwnd}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    onEndPeek?.(true)
                    onSelectWindow(win)
                  }}
                  onMouseEnter={() => {
                    onPeekWindow?.(win)
                  }}
                  onMouseLeave={() => {
                    onEndPeek?.(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelectWindow(win)
                    }
                  }}
                  title={`${win.title}\n${
                    entry.isRecent
                      ? win.isMinimized
                        ? '点击恢复并打开此窗口'
                        : '点击切换到此窗口'
                      : win.isForeground
                        ? '点击收起（最小化）'
                        : '点击切换到此窗口'
                  }`}
                  className={`group relative flex flex-col w-[196px] shrink-0 rounded-2xl p-1.5 border cursor-pointer transition-all duration-150 ${
                    win.isForeground
                      ? isLight
                        ? 'bg-sky-500/14 border-sky-500/55 shadow-[0_6px_16px_rgba(14,165,233,0.16)]'
                        : 'bg-sky-400/16 border-sky-400/55 shadow-[0_8px_20px_rgba(14,165,233,0.22)]'
                      : isLight
                        ? 'bg-white/55 hover:bg-white/82 border-slate-900/10 hover:border-sky-400/55'
                        : 'bg-white/7 hover:bg-white/14 border-white/12 hover:border-white/30'
                  }`}
                >
                  {/* Card Title Bar + Quick Minimize / Close */}
                  <div className="flex items-center justify-between gap-1.5 px-1 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          win.isForeground
                            ? 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)]'
                            : win.isMinimized
                              ? isLight
                                ? 'bg-slate-400/60'
                                : 'bg-white/30'
                              : isLight
                                ? 'bg-emerald-500/80'
                                : 'bg-emerald-400/80'
                        }`}
                      />
                      <span
                        className={`text-[11.5px] font-medium truncate ${
                          isLight ? 'text-slate-800' : 'text-white/92'
                        }`}
                      >
                        {win.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      {!win.isMinimized && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onMinimizeWindow(win)
                          }}
                          title="最小化此窗口"
                          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                            isLight
                              ? 'hover:bg-slate-900/12 text-slate-600'
                              : 'hover:bg-white/18 text-white/80'
                          }`}
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onCloseWindow(win)
                        }}
                        title="关闭此窗口"
                        className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                          isLight
                            ? 'hover:bg-rose-500/20 hover:text-rose-600 text-slate-600'
                            : 'hover:bg-rose-500/35 hover:text-rose-200 text-white/80'
                        }`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* 16:10 Live Window Thumbnail */}
                  <div
                    className={`relative w-full h-[112px] rounded-xl overflow-hidden flex items-center justify-center border ${
                      isLight
                        ? 'bg-slate-900/6 border-slate-900/8'
                        : 'bg-black/35 border-white/10'
                    }`}
                  >
                    {win.thumbnailDataUrl ? (
                      <img
                        src={win.thumbnailDataUrl}
                        alt={win.title}
                        draggable={false}
                        className={`w-full h-full object-cover object-top ${win.isMinimized ? 'opacity-75' : ''}`}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1.5 opacity-75">
                        {entry.iconUrl ? (
                          <img src={entry.iconUrl} alt="" draggable={false} className="w-9 h-9 object-contain" />
                        ) : (
                          <AppWindow className="w-8 h-8" />
                        )}
                        <span className={`text-[10.5px] ${isLight ? 'text-slate-600' : 'text-white/65'}`}>
                          {win.isMinimized ? '已最小化 · 点击恢复' : '点击切换'}
                        </span>
                      </div>
                    )}

                    {/* Subtle state pill in bottom-right */}
                    {win.isForeground ? (
                      <span className="pointer-events-none absolute right-1.5 bottom-1.5 px-1.5 py-[1px] rounded-md text-[9.5px] font-medium bg-sky-500/90 text-white shadow-xs">
                        {entry.isRecent ? '当前窗口' : '当前 · 点它收起'}
                      </span>
                    ) : win.isMinimized && win.thumbnailDataUrl ? (
                      <span className="pointer-events-none absolute right-1.5 bottom-1.5 px-1.5 py-[1px] rounded-md text-[9.5px] font-medium bg-slate-900/78 text-white/90 shadow-xs">
                        已最小化 · 点击恢复
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </LiquidGlassSurface>

        {/* Pointer Arrow aligned to hovered Dock icon + invisible bottom hover bridge down to Dock */}
        <div
          style={{ transform: `translate3d(${Math.round(pointerLeft - 10)}px, 0, 0)` }}
          className="pointer-events-none relative h-[10px] w-[20px] -mt-[0.5px]"
        >
          <svg width="20" height="10" viewBox="0 0 20 10" className="block overflow-visible">
            <polygon points="0,0 20,0 10,9.5" fill={pointerStyle.background} />
            <polyline
              points="0.8,0.2 10,9.2 19.2,0.2"
              fill="none"
              stroke={pointerStyle.edgeStroke}
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div
          aria-hidden="true"
          className="absolute left-0 right-0 -bottom-4 h-6 pointer-events-auto"
        />
      </motion.div>
    </div>
  )
}
