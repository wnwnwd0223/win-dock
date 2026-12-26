import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AppWindow, Plus, SlidersHorizontal } from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockEntry,
  DockStyle,
  FolderIconAnimation,
  GlassMaterial,
  GroupColor,
  HoverEffect,
  MotionFeel,
  RecycleBinState,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GroupFolderIcon, GROUP_COLOR_MAP } from './GroupFolderIcon'
import { RecycleBinIcon } from './RecycleBinIcon'

/**
 * Smooth continuous Gaussian bell curve (RuanMei Desk / macOS Dock fluid rolling wave).
 * Avoids abrupt edge cutoff while settling cleanly to exact 0 for distant icons.
 */
function gaussianWaveWeight(distance: number, sigma: number): number {
  const d = distance / sigma
  const raw = Math.exp(-0.5 * d * d)
  if (raw <= 0.015) return 0
  return (raw - 0.015) / 0.985
}

interface DockBarProps {
  items: DockEntry[]
  activeGroupId: string | null
  searchOpen: boolean
  settingsOpen: boolean
  hasOpenOverlay: boolean
  dockStyle: DockStyle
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
  glassElasticity?: number
  shelfLength: number
  shelfDepth: number
  shelfThickness: number
  shelfTilt: number
  shelfCustomMaterial: boolean
  shelfMaterial: GlassMaterial
  shelfOpacity: number
  shelfBlur: number
  shelfSpecular: number
  waveIntensity: number
  cornerStyle: CornerStyle
  baseIconSize: number
  hoverEffect: HoverEffect
  folderIconAnimation: FolderIconAnimation
  motionFeel: MotionFeel
  dockLocked: boolean
  isDraggingDock: boolean
  dockOffsetX: number
  showReflection: boolean
  showTooltips: boolean
  showRunningIndicators: boolean
  runningApps: Record<string, number>
  showRecycleBin: boolean
  recycleBin: RecycleBinState
  layoutKey?: string | number
  paused?: boolean
  onBoundsChange?: () => void
  dockRef: React.RefObject<HTMLDivElement | null>
  onItemClick: (
    entry: DockEntry,
    restingCenterX: number,
    shiftKey: boolean
  ) => Promise<'activated' | 'minimized' | 'launched' | void> | void
  onItemContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onDockContextMenu: (e: React.MouseEvent) => void
  onReorder: (activeId: string, overId: string) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  onDropFilesOnApp: (files: FileList, appEntry: DockEntry) => void
  onDropFilesToRecycleBin: (files: FileList) => void
  onRecycleBinClick: () => void
  onRecycleBinContextMenu: (e: React.MouseEvent) => void
  onQuickAddGroup: () => void
  onToggleSettings: () => void
  onStartDockDrag: (e: React.PointerEvent) => void
  onResetDockPosition: () => void
  onAppHoverPreview?: (entry: DockEntry | null, centerX: number, runningCount: number) => void
  registerGroupCenter: (groupId: string, getCenterX: (() => number) | null) => void
}

interface SortableDockItemProps {
  entry: DockEntry
  index: number
  restingCentersRef: React.MutableRefObject<number[]>
  mouseX: MotionValue<number>
  baseSize: number
  waveIntensity: number
  hoverEffect: HoverEffect
  folderIconAnimation: FolderIconAnimation
  motionFeel: MotionFeel
  showReflection: boolean
  showRunningIndicators: boolean
  runningCount: number
  isSortingDock: boolean
  isShelf: boolean
  isActive: boolean
  isLight: boolean
  onHoverChange: (entry: DockEntry | null, index: number) => void
  onClick: (
    entry: DockEntry,
    restingCenterX: number,
    shiftKey: boolean
  ) => Promise<'activated' | 'minimized' | 'launched' | void> | void
  onContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  onDropFilesOnApp: (files: FileList, appEntry: DockEntry) => void
  registerSlotEl: (index: number, el: HTMLDivElement | null) => void
}

