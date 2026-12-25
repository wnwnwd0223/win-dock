import React, { useRef, useState } from 'react'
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
  GlassMaterial,
  HoverEffect,
  MotionFeel,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GroupFolderIcon, GROUP_COLOR_MAP } from './GroupFolderIcon'
import type { GroupColor } from '../types/dock'

interface DockBarProps {
  items: DockEntry[]
  activeGroupId: string | null
  searchOpen: boolean
  settingsOpen: boolean
  hasOpenOverlay: boolean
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
  dockRef: React.RefObject<HTMLDivElement | null>
  onItemClick: (entry: DockEntry, buttonEl: HTMLElement) => void
  onItemContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onDockContextMenu: (e: React.MouseEvent) => void
  onReorder: (activeId: string, overId: string) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  onQuickAddGroup: () => void
  onToggleSettings: () => void
  registerGroupEl: (groupId: string, el: HTMLElement | null) => void
}

interface SortableDockItemProps {
  entry: DockEntry
  mouseX: MotionValue<number>
  baseSize: number
  hoverEffect: HoverEffect
  motionFeel: MotionFeel
  showReflection: boolean
  showTooltips: boolean
  hasOpenOverlay: boolean
  isSortingDock: boolean
  isActive: boolean
  isLight: boolean
  onClick: (entry: DockEntry, el: HTMLElement) => void
  onContextMenu: (e: React.MouseEvent, entry: DockEntry) => void
  onDropFiles: (files: FileList, targetGroupId: string | null) => void
  registerGroupEl: (groupId: string, el: HTMLElement | null) => void
}

