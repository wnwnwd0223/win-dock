import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useSpring, useTransform, type MotionValue } from 'motion/react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AppWindow } from 'lucide-react'
import type {
  DockEntry, DockSettings, GroupColor, HoverEffect, MotionFeel, PerformanceTier, RecentRunningApp,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { hostBridge } from '../bridge/hostBridge'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GroupFolderIcon, GROUP_COLOR_MAP } from './GroupFolderIcon'
import { type GlassSurfaceConfig } from './glassShared'

function gaussianWaveWeight(distance: number, sigma: number): number {
  const d = distance / sigma
  const raw = Math.exp(-0.5 * d * d)
  return raw <= 0.015 ? 0 : (raw - 0.015) / 0.985
}

function computeWaveMetrics(baseSize: number, waveIntensity: number) {
  const intensity = Math.max(0.4, Math.min(1.6, waveIntensity / 100))
  return { maxScale: 1 + 0.62 * intensity, maxLift: 18 * intensity, waveSigma: Math.max(62, baseSize * 1.48) }
}

interface DockBarProps {
  items: DockEntry[]
  settings: DockSettings
  glass: GlassSurfaceConfig
  activeGroupId: string | null
  searchOpen: boolean
  hasOpenOverlay: boolean
  isDraggingDock: boolean
  runningApps: Record<string, number>
  recentApps: RecentRunningApp[]
  hiddenRecentCount?: number
  layoutKey?: string | number
  paused?: boolean
  onBoundsChange?: () => void
  dockRef: React.RefObject<HTMLDivElement | null>
  onItemClick: (entry: DockEntry, restingCenterX: number, shiftKey: boolean) => Promise<'activated' | 'minimized' | 'launched' | void> | void
  onItemContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onRecentAppClick: (app: RecentRunningApp, restingCenterX: number, shiftKey: boolean) => Promise<'activated' | 'minimized' | 'launched' | void> | void
  onRecentAppContextMenu: (e: React.MouseEvent, app: RecentRunningApp) => void
  onDividerContextMenu?: (e: React.MouseEvent) => void
  onDockContextMenu: (e: React.MouseEvent) => void
  onReorder: (activeId: string, overId: string) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  onDropFilesOnApp: (files: FileList, appEntry: DockEntry) => void
  onStartDockDrag: (e: React.PointerEvent) => void
  onResetDockPosition: () => void
  onAppHoverPreview?: (entry: DockEntry | null, centerX: number, runningCount: number) => void
  onRecentAppHoverPreview?: (app: RecentRunningApp | null, centerX: number) => void
  registerGroupCenter: (groupId: string, getCenterX: (() => number) | null) => void
}

interface SharedPhysicsArgs {
  slotKey: string
  index: number
  restingCentersRef: React.MutableRefObject<number[]>
  restingCentersMapRef: React.MutableRefObject<Map<string, { index: number; centerX: number }>>
  mouseX: MotionValue<number>
  baseSize: number
  waveIntensity: number
  hoverEffect: HoverEffect
  motionFeel: MotionFeel
  performanceTier: PerformanceTier
  isDragging: boolean
  isSortingDock: boolean
  isShelf: boolean
  isLight: boolean
  showReflection: boolean
}

function useDockItemPhysics(args: SharedPhysicsArgs) {
  const { slotKey, index, restingCentersRef, restingCentersMapRef, mouseX, baseSize, waveIntensity,
    hoverEffect, motionFeel, performanceTier, isDragging, isSortingDock, isShelf, isLight } = args
  const degraded = performanceTier !== 'normal'
  const effectiveHover: HoverEffect = degraded ? 'minimal-scale' : hoverEffect
  const isWave = effectiveHover === 'macos-wave'
  const feel = getMotionFeel(motionFeel)
  const { maxScale, maxLift, waveSigma } = computeWaveMetrics(baseSize, waveIntensity)

  const cachedTiltRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(null)
  const clickBounceY = useMotionValue(0)
  const clickAnimRef = useRef<{ stop: () => void } | null>(null)
  const [hovered, setHovered] = useState(false)
  const [jellySettled, setJellySettled] = useState(false)

  const rawTiltX = useMotionValue(0), rawTiltY = useMotionValue(0)
  const tiltX = useSpring(rawTiltX, { stiffness: 320, damping: 22, restDelta: 0.05, restSpeed: 0.1 })
  const tiltY = useSpring(rawTiltY, { stiffness: 320, damping: 22, restDelta: 0.05, restSpeed: 0.1 })

  useEffect(() => () => clickAnimRef.current?.stop(), [])

  const waveRef = useRef({ slotKey, index, isWave, isDragging, isSortingDock, maxScale, maxLift, waveSigma, baseSize })
  waveRef.current = { slotKey, index, isWave, isDragging, isSortingDock, maxScale, maxLift, waveSigma, baseSize }

  const rawScale = useTransform(mouseX, (mx) => {
    const s = waveRef.current
    if (!s.isWave || s.isDragging || s.isSortingDock || !Number.isFinite(mx)) return 1
    const c = restingCentersMapRef.current.get(s.slotKey)?.centerX ?? restingCentersRef.current[s.index]
    return c === undefined ? 1 : 1 + (s.maxScale - 1) * gaussianWaveWeight(mx - c, s.waveSigma)
  })
  const waveScale = useSpring(rawScale, feel.dockSpring)

  const rawLiftY = useTransform(mouseX, (mx) => {
    const s = waveRef.current
    if (!s.isWave || s.isDragging || s.isSortingDock || !Number.isFinite(mx)) return 0
    const c = restingCentersMapRef.current.get(s.slotKey)?.centerX ?? restingCentersRef.current[s.index]
    return c === undefined ? 0 : -s.maxLift * gaussianWaveWeight(mx - c, s.waveSigma)
  })
  const waveLiftY = useSpring(rawLiftY, { ...feel.dockSpring, restDelta: 0.15, restSpeed: 0.4 })

  const rawPushX = useTransform(mouseX, (mx) => {
    const s = waveRef.current
    if (!s.isWave || s.isDragging || s.isSortingDock || !Number.isFinite(mx)) return 0
    const centers = restingCentersRef.current
    const selfIdx = restingCentersMapRef.current.get(s.slotKey)?.index ?? s.index
    if (centers.length <= 1 || centers[selfIdx] === undefined) return 0
    const extraUnit = s.baseSize * (s.maxScale - 1)
    let leftSum = 0, rightSum = 0
    for (let j = 0; j < centers.length; j++) {
      if (j === selfIdx || centers[j] === undefined) continue
      const w = gaussianWaveWeight(mx - centers[j], s.waveSigma)
      if (w <= 0) continue
      if (j < selfIdx) leftSum += extraUnit * w
      else rightSum += extraUnit * w
    }
    return (leftSum - rightSum) * 0.52
  })
  const wavePushX = useSpring(rawPushX, { ...feel.dockSpring, restDelta: 0.15, restSpeed: 0.4 })

  const shadowScaleX = useTransform(waveLiftY, [0, -maxLift], [1, 1.42])
  const shadowOpacity = useTransform(waveLiftY, [0, -maxLift], [isLight ? 0.28 : 0.62, isLight ? 0.08 : 0.14])
  const reflectionShiftY = useTransform(waveLiftY, [0, -maxLift], [0, Math.round(maxLift * 0.34)])
  const reflectionOpacity = useTransform(waveLiftY, [0, -maxLift], [isShelf ? 0.52 : 0.36, isShelf ? 0.16 : 0.12])

  const triggerNudge = (direction: 'up' | 'down') => {
    if (performanceTier === 'minimal') return
    clickAnimRef.current?.stop()
    clickBounceY.set(0)
    clickAnimRef.current = animate(clickBounceY, [0, direction === 'up' ? -9.5 : 6.5, 0], {
      duration: direction === 'up' ? 0.27 : 0.24, times: [0, 0.4, 1], ease: [[0.22, 1, 0.36, 1], [0.4, 0, 0.2, 1]],
    })
  }

  const getHoverTarget = () => {
    if (!hovered || isDragging || isSortingDock) return { y: 0, scaleX: 1, scaleY: 1 }
    if (effectiveHover === 'jelly-bounce') {
      return jellySettled ? { y: -12, scaleX: 1.09, scaleY: 1.09 }
        : { y: -12, scaleX: [null, 1.18, 0.93, 1.09], scaleY: [null, 0.86, 1.17, 1.09] }
    }
    if (effectiveHover === 'float-glow') return { y: -10, scaleX: 1.1, scaleY: 1.1 }
    if (effectiveHover === 'tilt-3d') return { y: -8, scaleX: 1.15, scaleY: 1.15 }
    if (effectiveHover === 'minimal-scale') return { y: degraded ? -2 : -4, scaleX: degraded ? 1.08 : 1.12, scaleY: degraded ? 1.08 : 1.12 }
    return { y: 0, scaleX: 1, scaleY: 1 }
  }

  const onButtonEnter = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (effectiveHover === 'tilt-3d') {
      const r = e.currentTarget.getBoundingClientRect()
      cachedTiltRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height }
    }
  }
  const onButtonMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (effectiveHover !== 'tilt-3d' || !cachedTiltRectRef.current) return
    const r = cachedTiltRectRef.current
    if (r.width <= 0 || r.height <= 0) return
    rawTiltX.set(-(((e.clientY - r.top) / r.height - 0.5) * 2) * 18)
    rawTiltY.set((((e.clientX - r.left) / r.width - 0.5) * 2) * 18)
  }
  const resetTilt = () => { cachedTiltRectRef.current = null; rawTiltX.set(0); rawTiltY.set(0) }

  return {
    effectiveHover, isWave, feel, degraded, hovered, setHovered, setJellySettled,
    waveScale, waveLiftY, wavePushX, tiltX, tiltY, clickBounceY,
    shadowScaleX, shadowOpacity, reflectionShiftY, reflectionOpacity,
    triggerNudge, getHoverTarget, onButtonEnter, onButtonMove, resetTilt,
  }
}

