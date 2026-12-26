import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AnimatePresence,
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
import { AppWindow, Plus, Search, SlidersHorizontal } from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockEntry,
  DockStyle,
  GlassMaterial,
  GroupColor,
  HoverEffect,
  MotionFeel,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GroupFolderIcon, GROUP_COLOR_MAP } from './GroupFolderIcon'

const WAVE_SPREAD = 136
const WAVE_MAX_SCALE = 1.4
const WAVE_PUSH_FACTOR = 0.4
const WAVE_NEIGHBOR_RADIUS = WAVE_SPREAD * 1.85

function bellWeight(distance: number): number {
  const ad = Math.abs(distance)
  if (ad >= WAVE_SPREAD) return 0
  const c = Math.cos((ad / WAVE_SPREAD) * Math.PI * 0.5)
  return c * c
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
  cornerStyle: CornerStyle
  baseIconSize: number
  hoverEffect: HoverEffect
  motionFeel: MotionFeel
  showReflection: boolean
  showTooltips: boolean
  layoutKey?: string | number
  paused?: boolean
  onBoundsChange?: () => void
  dockRef: React.RefObject<HTMLDivElement | null>
  onItemClick: (entry: DockEntry, restingCenterX: number) => void
  onItemContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onDockContextMenu: (e: React.MouseEvent) => void
  onReorder: (activeId: string, overId: string) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  onQuickAddGroup: () => void
  onToggleSettings: () => void
  registerGroupCenter: (groupId: string, getCenterX: (() => number) | null) => void
}

interface SortableDockItemProps {
  entry: DockEntry
  index: number
  restingCentersRef: React.MutableRefObject<number[]>
  mouseX: MotionValue<number>
  baseSize: number
  hoverEffect: HoverEffect
  motionFeel: MotionFeel
  showReflection: boolean
  isSortingDock: boolean
  isShelf: boolean
  isActive: boolean
  isLight: boolean
  onHoverChange: (entry: DockEntry | null, index: number) => void
  onClick: (entry: DockEntry, restingCenterX: number) => void
  onContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  registerSlotEl: (index: number, el: HTMLDivElement | null) => void
}