const SortableDockItem: React.FC<SortableDockItemProps> = React.memo(
  ({
    entry,
    index,
    restingCentersRef,
    mouseX,
    baseSize,
    waveIntensity,
    hoverEffect,
    folderIconAnimation,
    motionFeel,
    showReflection,
    showRunningIndicators,
    runningCount,
    isSortingDock,
    isShelf,
    isActive,
    isLight,
    onHoverChange,
    onClick,
    onContextMenu,
    onDropFiles,
    onDropFilesOnApp,
    registerSlotEl,
  }) => {
    const slotRef = useRef<HTMLDivElement | null>(null)
    const cachedTiltRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
      null
    )
    const clickBounceY = useMotionValue(0)
    const clickAnimRef = useRef<{ stop: () => void } | null>(null)

    const [hovered, setHovered] = useState(false)
    const [dragOverKind, setDragOverKind] = useState<'none' | 'group' | 'app'>('none')
    const [jellySettled, setJellySettled] = useState(false)

    const feel = getMotionFeel(motionFeel)

    // Wave parameters driven directly by user's waveIntensity slider (40%..160%)
    const intensity = Math.max(0.4, Math.min(1.6, waveIntensity / 100))
    const maxScale = 1 + 0.62 * intensity
    const maxLift = 18 * intensity
    const waveSigma = Math.max(62, baseSize * 1.48)

    // Zero-rerender 3D tilt springs
    const rawTiltX = useMotionValue(0)
    const rawTiltY = useMotionValue(0)
    const tiltX = useSpring(rawTiltX, { stiffness: 320, damping: 22, restDelta: 0.05, restSpeed: 0.1 })
    const tiltY = useSpring(rawTiltY, { stiffness: 320, damping: 22, restDelta: 0.05, restSpeed: 0.1 })

    useEffect(() => {
      return () => {
        clickAnimRef.current?.stop()
      }
    }, [])

    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
      id: entry.id,
    })

    // 100% Pure-GPU 240fps RuanMei Fluid Gaussian Wave:
    // ZERO getBoundingClientRect() on mousemove + ZERO layout reflow!
    const isWave = hoverEffect === 'macos-wave'

    const rawScale = useTransform(mouseX, (mx) => {
      if (!isWave || isDragging || isSortingDock || !Number.isFinite(mx)) return 1
      const c = restingCentersRef.current[index]
      if (c === undefined) return 1
      const w = gaussianWaveWeight(mx - c, waveSigma)
      return 1 + (maxScale - 1) * w
    })
    const waveScale = useSpring(rawScale, feel.dockSpring)

    const rawLiftY = useTransform(mouseX, (mx) => {
      if (!isWave || isDragging || isSortingDock || !Number.isFinite(mx)) return 0
      const c = restingCentersRef.current[index]
      if (c === undefined) return 0
      return -maxLift * gaussianWaveWeight(mx - c, waveSigma)
    })
    const waveLiftY = useSpring(rawLiftY, {
      ...feel.dockSpring,
      restDelta: 0.15,
      restSpeed: 0.4,
    })

    // Exact zero-collision horizontal neighbor parting:
    // icons part cleanly like beads on a liquid wave without crowding or clipping!
    const rawPushX = useTransform(mouseX, (mx) => {
      if (!isWave || isDragging || isSortingDock || !Number.isFinite(mx)) return 0
      const centers = restingCentersRef.current
      if (centers.length <= 1 || centers[index] === undefined) return 0

      const extraUnit = baseSize * (maxScale - 1)
      let leftSum = 0
      let rightSum = 0
      for (let j = 0; j < centers.length; j++) {
        if (j === index) continue
        const w = gaussianWaveWeight(mx - centers[j], waveSigma)
        if (w <= 0) continue
        if (j < index) leftSum += extraUnit * w
        else rightSum += extraUnit * w
      }
      return (leftSum - rightSum) * 0.52
    })
    const wavePushX = useSpring(rawPushX, {
      ...feel.dockSpring,
      restDelta: 0.15,
      restSpeed: 0.4,
    })

    // Physical tabletop shadow & reflection coupling driven directly by waveLiftY (pure GPU!)
    const shadowScaleX = useTransform(waveLiftY, [0, -maxLift], [1, 1.42])
    const shadowOpacity = useTransform(
      waveLiftY,
      [0, -maxLift],
      [isLight ? 0.28 : 0.62, isLight ? 0.08 : 0.14]
    )
    const reflectionShiftY = useTransform(waveLiftY, [0, -maxLift], [0, Math.round(maxLift * 0.34)])
    const reflectionOpacity = useTransform(
      waveLiftY,
      [0, -maxLift],
      [isShelf ? 0.52 : 0.36, isShelf ? 0.16 : 0.12]
    )

    const setSlotMergedRef = (el: HTMLDivElement | null) => {
      slotRef.current = el
      registerSlotEl(index, el)
    }

    const triggerWin11TaskbarNudge = (direction: 'up' | 'down') => {
      clickAnimRef.current?.stop()
      clickBounceY.set(0)
      const peakY = direction === 'up' ? -9.5 : 6.5
      clickAnimRef.current = animate(clickBounceY, [0, peakY, 0], {
        duration: direction === 'up' ? 0.27 : 0.24,
        times: [0, 0.4, 1],
        ease: [
          [0.22, 1, 0.36, 1],
          [0.4, 0, 0.2, 1],
        ],
      })
    }

    const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation()
      const restingX =
        restingCentersRef.current[index] ??
        (slotRef.current
          ? slotRef.current.getBoundingClientRect().left + slotRef.current.offsetWidth / 2
          : window.innerWidth / 2)
      if (entry.type === 'app') {
        setJellySettled(true)
        const action = await onClick(entry, restingX, e.shiftKey)
        if (action === 'minimized') {
          triggerWin11TaskbarNudge('down')
        } else if (action === 'activated' || action === 'launched') {
          triggerWin11TaskbarNudge('up')
        }
        return
      }
      onClick(entry, restingX, e.shiftKey)
    }

    const handleMouseEnter = (e: React.MouseEvent<HTMLButtonElement>) => {
      setHovered(true)
      onHoverChange(entry, index)
      if (hoverEffect === 'tilt-3d') {
        const r = e.currentTarget.getBoundingClientRect()
        cachedTiltRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height }
      }
    }

    const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (hoverEffect !== 'tilt-3d') return
      const r = cachedTiltRectRef.current
      if (!r || r.width <= 0 || r.height <= 0) return
      const nx = ((e.clientX - r.left) / r.width - 0.5) * 2
      const ny = ((e.clientY - r.top) / r.height - 0.5) * 2
      rawTiltX.set(-ny * 18)
      rawTiltY.set(nx * 18)
    }

    const handleMouseLeave = () => {
      setHovered(false)
      setJellySettled(false)
      onHoverChange(null, index)
      cachedTiltRectRef.current = null
      rawTiltX.set(0)
      rawTiltY.set(0)
    }

    const handleDragOver = (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes('Files')) {
        e.preventDefault()
        e.stopPropagation()
        if (entry.type === 'group') setDragOverKind('group')
        else if (entry.type === 'app') setDragOverKind('app')
      }
    }

    const handleDrop = (e: React.DragEvent) => {
      setDragOverKind('none')
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        if (entry.type === 'app') {
          onDropFilesOnApp(e.dataTransfer.files, entry)
        } else {
          onDropFiles(e.dataTransfer.files, entry.type === 'group' ? entry.id : null)
        }
      }
    }

    const getHoverTarget = () => {
      if (!hovered || isDragging || isSortingDock) {
        return { y: 0, scaleX: 1, scaleY: 1 }
      }
      switch (hoverEffect) {
        case 'jelly-bounce':
          return jellySettled
            ? { y: -12, scaleX: 1.09, scaleY: 1.09 }
            : {
                y: -12,
                scaleX: [null, 1.18, 0.93, 1.09],
                scaleY: [null, 0.86, 1.17, 1.09],
              }
        case 'float-glow':
          return { y: -10, scaleX: 1.1, scaleY: 1.1 }
        case 'tilt-3d':
          return { y: -8, scaleX: 1.15, scaleY: 1.15 }
        case 'minimal-scale':
          return { y: -4, scaleX: 1.12, scaleY: 1.12 }
        default:
          return { y: 0, scaleX: 1, scaleY: 1 }
      }
    }

    const getNonWaveAnimate = () => getHoverTarget()

    const sortableStyle: React.CSSProperties = {
      transform: CSS.Transform.toString(transform),
      transition,
      zIndex: isDragging ? 40 : hovered ? 25 : 1,
      opacity: isDragging ? 0.6 : 1,
      perspective: hoverEffect === 'tilt-3d' ? 420 : undefined,
    }

    const groupDotColor =
      GROUP_COLOR_MAP[
        (entry.groupColor as GroupColor) in GROUP_COLOR_MAP
          ? (entry.groupColor as GroupColor)
          : 'amber'
      ].dot

    const renderIconGraphic = () => {
      if (entry.type === 'group' || entry.type === 'folder') {
        if (entry.customIcon && entry.iconUrl) {
          return (
            <div className="relative w-[90%] h-[90%] flex items-center justify-center">
              {isActive && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full blur-md opacity-75"
                  style={{ background: groupDotColor }}
                />
              )}
              <img
                src={entry.iconUrl}
                alt={entry.name}
                draggable={false}
                className="relative z-10 w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.38)]"
              />
            </div>
          )
        }
        return (
          <GroupFolderIcon
            color={entry.groupColor || (entry.type === 'folder' ? 'sky' : 'amber')}
            childrenItems={entry.children}
            isOpen={isActive}
            folderIconAnimation={folderIconAnimation}
            isLiveFolder={entry.type === 'folder'}
          />
        )
      }
      if (entry.type === 'search') {
        const gradId = `dock-search-grad-${entry.id}`
        return (
          <svg
            viewBox="0 0 64 64"
            className="w-[88%] h-[88%] overflow-visible drop-shadow-[0_4px_8px_rgba(0,0,0,0.42)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradId} x1="15%" y1="10%" x2="85%" y2="90%">
                <stop offset="0%" stopColor={isActive ? '#7dd3fc' : '#fdba74'} />
                <stop offset="48%" stopColor={isActive ? '#38bdf8' : '#f97316'} />
                <stop offset="100%" stopColor={isActive ? '#2563eb' : '#c2410c'} />
              </linearGradient>
            </defs>
            <line
              x1="41"
              y1="41"
              x2="56"
              y2="56"
              stroke={`url(#${gradId})`}
              strokeWidth="8.2"
              strokeLinecap="round"
            />
            <circle
              cx="27.5"
              cy="27.5"
              r="18"
              fill={isActive ? 'rgba(56,189,248,0.14)' : 'rgba(251,146,60,0.08)'}
              stroke={`url(#${gradId})`}
              strokeWidth="6.8"
            />
            <path
              d="M17.5 21.5 A12 12 0 0 1 28 15.2"
              fill="none"
              stroke="rgba(255,255,255,0.68)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        )
      }
      if (entry.iconUrl) {
        return (
          <img
            src={entry.iconUrl}
            alt={entry.name}
            draggable={false}
            className="w-[90%] h-[90%] object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.38)]"
          />
        )
      }
      return (
        <div
          className={`w-[86%] h-[86%] rounded-[24%] border flex items-center justify-center ${
            isLight
              ? 'bg-slate-900/8 border-slate-900/15 text-slate-700'
              : 'bg-white/16 border-white/25 text-white/90'
          }`}
        >
          <AppWindow className="w-[52%] h-[52%]" />
        </div>
      )
    }

    // Compact draggable vertical glass spacer divider
    if (entry.type === 'spacer') {
      return (
        <div
          ref={setSlotMergedRef}
          style={sortableStyle}
          className="relative flex flex-col items-center justify-end"
        >
          <motion.div
            style={isWave ? { x: wavePushX, willChange: 'transform' } : undefined}
            className="relative flex flex-col items-center justify-end"
          >
            <div
              ref={setNodeRef}
              {...attributes}
              {...listeners}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onContextMenu(e, entry)
              }}
              title="玻璃分隔线（可拖动排序，右键移除）"
              style={{ width: 16, height: baseSize }}
              className="flex items-center justify-center cursor-grab active:cursor-grabbing group"
            >
              <div
                className={`w-[2px] h-[64%] rounded-full transition-all duration-150 ${
                  isLight
                    ? 'bg-slate-900/22 group-hover:bg-sky-500/75 group-hover:w-[3px]'
                    : 'bg-white/28 group-hover:bg-sky-300/85 group-hover:w-[3px]'
                }`}
                style={{
                  boxShadow: isLight
                    ? '1px 0 0 rgba(255,255,255,0.65)'
                    : '0 0 6px rgba(255,255,255,0.22)',
                }}
              />
            </div>
            <div className={showReflection ? (isShelf ? 'h-[17px]' : 'h-[13px]') : 'h-[6px]'} />
          </motion.div>
        </div>
      )
    }

    return (
      <div
        ref={setSlotMergedRef}
        style={sortableStyle}
        className="relative flex flex-col items-center justify-end"
      >
        <motion.div
          style={isWave ? { x: wavePushX, willChange: 'transform' } : undefined}
          className="relative flex flex-col items-center justify-end"
        >
          {/* Soft hover halo cushion for float-glow mode */}
          <AnimatePresence>
            {hoverEffect === 'float-glow' && hovered && !isDragging && !isSortingDock && (
              <motion.div
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={{ duration: 0.16 }}
                className="pointer-events-none absolute bottom-1.5 w-11 h-4 rounded-full blur-md"
                style={{
                  background: isLight ? 'rgba(56, 189, 248, 0.48)' : 'rgba(125, 211, 252, 0.45)',
                }}
              />
            )}
          </AnimatePresence>

          {/* Fixed-height, fixed-width slot: ZERO layout reflow on hover/wave! */}
          <div
            className="relative flex items-end justify-center"
            style={{ width: baseSize, height: baseSize }}
          >
            <motion.button
              ref={setNodeRef}
              type="button"
              {...attributes}
              {...listeners}
              onClick={handleClick}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onContextMenu(e, entry)
              }}
              onMouseEnter={handleMouseEnter}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
              onDragOver={handleDragOver}
              onDragLeave={() => setDragOverKind('none')}
              onDrop={handleDrop}
              style={
                isWave
                  ? {
                      width: baseSize,
                      height: baseSize,
                      scale: waveScale,
                      y: waveLiftY,
                      transformOrigin: 'bottom center',
                      willChange: 'transform',
                    }
                  : hoverEffect === 'tilt-3d'
                    ? {
                        width: baseSize,
                        height: baseSize,
                        rotateX: tiltX,
                        rotateY: tiltY,
                        transformOrigin: 'bottom center',
                        willChange: 'transform',
                      }
                    : {
                        width: baseSize,
                        height: baseSize,
                        transformOrigin: 'bottom center',
                        willChange: 'transform',
                      }
              }
              animate={isWave ? { scaleX: 1, scaleY: 1 } : getNonWaveAnimate()}
              whileTap={{ scaleX: 0.92, scaleY: 0.92, transition: { duration: 0.07, ease: 'easeOut' } }}
              transition={
                hoverEffect === 'jelly-bounce' && hovered
                  ? {
                      y: { type: 'spring', ...feel.spring },
                      scaleX: { duration: 0.4, times: [0, 0.32, 0.66, 1], ease: 'easeInOut' },
                      scaleY: { duration: 0.4, times: [0, 0.32, 0.66, 1], ease: 'easeInOut' },
                    }
                  : { type: 'spring', ...feel.spring }
              }
              className={`relative flex items-center justify-center rounded-[26%] cursor-pointer focus:outline-none ${
                dragOverKind === 'group'
                  ? 'ring-2 ring-sky-400 shadow-[0_0_22px_rgba(56,189,248,0.65)]'
                  : dragOverKind === 'app'
                    ? 'ring-2 ring-emerald-400 shadow-[0_0_22px_rgba(52,211,153,0.7)]'
                    : ''
              }`}
            >
              <motion.div
                className="w-full h-full flex items-center justify-center"
                style={{ y: clickBounceY, willChange: 'transform' }}
              >
                {renderIconGraphic()}
              </motion.div>
            </motion.button>
          </div>

          {/* Grounded tabletop contact shadow — widens & softens dynamically as icon rises on wave crest! */}
          {isShelf && (
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-[14px] rounded-full blur-[2.5px]"
              style={{
                width: Math.round(baseSize * 0.72),
                height: 4,
                scaleX: isWave ? shadowScaleX : hovered ? 1.25 : 1,
                opacity: isWave ? shadowOpacity : hovered ? 0.16 : isLight ? 0.28 : 0.6,
                background: isLight ? 'rgba(15,23,42,0.58)' : 'rgba(0,0,0,0.9)',
                willChange: 'transform, opacity',
              }}
            />
          )}

          {/* GPU-isolated upright-masked bottom reflection — glides & fades naturally with wave elevation! */}
          {showReflection && (
            <motion.div
              aria-hidden="true"
              className={`pointer-events-none relative -mt-[1px] overflow-hidden ${
                isShelf ? 'h-[12px]' : 'h-[8px]'
              }`}
              style={{
                width: Math.round(baseSize * 0.84),
                y: isWave ? reflectionShiftY : 0,
                opacity: isWave
                  ? reflectionOpacity
                  : hovered
                    ? isShelf
                      ? 0.2
                      : 0.16
                    : isShelf
                      ? 0.5
                      : 0.36,
                maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.84) 0%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.84) 0%, transparent 100%)',
                contain: 'strict',
                willChange: 'transform, opacity',
              }}
            >
              <div
                className="w-full flex items-end justify-center"
                style={{
                  height: Math.round(baseSize * 0.72),
                  transform: 'scaleY(-1) translateZ(0)',
                  filter: 'blur(1.2px)',
                }}
              >
                {(entry.type === 'app' || entry.customIcon) && entry.iconUrl ? (
                  <img
                    src={entry.iconUrl}
                    alt=""
                    draggable={false}
                    className="w-full h-full object-contain"
                  />
                ) : entry.type === 'search' ? (
                  <svg viewBox="0 0 64 64" className="w-[88%] h-[88%]" aria-hidden="true">
                    <line
                      x1="41"
                      y1="41"
                      x2="56"
                      y2="56"
                      stroke={isActive ? '#38bdf8' : '#f97316'}
                      strokeWidth="8.2"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="27.5"
                      cy="27.5"
                      r="18"
                      fill="none"
                      stroke={isActive ? '#38bdf8' : '#f97316'}
                      strokeWidth="6.8"
                    />
                  </svg>
                ) : (
                  <div
                    className="w-[78%] h-[68%] rounded-[22%]"
                    style={{
                      background:
                        entry.type === 'group' || entry.type === 'folder'
                          ? groupDotColor
                          : isLight
                            ? 'rgba(100, 116, 139, 0.45)'
                            : 'rgba(255, 255, 255, 0.45)',
                    }}
                  />
                )}
              </div>
            </motion.div>
          )}

          {/* Active overlay pill OR running-app luminous dot */}
          <div className="h-[5px] mt-[1px] flex items-center justify-center gap-0.5">
            {isActive ? (
              <motion.div
                layoutId="dock-active-indicator"
                transition={{ type: 'spring', ...feel.pointerSpring }}
                className={`h-[4px] w-[16px] rounded-full ${
                  isLight
                    ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.75)]'
                    : 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]'
                }`}
              />
            ) : showRunningIndicators && runningCount > 0 ? (
              <motion.div
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                className={`h-[4px] rounded-full ${
                  runningCount > 1 ? 'w-[10px]' : 'w-[4.5px]'
                } ${
                  isLight
                    ? 'bg-sky-500/90 shadow-[0_0_6px_rgba(14,165,233,0.75)]'
                    : 'bg-sky-300 shadow-[0_0_8px_rgba(125,211,252,0.95)]'
                }`}
              />
            ) : null}
          </div>
        </motion.div>
      </div>
    )
  }
)