const DockItemInner: React.FC<{
  physics: ReturnType<typeof useDockItemPhysics>
  baseSize: number
  isShelf: boolean
  isLight: boolean
  isDragging?: boolean
  isSortingDock: boolean
  showReflection: boolean
  buttonProps: Record<string, any>
  buttonClassName?: string
  iconContent: React.ReactNode
  reflectionContent: React.ReactNode
  indicator: React.ReactNode
}> = ({ physics, baseSize, isShelf, isLight, isDragging = false, isSortingDock, showReflection, buttonProps, buttonClassName = '', iconContent, reflectionContent, indicator }) => {
  const { effectiveHover, isWave, feel, degraded, hovered, waveScale, waveLiftY, wavePushX, tiltX, tiltY, clickBounceY, shadowScaleX, shadowOpacity, reflectionShiftY, reflectionOpacity, getHoverTarget, onButtonEnter, onButtonMove } = physics
  const btnStyle: any = {
    width: baseSize, height: baseSize, transformOrigin: 'bottom center', willChange: degraded ? undefined : 'transform',
    ...(isWave ? { scale: waveScale, y: waveLiftY } : effectiveHover === 'tilt-3d' ? { rotateX: tiltX, rotateY: tiltY } : {}),
  }

  return (
    <motion.div style={isWave ? { x: wavePushX, willChange: 'transform' } : undefined} className="relative flex flex-col items-center justify-end">
      <AnimatePresence>
        {effectiveHover === 'float-glow' && hovered && !isDragging && !isSortingDock && (
          <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={{ duration: 0.16 }}
            className="pointer-events-none absolute bottom-1.5 w-11 h-4 rounded-full blur-md"
            style={{ background: isLight ? 'rgba(56, 189, 248, 0.48)' : 'rgba(125, 211, 252, 0.45)' }} />
        )}
      </AnimatePresence>

      <div data-dock-icon="1" className="relative flex items-end justify-center" style={{ width: baseSize, height: baseSize }}>
        <motion.button
          type="button"
          {...buttonProps}
          onMouseEnter={onButtonEnter}
          onMouseMove={onButtonMove}
          style={btnStyle}
          animate={isWave ? { scaleX: 1, scaleY: 1 } : getHoverTarget()}
          whileTap={{ scaleX: 0.92, scaleY: 0.92, transition: { duration: 0.07, ease: 'easeOut' } }}
          transition={
            degraded ? { duration: 0.1, ease: 'easeOut' }
            : effectiveHover === 'jelly-bounce' && hovered
              ? { y: { type: 'spring', ...feel.spring }, scaleX: { duration: 0.4, times: [0, 0.32, 0.66, 1], ease: 'easeInOut' }, scaleY: { duration: 0.4, times: [0, 0.32, 0.66, 1], ease: 'easeInOut' } }
              : { type: 'spring', ...feel.spring }
          }
          className={`relative flex items-center justify-center rounded-[26%] cursor-pointer focus:outline-none ${buttonClassName}`}
        >
          <motion.div className="w-full h-full flex items-center justify-center" style={{ y: clickBounceY, willChange: degraded ? undefined : 'transform' }}>
            {iconContent}
          </motion.div>
        </motion.button>
      </div>

      {isShelf && !degraded && (
        <motion.div aria-hidden="true" className="pointer-events-none absolute bottom-[14px] rounded-full blur-[2.5px]"
          style={{
            width: Math.round(baseSize * 0.72), height: 4,
            scaleX: isWave ? shadowScaleX : hovered ? 1.25 : 1,
            opacity: isWave ? shadowOpacity : hovered ? 0.16 : isLight ? 0.28 : 0.6,
            background: isLight ? 'rgba(15,23,42,0.58)' : 'rgba(0,0,0,0.9)', willChange: 'transform, opacity',
          }} />
      )}

      {showReflection && !degraded && (
        <motion.div aria-hidden="true" className={`pointer-events-none relative -mt-[1px] overflow-hidden ${isShelf ? 'h-[12px]' : 'h-[8px]'}`}
          style={{
            width: Math.round(baseSize * 0.84), y: isWave ? reflectionShiftY : 0,
            opacity: isWave ? reflectionOpacity : hovered ? (isShelf ? 0.2 : 0.16) : (isShelf ? 0.5 : 0.36),
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.84) 0%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.84) 0%, transparent 100%)',
            contain: 'strict', willChange: 'transform, opacity',
          }}>
          <div className="w-full flex items-end justify-center" style={{ height: Math.round(baseSize * 0.72), transform: 'scaleY(-1) translateZ(0)', filter: 'blur(1.2px)' }}>
            {reflectionContent}
          </div>
        </motion.div>
      )}

      <div className="h-[5px] mt-[1px] flex items-center justify-center gap-0.5">{indicator}</div>
    </motion.div>
  )
}