const SortableDockItem: React.FC<SortableDockItemProps> = ({
  entry,
  mouseX,
  baseSize,
  hoverEffect,
  motionFeel,
  showReflection,
  showTooltips,
  hasOpenOverlay,
  isSortingDock,
  isActive,
  isLight,
  onClick,
  onContextMenu,
  onDropFiles,
  registerGroupEl,
}) => {
  const itemRef = useRef<HTMLButtonElement | null>(null)
  const [hovered, setHovered] = useState(false)
  const [dragOverGroup, setDragOverGroup] = useState(false)
  const [bouncing, setBouncing] = useState(false)

  const feel = getMotionFeel(motionFeel)

  // Zero-rerender 3D tilt via MotionValues
  const rawTiltX = useMotionValue(0)
  const rawTiltY = useMotionValue(0)
  const tiltX = useSpring(rawTiltX, { stiffness: 320, damping: 22 })
  const tiltY = useSpring(rawTiltY, { stiffness: 320, damping: 22 })

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.id,
  })

  // Smooth cosine bell curve magnification (only active in macos-wave mode & not sorting)
  const isWave = hoverEffect === 'macos-wave'
  const distance = useTransform(mouseX, (val) => {
    const bounds = itemRef.current?.getBoundingClientRect()
    if (!bounds || !isWave || isDragging || isSortingDock) return 9999
    return val - (bounds.left + bounds.width / 2)
  })

  const maxSize = Math.round(baseSize * 1.46)
  const spread = 142
  const sizeSync = useTransform(distance, (d) => {
    const ratio = Math.min(1, Math.abs(d) / spread)
    const bell = Math.cos(ratio * Math.PI * 0.5)
    return baseSize + (maxSize - baseSize) * bell * bell
  })
  const waveSize = useSpring(sizeSync, feel.dockSpring)

  // Negative top margin offsets height expansion so DockBar layout height stays 100% locked
  // and overlays above the Dock NEVER jump up/down!
  const waveMarginTop = useTransform(waveSize, (s) => Math.min(0, -(s - baseSize)))

  const liftSync = useTransform(distance, (d) => {
    const ratio = Math.min(1, Math.abs(d) / spread)
    const bell = Math.cos(ratio * Math.PI * 0.5)
    return -4 * bell * bell
  })
  const waveLiftY = useSpring(liftSync, feel.dockSpring)

  const setMergedRef = (el: HTMLButtonElement | null) => {
    itemRef.current = el
    setNodeRef(el)
    if (entry.type === 'group') {
      registerGroupEl(entry.id, el)
    }
  }

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (entry.type === 'app') {
      setBouncing(true)
      window.setTimeout(() => setBouncing(false), 480)
    }
    onClick(entry, e.currentTarget)
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (hoverEffect !== 'tilt-3d' || !itemRef.current) return
    const r = itemRef.current.getBoundingClientRect()
    const nx = ((e.clientX - r.left) / r.width - 0.5) * 2
    const ny = ((e.clientY - r.top) / r.height - 0.5) * 2
    rawTiltX.set(-ny * 18)
    rawTiltY.set(nx * 18)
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

  // Non-wave hover effects use ONLY scaleX/scaleY (never both scale + scaleX/Y!)
  const getNonWaveAnimate = () => {
    if (bouncing) {
      return {
        y: [0, -14, -2, -7, 0],
        scaleX: [1, 1.06, 0.94, 1.02, 1],
        scaleY: [1, 1.06, 0.94, 1.02, 1],
      }
    }
    if (!hovered || isDragging || isSortingDock) {
      return { y: 0, scaleX: 1, scaleY: 1 }
    }
    switch (hoverEffect) {
      case 'jelly-bounce':
        return {
          y: -12,
          scaleX: [1, 1.18, 0.92, 1.1],
          scaleY: [1, 0.86, 1.2, 1.1],
        }
      case 'float-glow':
        return { y: -9, scaleX: 1.09, scaleY: 1.09 }
      case 'tilt-3d':
        return { y: -7, scaleX: 1.15, scaleY: 1.15 }
      case 'minimal-scale':
        return { y: -3, scaleX: 1.12, scaleY: 1.12 }
      default:
        return { y: 0, scaleX: 1, scaleY: 1 }
    }
  }

  const sortableStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 40 : hovered ? 20 : 1,
    opacity: isDragging ? 0.6 : 1,
    perspective: hoverEffect === 'tilt-3d' ? 420 : undefined,
  }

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
          className="w-[88%] h-[88%] rounded-[28%] flex items-center justify-center transition-all"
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

  const showFloatingTooltip = showTooltips && hovered && !isDragging && !isSortingDock && !hasOpenOverlay
  const tooltipTopPx = isWave
    ? -(maxSize - baseSize + 36)
    : -(Math.round(baseSize * 0.14) + 34)
  const groupDotColor =
    GROUP_COLOR_MAP[(entry.groupColor as GroupColor) in GROUP_COLOR_MAP ? (entry.groupColor as GroupColor) : 'amber'].dot

  return (
    <div style={sortableStyle} className="relative flex flex-col items-center justify-end">
      {/* Floating glass tooltip pill */}
      <AnimatePresence>
        {showFloatingTooltip && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            style={{ top: tooltipTopPx }}
            className={`pointer-events-none absolute z-30 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium tracking-wide shadow-lg backdrop-blur-xl ${
              isLight
                ? 'bg-white/92 text-slate-800 border border-white/90'
                : 'bg-slate-900/88 text-white/95 border border-white/20'
            }`}
          >
            {entry.name}
            {entry.type === 'group' && entry.children && entry.children.length > 0 && (
              <span className="ml-1 opacity-60">({entry.children.length})</span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Soft hover halo cushion for float-glow mode (wrapped in AnimatePresence!) */}
      <AnimatePresence>
        {hoverEffect === 'float-glow' && hovered && !isDragging && !isSortingDock && (
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{ duration: 0.18 }}
            className="pointer-events-none absolute bottom-1.5 w-11 h-4 rounded-full blur-md"
            style={{
              background: isLight ? 'rgba(56, 189, 248, 0.48)' : 'rgba(125, 211, 252, 0.45)',
            }}
          />
        )}
      </AnimatePresence>

      {/* Fixed-height slot prevents DockBar vertical reflow while wave icon grows upward */}
      <div
        className="relative flex items-end justify-center"
        style={{ height: baseSize }}
      >
        <motion.button
          ref={setMergedRef}
          type="button"
          {...attributes}
          {...listeners}
          onClick={handleClick}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onContextMenu(e, entry)
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setHovered(false)
            rawTiltX.set(0)
            rawTiltY.set(0)
          }}
          onDragOver={handleDragOver}
          onDragLeave={() => setDragOverGroup(false)}
          onDrop={handleDrop}
          style={
            isWave
              ? {
                  width: waveSize,
                  height: waveSize,
                  marginTop: waveMarginTop,
                  y: waveLiftY,
                }
              : hoverEffect === 'tilt-3d'
                ? { width: baseSize, height: baseSize, rotateX: tiltX, rotateY: tiltY }
                : { width: baseSize, height: baseSize }
          }
          animate={
            isWave
              ? bouncing
                ? { scaleX: [1, 0.88, 1.12, 1], scaleY: [1, 0.88, 1.12, 1] }
                : { scaleX: 1, scaleY: 1 }
              : getNonWaveAnimate()
          }
          whileTap={{ scaleX: 0.88, scaleY: 0.88 }}
          transition={
            bouncing
              ? { duration: 0.44, ease: [0.22, 1.25, 0.36, 1] }
              : hoverEffect === 'jelly-bounce' && hovered
                ? { duration: 0.42, ease: [0.22, 1.32, 0.36, 1] }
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

      {/* True upright-masked mirrored reflection of the icon BOTTOM edge (marginTop=0 so scaleY(-1) brings bottom 8px into [0,8]!) */}
      {showReflection && (
        <div
          aria-hidden="true"
          className="pointer-events-none relative h-[8px] -mt-[1px] overflow-hidden transition-opacity duration-200"
          style={{
            width: Math.round(baseSize * 0.84),
            opacity: hovered ? 0.16 : 0.36,
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.75) 0%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.75) 0%, transparent 100%)',
          }}
        >
          <div
            className="w-full flex items-end justify-center"
            style={{
              height: Math.round(baseSize * 0.72),
              transform: 'scaleY(-1)',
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
            transition={{ type: 'spring', ...feel.spring }}
            className={`h-[4px] w-[16px] rounded-full ${
              isLight
                ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.75)]'
                : 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]'
            }`}
          />
        )}
      </div>
    </div>
  )
}