export const DockBar: React.FC<DockBarProps> = React.memo(
  ({
    items,
    activeGroupId,
    searchOpen,
    settingsOpen,
    hasOpenOverlay,
    dockStyle,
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
    glassElasticity = 0.12,
    shelfLength,
    shelfDepth,
    shelfThickness,
    shelfTilt,
    shelfCustomMaterial,
    shelfMaterial,
    shelfOpacity,
    shelfBlur,
    shelfSpecular,
    waveIntensity,
    cornerStyle,
    baseIconSize,
    hoverEffect,
    folderIconAnimation,
    motionFeel,
    dockLocked,
    isDraggingDock,
    dockOffsetX,
    showReflection,
    showTooltips,
    showRunningIndicators,
    runningApps,
    showRecycleBin,
    recycleBin,
    layoutKey,
    paused = false,
    onBoundsChange,
    dockRef,
    onItemClick,
    onItemContextMenu,
    onDockContextMenu,
    onReorder,
    onDropFiles,
    onDropFilesOnApp,
    onDropFilesToRecycleBin,
    onRecycleBinClick,
    onRecycleBinContextMenu,
    onQuickAddGroup,
    onToggleSettings,
    onStartDockDrag,
    onResetDockPosition,
    onAppHoverPreview,
    registerGroupCenter,
  }) => {
    const mouseX = useMotionValue(Infinity)
    const [dragFileOverDock, setDragFileOverDock] = useState(false)
    const [dragOverRecycleBin, setDragOverRecycleBin] = useState(false)
    const [isSortingDock, setIsSortingDock] = useState(false)
    const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; count?: number } | null>(
      null
    )

    const slotElsRef = useRef<(HTMLDivElement | null)[]>([])
    const restingCentersRef = useRef<number[]>([])
    const dockLeftRef = useRef<number>(0)
    const dockWidthRef = useRef<number>(360)
    const tooltipVisibleRef = useRef(false)
    const hideTooltipTimerRef = useRef<number | null>(null)
    const tablePoolRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
      return () => {
        if (hideTooltipTimerRef.current) window.clearTimeout(hideTooltipTimerRef.current)
      }
    }, [])

    const isLight = resolvedMode === 'light'
    const isShelf = dockStyle === 'glass-shelf'
    const isWave = hoverEffect === 'macos-wave'
    const roundedClass = getCornerRadiusClass(cornerStyle, 'dock')
    const feel = getMotionFeel(motionFeel)

    const intensity = Math.max(0.4, Math.min(1.6, waveIntensity / 100))
    const maxScale = 1 + 0.62 * intensity
    const maxLift = 18 * intensity
    const waveSigma = Math.max(62, baseIconSize * 1.48)

    // Smooth GPU push for right-side divider & utility buttons so rightmost magnified icon never crowds them!
    const rawUtilityPushX = useTransform(mouseX, (mx) => {
      if (!isWave || isSortingDock || !Number.isFinite(mx)) return 0
      const centers = restingCentersRef.current
      if (centers.length === 0) return 0
      const extraUnit = baseIconSize * (maxScale - 1)
      let sum = 0
      for (let j = 0; j < centers.length; j++) {
        sum += extraUnit * gaussianWaveWeight(mx - centers[j], waveSigma)
      }
      return Math.min(28, sum * 0.38)
    })
    const utilityPushX = useSpring(rawUtilityPushX, {
      ...feel.dockSpring,
      restDelta: 0.15,
      restSpeed: 0.4,
    })

    // Subtle pure-GPU horizontal breathing of the 3D glass tabletop / pill under the wave (0 layout reflow!)
    const rawDeckBreathScaleX = useTransform(mouseX, (mx) => {
      if (!isWave || isSortingDock || !Number.isFinite(mx)) return 1
      const centers = restingCentersRef.current
      if (centers.length === 0) return 1
      const extraUnit = baseIconSize * (maxScale - 1)
      let totalExtra = 0
      for (let j = 0; j < centers.length; j++) {
        totalExtra += extraUnit * gaussianWaveWeight(mx - centers[j], waveSigma)
      }
      const baseW = Math.max(220, dockWidthRef.current)
      return 1 + Math.min(0.14, (totalExtra * 0.72) / baseW)
    })
    const deckBreathScaleX = useSpring(rawDeckBreathScaleX, {
      ...feel.dockSpring,
      restDelta: 0.001,
      restSpeed: 0.005,
    })

    // Single-instance spring-gliding Tooltip X
    const rawTooltipX = useMotionValue(0)
    const smoothTooltipX = useSpring(rawTooltipX, {
      stiffness: 460,
      damping: 32,
      restDelta: 0.2,
      restSpeed: 0.5,
    })

    const measureRestingCenters = useCallback(() => {
      const dockEl = dockRef.current
      if (dockEl) {
        const dr = dockEl.getBoundingClientRect()
        dockLeftRef.current = dr.left
        dockWidthRef.current = dr.width
      }
      const next: number[] = []
      for (let i = 0; i < items.length; i++) {
        const el = slotElsRef.current[i]
        if (el) {
          const r = el.getBoundingClientRect()
          next[i] = r.left + r.width / 2
        }
      }
      restingCentersRef.current = next
    }, [dockRef, items.length])

    useLayoutEffect(() => {
      measureRestingCenters()
      const raf = requestAnimationFrame(measureRestingCenters)
      window.addEventListener('resize', measureRestingCenters)
      return () => {
        cancelAnimationFrame(raf)
        window.removeEventListener('resize', measureRestingCenters)
      }
    }, [
      measureRestingCenters,
      items,
      baseIconSize,
      cornerStyle,
      dockStyle,
      shelfLength,
      shelfDepth,
      shelfThickness,
      shelfTilt,
      dockOffsetX,
    ])

    useEffect(() => {
      onBoundsChange?.()
    }, [dockStyle, shelfLength, shelfDepth, shelfThickness, shelfTilt, onBoundsChange])

    // Register resting center getter for every group & live local folder stack
    useEffect(() => {
      const groupIds: string[] = []
      items.forEach((entry, idx) => {
        if (entry.type === 'group' || entry.type === 'folder') {
          groupIds.push(entry.id)
          registerGroupCenter(entry.id, () => {
            const cached = restingCentersRef.current[idx]
            if (typeof cached === 'number' && Number.isFinite(cached)) return cached
            const el = slotElsRef.current[idx]
            if (el) {
              const r = el.getBoundingClientRect()
              return r.left + r.width / 2
            }
            return window.innerWidth / 2
          })
        }
      })
      return () => {
        groupIds.forEach((id) => registerGroupCenter(id, null))
      }
    }, [items, registerGroupCenter])

    const registerSlotEl = useCallback((index: number, el: HTMLDivElement | null) => {
      slotElsRef.current[index] = el
    }, [])

    const handleHoverChange = useCallback(
      (entry: DockEntry | null, idx: number) => {
        if (hideTooltipTimerRef.current) {
          window.clearTimeout(hideTooltipTimerRef.current)
          hideTooltipTimerRef.current = null
        }

        if (!entry) {
          onAppHoverPreview?.(null, 0, 0)
          hideTooltipTimerRef.current = window.setTimeout(() => {
            tooltipVisibleRef.current = false
            setHoveredTooltip(null)
            hideTooltipTimerRef.current = null
          }, 75)
          return
        }

        const centerX = restingCentersRef.current[idx]
        if (typeof centerX === 'number') {
          const relX = centerX - dockLeftRef.current
          if (!tooltipVisibleRef.current) rawTooltipX.jump(relX)
          else rawTooltipX.set(relX)
        }
        const appRunCount = entry.type === 'app' ? (runningApps[entry.id] ?? 0) : 0
        if (entry.type === 'app' && appRunCount >= 2 && typeof centerX === 'number') {
          onAppHoverPreview?.(entry, centerX, appRunCount)
        } else {
          onAppHoverPreview?.(null, 0, 0)
        }
        tooltipVisibleRef.current = true
        setHoveredTooltip({
          label: entry.name,
          count:
            entry.type === 'group' && entry.children && entry.children.length > 0
              ? entry.children.length
              : undefined,
        })
      },
      [rawTooltipX, runningApps, onAppHoverPreview]
    )

    const sensors = useSensors(
      useSensor(PointerSensor, {
        activationConstraint: { distance: 8 },
      })
    )

    const handleDragEnd = (event: DragEndEvent) => {
      setIsSortingDock(false)
      const { active, over } = event
      if (over && active.id !== over.id) {
        onReorder(String(active.id), String(over.id))
      }
      requestAnimationFrame(measureRestingCenters)
    }

    const showSingleTooltip =
      showTooltips && Boolean(hoveredTooltip) && !isSortingDock && !hasOpenOverlay
    const tooltipTopOffset = isWave
      ? -(Math.round(baseIconSize * (maxScale - 1) + maxLift) + 28)
      : -(Math.round(baseIconSize * 0.16) + 34)

    // Effective material & optical params for the 3D Glass Tabletop (follows global or independent custom!)
    const activeShelfMaterial = shelfCustomMaterial ? shelfMaterial : material
    const activeShelfOpacity = shelfCustomMaterial ? shelfOpacity : glassOpacity
    const activeShelfBlur = shelfCustomMaterial ? shelfBlur : blurStrength
    const activeShelfSpecular = shelfCustomMaterial ? shelfSpecular : specularIntensity

    const horizontalShelfPad = Math.max(16, Math.min(96, Math.round(shelfLength)))
    const safeDepth = Math.max(32, Math.min(92, Math.round(shelfDepth)))
    const safeThickness = Math.max(2, Math.min(18, Math.round(shelfThickness)))
    const safeTilt = Math.max(24, Math.min(64, Math.round(shelfTilt)))
    const shelfTotalHeight = safeDepth + safeThickness

    const dockItemsContent = (
      <>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => {
            setIsSortingDock(true)
            if (hideTooltipTimerRef.current) {
              window.clearTimeout(hideTooltipTimerRef.current)
              hideTooltipTimerRef.current = null
            }
            tooltipVisibleRef.current = false
            setHoveredTooltip(null)
            mouseX.set(Infinity)
          }}
          onDragCancel={() => setIsSortingDock(false)}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={items.map((i) => i.id)} strategy={horizontalListSortingStrategy}>
            <div className="flex items-end gap-2.5">
              {items.map((entry, idx) => {
                const isActive =
                  ((entry.type === 'group' || entry.type === 'folder') && entry.id === activeGroupId) ||
                  (entry.type === 'search' && searchOpen)

                return (
                  <SortableDockItem
                    key={entry.id}
                    entry={entry}
                    index={idx}
                    restingCentersRef={restingCentersRef}
                    mouseX={mouseX}
                    baseSize={baseIconSize}
                    waveIntensity={waveIntensity}
                    hoverEffect={hoverEffect}
                    folderIconAnimation={folderIconAnimation}
                    motionFeel={motionFeel}
                    showReflection={showReflection}
                    showRunningIndicators={showRunningIndicators}
                    runningCount={runningApps[entry.id] ?? 0}
                    isSortingDock={isSortingDock}
                    isShelf={isShelf}
                    isActive={isActive}
                    isLight={isLight}
                    onHoverChange={handleHoverChange}
                    onClick={onItemClick}
                    onContextMenu={onItemContextMenu}
                    onDropFiles={onDropFiles}
                    onDropFilesOnApp={onDropFilesOnApp}
                    registerSlotEl={registerSlotEl}
                  />
                )
              })}
            </div>
          </SortableContext>
        </DndContext>

        {/* Right-side divider + utility buttons glide gracefully out of the wave's way */}
        <motion.div
          style={isWave ? { x: utilityPushX, willChange: 'transform' } : undefined}
          className="flex items-end"
        >
          <div
            className={`ml-2.5 mr-2 self-end mb-[18px] h-7 w-[1px] rounded-full ${
              isLight ? 'bg-slate-900/18' : 'bg-white/24'
            }`}
          />

          <div className="flex items-center gap-1.5 self-end pb-[12px]">
            {showRecycleBin && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.14, y: -4 }}
                whileTap={{ scale: 0.9 }}
                transition={{ type: 'spring', ...feel.spring }}
                onClick={(e) => {
                  e.stopPropagation()
                  onRecycleBinClick()
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  onRecycleBinContextMenu(e)
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) {
                    e.preventDefault()
                    e.stopPropagation()
                    setDragOverRecycleBin(true)
                  }
                }}
                onDragLeave={() => setDragOverRecycleBin(false)}
                onDrop={(e) => {
                  setDragOverRecycleBin(false)
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    e.preventDefault()
                    e.stopPropagation()
                    onDropFilesToRecycleBin(e.dataTransfer.files)
                  }
                }}
                title={
                  recycleBin.itemCount > 0
                    ? `回收站（${recycleBin.itemCount} 项，${(recycleBin.sizeBytes / 1024 / 1024).toFixed(1)} MB）· 拖入文件可移至回收站，右键清空`
                    : '回收站（空）· 拖入文件可移至回收站'
                }
                style={{
                  width: Math.min(44, Math.max(36, Math.round(baseIconSize * 0.84))),
                  height: Math.min(44, Math.max(36, Math.round(baseIconSize * 0.84))),
                }}
                className={`relative rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
                  dragOverRecycleBin ? 'bg-rose-500/25 ring-2 ring-rose-400' : ''
                }`}
              >
                <RecycleBinIcon
                  itemCount={recycleBin.itemCount}
                  isLight={isLight}
                  isDragOver={dragOverRecycleBin}
                />
              </motion.button>
            )}

            <motion.button
              type="button"
              whileHover={{ scale: 1.15, y: -3 }}
              whileTap={{ scale: 0.9 }}
              transition={{ type: 'spring', ...feel.spring }}
              onClick={(e) => {
                e.stopPropagation()
                onQuickAddGroup()
              }}
              title="新建分组"
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                isLight
                  ? 'text-slate-700/85 hover:text-slate-950 hover:bg-slate-900/8'
                  : 'text-white/80 hover:text-white hover:bg-white/12'
              }`}
            >
              <Plus className="w-[18px] h-[18px] drop-shadow-[0_2px_6px_rgba(0,0,0,0.4)]" strokeWidth={2.3} />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.15, y: -3 }}
              whileTap={{ scale: 0.9 }}
              transition={{ type: 'spring', ...feel.spring }}
              onClick={(e) => {
                e.stopPropagation()
                onToggleSettings()
              }}
              title="材质、动效与设置"
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                settingsOpen
                  ? 'text-sky-400 bg-sky-500/18 shadow-[0_0_14px_rgba(56,189,248,0.45)]'
                  : isLight
                    ? 'text-slate-700/85 hover:text-slate-950 hover:bg-slate-900/8'
                    : 'text-white/80 hover:text-white hover:bg-white/12'
              }`}
            >
              <SlidersHorizontal className="w-[18px] h-[18px] drop-shadow-[0_2px_6px_rgba(0,0,0,0.4)]" strokeWidth={2.1} />
            </motion.button>
          </div>
        </motion.div>
      </>
    )

    const shelfFrontEdgeBackground =
      activeShelfMaterial === 'liquid-prism' ||
      activeShelfMaterial === 'aurora-prism' ||
      dispersionStrength >= 55
        ? isLight
          ? 'linear-gradient(90deg, rgba(186,230,253,0.92) 0%, rgba(255,255,255,0.96) 36%, rgba(233,213,255,0.92) 70%, rgba(251,207,232,0.92) 100%)'
          : 'linear-gradient(90deg, rgba(56,189,248,0.68) 0%, rgba(255,255,255,0.64) 38%, rgba(167,139,250,0.68) 72%, rgba(244,114,182,0.62) 100%)'
        : activeShelfMaterial === 'liquid-mercury'
          ? isLight
            ? 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(203,213,225,0.9) 100%)'
            : 'linear-gradient(180deg, rgba(248,250,252,0.78) 0%, rgba(100,116,139,0.56) 100%)'
          : activeShelfMaterial === 'obsidian-ceramic'
            ? isLight
              ? 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(215,222,232,0.95) 100%)'
              : 'linear-gradient(180deg, rgba(64,68,78,0.95) 0%, rgba(18,20,25,0.98) 100%)'
            : isLight
              ? 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(218,234,252,0.78) 58%, rgba(186,214,244,0.88) 100%)'
              : 'linear-gradient(180deg, rgba(255,255,255,0.58) 0%, rgba(148,186,232,0.3) 52%, rgba(15,23,42,0.72) 100%)'

    return (
      <div
        onMouseMove={(e) => {
          mouseX.set(e.clientX)
          if (tablePoolRef.current) {
            const relX = e.clientX - dockLeftRef.current - 90
            tablePoolRef.current.style.opacity = '1'
            tablePoolRef.current.style.transform = `translate3d(${relX}px, 0, 0)`
          }
        }}
        onMouseLeave={() => {
          mouseX.set(Infinity)
          onAppHoverPreview?.(null, 0, 0)
          if (tablePoolRef.current) tablePoolRef.current.style.opacity = '0'
          if (hideTooltipTimerRef.current) {
            window.clearTimeout(hideTooltipTimerRef.current)
            hideTooltipTimerRef.current = null
          }
          tooltipVisibleRef.current = false
          setHoveredTooltip(null)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          onDockContextMenu(e)
        }}
        onPointerDown={(e) => {
          if (dockLocked || e.button !== 0) return
          const target = e.target as HTMLElement | null
          if (!target) return
          if (target.closest('button, [role="button"], input, [data-no-dock-drag]')) return
          onStartDockDrag(e)
        }}
        onDoubleClick={(e) => {
          if (dockLocked) return
          const target = e.target as HTMLElement | null
          if (!target) return
          if (target.closest('button, [role="button"], input, [data-no-dock-drag]')) return
          onResetDockPosition()
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            setDragFileOverDock(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragFileOverDock(false)
          }
        }}
        onDrop={(e) => {
          setDragFileOverDock(false)
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault()
            onDropFiles(e.dataTransfer.files, null)
          }
        }}
        className={`relative flex items-end justify-center ${
          dockLocked ? '' : isDraggingDock ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Single-instance spring-gliding Tooltip */}
        <AnimatePresence>
          {showSingleTooltip && hoveredTooltip && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.94, transition: feel.fastExit }}
              transition={{ type: 'spring', ...feel.pointerSpring }}
              style={{
                left: 0,
                top: tooltipTopOffset,
                x: smoothTooltipX,
                willChange: 'transform, opacity',
              }}
              className="pointer-events-none absolute z-30 -translate-x-1/2"
            >
              <div
                className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium tracking-wide shadow-lg border ${
                  isLight
                    ? 'bg-white/94 text-slate-800 border-white/95'
                    : 'bg-slate-900/92 text-white/95 border-white/20'
                }`}
              >
                {hoveredTooltip.label}
                {hoveredTooltip.count !== undefined && (
                  <span className="ml-1 opacity-60">({hoveredTooltip.count})</span>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {isShelf ? (
          /* === 3D Glass Tabletop Shelf Mode (fully customizable length, depth, thickness, tilt, material) === */
          <div ref={dockRef} className="relative flex items-end justify-center">
            {/* 3D Perspective Glass Table Deck behind lower half of icons (subtle GPU scaleX wave breathing) */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0"
              style={{
                height: shelfTotalHeight,
                perspective: '420px',
                perspectiveOrigin: '50% 100%',
                scaleX: isWave ? deckBreathScaleX : 1,
                transformOrigin: '50% 100%',
                willChange: 'transform',
              }}
            >
              {/* Soft grounded tabletop drop shadow */}
              <div
                className="absolute inset-x-3 -bottom-2 h-4 rounded-full blur-md"
                style={{
                  background: isLight ? 'rgba(15,23,42,0.22)' : 'rgba(0,0,0,0.66)',
                }}
              />

              {/* Tilted 3D LiquidGlass Tabletop Surface */}
              <div
                className="absolute inset-x-0"
                style={{
                  bottom: safeThickness,
                  height: Math.round(safeDepth * 1.28),
                  transform: `rotateX(${safeTilt}deg)`,
                  transformOrigin: '50% 100%',
                }}
              >
                <LiquidGlassSurface
                  material={activeShelfMaterial}
                  resolvedMode={resolvedMode}
                  backdropUrl={backdropUrl}
                  backdropMode={backdropMode}
                  viewport={viewport}
                  opacity={activeShelfOpacity}
                  blurStrength={activeShelfBlur}
                  refractionStrength={refractionStrength}
                  dispersionStrength={dispersionStrength}
                  specularIntensity={activeShelfSpecular}
                  saturationBoost={saturationBoost}
                  elasticity={0}
                  roundedClass="rounded-t-[18px] rounded-b-[10px]"
                  layoutKey={layoutKey}
                  paused={paused}
                  disableSvgRefract={isWave || isDraggingDock}
                  onBoundsChange={onBoundsChange}
                  className={`w-full h-full transition-shadow duration-200 ${
                    dragFileOverDock
                      ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]'
                      : ''
                  }`}
                  contentClassName="w-full h-full relative overflow-hidden rounded-[inherit]"
                >
                  {/* Specular tabletop sheen line across horizontal glass deck */}
                  <div
                    className="w-full h-full"
                    style={{
                      opacity: Math.min(1, activeShelfSpecular / 100),
                      background: isLight
                        ? 'linear-gradient(180deg, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.06) 46%, rgba(255,255,255,0.3) 100%)'
                        : 'linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.02) 48%, rgba(255,255,255,0.16) 100%)',
                    }}
                  />

                  {/* RuanMei-style tabletop cursor light pool gliding directly beneath the wave crest */}
                  <div
                    ref={tablePoolRef}
                    className="pointer-events-none absolute top-0 bottom-0 left-0 w-[180px] transition-opacity duration-200"
                    style={{
                      opacity: 0,
                      willChange: 'transform, opacity',
                      background: isLight
                        ? 'radial-gradient(ellipse at 50% 60%, rgba(255,255,255,0.82) 0%, rgba(186,230,253,0.3) 45%, transparent 72%)'
                        : 'radial-gradient(ellipse at 50% 60%, rgba(255,255,255,0.34) 0%, rgba(125,211,252,0.18) 45%, transparent 72%)',
                    }}
                  />
                </LiquidGlassSurface>
              </div>

              {/* Polished Front Cut-Glass Thickness Bevel Edge (customizable 2px..18px!) */}
              <div
                className="absolute inset-x-[1px] bottom-0 rounded-b-[10px] rounded-t-[2px] overflow-hidden"
                style={{
                  height: safeThickness,
                  background: shelfFrontEdgeBackground,
                  boxShadow: isLight
                    ? 'inset 0 1px 0 rgba(255,255,255,0.98), inset 0 -1px 0 rgba(148,163,184,0.35), 0 4px 12px rgba(15,23,42,0.18)'
                    : 'inset 0 1px 0 rgba(255,255,255,0.78), inset 0 -1px 0 rgba(0,0,0,0.45), 0 6px 18px rgba(0,0,0,0.68)',
                }}
              >
                {/* Internal cut-glass crystal refraction highlight band */}
                <div
                  className="w-full h-[42%]"
                  style={{
                    opacity: Math.min(1, activeShelfSpecular / 100),
                    background:
                      'linear-gradient(90deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.72) 50%, rgba(255,255,255,0.18) 100%)',
                  }}
                />
              </div>
            </motion.div>

            {/* Standing Foreground Icons on top of the 3D glass table */}
            <div
              className="relative z-10 flex items-end gap-2.5 pt-1"
              style={{
                paddingLeft: horizontalShelfPad,
                paddingRight: horizontalShelfPad,
                paddingBottom: Math.max(8, safeThickness + 2),
              }}
            >
              {dockItemsContent}
            </div>
          </div>
        ) : (
          /* === Modern Floating Glass Pill Mode === */
          <LiquidGlassSurface
            surfaceRef={dockRef}
            material={material}
            resolvedMode={resolvedMode}
            backdropUrl={backdropUrl}
            backdropMode={backdropMode}
            viewport={viewport}
            opacity={glassOpacity}
            blurStrength={blurStrength}
            refractionStrength={refractionStrength}
            dispersionStrength={dispersionStrength}
            specularIntensity={specularIntensity}
            saturationBoost={saturationBoost}
            elasticity={glassElasticity}
            roundedClass={roundedClass}
            layoutKey={layoutKey}
            paused={paused}
            disableSvgRefract={isWave || isDraggingDock}
            onBoundsChange={onBoundsChange}
            allowOverflow
            className={`transition-shadow duration-200 ${
              dragFileOverDock ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]' : ''
            }`}
            contentClassName="flex items-end gap-2.5 px-5 pt-2.5 pb-1.5"
          >
            {dockItemsContent}
          </LiquidGlassSurface>
        )}
      </div>
    )
  }
)
