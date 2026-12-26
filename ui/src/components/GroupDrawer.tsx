import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  AppWindow,
  Check,
  Fan,
  FilePlus2,
  FolderOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockAppItem,
  DockEntry,
  DrawerAnimation,
  GlassMaterial,
  GroupColor,
  MotionFeel,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import {
  DRAWER_ANIMATION_OPTIONS,
  getCornerRadiusClass,
  getDrawerAnimationMeta,
  getMotionFeel,
  getPointerStyle,
} from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'
import { FolderFanStack } from './FolderFanStack'

interface GroupDrawerProps {
  group: DockEntry
  anchorCenterX: number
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
  drawerAnimation: DrawerAnimation
  motionFeel: MotionFeel
  drawerRef: React.RefObject<HTMLDivElement | null>
  addMenuRef: React.RefObject<HTMLDivElement | null>
  layoutKey?: string | number
  onSyncRects: () => void
  onClose: () => void
  onLaunchApp: (app: DockAppItem) => void
  onSelectDrawerAnimation: (anim: DrawerAnimation, replay: boolean) => void
  onRenameGroup: (groupId: string, newName: string) => void
  onChangeGroupColor: (groupId: string, color: GroupColor) => void
  onDeleteGroup: (groupId: string) => void
  onReorderApps: (groupId: string, activeId: string, overId: string) => void
  onAppContextMenu: (e: React.MouseEvent, groupId: string, app: DockAppItem) => void
  onPickFiles: (groupId: string) => void
  onPickFolder: (groupId: string) => void
  onOpenScanImport: (groupId: string) => void
  onDropFiles: (files: FileList, groupId: string) => void
}

interface SortableAppTileProps {
  app: DockAppItem
  index: number
  totalCount: number
  cols: number
  pointerLeft: number
  drawerAnimation: DrawerAnimation
  isLight: boolean
  accentGlow: string
  springConfig: { stiffness: number; damping: number; mass: number }
  onLaunch: (app: DockAppItem) => void
  onContextMenu: (e: React.MouseEvent, app: DockAppItem) => void
}