export const DockBar: React.FC<DockBarProps> = ({
  items,
  activeGroupId,
  searchOpen,
  settingsOpen,
  hasOpenOverlay,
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
  dockRef,
  onItemClick,
  onItemContextMenu,
  onDockContextMenu,
  onReorder,
  onDropFiles,
  onQuickAddGroup,
  onToggleSettings,
  registerGroupEl,
}) => {
  const mouseX = useMotionValue(Infinity)
  const [dragFileOverDock, setDragFileOverDock] = useState(false)
  const [isSortingDock, setIsSortingDock] = useState(false)
  const isLight = resolvedMode === 'light'
  const roundedClass = getCornerRadiusClass(cornerStyle, 'dock')
  const feel = getMotionFeel(motionFeel)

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
  }

  return (
    <div
      onMouseMove={(e) => mouseX.set(e.clientX)}
      onMouseLeave={() => mouseX.set(Infinity)}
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
        allowOverflow
        className={`transition-shadow duration-200 ${
          dragFileOverDock ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]' : ''
        }`}
        contentClassName="flex items-end gap-2 px-3.5 pt-2.5 pb-1.5"
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => {
            setIsSortingDock(true)
            mouseX.set(Infinity)
          }}
          onDragCancel={() => setIsSortingDock(false)}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={items.map((i) => i.id)} strategy={horizontalListSortingStrategy}>
            <div className="flex items-end gap-2">
              {items.map((entry) => {
                const isActive =
                  (entry.type === 'group' && entry.id === activeGroupId) ||
                  (entry.type === 'search' && searchOpen)

                return (
                  <SortableDockItem
                    key={entry.id}
                    entry={entry}
                    mouseX={mouseX}
                    baseSize={baseIconSize}
                    hoverEffect={hoverEffect}
                    motionFeel={motionFeel}
                    showReflection={showReflection}
                    showTooltips={showTooltips}
                    hasOpenOverlay={hasOpenOverlay}
                    isSortingDock={isSortingDock}
                    isActive={isActive}
                    isLight={isLight}
                    onClick={onItemClick}
                    onContextMenu={onItemContextMenu}
                    onDropFiles={onDropFiles}
                    registerGroupEl={registerGroupEl}
                  />
                )
              })}
            </div>
          </SortableContext>
        </DndContext>

        {/* Glass hairline divider */}
        <div
          className={`mx-1 self-center h-7 w-[1px] rounded-full ${
            isLight ? 'bg-slate-900/15' : 'bg-white/20'
          }`}
        />

        {/* Minimal utility buttons */}
        <div className="flex items-center gap-1.5 self-center pb-[6px]">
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
                ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                : 'bg-white/10 hover:bg-white/18 text-white/85'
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
                ? 'bg-sky-500/90 text-white shadow-[0_0_14px_rgba(56,189,248,0.55)]'
                : isLight
                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                  : 'bg-white/10 hover:bg-white/18 text-white/85'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" strokeWidth={2} />
          </motion.button>
        </div>
      </LiquidGlassSurface>
    </div>
  )
}
