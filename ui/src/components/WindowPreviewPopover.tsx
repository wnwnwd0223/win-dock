import React, { useEffect } from 'react'
import { motion } from 'motion/react'
import { Minus, Plus, X } from 'lucide-react'
import type { AppWindowInfo } from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import {
  AppIconFallback,
  GlassPointerArrow,
  type GlassSurfaceConfig,
  uiTone,
  useAnchoredBounds,
} from './glassShared'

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
  glass: GlassSurfaceConfig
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
  entry, anchorCenterX, windows, loading, glass, layoutKey, popoverRef,
  onMouseEnter, onMouseLeave, onSyncRects, onSelectWindow, onMinimizeWindow,
  onCloseWindow, onPeekWindow, onEndPeek, onNewWindow,
}) => {
  const isLight = glass.resolvedMode === 'light'
  const tone = uiTone(isLight)
  const feel = getMotionFeel(glass.motionFeel)
  const degraded = glass.performanceTier !== 'normal'

  const estWidth = Math.min(window.innerWidth - 24, Math.max(248, Math.max(1, windows.length) * 206 + 28))
  const { bounds, pointerLeft } = useAnchoredBounds(popoverRef, anchorCenterX, estWidth, onSyncRects, windows.length)

  useEffect(() => () => onEndPeek?.(true), [onEndPeek])

  return (
    <div className="w-full flex justify-start pointer-events-none">
      <motion.div
        initial={{ opacity: 0, y: degraded ? 4 : 10, scale: degraded ? 0.98 : 0.95 }}
        animate={{
          opacity: 1, y: 0, scale: 1,
          transition: degraded
            ? { duration: 0.08 }
            : { type: 'spring', stiffness: feel.spring.stiffness * 1.1, damping: feel.spring.damping, mass: 0.68 },
        }}
        exit={{ opacity: 0, y: degraded ? 4 : 8, scale: 0.96, transition: { duration: degraded ? 0.06 : 0.11, ease: [0.32, 0.72, 0, 1] } }}
        onMouseEnter={onMouseEnter}
        onMouseLeave={() => { onEndPeek?.(false); onMouseLeave() }}
        style={{ marginLeft: bounds.left, transformOrigin: `${pointerLeft}px bottom`, willChange: 'transform, opacity' }}
        className="pointer-events-auto relative max-w-[calc(100vw-24px)]"
      >
        <LiquidGlassSurface
          surfaceRef={popoverRef}
          material={glass.material}
          resolvedMode={glass.resolvedMode}
          backdropUrl={glass.backdropUrl}
          backdropMode={glass.backdropMode}
          viewport={glass.viewport}
          opacity={Math.max(0.46, glass.glassOpacity)}
          blurStrength={glass.blurStrength}
          refractionStrength={glass.refractionStrength}
          dispersionStrength={glass.dispersionStrength}
          specularIntensity={glass.specularIntensity}
          saturationBoost={glass.saturationBoost}
          performanceTier={glass.performanceTier}
          roundedClass={getCornerRadiusClass(glass.cornerStyle, 'drawer')}
          layoutKey={`${layoutKey ?? ''}-${Math.round(bounds.left)}-${entry.id}`}
          disableSvgRefract
          onBoundsChange={onSyncRects}
          contentClassName="px-3.5 pt-2.5 pb-3"
        >
          <div className="flex items-center justify-between gap-4 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <AppIconFallback iconUrl={entry.iconUrl} imgClassName="w-4 h-4 object-contain shrink-0" iconClassName="w-4 h-4 shrink-0 opacity-80" />
              <span className={`text-[12.5px] font-semibold truncate ${tone.text}`}>{entry.name}</span>
              <span className={`text-[10.5px] px-1.5 py-[1px] rounded-full shrink-0 ${tone.badge}`}>{windows.length} 个窗口</span>
            </div>
            {entry.path && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onNewWindow() }}
                title="新建一个窗口"
                className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors shrink-0 ${tone.btn}`}
              >
                <Plus className="w-3 h-3" />
                <span>新窗口</span>
              </button>
            )}
          </div>

          {loading && windows.length === 0 ? (
            <div className={`py-6 px-8 text-[12px] text-center ${tone.subtle}`}>正在获取窗口预览...</div>
          ) : (
            <div className="flex items-stretch gap-2.5 overflow-x-auto glass-scroll pb-0.5 max-w-[calc(100vw-60px)]">
              {windows.map((win) => (
                <div
                  key={win.hwnd}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); onEndPeek?.(true); onSelectWindow(win) }}
                  onMouseEnter={() => onPeekWindow?.(win)}
                  onMouseLeave={() => onEndPeek?.(false)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectWindow(win) } }}
                  title={`${win.title}\n${entry.isRecent ? (win.isMinimized ? '点击恢复并打开此窗口' : '点击切换到此窗口') : win.isForeground ? '点击收起（最小化）' : '点击切换到此窗口'}`}
                  className={`group relative flex flex-col w-[196px] shrink-0 rounded-2xl p-1.5 border cursor-pointer transition-all duration-150 ${
                    win.isForeground
                      ? isLight ? 'bg-sky-500/14 border-sky-500/55 shadow-[0_6px_16px_rgba(14,165,233,0.16)]' : 'bg-sky-400/16 border-sky-400/55 shadow-[0_8px_20px_rgba(14,165,233,0.22)]'
                      : isLight ? 'bg-white/55 hover:bg-white/82 border-slate-900/10 hover:border-sky-400/55' : 'bg-white/7 hover:bg-white/14 border-white/12 hover:border-white/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 px-1 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        win.isForeground ? 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)]'
                        : win.isMinimized ? (isLight ? 'bg-slate-400/60' : 'bg-white/30')
                        : 'bg-emerald-400/80'
                      }`} />
                      <span className={`text-[11.5px] font-medium truncate ${tone.text}`}>{win.title}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      {!win.isMinimized && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); onMinimizeWindow(win) }} title="最小化此窗口"
                          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${tone.btnSubtle}`}>
                          <Minus className="w-3 h-3" />
                        </button>
                      )}
                      <button type="button" onClick={(e) => { e.stopPropagation(); onCloseWindow(win) }} title="关闭此窗口"
                        className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                          isLight ? 'hover:bg-rose-500/20 hover:text-rose-600 text-slate-600' : 'hover:bg-rose-500/35 hover:text-rose-200 text-white/80'
                        }`}>
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className={`relative w-full h-[112px] rounded-xl overflow-hidden flex items-center justify-center border ${
                    isLight ? 'bg-slate-900/6 border-slate-900/8' : 'bg-black/35 border-white/10'
                  }`}>
                    {win.thumbnailDataUrl ? (
                      <img src={win.thumbnailDataUrl} alt={win.title} draggable={false}
                        className={`w-full h-full object-cover object-top ${win.isMinimized ? 'opacity-75' : ''}`} />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1.5 opacity-75">
                        <AppIconFallback iconUrl={entry.iconUrl} imgClassName="w-9 h-9 object-contain" iconClassName="w-8 h-8" />
                        <span className={`text-[10.5px] ${tone.muted}`}>{win.isMinimized ? '已最小化 · 点击恢复' : '点击切换'}</span>
                      </div>
                    )}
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

        <GlassPointerArrow pointerLeft={pointerLeft} material={glass.material} resolvedMode={glass.resolvedMode} opacity={glass.glassOpacity} />
        <div aria-hidden="true" className="absolute left-0 right-0 -bottom-4 h-6 pointer-events-auto" />
      </motion.div>
    </div>
  )
}
