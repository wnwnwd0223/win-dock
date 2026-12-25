import React, { useEffect, useRef, useState } from 'react'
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
  FolderOpen,
  FilePlus2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import type { BackdropMode, DockAppItem, DockEntry, GlassTheme, GroupColor, ViewportMetrics } from '../types/dock'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'

interface GroupDrawerProps {
  group: DockEntry
  anchorCenterX: number
  theme: GlassTheme
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  glassOpacity: number
  drawerRef: React.RefObject<HTMLDivElement | null>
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
  isLight: boolean
  onLaunch: (app: DockAppItem) => void
  onContextMenu: (e: React.MouseEvent, app: DockAppItem) => void
}

const SortableAppTile: React.FC<SortableAppTileProps> = ({
  app,
  isLight,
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
      <motion.button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onLaunch(app)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, app)
        }}
        whileHover={{ y: -4, scale: 1.05 }}
        whileTap={{ scale: 0.92 }}
        transition={{ type: 'spring', stiffness: 460, damping: 24 }}
        title={`${app.name}\n${app.path}`}
        className={`group flex flex-col items-center justify-start w-[82px] px-1.5 py-2.5 rounded-2xl cursor-pointer transition-colors focus:outline-none ${
          isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
        }`}
      >
        <div className="w-[46px] h-[46px] flex items-center justify-center mb-1.5">
          {app.iconUrl ? (
            <img
              src={app.iconUrl}
              alt={app.name}
              draggable={false}
              className="w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.35)] transition-transform duration-200 group-hover:scale-105"
            />
          ) : (
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center">
              <AppWindow className="w-6 h-6 text-white/85" />
            </div>
          )}
        </div>
        <span
          className={`w-full text-center text-[11.5px] leading-[1.28] line-clamp-2 break-words px-0.5 ${
            isLight ? 'text-slate-800 font-medium' : 'text-white/90'
          }`}
        >
          {app.name}
        </span>
      </motion.button>
    </div>
  )
}

