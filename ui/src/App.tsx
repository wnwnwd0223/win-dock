import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { arrayMove } from '@dnd-kit/sortable'
import {
  FilePlus2,
  FolderOpen,
  FolderPlus,
  ExternalLink,
  Pencil,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type {
  DockAppItem,
  DockConfig,
  DockEntry,
  DockSettings,
  GroupColor,
  InteractiveRect,
  ViewportMetrics,
} from './types/dock'
import { hostBridge } from './bridge/hostBridge'
import { LiquidGlassFilterDefs, LiquidGlassSurface } from './components/LiquidGlassSurface'
import { DockBar } from './components/DockBar'
import { GroupDrawer } from './components/GroupDrawer'
import { SearchOverlay } from './components/SearchOverlay'
import { SettingsOverlay } from './components/SettingsOverlay'
import { ScanImportOverlay } from './components/ScanImportOverlay'
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu'

interface ContextMenuState {
  x: number
  y: number
  items: ContextMenuItem[]
}

interface RenameModalState {
  scope: 'dock' | 'group-app'
  entryId: string
  appId?: string
  currentName: string
}

export default function App() {
  const [config, setConfig] = useState<DockConfig | null>(null)
  const [backdropUrl, setBackdropUrl] = useState<string | null>(null)
  const [viewport, setViewport] = useState<ViewportMetrics | null>(null)
  const [autoStart, setAutoStart] = useState(false)

  const [activeGroupId, setActiveGroupId] = useState<string | null>(null)
  const [anchorCenterX, setAnchorCenterX] = useState<number>(window.innerWidth / 2)
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [scanTargetGroupId, setScanTargetGroupId] = useState<string | null | undefined>(undefined)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [renameModal, setRenameModal] = useState<RenameModalState | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [edgeHovered, setEdgeHovered] = useState(false)
  const [dockHovered, setDockHovered] = useState(false)

  const dockRef = useRef<HTMLDivElement | null>(null)
  const drawerRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLDivElement | null>(null)
  const settingsRef = useRef<HTMLDivElement | null>(null)
  const scanRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const renameRef = useRef<HTMLDivElement | null>(null)
  const groupButtonMap = useRef<Map<string, HTMLElement>>(new Map())

  const registerGroupEl = useCallback((groupId: string, el: HTMLElement | null) => {
    if (el) groupButtonMap.current.set(groupId, el)
    else groupButtonMap.current.delete(groupId)
  }, [])

  const persistConfig = useCallback((updater: (prev: DockConfig) => DockConfig) => {
    setConfig((prev) => {
      if (!prev) return prev
      const next = updater(prev)
      hostBridge.saveConfig(next)
      return next
    })
  }, [])

  // Initial load from C# host
  useEffect(() => {
    hostBridge.getInitState().then((init) => {
      setConfig(init.config)
      setBackdropUrl(init.wallpaperUrl)
      setViewport(init.viewport)
      setAutoStart(init.autoStart)
    })
  }, [])

  const closeAllOverlays = useCallback(() => {
    setActiveGroupId(null)
    setSearchOpen(false)
    setSettingsOpen(false)
    setScanTargetGroupId(undefined)
    setContextMenu(null)
    setRenameModal(null)
  }, [])

  // Append dropped or picked items to group or Dock
  const appendItemsToTarget = useCallback(
    (targetGroupId: string | null, newItems: DockAppItem[]) => {
      if (!newItems || newItems.length === 0) return
      persistConfig((prev) => {
        if (targetGroupId) {
          return {
            ...prev,
            items: prev.items.map((entry) => {
              if (entry.id !== targetGroupId || entry.type !== 'group') return entry
              const existing = entry.children ?? []
              const existingPaths = new Set(existing.map((c) => c.path.toLowerCase()))
              const deduped = newItems.filter((n) => !existingPaths.has(n.path.toLowerCase()))
              return { ...entry, children: [...existing, ...deduped] }
            }),
          }
        }
        // Add directly onto Dock (before search button if present)
        const existingPaths = new Set(
          prev.items.filter((i) => i.type === 'app').map((i) => i.path.toLowerCase())
        )
        const toAdd: DockEntry[] = newItems
          .filter((n) => !existingPaths.has(n.path.toLowerCase()))
          .map((n) => ({
            id: n.id,
            type: 'app',
            name: n.name,
            path: n.path,
            iconUrl: n.iconUrl,
          }))

        const searchIdx = prev.items.findIndex((i) => i.type === 'search')
        if (searchIdx >= 0) {
          const copy = [...prev.items]
          copy.splice(searchIdx, 0, ...toAdd)
          return { ...prev, items: copy }
        }
        return { ...prev, items: [...prev.items, ...toAdd] }
      })
    },
    [persistConfig]
  )

  // Listen to native events from C# host
  useEffect(() => {
    const offDrop = hostBridge.on('filesDropped', (payload) => {
      if (payload?.items?.length) {
        appendItemsToTarget(payload.targetGroupId ?? null, payload.items)
      }
    })
    const offOutside = hostBridge.on('outsideClick', () => {
      closeAllOverlays()
    })
    const offEdge = hostBridge.on('edgeHover', (payload) => {
      setEdgeHovered(Boolean(payload?.active))
    })
    const offBackdrop = hostBridge.on('backdropUpdated', (payload) => {
      if (payload?.backdropUrl) setBackdropUrl(payload.backdropUrl)
      if (payload?.viewport) setViewport(payload.viewport)
    })

    return () => {
      offDrop()
      offOutside()
      offEdge()
      offBackdrop()
    }
  }, [appendItemsToTarget, closeAllOverlays])

  // Keyboard Escape closes overlays & prevent stray file drops from navigating WebView
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAllOverlays()
    }
    const preventNav = (e: DragEvent) => {
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('dragover', preventNav)
    window.addEventListener('drop', preventNav)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('dragover', preventNav)
      window.removeEventListener('drop', preventNav)
    }
  }, [closeAllOverlays])

  // Refresh live backdrop right when opening an overlay in "live" mode
  const maybeRefreshLiveBackdrop = useCallback(async () => {
    if (config?.settings.backdropMode === 'live') {
      const res = await hostBridge.refreshBackdrop('live')
      if (res.backdropUrl) setBackdropUrl(res.backdropUrl)
      if (res.viewport) setViewport(res.viewport)
    }
  }, [config?.settings.backdropMode])

  const hasOpenOverlay = Boolean(
    activeGroupId ||
      searchOpen ||
      settingsOpen ||
      scanTargetGroupId !== undefined ||
      contextMenu ||
      renameModal
  )

  const isDockHidden = Boolean(
    config?.settings.autoHide && !edgeHovered && !dockHovered && !hasOpenOverlay
  )

  // Continuously sync interactive bounding rectangles to C# for pixel-accurate click-through
  useLayoutEffect(() => {
    const pushRects = () => {
      const rects: InteractiveRect[] = []
      const addEl = (el: HTMLElement | null, padX = 0, padTop = 0, padBottom = 0) => {
        if (!el) return
        const r = el.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0) return
        rects.push({
          x: r.left - padX,
          y: r.top - padTop,
          width: r.width + padX * 2,
          height: r.height + padTop + padBottom,
        })
      }

      if (!isDockHidden) {
        // Generous top headroom so magnified dock icons & floating tooltips stay interactive
        addEl(dockRef.current, 14, 42, 16)
      }
      addEl(drawerRef.current, 6, 6, 14)
      addEl(searchRef.current, 6, 6, 6)
      addEl(settingsRef.current, 6, 6, 6)
      addEl(scanRef.current, 6, 6, 6)
      addEl(menuRef.current, 4, 4, 4)
      addEl(renameRef.current, 4, 4, 4)

      hostBridge.setInteractiveRects(rects, hasOpenOverlay)
    }

    pushRects()
    const timer = window.setInterval(pushRects, 140)
    window.addEventListener('resize', pushRects)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', pushRects)
    }
  }, [
    isDockHidden,
    hasOpenOverlay,
    activeGroupId,
    searchOpen,
    settingsOpen,
    scanTargetGroupId,
    contextMenu,
    renameModal,
    config?.items.length,
  ])

  const updateAnchorForGroup = useCallback((groupId: string, buttonEl?: HTMLElement | null) => {
    const el = buttonEl ?? groupButtonMap.current.get(groupId)
    if (el) {
      const r = el.getBoundingClientRect()
      setAnchorCenterX(r.left + r.width / 2)
    }
  }, [])

  const handleDockItemClick = async (entry: DockEntry, buttonEl: HTMLElement) => {
    setContextMenu(null)
    if (entry.type === 'group') {
      setSearchOpen(false)
      setSettingsOpen(false)
      setScanTargetGroupId(undefined)
      if (activeGroupId === entry.id) {
        setActiveGroupId(null)
      } else {
        await maybeRefreshLiveBackdrop()
        updateAnchorForGroup(entry.id, buttonEl)
        setActiveGroupId(entry.id)
      }
    } else if (entry.type === 'search') {
      setActiveGroupId(null)
      setSettingsOpen(false)
      setScanTargetGroupId(undefined)
      if (!searchOpen) await maybeRefreshLiveBackdrop()
      setSearchOpen((v) => !v)
    } else if (entry.type === 'app') {
      await hostBridge.launch(entry.path)
    }
  }

  const handleAddGroup = () => {
    const id = `grp_${Date.now().toString(36)}`
    const groupCount = (config?.items.filter((i) => i.type === 'group').length ?? 0) + 1
    const colors: GroupColor[] = ['amber', 'sky', 'violet', 'emerald', 'rose', 'silver']
    const color = colors[(groupCount - 1) % colors.length]

    persistConfig((prev) => {
      const newGroup: DockEntry = {
        id,
        type: 'group',
        name: `新分组 ${groupCount}`,
        path: '',
        iconUrl: '',
        groupColor: color,
        children: [],
      }
      const searchIdx = prev.items.findIndex((i) => i.type === 'search')
      const items = [...prev.items]
      if (searchIdx >= 0) items.splice(searchIdx, 0, newGroup)
      else items.push(newGroup)
      return { ...prev, items }
    })

    setSearchOpen(false)
    setSettingsOpen(false)
    setScanTargetGroupId(undefined)
    window.setTimeout(() => {
      updateAnchorForGroup(id)
      setActiveGroupId(id)
    }, 60)
  }

  const handleUpdateSettings = async (patch: Partial<DockSettings>) => {
    persistConfig((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }))
    if (patch.backdropMode) {
      const res = await hostBridge.refreshBackdrop(patch.backdropMode)
      if (res.backdropUrl) setBackdropUrl(res.backdropUrl)
      if (res.viewport) setViewport(res.viewport)
    }
  }

  const handleDockContextMenu = (e: React.MouseEvent) => {
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: '新建分组',
          icon: <FolderPlus className="w-4 h-4 text-amber-400" />,
          onClick: handleAddGroup,
        },
        {
          label: '添加程序到 Dock',
          icon: <FilePlus2 className="w-4 h-4 text-sky-400" />,
          onClick: async () => {
            const res = await hostBridge.pickFiles()
            appendItemsToTarget(null, res.items)
          },
        },
        {
          label: '添加文件夹到 Dock',
          icon: <FolderOpen className="w-4 h-4 text-emerald-400" />,
          onClick: async () => {
            const res = await hostBridge.pickFolder()
            appendItemsToTarget(null, res.items)
          },
        },
        {
          label: '批量扫描快捷方式',
          icon: <Sparkles className="w-4 h-4 text-violet-400" />,
          onClick: () => {
            setActiveGroupId(null)
            setSearchOpen(false)
            setSettingsOpen(false)
            setScanTargetGroupId(null)
          },
        },
        {
          label: '外观与设置',
          icon: <SlidersHorizontal className="w-4 h-4" />,
          dividerBefore: true,
          onClick: () => {
            setActiveGroupId(null)
            setSearchOpen(false)
            setSettingsOpen(true)
          },
        },
      ],
    })
  }

  const handleItemContextMenu = (e: React.MouseEvent, entry: DockEntry) => {
    if (entry.type === 'search') {
      handleDockContextMenu(e)
      return
    }

    const menuItems: ContextMenuItem[] = []
    if (entry.type === 'app') {
      menuItems.push(
        {
          label: '打开',
          icon: <ExternalLink className="w-4 h-4 text-sky-400" />,
          onClick: () => hostBridge.launch(entry.path),
        },
        {
          label: '打开文件所在位置',
          icon: <FolderOpen className="w-4 h-4 text-amber-400" />,
          onClick: () => hostBridge.openLocation(entry.path),
        },
        {
          label: '重命名',
          icon: <Pencil className="w-4 h-4" />,
          onClick: () => {
            setRenameDraft(entry.name)
            setRenameModal({ scope: 'dock', entryId: entry.id, currentName: entry.name })
          },
        },
        {
          label: '从 Dock 移除',
          icon: <Trash2 className="w-4 h-4" />,
          danger: true,
          dividerBefore: true,
          onClick: () => {
            persistConfig((prev) => ({
              ...prev,
              items: prev.items.filter((i) => i.id !== entry.id),
            }))
          },
        }
      )
    } else if (entry.type === 'group') {
      menuItems.push(
        {
          label: '打开此分组',
          icon: <FolderOpen className="w-4 h-4 text-amber-400" />,
          onClick: () => {
            updateAnchorForGroup(entry.id)
            setActiveGroupId(entry.id)
          },
        },
        {
          label: '向分组添加程序',
          icon: <FilePlus2 className="w-4 h-4 text-sky-400" />,
          onClick: async () => {
            const res = await hostBridge.pickFiles()
            appendItemsToTarget(entry.id, res.items)
          },
        },
        {
          label: '重命名分组',
          icon: <Pencil className="w-4 h-4" />,
          onClick: () => {
            setRenameDraft(entry.name)
            setRenameModal({ scope: 'dock', entryId: entry.id, currentName: entry.name })
          },
        },
        {
          label: '删除分组',
          icon: <Trash2 className="w-4 h-4" />,
          danger: true,
          dividerBefore: true,
          onClick: () => {
            if (activeGroupId === entry.id) setActiveGroupId(null)
            persistConfig((prev) => ({
              ...prev,
              items: prev.items.filter((i) => i.id !== entry.id),
            }))
          },
        }
      )
    }

    setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems })
  }

  const handleGroupAppContextMenu = (
    e: React.MouseEvent,
    groupId: string,
    app: DockAppItem
  ) => {
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: '打开',
          icon: <ExternalLink className="w-4 h-4 text-sky-400" />,
          onClick: () => hostBridge.launch(app.path),
        },
        {
          label: '打开文件所在位置',
          icon: <FolderOpen className="w-4 h-4 text-amber-400" />,
          onClick: () => hostBridge.openLocation(app.path),
        },
        {
          label: '重命名',
          icon: <Pencil className="w-4 h-4" />,
          onClick: () => {
            setRenameDraft(app.name)
            setRenameModal({
              scope: 'group-app',
              entryId: groupId,
              appId: app.id,
              currentName: app.name,
            })
          },
        },
        {
          label: '从分组移除',
          icon: <Trash2 className="w-4 h-4" />,
          danger: true,
          dividerBefore: true,
          onClick: () => {
            persistConfig((prev) => ({
              ...prev,
              items: prev.items.map((item) =>
                item.id === groupId
                  ? { ...item, children: (item.children ?? []).filter((c) => c.id !== app.id) }
                  : item
              ),
            }))
          },
        },
      ],
    })
  }

  const commitRenameModal = () => {
    if (!renameModal) return
    const trimmed = renameDraft.trim()
    if (trimmed) {
      persistConfig((prev) => ({
        ...prev,
        items: prev.items.map((entry) => {
          if (entry.id !== renameModal.entryId) return entry
          if (renameModal.scope === 'dock') {
            return { ...entry, name: trimmed }
          }
          return {
            ...entry,
            children: (entry.children ?? []).map((c) =>
              c.id === renameModal.appId ? { ...c, name: trimmed } : c
            ),
          }
        }),
      }))
    }
    setRenameModal(null)
  }

  if (!config) return null

  const activeGroup = config.items.find((i) => i.id === activeGroupId && i.type === 'group') ?? null
  const scanTargetGroup =
    typeof scanTargetGroupId === 'string'
      ? config.items.find((i) => i.id === scanTargetGroupId)
      : null
  const isLight = config.settings.theme === 'liquid-light'

  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-end bg-transparent"
      style={{ paddingBottom: `${config.settings.bottomMargin}px` }}
      onClick={() => {
        if (contextMenu) setContextMenu(null)
      }}
    >
      <LiquidGlassFilterDefs />

      {/* Floating Overlays positioned directly above Dock */}
      <div className="mb-3 flex flex-col items-center justify-end w-full pointer-events-none">
        <AnimatePresence mode="wait">
          {activeGroup && (
            <div key="group-drawer-wrap" className="pointer-events-auto">
              <GroupDrawer
                group={activeGroup}
                anchorCenterX={anchorCenterX}
                theme={config.settings.theme}
                backdropUrl={backdropUrl}
                backdropMode={config.settings.backdropMode}
                viewport={viewport}
                glassOpacity={config.settings.glassOpacity}
                drawerRef={drawerRef}
                onClose={() => setActiveGroupId(null)}
                onLaunchApp={(app) => hostBridge.launch(app.path)}
                onRenameGroup={(groupId, newName) => {
                  persistConfig((prev) => ({
                    ...prev,
                    items: prev.items.map((i) => (i.id === groupId ? { ...i, name: newName } : i)),
                  }))
                }}
                onChangeGroupColor={(groupId, color) => {
                  persistConfig((prev) => ({
                    ...prev,
                    items: prev.items.map((i) => (i.id === groupId ? { ...i, groupColor: color } : i)),
                  }))
                }}
                onDeleteGroup={(groupId) => {
                  setActiveGroupId(null)
                  persistConfig((prev) => ({
                    ...prev,
                    items: prev.items.filter((i) => i.id !== groupId),
                  }))
                }}
                onReorderApps={(groupId, activeId, overId) => {
                  persistConfig((prev) => ({
                    ...prev,
                    items: prev.items.map((item) => {
                      if (item.id !== groupId || !item.children) return item
                      const oldIdx = item.children.findIndex((c) => c.id === activeId)
                      const newIdx = item.children.findIndex((c) => c.id === overId)
                      if (oldIdx < 0 || newIdx < 0) return item
                      return { ...item, children: arrayMove(item.children, oldIdx, newIdx) }
                    }),
                  }))
                }}
                onAppContextMenu={handleGroupAppContextMenu}
                onPickFiles={async (groupId) => {
                  const res = await hostBridge.pickFiles()
                  appendItemsToTarget(groupId, res.items)
                }}
                onPickFolder={async (groupId) => {
                  const res = await hostBridge.pickFolder()
                  appendItemsToTarget(groupId, res.items)
                }}
                onOpenScanImport={(groupId) => {
                  setActiveGroupId(null)
                  setScanTargetGroupId(groupId)
                }}
                onDropFiles={(files, groupId) => hostBridge.dropFiles(files, groupId)}
              />
            </div>
          )}

          {searchOpen && !activeGroup && (
            <div key="search-wrap" className="pointer-events-auto">
              <SearchOverlay
                items={config.items}
                theme={config.settings.theme}
                backdropUrl={backdropUrl}
                backdropMode={config.settings.backdropMode}
                viewport={viewport}
                glassOpacity={config.settings.glassOpacity}
                overlayRef={searchRef}
                onLaunch={(app) => hostBridge.launch(app.path)}
                onClose={() => setSearchOpen(false)}
              />
            </div>
          )}

          {settingsOpen && !activeGroup && !searchOpen && (
            <div key="settings-wrap" className="pointer-events-auto">
              <SettingsOverlay
                settings={config.settings}
                autoStart={autoStart}
                backdropUrl={backdropUrl}
                viewport={viewport}
                overlayRef={settingsRef}
                onUpdateSettings={handleUpdateSettings}
                onToggleAutoStart={async (enabled) => {
                  const res = await hostBridge.setAutoStart(enabled)
                  setAutoStart(res.enabled)
                }}
                onRefreshBackdrop={async () => {
                  const res = await hostBridge.refreshBackdrop(config.settings.backdropMode)
                  if (res.backdropUrl) setBackdropUrl(res.backdropUrl)
                  if (res.viewport) setViewport(res.viewport)
                }}
                onOpenDataFolder={() => hostBridge.openDataFolder()}
                onExitApp={() => hostBridge.exitApp()}
                onClose={() => setSettingsOpen(false)}
              />
            </div>
          )}

          {scanTargetGroupId !== undefined && (
            <div key="scan-wrap" className="pointer-events-auto">
              <ScanImportOverlay
                targetGroupId={scanTargetGroupId}
                targetGroupName={scanTargetGroup?.name ?? 'Dock 主栏'}
                theme={config.settings.theme}
                backdropUrl={backdropUrl}
                backdropMode={config.settings.backdropMode}
                viewport={viewport}
                glassOpacity={config.settings.glassOpacity}
                overlayRef={scanRef}
                onImport={(targetId, items) => {
                  appendItemsToTarget(targetId, items)
                  if (targetId) {
                    window.setTimeout(() => {
                      updateAnchorForGroup(targetId)
                      setActiveGroupId(targetId)
                    }, 80)
                  }
                }}
                onClose={() => setScanTargetGroupId(undefined)}
              />
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Floating Liquid Glass Dock */}
      <motion.div
        onMouseEnter={() => setDockHovered(true)}
        onMouseLeave={() => setDockHovered(false)}
        animate={{
          y: isDockHidden ? 110 : 0,
          opacity: isDockHidden ? 0 : 1,
        }}
        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
        className="pointer-events-auto"
      >
        <DockBar
          items={config.items}
          activeGroupId={activeGroupId}
          searchOpen={searchOpen}
          settingsOpen={settingsOpen}
          theme={config.settings.theme}
          backdropUrl={backdropUrl}
          backdropMode={config.settings.backdropMode}
          viewport={viewport}
          glassOpacity={config.settings.glassOpacity}
          baseIconSize={config.settings.iconSize}
          magnification={config.settings.magnification}
          dockRef={dockRef}
          onItemClick={handleDockItemClick}
          onItemContextMenu={handleItemContextMenu}
          onDockContextMenu={handleDockContextMenu}
          onReorder={(activeId, overId) => {
            persistConfig((prev) => {
              const oldIdx = prev.items.findIndex((i) => i.id === activeId)
              const newIdx = prev.items.findIndex((i) => i.id === overId)
              if (oldIdx < 0 || newIdx < 0) return prev
              return { ...prev, items: arrayMove(prev.items, oldIdx, newIdx) }
            })
          }}
          onDropFiles={(files, targetGroupId) => hostBridge.dropFiles(files, targetGroupId)}
          onQuickAddGroup={handleAddGroup}
          onToggleSettings={async () => {
            setActiveGroupId(null)
            setSearchOpen(false)
            setScanTargetGroupId(undefined)
            if (!settingsOpen) await maybeRefreshLiveBackdrop()
            setSettingsOpen((v) => !v)
          }}
          registerGroupEl={registerGroupEl}
        />
      </motion.div>

      {/* Right-click Liquid Glass Context Menu */}
      <AnimatePresence>
        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            theme={config.settings.theme}
            items={contextMenu.items}
            menuRef={menuRef}
            onClose={() => setContextMenu(null)}
          />
        )}
      </AnimatePresence>

      {/* Inline Rename Dialog */}
      <AnimatePresence>
        {renameModal && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94 }}
            className="fixed bottom-28 z-50 w-72"
          >
            <LiquidGlassSurface
              surfaceRef={renameRef}
              theme={config.settings.theme}
              backdropUrl={backdropUrl}
              backdropMode={config.settings.backdropMode}
              viewport={viewport}
              opacity={0.82}
              roundedClass="rounded-2xl"
              contentClassName="p-3.5"
            >
              <div className={`text-[12.5px] font-medium mb-2 ${isLight ? 'text-slate-800' : 'text-white/90'}`}>
                重命名
              </div>
              <input
                autoFocus
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRenameModal()
                  if (e.key === 'Escape') setRenameModal(null)
                }}
                className={`w-full px-3 py-1.5 rounded-xl text-[13px] outline-none border mb-2.5 ${
                  isLight
                    ? 'bg-white/80 border-slate-900/15 text-slate-900'
                    : 'bg-white/10 border-white/20 text-white'
                }`}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenameModal(null)}
                  className={`px-3 py-1 rounded-xl text-[12px] cursor-pointer ${
                    isLight ? 'bg-slate-900/8 text-slate-700' : 'bg-white/10 text-white/80'
                  }`}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={commitRenameModal}
                  className="px-3.5 py-1 rounded-xl text-[12px] font-medium bg-sky-500 text-white cursor-pointer"
                >
                  确定
                </button>
              </div>
            </LiquidGlassSurface>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