const SortableDockItem: React.FC<SortableDockItemProps> = React.memo(
  ({
    entry,
    index,
    restingCentersRef,
    mouseX,
    baseSize,
    hoverEffect,
    motionFeel,
    showReflection,
    isSortingDock,
    isShelf,
    isActive,
    isLight,
    onHoverChange,
    onClick,
    onContextMenu,
    onDropFiles,
    registerSlotEl,
  }) => {
    const slotRef = useRef<HTMLDivElement | null>(null)
    const cachedTiltRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
      null
    )
    const bounceTimerRef = useRef<number | null>(null)

    const [hovered, setHovered] = useState(false)
    const [dragOverGroup, setDragOverGroup] = useState(false)
    const [bouncing, setBouncing] = useState(false)
    const [jellySettled, setJellySettled] = useState(false)

    const feel = getMotionFeel(motionFeel)

    // Zero-rerender 3D tilt springs with crisp restDelta
    const rawTiltX = useMotionValue(0)
    const rawTiltY = useMotionValue(0)
    const tiltX = useSpring(rawTiltX, { stiffness: 320, damping: 22, restDelta: 0.05, restSpeed: 0.1 })
    const tiltY = useSpring(rawTiltY, { stiffness: 320, damping: 22, restDelta: 0.05, restSpeed: 0.1 })

    useEffect(() => {
      return () => {
        if (bounceTimerRef.current) window.clearTimeout(bounceTimerRef.current)
      }
    }, [])

    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
      id: entry.id,
    })

    // 100% Pure-GPU 240fps macOS Wave:
    // ZERO getBoundingClientRect() on mousemove + ZERO width/height/marginTop reflow!
    const isWave = hoverEffect === 'macos-wave'

    const rawScale = useTransform(mouseX, (mx) => {
      if (!isWave || isDragging || isSortingDock || !Number.isFinite(mx)) return 1
      const c = restingCentersRef.current[index]
      if (c === undefined) return 1
      const w = bellWeight(mx - c)
      return 1 + (WAVE_MAX_SCALE - 1) * w
    })
    const waveScale = useSpring(rawScale, feel.dockSpring)

    const rawLiftY = useTransform(mouseX, (mx) => {
      if (!isWave || isDragging || isSortingDock || !Number.isFinite(mx)) return 0
      const c = restingCentersRef.current[index]
      if (c === undefined) return 0
      return -4 * bellWeight(mx - c)
    })
    const waveLiftY = useSpring(rawLiftY, {
      ...feel.dockSpring,
      restDelta: 0.15,
      restSpeed: 0.4,
    })

    // Locally attenuated pure-GPU horizontal neighbor push:
    // keeps nearby neighbors collision-free while distant icons stay rock-steady & edge icons never clip the divider!
    const rawPushX = useTransform(mouseX, (mx) => {
      if (!isWave || isDragging || isSortingDock || !Number.isFinite(mx)) return 0
      const centers = restingCentersRef.current
      const myCenter = centers[index]
      if (centers.length <= 1 || myCenter === undefined) return 0

      const distMe = Math.abs(mx - myCenter)
      if (distMe >= WAVE_NEIGHBOR_RADIUS) return 0
      const attenCos = Math.cos((distMe / WAVE_NEIGHBOR_RADIUS) * Math.PI * 0.5)
      const attenuation = attenCos * attenCos

      const extraUnit = baseSize * (WAVE_MAX_SCALE - 1) * WAVE_PUSH_FACTOR
      let leftSum = 0
      let rightSum = 0
      for (let j = 0; j < centers.length; j++) {
        if (j === index) continue
        const w = bellWeight(mx - centers[j])
        if (w <= 0) continue
        if (j < index) leftSum += extraUnit * w
        else rightSum += extraUnit * w
      }
      let shift = (leftSum - rightSum) * 0.5 * attenuation
      // Soft clamp outward drift on first/last Dock items so they stay cleanly inside the glass pill & divider cushion
      if (index === 0 && shift < -8) shift = -8
      if (index === centers.length - 1 && shift > 8) shift = 8
      return shift
    })
    const wavePushX = useSpring(rawPushX, {
      ...feel.dockSpring,
      restDelta: 0.15,
      restSpeed: 0.4,
    })

    const setSlotMergedRef = (el: HTMLDivElement | null) => {
      slotRef.current = el
      registerSlotEl(index, el)
    }

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation()
      if (entry.type === 'app') {
        if (bounceTimerRef.current) window.clearTimeout(bounceTimerRef.current)
        setJellySettled(true)
        setBouncing(true)
        bounceTimerRef.current = window.setTimeout(() => {
          setBouncing(false)
          bounceTimerRef.current = null
        }, 420)
      }
      const restingX =
        restingCentersRef.current[index] ??
        (slotRef.current
          ? slotRef.current.getBoundingClientRect().left + slotRef.current.offsetWidth / 2
          : window.innerWidth / 2)
      onClick(entry, restingX)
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
        if (entry.type === 'group') setDragOverGroup(true)
      }
    }

    const handleDrop = (e: React.DragEvent) => {
      setDragOverGroup(false)
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        onDropFiles(e.dataTransfer.files, entry.type === 'group' ? entry.id : null)
      }
    }

    // Seamless current-state takeoff using [null, ...] — ZERO snap-jump on interrupt/click!
    const getHoverTarget = () => {
      if (!hovered || isDragging || isSortingDock) {
        return { y: 0, scaleX: 1, scaleY: 1 }
      }
      switch (hoverEffect) {
        case 'jelly-bounce':
          return jellySettled
            ? { y: -11, scaleX: 1.08, scaleY: 1.08 }
            : {
                y: -11,
                scaleX: [null, 1.16, 0.94, 1.08],
                scaleY: [null, 0.88, 1.16, 1.08],
              }
        case 'float-glow':
          return { y: -9, scaleX: 1.09, scaleY: 1.09 }
        case 'tilt-3d':
          return { y: -7, scaleX: 1.14, scaleY: 1.14 }
        case 'minimal-scale':
          return { y: -3, scaleX: 1.11, scaleY: 1.11 }
        default:
          return { y: 0, scaleX: 1, scaleY: 1 }
      }
    }

    const getNonWaveAnimate = () => {
      if (bouncing) {
        const rest = getHoverTarget()
        const restY = typeof rest.y === 'number' ? rest.y : 0
        const restS = typeof rest.scaleX === 'number' ? rest.scaleX : 1.08
        return {
          y: [null, restY - 11, restY + 1, restY],
          scaleX: [null, restS * 1.06, restS * 0.97, restS],
          scaleY: [null, restS * 1.06, restS * 0.97, restS],
        }
      }
      return getHoverTarget()
    }

    const sortableStyle: React.CSSProperties = {
      transform: CSS.Transform.toString(transform),
      transition,
      zIndex: isDragging ? 40 : hovered ? 20 : 1,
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
      if (entry.type === 'group') {
        return (
          <GroupFolderIcon
            color={entry.groupColor}
            childrenItems={entry.children}
            isOpen={isActive}
          />
        )
      }
      if (entry.type === 'search') {
        return (
          <div
            className="w-[88%] h-[88%] rounded-[28%] flex items-center justify-center transition-colors duration-200"
            style={{
              background: isActive
                ? 'linear-gradient(145deg, #38bdf8, #2563eb)'
                : 'linear-gradient(145deg, rgba(251,146,60,0.96), rgba(234,88,12,0.96))',
              boxShadow:
                'inset 0 1.5px 0 rgba(255,255,255,0.62), 0 6px 14px rgba(0,0,0,0.34)',
            }}
          >
            <Search className="w-[54%] h-[54%] text-white drop-shadow-xs" strokeWidth={2.5} />
          </div>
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
              onDragLeave={() => setDragOverGroup(false)}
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
              animate={
                isWave
                  ? bouncing
                    ? { scaleX: [null, 1.12, 0.97, 1], scaleY: [null, 1.12, 0.97, 1] }
                    : { scaleX: 1, scaleY: 1 }
                  : getNonWaveAnimate()
              }
              whileTap={{ scaleX: 0.88, scaleY: 0.88, transition: { duration: 0.08 } }}
              transition={
                bouncing
                  ? { duration: 0.36, times: [0, 0.38, 0.72, 1], ease: 'easeInOut' }
                  : hoverEffect === 'jelly-bounce' && hovered
                    ? {
                        y: { type: 'spring', ...feel.spring },
                        scaleX: { duration: 0.4, times: [0, 0.32, 0.66, 1], ease: 'easeInOut' },
                        scaleY: { duration: 0.4, times: [0, 0.32, 0.66, 1], ease: 'easeInOut' },
                      }
                    : { type: 'spring', ...feel.spring }
              }
              className={`relative flex items-center justify-center rounded-[26%] cursor-pointer focus:outline-none ${
                dragOverGroup
                  ? 'ring-2 ring-sky-400 shadow-[0_0_22px_rgba(56,189,248,0.65)]'
                  : ''
              }`}
            >
              {renderIconGraphic()}
            </motion.button>
          </div>

          {/* Grounded tabletop contact shadow in 3D glass-shelf mode */}
          {isShelf && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-[1px] rounded-full blur-[2.5px] transition-opacity duration-200"
              style={{
                width: Math.round(baseSize * 0.72),
                height: 4,
                opacity: hovered ? 0.18 : isLight ? 0.24 : 0.56,
                background: isLight ? 'rgba(15,23,42,0.55)' : 'rgba(0,0,0,0.85)',
              }}
            />
          )}

          {/* GPU-isolated upright-masked bottom reflection */}
          {showReflection && (
            <div
              aria-hidden="true"
              className={`pointer-events-none relative -mt-[1px] overflow-hidden transition-opacity duration-200 ${
                isShelf ? 'h-[11px]' : 'h-[8px]'
              }`}
              style={{
                width: Math.round(baseSize * 0.84),
                opacity: hovered ? (isShelf ? 0.2 : 0.16) : isShelf ? 0.48 : 0.36,
                maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.82) 0%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.82) 0%, transparent 100%)',
                contain: 'strict',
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
                {entry.type === 'app' && entry.iconUrl ? (
                  <img
                    src={entry.iconUrl}
                    alt=""
                    draggable={false}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div
                    className="w-[74%] h-[9px] rounded-full"
                    style={{
                      background:
                        entry.type === 'search'
                          ? isActive
                            ? 'rgba(56, 189, 248, 0.85)'
                            : 'rgba(249, 115, 22, 0.82)'
                          : entry.type === 'group'
                            ? groupDotColor
                            : isLight
                              ? 'rgba(100, 116, 139, 0.45)'
                              : 'rgba(255, 255, 255, 0.45)',
                    }}
                  />
                )}
              </div>
            </div>
          )}

          {/* Active luminous indicator pill */}
          <div className="h-[5px] mt-[1px] flex items-center justify-center">
            {isActive && (
              <motion.div
                layoutId="dock-active-indicator"
                transition={{ type: 'spring', ...feel.pointerSpring }}
                className={`h-[4px] w-[16px] rounded-full ${
                  isLight
                    ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.75)]'
                    : 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]'
                }`}
              />
            )}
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
    cornerStyle,
    baseIconSize,
    hoverEffect,
    motionFeel,
    showReflection,
    showTooltips,
    layoutKey,
    paused = false,
    onBoundsChange,
    dockRef,
    onItemClick,
    onItemContextMenu,
    onDockContextMenu,
    onReorder,
    onDropFiles,
    onQuickAddGroup,
    onToggleSettings,
    registerGroupCenter,
  }) => {
    const mouseX = useMotionValue(Infinity)
    const [dragFileOverDock, setDragFileOverDock] = useState(false)
    const [isSortingDock, setIsSortingDock] = useState(false)
    const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; count?: number } | null>(
      null
    )

    const slotElsRef = useRef<(HTMLDivElement | null)[]>([])
    const restingCentersRef = useRef<number[]>([])
    const dockLeftRef = useRef<number>(0)
    const tooltipVisibleRef = useRef(false)
    const hideTooltipTimerRef = useRef<number | null>(null)

    useEffect(() => {
      return () => {
        if (hideTooltipTimerRef.current) window.clearTimeout(hideTooltipTimerRef.current)
      }
    }, [])

    const isLight = resolvedMode === 'light'
    const isShelf = dockStyle === 'glass-shelf'
    const roundedClass = getCornerRadiusClass(cornerStyle, 'dock')
    const feel = getMotionFeel(motionFeel)

    // Single-instance spring-gliding Tooltip X (relative to dock wrapper center/left)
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
        dockLeftRef.current = dockEl.getBoundingClientRect().left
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
    }, [measureRestingCenters, items, baseIconSize, cornerStyle, dockStyle])

    useEffect(() => {
      onBoundsChange?.()
    }, [dockStyle, onBoundsChange])

    // Register resting center getter for every group so GroupDrawer pointer arrow never drifts mid-wave
    useEffect(() => {
      const groupIds: string[] = []
      items.forEach((entry, idx) => {
        if (entry.type === 'group') {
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

    // Permanently stable callback -> never breaks React.memo(SortableDockItem);
    // 75ms leave grace bridges the 10px icon gap so single Tooltip glides smoothly without flash-unmount!
    const handleHoverChange = useCallback(
      (entry: DockEntry | null, idx: number) => {
        if (hideTooltipTimerRef.current) {
          window.clearTimeout(hideTooltipTimerRef.current)
          hideTooltipTimerRef.current = null
        }

        if (!entry) {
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
        tooltipVisibleRef.current = true
        setHoveredTooltip({
          label: entry.name,
          count:
            entry.type === 'group' && entry.children && entry.children.length > 0
              ? entry.children.length
              : undefined,
        })
      },
      [rawTooltipX]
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
    const tooltipTopOffset =
      hoverEffect === 'macos-wave'
        ? -(Math.round(baseIconSize * (WAVE_MAX_SCALE - 1)) + 34)
        : -(Math.round(baseIconSize * 0.14) + 32)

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
                  (entry.type === 'group' && entry.id === activeGroupId) ||
                  (entry.type === 'search' && searchOpen)

                return (
                  <SortableDockItem
                    key={entry.id}
                    entry={entry}
                    index={idx}
                    restingCentersRef={restingCentersRef}
                    mouseX={mouseX}
                    baseSize={baseIconSize}
                    hoverEffect={hoverEffect}
                    motionFeel={motionFeel}
                    showReflection={showReflection}
                    isSortingDock={isSortingDock}
                    isShelf={isShelf}
                    isActive={isActive}
                    isLight={isLight}
                    onHoverChange={handleHoverChange}
                    onClick={onItemClick}
                    onContextMenu={onItemContextMenu}
                    onDropFiles={onDropFiles}
                    registerSlotEl={registerSlotEl}
                  />
                )
              })}
            </div>
          </SortableContext>
        </DndContext>

        {/* Glass hairline divider with generous left cushion for magnified last icon */}
        <div
          className={`ml-2.5 mr-1 self-end mb-[18px] h-7 w-[1px] rounded-full ${
            isLight ? 'bg-slate-900/18' : 'bg-white/24'
          }`}
        />

        {/* Minimal utility buttons */}
        <div className="flex items-center gap-1.5 self-end pb-[12px]">
          <motion.button
            type="button"
            whileHover={{ scale: 1.12, y: -2 }}
            whileTap={{ scale: 0.9 }}
            transition={{ type: 'spring', ...feel.spring }}
            onClick={(e) => {
              e.stopPropagation()
              onQuickAddGroup()
            }}
            title="新建分组"
            className={`w-9 h-9 rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
              isLight
                ? 'bg-white/55 hover:bg-white/80 text-slate-800 border border-white/70 shadow-xs'
                : 'bg-white/12 hover:bg-white/22 text-white/90 border border-white/18 shadow-xs'
            }`}
          >
            <Plus className="w-4 h-4" strokeWidth={2.2} />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.12, y: -2 }}
            whileTap={{ scale: 0.9 }}
            transition={{ type: 'spring', ...feel.spring }}
            onClick={(e) => {
              e.stopPropagation()
              onToggleSettings()
            }}
            title="材质、动效与设置"
            className={`w-9 h-9 rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
              settingsOpen
                ? 'bg-sky-500/92 text-white shadow-[0_0_14px_rgba(56,189,248,0.58)]'
                : isLight
                  ? 'bg-white/55 hover:bg-white/80 text-slate-800 border border-white/70 shadow-xs'
                  : 'bg-white/12 hover:bg-white/22 text-white/90 border border-white/18 shadow-xs'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" strokeWidth={2} />
          </motion.button>
        </div>
      </>
    )

    const shelfFrontEdgeBackground =
      material === 'liquid-prism' || material === 'aurora-prism'
        ? isLight
          ? 'linear-gradient(90deg, rgba(186,230,253,0.92) 0%, rgba(255,255,255,0.95) 36%, rgba(233,213,255,0.92) 70%, rgba(251,207,232,0.92) 100%)'
          : 'linear-gradient(90deg, rgba(56,189,248,0.62) 0%, rgba(255,255,255,0.58) 38%, rgba(167,139,250,0.62) 72%, rgba(244,114,182,0.56) 100%)'
        : material === 'liquid-mercury'
          ? isLight
            ? 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(203,213,225,0.88) 100%)'
            : 'linear-gradient(180deg, rgba(248,250,252,0.72) 0%, rgba(100,116,139,0.52) 100%)'
          : material === 'obsidian-ceramic'
            ? isLight
              ? 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(215,222,232,0.94) 100%)'
              : 'linear-gradient(180deg, rgba(64,68,78,0.94) 0%, rgba(18,20,25,0.98) 100%)'
            : isLight
              ? 'linear-gradient(180deg, rgba(255,255,255,0.95) 0%, rgba(218,234,252,0.76) 100%)'
              : 'linear-gradient(180deg, rgba(255,255,255,0.54) 0%, rgba(148,186,232,0.28) 55%, rgba(15,23,42,0.68) 100%)'

    return (
      <div
        onMouseMove={(e) => mouseX.set(e.clientX)}
        onMouseLeave={() => {
          mouseX.set(Infinity)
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
        className="relative flex items-end justify-center"
      >
        {/* Single-instance spring-gliding Tooltip (zero mount/unmount churn when sweeping across icons!) */}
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
          /* === 3D Glass Tabletop Shelf Mode (classic 软媒桌面 glass desk feel, icons standing ON TOP) === */
          <div
            ref={dockRef}
            className="relative flex items-end justify-center"
          >
            {/* 3D Perspective Glass Table Deck behind lower half of icons */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0"
              style={{
                height: Math.round(baseIconSize * 0.62 + 18),
                perspective: '420px',
                perspectiveOrigin: '50% 100%',
              }}
            >
              {/* Soft grounded tabletop drop shadow */}
              <div
                className="absolute inset-x-3 -bottom-2 h-4 rounded-full blur-md"
                style={{
                  background: isLight ? 'rgba(15,23,42,0.22)' : 'rgba(0,0,0,0.62)',
                }}
              />

              {/* Tilted 3D LiquidGlass Tabletop Surface */}
              <div
                className="absolute inset-x-0 bottom-[6px]"
                style={{
                  height: '126%',
                  transform: 'rotateX(48deg)',
                  transformOrigin: '50% 100%',
                }}
              >
                <LiquidGlassSurface
                  material={material}
                  resolvedMode={resolvedMode}
                  backdropUrl={backdropUrl}
                  backdropMode={backdropMode}
                  viewport={viewport}
                  opacity={glassOpacity}
                  blurStrength={blurStrength}
                  refractionStrength={refractionStrength}
                  roundedClass="rounded-t-[18px] rounded-b-[10px]"
                  layoutKey={layoutKey}
                  paused={paused}
                  onBoundsChange={onBoundsChange}
                  className={`w-full h-full transition-shadow duration-200 ${
                    dragFileOverDock
                      ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]'
                      : ''
                  }`}
                  contentClassName="w-full h-full"
                >
                  {/* Specular tabletop sheen line across the horizontal glass deck */}
                  <div
                    className="w-full h-full"
                    style={{
                      background: isLight
                        ? 'linear-gradient(180deg, rgba(255,255,255,0.46) 0%, rgba(255,255,255,0.06) 46%, rgba(255,255,255,0.28) 100%)'
                        : 'linear-gradient(180deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.02) 48%, rgba(255,255,255,0.14) 100%)',
                    }}
                  />
                </LiquidGlassSurface>
              </div>

              {/* Polished 6px Front Cut-Glass Thickness Bevel Edge */}
              <div
                className="absolute inset-x-[1px] bottom-0 h-[6px] rounded-b-[9px] rounded-t-[2px]"
                style={{
                  background: shelfFrontEdgeBackground,
                  boxShadow: isLight
                    ? 'inset 0 1px 0 rgba(255,255,255,0.96), 0 4px 12px rgba(15,23,42,0.18)'
                    : 'inset 0 1px 0 rgba(255,255,255,0.72), 0 6px 18px rgba(0,0,0,0.65)',
                }}
              />
            </div>

            {/* Standing Foreground Icons on top of the 3D glass table */}
            <div className="relative z-10 flex items-end gap-2.5 px-7 pt-1 pb-[8px]">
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
            roundedClass={roundedClass}
            layoutKey={layoutKey}
            paused={paused}
            onBoundsChange={onBoundsChange}
            allowOverflow
            className={`transition-shadow duration-200 ${
              dragFileOverDock ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]' : ''
            }`}
            contentClassName="flex items-end gap-2.5 px-4.5 pt-2.5 pb-1.5"
          >
            {dockItemsContent}
          </LiquidGlassSurface>
        )}
      </div>
    )
  }
)