export const GroupDrawer: React.FC<GroupDrawerProps> = ({
  group,
  anchorCenterX,
  theme,
  backdropUrl,
  backdropMode,
  viewport,
  glassOpacity,
  drawerRef,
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
  const isLight = theme === 'liquid-light'
  const apps = group.children ?? []

  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [drawerBounds, setDrawerBounds] = useState<{ left: number; width: number }>({
    left: 0,
    width: 800,
  })
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setDraftName(group.name)
    setEditing(false)
    setAddMenuOpen(false)
    setConfirmDelete(false)
  }, [group.id, group.name])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  useEffect(() => {
    const updateBounds = () => {
      const el = drawerRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setDrawerBounds({ left: r.left, width: r.width })
    }
    updateBounds()
    const raf = requestAnimationFrame(updateBounds)
    window.addEventListener('resize', updateBounds)
    return () => {
      cancelAnimationFrame(raf)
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

  // Clamp pointer arrow smoothly inside drawer width
  const rawPointerLeft = anchorCenterX - drawerBounds.left
  const pointerLeft = Math.max(36, Math.min(drawerBounds.width - 36, rawPointerLeft || drawerBounds.width / 2))

  // Adaptive width: sleek compact width for small groups, expands smoothly like screenshot for many apps
  const maxWidthClass =
    apps.length <= 5
      ? 'w-[min(92vw,620px)]'
      : apps.length <= 10
        ? 'w-[min(92vw,960px)]'
        : 'w-[min(94vw,1260px)]'

  return (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 14, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 430, damping: 30, mass: 0.72 }}
      className={`relative ${maxWidthClass}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false)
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
        theme={theme}
        backdropUrl={backdropUrl}
        backdropMode={backdropMode}
        viewport={viewport}
        opacity={glassOpacity}
        roundedClass="rounded-[24px]"
        className={`transition-all duration-200 ${
          dragOver ? 'ring-2 ring-sky-400 shadow-[0_0_32px_rgba(56,189,248,0.4)]' : ''
        }`}
        contentClassName="px-5 pt-3.5 pb-4"
      >
        {/* Top Header Row — matching screenshot layout */}
        <div className="flex items-center justify-between mb-2.5 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {editing ? (
              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename()
                    if (e.key === 'Escape') {
                      setDraftName(group.name)
                      setEditing(false)
                    }
                  }}
                  className={`px-2.5 py-1 text-[13px] font-medium rounded-xl outline-none border ${
                    isLight
                      ? 'bg-white/80 text-slate-900 border-sky-400/70'
                      : 'bg-white/12 text-white border-sky-400/70'
                  }`}
                />
                {/* Folder color picker dots while editing */}
                <div className="flex items-center gap-1.5 ml-1">
                  {(Object.keys(GROUP_COLOR_MAP) as GroupColor[]).map((colorKey) => (
                    <button
                      key={colorKey}
                      type="button"
                      title={GROUP_COLOR_MAP[colorKey].label}
                      onClick={() => onChangeGroupColor(group.id, colorKey)}
                      className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                        (group.groupColor || 'amber') === colorKey
                          ? 'scale-125 ring-2 ring-white/90'
                          : 'opacity-70 hover:opacity-100 hover:scale-110'
                      }`}
                      style={{ backgroundColor: GROUP_COLOR_MAP[colorKey].dot }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={commitRename}
                  className="p-1.5 rounded-xl bg-sky-500/85 text-white hover:bg-sky-500 cursor-pointer"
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

          {/* Right Action Buttons */}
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
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>扫描导入</span>
            </button>

            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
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
              <button
                type="button"
                onClick={() => onDeleteGroup(group.id)}
                className="px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer"
              >
                确认删除?
              </button>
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

        {/* Apps Grid — smoothly transitions when switching groups */}
        <AnimatePresence mode="wait">
          <motion.div
            key={group.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="max-h-[300px] overflow-y-auto glass-scroll pr-1"
          >
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={apps.map((a) => a.id)} strategy={rectSortingStrategy}>
                <div className="flex flex-wrap items-start gap-1.5">
                  {apps.map((app) => (
                    <SortableAppTile
                      key={app.id}
                      app={app}
                      isLight={isLight}
                      onLaunch={onLaunchApp}
                      onContextMenu={(e, item) => onAppContextMenu(e, group.id, item)}
                    />
                  ))}

                  {/* Dashed "+ 添加" Tile (matching screenshot's end tile) */}
                  <div className="relative">
                    <motion.button
                      type="button"
                      whileHover={{ y: -3, scale: 1.04 }}
                      whileTap={{ scale: 0.93 }}
                      onClick={(e) => {
                        e.stopPropagation()
                        setAddMenuOpen((v) => !v)
                      }}
                      className={`flex flex-col items-center justify-start w-[82px] px-1.5 py-2.5 rounded-2xl cursor-pointer transition-colors ${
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

                    {/* Clean inline add popover */}
                    <AnimatePresence>
                      {addMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.92, y: 6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.92, y: 4 }}
                          transition={{ type: 'spring', stiffness: 480, damping: 28 }}
                          className={`absolute left-0 bottom-[102%] z-50 w-44 p-1.5 rounded-2xl shadow-2xl backdrop-blur-2xl border ${
                            isLight
                              ? 'bg-white/90 border-white/80 text-slate-800'
                              : 'bg-slate-900/90 border-white/20 text-white/95'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setAddMenuOpen(false)
                              onPickFiles(group.id)
                            }}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
                              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
                            }`}
                          >
                            <FilePlus2 className="w-4 h-4 text-sky-400" />
                            <span>添加程序 / 文件</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAddMenuOpen(false)
                              onPickFolder(group.id)
                            }}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
                              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
                            }`}
                          >
                            <FolderOpen className="w-4 h-4 text-amber-400" />
                            <span>添加文件夹</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAddMenuOpen(false)
                              onOpenScanImport(group.id)
                            }}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
                              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
                            }`}
                          >
                            <Sparkles className="w-4 h-4 text-violet-400" />
                            <span>扫描快捷方式导入</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Friendly minimalist hint when group is brand new & empty */}
                  {apps.length === 0 && (
                    <div
                      className={`self-center ml-2 text-[12.5px] leading-relaxed ${
                        isLight ? 'text-slate-600/85' : 'text-white/55'
                      }`}
                    >
                      直接把桌面的软件、快捷方式或文件夹拖到这里，或点击左侧「+ 添加」
                    </div>
                  )}
                </div>
              </SortableContext>
            </DndContext>
          </motion.div>
        </AnimatePresence>

        {/* Drag-and-drop overlay indicator */}
        <AnimatePresence>
          {dragOver && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 z-30 rounded-[24px] bg-sky-500/18 backdrop-blur-xs flex items-center justify-center border-2 border-dashed border-sky-400/80"
            >
              <div className="px-4 py-2 rounded-full bg-slate-950/75 text-white text-sm font-medium shadow-xl">
                松开鼠标，添加到「{group.name}」
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </LiquidGlassSurface>

      {/* Smoothly tracking bottom speech-bubble pointer arrow (▼) */}
      <motion.div
        animate={{ x: pointerLeft - 10 }}
        transition={{ type: 'spring', stiffness: 440, damping: 32 }}
        className="pointer-events-none relative h-[10px] w-[20px] -mt-[1px] overflow-visible"
      >
        <div
          className="w-3.5 h-3.5 rotate-45 mx-auto -mt-[7px] rounded-br-[3px]"
          style={{
            background:
              theme === 'liquid-light'
                ? 'rgba(242, 248, 255, 0.84)'
                : theme === 'liquid-dark'
                  ? 'rgba(24, 30, 44, 0.86)'
                  : 'rgba(20, 22, 27, 0.92)',
            boxShadow:
              theme === 'liquid-light'
                ? '1px 1px 0 0 rgba(255,255,255,0.75)'
                : '1px 1px 0 0 rgba(255,255,255,0.24)',
          }}
        />
      </motion.div>
    </motion.div>
  )
}