const FallbackAppBox: React.FC<{ isLight: boolean }> = ({ isLight }) => (
  <div className={`w-[86%] h-[86%] rounded-[24%] border flex items-center justify-center ${
    isLight ? 'bg-slate-900/8 border-slate-900/15 text-slate-700' : 'bg-white/16 border-white/25 text-white/90'
  }`}>
    <AppWindow className="w-[52%] h-[52%]" />
  </div>
)

const GlassDividerBar: React.FC<{ width: number; height: number; isLight: boolean; showReflection: boolean; isShelf: boolean }> = ({
  width, height, isLight, showReflection, isShelf,
}) => (
  <>
    <div style={{ width, height }} className="flex items-center justify-center">
      <div
        className={`w-[2px] h-[64%] rounded-full transition-all duration-150 ${
          isLight ? 'bg-slate-900/24 group-hover:bg-sky-500/80 group-hover:w-[2.5px]' : 'bg-white/30 group-hover:bg-sky-300/85 group-hover:w-[2.5px]'
        }`}
        style={{ boxShadow: isLight ? '1px 0 0 rgba(255,255,255,0.7)' : '0 0 8px rgba(255,255,255,0.24)' }}
      />
    </div>
    <div className={showReflection ? (isShelf ? 'h-[17px]' : 'h-[13px]') : 'h-[6px]'} />
  </>
)

const SortableDockItem: React.FC<{
  entry: DockEntry; slotKey: string; index: number
  restingCentersRef: React.MutableRefObject<number[]>
  restingCentersMapRef: React.MutableRefObject<Map<string, { index: number; centerX: number }>>
  mouseX: MotionValue<number>; baseSize: number; waveIntensity: number; hoverEffect: HoverEffect
  folderIconAnimation: DockSettings['folderIconAnimation']; motionFeel: MotionFeel; performanceTier: PerformanceTier
  showReflection: boolean; showRunningIndicators: boolean; runningCount: number
  isSortingDock: boolean; isShelf: boolean; isActive: boolean; isLight: boolean
  onHoverChange: (entry: DockEntry | null, slotKey: string) => void
  onClick: DockBarProps['onItemClick']; onContextMenu: DockBarProps['onItemContextMenu']
  onDropFiles: DockBarProps['onDropFiles']; onDropFilesOnApp: DockBarProps['onDropFilesOnApp']
  registerSlotEl: (slotKey: string, el: HTMLDivElement | null, prevEl?: HTMLDivElement | null) => void
}> = React.memo((props) => {
  const { entry, slotKey, index, restingCentersRef, restingCentersMapRef, baseSize, folderIconAnimation, performanceTier,
    showReflection, showRunningIndicators, runningCount, isSortingDock, isShelf, isActive, isLight,
    onHoverChange, onClick, onContextMenu, onDropFiles, onDropFilesOnApp, registerSlotEl } = props

  const slotRef = useRef<HTMLDivElement | null>(null)
  const [dragOverKind, setDragOverKind] = useState<'none' | 'group' | 'app'>('none')
  const [searchClickFlash, setSearchClickFlash] = useState(false)
  const searchFlashTimerRef = useRef<number | null>(null)
  useEffect(() => () => { if (searchFlashTimerRef.current) window.clearTimeout(searchFlashTimerRef.current) }, [])

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id })
  const physics = useDockItemPhysics({ ...props, isDragging })
  const effectiveReflection = showReflection && !physics.degraded

  const setSlotMergedRef = useCallback((el: HTMLDivElement | null) => {
    const prev = slotRef.current; slotRef.current = el; registerSlotEl(slotKey, el, prev)
  }, [registerSlotEl, slotKey])

  const sortableStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform), transition,
    zIndex: isDragging ? 40 : physics.hovered ? 25 : 1, opacity: isDragging ? 0.6 : 1,
    perspective: physics.effectiveHover === 'tilt-3d' ? 420 : undefined,
  }

  if (entry.type === 'spacer') {
    return (
      <div ref={setSlotMergedRef} style={sortableStyle} className="relative flex flex-col items-center justify-end">
        <motion.div style={physics.isWave ? { x: physics.wavePushX, willChange: 'transform' } : undefined} className="relative flex flex-col items-center justify-end">
          <div ref={setNodeRef} {...attributes} {...listeners}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContextMenu(e, entry) }}
            title="玻璃分隔线（可拖动排序，右键移除）" className="cursor-grab active:cursor-grabbing group">
            <GlassDividerBar width={16} height={baseSize} isLight={isLight} showReflection={effectiveReflection} isShelf={isShelf} />
          </div>
        </motion.div>
      </div>
    )
  }

  const groupDotColor = GROUP_COLOR_MAP[(entry.groupColor as GroupColor) in GROUP_COLOR_MAP ? (entry.groupColor as GroupColor) : 'amber'].dot
  const searchLit = isActive || searchClickFlash

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const restingX = restingCentersMapRef.current.get(slotKey)?.centerX ?? restingCentersRef.current[index]
      ?? (slotRef.current ? slotRef.current.getBoundingClientRect().left + slotRef.current.offsetWidth / 2 : window.innerWidth / 2)
    if (entry.type === 'app' || (entry.type === 'search' && Boolean(entry.path))) {
      physics.setJellySettled(true)
      if (entry.type === 'search') {
        setSearchClickFlash(true)
        if (searchFlashTimerRef.current) window.clearTimeout(searchFlashTimerRef.current)
        searchFlashTimerRef.current = window.setTimeout(() => { searchFlashTimerRef.current = null; setSearchClickFlash(false) }, 650)
      }
      const action = await onClick(entry, restingX, e.shiftKey)
      if (action === 'minimized') physics.triggerNudge('down')
      else if (action === 'activated' || action === 'launched') physics.triggerNudge('up')
      return
    }
    onClick(entry, restingX, e.shiftKey)
  }

  const iconContent = entry.type === 'group' || entry.type === 'folder' ? (
    entry.customIcon && entry.iconUrl ? (
      <div className="relative w-[90%] h-[90%] flex items-center justify-center">
        {isActive && !physics.degraded && <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full blur-md opacity-75" style={{ background: groupDotColor }} />}
        <img src={entry.iconUrl} alt={entry.name} draggable={false} className="relative z-10 w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.38)]" />
      </div>
    ) : (
      <GroupFolderIcon color={entry.groupColor || (entry.type === 'folder' ? 'sky' : 'amber')} isOpen={isActive}
        folderIconAnimation={folderIconAnimation} isLiveFolder={entry.type === 'folder'} performanceTier={performanceTier} />
    )
  ) : entry.type === 'search' ? (
    <svg viewBox="0 0 64 64" className="w-[88%] h-[88%] overflow-visible drop-shadow-[0_4px_8px_rgba(0,0,0,0.42)]" aria-hidden="true">
      <defs>
        <linearGradient id={`dock-search-grad-${entry.id}`} x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor={searchLit ? '#7dd3fc' : '#fdba74'} />
          <stop offset="48%" stopColor={searchLit ? '#38bdf8' : '#f97316'} />
          <stop offset="100%" stopColor={searchLit ? '#2563eb' : '#c2410c'} />
        </linearGradient>
      </defs>
      <line x1="41" y1="41" x2="56" y2="56" stroke={`url(#dock-search-grad-${entry.id})`} strokeWidth="8.2" strokeLinecap="round" />
      <circle cx="27.5" cy="27.5" r="18" fill={searchLit ? 'rgba(56,189,248,0.14)' : 'rgba(251,146,60,0.08)'} stroke={`url(#dock-search-grad-${entry.id})`} strokeWidth="6.8" />
      <path d="M17.5 21.5 A12 12 0 0 1 28 15.2" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  ) : entry.iconUrl ? (
    <img src={entry.iconUrl} alt={entry.name} draggable={false} className="w-[90%] h-[90%] object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.38)]" />
  ) : <FallbackAppBox isLight={isLight} />

  const reflectionContent = (entry.type === 'app' || entry.customIcon) && entry.iconUrl ? (
    <img src={entry.iconUrl} alt="" draggable={false} className="w-full h-full object-contain" />
  ) : entry.type === 'search' ? (
    <svg viewBox="0 0 64 64" className="w-[88%] h-[88%]" aria-hidden="true">
      <line x1="41" y1="41" x2="56" y2="56" stroke={searchLit ? '#38bdf8' : '#f97316'} strokeWidth="8.2" strokeLinecap="round" />
      <circle cx="27.5" cy="27.5" r="18" fill="none" stroke={searchLit ? '#38bdf8' : '#f97316'} strokeWidth="6.8" />
    </svg>
  ) : (
    <div className="w-[78%] h-[68%] rounded-[22%]" style={{
      background: entry.type === 'group' || entry.type === 'folder' ? groupDotColor : isLight ? 'rgba(100,116,139,0.45)' : 'rgba(255,255,255,0.45)',
    }} />
  )

  const indicator = isActive ? (
    physics.degraded ? (
      <div className={`h-[4px] w-[16px] rounded-full ${isLight ? 'bg-sky-500' : 'bg-white'}`} />
    ) : (
      <motion.div layoutId="dock-active-indicator" transition={{ type: 'spring', ...physics.feel.pointerSpring }}
        className={`h-[4px] w-[16px] rounded-full ${isLight ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.75)]' : 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]'}`} />
    )
  ) : showRunningIndicators && runningCount > 0 ? (
    <div className={`h-[4px] rounded-full ${runningCount > 1 ? 'w-[10px]' : 'w-[4.5px]'} ${
      isLight ? 'bg-sky-500/90 shadow-[0_0_6px_rgba(14,165,233,0.75)]' : 'bg-sky-300 shadow-[0_0_8px_rgba(125,211,252,0.95)]'
    }`} />
  ) : null

  return (
    <div ref={setSlotMergedRef} style={sortableStyle}
      onMouseEnter={() => { physics.setHovered(true); onHoverChange(entry, slotKey) }}
      onMouseLeave={() => { physics.setHovered(false); physics.setJellySettled(false); onHoverChange(null, slotKey); physics.resetTilt() }}
      className="relative flex flex-col items-center justify-end">
      <DockItemInner
        physics={physics} baseSize={baseSize} isShelf={isShelf} isLight={isLight} isDragging={isDragging}
        isSortingDock={isSortingDock} showReflection={showReflection}
        buttonProps={{
          ref: setNodeRef, ...attributes, ...listeners, onClick: handleClick,
          onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); onContextMenu(e, entry) },
          onDragOver: (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault(); e.stopPropagation()
            if (entry.type === 'group' || entry.type === 'app') setDragOverKind(entry.type)
          },
          onDragLeave: () => setDragOverKind('none'),
          onDrop: (e: React.DragEvent) => {
            setDragOverKind('none')
            if (!e.dataTransfer.files?.length) return
            e.preventDefault(); e.stopPropagation()
            if (entry.type === 'app') onDropFilesOnApp(e.dataTransfer.files, entry)
            else onDropFiles(e.dataTransfer.files, entry.type === 'group' ? entry.id : null)
          },
        }}
        buttonClassName={dragOverKind === 'group' ? 'ring-2 ring-sky-400 shadow-[0_0_22px_rgba(56,189,248,0.65)]' : dragOverKind === 'app' ? 'ring-2 ring-emerald-400 shadow-[0_0_22px_rgba(52,211,153,0.7)]' : ''}
        iconContent={iconContent} reflectionContent={reflectionContent} indicator={indicator}
      />
    </div>
  )
})

