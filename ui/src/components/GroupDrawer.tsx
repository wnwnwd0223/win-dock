import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  FilePlus2,
  FolderOpen,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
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
  getCornerRadiusClass,
  getMotionFeel,
  getPointerStyle,
} from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'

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
  staggered: boolean
  isLight: boolean
  springConfig: { stiffness: number; damping: number; mass: number }
  onLaunch: (app: DockAppItem) => void
  onContextMenu: (e: React.MouseEvent, app: DockAppItem) => void
}

const SortableAppTile: React.FC<SortableAppTileProps> = ({
  app,
  index,
  staggered,
  isLight,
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

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      {/* Entrance stagger lives ONLY on outer wrapper so inner button hover/tap exit ALWAYS has delay: 0 */}
      <motion.div
        initial={staggered ? { opacity: 0, y: 12, scale: 0.94 } : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={
          staggered
            ? { type: 'spring', ...springConfig, delay: Math.min(index * 0.018, 0.2) }
            : { duration: 0.14 }
        }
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
          className={`flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer transition-colors duration-150 focus:outline-none ${
            isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
          }`}
        >
          <div className="w-[46px] h-[46px] flex items-center justify-center mb-1.5">
            {app.iconUrl ? (
              <img
                src={app.iconUrl}
                alt={app.name}
                draggable={false}
                className="w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.34)]"
              />
            ) : (
              <div
                className={`w-11 h-11 rounded-xl border flex items-center justify-center ${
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
  const roundedClass = getCornerRadiusClass(cornerStyle, 'drawer')
  const pointerStyle = getPointerStyle(material, resolvedMode, glassOpacity)

  const estWidth =
    apps.length <= 5
      ? Math.min(window.innerWidth * 0.92, 620)
      : apps.length <= 10
        ? Math.min(window.innerWidth * 0.92, 960)
        : Math.min(window.innerWidth * 0.94, 1260)

  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [addMenuPos, setAddMenuPos] = useState<{ left: number; top: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [drawerBounds, setDrawerBounds] = useState<{ left: number; width: number }>({
    left: Math.max(16, (window.innerWidth - estWidth) / 2),
    width: estWidth,
  })
  const inputRef = useRef<HTMLInputElement | null>(null)
  const editWrapRef = useRef<HTMLDivElement | null>(null)
  const addBtnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    setEditing(false)
    setAddMenuPos(null)
    setConfirmDelete(false)
  }, [group.id])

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
    if (!addMenuPos) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (addMenuRef.current?.contains(target)) return
      if (addBtnRef.current?.contains(target)) return
      setAddMenuPos(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [addMenuPos, addMenuRef])

  useLayoutEffect(() => {
    onSyncRects()
    const raf = requestAnimationFrame(onSyncRects)
    return () => cancelAnimationFrame(raf)
  }, [addMenuPos, onSyncRects])

  useLayoutEffect(() => {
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
  }, [drawerRef, group.id, apps.length, anchorCenterX])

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

  const openAddMenuAtButton = (btn: HTMLElement) => {
    if (addMenuPos) {
      setAddMenuPos(null)
      return
    }
    const r = btn.getBoundingClientRect()
    const menuW = 184
    const menuH = 128
    const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, r.left))
    const top =
      r.top - menuH - 8 >= 12
        ? r.top - menuH - 8
        : Math.min(window.innerHeight - menuH - 12, r.bottom + 8)
    setAddMenuPos({ left, top })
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

  // Apple HIG asymmetric choreography: expressive spring enter + crisp fast exit
  const getDrawerMotion = () => {
    switch (drawerAnimation) {
      case 'smooth-slide':
        return {
          initial: { opacity: 0, y: 26, scale: 0.985 },
          animate: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring' as const, ...feel.spring } },
          exit: { opacity: 0, y: 14, scale: 0.985, transition: feel.fastExit },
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
        }
      case 'snappy-fade':
        return {
          initial: { opacity: 0, y: 6, scale: 0.985 },
          animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.12, ease: 'easeOut' as const } },
          exit: { opacity: 0, y: 4, scale: 0.985, transition: { duration: 0.08, ease: 'easeIn' as const } },
        }
      default: // liquid-pop
        return {
          initial: { opacity: 0, y: 18, scale: 0.88 },
          animate: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring' as const, ...feel.spring } },
          exit: { opacity: 0, y: 10, scale: 0.93, transition: feel.fastExit },
        }
    }
  }

  const drawerMotion = getDrawerMotion()

  return (
    <motion.div
      initial={drawerMotion.initial}
      animate={drawerMotion.animate}
      exit={drawerMotion.exit}
      style={{
        transformOrigin:
          drawerAnimation === 'liquid-pop' ? `${pointerLeft}px bottom` : 'center bottom',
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
        contentClassName="px-5 pt-3.5 pb-4"
      >
        {/* Top Header Row */}
        <div className="flex items-center justify-between mb-2.5 gap-3">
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
                className="flex items-center gap-2 cursor-default"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shadow-xs"
                  style={{
                    backgroundColor:
                      GROUP_COLOR_MAP[(group.groupColor as GroupColor) || 'amber']?.dot ?? '#f59e0b',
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
                  className={`text-[11px] px-1.5 py-0.5 rounded-full ${
                    isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {apps.length}
                </span>
              </div>
            )}
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-1.5">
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
        <div className="relative overflow-hidden">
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
              transition={{ duration: drawerAnimation === 'blur-bloom' ? 0.2 : 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="w-full pt-1.5 max-h-[304px] overflow-y-auto glass-scroll pr-1"
            >
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={apps.map((a) => a.id)} strategy={rectSortingStrategy}>
                <div className="flex flex-wrap items-start gap-1.5">
                  {apps.map((app, idx) => (
                    <SortableAppTile
                      key={app.id}
                      app={app}
                      index={idx}
                      staggered={drawerAnimation === 'smooth-slide'}
                      isLight={isLight}
                      springConfig={feel.spring}
                      onLaunch={onLaunchApp}
                      onContextMenu={(e, item) => onAppContextMenu(e, group.id, item)}
                    />
                  ))}

                  {/* Dashed "+ 添加" Tile (opens portal menu completely outside overflow & transform!) */}
                  <motion.button
                    ref={addBtnRef}
                    type="button"
                    whileHover={{ y: -3, scale: 1.05, transition: { type: 'spring', ...feel.spring, delay: 0 } }}
                    whileTap={{ scale: 0.92, transition: { delay: 0 } }}
                    onClick={(e) => {
                      e.stopPropagation()
                      openAddMenuAtButton(e.currentTarget)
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

                  {/* Friendly inline quick-add buttons when group is empty */}
                  {apps.length === 0 && (
                    <div className="self-center ml-2 flex flex-col gap-1.5">
                      <div
                        className={`text-[12px] ${
                          isLight ? 'text-slate-600' : 'text-white/60'
                        }`}
                      >
                        直接拖入桌面的软件或文件夹，或快捷添加：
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
                          <FilePlus2 className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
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
                          <FolderOpen className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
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
                          <Sparkles className={`w-3.5 h-3.5 ${isLight ? 'text-violet-600' : 'text-violet-400'}`} />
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

        {/* Drag-and-drop halo */}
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

      {/* Portal-mounted "+ 添加" menu — immune to parent transform & overflow clipping */}
      {createPortal(
        <AnimatePresence>
          {addMenuPos && (
            <motion.div
              ref={addMenuRef}
              initial={{ opacity: 0, scale: 0.92, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', ...feel.pointerSpring } }}
              exit={{ opacity: 0, scale: 0.94, y: 4, transition: feel.fastExit }}
              style={{ left: addMenuPos.left, top: addMenuPos.top, willChange: 'transform, opacity' }}
              className={`fixed z-50 w-46 p-1.5 rounded-2xl shadow-2xl border ${
                isLight
                  ? 'bg-white/96 border-slate-900/12 text-slate-800'
                  : 'bg-slate-900/95 border-white/20 text-white/95'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setAddMenuPos(null)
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
                  setAddMenuPos(null)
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
                  setAddMenuPos(null)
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
        </AnimatePresence>,
        document.body
      )}
    </motion.div>
  )
}
