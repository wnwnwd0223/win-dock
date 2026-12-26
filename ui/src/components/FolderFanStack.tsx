import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { LayoutGrid, Plus, Wand2, X } from 'lucide-react'
import type { DockAppItem, DockEntry, DrawerAnimation, GroupColor, MotionFeel, PerformanceTier, ResolvedColorMode } from '../types/dock'
import { getDrawerAnimationMeta } from '../theme/designTokens'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'
import { AppIconFallback, uiTone, useFileDropTarget } from './glassShared'

gsap.registerPlugin(useGSAP)
const MAX_FAN_ITEMS = 8

interface FolderFanStackProps {
  group: DockEntry
  apps: DockAppItem[]
  anchorCenterX: number
  resolvedMode: ResolvedColorMode
  motionFeel: MotionFeel
  drawerAnimation: DrawerAnimation
  performanceTier?: PerformanceTier
  drawerRef: React.RefObject<HTMLDivElement | null>
  animBtnRef: React.RefObject<HTMLButtonElement | null>
  isPresent: boolean
  safeToRemove?: (() => void) | null
  onSyncRects: () => void
  onClose: () => void
  onLaunchApp: (app: DockAppItem) => void
  onAppContextMenu: (e: React.MouseEvent, groupId: string, app: DockAppItem) => void
  onSwitchToGrid: () => void
  onOpenAnimMenu: (btn: HTMLElement) => void
  onDropFiles: (files: FileList, groupId: string) => void
}