const RecentDockItem: React.FC<{
  app: RecentRunningApp; slotKey: string; index: number
  restingCentersRef: React.MutableRefObject<number[]>
  restingCentersMapRef: React.MutableRefObject<Map<string, { index: number; centerX: number }>>
  mouseX: MotionValue<number>; baseSize: number; waveIntensity: number; hoverEffect: HoverEffect
  motionFeel: MotionFeel; performanceTier: PerformanceTier; showReflection: boolean
  isSortingDock: boolean; isShelf: boolean; isLight: boolean
  onHoverChange: (app: RecentRunningApp | null, slotKey: string) => void
  onClick: DockBarProps['onRecentAppClick']; onContextMenu: DockBarProps['onRecentAppContextMenu']
  registerSlotEl: (slotKey: string, el: HTMLDivElement | null, prevEl?: HTMLDivElement | null) => void
  onLayoutSettled: () => void
}> = React.memo((props) => {
  const { app, slotKey, index, restingCentersRef, restingCentersMapRef, baseSize, showReflection,
    isSortingDock, isShelf, isLight, onHoverChange, onClick, onContextMenu, registerSlotEl, onLayoutSettled } = props
  const slotRef = useRef<HTMLDivElement | null>(null)
  const physics = useDockItemPhysics({ ...props, isDragging: false })

  const setSlotMergedRef = useCallback((el: HTMLDivElement | null) => {
    const prev = slotRef.current; slotRef.current = el; registerSlotEl(slotKey, el, prev)
  }, [registerSlotEl, slotKey])

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    physics.setJellySettled(true)
    const restingX = restingCentersMapRef.current.get(slotKey)?.centerX ?? restingCentersRef.current[index]
      ?? (slotRef.current ? slotRef.current.getBoundingClientRect().left + slotRef.current.offsetWidth / 2 : window.innerWidth / 2)
    const action = await onClick(app, restingX, e.shiftKey)
    if (action === 'minimized') physics.triggerNudge('down')
    else if (action === 'activated' || action === 'launched') physics.triggerNudge('up')
  }

  return (
    <motion.div
      ref={setSlotMergedRef}
      initial={{ opacity: 0, width: 0 }}
      animate={{ opacity: 1, width: baseSize }}
      exit={{ opacity: 0, width: 0 }}
      transition={physics.degraded ? { duration: 0.1 } : { type: 'spring', stiffness: 420, damping: 32, mass: 0.72 }}
      onAnimationComplete={onLayoutSettled}
      onMouseEnter={() => { physics.setHovered(true); onHoverChange(app, slotKey) }}
      onMouseLeave={() => { physics.setHovered(false); physics.setJellySettled(false); onHoverChange(null, slotKey); physics.resetTilt() }}
      style={{ zIndex: physics.hovered ? 25 : 1, perspective: physics.effectiveHover === 'tilt-3d' ? 420 : undefined }}
      className="relative flex flex-col items-center justify-end shrink-0"
    >
      <DockItemInner
        physics={physics} baseSize={baseSize} isShelf={isShelf} isLight={isLight}
        isSortingDock={isSortingDock} showReflection={showReflection}
        buttonProps={{
          onClick: handleClick,
          onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); onContextMenu(e, app) },
        }}
        iconContent={app.iconUrl ? <img src={app.iconUrl} alt={app.name} draggable={false} className="w-[90%] h-[90%] object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.38)]" /> : <FallbackAppBox isLight={isLight} />}
        reflectionContent={app.iconUrl ? <img src={app.iconUrl} alt="" draggable={false} className="w-full h-full object-contain" /> : <div className="w-[78%] h-[68%] rounded-[22%]" style={{ background: isLight ? 'rgba(100,116,139,0.45)' : 'rgba(255,255,255,0.45)' }} />}
        indicator={
          <div className={`h-[4px] rounded-full transition-all duration-150 ${
            app.hasForeground ? (app.windowCount > 1 ? 'w-[16px]' : 'w-[12px]') : (app.windowCount > 1 ? 'w-[10px]' : 'w-[4.5px]')
          } ${
            app.hasForeground
              ? isLight ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.85)]' : 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.92)]'
              : isLight ? 'bg-sky-500/85 shadow-[0_0_6px_rgba(14,165,233,0.7)]' : 'bg-sky-300 shadow-[0_0_8px_rgba(125,211,252,0.9)]'
          }`} />
        }
      />
    </motion.div>
  )
})

