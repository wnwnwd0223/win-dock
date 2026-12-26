import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { arrayMove } from '@dnd-kit/sortable'
import {
  ArrowDownToLine,
  ArrowRightLeft,
  Download,
  ExternalLink,
  EyeOff,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Lock,
  Minus,
  Move,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  XCircle,
} from 'lucide-react'
import type {
  AppWindowInfo,
  CaptureRect,
  DockAppItem,
  DockConfig,
  DockEntry,
  DockSettings,
  GroupColor,
  InteractiveRect,
  KnownFolders,
  RecentRunningApp,
  RecycleBinState,
  SystemCommandId,
  ViewportMetrics,
} from './types/dock'
import { DEFAULT_SETTINGS, hostBridge } from './bridge/hostBridge'
import { getMotionFeel, resolveColorMode } from './theme/designTokens'
import {
  LiquidGlassSurface,
  getUntransformedViewportRect,
  publishDecodedBackdrop,
} from './components/LiquidGlassSurface'
import { DockBar } from './components/DockBar'
import { GroupDrawer } from './components/GroupDrawer'
import { SearchOverlay } from './components/SearchOverlay'
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu'
import { WindowPreviewPopover, type WindowPreviewHeader } from './components/WindowPreviewPopover'

const SettingsOverlay = lazy(() =>
  import('./components/SettingsOverlay').then((m) => ({ default: m.SettingsOverlay }))
)
const ScanImportOverlay = lazy(() =>
  import('./components/ScanImportOverlay').then((m) => ({ default: m.ScanImportOverlay }))
)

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
  const [fullscreenActive, setFullscreenActive] = useState(false)
  const [runningApps, setRunningApps] = useState<Record<string, number>>({})
  const [recentApps, setRecentApps] = useState<RecentRunningApp[]>([])
  const [sessionHiddenApps, setSessionHiddenApps] = useState<
    Record<string, { name: string; missingTicks: number }>
  >({})
  const [recycleBin, setRecycleBin] = useState<RecycleBinState>({ itemCount: 0, sizeBytes: 0 })
  const [knownFolders, setKnownFolders] = useState<KnownFolders | null>(null)
  const [liveFolderCache, setLiveFolderCache] = useState<
    Record<string, { items: DockAppItem[]; totalCount: number }>
  >({})
  const [liveFolderLoadingId, setLiveFolderLoadingId] = useState<string | null>(null)
  const [toastText, setToastText] = useState<string | null>(null)
  const [windowPreview, setWindowPreview] = useState<{
    entry: WindowPreviewHeader
    anchorX: number
    windows: AppWindowInfo[]
    loading: boolean
  } | null>(null)
  const [dockDragPos, setDockDragPos] = useState<{
    offsetX: number
    bottomMargin: number
    snappedCenter: boolean
  } | null>(null)

  const toastTimerRef = useRef<number | null>(null)
  const leaveHideTimerRef = useRef<number | null>(null)
  const autoHideDismissTimerRef = useRef<number | null>(null)
  const autoHideDismissLockUntilRef = useRef<number>(0)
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
  const windowPreviewRef = useRef<HTMLDivElement | null>(null)
  const previewOpenTimerRef = useRef<number | null>(null)
  const previewCloseTimerRef = useRef<number | null>(null)
  const previewReqSeqRef = useRef<number>(0)
  const previewWindowsCacheRef = useRef<Map<string, AppWindowInfo[]>>(new Map())
  const windowPreviewOpenRef = useRef<boolean>(false)
  const peekStartTimerRef = useRef<number | null>(null)
  const peekEndTimerRef = useRef<number | null>(null)
  const activePeekHwndRef = useRef<number | null>(null)
  const groupCenterMap = useRef<Map<string, () => number>>(new Map())
  const replayTimerRef = useRef<number | null>(null)

  windowPreviewOpenRef.current = Boolean(windowPreview)

  useEffect(() => {
    return () => {
      if (replayTimerRef.current) window.clearTimeout(replayTimerRef.current)
      if (previewOpenTimerRef.current) window.clearTimeout(previewOpenTimerRef.current)
      if (previewCloseTimerRef.current) window.clearTimeout(previewCloseTimerRef.current)
      if (peekStartTimerRef.current) window.clearTimeout(peekStartTimerRef.current)
      if (peekEndTimerRef.current) window.clearTimeout(peekEndTimerRef.current)
      hostBridge.endWindowPeek()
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

  const syncRecentApps = useCallback((nextApps: RecentRunningApp[]) => {
    setRecentApps(nextApps)
    const activeSet = new Set(nextApps.map((a) => a.appKey.toLowerCase()))
    setSessionHiddenApps((prev) => {
      const keys = Object.keys(prev)
      if (keys.length === 0) return prev
      let changed = false
      const next: Record<string, { name: string; missingTicks: number }> = {}
      for (const key of keys) {
        const entry = prev[key]
        if (activeSet.has(key.toLowerCase())) {
          if (entry.missingTicks !== 0) {
            next[key] = { ...entry, missingTicks: 0 }
            changed = true
          } else {
            next[key] = entry
          }
        } else {
          // 2 consecutive missing polls (~1.7s) -> app fully closed; clear one-time hide so next launch shows it again
          const nextMissing = entry.missingTicks + 1
          if (nextMissing >= 2) {
            changed = true
          } else {
            next[key] = { ...entry, missingTicks: nextMissing }
            changed = true
          }
        }
      }
      return changed ? next : prev
    })
  }, [])

  // Initial load
  useEffect(() => {
    hostBridge.getInitState().then((init) => {
      setConfig(init.config)
      setBackdropUrl(init.wallpaperUrl)
      setViewport(init.viewport)
      setAutoStart(init.autoStart)
      setSystemLight(Boolean(init.systemLight))
      setHotkeyRegistered(init.hotkeyRegistered ?? true)
      if (init.recycleBin) setRecycleBin(init.recycleBin)
      if (init.knownFolders) setKnownFolders(init.knownFolders)
      if (init.runningApps) setRunningApps(init.runningApps)
      if (Array.isArray(init.recentApps)) syncRecentApps(init.recentApps)
      if (typeof init.fullscreen === 'boolean') setFullscreenActive(init.fullscreen)
    })
  }, [syncRecentApps])

  const closeAllOverlays = useCallback(() => {
    setActiveGroupId(null)
    setSearchOpen(false)
    setSettingsOpen(false)
    setScanTargetGroupId(undefined)
    setContextMenu(null)
    setRenameModal(null)
    setWindowPreview(null)
    previewReqSeqRef.current += 1
    if (previewOpenTimerRef.current) {
      window.clearTimeout(previewOpenTimerRef.current)
      previewOpenTimerRef.current = null
    }
    if (previewCloseTimerRef.current) {
      window.clearTimeout(previewCloseTimerRef.current)
      previewCloseTimerRef.current = null
    }
    if (peekStartTimerRef.current) {
      window.clearTimeout(peekStartTimerRef.current)
      peekStartTimerRef.current = null
    }
    if (peekEndTimerRef.current) {
      window.clearTimeout(peekEndTimerRef.current)
      peekEndTimerRef.current = null
    }
    activePeekHwndRef.current = null
    hostBridge.endWindowPeek()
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

  const latestBackdropDecodeIdRef = useRef(0)
  const latestAppliedDecodeIdRef = useRef(0)
  const latestPublishedLiveSeqRef = useRef(0)
  const groupSwitchTokenRef = useRef(0)

  const commitDecodedBackdrop = useCallback(
    (url: string, nextViewport?: ViewportMetrics | null, nextCaptureRect?: CaptureRect | null): Promise<void> => {
      const reqId = ++latestBackdropDecodeIdRef.current
      const isLiveStreamUrl = url.startsWith('https://glassdock.live/')
      const seqMatch = isLiveStreamUrl ? /[?&]v=(\d+)/.exec(url) : null
      const liveSeq = seqMatch ? Number(seqMatch[1]) : 0
      return new Promise<void>((resolve) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.decoding = 'async'
        const apply = () => {
          // Reject torn pairs: a live frame must have the same aspect ratio as the rect it is tagged with, and live frames without a rect are never usable
          if (isLiveStreamUrl) {
            const ok =
              nextCaptureRect &&
              img.naturalWidth > 0 &&
              img.naturalHeight > 0 &&
              Math.abs(img.naturalWidth / img.naturalHeight - nextCaptureRect.width / nextCaptureRect.height) /
                (nextCaptureRect.width / nextCaptureRect.height) <
                0.03
            if (!ok) {
              resolve()
              return
            }
            // Reject out-of-order older live frames (allow restart wrap if seq drops sharply by > 50)
            const prevSeq = latestPublishedLiveSeqRef.current
            if (liveSeq > 0 && prevSeq > 0 && liveSeq < prevSeq && prevSeq - liveSeq < 50) {
              resolve()
              return
            }
          }
          // Apply monotonically so an awaiting full-window refresh is never dropped just because a newer stream frame started decoding
          if (reqId > latestAppliedDecodeIdRef.current) {
            latestAppliedDecodeIdRef.current = reqId
            if (isLiveStreamUrl && liveSeq > 0) {
              latestPublishedLiveSeqRef.current = liveSeq
            } else if (!isLiveStreamUrl) {
              latestPublishedLiveSeqRef.current = 0
            }
            publishDecodedBackdrop(img, url, nextCaptureRect ?? null)
            // Keep backdropUrl state strictly for the static wallpaper (never pin a transient live ?v=1 URL in React state or the hidden <img> cache!)
            if (!isLiveStreamUrl) {
              setBackdropUrl(url)
            }
            if (nextViewport) {
              setViewport((prev) =>
                prev &&
                prev.screenWidth === nextViewport.screenWidth &&
                prev.screenHeight === nextViewport.screenHeight &&
                prev.winLeft === nextViewport.winLeft &&
                prev.winTop === nextViewport.winTop &&
                prev.winWidth === nextViewport.winWidth &&
                prev.winHeight === nextViewport.winHeight &&
                prev.dpiScale === nextViewport.dpiScale
                  ? prev
                  : nextViewport
              )
            }
          }
          resolve()
        }
        img.onload = () => {
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {}).finally(apply)
          } else {
            apply()
          }
        }
        img.onerror = () => resolve()
        img.src = url
      })
    },
    []
  )

  const maybeRefreshLiveBackdrop = useCallback(async () => {
    if (config?.settings.backdropMode === 'live') {
      const res = await hostBridge.refreshBackdrop('live', true)
      if (res.backdropUrl) {
        await commitDecodedBackdrop(res.backdropUrl, res.viewport ?? null, res.captureRect ?? null)
      } else if (res.viewport) {
        setViewport(res.viewport)
      }
    }
  }, [config?.settings.backdropMode, commitDecodedBackdrop])

  const dismissAutoHideDockNow = useCallback((notifyHost = true) => {
    if (leaveHideTimerRef.current) {
      window.clearTimeout(leaveHideTimerRef.current)
      leaveHideTimerRef.current = null
    }
    if (autoHideDismissTimerRef.current) {
      window.clearTimeout(autoHideDismissTimerRef.current)
      autoHideDismissTimerRef.current = null
    }
    autoHideDismissLockUntilRef.current = performance.now() + 360
    setEdgeHovered(false)
    setDockHovered(false)
    if (notifyHost) {
      hostBridge.dismissAutoHideDock()
    }
  }, [])

  const scheduleDismissAutoHideDock = useCallback(
    (delayMs = 0) => {
      if (!latestStateRef.current.config?.settings.autoHide) return
      if (autoHideDismissTimerRef.current) {
        window.clearTimeout(autoHideDismissTimerRef.current)
        autoHideDismissTimerRef.current = null
      }
      if (delayMs <= 0) {
        dismissAutoHideDockNow(true)
        return
      }
      autoHideDismissTimerRef.current = window.setTimeout(() => {
        autoHideDismissTimerRef.current = null
        if (!latestStateRef.current.config?.settings.autoHide) return
        // Cancel auto-dismiss if user opened an overlay during the brief launch nudge
        const st = latestStateRef.current
        if (st.activeGroupId || st.searchOpen || st.settingsOpen || st.scanTargetGroupId !== undefined || st.contextMenu) {
          return
        }
        dismissAutoHideDockNow(true)
      }, delayMs)
    },
    [dismissAutoHideDockNow]
  )

  // Native host events
  useEffect(() => {
    const offDrop = hostBridge.on('filesDropped', (payload) => {
      if (payload?.items?.length) {
        appendItemsToTarget(payload.targetGroupId ?? null, payload.items)
      }
    })
    const offOutside = hostBridge.on('outsideClick', (payload) => {
      closeAllOverlays()
      if (payload?.dismissDock || latestStateRef.current.config?.settings.autoHide) {
        dismissAutoHideDockNow(false)
      }
    })
    const offEdge = hostBridge.on('edgeHover', (payload) => {
      const active = Boolean(payload?.active)
      if (!active) {
        if (leaveHideTimerRef.current) {
          window.clearTimeout(leaveHideTimerRef.current)
          leaveHideTimerRef.current = null
        }
        // Clear dockHovered too so a missed WebView2 mouseleave after click-through toggle never pins the Dock open!
        setDockHovered(false)
      }
      setEdgeHovered(active)
    })
    const offBackdrop = hostBridge.on('backdropUpdated', (payload) => {
      if (payload?.backdropUrl) {
        const curMode = latestStateRef.current.config?.settings.backdropMode
        const isLiveUrl = String(payload.backdropUrl).startsWith('https://glassdock.live/')
        if (curMode === 'live' && !isLiveUrl) {
          if (payload?.viewport) setViewport(payload.viewport)
          return
        }
        commitDecodedBackdrop(payload.backdropUrl, payload.viewport ?? null, payload.captureRect ?? null)
      } else if (payload?.viewport) {
        setViewport(payload.viewport)
      }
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
    const offFullscreen = hostBridge.on('fullscreenChanged', (payload) => {
      const active = Boolean(payload?.active)
      setFullscreenActive(active)
      if (active) {
        setActiveGroupId(null)
        setContextMenu(null)
      }
    })
    const offRunning = hostBridge.on('runningAppsChanged', (payload) => {
      if (payload?.apps && typeof payload.apps === 'object') {
        setRunningApps(payload.apps as Record<string, number>)
      }
    })
    const offRecent = hostBridge.on('recentAppsChanged', (payload) => {
      if (Array.isArray(payload?.apps)) {
        syncRecentApps(payload.apps as RecentRunningApp[])
      }
    })
    const offRecycle = hostBridge.on('recycleBinChanged', (payload) => {
      if (payload && typeof payload.itemCount === 'number') {
        setRecycleBin({
          itemCount: payload.itemCount,
          sizeBytes: typeof payload.sizeBytes === 'number' ? payload.sizeBytes : 0,
        })
      }
    })
    const offOpenedWith = hostBridge.on('filesOpenedWithApp', (payload) => {
      if (payload?.ok) {
        showToast(`已用目标程序打开 ${payload.count ?? 1} 个文件`)
      } else {
        showToast('无法使用该程序打开所拖入的文件')
      }
    })
    const offRecycled = hostBridge.on('filesRecycled', (payload) => {
      if (payload?.count > 0) {
        showToast(`已将 ${payload.count} 个项目移入回收站`)
      }
    })

    return () => {
      offDrop()
      offOutside()
      offEdge()
      offBackdrop()
      offSysTheme()
      offAutoStart()
      offToggleSearch()
      offFullscreen()
      offRunning()
      offRecent()
      offRecycle()
      offOpenedWith()
      offRecycled()
    }
  }, [appendItemsToTarget, closeAllOverlays, commitDecodedBackdrop, maybeRefreshLiveBackdrop, showToast, syncRecentApps])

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

  // Close open folder / overlays when clicking any blank area inside WebView (including Dock padding & empty shelf space)
  useEffect(() => {
    if (!activeGroupId && !searchOpen && !settingsOpen && scanTargetGroupId === undefined) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (drawerRef.current?.contains(target)) return
      if (addMenuRef.current?.contains(target)) return
      if (searchRef.current?.contains(target)) return
      if (settingsRef.current?.contains(target)) return
      if (scanRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      if (renameRef.current?.contains(target)) return
      if (windowPreviewRef.current?.contains(target)) return
      // Let Dock icon/utility buttons handle their own toggle/switch clicks without double-toggling
      if (dockRef.current?.contains(target) && target.closest('button, [role="button"]')) return
      closeAllOverlays()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [activeGroupId, searchOpen, settingsOpen, scanTargetGroupId, closeAllOverlays])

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

  const visibleRecentApps = useMemo(() => {
    if (config?.settings.showRecentApps === false) return []
    return recentApps.filter((app) => !sessionHiddenApps[app.appKey.toLowerCase()])
  }, [config?.settings.showRecentApps, recentApps, sessionHiddenApps])

  const hiddenRecentEntries = useMemo(() => Object.entries(sessionHiddenApps), [sessionHiddenApps])
  const recentAppsLayoutSig = useMemo(
    () => visibleRecentApps.map((a) => a.appKey).join(','),
    [visibleRecentApps]
  )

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
    recentAppsLayoutSig,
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
      renameModal ||
      windowPreview
  )

  const isDockHidden = Boolean(
    (config?.settings.autoHide && !edgeHovered && !dockHovered && !hasOpenOverlay) ||
      (config?.settings.autoHideFullscreen && fullscreenActive && !hasOpenOverlay)
  )

  // Pause DXGI live backdrop streaming cleanly (0% CPU/GPU) whenever the Dock is hidden
  useEffect(() => {
    hostBridge.setDockVisibility(!isDockHidden)
  }, [isDockHidden])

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
    if (!activeOverlay && windowPreviewRef.current) {
      addUntransformedEl(windowPreviewRef.current, 10, 10, 36)
    }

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
    windowPreview,
    config?.items.length,
    recentAppsLayoutSig,
    config?.settings.iconSize,
    config?.settings.bottomMargin,
    config?.settings.dockOffsetX,
    config?.settings.drawerAnimation,
    config?.settings.showRecycleBin,
    fullscreenActive,
    dockDragPos,
  ])

  const refreshLiveFolder = useCallback(
    async (folderEntry: DockEntry, overrideSort?: 'modified' | 'name') => {
      if (!folderEntry.path) return
      setLiveFolderLoadingId(folderEntry.id)
      const sort = overrideSort ?? folderEntry.folderSort ?? 'modified'
      const res = await hostBridge.listFolder(folderEntry.path, sort, 40)
      setLiveFolderLoadingId((prev) => (prev === folderEntry.id ? null : prev))
      if (!res.exists) {
        showToast(`目录不存在：${folderEntry.path}`)
        return
      }
      setLiveFolderCache((prev) => ({
        ...prev,
        [folderEntry.id]: { items: res.items ?? [], totalCount: res.totalCount ?? 0 },
      }))
      // Keep top 4 previews synced on the Dock folder icon without extra disk churn if unchanged
      const top4 = (res.items ?? []).slice(0, 4)
      setConfig((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          items: prev.items.map((i) =>
            i.id === folderEntry.id ? { ...i, children: top4 } : i
          ),
        }
      })
    },
    [showToast]
  )

  const handleLaunch = useCallback(
    async (
      name: string,
      path: string,
      forceNew = false,
      dismissDelayMs = 0
    ): Promise<'activated' | 'minimized' | 'launched' | undefined> => {
      const res = await hostBridge.launch(path, forceNew)
      if (!res.ok) {
        showToast(`无法打开「${name}」，请检查路径是否存在`)
        return undefined
      }
      // Auto-hide Dock immediately after launching/toggling any app so the newly focused window is unobstructed
      if (latestStateRef.current.config?.settings.autoHide) {
        if (dismissDelayMs <= 0) {
          closeAllOverlays()
        }
        scheduleDismissAutoHideDock(dismissDelayMs)
      }
      return res.action ?? 'launched'
    },
    [closeAllOverlays, scheduleDismissAutoHideDock, showToast]
  )

  const handleDockItemClick = useCallback(
    async (
      entry: DockEntry,
      restingCenterX: number,
      shiftKey: boolean
    ): Promise<'activated' | 'minimized' | 'launched' | void> => {
      if (autoHideDismissTimerRef.current) {
        window.clearTimeout(autoHideDismissTimerRef.current)
        autoHideDismissTimerRef.current = null
      }
      if (replayTimerRef.current) {
        window.clearTimeout(replayTimerRef.current)
        replayTimerRef.current = null
      }
      const st = latestStateRef.current
      setContextMenu(null)
      setRenameModal(null)
      setWindowPreview(null)
      cancelPreviewTimers()
      if (entry.type === 'group' || entry.type === 'folder') {
        setSearchOpen(false)
        setSettingsOpen(false)
        setScanTargetGroupId(undefined)
        if (st.activeGroupId === entry.id) {
          groupSwitchTokenRef.current += 1
          setActiveGroupId(null)
        } else {
          const switchToken = ++groupSwitchTokenRef.current
          await maybeRefreshLiveBackdrop()
          if (groupSwitchTokenRef.current !== switchToken) return
          updateAnchorForGroup(entry.id, restingCenterX)
          setActiveGroupId(entry.id)
          if (entry.type === 'folder') {
            refreshLiveFolder(entry)
          }
        }
      } else if (entry.type === 'search') {
        setActiveGroupId(null)
        setSettingsOpen(false)
        setScanTargetGroupId(undefined)
        if (entry.path) {
          setSearchOpen(false)
          return await handleLaunch(entry.name || '搜索', entry.path, shiftKey, 230)
        }
        if (!st.searchOpen) await maybeRefreshLiveBackdrop()
        setSearchOpen((v) => !v)
      } else if (entry.type === 'app') {
        if (st.activeGroupId) setActiveGroupId(null)
        setWindowPreview(null)
        return await handleLaunch(entry.name, entry.path, shiftKey, 230)
      }
    },
    [handleLaunch, maybeRefreshLiveBackdrop, refreshLiveFolder, updateAnchorForGroup]
  )

  const handleEndWindowPeek = useCallback((immediate = false) => {
    if (peekStartTimerRef.current) {
      window.clearTimeout(peekStartTimerRef.current)
      peekStartTimerRef.current = null
    }
    if (immediate) {
      if (peekEndTimerRef.current) {
        window.clearTimeout(peekEndTimerRef.current)
        peekEndTimerRef.current = null
      }
      if (activePeekHwndRef.current !== null) {
        activePeekHwndRef.current = null
        hostBridge.endWindowPeek()
      }
      return
    }
    if (peekEndTimerRef.current) window.clearTimeout(peekEndTimerRef.current)
    peekEndTimerRef.current = window.setTimeout(() => {
      peekEndTimerRef.current = null
      if (activePeekHwndRef.current !== null) {
        activePeekHwndRef.current = null
        hostBridge.endWindowPeek()
      }
    }, 95)
  }, [])

  const handlePeekWindow = useCallback((win: AppWindowInfo) => {
    if (peekEndTimerRef.current) {
      window.clearTimeout(peekEndTimerRef.current)
      peekEndTimerRef.current = null
    }
    if (peekStartTimerRef.current) {
      window.clearTimeout(peekStartTimerRef.current)
      peekStartTimerRef.current = null
    }
    // Instant switch if already peeking another window; brief 140ms hover-intent delay on first enter
    if (activePeekHwndRef.current !== null) {
      if (activePeekHwndRef.current !== win.hwnd) {
        activePeekHwndRef.current = win.hwnd
        hostBridge.peekWindow(win.hwnd)
      }
      return
    }
    peekStartTimerRef.current = window.setTimeout(() => {
      peekStartTimerRef.current = null
      if (!windowPreviewOpenRef.current) return
      activePeekHwndRef.current = win.hwnd
      hostBridge.peekWindow(win.hwnd)
    }, 140)
  }, [])

  const cancelPreviewTimers = useCallback(() => {
    if (previewOpenTimerRef.current) {
      window.clearTimeout(previewOpenTimerRef.current)
      previewOpenTimerRef.current = null
    }
    if (previewCloseTimerRef.current) {
      window.clearTimeout(previewCloseTimerRef.current)
      previewCloseTimerRef.current = null
    }
  }, [])

  const scheduleHideWindowPreview = useCallback(() => {
    if (previewOpenTimerRef.current) {
      window.clearTimeout(previewOpenTimerRef.current)
      previewOpenTimerRef.current = null
    }
    if (previewCloseTimerRef.current) window.clearTimeout(previewCloseTimerRef.current)
    previewCloseTimerRef.current = window.setTimeout(() => {
      previewCloseTimerRef.current = null
      previewReqSeqRef.current += 1
      handleEndWindowPeek(true)
      setWindowPreview(null)
    }, 340)
  }, [handleEndWindowPeek])

  const handleAppHoverPreview = useCallback(
    (entry: DockEntry | null, centerX: number, runningCount: number) => {
      const st = latestStateRef.current
      if (!entry || runningCount < 2 || st.activeGroupId || st.searchOpen || st.settingsOpen || st.scanTargetGroupId !== undefined || st.contextMenu) {
        scheduleHideWindowPreview()
        return
      }
      cancelPreviewTimers()
      const delay = windowPreviewOpenRef.current ? 45 : 110
      previewOpenTimerRef.current = window.setTimeout(async () => {
        previewOpenTimerRef.current = null
        const seq = ++previewReqSeqRef.current
        const cached = previewWindowsCacheRef.current.get(entry.id)
        setWindowPreview((prev) =>
          prev && prev.entry.id === entry.id
            ? { ...prev, anchorX: centerX }
            : { entry, anchorX: centerX, windows: cached ?? [], loading: !cached }
        )
        const res = await hostBridge.listAppWindows(entry.path)
        if (seq !== previewReqSeqRef.current) return
        const list = res.windows ?? []
        if (list.length < 2) {
          previewWindowsCacheRef.current.delete(entry.id)
          setWindowPreview(null)
          return
        }
        previewWindowsCacheRef.current.set(entry.id, list)
        setWindowPreview({ entry, anchorX: centerX, windows: list, loading: false })
      }, delay)
    },
    [cancelPreviewTimers, scheduleHideWindowPreview]
  )

  const handleRecentAppHoverPreview = useCallback(
    (app: RecentRunningApp | null, centerX: number) => {
      const st = latestStateRef.current
      if (
        !app ||
        st.activeGroupId ||
        st.searchOpen ||
        st.settingsOpen ||
        st.scanTargetGroupId !== undefined ||
        st.contextMenu
      ) {
        scheduleHideWindowPreview()
        return
      }
      cancelPreviewTimers()
      const header: WindowPreviewHeader = {
        id: `recent-${app.appKey}`,
        name: app.name,
        iconUrl: app.iconUrl,
        path: app.exePath,
        appKey: app.appKey,
        isRecent: true,
      }
      const delay = windowPreviewOpenRef.current ? 45 : 95
      previewOpenTimerRef.current = window.setTimeout(async () => {
        previewOpenTimerRef.current = null
        const seq = ++previewReqSeqRef.current
        const cached = previewWindowsCacheRef.current.get(header.id)
        setWindowPreview((prev) =>
          prev && prev.entry.id === header.id
            ? { ...prev, entry: header, anchorX: centerX }
            : { entry: header, anchorX: centerX, windows: cached ?? [], loading: !cached }
        )
        const res = await hostBridge.listAppWindows(app.exePath, app.appKey)
        if (seq !== previewReqSeqRef.current) return
        const list = res.windows ?? []
        if (list.length === 0) {
          previewWindowsCacheRef.current.delete(header.id)
          setWindowPreview(null)
          return
        }
        previewWindowsCacheRef.current.set(header.id, list)
        setWindowPreview({ entry: header, anchorX: centerX, windows: list, loading: false })
      }, delay)
    },
    [cancelPreviewTimers, scheduleHideWindowPreview]
  )

  const handleRecentAppClick = useCallback(
    async (
      app: RecentRunningApp,
      _restingCenterX: number,
      shiftKey: boolean
    ): Promise<'activated' | 'minimized' | 'launched' | void> => {
      if (autoHideDismissTimerRef.current) {
        window.clearTimeout(autoHideDismissTimerRef.current)
        autoHideDismissTimerRef.current = null
      }
      setContextMenu(null)
      setRenameModal(null)
      setWindowPreview(null)
      cancelPreviewTimers()
      if (latestStateRef.current.activeGroupId) setActiveGroupId(null)

      if (shiftKey && app.exePath) {
        return await handleLaunch(app.name, app.exePath, true, 230)
      }
      const res = await hostBridge.activateAppByKey(app.appKey)
      if (res.ok && latestStateRef.current.config?.settings.autoHide) {
        scheduleDismissAutoHideDock(230)
      }
      if (res.action === 'activated' || res.action === 'minimized') {
        return res.action
      }
    },
    [cancelPreviewTimers, handleLaunch, scheduleDismissAutoHideDock]
  )

  const restoreHiddenRecentApps = useCallback(() => {
    setSessionHiddenApps({})
    showToast('已恢复全部本次隐藏的最近程序')
  }, [showToast])

  const handleRecentAppContextMenu = useCallback(
    (e: React.MouseEvent, app: RecentRunningApp) => {
      const st = latestStateRef.current
      const lightNow = st.config
        ? resolveColorMode(st.config.settings.colorMode, st.systemLight) === 'light'
        : false
      cancelPreviewTimers()
      setWindowPreview(null)
      const normalizedKey = app.appKey.toLowerCase()
      const items: ContextMenuItem[] = [
        {
          label: '本次运行中隐藏此程序',
          icon: <EyeOff className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
          onClick: () => {
            setSessionHiddenApps((prev) => ({
              ...prev,
              [normalizedKey]: { name: app.name, missingTicks: 0 },
            }))
            setWindowPreview(null)
            showToast(`已临时隐藏「${app.name}」，关闭重开后自动恢复`)
          },
        },
      ]

      if (app.exePath) {
        items.push(
          {
            label: '固定到左侧主栏',
            icon: <Pin className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            dividerBefore: true,
            onClick: () => {
              appendItemsToTarget(null, [
                {
                  id: `app_${Date.now().toString(36)}`,
                  name: app.name,
                  path: app.exePath,
                  iconUrl: app.iconUrl,
                },
              ])
            },
          },
          {
            label: '打开新窗口',
            icon: <Plus className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
            onClick: () => {
              handleLaunch(app.name, app.exePath, true, 160)
            },
          },
          {
            label: '打开所在文件夹',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-slate-600' : 'text-white/75'}`} />,
            onClick: () => {
              hostBridge.openLocation(app.exePath)
            },
          }
        )
      }

      if (hiddenRecentEntries.length > 0) {
        items.push({
          label: `恢复已隐藏的最近程序（${hiddenRecentEntries.length}）`,
          icon: <RotateCcw className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
          dividerBefore: true,
          onClick: restoreHiddenRecentApps,
        })
      }

      items.push({
        label: app.windowCount > 1 ? `关闭全部窗口（${app.windowCount}）` : '关闭窗口',
        icon: <XCircle className="w-4 h-4" />,
        danger: true,
        dividerBefore: true,
        onClick: async () => {
          await hostBridge.closeAppWindows(app.appKey)
        },
      })

      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        items,
      })
    },
    [appendItemsToTarget, cancelPreviewTimers, handleLaunch, hiddenRecentEntries.length, restoreHiddenRecentApps, showToast]
  )

  const handleDividerContextMenu = useCallback(
    (e: React.MouseEvent) => {
      const st = latestStateRef.current
      const lightNow = st.config
        ? resolveColorMode(st.config.settings.colorMode, st.systemLight) === 'light'
        : false
      const items: ContextMenuItem[] = []
      if (hiddenRecentEntries.length > 0) {
        items.push({
          label: `恢复全部已隐藏程序（${hiddenRecentEntries.length}）`,
          icon: <RotateCcw className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
          onClick: restoreHiddenRecentApps,
        })
        hiddenRecentEntries.slice(0, 8).forEach(([key, info], idx) => {
          items.push({
            label: `恢复「${info.name}」`,
            icon: <RefreshCw className={`w-3.5 h-3.5 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            dividerBefore: idx === 0,
            onClick: () => {
              setSessionHiddenApps((prev) => {
                const next = { ...prev }
                delete next[key]
                return next
              })
              showToast(`已恢复显示「${info.name}」`)
            },
          })
        })
      }
      items.push({
        label: '隐藏右侧「最近打开」板块',
        icon: <EyeOff className={`w-4 h-4 ${lightNow ? 'text-slate-600' : 'text-white/75'}`} />,
        dividerBefore: items.length > 0,
        onClick: () => {
          persistConfig((prev) => ({
            ...prev,
            settings: { ...prev.settings, showRecentApps: false },
          }))
          showToast('已关闭右侧最近打开板块，可在设置中随时重新开启')
        },
      })
      setContextMenu({ x: e.clientX, y: e.clientY, items })
    },
    [hiddenRecentEntries, persistConfig, restoreHiddenRecentApps, showToast]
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

  const handleDropFilesOnApp = useCallback((files: FileList, appEntry: DockEntry) => {
    hostBridge.dropFiles(files, null, { dropAction: 'openWithApp', targetAppPath: appEntry.path })
  }, [])

  const handleAddLiveFolder = useCallback(
    (folderPath: string, folderName: string) => {
      const normalized = folderPath.trim()
      if (!normalized) return
      const exists = latestStateRef.current.config?.items.some(
        (i) => i.type === 'folder' && i.path.toLowerCase() === normalized.toLowerCase()
      )
      if (exists) {
        showToast(`「${folderName}」已挂接在 Dock 上`)
        return
      }
      const newFolder: DockEntry = {
        id: `fld-${Date.now().toString(36)}`,
        type: 'folder',
        name: folderName,
        path: normalized,
        iconUrl: '',
        groupColor: 'sky',
        folderSort: 'modified',
        children: [],
      }
      persistConfig((prev) => {
        const searchIdx = prev.items.findIndex((i) => i.type === 'search')
        const copy = [...prev.items]
        if (searchIdx >= 0) copy.splice(searchIdx, 0, newFolder)
        else copy.push(newFolder)
        return { ...prev, items: copy }
      })
      showToast(`已挂接实时目录「${folderName}」`)
      window.setTimeout(() => refreshLiveFolder(newFolder), 60)
    },
    [persistConfig, refreshLiveFolder, showToast]
  )

  const handleAddSpacer = useCallback(() => {
    const newSpacer: DockEntry = {
      id: `spc-${Date.now().toString(36)}`,
      type: 'spacer',
      name: '分隔线',
      path: '',
      iconUrl: '',
    }
    persistConfig((prev) => {
      const searchIdx = prev.items.findIndex((i) => i.type === 'search')
      const copy = [...prev.items]
      if (searchIdx >= 0) copy.splice(searchIdx, 0, newSpacer)
      else copy.push(newSpacer)
      return { ...prev, items: copy }
    })
    showToast('已插入玻璃分隔线（可拖动排序）')
  }, [persistConfig, showToast])

  const handlePickCustomIconForEntry = useCallback(
    async (entryId: string) => {
      const res = await hostBridge.pickCustomIcon()
      if (!res.iconUrl) return
      persistConfig((prev) => ({
        ...prev,
        items: prev.items.map((i) =>
          i.id === entryId ? { ...i, iconUrl: res.iconUrl, customIcon: true } : i
        ),
      }))
      showToast('自定义图标已生效')
    },
    [persistConfig, showToast]
  )

  const handleRestoreDefaultIconForEntry = useCallback(
    async (entry: DockEntry) => {
      if (entry.type === 'app' && entry.path) {
        const res = await hostBridge.refreshIcon(entry.path)
        persistConfig((prev) => ({
          ...prev,
          items: prev.items.map((i) =>
            i.id === entry.id ? { ...i, iconUrl: res.iconUrl || '', customIcon: false } : i
          ),
        }))
      } else {
        persistConfig((prev) => ({
          ...prev,
          items: prev.items.map((i) =>
            i.id === entry.id ? { ...i, iconUrl: '', customIcon: false } : i
          ),
        }))
      }
      showToast('已恢复默认图标')
    },
    [persistConfig, showToast]
  )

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
        [
          'glassOpacity',
          'blurStrength',
          'refractionStrength',
          'iconSize',
          'bottomMargin',
          'dockOffsetX',
          'maxRecentApps',
        ].includes(k)
      )
    persistConfig(
      (prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }),
      isSliderOnly ? 220 : 0
    )
    if (patch.backdropMode) {
      const res = await hostBridge.refreshBackdrop(patch.backdropMode, patch.backdropMode === 'live')
      if (res.backdropUrl) {
        await commitDecodedBackdrop(res.backdropUrl, res.viewport ?? null, res.captureRect ?? null)
      } else if (res.viewport) {
        setViewport(res.viewport)
      }
    }
  }

  const handleResetDockPosition = useCallback(() => {
    const cur = latestStateRef.current.config?.settings
    if (!cur) return
    if ((cur.dockOffsetX ?? 0) === 0 && cur.bottomMargin === 12) return
    persistConfig((prev) => ({
      ...prev,
      settings: { ...prev.settings, dockOffsetX: 0, bottomMargin: 12 },
    }))
    showToast('Dock 已重置到屏幕底部居中')
  }, [persistConfig, showToast])

  const handleStartDockDrag = useCallback(
    (e: React.PointerEvent) => {
      const cfg = latestStateRef.current.config
      if (!cfg || cfg.settings.dockLocked) return
      const startX = e.clientX
      const startY = e.clientY
      const startOffsetX = cfg.settings.dockOffsetX ?? 0
      const startBottom = cfg.settings.bottomMargin ?? 12
      const dockW = dockRef.current?.offsetWidth ?? 360
      const maxOffset = Math.max(60, Math.floor((window.innerWidth - dockW) / 2) - 12)

      let dragging = false
      let latestX = startOffsetX
      let latestBottom = startBottom

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (!dragging) {
          if (Math.hypot(dx, dy) < 5) return
          dragging = true
          closeAllOverlays()
        }
        let nextX = Math.max(-maxOffset, Math.min(maxOffset, Math.round(startOffsetX + dx)))
        const snappedCenter = Math.abs(nextX) <= 16
        if (snappedCenter) nextX = 0
        const nextBottom = Math.max(0, Math.min(280, Math.round(startBottom - dy)))
        latestX = nextX
        latestBottom = nextBottom
        setDockDragPos({ offsetX: nextX, bottomMargin: nextBottom, snappedCenter })
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        if (!dragging) return
        setDockDragPos(null)
        persistConfig((prev) => ({
          ...prev,
          settings: {
            ...prev.settings,
            dockOffsetX: latestX,
            bottomMargin: latestBottom,
          },
        }))
        requestAnimationFrame(() => pushInteractiveRectsNow())
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [closeAllOverlays, persistConfig, pushInteractiveRectsNow]
  )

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
            label: '新建虚拟分组',
            icon: <FolderPlus className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
            onClick: handleAddGroup,
          },
          {
            label: '挂接本地实时目录...',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: async () => {
              const res = await hostBridge.pickFolder()
              if (res.items?.[0]) {
                handleAddLiveFolder(res.items[0].path, res.items[0].name)
              }
            },
          },
          ...(knownFolders?.downloads
            ? [
                {
                  label: '一键挂接「下载」目录堆栈',
                  icon: <Download className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
                  onClick: () => handleAddLiveFolder(knownFolders.downloads, '下载'),
                },
              ]
            : []),
          {
            label: '插入玻璃分隔线',
            icon: <Minus className={`w-4 h-4 ${lightNow ? 'text-slate-600' : 'text-white/75'}`} />,
            dividerBefore: true,
            onClick: handleAddSpacer,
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
            label: '批量扫描快捷方式',
            icon: <Sparkles className={`w-4 h-4 ${lightNow ? 'text-violet-600' : 'text-violet-400'}`} />,
            onClick: () => openScanImportFor(null),
          },
          {
            label: st.config?.settings.dockLocked ? '解锁 Dock 拖动移动' : '锁定 Dock 位置（防误拖）',
            icon: st.config?.settings.dockLocked ? (
              <Unlock className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />
            ) : (
              <Lock className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />
            ),
            dividerBefore: true,
            onClick: () => {
              const nextLocked = !latestStateRef.current.config?.settings.dockLocked
              handleUpdateSettings({ dockLocked: nextLocked })
              showToast(nextLocked ? '已锁定 Dock 位置' : '已解锁：按住 Dock 空白处即可自由拖动')
            },
          },
          ...((st.config?.settings.dockOffsetX ?? 0) !== 0 ||
          (st.config?.settings.bottomMargin ?? 12) !== 12
            ? [
                {
                  label: '重置 Dock 到屏幕居中',
                  icon: <Move className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
                  onClick: handleResetDockPosition,
                },
              ]
            : []),
          {
            label:
              recycleBin.itemCount > 0
                ? `打开回收站（${recycleBin.itemCount} 项）`
                : '打开回收站',
            icon: <ExternalLink className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            dividerBefore: true,
            onClick: () => hostBridge.openRecycleBin(),
          },
          ...(recycleBin.itemCount > 0
            ? [
                {
                  label: `清空回收站（${recycleBin.itemCount} 项）`,
                  icon: <Trash2 className="w-4 h-4" />,
                  danger: true,
                  onClick: () => {
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        {
                          label: `确认永久清空 ${recycleBin.itemCount} 项`,
                          icon: <Trash2 className="w-4 h-4" />,
                          danger: true,
                          onClick: async () => {
                            const res = await hostBridge.emptyRecycleBin()
                            if (res.ok) showToast('回收站已清空')
                          },
                        },
                        {
                          label: '取消',
                          icon: <RotateCcw className="w-4 h-4" />,
                          onClick: () => setContextMenu(null),
                        },
                      ],
                    })
                  },
                },
              ]
            : []),
          ...(hiddenRecentEntries.length > 0
            ? [
                {
                  label: `恢复已隐藏的最近程序（${hiddenRecentEntries.length}）`,
                  icon: <RotateCcw className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
                  dividerBefore: true,
                  onClick: restoreHiddenRecentApps,
                },
              ]
            : []),
          {
            label: '材质、动效与设置',
            icon: <SlidersHorizontal className="w-4 h-4" />,
            dividerBefore: true,
            onClick: handleToggleSettings,
          },
        ],
      })
    },
    [
      appendItemsToTarget,
      handleAddGroup,
      handleAddLiveFolder,
      handleAddSpacer,
      handleToggleSettings,
      hiddenRecentEntries.length,
      knownFolders,
      openScanImportFor,
      recycleBin.itemCount,
      restoreHiddenRecentApps,
      showToast,
    ]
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
            label: '更换自定义图标',
            icon: <ImagePlus className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: () => handlePickCustomIconForEntry(entry.id),
          },
          ...(entry.customIcon
            ? [
                {
                  label: '恢复默认图标',
                  icon: <RotateCcw className="w-4 h-4" />,
                  onClick: () => handleRestoreDefaultIconForEntry(entry),
                },
              ]
            : []),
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
            label: '更换自定义图标',
            icon: <ImagePlus className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: () => handlePickCustomIconForEntry(entry.id),
          },
          ...(entry.customIcon
            ? [
                {
                  label: '恢复默认文件夹图标',
                  icon: <RotateCcw className="w-4 h-4" />,
                  onClick: () => handleRestoreDefaultIconForEntry(entry),
                },
              ]
            : []),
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
      } else if (entry.type === 'folder') {
        menuItems.push(
          {
            label: '展开目录堆栈',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: async () => {
              await maybeRefreshLiveBackdrop()
              updateAnchorForGroup(entry.id)
              setActiveGroupId(entry.id)
              refreshLiveFolder(entry)
            },
          },
          {
            label: '在资源管理器中打开',
            icon: <ExternalLink className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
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
            label: '更换自定义图标',
            icon: <ImagePlus className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: () => handlePickCustomIconForEntry(entry.id),
          },
          ...(entry.customIcon
            ? [
                {
                  label: '恢复默认文件夹图标',
                  icon: <RotateCcw className="w-4 h-4" />,
                  onClick: () => handleRestoreDefaultIconForEntry(entry),
                },
              ]
            : []),
          {
            label: '从 Dock 移除',
            icon: <Trash2 className="w-4 h-4" />,
            danger: true,
            dividerBefore: true,
            onClick: () => {
              if (latestStateRef.current.activeGroupId === entry.id) setActiveGroupId(null)
              persistConfig((prev) => ({
                ...prev,
                items: prev.items.filter((i) => i.id !== entry.id),
              }))
              showToast(`已移除目录「${entry.name}」`)
            },
          }
        )
      } else if (entry.type === 'spacer') {
        menuItems.push(
          {
            label: '再插入一条玻璃分隔线',
            icon: <Minus className="w-4 h-4" />,
            onClick: handleAddSpacer,
          },
          {
            label: '移除此分隔线',
            icon: <Trash2 className="w-4 h-4" />,
            danger: true,
            dividerBefore: true,
            onClick: () => {
              persistConfig((prev) => ({
                ...prev,
                items: prev.items.filter((i) => i.id !== entry.id),
              }))
              showToast('已移除分隔线')
            },
          }
        )
      }

      menuItems.push(
        {
          label: '新建虚拟分组',
          icon: <FolderPlus className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
          dividerBefore: true,
          onClick: handleAddGroup,
        },
        {
          label: '材质、动效与设置',
          icon: <SlidersHorizontal className="w-4 h-4" />,
          onClick: handleToggleSettings,
        }
      )

      setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems })
    },
    [
      appendItemsToTarget,
      handleAddGroup,
      handleAddSpacer,
      handleDockContextMenu,
      handleLaunch,
      handlePickCustomIconForEntry,
      handleRestoreDefaultIconForEntry,
      handleToggleSettings,
      maybeRefreshLiveBackdrop,
      persistConfig,
      refreshLiveFolder,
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
    const parentEntry = config?.items.find((i) => i.id === groupId)

    if (parentEntry?.type === 'folder') {
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            label: '打开',
            icon: <ExternalLink className={`w-4 h-4 ${lightNow ? 'text-sky-600' : 'text-sky-400'}`} />,
            onClick: () => handleLaunch(app.name, app.path),
          },
          {
            label: '在资源管理器中定位',
            icon: <FolderOpen className={`w-4 h-4 ${lightNow ? 'text-amber-600' : 'text-amber-400'}`} />,
            onClick: () => hostBridge.openLocation(app.path),
          },
          {
            label: '固定到 Dock 主栏',
            icon: <ArrowDownToLine className={`w-4 h-4 ${lightNow ? 'text-emerald-600' : 'text-emerald-400'}`} />,
            dividerBefore: true,
            onClick: () => appendItemsToTarget(null, [app]),
          },
        ],
      })
      return
    }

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
    config.items.find(
      (i) => i.id === activeGroupId && (i.type === 'group' || i.type === 'folder')
    ) ?? null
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

  const liveBottomMargin = dockDragPos ? dockDragPos.bottomMargin : settings.bottomMargin
  const liveDockOffsetX = dockDragPos ? dockDragPos.offsetX : (settings.dockOffsetX ?? 0)
  const renameBottomPx = liveBottomMargin + settings.iconSize + 52
  const glassLayoutKey = `${liveBottomMargin}-${liveDockOffsetX}-${settings.iconSize}-${settings.dockStyle}-${settings.shelfLength}-${settings.shelfDepth}-${settings.shelfThickness}-${settings.shelfTilt}-${settings.shelfTaper ?? 50}-${isDockHidden ? 1 : 0}-${recentAppsLayoutSig}`

  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-end bg-transparent"
      style={{ paddingBottom: `${liveBottomMargin}px` }}
    >
      {/* Pre-warm static wallpaper bitmap in GPU VRAM (never pin transient live DXGI URLs in DOM memory cache!) */}
      {backdropUrl && !backdropUrl.startsWith('https://glassdock.live/') && (
        <img
          src={backdropUrl}
          alt=""
          aria-hidden="true"
          decoding="sync"
          style={{
            position: 'fixed',
            width: 1,
            height: 1,
            opacity: 0.001,
            pointerEvents: 'none',
            zIndex: -1,
          }}
        />
      )}

      {/* Live Dock Position HUD while dragging */}
      <AnimatePresence>
        {dockDragPos && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.95 }}
            transition={{ duration: 0.12 }}
            style={{ bottom: liveBottomMargin + settings.iconSize + 44 }}
            className={`pointer-events-none fixed z-50 px-3.5 py-1 rounded-full text-[11.5px] font-medium shadow-xl border ${
              dockDragPos.snappedCenter
                ? 'bg-sky-500/92 border-sky-300/60 text-white'
                : isLight
                  ? 'bg-white/95 border-slate-900/12 text-slate-800'
                  : 'bg-slate-900/94 border-white/20 text-white/95'
            }`}
          >
            {dockDragPos.snappedCenter
              ? `已磁吸居中 · 离底 ${dockDragPos.bottomMargin}px`
              : `水平 ${dockDragPos.offsetX > 0 ? `+${dockDragPos.offsetX}` : dockDragPos.offsetX}px · 离底 ${dockDragPos.bottomMargin}px`}
          </motion.div>
        )}
      </AnimatePresence>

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
              key={`overlay-group-drawer-${activeGroup.id}`}
              group={activeGroup}
              anchorCenterX={anchorCenterX}
              dockIconSize={settings.iconSize}
              dockBottomMargin={liveBottomMargin}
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
              glassElasticity={settings.glassElasticity ?? 0.12}
              cornerStyle={settings.cornerStyle}
              drawerAnimation={settings.drawerAnimation}
              folderIconAnimation={settings.folderIconAnimation ?? 'flap-3d'}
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
              onSelectFolderIconAnimation={(anim) => {
                handleUpdateSettings({ folderIconAnimation: anim })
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
                    if (item.id !== groupId || item.type !== 'group' || !item.children) return item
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
              liveFolderItems={
                activeGroup.type === 'folder' ? liveFolderCache[activeGroup.id]?.items : undefined
              }
              liveFolderTotal={
                activeGroup.type === 'folder'
                  ? liveFolderCache[activeGroup.id]?.totalCount
                  : undefined
              }
              liveFolderLoading={liveFolderLoadingId === activeGroup.id}
              onRefreshLiveFolder={(folderId) => {
                const target = config.items.find((i) => i.id === folderId && i.type === 'folder')
                if (target) refreshLiveFolder(target)
              }}
              onChangeFolderSort={(folderId, sort) => {
                const target = config.items.find((i) => i.id === folderId && i.type === 'folder')
                persistConfig((prev) => ({
                  ...prev,
                  items: prev.items.map((i) =>
                    i.id === folderId ? { ...i, folderSort: sort } : i
                  ),
                }))
                if (target) refreshLiveFolder({ ...target, folderSort: sort }, sort)
              }}
              onOpenFolderInExplorer={(p) => hostBridge.openLocation(p)}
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
              onRunCommand={async (cmd) => {
                if (cmd === 'openSettings') {
                  await maybeRefreshLiveBackdrop()
                  setSettingsOpen(true)
                  return
                }
                const res = await hostBridge.runSystemCommand(cmd as SystemCommandId)
                if (res.ok) {
                  if (cmd === 'emptyRecycleBin') showToast('回收站已清空')
                  else if (cmd === 'shutdown') showToast('系统将在 5 秒后安全关机')
                } else {
                  showToast('指令执行失败，请检查系统权限')
                }
              }}
              onCopyResult={(val) => {
                navigator.clipboard?.writeText(val).catch(() => {})
                showToast(`已复制计算结果：${val}`)
              }}
              onClose={() => setSearchOpen(false)}
            />
          )}

          {activeOverlayKind === 'settings' && (
            <Suspense key="overlay-settings" fallback={null}>
              <SettingsOverlay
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
                  const firstGroup = config.items.find(
                    (i) => i.type === 'group' || i.type === 'folder'
                  )
                  if (!firstGroup) {
                    showToast('先新建一个分组即可试看展开动效')
                    return
                  }
                  setSettingsOpen(false)
                  updateAnchorForGroup(firstGroup.id)
                  setActiveGroupId(firstGroup.id)
                  if (firstGroup.type === 'folder') refreshLiveFolder(firstGroup)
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
                    glassElasticity: DEFAULT_SETTINGS.glassElasticity,
                    shelfLength: DEFAULT_SETTINGS.shelfLength,
                    shelfDepth: DEFAULT_SETTINGS.shelfDepth,
                    shelfThickness: DEFAULT_SETTINGS.shelfThickness,
                    shelfTilt: DEFAULT_SETTINGS.shelfTilt,
                    shelfTaper: DEFAULT_SETTINGS.shelfTaper,
                    shelfBottomGlow: DEFAULT_SETTINGS.shelfBottomGlow,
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
                  if (res.backdropUrl) {
                    commitDecodedBackdrop(res.backdropUrl, res.viewport ?? null, res.captureRect ?? null)
                  } else if (res.viewport) {
                    setViewport(res.viewport)
                  }
                  showToast('背景已刷新')
                }}
                onOpenDataFolder={() => hostBridge.openDataFolder()}
                onExitApp={() => hostBridge.exitApp()}
                onClose={() => setSettingsOpen(false)}
              />
            </Suspense>
          )}

          {activeOverlayKind === 'scan' && (
            <Suspense key="overlay-scan" fallback={null}>
              <ScanImportOverlay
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
            </Suspense>
          )}
          {!activeOverlayKind && windowPreview && (
            <WindowPreviewPopover
              key="overlay-window-preview"
              entry={windowPreview.entry}
              anchorCenterX={windowPreview.anchorX}
              windows={windowPreview.windows}
              loading={windowPreview.loading}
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
              popoverRef={windowPreviewRef}
              onMouseEnter={cancelPreviewTimers}
              onMouseLeave={scheduleHideWindowPreview}
              onSyncRects={schedulePushRects}
              onPeekWindow={handlePeekWindow}
              onEndPeek={handleEndWindowPeek}
              onSelectWindow={async (win) => {
                const isRecent = Boolean(windowPreview.entry.isRecent)
                handleEndWindowPeek(true)
                setWindowPreview(null)
                await hostBridge.activateWindow(win.hwnd, !isRecent)
                if (latestStateRef.current.config?.settings.autoHide) {
                  scheduleDismissAutoHideDock(160)
                }
              }}
              onMinimizeWindow={async (win) => {
                handleEndWindowPeek(true)
                await hostBridge.minimizeWindow(win.hwnd)
                setWindowPreview((prev) =>
                  prev
                    ? {
                        ...prev,
                        windows: prev.windows.map((w) =>
                          w.hwnd === win.hwnd
                            ? { ...w, isMinimized: true, isForeground: false }
                            : w
                        ),
                      }
                    : null
                )
              }}
              onCloseWindow={async (win) => {
                handleEndWindowPeek(true)
                await hostBridge.closeWindow(win.hwnd)
                setWindowPreview((prev) => {
                  if (!prev) return null
                  const remaining = prev.windows.filter((w) => w.hwnd !== win.hwnd)
                  return remaining.length === 0 ? null : { ...prev, windows: remaining }
                })
              }}
              onNewWindow={async () => {
                const targetEntry = windowPreview.entry
                handleEndWindowPeek(true)
                setWindowPreview(null)
                await handleLaunch(targetEntry.name, targetEntry.path, true)
              }}
            />
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Floating Glass Dock (only updates hover state when autoHide is active -> 0 App rerenders on normal hover!) */}
      <motion.div
        onMouseEnter={() => {
          if (!settings.autoHide) return
          if (isDockHidden || performance.now() < autoHideDismissLockUntilRef.current) return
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
        transition={
          dockDragPos
            ? { duration: 0 }
            : isDockHidden
              ? feel.fastExit
              : { type: 'spring', ...feel.spring }
        }
        onAnimationComplete={() => {
          if (settings.autoHide) pushInteractiveRectsNow()
        }}
        style={{
          position: 'relative',
          left: liveDockOffsetX,
          willChange: 'transform, opacity',
        }}
        className="pointer-events-auto"
      >
        <DockBar
          items={config.items}
          activeGroupId={activeGroupId}
          searchOpen={searchOpen}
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
          glassElasticity={settings.glassElasticity ?? 0.12}
          shelfLength={settings.shelfLength}
          shelfDepth={settings.shelfDepth}
          shelfThickness={settings.shelfThickness}
          shelfTilt={settings.shelfTilt}
          shelfTaper={settings.shelfTaper ?? 50}
          shelfBottomGlow={Boolean(settings.shelfBottomGlow)}
          shelfCustomMaterial={settings.shelfCustomMaterial}
          shelfMaterial={settings.shelfMaterial}
          shelfOpacity={settings.shelfOpacity}
          shelfBlur={settings.shelfBlur}
          shelfSpecular={settings.shelfSpecular}
          waveIntensity={settings.waveIntensity}
          cornerStyle={settings.cornerStyle}
          baseIconSize={settings.iconSize}
          hoverEffect={settings.hoverEffect}
          folderIconAnimation={settings.folderIconAnimation ?? 'flap-3d'}
          motionFeel={settings.motionFeel}
          dockLocked={Boolean(settings.dockLocked)}
          isDraggingDock={Boolean(dockDragPos)}
          dockOffsetX={liveDockOffsetX}
          showReflection={settings.showReflection}
          showTooltips={settings.showTooltips}
          showRunningIndicators={settings.showRunningIndicators}
          runningApps={runningApps}
          recentApps={visibleRecentApps}
          hiddenRecentCount={hiddenRecentEntries.length}
          layoutKey={glassLayoutKey}
          paused={isDockHidden}
          onBoundsChange={schedulePushRects}
          dockRef={dockRef}
          onItemClick={handleDockItemClick}
          onItemContextMenu={handleItemContextMenu}
          onRecentAppClick={handleRecentAppClick}
          onRecentAppContextMenu={handleRecentAppContextMenu}
          onDividerContextMenu={handleDividerContextMenu}
          onDockContextMenu={handleDockContextMenu}
          onReorder={handleDockReorder}
          onDropFiles={handleDockDropFiles}
          onDropFilesOnApp={handleDropFilesOnApp}
          onStartDockDrag={handleStartDockDrag}
          onResetDockPosition={handleResetDockPosition}
          onAppHoverPreview={handleAppHoverPreview}
          onRecentAppHoverPreview={handleRecentAppHoverPreview}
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