export const FolderFanStack: React.FC<FolderFanStackProps> = ({
  group, apps, anchorCenterX, resolvedMode, motionFeel, drawerAnimation, performanceTier = 'normal',
  drawerRef, animBtnRef, isPresent, safeToRemove, onSyncRects, onClose, onLaunchApp,
  onAppContextMenu, onSwitchToGrid, onOpenAnimMenu, onDropFiles,
}) => {
  const isLight = resolvedMode === 'light'
  const tone = uiTone(isLight)
  const degraded = performanceTier !== 'normal'
  const animMeta = getDrawerAnimationMeta(drawerAnimation)
  const palette = GROUP_COLOR_MAP[(group.groupColor as GroupColor) in GROUP_COLOR_MAP ? (group.groupColor as GroupColor) : 'amber']

  const scopeRef = useRef<HTMLDivElement | null>(null)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const { dragOver, dropProps } = useFileDropTarget(true, (files) => onDropFiles(files, group.id))
  const [vpSize, setVpSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))

  useLayoutEffect(() => {
    const onResize = () => setVpSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const visibleApps = apps.slice(0, MAX_FAN_ITEMS)
  const overflowCount = Math.max(0, apps.length - MAX_FAN_ITEMS)
  const totalSlots = visibleApps.length + (overflowCount > 0 ? 1 : 0)
  const leanLeft = anchorCenterX > vpSize.w * 0.62
  const dir = leanLeft ? -1 : 1
  const controlBarH = 44
  const stepY = Math.min(58, Math.max(44, Math.floor((Math.max(240, vpSize.h - 190) - controlBarH - 36) / Math.max(totalSlots, 1))))
  const maxIdx = Math.max(0, totalSlots - 1)
  const maxArcSwing = Math.round(maxIdx * maxIdx * 2.4 + maxIdx * 4.2)
  const boxW = Math.min(vpSize.w - 24, Math.max(276, 54 + 168 + maxArcSwing + 40))
  const boxH = Math.round(controlBarH + totalSlots * stepY + 34)
  const desiredLeft = leanLeft ? anchorCenterX - (boxW - 47) : anchorCenterX - 47
  const boxLeft = Math.max(12, Math.min(vpSize.w - boxW - 12, Math.round(desiredLeft)))
  const baseAnchorX = Math.max(47, Math.min(boxW - 47, anchorCenterX - boxLeft))

  useLayoutEffect(() => {
    onSyncRects()
    const raf = requestAnimationFrame(onSyncRects)
    return () => cancelAnimationFrame(raf)
  }, [onSyncRects, boxW, boxH, boxLeft, totalSlots])

  const getSlotGeometry = (i: number) => ({
    arcX: dir * (i * i * 2.4 + i * 4.2),
    bottomY: controlBarH + 16 + i * stepY,
    rotate: dir * (i * 2.1),
  })

  useGSAP(
    () => {
      const container = scopeRef.current
      if (!container) return
      const slots = container.querySelectorAll<HTMLElement>('[data-fan-slot]')
      if (degraded) {
        slots.forEach((s) => gsap.set(s, { opacity: 1, x: Number(s.dataset.arcX ?? '0'), y: 0, scale: 1, rotation: Number(s.dataset.rot ?? '0') }))
        gsap.fromTo(container, { opacity: 0 }, { opacity: 1, duration: 0.1, ease: 'power1.out' })
        return
      }
      const enterDur = motionFeel === 'crisp' ? 0.24 : motionFeel === 'bouncy' ? 0.42 : 0.34
      const enterEase = motionFeel === 'bouncy' ? 'back.out(1.6)' : 'back.out(1.2)'
      slots.forEach((slotEl) => {
        const idx = Number(slotEl.dataset.fanIndex ?? '0')
        gsap.fromTo(
          slotEl,
          { opacity: 0, x: 0, y: Number(slotEl.dataset.bottomY ?? '40') - 14, scale: 0.28, rotation: 0 },
          { opacity: 1, x: Number(slotEl.dataset.arcX ?? '0'), y: 0, scale: 1, rotation: Number(slotEl.dataset.rot ?? '0'), duration: enterDur, delay: Math.min(idx * 0.024, 0.18), ease: enterEase }
        )
      })
      const bar = container.querySelector<HTMLElement>('[data-fan-bar]')
      if (bar) gsap.fromTo(bar, { opacity: 0, y: 12, scale: 0.88 }, { opacity: 1, y: 0, scale: 1, duration: 0.24, ease: 'power3.out' })
    },
    { scope: scopeRef, dependencies: [group.id, visibleApps.length, leanLeft, degraded] }
  )

  useEffect(() => {
    if (isPresent) return
    const container = scopeRef.current
    if (!container) { safeToRemove?.(); return }
    if (degraded) {
      const tw = gsap.to(container, { opacity: 0, duration: 0.08, onComplete: () => safeToRemove?.() })
      return () => { tw.kill() }
    }
    const tl = gsap.timeline({ onComplete: () => safeToRemove?.() })
    container.querySelectorAll<HTMLElement>('[data-fan-slot]').forEach((slotEl) => {
      const idx = Number(slotEl.dataset.fanIndex ?? '0')
      tl.to(slotEl, { opacity: 0, x: 0, y: Number(slotEl.dataset.bottomY ?? '40') - 16, scale: 0.25, rotation: 0, duration: 0.15, ease: 'power2.in' }, Math.min((totalSlots - 1 - idx) * 0.012, 0.08))
    })
    const bar = container.querySelector<HTMLElement>('[data-fan-bar]')
    if (bar) tl.to(bar, { opacity: 0, y: 8, scale: 0.9, duration: 0.12, ease: 'power2.in' }, 0)
    return () => { tl.kill() }
  }, [isPresent, safeToRemove, totalSlots, degraded])

  const posStyle = (bottomY: number): React.CSSProperties => ({
    position: 'absolute', bottom: bottomY,
    left: leanLeft ? undefined : baseAnchorX - 25,
    right: leanLeft ? boxW - baseAnchorX - 25 : undefined,
    willChange: 'transform, opacity',
  })

  return (
    <div
      ref={(node) => { scopeRef.current = node; if (drawerRef) drawerRef.current = node }}
      style={{ width: boxW, height: boxH, marginLeft: boxLeft }}
      className="pointer-events-auto relative select-none"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      {...dropProps}
    >
      {visibleApps.map((app, i) => {
        const { arcX, bottomY, rotate } = getSlotGeometry(i)
        const isHovered = hoveredIdx === i
        return (
          <div
            key={app.id}
            data-fan-slot data-fan-index={i} data-arc-x={arcX} data-bottom-y={bottomY} data-rot={rotate}
            style={{ ...posStyle(bottomY), transformOrigin: leanLeft ? 'right center' : 'left center', zIndex: isHovered ? 30 : 10 + i }}
          >
            <button
              type="button"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx((prev) => (prev === i ? null : prev))}
              onClick={(e) => { e.stopPropagation(); onLaunchApp(app) }}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onAppContextMenu(e, group.id, app) }}
              title={`${app.name}\n${app.path}`}
              style={{ transform: isHovered ? `translate3d(${dir * 8}px, 0, 0) scale(1.07)` : undefined }}
              className={`group flex items-center gap-2.5 cursor-pointer focus:outline-none transition-transform duration-150 active:scale-95 ${leanLeft ? 'flex-row-reverse' : 'flex-row'}`}
            >
              <div className="relative w-[48px] h-[48px] shrink-0 flex items-center justify-center">
                {isHovered && !degraded && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-1 rounded-full blur-md opacity-70" style={{ background: palette.glow }} />
                )}
                <AppIconFallback
                  iconUrl={app.iconUrl}
                  alt={app.name}
                  imgClassName="relative z-10 w-full h-full object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.46)]"
                  iconClassName={`relative z-10 w-7 h-7 drop-shadow-md ${tone.text}`}
                />
              </div>
              <span className={`max-w-[162px] truncate px-3 py-1.5 rounded-full text-[12px] font-medium border transition-colors duration-150 ${
                isLight
                  ? isHovered ? 'bg-white/96 border-sky-400/75 text-slate-900 shadow-[0_6px_16px_rgba(15,23,42,0.16)]' : 'bg-white/90 border-white/95 text-slate-800 shadow-[0_4px_12px_rgba(15,23,42,0.12)]'
                  : isHovered ? 'bg-slate-900/95 border-white/42 text-white shadow-[0_8px_20px_rgba(0,0,0,0.45)]' : 'bg-slate-950/86 border-white/20 text-white/92 shadow-[0_5px_14px_rgba(0,0,0,0.35)]'
              }`}>
                {app.name}
              </span>
            </button>
          </div>
        )
      })}

      {overflowCount > 0 && (() => {
        const idx = visibleApps.length
        const { arcX, bottomY, rotate } = getSlotGeometry(idx)
        return (
          <button
            key="fan-overflow-more"
            data-fan-slot data-fan-index={idx} data-arc-x={arcX} data-bottom-y={bottomY} data-rot={rotate}
            type="button"
            onClick={(e) => { e.stopPropagation(); onSwitchToGrid() }}
            style={{ ...posStyle(bottomY), zIndex: 25 }}
            className={`flex items-center gap-2 cursor-pointer focus:outline-none hover:scale-105 active:scale-95 transition-transform duration-150 ${leanLeft ? 'flex-row-reverse' : 'flex-row'}`}
          >
            <div className={`w-[44px] h-[44px] rounded-[14px] flex items-center justify-center border font-semibold text-[12px] ${
              isLight ? 'bg-sky-500/18 border-sky-500/45 text-sky-700 shadow-md' : 'bg-sky-500/24 border-sky-400/45 text-sky-200 shadow-lg'
            }`}>
              +{overflowCount}
            </div>
            <span className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium border ${
              isLight ? 'bg-white/92 border-white/95 text-slate-700 shadow-md' : 'bg-slate-900/90 border-white/22 text-white/90 shadow-lg'
            }`}>
              展开全部 ({apps.length})
            </span>
          </button>
        )
      })()}

      <div
        data-fan-bar
        style={{ position: 'absolute', bottom: 2, left: Math.max(4, Math.min(boxW - 252, baseAnchorX - 124)), willChange: 'transform, opacity' }}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border shadow-xl ${
          isLight ? 'bg-white/94 border-white/95 text-slate-800 shadow-[0_8px_24px_rgba(15,23,42,0.16)]' : 'bg-slate-950/90 border-white/22 text-white/92 shadow-[0_10px_28px_rgba(0,0,0,0.48)]'
        }`}
      >
        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: palette.dot, boxShadow: `0 0 8px ${palette.glow}` }} />
        <span className="text-[12px] font-semibold max-w-[74px] truncate">{group.name}</span>
        <span className={`h-3.5 w-[1px] mx-0.5 ${tone.divider}`} />
        <button type="button" onClick={(e) => { e.stopPropagation(); onSwitchToGrid() }} title="切换为网格抽屉（可拖拽排序、改名、添加）"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${tone.btn}`}>
          <LayoutGrid className="w-3 h-3" /><span>网格</span>
        </button>
        <button ref={animBtnRef} type="button" onClick={(e) => { e.stopPropagation(); onOpenAnimMenu(e.currentTarget) }} title="切换展开动效对比"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
            isLight ? 'bg-sky-500/14 hover:bg-sky-500/24 text-sky-700' : 'bg-sky-500/22 hover:bg-sky-500/34 text-sky-200'
          }`}>
          <Wand2 className="w-3 h-3" /><span>{animMeta.shortName}</span>
        </button>
        <button type="button" onClick={(e) => { e.stopPropagation(); onClose() }} title="收起折扇"
          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${tone.btnSubtle}`}>
          <X className="w-3 h-3" />
        </button>
      </div>

      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-40 rounded-3xl bg-sky-500/16 border-2 border-dashed border-sky-400/80 flex items-center justify-center">
          <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-950/82 text-white text-[12px] font-medium shadow-xl">
            <Plus className="w-3.5 h-3.5 text-sky-400" />
            <span>松开添加到「{group.name}」</span>
          </div>
        </div>
      )}
    </div>
  )
}