const SortableAppTile: React.FC<SortableAppTileProps> = ({
  app,
  index,
  totalCount,
  cols,
  pointerLeft,
  drawerAnimation,
  isLight,
  accentGlow,
  springConfig,
  onLaunch,
  onContextMenu,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
  })

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    zIndex: isDragging ? 30 : 1,
  }

  // Per-animation entrance choreography (all pure GPU transform/opacity on outer wrapper)
  const getTileMotion = () => {
    const col = index % Math.max(1, cols)
    const row = Math.floor(index / Math.max(1, cols))
    const totalRows = Math.max(1, Math.ceil(totalCount / Math.max(1, cols)))

    if (drawerAnimation === 'flap-flyout') {
      // Radial fly-out originating directly from the open 3D folder mouth below!
      const tileCenterX = 20 + col * 90 + 42
      const dx = Math.max(-210, Math.min(210, (pointerLeft - tileCenterX) * 0.54))
      const dy = Math.min(150, (totalRows - row) * 42 + 46)
      const tilt = Math.max(-14, Math.min(14, -dx * 0.065))
      return {
        initial: { opacity: 0, x: dx, y: dy, scale: 0.34, rotate: tilt },
        animate: { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 },
        exit: {
          opacity: 0,
          x: dx * 0.72,
          y: dy * 0.72,
          scale: 0.38,
          rotate: tilt * 0.7,
          transition: { duration: 0.14, ease: [0.32, 0.72, 0, 1] as const },
        },
        transition: {
          type: 'spring' as const,
          stiffness: springConfig.stiffness * 0.96,
          damping: Math.max(18, springConfig.damping * 0.9),
          mass: springConfig.mass,
          delay: 0.025 + Math.min(index * 0.022, 0.22),
        },
      }
    }

    if (drawerAnimation === 'ios-morph') {
      // First 4 icons mirror the folder's 2x2 miniature grid morphing into full tiles
      const isPreviewQuartet = index < 4
      const qCol = index % 2
      const qRow = Math.floor(index / 2)
      const tileCenterX = 20 + col * 90 + 42
      const dx = isPreviewQuartet
        ? Math.max(-150, Math.min(150, (pointerLeft - tileCenterX) * 0.36 + (qCol === 0 ? -12 : 12)))
        : 0
      const dy = isPreviewQuartet ? 32 + (1 - qRow) * 10 : 18
      return {
        initial: {
          opacity: isPreviewQuartet ? 0.28 : 0,
          x: dx,
          y: dy,
          scale: isPreviewQuartet ? 0.44 : 0.72,
        },
        animate: { opacity: 1, x: 0, y: 0, scale: 1 },
        exit: { opacity: 0, scale: 0.55, y: 18, transition: { duration: 0.11 } },
        transition: {
          type: 'spring' as const,
          ...springConfig,
          delay: isPreviewQuartet ? index * 0.014 : 0.055 + Math.min((index - 4) * 0.015, 0.18),
        },
      }
    }

    if (drawerAnimation === 'genie-funnel') {
      const tileCenterX = 20 + col * 90 + 42
      const dx = Math.max(-120, Math.min(120, (pointerLeft - tileCenterX) * 0.28))
      return {
        initial: { opacity: 0, x: dx, y: 26, scale: 0.76 },
        animate: { opacity: 1, x: 0, y: 0, scale: 1 },
        exit: { opacity: 0, x: dx * 0.6, y: 20, scale: 0.75, transition: { duration: 0.1 } },
        transition: {
          type: 'spring' as const,
          ...springConfig,
          delay: 0.065 + Math.min(index * 0.014, 0.16),
        },
      }
    }

    if (drawerAnimation === 'smooth-slide') {
      return {
        initial: { opacity: 0, y: 12, scale: 0.94 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: undefined,
        transition: {
          type: 'spring' as const,
          ...springConfig,
          delay: Math.min(index * 0.018, 0.2),
        },
      }
    }

    return {
      initial: false as const,
      animate: { opacity: 1, y: 0, scale: 1 },
      exit: undefined,
      transition: { duration: 0.14 },
    }
  }

  const tileMotion = getTileMotion()

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      {/* Entrance stagger lives ONLY on outer wrapper so inner button hover/tap exit ALWAYS has delay: 0 */}
      <motion.div
        initial={tileMotion.initial}
        animate={tileMotion.animate}
        exit={tileMotion.exit}
        transition={tileMotion.transition}
        style={{ willChange: 'transform, opacity' }}
      >
        <motion.button
          type="button"
          whileHover={{ y: -4, scale: 1.06 }}
          whileTap={{ scale: 0.91 }}
          transition={{ type: 'spring', ...springConfig }}
          style={{ willChange: 'transform' }}
          onClick={(e) => {
            e.stopPropagation()
            onLaunch(app)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onContextMenu(e, app)
          }}
          title={`${app.name}\n${app.path}`}
          className={`group flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer border border-transparent transition-[background-color,border-color,box-shadow] duration-150 focus:outline-none ${
            isLight
              ? 'hover:bg-white/62 hover:border-white/90 hover:shadow-[0_6px_16px_rgba(15,23,42,0.09),inset_0_1px_0_rgba(255,255,255,0.95)]'
              : 'hover:bg-white/12 hover:border-white/18 hover:shadow-[0_8px_18px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
          }`}
        >
          <div className="relative w-[46px] h-[46px] flex items-center justify-center mb-1.5">
            {/* Subtle accent hover aura behind app icon (absorbed from StackDock / Apple UI) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-1 rounded-2xl opacity-0 group-hover:opacity-65 blur-md transition-opacity duration-200"
              style={{ background: accentGlow }}
            />
            {app.iconUrl ? (
              <img
                src={app.iconUrl}
                alt={app.name}
                draggable={false}
                className="relative z-10 w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.34)]"
              />
            ) : (
              <div
                className={`relative z-10 w-11 h-11 rounded-xl border flex items-center justify-center ${
                  isLight
                    ? 'bg-slate-900/8 border-slate-900/15 text-slate-700'
                    : 'bg-white/15 border-white/20 text-white/85'
                }`}
              >
                <AppWindow className="w-6 h-6" />
              </div>
            )}
          </div>
          <span
            className={`w-full text-center text-[11.5px] leading-[1.3] line-clamp-2 break-words px-0.5 ${
              isLight ? 'text-slate-800 font-medium' : 'text-white/92'
            }`}
          >
            {app.name}
          </span>
        </motion.button>
      </motion.div>
    </div>
  )
}

export const GroupDrawer: React.FC<GroupDrawerProps> = ({
  group,
  anchorCenterX,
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
  drawerAnimation,
  motionFeel,
  drawerRef,
  addMenuRef,
  layoutKey,
  onSyncRects,
  onClose,
  onLaunchApp,
  onSelectDrawerAnimation,
  onRenameGroup,
  onChangeGroupColor,
  onDeleteGroup,
  onReorderApps,
  onAppContextMenu,
  onPickFiles,
  onPickFolder,
  onOpenScanImport,
  onDropFiles,
}) => {
  const isLight = resolvedMode === 'light'
  const apps = group.children ?? []
  const feel = getMotionFeel(motionFeel)
  const animMeta = getDrawerAnimationMeta(drawerAnimation)
  const roundedClass = getCornerRadiusClass(cornerStyle, 'drawer')
  const pointerStyle = getPointerStyle(material, resolvedMode, glassOpacity)
  const groupPalette =
    GROUP_COLOR_MAP[
      (group.groupColor as GroupColor) in GROUP_COLOR_MAP
        ? (group.groupColor as GroupColor)
        : 'amber'
    ]

  const estWidth =
    apps.length <= 5
      ? Math.min(window.innerWidth * 0.92, 620)
      : apps.length <= 10
        ? Math.min(window.innerWidth * 0.92, 960)
        : Math.min(window.innerWidth * 0.94, 1260)

  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [filterText, setFilterText] = useState('')
  const [fanForceGrid, setFanForceGrid] = useState(false)
  const [activePopover, setActivePopover] = useState<{
    kind: 'add' | 'anim'
    left: number
    top: number
  } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [drawerBounds, setDrawerBounds] = useState<{ left: number; width: number }>({
    left: Math.max(16, (window.innerWidth - estWidth) / 2),
    width: estWidth,
  })
  const inputRef = useRef<HTMLInputElement | null>(null)
  const editWrapRef = useRef<HTMLDivElement | null>(null)
  const addBtnRef = useRef<HTMLButtonElement | null>(null)
  const animBtnRef = useRef<HTMLButtonElement | null>(null)

  const isFanMode = drawerAnimation === 'macos-fan' && !fanForceGrid && apps.length > 0

  useEffect(() => {
    setEditing(false)
    setActivePopover(null)
    setConfirmDelete(false)
    setFilterText('')
    setFanForceGrid(false)
  }, [group.id, drawerAnimation])

  useEffect(() => {
    setDraftName(group.name)
  }, [group.name])

  useEffect(() => {
    if (!confirmDelete) return
    const t = window.setTimeout(() => setConfirmDelete(false), 3200)
    return () => window.clearTimeout(t)
  }, [confirmDelete])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  useEffect(() => {
    if (!activePopover) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (addMenuRef.current?.contains(target)) return
      if (addBtnRef.current?.contains(target)) return
      if (animBtnRef.current?.contains(target)) return
      setActivePopover(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [activePopover, addMenuRef])

  useLayoutEffect(() => {
    onSyncRects()
    const raf = requestAnimationFrame(onSyncRects)
    return () => cancelAnimationFrame(raf)
  }, [activePopover, isFanMode, fanForceGrid, onSyncRects])

  useLayoutEffect(() => {
    if (isFanMode) return
    const el = drawerRef.current
    if (!el) return
    const updateBounds = () => {
      const w = el.offsetWidth || el.getBoundingClientRect().width
      if (w > 10) {
        const left = (window.innerWidth - w) / 2
        setDrawerBounds((prev) =>
          Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - w) < 0.5
            ? prev
            : { left, width: w }
        )
      }
    }
    updateBounds()
    const ro = new ResizeObserver(updateBounds)
    ro.observe(el)
    window.addEventListener('resize', updateBounds)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', updateBounds)
    }
  }, [drawerRef, group.id, apps.length, anchorCenterX, isFanMode])

  const filteredApps = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return apps
    return apps.filter(
      (a) => a.name.toLowerCase().includes(q) || a.path.toLowerCase().includes(q)
    )
  }, [apps, filterText])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  )

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (over && active.id !== over.id) {
      onReorderApps(group.id, String(active.id), String(over.id))
    }
  }

  const commitRename = () => {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== group.name) {
      onRenameGroup(group.id, trimmed)
    } else {
      setDraftName(group.name)
    }
    setEditing(false)
  }

  const openPopoverAtButton = (kind: 'add' | 'anim', btn: HTMLElement) => {
    if (activePopover?.kind === kind) {
      setActivePopover(null)
      return
    }
    const r = btn.getBoundingClientRect()
    const menuW = kind === 'anim' ? 248 : 188
    const menuH = kind === 'anim' ? 356 : 132
    const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, r.right - menuW))
    const top =
      r.top - menuH - 8 >= 12
        ? r.top - menuH - 8
        : Math.min(window.innerHeight - menuH - 12, r.bottom + 8)
    setActivePopover({ kind, left, top })
  }

  const rawPointerLeft = anchorCenterX - drawerBounds.left
  const pointerLeft = Math.max(
    36,
    Math.min(drawerBounds.width - 36, rawPointerLeft || drawerBounds.width / 2)
  )

  const maxWidthClass =
    apps.length <= 5
      ? 'w-[min(92vw,620px)]'
      : apps.length <= 10
        ? 'w-[min(92vw,960px)]'
        : 'w-[min(94vw,1260px)]'

  const approxCols = Math.max(1, Math.floor((drawerBounds.width - 40) / 90))

  // Apple HIG asymmetric choreography: expressive spring enter + crisp fast exit
  const getDrawerMotion = () => {
    switch (drawerAnimation) {
      case 'ios-morph':
        return {
          initial: { opacity: 0.12, scaleX: 0.16, scaleY: 0.22, y: 20 },
          animate: {
            opacity: 1,
            scaleX: 1,
            scaleY: 1,
            y: 0,
            transition: {
              type: 'spring' as const,
              stiffness: feel.spring.stiffness * 0.9,
              damping: feel.spring.damping * 0.94,
              mass: 0.8,
            },
          },
          exit: {
            opacity: 0,
            scaleX: 0.18,
            scaleY: 0.24,
            y: 18,
            transition: { duration: 0.17, ease: [0.32, 0.72, 0, 1] as const },
          },
          origin: `${pointerLeft}px calc(100% + 44px)`,
          perspective: undefined as number | undefined,
        }
      case 'flap-flyout':
        return {
          initial: { opacity: 0, y: 34, scale: 0.8, rotateX: 16 },
          animate: {
            opacity: 1,
            y: 0,
            scale: 1,
            rotateX: 0,
            transition: {
              type: 'spring' as const,
              stiffness: feel.spring.stiffness * 0.95,
              damping: feel.spring.damping * 0.92,
              mass: 0.78,
            },
          },
          exit: {
            opacity: 0,
            y: 24,
            scale: 0.84,
            rotateX: 12,
            transition: { duration: 0.15, ease: [0.32, 0.72, 0, 1] as const },
          },
          origin: `${pointerLeft}px bottom`,
          perspective: 920,
        }
      case 'genie-funnel':
        return {
          initial: {
            opacity: 0.08,
            scaleX: 0.2,
            scaleY: 0.14,
            y: 34,
            rotateX: 34,
          },
          animate: {
            opacity: [0.25, 0.96, 1, 1],
            scaleX: [0.22, 0.62, 1.02, 1],
            scaleY: [0.16, 0.86, 1.02, 1],
            y: [34, 8, -2, 0],
            rotateX: [34, 14, -2, 0],
            transition: {
              duration: motionFeel === 'crisp' ? 0.26 : motionFeel === 'bouncy' ? 0.38 : 0.33,
              times: [0, 0.42, 0.78, 1],
              ease: [0.22, 1, 0.36, 1] as const,
            },
          },
          exit: {
            opacity: 0,
            scaleX: 0.2,
            scaleY: 0.18,
            y: 28,
            rotateX: 28,
            transition: { duration: 0.17, ease: [0.4, 0, 0.8, 0.6] as const },
          },
          origin: `${pointerLeft}px bottom`,
          perspective: 820,
        }
      case 'smooth-slide':
        return {
          initial: { opacity: 0, y: 26, scale: 0.985 },
          animate: {
            opacity: 1,
            y: 0,
            scale: 1,
            transition: { type: 'spring' as const, ...feel.spring },
          },
          exit: { opacity: 0, y: 14, scale: 0.985, transition: feel.fastExit },
          origin: 'center bottom',
          perspective: undefined as number | undefined,
        }
      case 'blur-bloom':
        return {
          initial: { opacity: 0, y: 10, scale: 0.94 },
          animate: {
            opacity: 1,
            y: 0,
            scale: 1,
            transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] as const },
          },
          exit: { opacity: 0, y: 6, scale: 0.96, transition: feel.fastExit },
          origin: 'center bottom',
          perspective: undefined as number | undefined,
        }
      case 'snappy-fade':
        return {
          initial: { opacity: 0, y: 6, scale: 0.985 },
          animate: {
            opacity: 1,
            y: 0,
            scale: 1,
            transition: { duration: 0.12, ease: 'easeOut' as const },
          },
          exit: {
            opacity: 0,
            y: 4,
            scale: 0.985,
            transition: { duration: 0.08, ease: 'easeIn' as const },
          },
          origin: 'center bottom',
          perspective: undefined as number | undefined,
        }
      default: // liquid-pop (and macos-fan grid fallback)
        return {
          initial: { opacity: 0, y: 18, scale: 0.88 },
          animate: {
            opacity: 1,
            y: 0,
            scale: 1,
            transition: { type: 'spring' as const, ...feel.spring },
          },
          exit: { opacity: 0, y: 10, scale: 0.93, transition: feel.fastExit },
          origin: `${pointerLeft}px bottom`,
          perspective: undefined as number | undefined,
        }
    }
  }

  const drawerMotion = getDrawerMotion()
  const folderAnims = DRAWER_ANIMATION_OPTIONS.filter((a) => a.category === 'folder')
  const classicAnims = DRAWER_ANIMATION_OPTIONS.filter((a) => a.category === 'classic')

  // Shared Portal Popover (for "+ 添加" menu OR "动效切换与重播" menu — both share addMenuRef for 100% WPF hit-test)
  const portalPopover = createPortal(
    <AnimatePresence>
      {activePopover?.kind === 'add' && (
        <motion.div
          key="popover-add"
          ref={addMenuRef}
          initial={{ opacity: 0, scale: 0.92, y: 6 }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            transition: { type: 'spring', ...feel.pointerSpring },
          }}
          exit={{ opacity: 0, scale: 0.94, y: 4, transition: feel.fastExit }}
          style={{ left: activePopover.left, top: activePopover.top, willChange: 'transform, opacity' }}
          className={`fixed z-50 w-[188px] p-1.5 rounded-2xl shadow-2xl border ${
            isLight
              ? 'bg-white/96 border-slate-900/12 text-slate-800'
              : 'bg-slate-900/95 border-white/20 text-white/95'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setActivePopover(null)
              onPickFiles(group.id)
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
            }`}
          >
            <FilePlus2 className={`w-4 h-4 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
            <span>添加程序 / 文件</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActivePopover(null)
              onPickFolder(group.id)
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
            }`}
          >
            <FolderOpen className={`w-4 h-4 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
            <span>添加文件夹</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActivePopover(null)
              onOpenScanImport(group.id)
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
            }`}
          >
            <Sparkles className={`w-4 h-4 ${isLight ? 'text-violet-600' : 'text-violet-400'}`} />
            <span>扫描快捷方式导入</span>
          </button>
        </motion.div>
      )}

      {activePopover?.kind === 'anim' && (
        <motion.div
          key="popover-anim"
          ref={addMenuRef}
          initial={{ opacity: 0, scale: 0.92, y: 6 }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            transition: { type: 'spring', ...feel.pointerSpring },
          }}
          exit={{ opacity: 0, scale: 0.94, y: 4, transition: feel.fastExit }}
          style={{ left: activePopover.left, top: activePopover.top, willChange: 'transform, opacity' }}
          className={`fixed z-50 w-[248px] p-2 rounded-2xl shadow-2xl border ${
            isLight
              ? 'bg-white/96 border-slate-900/12 text-slate-800'
              : 'bg-slate-900/96 border-white/20 text-white/95'
          }`}
        >
          <div className="flex items-center justify-between px-2 pt-0.5 pb-1.5">
            <span className={`text-[11px] font-semibold ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
              旗舰文件夹展开（选完即播）
            </span>
            <button
              type="button"
              onClick={() => {
                setActivePopover(null)
                onSelectDrawerAnimation(drawerAnimation, true)
              }}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[10.5px] font-medium cursor-pointer transition-colors ${
                isLight
                  ? 'bg-sky-500/14 hover:bg-sky-500/24 text-sky-700'
                  : 'bg-sky-500/20 hover:bg-sky-500/32 text-sky-300'
              }`}
              title="立刻重播当前展开动画"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重播</span>
            </button>
          </div>

          <div className="space-y-0.5">
            {folderAnims.map((opt) => {
              const active = drawerAnimation === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActivePopover(null)
                    onSelectDrawerAnimation(opt.id, true)
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left cursor-pointer transition-colors ${
                    active
                      ? isLight
                        ? 'bg-sky-500/14 text-sky-800'
                        : 'bg-sky-500/24 text-sky-200'
                      : isLight
                        ? 'hover:bg-slate-900/6'
                        : 'hover:bg-white/10'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                      <span>{opt.name}</span>
                      {opt.badge && (
                        <span className="px-1 py-[0.5px] rounded-md text-[9.5px] font-bold bg-sky-500/20 text-sky-500">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    <div className={`text-[10px] truncate ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
                      {opt.desc}
                    </div>
                  </div>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-sky-500" />}
                </button>
              )
            })}
          </div>

          <div
            className={`my-1.5 h-[1px] mx-1.5 ${isLight ? 'bg-slate-900/8' : 'bg-white/10'}`}
          />

          <div className={`px-2 pb-1 text-[10.5px] font-semibold ${isLight ? 'text-slate-400' : 'text-white/45'}`}>
            经典气泡抽屉
          </div>
          <div className="grid grid-cols-2 gap-1">
            {classicAnims.map((opt) => {
              const active = drawerAnimation === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActivePopover(null)
                    onSelectDrawerAnimation(opt.id, true)
                  }}
                  className={`px-2 py-1.5 rounded-xl text-[11.5px] font-medium text-center cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-500 text-white'
                      : isLight
                        ? 'bg-slate-900/5 hover:bg-slate-900/10 text-slate-700'
                        : 'bg-white/6 hover:bg-white/14 text-white/80'
                  }`}
                >
                  {opt.shortName}
                </button>
              )
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )

  // === Mode C: Classic macOS Curved Fan Stack ===
  if (isFanMode) {
    return (
      <motion.div
        className="pointer-events-none flex justify-start w-full"
        exit={{ transition: { duration: 0.22 } }}
      >
        <FolderFanStack
          group={group}
          apps={apps}
          anchorCenterX={anchorCenterX}
          resolvedMode={resolvedMode}
          motionFeel={motionFeel}
          drawerAnimation={drawerAnimation}
          drawerRef={drawerRef}
          animBtnRef={animBtnRef}
          onSyncRects={onSyncRects}
          onClose={onClose}
          onLaunchApp={onLaunchApp}
          onAppContextMenu={onAppContextMenu}
          onSwitchToGrid={() => setFanForceGrid(true)}
          onOpenAnimMenu={(btn) => openPopoverAtButton('anim', btn)}
          onDropFiles={onDropFiles}
        />
        {portalPopover}
      </motion.div>
    )
  }

  // === Modes A / B / D + 4 Classic Grid Drawer Modes ===
  const genieClipInitial =
    drawerAnimation === 'genie-funnel'
      ? { clipPath: 'polygon(36% 100%, 64% 100%, 56% 100%, 44% 100%)' }
      : undefined
  const genieClipAnimate =
    drawerAnimation === 'genie-funnel'
      ? {
          clipPath: [
            'polygon(34% 100%, 66% 100%, 56% 100%, 44% 100%)',
            'polygon(8% -4%, 92% -4%, 64% 106%, 36% 106%)',
            'polygon(-10% -14%, 110% -14%, 110% 114%, -10% 114%)',
            'polygon(-10% -14%, 110% -14%, 110% 114%, -10% 114%)',
          ],
          transition: {
            duration: motionFeel === 'crisp' ? 0.26 : motionFeel === 'bouncy' ? 0.38 : 0.33,
            times: [0, 0.42, 0.78, 1],
            ease: [0.22, 1, 0.36, 1] as const,
          },
        }
      : undefined
  const genieClipExit =
    drawerAnimation === 'genie-funnel'
      ? {
          clipPath: 'polygon(22% 4%, 78% 4%, 56% 100%, 44% 100%)',
          transition: { duration: 0.16, ease: [0.4, 0, 0.8, 0.6] as const },
        }
      : undefined

  return (
    <motion.div
      initial={drawerMotion.initial}
      animate={drawerMotion.animate}
      exit={drawerMotion.exit}
      style={{
        transformOrigin: drawerMotion.origin,
        transformPerspective: drawerMotion.perspective,
        willChange: 'transform, opacity',
      }}
      className={`pointer-events-auto relative ${maxWidthClass}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragOver(false)
        }
      }}
      onDrop={(e) => {
        setDragOver(false)
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
          e.stopPropagation()
          onDropFiles(e.dataTransfer.files, group.id)
        }
      }}
    >
      <motion.div
        initial={genieClipInitial}
        animate={genieClipAnimate}
        exit={genieClipExit}
        style={{ willChange: drawerAnimation === 'genie-funnel' ? 'clip-path' : undefined }}
      >
        <LiquidGlassSurface
          surfaceRef={drawerRef}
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
          roundedClass={roundedClass}
          layoutKey={layoutKey}
          onBoundsChange={onSyncRects}
          className={`transition-shadow duration-200 ${
            dragOver ? 'ring-2 ring-sky-400 shadow-[0_0_32px_rgba(56,189,248,0.42)]' : ''
          }`}
          contentClassName="relative px-5 pt-3.5 pb-4"
        >
          {/* Subtle top ambient group-color wash (absorbed from StackDock / Apple glass panels) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-14 opacity-45"
            style={{
              background: `radial-gradient(60% 100% at 16% 0%, ${groupPalette.glow} 0%, transparent 100%)`,
            }}
          />

          {/* iOS Morph liquid specular diagonal sweep upon landing */}
          {drawerAnimation === 'ios-morph' && (
            <motion.div
              key={`morph-sheen-${group.id}`}
              aria-hidden="true"
              initial={{ x: '-115%', opacity: 0.72 }}
              animate={{ x: '135%', opacity: 0 }}
              transition={{ duration: 0.56, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute inset-y-0 left-0 w-[44%] z-20 skew-x-[-22deg]"
              style={{
                background: isLight
                  ? 'linear-gradient(90deg, transparent, rgba(255,255,255,0.68), transparent)'
                  : 'linear-gradient(90deg, transparent, rgba(255,255,255,0.26), transparent)',
                willChange: 'transform, opacity',
              }}
            />
          )}

          {/* Top Header Row */}
          <div className="relative z-10 flex items-center justify-between mb-2.5 gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {editing ? (
                <div
                  ref={editWrapRef}
                  onBlur={(e) => {
                    if (!editWrapRef.current?.contains(e.relatedTarget as Node | null)) {
                      commitRename()
                    }
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    ref={inputRef}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename()
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setDraftName(group.name)
                        setEditing(false)
                      }
                    }}
                    className={`px-2.5 py-1 text-[13px] font-medium rounded-xl outline-none border ${
                      isLight
                        ? 'bg-white/85 text-slate-900 border-sky-400/80'
                        : 'bg-white/12 text-white border-sky-400/75'
                    }`}
                  />
                  <div className="flex items-center gap-1.5 ml-1">
                    {(Object.keys(GROUP_COLOR_MAP) as GroupColor[]).map((colorKey) => (
                      <button
                        key={colorKey}
                        type="button"
                        title={GROUP_COLOR_MAP[colorKey].label}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onChangeGroupColor(group.id, colorKey)}
                        className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                          (group.groupColor || 'amber') === colorKey
                            ? isLight
                              ? 'scale-125 ring-2 ring-slate-800/80'
                              : 'scale-125 ring-2 ring-white/95'
                            : 'opacity-70 hover:opacity-100 hover:scale-110'
                        }`}
                        style={{ backgroundColor: GROUP_COLOR_MAP[colorKey].dot }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={commitRename}
                    className="p-1.5 rounded-xl bg-sky-500/90 text-white hover:bg-sky-500 cursor-pointer"
                    title="保存名称"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div
                  onDoubleClick={() => setEditing(true)}
                  className="flex items-center gap-2 cursor-default min-w-0"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: groupPalette.dot,
                      boxShadow: `0 0 8px ${groupPalette.glow}`,
                    }}
                  />
                  <h2
                    className={`text-[14px] font-semibold tracking-wide truncate ${
                      isLight ? 'text-slate-800' : 'text-white/95'
                    }`}
                  >
                    {group.name}
                  </h2>
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded-full shrink-0 ${
                      isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/60'
                    }`}
                  >
                    {apps.length}
                  </span>
                </div>
              )}
            </div>

            {/* Right Header Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Auto-appearing compact in-folder filter when folder holds >= 10 items */}
              {apps.length >= 10 && !editing && (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] ${
                    isLight
                      ? 'bg-white/65 border-slate-900/10 text-slate-800'
                      : 'bg-white/8 border-white/14 text-white/90'
                  }`}
                >
                  <Search className={`w-3 h-3 shrink-0 ${isLight ? 'text-slate-400' : 'text-white/45'}`} />
                  <input
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="筛选..."
                    className="w-20 bg-transparent outline-none text-[11.5px] placeholder:opacity-55"
                  />
                  {filterText && (
                    <button
                      type="button"
                      onClick={() => setFilterText('')}
                      className="cursor-pointer opacity-60 hover:opacity-100"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {/* Return to Fan button when user temporarily switched from Fan to Grid */}
              {drawerAnimation === 'macos-fan' && apps.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFanForceGrid(false)}
                  title="切回 macOS 弧形折扇视图"
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-amber-500/15 hover:bg-amber-500/24 text-amber-800'
                      : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200'
                  }`}
                >
                  <Fan className="w-3.5 h-3.5" />
                  <span>折扇</span>
                </button>
              )}

              {/* Live Folder Animation Switcher & Replay pill */}
              <button
                ref={animBtnRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  openPopoverAtButton('anim', e.currentTarget)
                }}
                title="快速切换文件夹展开动效并立即重播对比"
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                  activePopover?.kind === 'anim'
                    ? 'bg-sky-500 text-white'
                    : isLight
                      ? 'bg-sky-500/12 hover:bg-sky-500/20 text-sky-700'
                      : 'bg-sky-500/18 hover:bg-sky-500/28 text-sky-200'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{animMeta.shortName}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenScanImport(group.id)}
                title="一键扫描桌面/开始菜单批量导入"
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                  isLight
                    ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                    : 'bg-white/10 hover:bg-white/18 text-white/85'
                }`}
              >
                <Sparkles className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>扫描导入</span>
              </button>

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (editing ? commitRename() : setEditing(true))}
                title="编辑分组名称与颜色"
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  editing
                    ? 'bg-sky-500 text-white'
                    : isLight
                      ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-700'
                      : 'bg-white/10 hover:bg-white/20 text-white/85'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDeleteGroup(group.id)}
                    className="px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer"
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className={`px-2 py-1 rounded-full text-[11px] cursor-pointer ${
                      isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title="删除此分组"
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-slate-900/8 hover:bg-rose-500/15 hover:text-rose-600 text-slate-600'
                      : 'bg-white/10 hover:bg-rose-500/25 hover:text-rose-300 text-white/75'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                title="收起分组"
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  isLight
                    ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-600'
                    : 'bg-white/10 hover:bg-white/20 text-white/75'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Apps Grid: overflow-hidden clips exiting wide content cleanly; pt-1.5 prevents Row 1 hover clip */}
          <div className="relative z-10 overflow-hidden">
            {drawerAnimation === 'blur-bloom' && (
              <motion.div
                key={`bloom-veil-${group.id}`}
                aria-hidden="true"
                initial={{ opacity: 0.28 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 z-20 rounded-2xl"
                style={{
                  background: isLight
                    ? 'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.85), rgba(255,255,255,0.2))'
                    : 'radial-gradient(circle at 50% 45%, rgba(186,230,253,0.28), rgba(15,23,42,0.1))',
                }}
              />
            )}

            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={group.id}
                initial={
                  drawerAnimation === 'blur-bloom'
                    ? { opacity: 0, scale: 0.96, y: 6 }
                    : { opacity: 0, y: 6 }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, y: -4, transition: { duration: 0.08, ease: 'easeIn' } }}
                transition={{
                  duration: drawerAnimation === 'blur-bloom' ? 0.2 : 0.14,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="w-full pt-1.5 max-h-[304px] overflow-y-auto glass-scroll pr-1"
              >
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext items={filteredApps.map((a) => a.id)} strategy={rectSortingStrategy}>
                    <div className="flex flex-wrap items-start gap-1.5">
                      {filteredApps.map((app, idx) => (
                        <SortableAppTile
                          key={app.id}
                          app={app}
                          index={idx}
                          totalCount={filteredApps.length}
                          cols={approxCols}
                          pointerLeft={pointerLeft}
                          drawerAnimation={drawerAnimation}
                          isLight={isLight}
                          accentGlow={groupPalette.glow}
                          springConfig={feel.spring}
                          onLaunch={onLaunchApp}
                          onContextMenu={(e, item) => onAppContextMenu(e, group.id, item)}
                        />
                      ))}

                      {/* Dashed "+ 添加" Tile */}
                      {!filterText && (
                        <motion.button
                          ref={addBtnRef}
                          type="button"
                          whileHover={{
                            y: -3,
                            scale: 1.05,
                            transition: { type: 'spring', ...feel.spring, delay: 0 },
                          }}
                          whileTap={{ scale: 0.92, transition: { delay: 0 } }}
                          onClick={(e) => {
                            e.stopPropagation()
                            openPopoverAtButton('add', e.currentTarget)
                          }}
                          className={`flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer transition-colors ${
                            isLight ? 'hover:bg-slate-900/6' : 'hover:bg-white/10'
                          }`}
                        >
                          <div
                            className={`w-[46px] h-[46px] mb-1.5 rounded-2xl border border-dashed flex items-center justify-center transition-colors ${
                              isLight
                                ? 'border-slate-500/45 bg-slate-900/5 text-slate-600'
                                : 'border-white/30 bg-white/6 text-white/75'
                            }`}
                          >
                            <Plus className="w-5 h-5" strokeWidth={2} />
                          </div>
                          <span
                            className={`text-[11.5px] ${
                              isLight ? 'text-slate-600 font-medium' : 'text-white/75'
                            }`}
                          >
                            添加
                          </span>
                        </motion.button>
                      )}

                      {/* No filter match hint */}
                      {filterText && filteredApps.length === 0 && (
                        <div
                          className={`py-5 px-3 text-[12px] ${
                            isLight ? 'text-slate-500' : 'text-white/55'
                          }`}
                        >
                          未在「{group.name}」中找到匹配「{filterText}」的项目
                        </div>
                      )}

                      {/* Friendly inline quick-add buttons when group is empty */}
                      {apps.length === 0 && (
                        <div className="self-center ml-2 flex flex-col gap-1.5">
                          <div
                            className={`text-[12px] ${
                              isLight ? 'text-slate-600' : 'text-white/60'
                            }`}
                          >
                            {drawerAnimation === 'macos-fan'
                              ? '先添加 3~8 个软件即可体验完整的 macOS 弧形折扇飞出效果：'
                              : '直接拖入桌面的软件或文件夹，或快捷添加：'}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPickFiles(group.id)}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
                                isLight
                                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                                  : 'bg-white/10 hover:bg-white/18 text-white/85'
                              }`}
                            >
                              <FilePlus2
                                className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-sky-400'}`}
                              />
                              <span>选程序/文件</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onPickFolder(group.id)}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
                                isLight
                                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                                  : 'bg-white/10 hover:bg-white/18 text-white/85'
                              }`}
                            >
                              <FolderOpen
                                className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`}
                              />
                              <span>选文件夹</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenScanImport(group.id)}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
                                isLight
                                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                                  : 'bg-white/10 hover:bg-white/18 text-white/85'
                              }`}
                            >
                              <Sparkles
                                className={`w-3.5 h-3.5 ${isLight ? 'text-violet-600' : 'text-violet-400'}`}
                              />
                              <span>扫描快捷方式</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </SortableContext>
                </DndContext>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Drag-and-drop halo tinted by group theme color */}
          <AnimatePresence>
            {dragOver && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className={`pointer-events-none absolute inset-0 z-30 ${roundedClass} bg-sky-500/18 backdrop-blur-xs flex items-center justify-center border-2 border-dashed border-sky-400/80`}
              >
                <div className="px-4 py-2 rounded-full bg-slate-950/78 text-white text-sm font-medium shadow-xl">
                  松开鼠标，添加到「{group.name}」
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </LiquidGlassSurface>
      </motion.div>

      {/* Precision SVG downward pointer arrow (▼) with GPU layer & snappy pointerSpring */}
      <motion.div
        initial={false}
        animate={{ x: pointerLeft - 10 }}
        transition={{ type: 'spring', ...feel.pointerSpring }}
        style={{ willChange: 'transform' }}
        className="pointer-events-none relative h-[10px] w-[20px] -mt-[0.5px]"
      >
        <svg
          width="20"
          height="10"
          viewBox="0 0 20 10"
          className="block overflow-visible"
          style={{
            filter: isLight
              ? 'drop-shadow(0 2px 3px rgba(15,23,42,0.14))'
              : 'drop-shadow(0 2px 4px rgba(0,0,0,0.45))',
          }}
        >
          <polygon points="0,0 20,0 10,9.5" fill={pointerStyle.background} />
          <polyline
            points="0.8,0.2 10,9.2 19.2,0.2"
            fill="none"
            stroke={pointerStyle.edgeStroke}
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
        </svg>
      </motion.div>

      {portalPopover}
    </motion.div>
  )
}