interface DockTooltipHandle { setTooltip: (next: { label: string; count?: number } | null) => void }

const DockTooltip = React.memo(
  forwardRef<DockTooltipHandle, { visible: boolean; topOffset: number; smoothX: MotionValue<number>; isLight: boolean; motionFeel: MotionFeel; degraded: boolean }>(
    ({ visible, topOffset, smoothX, isLight, motionFeel, degraded }, ref) => {
      const [tooltip, setTooltip] = useState<{ label: string; count?: number } | null>(null)
      const feel = getMotionFeel(motionFeel)
      useImperativeHandle(ref, () => ({
        setTooltip: (next) => setTooltip((prev) => (prev === next || (prev && next && prev.label === next.label && prev.count === next.count) ? prev : next)),
      }), [])

      return (
        <AnimatePresence>
          {visible && tooltip && (
            <motion.div
              initial={{ opacity: 0, y: degraded ? 2 : 6, scale: degraded ? 0.98 : 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.94, transition: degraded ? { duration: 0.06 } : feel.fastExit }}
              transition={degraded ? { duration: 0.08 } : { type: 'spring', ...feel.pointerSpring }}
              style={{ left: 0, top: topOffset, x: smoothX, willChange: 'transform, opacity' }}
              className="pointer-events-none absolute z-30 -translate-x-1/2"
            >
              <div className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium tracking-wide shadow-lg border ${
                isLight ? 'bg-white/94 text-slate-800 border-white/95' : 'bg-slate-900/92 text-white/95 border-white/20'
              }`}>
                {tooltip.label}
                {tooltip.count !== undefined && <span className="ml-1 opacity-60">({tooltip.count})</span>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      )
    }
  )
)

export const DockBar: React.FC<DockBarProps> = React.memo(
  ({
    items, settings, glass, activeGroupId, searchOpen, hasOpenOverlay, isDraggingDock,
    runningApps, recentApps, hiddenRecentCount = 0, layoutKey, paused = false, onBoundsChange, dockRef,
    onItemClick, onItemContextMenu, onRecentAppClick, onRecentAppContextMenu, onDividerContextMenu, onDockContextMenu,
    onReorder, onDropFiles, onDropFilesOnApp, onStartDockDrag, onResetDockPosition, onAppHoverPreview, onRecentAppHoverPreview, registerGroupCenter,
  }) => {
    const mouseX = useMotionValue(Infinity)
    const [dragFileOverDock, setDragFileOverDock] = useState(false)
    const [isSortingDock, setIsSortingDock] = useState(false)
    const tooltipRef = useRef<DockTooltipHandle | null>(null)
    const slotElsMapRef = useRef<Map<string, HTMLDivElement>>(new Map())
    const iconsZoneRef = useRef<HTMLDivElement | null>(null)
    const iconsZoneBoundsRef = useRef({ left: 0, right: 0 })
    const restingCentersRef = useRef<number[]>([])
    const restingCentersMapRef = useRef<Map<string, { index: number; centerX: number }>>(new Map())
    const centersDirtyRef = useRef(true)
    const dockLeftRef = useRef(0), dockWidthRef = useRef(360)
    const tooltipVisibleRef = useRef(false)
    const hideTooltipTimerRef = useRef<number | null>(null)
    const tablePoolRef = useRef<HTMLDivElement | null>(null)

    const isLight = glass.resolvedMode === 'light'
    const degraded = glass.performanceTier !== 'normal'
    const isShelf = settings.dockStyle === 'glass-shelf'
    const isWave = !degraded && settings.hoverEffect === 'macos-wave'
    const effectiveReflection = settings.showReflection && !degraded
    const feel = getMotionFeel(settings.motionFeel)
    const { maxScale, maxLift, waveSigma } = computeWaveMetrics(settings.iconSize, settings.waveIntensity)

    const resetWaveAndHover = useCallback(() => {
      mouseX.set(Infinity)
      onAppHoverPreview?.(null, 0, 0)
      onRecentAppHoverPreview?.(null, 0)
      if (tablePoolRef.current) tablePoolRef.current.style.opacity = '0'
      if (hideTooltipTimerRef.current) { window.clearTimeout(hideTooltipTimerRef.current); hideTooltipTimerRef.current = null }
      tooltipVisibleRef.current = false
      tooltipRef.current?.setTooltip(null)
    }, [mouseX, onAppHoverPreview, onRecentAppHoverPreview])

    useEffect(() => {
      const offLeft = hostBridge.on('pointerLeftDock', resetWaveAndHover)
      window.addEventListener('blur', resetWaveAndHover)
      return () => {
        offLeft(); window.removeEventListener('blur', resetWaveAndHover)
        if (hideTooltipTimerRef.current) window.clearTimeout(hideTooltipTimerRef.current)
      }
    }, [resetWaveAndHover])

    useEffect(() => { if (paused || degraded) resetWaveAndHover() }, [paused, degraded, resetWaveAndHover])

    const rawDeckBreathScaleX = useTransform(mouseX, (mx) => {
      if (!isWave || isSortingDock || !Number.isFinite(mx)) return 1
      const centers = restingCentersRef.current
      if (centers.length === 0) return 1
      const extraUnit = settings.iconSize * (maxScale - 1)
      let totalExtra = 0
      for (let j = 0; j < centers.length; j++) if (centers[j] !== undefined) totalExtra += extraUnit * gaussianWaveWeight(mx - centers[j], waveSigma)
      return 1 + Math.min(0.14, (totalExtra * 0.72) / Math.max(220, dockWidthRef.current))
    })
    const deckBreathScaleX = useSpring(rawDeckBreathScaleX, { ...feel.dockSpring, restDelta: 0.001, restSpeed: 0.005 })

    const rawTooltipX = useMotionValue(0)
    const smoothTooltipX = useSpring(rawTooltipX, { stiffness: 460, damping: 32, restDelta: 0.2, restSpeed: 0.5 })

    const measureRestingCenters = useCallback(() => {
      if (dockRef.current) {
        const dr = dockRef.current.getBoundingClientRect()
        dockLeftRef.current = dr.left; dockWidthRef.current = dr.width
      }
      const orderedKeys = [...items.map((i) => i.id), ...recentApps.map((a) => `recent:${a.appKey}`)]
      const next: number[] = []
      const nextMap = new Map<string, { index: number; centerX: number }>()
      let minLeft = Infinity, maxRight = -Infinity, allMeasured = true

      for (let i = 0; i < orderedKeys.length; i++) {
        const key = orderedKeys[i], el = slotElsMapRef.current.get(key)
        const r = el?.getBoundingClientRect()
        if (r && r.width >= 4) {
          const centerX = r.left + r.width / 2
          next[i] = centerX; nextMap.set(key, { index: i, centerX })
          minLeft = Math.min(minLeft, r.left); maxRight = Math.max(maxRight, r.right)
          if (key.startsWith('recent:') && r.width < settings.iconSize - 2) allMeasured = false
        } else allMeasured = false
      }
      restingCentersRef.current = next
      restingCentersMapRef.current = nextMap
      centersDirtyRef.current = !allMeasured
      if (Number.isFinite(minLeft) && maxRight > minLeft) iconsZoneBoundsRef.current = { left: minLeft, right: maxRight }
      else if (iconsZoneRef.current) { const zr = iconsZoneRef.current.getBoundingClientRect(); iconsZoneBoundsRef.current = { left: zr.left, right: zr.right } }
    }, [dockRef, items, recentApps, settings.iconSize])

    const handleRecentLayoutSettled = useCallback(() => {
      centersDirtyRef.current = true; measureRestingCenters(); onBoundsChange?.()
    }, [measureRestingCenters, onBoundsChange])

    useLayoutEffect(() => {
      centersDirtyRef.current = true; measureRestingCenters()
      const raf = requestAnimationFrame(measureRestingCenters)
      const settle = window.setTimeout(() => { measureRestingCenters(); onBoundsChange?.() }, 260)
      const ro = new ResizeObserver(() => { measureRestingCenters(); onBoundsChange?.() })
      if (dockRef.current) ro.observe(dockRef.current)
      if (iconsZoneRef.current) ro.observe(iconsZoneRef.current)
      window.addEventListener('resize', measureRestingCenters)
      return () => { cancelAnimationFrame(raf); window.clearTimeout(settle); ro.disconnect(); window.removeEventListener('resize', measureRestingCenters) }
    }, [measureRestingCenters, dockRef, onBoundsChange, items, recentApps, paused, settings.iconSize, settings.cornerStyle, settings.dockStyle, settings.shelfLength, settings.shelfDepth, settings.shelfThickness, settings.shelfTilt, settings.dockOffsetX])

    useEffect(() => { onBoundsChange?.() }, [settings.dockStyle, settings.shelfLength, settings.shelfDepth, settings.shelfThickness, settings.shelfTilt, onBoundsChange])

    useEffect(() => {
      const ids: string[] = []
      items.forEach((entry) => {
        if (entry.type !== 'group' && entry.type !== 'folder') return
        ids.push(entry.id)
        registerGroupCenter(entry.id, () => {
          const cached = restingCentersMapRef.current.get(entry.id)?.centerX
          if (typeof cached === 'number' && Number.isFinite(cached)) return cached
          const el = slotElsMapRef.current.get(entry.id)
          return el ? el.getBoundingClientRect().left + el.offsetWidth / 2 : window.innerWidth / 2
        })
      })
      return () => ids.forEach((id) => registerGroupCenter(id, null))
    }, [items, registerGroupCenter])

    const registerSlotEl = useCallback((slotKey: string, el: HTMLDivElement | null, prevEl?: HTMLDivElement | null) => {
      if (el) { slotElsMapRef.current.set(slotKey, el); centersDirtyRef.current = true }
      else if (!prevEl || slotElsMapRef.current.get(slotKey) === prevEl) { slotElsMapRef.current.delete(slotKey); centersDirtyRef.current = true }
    }, [])

    const resolveSlotCenterX = useCallback((slotKey: string) => {
      const cached = restingCentersMapRef.current.get(slotKey)?.centerX
      if (typeof cached === 'number' && Number.isFinite(cached)) return cached
      const el = slotElsMapRef.current.get(slotKey)
      return el ? el.getBoundingClientRect().left + el.offsetWidth / 2 : undefined
    }, [])

    const showHoverTooltip = useCallback((slotKey: string, label: string, count?: number) => {
      const centerX = resolveSlotCenterX(slotKey)
      if (typeof centerX === 'number') {
        const relX = centerX - dockLeftRef.current
        if (!tooltipVisibleRef.current || degraded) rawTooltipX.jump(relX)
        else rawTooltipX.set(relX)
      }
      tooltipVisibleRef.current = true
      tooltipRef.current?.setTooltip({ label, count })
      return centerX
    }, [resolveSlotCenterX, rawTooltipX, degraded])

    const scheduleTooltipHide = useCallback(() => {
      hideTooltipTimerRef.current = window.setTimeout(() => {
        tooltipVisibleRef.current = false; tooltipRef.current?.setTooltip(null); hideTooltipTimerRef.current = null
      }, 75)
    }, [])

    const handleHoverChange = useCallback((entry: DockEntry | null, slotKey: string) => {
      if (hideTooltipTimerRef.current) { window.clearTimeout(hideTooltipTimerRef.current); hideTooltipTimerRef.current = null }
      if (!entry) { onAppHoverPreview?.(null, 0, 0); scheduleTooltipHide(); return }
      const centerX = showHoverTooltip(slotKey, entry.name, entry.type === 'group' && entry.children?.length ? entry.children.length : undefined)
      const count = entry.type === 'app' ? (runningApps[entry.id] ?? 0) : 0
      if (entry.type === 'app' && count >= 2 && typeof centerX === 'number') onAppHoverPreview?.(entry, centerX, count)
      else onAppHoverPreview?.(null, 0, 0)
    }, [showHoverTooltip, scheduleTooltipHide, runningApps, onAppHoverPreview])

    const handleRecentHoverChange = useCallback((app: RecentRunningApp | null, slotKey: string) => {
      if (hideTooltipTimerRef.current) { window.clearTimeout(hideTooltipTimerRef.current); hideTooltipTimerRef.current = null }
      if (!app) { onRecentAppHoverPreview?.(null, 0); scheduleTooltipHide(); return }
      const centerX = showHoverTooltip(slotKey, app.name, app.windowCount > 1 ? app.windowCount : undefined) ?? window.innerWidth / 2
      onRecentAppHoverPreview?.(app, centerX)
    }, [showHoverTooltip, scheduleTooltipHide, onRecentAppHoverPreview])

    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }))
    const handleDragEnd = ({ active, over }: DragEndEvent) => {
      setIsSortingDock(false)
      if (over && active.id !== over.id) onReorder(String(active.id), String(over.id))
      requestAnimationFrame(measureRestingCenters)
    }

    const tooltipTopOffset = isWave ? -(Math.round(settings.iconSize * (maxScale - 1) + maxLift) + 28) : -(Math.round(settings.iconSize * 0.16) + 34)
    const activeShelfMaterial = settings.shelfCustomMaterial ? settings.shelfMaterial : settings.material
    const activeShelfOpacity = settings.shelfCustomMaterial ? settings.shelfOpacity : settings.glassOpacity
    const activeShelfBlur = settings.shelfCustomMaterial ? settings.shelfBlur : settings.blurStrength
    const activeShelfSpecular = settings.shelfCustomMaterial ? settings.shelfSpecular : settings.specularIntensity
    const shelfBottomGlow = Boolean(settings.shelfBottomGlow) && !degraded

    const horizontalShelfPad = Math.max(16, Math.min(96, Math.round(settings.shelfLength)))
    const safeDepth = Math.max(32, Math.min(92, Math.round(settings.shelfDepth)))
    const safeThickness = Math.max(0, Math.min(18, Math.round(settings.shelfThickness)))
    const safeTilt = Math.max(24, Math.min(64, Math.round(settings.shelfTilt)))
    const safeTaper = Math.max(0, Math.min(100, Math.round(settings.shelfTaper ?? 50)))
    const shelfPerspectivePx = safeTaper <= 50
      ? Math.round(2600 * Math.pow(420 / 2600, safeTaper / 50))
      : Math.round(420 * Math.pow(155 / 420, (safeTaper - 50) / 50))

    const shelfFrontEdgeBackground = activeShelfMaterial === 'liquid-prism' || settings.dispersionStrength >= 55
      ? isLight ? 'linear-gradient(90deg, rgba(186,230,253,0.92) 0%, rgba(255,255,255,0.96) 36%, rgba(233,213,255,0.92) 70%, rgba(251,207,232,0.92) 100%)'
        : 'linear-gradient(90deg, rgba(56,189,248,0.68) 0%, rgba(255,255,255,0.64) 38%, rgba(167,139,250,0.68) 72%, rgba(244,114,182,0.62) 100%)'
      : activeShelfMaterial === 'liquid-mercury'
        ? isLight ? 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(203,213,225,0.9) 100%)' : 'linear-gradient(180deg, rgba(248,250,252,0.78) 0%, rgba(100,116,139,0.56) 100%)'
        : isLight ? 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(218,234,252,0.78) 58%, rgba(186,214,244,0.88) 100%)'
          : 'linear-gradient(180deg, rgba(255,255,255,0.58) 0%, rgba(148,186,232,0.3) 52%, rgba(15,23,42,0.72) 100%)'

    const dockItemsContent = (
      <div ref={iconsZoneRef} className="flex items-end gap-2.5">
        <DndContext sensors={sensors} collisionDetection={closestCenter}
          onDragStart={() => { setIsSortingDock(true); resetWaveAndHover() }}
          onDragCancel={() => setIsSortingDock(false)} onDragEnd={handleDragEnd}>
          <SortableContext items={items.map((i) => i.id)} strategy={horizontalListSortingStrategy}>
            <div className="flex items-end gap-2.5">
              {items.map((entry, idx) => (
                <SortableDockItem
                  key={entry.id} entry={entry} slotKey={entry.id} index={idx}
                  restingCentersRef={restingCentersRef} restingCentersMapRef={restingCentersMapRef} mouseX={mouseX}
                  baseSize={settings.iconSize} waveIntensity={settings.waveIntensity} hoverEffect={settings.hoverEffect}
                  folderIconAnimation={settings.folderIconAnimation} motionFeel={settings.motionFeel} performanceTier={glass.performanceTier}
                  showReflection={settings.showReflection} showRunningIndicators={settings.showRunningIndicators}
                  runningCount={runningApps[entry.id] ?? 0} isSortingDock={isSortingDock} isShelf={isShelf} isLight={isLight}
                  isActive={((entry.type === 'group' || entry.type === 'folder') && entry.id === activeGroupId) ||
                    (entry.type === 'search' && (searchOpen || (Boolean(entry.path) && (runningApps[entry.id] ?? 0) > 0)))}
                  onHoverChange={handleHoverChange} onClick={onItemClick} onContextMenu={onItemContextMenu}
                  onDropFiles={onDropFiles} onDropFilesOnApp={onDropFilesOnApp} registerSlotEl={registerSlotEl}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>

        <AnimatePresence initial={false} onExitComplete={handleRecentLayoutSettled}>
          {recentApps.length > 0 && (
            <motion.div key="recent-section-divider" initial={{ opacity: 0, scaleY: 0.4, width: 0 }} animate={{ opacity: 1, scaleY: 1, width: 14 }} exit={{ opacity: 0, scaleY: 0.4, width: 0 }}
              transition={degraded ? { duration: 0.1 } : { type: 'spring', stiffness: 420, damping: 32 }}
              onAnimationComplete={handleRecentLayoutSettled} data-no-dock-drag
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onDividerContextMenu?.(e) }}
              title={hiddenRecentCount > 0 ? `最近打开分隔线（已临时隐藏 ${hiddenRecentCount} 个程序，右键可恢复）` : '最近打开板块分隔线'}
              className="relative flex flex-col items-center justify-end shrink-0 group cursor-context-menu">
              <GlassDividerBar width={14} height={settings.iconSize} isLight={isLight} showReflection={effectiveReflection} isShelf={isShelf} />
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false} onExitComplete={handleRecentLayoutSettled}>
          {recentApps.map((app, recentIdx) => (
            <RecentDockItem
              key={`recent-${app.appKey}`} app={app} slotKey={`recent:${app.appKey}`} index={items.length + recentIdx}
              restingCentersRef={restingCentersRef} restingCentersMapRef={restingCentersMapRef} mouseX={mouseX}
              baseSize={settings.iconSize} waveIntensity={settings.waveIntensity} hoverEffect={settings.hoverEffect}
              motionFeel={settings.motionFeel} performanceTier={glass.performanceTier} showReflection={settings.showReflection}
              isSortingDock={isSortingDock} isShelf={isShelf} isLight={isLight}
              onHoverChange={handleRecentHoverChange} onClick={onRecentAppClick} onContextMenu={onRecentAppContextMenu}
              registerSlotEl={registerSlotEl} onLayoutSettled={handleRecentLayoutSettled}
            />
          ))}
        </AnimatePresence>
      </div>
    )

    return (
      <div
        onMouseMove={(e) => {
          if (degraded) return
          if (centersDirtyRef.current || restingCentersMapRef.current.size !== items.length + recentApps.length) measureRestingCenters()
          const target = e.target as HTMLElement | null
          const onDockIcon = Boolean(target?.closest('[data-dock-icon="1"]'))
          const { left: zoneLeft, right: zoneRight } = iconsZoneBoundsRef.current
          if (onDockIcon || (zoneRight > zoneLeft && e.clientX >= zoneLeft - 4 && e.clientX <= zoneRight + 4)) {
            mouseX.set(e.clientX)
            if (tablePoolRef.current) {
              tablePoolRef.current.style.opacity = shelfBottomGlow ? '1' : '0'
              if (shelfBottomGlow) tablePoolRef.current.style.transform = `translate3d(${e.clientX - dockLeftRef.current - 90}px, 0, 0)`
            }
          } else {
            mouseX.set(Infinity)
            if (tablePoolRef.current) tablePoolRef.current.style.opacity = '0'
          }
        }}
        onMouseLeave={resetWaveAndHover}
        onContextMenu={(e) => { e.preventDefault(); onDockContextMenu(e) }}
        onPointerDown={(e) => {
          if (settings.dockLocked || e.button !== 0) return
          if ((e.target as HTMLElement | null)?.closest('button, [role="button"], input, [data-no-dock-drag]')) return
          onStartDockDrag(e)
        }}
        onDoubleClick={(e) => {
          if (settings.dockLocked) return
          if ((e.target as HTMLElement | null)?.closest('button, [role="button"], input, [data-no-dock-drag]')) return
          onResetDockPosition()
        }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragFileOverDock(true) } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragFileOverDock(false) }}
        onDrop={(e) => {
          setDragFileOverDock(false)
          if (e.dataTransfer.files?.length) { e.preventDefault(); onDropFiles(e.dataTransfer.files, null) }
        }}
        className={`relative flex items-end justify-center ${settings.dockLocked ? '' : isDraggingDock ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        <DockTooltip ref={tooltipRef} visible={settings.showTooltips && !isSortingDock && !hasOpenOverlay}
          topOffset={tooltipTopOffset} smoothX={smoothTooltipX} isLight={isLight} motionFeel={settings.motionFeel} degraded={degraded} />

        {isShelf ? (
          <div ref={dockRef} className="relative flex items-end justify-center">
            <motion.div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0"
              style={{ height: safeDepth + safeThickness, perspective: `${shelfPerspectivePx}px`, perspectiveOrigin: '50% 100%', scaleX: isWave ? deckBreathScaleX : 1, transformOrigin: '50% 100%', willChange: degraded ? undefined : 'transform' }}>
              {!degraded && (
                <div className="absolute inset-x-3 -bottom-2 h-4 rounded-full blur-md"
                  style={{ background: isLight ? 'rgba(15,23,42,0.22)' : 'rgba(0,0,0,0.66)' }} />
              )}
              <div className="absolute inset-x-0" style={{ bottom: safeThickness, height: Math.round(safeDepth * 1.28), transform: `rotateX(${safeTilt}deg)`, transformOrigin: '50% 100%' }}>
                <LiquidGlassSurface
                  material={activeShelfMaterial} resolvedMode={glass.resolvedMode} backdropUrl={glass.backdropUrl}
                  backdropMode={glass.backdropMode} viewport={glass.viewport} opacity={activeShelfOpacity} blurStrength={activeShelfBlur}
                  refractionStrength={glass.refractionStrength} dispersionStrength={glass.dispersionStrength} specularIntensity={activeShelfSpecular}
                  saturationBoost={glass.saturationBoost} elasticity={0} performanceTier={glass.performanceTier}
                  roundedClass="rounded-t-[18px] rounded-b-[10px]" layoutKey={layoutKey} paused={paused}
                  disableSvgRefract={isWave || isDraggingDock} onBoundsChange={onBoundsChange}
                  className={`w-full h-full transition-shadow duration-200 ${dragFileOverDock ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]' : ''}`}
                  contentClassName="w-full h-full relative overflow-hidden rounded-[inherit]"
                >
                  <div className="w-full h-full" style={{
                    opacity: Math.min(1, activeShelfSpecular / 100),
                    background: shelfBottomGlow
                      ? isLight ? 'linear-gradient(180deg, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.06) 46%, rgba(255,255,255,0.3) 100%)' : 'linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.02) 48%, rgba(255,255,255,0.16) 100%)'
                      : isLight ? 'linear-gradient(180deg, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.04) 48%, rgba(255,255,255,0) 100%)' : 'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.02) 48%, rgba(255,255,255,0) 100%)',
                  }} />
                  {!degraded && (
                    <div ref={tablePoolRef} className="pointer-events-none absolute top-0 bottom-0 left-0 w-[180px] transition-opacity duration-200" style={{
                      opacity: 0, willChange: 'transform, opacity',
                      background: isLight ? 'radial-gradient(ellipse at 50% 60%, rgba(255,255,255,0.82) 0%, rgba(186,230,253,0.3) 45%, transparent 72%)' : 'radial-gradient(ellipse at 50% 60%, rgba(255,255,255,0.34) 0%, rgba(125,211,252,0.18) 45%, transparent 72%)',
                    }} />
                  )}
                </LiquidGlassSurface>
              </div>
              {safeThickness > 0 && (
                <div className="absolute inset-x-[1px] bottom-0 rounded-b-[10px] rounded-t-[2px] overflow-hidden" style={{
                  height: safeThickness, background: shelfFrontEdgeBackground,
                  boxShadow: shelfBottomGlow
                    ? isLight ? 'inset 0 1px 0 rgba(255,255,255,0.98), inset 0 -1px 0 rgba(148,163,184,0.35), 0 4px 12px rgba(15,23,42,0.18)' : 'inset 0 1px 0 rgba(255,255,255,0.78), inset 0 -1px 0 rgba(0,0,0,0.45), 0 6px 18px rgba(0,0,0,0.68)'
                    : isLight ? 'inset 0 -1px 0 rgba(148,163,184,0.28), 0 4px 12px rgba(15,23,42,0.16)' : 'inset 0 -1px 0 rgba(0,0,0,0.45), 0 6px 18px rgba(0,0,0,0.6)',
                }}>
                  {shelfBottomGlow && (
                    <div className="w-full h-[42%]" style={{ opacity: Math.min(1, activeShelfSpecular / 100), background: 'linear-gradient(90deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.72) 50%, rgba(255,255,255,0.18) 100%)' }} />
                  )}
                </div>
              )}
            </motion.div>
            <div className="relative z-10 flex items-end gap-2.5 pt-1" style={{ paddingLeft: horizontalShelfPad, paddingRight: horizontalShelfPad, paddingBottom: Math.max(8, safeThickness + 2) }}>
              {dockItemsContent}
            </div>
          </div>
        ) : (
          <LiquidGlassSurface
            surfaceRef={dockRef} material={glass.material} resolvedMode={glass.resolvedMode} backdropUrl={glass.backdropUrl}
            backdropMode={glass.backdropMode} viewport={glass.viewport} opacity={glass.glassOpacity} blurStrength={glass.blurStrength}
            refractionStrength={glass.refractionStrength} dispersionStrength={glass.dispersionStrength} specularIntensity={glass.specularIntensity}
            saturationBoost={glass.saturationBoost} elasticity={settings.glassElasticity ?? 0.12} performanceTier={glass.performanceTier}
            roundedClass={getCornerRadiusClass(settings.cornerStyle, 'dock')} layoutKey={layoutKey} paused={paused}
            disableSvgRefract={isWave || isDraggingDock} onBoundsChange={onBoundsChange} allowOverflow
            className={`transition-shadow duration-200 ${dragFileOverDock ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]' : ''}`}
            contentClassName="flex items-end gap-2.5 px-5 pt-2.5 pb-1.5"
          >
            {dockItemsContent}
          </LiquidGlassSurface>
        )}
      </div>
    )
  }
)
