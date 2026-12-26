import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { arrayMove } from '@dnd-kit/sortable'
import {
  ArrowDownToLine,
  ArrowRightLeft,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Pencil,
  RefreshCw,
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
import { DEFAULT_SETTINGS, hostBridge } from './bridge/hostBridge'
import { getMotionFeel, resolveColorMode } from './theme/designTokens'
import {
  LiquidGlassFilterDefs,
  LiquidGlassSurface,
  getUntransformedViewportRect,
} from './components/LiquidGlassSurface'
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
  const [systemLight, setSystemLight] = useState(false)
  const [hotkeyRegistered, setHotkeyRegistered] = useState(true)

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
  const [toastText, setToastText] = useState<string | null>(null)

  const toastTimerRef = useRef<number | null>(null)
  const leaveHideTimerRef = useRef<number | null>(null)
  const saveDebounceRef = useRef<number | null>(null)
  const pendingConfigRef = useRef<DockConfig | null>(null)
  const lastRectSigRef = useRef<string>('')
  const rectSyncRafRef = useRef<number>(0)
  const latestStateRef = useRef({
    config,
    activeGroupId,
    searchOpen,
    settingsOpen,
    scanTargetGroupId,
    contextMenu,
    renameModal,
    systemLight,
  })
  latestStateRef.current = {
    config,
    activeGroupId,
    searchOpen,
    settingsOpen,
    scanTargetGroupId,
    contextMenu,
    renameModal,
    systemLight,
  }

  const dockRef = useRef<HTMLDivElement | null>(null)
  const drawerRef = useRef<HTMLDivElement | null>(null)
  const addMenuRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLDivElement | null>(null)
  const settingsRef = useRef<HTMLDivElement | null>(null)
  const scanRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const renameRef = useRef<HTMLDivElement | null>(null)
  const groupCenterMap = useRef<Map<string, () => number>>(new Map())
  const replayTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (replayTimerRef.current) window.clearTimeout(replayTimerRef.current)
    }
  }, [])

  const showToast = useCallback((message: string) => {
    setToastText(message)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null)
    }, 1900)
  }, [])

  const registerGroupCenter = useCallback((groupId: string, getter: (() => number) | null) => {
    if (getter) groupCenterMap.current.set(groupId, getter)
    else groupCenterMap.current.delete(groupId)
  }, [])

  const flushSaveConfig = useCallback((cfg: DockConfig) => {
    pendingConfigRef.current = null
    if (saveDebounceRef.current) {
      window.clearTimeout(saveDebounceRef.current)
      saveDebounceRef.current = null
    }
    hostBridge.saveConfig(cfg).then((res) => {
      if (typeof res?.hotkeyRegistered === 'boolean') {
        setHotkeyRegistered(res.hotkeyRegistered)
      }
    })
  }, [])

  const persistConfig = useCallback(
    (updater: (prev: DockConfig) => DockConfig, debounceMs = 0) => {
      setConfig((prev) => {
        if (!prev) return prev
        const next = updater(prev)
        if (debounceMs > 0) {
          pendingConfigRef.current = next
          if (saveDebounceRef.current) window.clearTimeout(saveDebounceRef.current)
          saveDebounceRef.current = window.setTimeout(() => {
            if (pendingConfigRef.current) flushSaveConfig(pendingConfigRef.current)
          }, debounceMs)
        } else {
          flushSaveConfig(next)
        }
        return next
      })
    },
    [flushSaveConfig]
  )

  // Flush any pending debounced config save on unload
  useEffect(() => {
    return () => {
      if (pendingConfigRef.current) flushSaveConfig(pendingConfigRef.current)
    }
  }, [flushSaveConfig])

  // Initial load
  useEffect(() => {
    hostBridge.getInitState().then((init) => {
      setConfig(init.config)
      setBackdropUrl(init.wallpaperUrl)
      setViewport(init.viewport)
      setAutoStart(init.autoStart)
      setSystemLight(Boolean(init.systemLight))
      setHotkeyRegistered(init.hotkeyRegistered ?? true)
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

  const appendItemsToTarget = useCallback(
    (targetGroupId: string | null, newItems: DockAppItem[]) => {
      if (!newItems || newItems.length === 0) return
      let addedCount = 0
      persistConfig((prev) => {
        if (targetGroupId) {
          return {
            ...prev,
            items: prev.items.map((entry) => {
              if (entry.id !== targetGroupId || entry.type !== 'group') return entry
              const existing = entry.children ?? []
              const existingPaths = new Set(existing.map((c) => c.path.toLowerCase()))
              const deduped = newItems.filter((n) => !existingPaths.has(n.path.toLowerCase()))
              addedCount = deduped.length
              return { ...entry, children: [...existing, ...deduped] }
            }),
          }
        }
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
        addedCount = toAdd.length

        const searchIdx = prev.items.findIndex((i) => i.type === 'search')
        if (searchIdx >= 0) {
          const copy = [...prev.items]
          copy.splice(searchIdx, 0, ...toAdd)
          return { ...prev, items: copy }
        }
        return { ...prev, items: [...prev.items, ...toAdd] }
      })
      window.setTimeout(() => {
        if (addedCount > 0) showToast(`已添加 ${addedCount} 个项目`)
        else showToast('项目已存在，无需重复添加')
      }, 20)
    },
    [persistConfig, showToast]
  )

  const maybeRefreshLiveBackdrop = useCallback(async () => {
    if (config?.settings.backdropMode === 'live') {
      const res = await hostBridge.refreshBackdrop('live')
      if (res.backdropUrl) setBackdropUrl(res.backdropUrl)
      if (res.viewport) setViewport(res.viewport)
    }
  }, [config?.settings.backdropMode])

  // Native host events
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
    const offSysTheme = hostBridge.on('systemThemeChanged', (payload) => {
      setSystemLight(Boolean(payload?.systemLight))
    })
    const offAutoStart = hostBridge.on('autoStartChanged', (payload) => {
      setAutoStart(Boolean(payload?.enabled))
    })
    const offToggleSearch = hostBridge.on('toggleSearch', () => {
      setActiveGroupId(null)
      setSettingsOpen(false)
      setScanTargetGroupId(undefined)
      setContextMenu(null)
      setRenameModal(null)
      setSearchOpen((prev) => {
        if (!prev) maybeRefreshLiveBackdrop()
        return !prev
      })
    })

    return () => {
      offDrop()
      offOutside()
      offEdge()
      offBackdrop()
      offSysTheme()
      offAutoStart()
      offToggleSearch()
    }
  }, [appendItemsToTarget, closeAllOverlays, maybeRefreshLiveBackdrop])

  // Capture-phase global pointerdown closes ContextMenu even when child buttons stopPropagation
  useEffect(() => {
    if (!contextMenu) return
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return
      setContextMenu(null)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [contextMenu])

  // Keyboard Escape + prevent accidental browser file navigation on drop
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

  const updateAnchorForGroup = useCallback((groupId: string, explicitCenterX?: number) => {
    if (typeof explicitCenterX === 'number' && Number.isFinite(explicitCenterX)) {
      setAnchorCenterX(explicitCenterX)
      return
    }
    const getter = groupCenterMap.current.get(groupId)
    if (getter) {
      const cx = getter()
      if (Number.isFinite(cx) && cx > 0) setAnchorCenterX(cx)
    }
  }, [])

  // Keep pointer arrow aligned when window resizes or Dock items/sizes shift
  useLayoutEffect(() => {
    if (!activeGroupId) return
    const sync = () => updateAnchorForGroup(activeGroupId)
    sync()
    const raf = requestAnimationFrame(sync)
    window.addEventListener('resize', sync)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', sync)
    }
  }, [
    activeGroupId,
    config?.items,
    config?.settings.iconSize,
    config?.settings.cornerStyle,
    updateAnchorForGroup,
  ])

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

  const pushInteractiveRectsNow = useCallback(() => {
    const st = latestStateRef.current
    const activeOverlay =
      st.scanTargetGroupId !== undefined
        ? 'scan'
        : st.activeGroupId
          ? 'group'
          : st.searchOpen
            ? 'search'
            : st.settingsOpen
              ? 'settings'
              : null

    const rects: InteractiveRect[] = []
    const addUntransformedEl = (el: HTMLElement | null, padX = 0, padTop = 0, padBottom = 0) => {
      if (!el) return
      const r = getUntransformedViewportRect(el)
      if (r.width <= 0 || r.height <= 0) return
      rects.push({
        x: Math.round(r.left - padX),
        y: Math.round(r.top - padTop),
        width: Math.round(r.width + padX * 2),
        height: Math.round(r.height + padTop + padBottom),
      })
    }

    if (!isDockHidden) {
      addUntransformedEl(dockRef.current, 16, 48, 18)
    }
    if (activeOverlay === 'group') {
      addUntransformedEl(drawerRef.current, 6, 6, 16)
      addUntransformedEl(addMenuRef.current, 4, 4, 4)
    } else if (activeOverlay === 'search') {
      addUntransformedEl(searchRef.current, 6, 6, 6)
    } else if (activeOverlay === 'settings') {
      addUntransformedEl(settingsRef.current, 6, 6, 6)
    } else if (activeOverlay === 'scan') {
      addUntransformedEl(scanRef.current, 6, 6, 6)
    }
    if (st.contextMenu) addUntransformedEl(menuRef.current, 4, 4, 4)
    if (st.renameModal) addUntransformedEl(renameRef.current, 4, 4, 4)

    const sig = `${hasOpenOverlay ? 1 : 0}|${rects
      .map((r) => `${r.x},${r.y},${r.width},${r.height}`)
      .join(';')}`
    if (sig === lastRectSigRef.current) return
    lastRectSigRef.current = sig
    hostBridge.setInteractiveRects(rects, hasOpenOverlay)
  }, [hasOpenOverlay, isDockHidden])

  const schedulePushRects = useCallback(() => {
    if (rectSyncRafRef.current) return
    rectSyncRafRef.current = requestAnimationFrame(() => {
      rectSyncRafRef.current = 0
      pushInteractiveRectsNow()
    })
  }, [pushInteractiveRectsNow])

  useEffect(() => {
    return () => {
      if (rectSyncRafRef.current) cancelAnimationFrame(rectSyncRafRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    pushInteractiveRectsNow()
    schedulePushRects()
    window.addEventListener('resize', schedulePushRects)
    return () => {
      window.removeEventListener('resize', schedulePushRects)
    }
  }, [
    pushInteractiveRectsNow,
    schedulePushRects,
    hasOpenOverlay,
    activeGroupId,
    searchOpen,
    settingsOpen,
    scanTargetGroupId,
    contextMenu,
    renameModal,
    config?.items.length,
    config?.settings.iconSize,
    config?.settings.bottomMargin,
    config?.settings.drawerAnimation,
  ])

  const handleLaunch = useCallback(
    async (name: string, path: string) => {
      const res = await hostBridge.launch(path)
      if (!res.ok) {
        showToast(`无法打开「${name}」，请检查路径是否存在`)
      }
    },
    [showToast]
  )

  const handleDockItemClick = useCallback(
    async (entry: DockEntry, restingCenterX: number) => {
      if (replayTimerRef.current) {
        window.clearTimeout(replayTimerRef.current)
        replayTimerRef.current = null
      }
      const st = latestStateRef.current
      setContextMenu(null)
      setRenameModal(null)
      if (entry.type === 'group') {
        setSearchOpen(false)
        setSettingsOpen(false)
        setScanTargetGroupId(undefined)
        if (st.activeGroupId === entry.id) {
          setActiveGroupId(null)
        } else {
          await maybeRefreshLiveBackdrop()
          updateAnchorForGroup(entry.id, restingCenterX)
          setActiveGroupId(entry.id)
        }
      } else if (entry.type === 'search') {
        setActiveGroupId(null)
        setSettingsOpen(false)
        setScanTargetGroupId(undefined)
        if (!st.searchOpen) await maybeRefreshLiveBackdrop()
        setSearchOpen((v) => !v)
      } else if (entry.type === 'app') {
        await handleLaunch(entry.name, entry.path)
      }
    },
    [handleLaunch, maybeRefreshLiveBackdrop, updateAnchorForGroup]
  )

  const handleAddGroup = useCallback(() => {
    const id = `grp_${Date.now().toString(36)}`
    const currentItems = latestStateRef.current.config?.items ?? []
    const groupCount = currentItems.filter((i) => i.type === 'group').length + 1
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
    setRenameModal(null)
    window.setTimeout(() => {
      updateAnchorForGroup(id)
      setActiveGroupId(id)
    }, 65)
    showToast(`已新建「新分组 ${groupCount}」`)
  }, [persistConfig, showToast, updateAnchorForGroup])

  const handleDockReorder = useCallback(
    (activeId: string, overId: string) => {
      persistConfig((prev) => {
        const oldIdx = prev.items.findIndex((i) => i.id === activeId)
        const newIdx = prev.items.findIndex((i) => i.id === overId)
        if (oldIdx < 0 || newIdx < 0) return prev
        return { ...prev, items: arrayMove(prev.items, oldIdx, newIdx) }
      })
    },
    [persistConfig]
  )

  const handleDockDropFiles = useCallback((files: FileList, targetGroupId: string | null) => {
    hostBridge.dropFiles(files, targetGroupId)
  }, [])

  const handleToggleSettings = useCallback(async () => {
    const wasOpen = latestStateRef.current.settingsOpen
    setActiveGroupId(null)
    setSearchOpen(false)
    setScanTargetGroupId(undefined)
    setRenameModal(null)
    if (!wasOpen) await maybeRefreshLiveBackdrop()
    setSettingsOpen((v) => !v)
  }, [maybeRefreshLiveBackdrop])

  const handleUpdateSettings = async (patch: Partial<DockSettings>) => {
    // Debounce high-frequency continuous slider edits; persist discrete toggles immediately
    const isSliderOnly =
      Object.keys(patch).every((k) =>
        ['glassOpacity', 'blurStrength', 'refractionStrength', 'iconSize', 'bottomMargin'].includes(
          k
        )
      )
    persistConfig(
      (prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }),
      isSliderOnly ? 220 : 0
    )
    if (patch.backdropMode) {
      const res = await hostBridge.refreshBackdrop(patch.backdropMode)
      if (res.backdropUrl) setBackdropUrl(res.backdropUrl)
      if (res.viewport) setViewport(res.viewport)
    }
  }

  const openScanImportFor = useCallback(
    async (groupId: string | null) => {
      await maybeRefreshLiveBackdrop()
      setActiveGroupId(null)
      setSearchOpen(false)
      setSettingsOpen(false)
      setRenameModal(null)
      setScanTargetGroupId(groupId)
    },
    [maybeRefreshLiveBackdrop]
  )

  const handleDockContextMenu = useCallback(
    (e: React.MouseEvent) => {
      const st = latestStateRef.current
      const lightNow = st.config
        ? resolveColorMode(st.config.settings.colorMode, st.systemLight) === 'light'
        : false
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            label: '新建分组',
            icon: <FolderPlus className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
            onClick: handleAddGroup,
          },
          {
            label: '添加程序到 Dock',
            icon: <FilePlus2 className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: async () => {
              const res = await hostBridge.pickFiles()
              appendItemsToTarget(null, res.items)
            },
          },
          {
            label: '添加文件夹到 Dock',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
            onClick: async () => {
              const res = await hostBridge.pickFolder()
              appendItemsToTarget(null, res.items)
            },
          },
          {
            label: '批量扫描快捷方式',
            icon: <Sparkles className={`w-4 h-4 ${lightNow ? 'text-violet-600' : 'text-violet-400'}`} />,
            onClick: () => openScanImportFor(null),
          },
          {
            label: '材质、动效与设置',
            icon: <SlidersHorizontal className="w-4 h-4" />,
            dividerBefore: true,
            onClick: async () => {
              await maybeRefreshLiveBackdrop()
              setActiveGroupId(null)
              setSearchOpen(false)
              setScanTargetGroupId(undefined)
              setRenameModal(null)
              setSettingsOpen(true)
            },
          },
        ],
      })
    },
    [appendItemsToTarget, handleAddGroup, maybeRefreshLiveBackdrop, openScanImportFor]
  )

  const handleItemContextMenu = useCallback(
    (e: React.MouseEvent, entry: DockEntry) => {
      if (entry.type === 'search') {
        handleDockContextMenu(e)
        return
      }

      const st = latestStateRef.current
      const lightNow = st.config
        ? resolveColorMode(st.config.settings.colorMode, st.systemLight) === 'light'
        : false
      const groups = st.config?.items.filter((i) => i.type === 'group') ?? []
      const menuItems: ContextMenuItem[] = []

      if (entry.type === 'app') {
        menuItems.push(
          {
            label: '打开',
            icon: <ExternalLink className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: () => handleLaunch(entry.name, entry.path),
          },
          {
            label: '打开文件所在位置',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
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
            label: '刷新高清图标',
            icon: <RefreshCw className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
            onClick: async () => {
              const res = await hostBridge.refreshIcon(entry.path)
              if (res.iconUrl) {
                persistConfig((prev) => ({
                  ...prev,
                  items: prev.items.map((i) =>
                    i.id === entry.id ? { ...i, iconUrl: res.iconUrl } : i
                  ),
                }))
                showToast('高清图标已刷新')
              }
            },
          }
        )

        groups.slice(0, 4).forEach((target, idx) => {
          menuItems.push({
            label: `移入「${target.name}」`,
            icon: <ArrowRightLeft className={`w-4 h-4 ${lightNow ? 'text-violet-600' : 'text-violet-400'}`} />,
            dividerBefore: idx === 0,
            onClick: () => {
              const moved: DockAppItem = {
                id: entry.id,
                name: entry.name,
                path: entry.path,
                iconUrl: entry.iconUrl,
              }
              persistConfig((prev) => ({
                ...prev,
                items: prev.items
                  .filter((i) => i.id !== entry.id)
                  .map((i) =>
                    i.id === target.id
                      ? { ...i, children: [...(i.children ?? []), moved] }
                      : i
                  ),
              }))
              showToast(`已移入「${target.name}」`)
            },
          })
        })

        menuItems.push({
          label: '从 Dock 移除',
          icon: <Trash2 className="w-4 h-4" />,
          danger: true,
          dividerBefore: true,
          onClick: () => {
            persistConfig((prev) => ({
              ...prev,
              items: prev.items.filter((i) => i.id !== entry.id),
            }))
            showToast(`已移除「${entry.name}」`)
          },
        })
      } else if (entry.type === 'group') {
        menuItems.push(
          {
            label: '打开此分组',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
            onClick: async () => {
              await maybeRefreshLiveBackdrop()
              updateAnchorForGroup(entry.id)
              setActiveGroupId(entry.id)
            },
          },
          {
            label: '向分组添加程序',
            icon: <FilePlus2 className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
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
              if (latestStateRef.current.activeGroupId === entry.id) setActiveGroupId(null)
              persistConfig((prev) => ({
                ...prev,
                items: prev.items.filter((i) => i.id !== entry.id),
              }))
              showToast(`已删除分组「${entry.name}」`)
            },
          }
        )
      }

      setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems })
    },
    [
      appendItemsToTarget,
      handleDockContextMenu,
      handleLaunch,
      maybeRefreshLiveBackdrop,
      persistConfig,
      showToast,
      updateAnchorForGroup,
    ]
  )

  const handleGroupAppContextMenu = (
    e: React.MouseEvent,
    groupId: string,
    app: DockAppItem
  ) => {
    const lightNow = config ? resolveColorMode(config.settings.colorMode, systemLight) === 'light' : false
    const otherGroups =
      config?.items.filter((i) => i.type === 'group' && i.id !== groupId) ?? []

    const menuItems: ContextMenuItem[] = [
      {
        label: '打开',
        icon: <ExternalLink className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
        onClick: () => handleLaunch(app.name, app.path),
      },
      {
        label: '打开文件所在位置',
        icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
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
        label: '刷新高清图标',
        icon: <RefreshCw className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
        onClick: async () => {
          const res = await hostBridge.refreshIcon(app.path)
          if (res.iconUrl) {
            persistConfig((prev) => ({
              ...prev,
              items: prev.items.map((item) =>
                item.id === groupId
                  ? {
                      ...item,
                      children: (item.children ?? []).map((c) =>
                        c.id === app.id ? { ...c, iconUrl: res.iconUrl } : c
                      ),
                    }
                  : item
              ),
            }))
            showToast('高清图标已刷新')
          }
        },
      },
      {
        label: '移动到 Dock 主栏',
        icon: <ArrowDownToLine className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
        dividerBefore: true,
        onClick: () => {
          persistConfig((prev) => {
            const withoutApp = prev.items.map((item) =>
              item.id === groupId
                ? { ...item, children: (item.children ?? []).filter((c) => c.id !== app.id) }
                : item
            )
            const promoted: DockEntry = {
              id: app.id,
              type: 'app',
              name: app.name,
              path: app.path,
              iconUrl: app.iconUrl,
            }
            const searchIdx = withoutApp.findIndex((i) => i.type === 'search')
            if (searchIdx >= 0) withoutApp.splice(searchIdx, 0, promoted)
            else withoutApp.push(promoted)
            return { ...prev, items: withoutApp }
          })
          showToast(`已将「${app.name}」移到 Dock`)
        },
      },
    ]

    for (const targetGrp of otherGroups.slice(0, 3)) {
      menuItems.push({
        label: `移动到「${targetGrp.name}」`,
        icon: <ArrowRightLeft className={`w-4 h-4 ${lightNow ? 'text-violet-600' : 'text-violet-400'}`} />,
        onClick: () => {
          persistConfig((prev) => ({
            ...prev,
            items: prev.items.map((item) => {
              if (item.id === groupId) {
                return { ...item, children: (item.children ?? []).filter((c) => c.id !== app.id) }
              }
              if (item.id === targetGrp.id) {
                return { ...item, children: [...(item.children ?? []), app] }
              }
              return item
            }),
          }))
          showToast(`已移动到「${targetGrp.name}」`)
        },
      })
    }

    menuItems.push({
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
        showToast(`已移除「${app.name}」`)
      },
    })

    setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems })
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

  const existingPathsForScan = useMemo(() => {
    const set = new Set<string>()
    if (!config || scanTargetGroupId === undefined) return set
    if (scanTargetGroupId === null) {
      config.items
        .filter((i) => i.type === 'app')
        .forEach((i) => set.add(i.path.toLowerCase()))
    } else {
      const grp = config.items.find((i) => i.id === scanTargetGroupId)
      ;(grp?.children ?? []).forEach((c) => set.add(c.path.toLowerCase()))
    }
    return set
  }, [config, scanTargetGroupId])

  if (!config) return null

  const { settings } = config
  const feel = getMotionFeel(settings.motionFeel)
  const resolvedMode = resolveColorMode(settings.colorMode, systemLight)
  const isLight = resolvedMode === 'light'
  const activeGroup =
    config.items.find((i) => i.id === activeGroupId && i.type === 'group') ?? null
  const scanTargetGroup =
    typeof scanTargetGroupId === 'string'
      ? config.items.find((i) => i.id === scanTargetGroupId)
      : null

  // Single mutually-exclusive overlay slot for clean AnimatePresence mode="wait" exit choreography
  const activeOverlayKind =
    scanTargetGroupId !== undefined
      ? 'scan'
      : activeGroup
        ? 'group'
        : searchOpen
          ? 'search'
          : settingsOpen
            ? 'settings'
            : null

  const renameBottomPx = settings.bottomMargin + settings.iconSize + 52
  const glassLayoutKey = `${settings.bottomMargin}-${settings.iconSize}-${settings.dockStyle}-${settings.shelfLength}-${settings.shelfDepth}-${settings.shelfThickness}-${settings.shelfTilt}-${isDockHidden ? 1 : 0}`

  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-end bg-transparent"
      style={{ paddingBottom: `${settings.bottomMargin}px` }}
    >
      <LiquidGlassFilterDefs
        refractionStrength={settings.refractionStrength}
        dispersionStrength={settings.dispersionStrength}
      />

      {/* Lightweight Glass Toast Pill (no wasteful backdrop-blur over transparent desktop) */}
      <AnimatePresence>
        {toastText && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', ...feel.pointerSpring } }}
            exit={{ opacity: 0, y: -6, scale: 0.95, transition: feel.fastExit }}
            style={{ willChange: 'transform, opacity' }}
            className={`pointer-events-none fixed top-6 z-50 px-4 py-1.5 rounded-full text-[12px] font-medium shadow-xl border ${
              isLight
                ? 'bg-white/95 border-slate-900/12 text-slate-800'
                : 'bg-slate-900/94 border-white/20 text-white/95'
            }`}
          >
            {toastText}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Overlays directly above Dock — onExitComplete guarantees Win32 hit-rect sync after mode="wait" */}
      <div className="mb-3 flex flex-col items-center justify-end w-full pointer-events-none">
        <AnimatePresence mode="wait" onExitComplete={pushInteractiveRectsNow}>
          {activeOverlayKind === 'group' && activeGroup && (
            <GroupDrawer
              key="overlay-group-drawer"
              group={activeGroup}
              anchorCenterX={anchorCenterX}
              material={settings.material}
              resolvedMode={resolvedMode}
              backdropUrl={backdropUrl}
              backdropMode={settings.backdropMode}
              viewport={viewport}
              glassOpacity={settings.glassOpacity}
              blurStrength={settings.blurStrength}
              refractionStrength={settings.refractionStrength}
              dispersionStrength={settings.dispersionStrength}
              specularIntensity={settings.specularIntensity}
              saturationBoost={settings.saturationBoost}
              cornerStyle={settings.cornerStyle}
              drawerAnimation={settings.drawerAnimation}
              motionFeel={settings.motionFeel}
              drawerRef={drawerRef}
              addMenuRef={addMenuRef}
              layoutKey={glassLayoutKey}
              onSyncRects={schedulePushRects}
              onClose={() => {
                if (replayTimerRef.current) {
                  window.clearTimeout(replayTimerRef.current)
                  replayTimerRef.current = null
                }
                setActiveGroupId(null)
              }}
              onLaunchApp={(app) => handleLaunch(app.name, app.path)}
              onSelectDrawerAnimation={(anim, replay) => {
                handleUpdateSettings({ drawerAnimation: anim })
                if (replay) {
                  const gid = latestStateRef.current.activeGroupId
                  if (gid) {
                    if (replayTimerRef.current) window.clearTimeout(replayTimerRef.current)
                    setActiveGroupId(null)
                    replayTimerRef.current = window.setTimeout(() => {
                      replayTimerRef.current = null
                      updateAnchorForGroup(gid)
                      setActiveGroupId(gid)
                    }, 240)
                  }
                }
              }}
              onRenameGroup={(groupId, newName) => {
                persistConfig((prev) => ({
                  ...prev,
                  items: prev.items.map((i) => (i.id === groupId ? { ...i, name: newName } : i)),
                }))
              }}
              onChangeGroupColor={(groupId, color) => {
                persistConfig((prev) => ({
                  ...prev,
                  items: prev.items.map((i) =>
                    i.id === groupId ? { ...i, groupColor: color } : i
                  ),
                }))
              }}
              onDeleteGroup={(groupId) => {
                setActiveGroupId(null)
                persistConfig((prev) => ({
                  ...prev,
                  items: prev.items.filter((i) => i.id !== groupId),
                }))
                showToast('分组已删除')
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
              onOpenScanImport={(groupId) => openScanImportFor(groupId)}
              onDropFiles={(files, groupId) => hostBridge.dropFiles(files, groupId)}
            />
          )}

          {activeOverlayKind === 'search' && (
            <SearchOverlay
              key="overlay-search"
              items={config.items}
              material={settings.material}
              resolvedMode={resolvedMode}
              backdropUrl={backdropUrl}
              backdropMode={settings.backdropMode}
              viewport={viewport}
              glassOpacity={settings.glassOpacity}
              blurStrength={settings.blurStrength}
              refractionStrength={settings.refractionStrength}
              dispersionStrength={settings.dispersionStrength}
              specularIntensity={settings.specularIntensity}
              saturationBoost={settings.saturationBoost}
              cornerStyle={settings.cornerStyle}
              motionFeel={settings.motionFeel}
              layoutKey={glassLayoutKey}
              onBoundsChange={schedulePushRects}
              overlayRef={searchRef}
              onLaunch={(app) => handleLaunch(app.name, app.path)}
              onClose={() => setSearchOpen(false)}
            />
          )}

          {activeOverlayKind === 'settings' && (
            <SettingsOverlay
              key="overlay-settings"
              settings={settings}
              resolvedMode={resolvedMode}
              autoStart={autoStart}
              hotkeyRegistered={hotkeyRegistered}
              backdropUrl={backdropUrl}
              viewport={viewport}
              layoutKey={glassLayoutKey}
              onBoundsChange={schedulePushRects}
              overlayRef={settingsRef}
              onUpdateSettings={handleUpdateSettings}
              onPreviewDrawerAnimation={() => {
                const firstGroup = config.items.find((i) => i.type === 'group')
                if (!firstGroup) {
                  showToast('先新建一个分组即可试看展开动效')
                  return
                }
                setSettingsOpen(false)
                updateAnchorForGroup(firstGroup.id)
                setActiveGroupId(firstGroup.id)
              }}
              onResetAppearance={() => {
                handleUpdateSettings({
                  colorMode: DEFAULT_SETTINGS.colorMode,
                  material: DEFAULT_SETTINGS.material,
                  dockStyle: DEFAULT_SETTINGS.dockStyle,
                  cornerStyle: DEFAULT_SETTINGS.cornerStyle,
                  hoverEffect: DEFAULT_SETTINGS.hoverEffect,
                  drawerAnimation: DEFAULT_SETTINGS.drawerAnimation,
                  motionFeel: DEFAULT_SETTINGS.motionFeel,
                  glassOpacity: DEFAULT_SETTINGS.glassOpacity,
                  blurStrength: DEFAULT_SETTINGS.blurStrength,
                  refractionStrength: DEFAULT_SETTINGS.refractionStrength,
                  dispersionStrength: DEFAULT_SETTINGS.dispersionStrength,
                  specularIntensity: DEFAULT_SETTINGS.specularIntensity,
                  saturationBoost: DEFAULT_SETTINGS.saturationBoost,
                  shelfLength: DEFAULT_SETTINGS.shelfLength,
                  shelfDepth: DEFAULT_SETTINGS.shelfDepth,
                  shelfThickness: DEFAULT_SETTINGS.shelfThickness,
                  shelfTilt: DEFAULT_SETTINGS.shelfTilt,
                  shelfCustomMaterial: DEFAULT_SETTINGS.shelfCustomMaterial,
                  shelfMaterial: DEFAULT_SETTINGS.shelfMaterial,
                  shelfOpacity: DEFAULT_SETTINGS.shelfOpacity,
                  shelfBlur: DEFAULT_SETTINGS.shelfBlur,
                  shelfSpecular: DEFAULT_SETTINGS.shelfSpecular,
                  waveIntensity: DEFAULT_SETTINGS.waveIntensity,
                  showReflection: DEFAULT_SETTINGS.showReflection,
                  showTooltips: DEFAULT_SETTINGS.showTooltips,
                })
                showToast('已恢复默认液态玻璃与 3D 台面外观')
              }}
              onToggleAutoStart={async (enabled) => {
                const res = await hostBridge.setAutoStart(enabled)
                setAutoStart(res.enabled)
                showToast(res.enabled ? '已开启开机自启' : '已关闭开机自启')
              }}
              onRefreshBackdrop={async () => {
                const res = await hostBridge.refreshBackdrop(settings.backdropMode)
                if (res.backdropUrl) setBackdropUrl(res.backdropUrl)
                if (res.viewport) setViewport(res.viewport)
                showToast('背景已刷新')
              }}
              onOpenDataFolder={() => hostBridge.openDataFolder()}
              onExitApp={() => hostBridge.exitApp()}
              onClose={() => setSettingsOpen(false)}
            />
          )}

          {activeOverlayKind === 'scan' && (
            <ScanImportOverlay
              key="overlay-scan"
              targetGroupId={scanTargetGroupId ?? null}
              targetGroupName={scanTargetGroup?.name ?? 'Dock 主栏'}
              existingPaths={existingPathsForScan}
              material={settings.material}
              resolvedMode={resolvedMode}
              backdropUrl={backdropUrl}
              backdropMode={settings.backdropMode}
              viewport={viewport}
              glassOpacity={settings.glassOpacity}
              blurStrength={settings.blurStrength}
              refractionStrength={settings.refractionStrength}
              dispersionStrength={settings.dispersionStrength}
              specularIntensity={settings.specularIntensity}
              saturationBoost={settings.saturationBoost}
              cornerStyle={settings.cornerStyle}
              motionFeel={settings.motionFeel}
              layoutKey={glassLayoutKey}
              onBoundsChange={schedulePushRects}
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
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Floating Glass Dock (only updates hover state when autoHide is active -> 0 App rerenders on normal hover!) */}
      <motion.div
        onMouseEnter={() => {
          if (!settings.autoHide) return
          if (leaveHideTimerRef.current) {
            window.clearTimeout(leaveHideTimerRef.current)
            leaveHideTimerRef.current = null
          }
          setDockHovered(true)
        }}
        onMouseLeave={() => {
          if (!settings.autoHide) return
          leaveHideTimerRef.current = window.setTimeout(() => {
            setDockHovered(false)
          }, 240)
        }}
        animate={{
          y: isDockHidden ? 115 : 0,
          opacity: isDockHidden ? 0 : 1,
        }}
        transition={isDockHidden ? feel.fastExit : { type: 'spring', ...feel.spring }}
        onAnimationComplete={() => {
          if (settings.autoHide) pushInteractiveRectsNow()
        }}
        style={{ willChange: 'transform, opacity' }}
        className="pointer-events-auto"
      >
        <DockBar
          items={config.items}
          activeGroupId={activeGroupId}
          searchOpen={searchOpen}
          settingsOpen={settingsOpen}
          hasOpenOverlay={hasOpenOverlay}
          dockStyle={settings.dockStyle}
          material={settings.material}
          resolvedMode={resolvedMode}
          backdropUrl={backdropUrl}
          backdropMode={settings.backdropMode}
          viewport={viewport}
          glassOpacity={settings.glassOpacity}
          blurStrength={settings.blurStrength}
          refractionStrength={settings.refractionStrength}
          dispersionStrength={settings.dispersionStrength}
          specularIntensity={settings.specularIntensity}
          saturationBoost={settings.saturationBoost}
          shelfLength={settings.shelfLength}
          shelfDepth={settings.shelfDepth}
          shelfThickness={settings.shelfThickness}
          shelfTilt={settings.shelfTilt}
          shelfCustomMaterial={settings.shelfCustomMaterial}
          shelfMaterial={settings.shelfMaterial}
          shelfOpacity={settings.shelfOpacity}
          shelfBlur={settings.shelfBlur}
          shelfSpecular={settings.shelfSpecular}
          waveIntensity={settings.waveIntensity}
          cornerStyle={settings.cornerStyle}
          baseIconSize={settings.iconSize}
          hoverEffect={settings.hoverEffect}
          drawerAnimation={settings.drawerAnimation}
          motionFeel={settings.motionFeel}
          showReflection={settings.showReflection}
          showTooltips={settings.showTooltips}
          layoutKey={glassLayoutKey}
          paused={isDockHidden}
          onBoundsChange={schedulePushRects}
          dockRef={dockRef}
          onItemClick={handleDockItemClick}
          onItemContextMenu={handleItemContextMenu}
          onDockContextMenu={handleDockContextMenu}
          onReorder={handleDockReorder}
          onDropFiles={handleDockDropFiles}
          onQuickAddGroup={handleAddGroup}
          onToggleSettings={handleToggleSettings}
          registerGroupCenter={registerGroupCenter}
        />
      </motion.div>

      {/* Right-click Glass Context Menu */}
      <AnimatePresence onExitComplete={pushInteractiveRectsNow}>
        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            resolvedMode={resolvedMode}
            motionFeel={settings.motionFeel}
            items={contextMenu.items}
            menuRef={menuRef}
            onSyncRects={schedulePushRects}
            onClose={() => setContextMenu(null)}
          />
        )}
      </AnimatePresence>

      {/* Inline Rename Dialog positioned dynamically above Dock */}
      <AnimatePresence onExitComplete={pushInteractiveRectsNow}>
        {renameModal && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', ...feel.spring } }}
            exit={{ opacity: 0, scale: 0.95, y: 6, transition: feel.fastExit }}
            style={{ bottom: renameBottomPx, willChange: 'transform, opacity' }}
            className="fixed z-50 w-72"
          >
            <LiquidGlassSurface
              surfaceRef={renameRef}
              material={settings.material}
              resolvedMode={resolvedMode}
              backdropUrl={backdropUrl}
              backdropMode={settings.backdropMode}
              viewport={viewport}
              opacity={Math.max(0.75, settings.glassOpacity)}
              blurStrength={settings.blurStrength}
              refractionStrength={settings.refractionStrength}
              dispersionStrength={settings.dispersionStrength}
              specularIntensity={settings.specularIntensity}
              saturationBoost={settings.saturationBoost}
              roundedClass="rounded-2xl"
              onBoundsChange={schedulePushRects}
              contentClassName="p-3.5"
            >
              <div
                className={`text-[12.5px] font-medium mb-2 ${
                  isLight ? 'text-slate-800' : 'text-white/90'
                }`}
              >
                重命名
              </div>
              <input
                autoFocus
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRenameModal()
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    setRenameModal(null)
                  }
                }}
                className={`w-full px-3 py-1.5 rounded-xl text-[13px] outline-none border mb-2.5 ${
                  isLight
                    ? 'bg-white/85 border-slate-900/15 text-slate-900'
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
