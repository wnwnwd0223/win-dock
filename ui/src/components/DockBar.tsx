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
import type { BackdropMode, DockEntry, GlassTheme, ViewportMetrics } from '../types/dock'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GroupFolderIcon } from './GroupFolderIcon'

interface DockBarProps {
  items: DockEntry[]
  activeGroupId: string | null
  searchOpen: boolean
  settingsOpen: boolean
  theme: GlassTheme
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  glassOpacity: number
  baseIconSize: number
  magnification: boolean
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
  magnification: boolean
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
  magnification,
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

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.id,
  })

  // Magic UI / macOS Gaussian-inspired distance magnification with spring physics
  const distance = useTransform(mouseX, (val) => {
    const bounds = itemRef.current?.getBoundingClientRect()
    if (!bounds || !magnification || isDragging) return 9999
    return val - (bounds.left + bounds.width / 2)
  })

  const maxSize = Math.round(baseSize * 1.46)
  const spread = 136
  const sizeSync = useTransform(distance, [-spread, 0, spread], [baseSize, maxSize, baseSize])
  const size = useSpring(sizeSync, {
    mass: 0.12,
    stiffness: 290,
    damping: 20,
  })

  const liftSync = useTransform(distance, [-spread, 0, spread], [0, -10, 0])
  const liftY = useSpring(liftSync, {
    mass: 0.12,
    stiffness: 290,
    damping: 20,
  })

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
      window.setTimeout(() => setBouncing(false), 420)
    }
    onClick(entry, e.currentTarget)
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      e.stopPropagation()
      if (entry.type === 'group') setDragOverGroup(true)
    }
  }

  const handleDragLeave = () => {
    setDragOverGroup(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    setDragOverGroup(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault()
      e.stopPropagation()
      onDropFiles(e.dataTransfer.files, entry.type === 'group' ? entry.id : null)
    }
  }

  const sortableStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 40 : hovered ? 20 : 1,
    opacity: isDragging ? 0.65 : 1,
  }

  return (
    <div style={sortableStyle} className="relative flex flex-col items-center justify-end">
      {/* Floating glass tooltip pill above hovered icon */}
      <AnimatePresence>
        {hovered && !isDragging && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            className={`pointer-events-none absolute -top-11 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium tracking-wide shadow-lg backdrop-blur-xl ${
              isLight
                ? 'bg-white/85 text-slate-800 border border-white/80'
                : 'bg-slate-900/82 text-white/95 border border-white/20'
            }`}
          >
            {entry.name}
            {entry.type === 'group' && entry.children && entry.children.length > 0 && (
              <span className="ml-1 opacity-60">({entry.children.length})</span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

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
        onMouseLeave={() => setHovered(false)}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          width: size,
          height: size,
          y: liftY,
        }}
        animate={bouncing ? { scale: [1, 0.86, 1.12, 1] } : { scale: 1 }}
        whileTap={{ scale: 0.88 }}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
        className={`relative flex items-center justify-center rounded-[26%] cursor-pointer focus:outline-none ${
          dragOverGroup ? 'ring-2 ring-sky-400 ring-offset-2 ring-offset-transparent scale-110' : ''
        }`}
      >
        {entry.type === 'group' ? (
          <GroupFolderIcon
            color={entry.groupColor}
            childrenItems={entry.children}
            isOpen={isActive}
          />
        ) : entry.type === 'search' ? (
          <div
            className="w-[88%] h-[88%] rounded-[28%] flex items-center justify-center transition-all"
            style={{
              background: isActive
                ? 'linear-gradient(145deg, #38bdf8, #2563eb)'
                : 'linear-gradient(145deg, rgba(251,146,60,0.95), rgba(234,88,12,0.95))',
              boxShadow:
                'inset 0 1.5px 0 rgba(255,255,255,0.6), 0 6px 14px rgba(0,0,0,0.34)',
            }}
          >
            <Search className="w-[54%] h-[54%] text-white drop-shadow-xs" strokeWidth={2.5} />
          </div>
        ) : entry.iconUrl ? (
          <img
            src={entry.iconUrl}
            alt={entry.name}
            draggable={false}
            className="w-[90%] h-[90%] object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.38)]"
          />
        ) : (
          <div className="w-[86%] h-[86%] rounded-[24%] bg-white/18 border border-white/25 flex items-center justify-center">
            <AppWindow className="w-[52%] h-[52%] text-white/90" />
          </div>
        )}
      </motion.button>

      {/* Luminous liquid indicator dot under active group / search */}
      <div className="h-[5px] mt-[3px] flex items-center justify-center">
        {isActive && (
          <motion.div
            layoutId="dock-active-indicator"
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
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
  theme,
  backdropUrl,
  backdropMode,
  viewport,
  glassOpacity,
  baseIconSize,
  magnification,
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
  const isLight = theme === 'liquid-light'

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    })
  )

  const handleDragEnd = (event: DragEndEvent) => {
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
      onDragLeave={() => setDragFileOverDock(false)}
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
        theme={theme}
        backdropUrl={backdropUrl}
        backdropMode={backdropMode}
        viewport={viewport}
        opacity={glassOpacity}
        roundedClass="rounded-[24px]"
        allowOverflow
        className={`transition-shadow duration-200 ${
          dragFileOverDock ? 'ring-2 ring-sky-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45)]' : ''
        }`}
        contentClassName="flex items-end gap-2 px-3.5 pt-2.5 pb-1.5"
      >
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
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
                    magnification={magnification}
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

        {/* Subtle liquid glass divider */}
        <div
          className={`mx-1 self-center h-7 w-[1px] rounded-full ${
            isLight ? 'bg-slate-900/15' : 'bg-white/20'
          }`}
        />

        {/* Minimal utility buttons: New Group & Settings */}
        <div className="flex items-center gap-1.5 self-center pb-[5px]">
          <motion.button
            type="button"
            whileHover={{ scale: 1.12, y: -2 }}
            whileTap={{ scale: 0.9 }}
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
            onClick={(e) => {
              e.stopPropagation()
              onToggleSettings()
            }}
            title="外观与设置"
            className={`w-9 h-9 rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
              settingsOpen
                ? 'bg-sky-500/85 text-white shadow-[0_0_12px_rgba(56,189,248,0.5)]'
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
