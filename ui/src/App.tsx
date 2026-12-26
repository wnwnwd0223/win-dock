import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { arrayMove } from '@dnd-kit/sortable'
import {
  ArrowDownToLine, ArrowRightLeft, Download, ExternalLink, EyeOff, FilePlus2, FolderOpen, FolderPlus,
  ImagePlus, Lock, Minus, Move, Pencil, Pin, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Sparkles,
  Trash2, Unlock, XCircle,
} from 'lucide-react'
import type {
  AppWindowInfo, CaptureRect, DockAppItem, DockConfig, DockEntry, DockSettings, GroupColor,
  InteractiveRect, KnownFolders, PerformanceState, PerformanceTier, RecentRunningApp, RecycleBinState,
  SystemCommandId, ViewportMetrics,
} from './types/dock'
import { DEFAULT_SETTINGS, hostBridge } from './bridge/hostBridge'
import { getMotionFeel, resolveColorMode } from './theme/designTokens'
import { LiquidGlassSurface, getUntransformedViewportRect, publishDecodedBackdrop } from './components/LiquidGlassSurface'
import { DockBar } from './components/DockBar'
import { GroupDrawer } from './components/GroupDrawer'
import { SearchOverlay } from './components/SearchOverlay'
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu'
import { WindowPreviewPopover, type WindowPreviewHeader } from './components/WindowPreviewPopover'
import { type GlassSurfaceConfig, uiTone } from './components/glassShared'

const SettingsOverlay = lazy(() => import('./components/SettingsOverlay').then((m) => ({ default: m.SettingsOverlay })))
const ScanImportOverlay = lazy(() => import('./components/ScanImportOverlay').then((m) => ({ default: m.ScanImportOverlay })))

type ActiveOverlay =
  | null
  | { kind: 'group'; groupId: string }
  | { kind: 'search' }
  | { kind: 'settings' }
  | { kind: 'scan'; targetGroupId: string | null }

interface ContextMenuState { x: number; y: number; items: ContextMenuItem[] }
interface RenameModalState { scope: 'dock' | 'group-app'; entryId: string; appId?: string; currentName: string }

const SLIDER_SETTING_KEYS = new Set([
  'glassOpacity', 'blurStrength', 'refractionStrength', 'iconSize', 'bottomMargin', 'dockOffsetX', 'maxRecentApps',
])

const APPEARANCE_RESET_KEYS: (keyof DockSettings)[] = [
  'colorMode', 'material', 'dockStyle', 'cornerStyle', 'hoverEffect', 'drawerAnimation', 'motionFeel',
  'glassOpacity', 'blurStrength', 'refractionStrength', 'dispersionStrength', 'specularIntensity',
  'saturationBoost', 'glassElasticity', 'shelfLength', 'shelfDepth', 'shelfThickness', 'shelfTilt',
  'shelfTaper', 'shelfBottomGlow', 'shelfCustomMaterial', 'shelfMaterial', 'shelfOpacity', 'shelfBlur',
  'shelfSpecular', 'waveIntensity', 'showReflection', 'showTooltips',
]

const ICON_TONES: Record<string, [string, string]> = {
  sky: ['text-sky-600', 'text-sky-400'],
  amber: ['text-amber-600', 'text-amber-400'],
  emerald: ['text-emerald-600', 'text-emerald-400'],
  violet: ['text-violet-600', 'text-violet-400'],
  slate: ['text-slate-600', 'text-white/75'],
}

const mIcon = (Icon: React.ComponentType<{ className?: string }>, tone: keyof typeof ICON_TONES | null, isLight: boolean, size = 'w-4 h-4') => (
  <Icon className={`${size} ${tone ? ICON_TONES[tone][isLight ? 0 : 1] : ''}`} />
)

const clearTimers = (...refs: React.MutableRefObject<number | null>[]) => {
  refs.forEach((r) => { if (r.current) { window.clearTimeout(r.current); r.current = null } })
}

const insertBeforeSearch = (items: DockEntry[], toAdd: DockEntry[]): DockEntry[] => {
  const idx = items.findIndex((i) => i.type === 'search')
  const copy = [...items]
  if (idx >= 0) copy.splice(idx, 0, ...toAdd)
  else copy.push(...toAdd)
  return copy
}

export default function App() {
  const [config, setConfig] = useState<DockConfig | null>(null)
  const [backdropUrl, setBackdropUrl] = useState<string | null>(null)
  const [viewport, setViewport] = useState<ViewportMetrics | null>(null)
  const [autoStart, setAutoStart] = useState(false)
  const [systemLight, setSystemLight] = useState(false)
  const [hotkeyRegistered, setHotkeyRegistered] = useState(true)
  const [performanceState, setPerformanceState] = useState<PerformanceState>({
    tier: 'normal', cpu: 0, gpu: 0, mem: 0, onBattery: false, powerSaver: false,
  })
  const [jankMinimal, setJankMinimal] = useState(false)
  const jankTimerRef = useRef<number | null>(null)

  const [overlay, setOverlay] = useState<ActiveOverlay>(null)
  const [anchorCenterX, setAnchorCenterX] = useState<number>(window.innerWidth / 2)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [renameModal, setRenameModal] = useState<RenameModalState | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [edgeHovered, setEdgeHovered] = useState(false)
  const [dockHovered, setDockHovered] = useState(false)
  const [fullscreenActive, setFullscreenActive] = useState(false)
  const [runningApps, setRunningApps] = useState<Record<string, number>>({})
  const [recentApps, setRecentApps] = useState<RecentRunningApp[]>([])
  const [sessionHiddenApps, setSessionHiddenApps] = useState<Record<string, { name: string; missingTicks: number }>>({})
  const [recycleBin, setRecycleBin] = useState<RecycleBinState>({ itemCount: 0, sizeBytes: 0 })
  const [knownFolders, setKnownFolders] = useState<KnownFolders | null>(null)
  const [liveFolderCache, setLiveFolderCache] = useState<Record<string, { items: DockAppItem[]; totalCount: number }>>({})
  const [liveFolderLoadingId, setLiveFolderLoadingId] = useState<string | null>(null)
  const [toastText, setToastText] = useState<string | null>(null)
  const [windowPreview, setWindowPreview] = useState<{ entry: WindowPreviewHeader; anchorX: number; windows: AppWindowInfo[]; loading: boolean } | null>(null)
  const [dockDragPos, setDockDragPos] = useState<{ offsetX: number; bottomMargin: number; snappedCenter: boolean } | null>(null)

  const toastTimerRef = useRef<number | null>(null)
  const leaveHideTimerRef = useRef<number | null>(null)
  const autoHideDismissTimerRef = useRef<number | null>(null)
  const autoHideDismissLockUntilRef = useRef(0)
  const saveDebounceRef = useRef<number | null>(null)
  const pendingConfigRef = useRef<DockConfig | null>(null)
  const lastRectSigRef = useRef('')
  const rectSyncRafRef = useRef(0)
  const previewOpenTimerRef = useRef<number | null>(null)
  const previewCloseTimerRef = useRef<number | null>(null)
  const previewReqSeqRef = useRef(0)
  const previewWindowsCacheRef = useRef<Map<string, AppWindowInfo[]>>(new Map())
  const windowPreviewOpenRef = useRef(false)
  const peekStartTimerRef = useRef<number | null>(null)
  const peekEndTimerRef = useRef<number | null>(null)
  const activePeekHwndRef = useRef<number | null>(null)
  const groupCenterMap = useRef<Map<string, () => number>>(new Map())
  const replayTimerRef = useRef<number | null>(null)
  const latestBackdropDecodeIdRef = useRef(0)
  const latestAppliedDecodeIdRef = useRef(0)
  const latestPublishedLiveSeqRef = useRef(0)
  const groupSwitchTokenRef = useRef(0)

  const dockRef = useRef<HTMLDivElement | null>(null)
  const drawerRef = useRef<HTMLDivElement | null>(null)
  const addMenuRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLDivElement | null>(null)
  const settingsRef = useRef<HTMLDivElement | null>(null)
  const scanRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const renameRef = useRef<HTMLDivElement | null>(null)
  const windowPreviewRef = useRef<HTMLDivElement | null>(null)

  const latestRef = useRef({ config, overlay, contextMenu, renameModal, systemLight, performanceState })
  latestRef.current = { config, overlay, contextMenu, renameModal, systemLight, performanceState }
  windowPreviewOpenRef.current = Boolean(windowPreview)

  useEffect(() => () => {
    clearTimers(replayTimerRef, previewOpenTimerRef, previewCloseTimerRef, peekStartTimerRef, peekEndTimerRef, jankTimerRef)
    hostBridge.endWindowPeek()
  }, [])

  const showToast = useCallback((message: string) => {
    setToastText(message)
    clearTimers(toastTimerRef)
    toastTimerRef.current = window.setTimeout(() => setToastText(null), 1900)
  }, [])

  const registerGroupCenter = useCallback((groupId: string, getter: (() => number) | null) => {
    if (getter) groupCenterMap.current.set(groupId, getter)
    else groupCenterMap.current.delete(groupId)
  }, [])

  const flushSaveConfig = useCallback((cfg: DockConfig) => {
    pendingConfigRef.current = null
    clearTimers(saveDebounceRef)
    hostBridge.saveConfig(cfg).then((res) => {
      if (typeof res?.hotkeyRegistered === 'boolean') setHotkeyRegistered(res.hotkeyRegistered)
    })
  }, [])

  const persistConfig = useCallback((updater: (prev: DockConfig) => DockConfig, debounceMs = 0) => {
    setConfig((prev) => {
      if (!prev) return prev
      const next = updater(prev)
      if (debounceMs > 0) {
        pendingConfigRef.current = next
        clearTimers(saveDebounceRef)
        saveDebounceRef.current = window.setTimeout(() => { if (pendingConfigRef.current) flushSaveConfig(pendingConfigRef.current) }, debounceMs)
      } else flushSaveConfig(next)
      return next
    })
  }, [flushSaveConfig])

  useEffect(() => () => { if (pendingConfigRef.current) flushSaveConfig(pendingConfigRef.current) }, [flushSaveConfig])

  const patchItems = useCallback((fn: (items: DockEntry[]) => DockEntry[]) => persistConfig((prev) => ({ ...prev, items: fn(prev.items) })), [persistConfig])
  const patchEntry = useCallback((id: string, patch: Partial<DockEntry>) => patchItems((items) => items.map((i) => (i.id === id ? { ...i, ...patch } : i))), [patchItems])
  const removeEntry = useCallback((id: string) => patchItems((items) => items.filter((i) => i.id !== id)), [patchItems])
  const patchGroupChildren = useCallback((groupId: string, fn: (children: DockAppItem[]) => DockAppItem[]) =>
    patchItems((items) => items.map((i) => (i.id === groupId ? { ...i, children: fn(i.children ?? []) } : i))), [patchItems])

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
          if (entry.missingTicks !== 0) { next[key] = { ...entry, missingTicks: 0 }; changed = true }
          else next[key] = entry
        } else {
          changed = true
          if (entry.missingTicks + 1 < 2) next[key] = { ...entry, missingTicks: entry.missingTicks + 1 }
        }
      }
      return changed ? next : prev
    })
  }, [])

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
      if (init.performanceState) setPerformanceState(init.performanceState)
    })
  }, [syncRecentApps])

  const closeAllOverlays = useCallback(() => {
    setOverlay(null); setContextMenu(null); setRenameModal(null); setWindowPreview(null)
    previewReqSeqRef.current += 1
    clearTimers(previewOpenTimerRef, previewCloseTimerRef, peekStartTimerRef, peekEndTimerRef)
    activePeekHwndRef.current = null
    hostBridge.endWindowPeek()
  }, [])

  const appendItemsToTarget = useCallback((targetGroupId: string | null, newItems: DockAppItem[]) => {
    if (!newItems?.length) return
    let addedCount = 0
    persistConfig((prev) => {
      if (targetGroupId) {
        return {
          ...prev,
          items: prev.items.map((entry) => {
            if (entry.id !== targetGroupId || entry.type !== 'group') return entry
            const existing = entry.children ?? []
            const paths = new Set(existing.map((c) => c.path.toLowerCase()))
            const deduped = newItems.filter((n) => !paths.has(n.path.toLowerCase()))
            addedCount = deduped.length
            return { ...entry, children: [...existing, ...deduped] }
          }),
        }
      }
      const paths = new Set(prev.items.filter((i) => i.type === 'app').map((i) => i.path.toLowerCase()))
      const toAdd: DockEntry[] = newItems.filter((n) => !paths.has(n.path.toLowerCase()))
        .map((n) => ({ id: n.id, type: 'app', name: n.name, path: n.path, iconUrl: n.iconUrl }))
      addedCount = toAdd.length
      return { ...prev, items: insertBeforeSearch(prev.items, toAdd) }
    })
    window.setTimeout(() => showToast(addedCount > 0 ? `已添加 ${addedCount} 个项目` : '项目已存在，无需重复添加'), 20)
  }, [persistConfig, showToast])

  const commitDecodedBackdrop = useCallback(
    (url: string, nextViewport?: ViewportMetrics | null, nextCaptureRect?: CaptureRect | null): Promise<void> => {
      const reqId = ++latestBackdropDecodeIdRef.current
      const isLiveStreamUrl = url.startsWith('https://glassdock.live/')
      const liveSeq = isLiveStreamUrl ? Number(/[?&]v=(\d+)/.exec(url)?.[1] ?? 0) : 0
      return new Promise<void>((resolve) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.decoding = 'async'
        const apply = () => {
          if (isLiveStreamUrl) {
            const ok = nextCaptureRect && img.naturalWidth > 0 && img.naturalHeight > 0 &&
              Math.abs(img.naturalWidth / img.naturalHeight - nextCaptureRect.width / nextCaptureRect.height) /
              (nextCaptureRect.width / nextCaptureRect.height) < 0.03
            if (!ok) { resolve(); return }
            const prevSeq = latestPublishedLiveSeqRef.current
            if (liveSeq > 0 && prevSeq > 0 && liveSeq < prevSeq && prevSeq - liveSeq < 50) { resolve(); return }
          }
          if (reqId > latestAppliedDecodeIdRef.current) {
            latestAppliedDecodeIdRef.current = reqId
            latestPublishedLiveSeqRef.current = isLiveStreamUrl ? (liveSeq || latestPublishedLiveSeqRef.current) : 0
            publishDecodedBackdrop(img, url, nextCaptureRect ?? null)
            if (!isLiveStreamUrl) setBackdropUrl(url)
            if (nextViewport) {
              setViewport((prev) =>
                prev && prev.screenWidth === nextViewport.screenWidth && prev.screenHeight === nextViewport.screenHeight &&
                prev.winLeft === nextViewport.winLeft && prev.winTop === nextViewport.winTop &&
                prev.winWidth === nextViewport.winWidth && prev.winHeight === nextViewport.winHeight &&
                prev.dpiScale === nextViewport.dpiScale ? prev : nextViewport
              )
            }
          }
          resolve()
        }
        img.onload = () => (typeof img.decode === 'function' ? img.decode().catch(() => {}).finally(apply) : apply())
        img.onerror = () => resolve()
        img.src = url
      })
    },
    []
  )

  const applyBackdropResult = useCallback(async (res: { backdropUrl: string | null; viewport?: ViewportMetrics | null; captureRect?: CaptureRect | null }) => {
    if (res.backdropUrl) await commitDecodedBackdrop(res.backdropUrl, res.viewport ?? null, res.captureRect ?? null)
    else if (res.viewport) setViewport(res.viewport)
  }, [commitDecodedBackdrop])

  const maybeRefreshLiveBackdrop = useCallback(async () => {
    const st = latestRef.current
    const tier = st.config?.settings.performanceMode === 'high' ? 'normal'
      : st.config?.settings.performanceMode === 'eco' ? 'minimal' : st.performanceState.tier
    if (st.config?.settings.backdropMode === 'live' && tier === 'normal' && st.performanceState.gpu < 60) {
      await applyBackdropResult(await hostBridge.refreshBackdrop('live', true))
    }
  }, [applyBackdropResult])

  const dismissAutoHideDockNow = useCallback((notifyHost = true) => {
    clearTimers(leaveHideTimerRef, autoHideDismissTimerRef)
    autoHideDismissLockUntilRef.current = performance.now() + 360
    setEdgeHovered(false); setDockHovered(false)
    if (notifyHost) hostBridge.dismissAutoHideDock()
  }, [])

  const scheduleDismissAutoHideDock = useCallback((delayMs = 0) => {
    if (!latestRef.current.config?.settings.autoHide) return
    clearTimers(autoHideDismissTimerRef)
    if (delayMs <= 0) { dismissAutoHideDockNow(true); return }
    autoHideDismissTimerRef.current = window.setTimeout(() => {
      autoHideDismissTimerRef.current = null
      const st = latestRef.current
      if (!st.config?.settings.autoHide || st.overlay || st.contextMenu) return
      dismissAutoHideDockNow(true)
    }, delayMs)
  }, [dismissAutoHideDockNow])

  // Native host event subscriptions
  useEffect(() => {
    const handlers: [string, (payload: any) => void][] = [
      ['filesDropped', (p) => { if (p?.items?.length) appendItemsToTarget(p.targetGroupId ?? null, p.items) }],
      ['outsideClick', (p) => { closeAllOverlays(); if (p?.dismissDock || latestRef.current.config?.settings.autoHide) dismissAutoHideDockNow(false) }],
      ['edgeHover', (p) => { const active = Boolean(p?.active); if (!active) { clearTimers(leaveHideTimerRef); setDockHovered(false) } setEdgeHovered(active) }],
      ['backdropUpdated', (p) => {
        if (p?.backdropUrl) {
          const isLiveUrl = String(p.backdropUrl).startsWith('https://glassdock.live/')
          if (latestRef.current.config?.settings.backdropMode === 'live' && !isLiveUrl) { if (p.viewport) setViewport(p.viewport); return }
          commitDecodedBackdrop(p.backdropUrl, p.viewport ?? null, p.captureRect ?? null)
        } else if (p?.viewport) setViewport(p.viewport)
      }],
      ['systemThemeChanged', (p) => setSystemLight(Boolean(p?.systemLight))],
      ['autoStartChanged', (p) => setAutoStart(Boolean(p?.enabled))],
      ['toggleSearch', () => {
        setContextMenu(null); setRenameModal(null)
        setOverlay((prev) => { if (prev?.kind !== 'search') { maybeRefreshLiveBackdrop(); return { kind: 'search' } } return null })
      }],
      ['fullscreenChanged', (p) => { const active = Boolean(p?.active); setFullscreenActive(active); if (active) { setOverlay((prev) => (prev?.kind === 'group' ? null : prev)); setContextMenu(null) } }],
      ['runningAppsChanged', (p) => { if (p?.apps && typeof p.apps === 'object') setRunningApps(p.apps) }],
      ['recentAppsChanged', (p) => { if (Array.isArray(p?.apps)) syncRecentApps(p.apps) }],
      ['recycleBinChanged', (p) => { if (p && typeof p.itemCount === 'number') setRecycleBin({ itemCount: p.itemCount, sizeBytes: typeof p.sizeBytes === 'number' ? p.sizeBytes : 0 }) }],
      ['performanceStateChanged', (p) => {
        if (p?.tier) setPerformanceState({ tier: p.tier, cpu: Number(p.cpu ?? 0), gpu: Number(p.gpu ?? 0), mem: Number(p.mem ?? 0), onBattery: Boolean(p.onBattery), powerSaver: Boolean(p.powerSaver) })
      }],
      ['filesOpenedWithApp', (p) => showToast(p?.ok ? `已用目标程序打开 ${p.count ?? 1} 个文件` : '无法使用该程序打开所拖入的文件')],
      ['filesRecycled', (p) => { if (p?.count > 0) showToast(`已将 ${p.count} 个项目移入回收站`) }],
    ]
    const offs = handlers.map(([ev, fn]) => hostBridge.on(ev, fn))
    return () => offs.forEach((off) => off())
  }, [appendItemsToTarget, closeAllOverlays, commitDecodedBackdrop, dismissAutoHideDockNow, maybeRefreshLiveBackdrop, showToast, syncRecentApps])

  useEffect(() => {
    if (!contextMenu) return
    const onDown = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setContextMenu(null) }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [contextMenu])

  useEffect(() => {
    if (!overlay) return
    const refs = [drawerRef, addMenuRef, searchRef, settingsRef, scanRef, menuRef, renameRef, windowPreviewRef]
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target || refs.some((r) => r.current?.contains(target))) return
      if (dockRef.current?.contains(target) && target.closest('button, [role="button"]')) return
      closeAllOverlays()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [overlay, closeAllOverlays])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAllOverlays() }
    const preventNav = (e: DragEvent) => e.preventDefault()
    window.addEventListener('keydown', onKey)
    window.addEventListener('dragover', preventNav)
    window.addEventListener('drop', preventNav)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('dragover', preventNav); window.removeEventListener('drop', preventNav) }
  }, [closeAllOverlays])

  const updateAnchorForGroup = useCallback((groupId: string, explicitCenterX?: number) => {
    if (typeof explicitCenterX === 'number' && Number.isFinite(explicitCenterX)) { setAnchorCenterX(explicitCenterX); return }
    const cx = groupCenterMap.current.get(groupId)?.()
    if (typeof cx === 'number' && Number.isFinite(cx) && cx > 0) setAnchorCenterX(cx)
  }, [])

  const visibleRecentApps = useMemo(
    () => (config?.settings.showRecentApps === false ? [] : recentApps.filter((a) => !sessionHiddenApps[a.appKey.toLowerCase()])),
    [config?.settings.showRecentApps, recentApps, sessionHiddenApps]
  )
  const hiddenRecentEntries = useMemo(() => Object.entries(sessionHiddenApps), [sessionHiddenApps])
  const recentAppsLayoutSig = useMemo(() => visibleRecentApps.map((a) => a.appKey).join(','), [visibleRecentApps])
  const activeGroupId = overlay?.kind === 'group' ? overlay.groupId : null

  useLayoutEffect(() => {
    if (!activeGroupId) return
    const sync = () => updateAnchorForGroup(activeGroupId)
    sync()
    const raf = requestAnimationFrame(sync)
    window.addEventListener('resize', sync)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', sync) }
  }, [activeGroupId, config?.items, recentAppsLayoutSig, config?.settings.iconSize, config?.settings.cornerStyle, updateAnchorForGroup])

  const hasOpenOverlay = Boolean(overlay || contextMenu || renameModal || windowPreview)
  const isDockHidden = Boolean(
    (config?.settings.autoHide && !edgeHovered && !dockHovered && !hasOpenOverlay) ||
    (config?.settings.autoHideFullscreen && fullscreenActive && !hasOpenOverlay)
  )
  useEffect(() => { hostBridge.setDockVisibility(!isDockHidden) }, [isDockHidden])

  // Low-overhead frame-jank safety net (~1.5Hz probe only when Dock visible & not already minimal; 0 idle 144Hz rAF loops)
  const isAutoPerf = (config?.settings.performanceMode ?? 'auto') === 'auto'
  useEffect(() => {
    if (!isAutoPerf || isDockHidden || performanceState.tier === 'minimal' || jankMinimal) return
    let raf = 0, slowStreak = 0, disposed = false
    const probe = () => {
      if (disposed || raf || document.hidden) return
      const t0 = performance.now()
      raf = requestAnimationFrame(() => {
        raf = 0
        if (disposed) return
        const dt = performance.now() - t0
        if (dt > 140 || (dt > 75 && ++slowStreak >= 2)) {
          slowStreak = 0
          setJankMinimal(true)
          clearTimers(jankTimerRef)
          jankTimerRef.current = window.setTimeout(() => setJankMinimal(false), 8000)
        } else if (dt < 45) {
          slowStreak = 0
        }
      })
    }
    const timer = window.setInterval(probe, 650)
    return () => { disposed = true; window.clearInterval(timer); if (raf) cancelAnimationFrame(raf) }
  }, [isAutoPerf, isDockHidden, performanceState.tier, jankMinimal])

  const pushInteractiveRectsNow = useCallback(() => {
    const st = latestRef.current
    const rects: InteractiveRect[] = []
    const addEl = (el: HTMLElement | null, padX = 0, padTop = 0, padBottom = 0) => {
      if (!el) return
      const r = getUntransformedViewportRect(el)
      if (r.width <= 0 || r.height <= 0) return
      rects.push({ x: Math.round(r.left - padX), y: Math.round(r.top - padTop), width: Math.round(r.width + padX * 2), height: Math.round(r.height + padTop + padBottom) })
    }
    if (!isDockHidden) addEl(dockRef.current, 16, 48, 18)
    if (st.overlay?.kind === 'group') { addEl(drawerRef.current, 6, 6, 16); addEl(addMenuRef.current, 4, 4, 4) }
    else if (st.overlay?.kind === 'search') addEl(searchRef.current, 6, 6, 6)
    else if (st.overlay?.kind === 'settings') addEl(settingsRef.current, 6, 6, 6)
    else if (st.overlay?.kind === 'scan') addEl(scanRef.current, 6, 6, 6)
    if (st.contextMenu) addEl(menuRef.current, 4, 4, 4)
    if (st.renameModal) addEl(renameRef.current, 4, 4, 4)
    if (!st.overlay && windowPreviewRef.current) addEl(windowPreviewRef.current, 10, 10, 36)

    const sig = `${hasOpenOverlay ? 1 : 0}|${rects.map((r) => `${r.x},${r.y},${r.width},${r.height}`).join(';')}`
    if (sig === lastRectSigRef.current) return
    lastRectSigRef.current = sig
    hostBridge.setInteractiveRects(rects, hasOpenOverlay)
  }, [hasOpenOverlay, isDockHidden])

  const schedulePushRects = useCallback(() => {
    if (rectSyncRafRef.current) return
    rectSyncRafRef.current = requestAnimationFrame(() => { rectSyncRafRef.current = 0; pushInteractiveRectsNow() })
  }, [pushInteractiveRectsNow])

  useEffect(() => () => { if (rectSyncRafRef.current) cancelAnimationFrame(rectSyncRafRef.current) }, [])

  useLayoutEffect(() => {
    pushInteractiveRectsNow(); schedulePushRects()
    window.addEventListener('resize', schedulePushRects)
    return () => window.removeEventListener('resize', schedulePushRects)
  }, [
    pushInteractiveRectsNow, schedulePushRects, hasOpenOverlay, overlay, contextMenu, renameModal, windowPreview,
    config?.items.length, recentAppsLayoutSig, config?.settings.iconSize, config?.settings.bottomMargin,
    config?.settings.dockOffsetX, config?.settings.drawerAnimation, fullscreenActive, dockDragPos,
  ])

  const refreshLiveFolder = useCallback(async (folderEntry: DockEntry, overrideSort?: 'modified' | 'name') => {
    if (!folderEntry.path) return
    setLiveFolderLoadingId(folderEntry.id)
    const res = await hostBridge.listFolder(folderEntry.path, overrideSort ?? folderEntry.folderSort ?? 'modified', 40)
    setLiveFolderLoadingId((prev) => (prev === folderEntry.id ? null : prev))
    if (!res.exists) { showToast(`目录不存在：${folderEntry.path}`); return }
    setLiveFolderCache((prev) => ({ ...prev, [folderEntry.id]: { items: res.items ?? [], totalCount: res.totalCount ?? 0 } }))
    const top4 = (res.items ?? []).slice(0, 4)
    setConfig((prev) => prev ? { ...prev, items: prev.items.map((i) => (i.id === folderEntry.id ? { ...i, children: top4 } : i)) } : prev)
  }, [showToast])

  const handleLaunch = useCallback(async (name: string, path: string, forceNew = false, dismissDelayMs = 0) => {
    const res = await hostBridge.launch(path, forceNew)
    if (!res.ok) { showToast(`无法打开「${name}」，请检查路径是否存在`); return undefined }
    if (latestRef.current.config?.settings.autoHide) {
      if (dismissDelayMs <= 0) closeAllOverlays()
      scheduleDismissAutoHideDock(dismissDelayMs)
    }
    return res.action ?? 'launched'
  }, [closeAllOverlays, scheduleDismissAutoHideDock, showToast])

  const handleEndWindowPeek = useCallback((immediate = false) => {
    clearTimers(peekStartTimerRef)
    const endNow = () => {
      if (activePeekHwndRef.current !== null) { activePeekHwndRef.current = null; hostBridge.endWindowPeek() }
    }
    if (immediate) { clearTimers(peekEndTimerRef); endNow(); return }
    clearTimers(peekEndTimerRef)
    peekEndTimerRef.current = window.setTimeout(() => { peekEndTimerRef.current = null; endNow() }, 95)
  }, [])

  const handlePeekWindow = useCallback((win: AppWindowInfo) => {
    clearTimers(peekEndTimerRef, peekStartTimerRef)
    if (activePeekHwndRef.current !== null) {
      if (activePeekHwndRef.current !== win.hwnd) { activePeekHwndRef.current = win.hwnd; hostBridge.peekWindow(win.hwnd) }
      return
    }
    peekStartTimerRef.current = window.setTimeout(() => {
      peekStartTimerRef.current = null
      if (!windowPreviewOpenRef.current) return
      activePeekHwndRef.current = win.hwnd
      hostBridge.peekWindow(win.hwnd)
    }, 140)
  }, [])

  const cancelPreviewTimers = useCallback(() => clearTimers(previewOpenTimerRef, previewCloseTimerRef), [])

  const scheduleHideWindowPreview = useCallback(() => {
    clearTimers(previewOpenTimerRef, previewCloseTimerRef)
    previewCloseTimerRef.current = window.setTimeout(() => {
      previewCloseTimerRef.current = null
      previewReqSeqRef.current += 1
      handleEndWindowPeek(true)
      setWindowPreview(null)
    }, 340)
  }, [handleEndWindowPeek])

  const triggerHoverPreview = useCallback((
    header: WindowPreviewHeader | null, centerX: number, minWindows: number, firstDelay: number
  ) => {
    const st = latestRef.current
    if (!header || st.overlay || st.contextMenu) { scheduleHideWindowPreview(); return }
    cancelPreviewTimers()
    previewOpenTimerRef.current = window.setTimeout(async () => {
      previewOpenTimerRef.current = null
      const seq = ++previewReqSeqRef.current
      const cached = previewWindowsCacheRef.current.get(header.id)
      setWindowPreview((prev) =>
        prev?.entry.id === header.id
          ? { ...prev, entry: header, anchorX: centerX }
          : { entry: header, anchorX: centerX, windows: cached ?? [], loading: !cached }
      )
      const res = await hostBridge.listAppWindows(header.path, header.appKey)
      if (seq !== previewReqSeqRef.current) return
      const list = res.windows ?? []
      if (list.length < minWindows) { previewWindowsCacheRef.current.delete(header.id); setWindowPreview(null); return }
      previewWindowsCacheRef.current.set(header.id, list)
      setWindowPreview({ entry: header, anchorX: centerX, windows: list, loading: false })
    }, windowPreviewOpenRef.current ? 45 : firstDelay)
  }, [cancelPreviewTimers, scheduleHideWindowPreview])

  const handleAppHoverPreview = useCallback(
    (entry: DockEntry | null, centerX: number, runningCount: number) =>
      triggerHoverPreview(entry && runningCount >= 2 ? entry : null, centerX, 2, 110),
    [triggerHoverPreview]
  )

  const handleRecentAppHoverPreview = useCallback(
    (app: RecentRunningApp | null, centerX: number) =>
      triggerHoverPreview(
        app ? { id: `recent-${app.appKey}`, name: app.name, iconUrl: app.iconUrl, path: app.exePath, appKey: app.appKey, isRecent: true } : null,
        centerX, 1, 95
      ),
    [triggerHoverPreview]
  )

  const handleDockItemClick = useCallback(async (entry: DockEntry, restingCenterX: number, shiftKey: boolean) => {
    clearTimers(autoHideDismissTimerRef, replayTimerRef)
    cancelPreviewTimers()
    setContextMenu(null); setRenameModal(null); setWindowPreview(null)
    const curOverlay = latestRef.current.overlay

    if (entry.type === 'group' || entry.type === 'folder') {
      if (curOverlay?.kind === 'group' && curOverlay.groupId === entry.id) {
        groupSwitchTokenRef.current += 1
        setOverlay(null)
      } else {
        const token = ++groupSwitchTokenRef.current
        await maybeRefreshLiveBackdrop()
        if (groupSwitchTokenRef.current !== token) return
        updateAnchorForGroup(entry.id, restingCenterX)
        setOverlay({ kind: 'group', groupId: entry.id })
        if (entry.type === 'folder') refreshLiveFolder(entry)
      }
    } else if (entry.type === 'search') {
      if (entry.path) { setOverlay(null); return await handleLaunch(entry.name || '搜索', entry.path, shiftKey, 230) }
      if (curOverlay?.kind !== 'search') { await maybeRefreshLiveBackdrop(); setOverlay({ kind: 'search' }) }
      else setOverlay(null)
    } else if (entry.type === 'app') {
      if (curOverlay?.kind === 'group') setOverlay(null)
      return await handleLaunch(entry.name, entry.path, shiftKey, 230)
    }
  }, [cancelPreviewTimers, handleLaunch, maybeRefreshLiveBackdrop, refreshLiveFolder, updateAnchorForGroup])

  const handleRecentAppClick = useCallback(async (app: RecentRunningApp, _x: number, shiftKey: boolean) => {
    clearTimers(autoHideDismissTimerRef)
    cancelPreviewTimers()
    setContextMenu(null); setRenameModal(null); setWindowPreview(null)
    if (latestRef.current.overlay?.kind === 'group') setOverlay(null)
    if (shiftKey && app.exePath) return await handleLaunch(app.name, app.exePath, true, 230)
    const res = await hostBridge.activateAppByKey(app.appKey)
    if (res.ok && latestRef.current.config?.settings.autoHide) scheduleDismissAutoHideDock(230)
    if (res.action === 'activated' || res.action === 'minimized') return res.action
  }, [cancelPreviewTimers, handleLaunch, scheduleDismissAutoHideDock])

  const restoreHiddenRecentApps = useCallback(() => {
    setSessionHiddenApps({}); showToast('已恢复全部本次隐藏的最近程序')
  }, [showToast])

  const isLightNow = () => {
    const st = latestRef.current
    return st.config ? resolveColorMode(st.config.settings.colorMode, st.systemLight) === 'light' : false
  }

  const handleRecentAppContextMenu = useCallback((e: React.MouseEvent, app: RecentRunningApp) => {
    const light = isLightNow()
    cancelPreviewTimers(); setWindowPreview(null)
    const key = app.appKey.toLowerCase()
    const items: ContextMenuItem[] = [
      {
        label: '本次运行中隐藏此程序', icon: mIcon(EyeOff, 'amber', light),
        onClick: () => {
          setSessionHiddenApps((prev) => ({ ...prev, [key]: { name: app.name, missingTicks: 0 } }))
          setWindowPreview(null)
          showToast(`已临时隐藏「${app.name}」，关闭重开后自动恢复`)
        },
      },
      ...(app.exePath ? [
        { label: '固定到左侧主栏', icon: mIcon(Pin, 'sky', light), dividerBefore: true, onClick: () => appendItemsToTarget(null, [{ id: `app_${Date.now().toString(36)}`, name: app.name, path: app.exePath, iconUrl: app.iconUrl }]) },
        { label: '打开新窗口', icon: mIcon(Plus, 'emerald', light), onClick: () => handleLaunch(app.name, app.exePath, true, 160) },
        { label: '打开所在文件夹', icon: mIcon(FolderOpen, 'slate', light), onClick: () => hostBridge.openLocation(app.exePath) },
      ] : []),
      ...(hiddenRecentEntries.length > 0 ? [{ label: `恢复已隐藏的最近程序（${hiddenRecentEntries.length}）`, icon: mIcon(RotateCcw, 'emerald', light), dividerBefore: true, onClick: restoreHiddenRecentApps }] : []),
      { label: app.windowCount > 1 ? `关闭全部窗口（${app.windowCount}）` : '关闭窗口', icon: mIcon(XCircle, null, light), danger: true, dividerBefore: true, onClick: () => hostBridge.closeAppWindows(app.appKey) },
    ]
    setContextMenu({ x: e.clientX, y: e.clientY, items })
  }, [appendItemsToTarget, cancelPreviewTimers, handleLaunch, hiddenRecentEntries.length, restoreHiddenRecentApps, showToast])

  const handleDividerContextMenu = useCallback((e: React.MouseEvent) => {
    const light = isLightNow()
    const items: ContextMenuItem[] = [
      ...(hiddenRecentEntries.length > 0 ? [
        { label: `恢复全部已隐藏程序（${hiddenRecentEntries.length}）`, icon: mIcon(RotateCcw, 'emerald', light), onClick: restoreHiddenRecentApps },
        ...hiddenRecentEntries.slice(0, 8).map(([key, info], idx) => ({
          label: `恢复「${info.name}」`, icon: mIcon(RefreshCw, 'sky', light, 'w-3.5 h-3.5'), dividerBefore: idx === 0,
          onClick: () => {
            setSessionHiddenApps((prev) => { const next = { ...prev }; delete next[key]; return next })
            showToast(`已恢复显示「${info.name}」`)
          },
        })),
      ] : []),
      {
        label: '隐藏右侧「最近打开」板块', icon: mIcon(EyeOff, 'slate', light), dividerBefore: hiddenRecentEntries.length > 0,
        onClick: () => {
          persistConfig((prev) => ({ ...prev, settings: { ...prev.settings, showRecentApps: false } }))
          showToast('已关闭右侧最近打开板块，可在设置中随时重新开启')
        },
      },
    ]
    setContextMenu({ x: e.clientX, y: e.clientY, items })
  }, [hiddenRecentEntries, persistConfig, restoreHiddenRecentApps, showToast])

  const handleAddGroup = useCallback(() => {
    const id = `grp_${Date.now().toString(36)}`
    const count = (latestRef.current.config?.items.filter((i) => i.type === 'group').length ?? 0) + 1
    const colors: GroupColor[] = ['amber', 'sky', 'violet', 'emerald', 'rose', 'silver']
    patchItems((items) => insertBeforeSearch(items, [{ id, type: 'group', name: `新分组 ${count}`, path: '', iconUrl: '', groupColor: colors[(count - 1) % colors.length], children: [] }]))
    setRenameModal(null)
    window.setTimeout(() => { updateAnchorForGroup(id); setOverlay({ kind: 'group', groupId: id }) }, 65)
    showToast(`已新建「新分组 ${count}」`)
  }, [patchItems, showToast, updateAnchorForGroup])

  const handleDockReorder = useCallback((activeId: string, overId: string) => {
    patchItems((items) => {
      const oldIdx = items.findIndex((i) => i.id === activeId), newIdx = items.findIndex((i) => i.id === overId)
      return oldIdx < 0 || newIdx < 0 ? items : arrayMove(items, oldIdx, newIdx)
    })
  }, [patchItems])

  const handleAddLiveFolder = useCallback((folderPath: string, folderName: string) => {
    const normalized = folderPath.trim()
    if (!normalized) return
    if (latestRef.current.config?.items.some((i) => i.type === 'folder' && i.path.toLowerCase() === normalized.toLowerCase())) {
      showToast(`「${folderName}」已挂接在 Dock 上`); return
    }
    const newFolder: DockEntry = { id: `fld-${Date.now().toString(36)}`, type: 'folder', name: folderName, path: normalized, iconUrl: '', groupColor: 'sky', folderSort: 'modified', children: [] }
    patchItems((items) => insertBeforeSearch(items, [newFolder]))
    showToast(`已挂接实时目录「${folderName}」`)
    window.setTimeout(() => refreshLiveFolder(newFolder), 60)
  }, [patchItems, refreshLiveFolder, showToast])

  const handleAddSpacer = useCallback(() => {
    patchItems((items) => insertBeforeSearch(items, [{ id: `spc-${Date.now().toString(36)}`, type: 'spacer', name: '分隔线', path: '', iconUrl: '' }]))
    showToast('已插入玻璃分隔线（可拖动排序）')
  }, [patchItems, showToast])

  const handlePickCustomIconForEntry = useCallback(async (entryId: string) => {
    const res = await hostBridge.pickCustomIcon()
    if (!res.iconUrl) return
    patchEntry(entryId, { iconUrl: res.iconUrl, customIcon: true })
    showToast('自定义图标已生效')
  }, [patchEntry, showToast])

  const handleRestoreDefaultIconForEntry = useCallback(async (entry: DockEntry) => {
    const iconUrl = entry.type === 'app' && entry.path ? (await hostBridge.refreshIcon(entry.path)).iconUrl || '' : ''
    patchEntry(entry.id, { iconUrl, customIcon: false })
    showToast('已恢复默认图标')
  }, [patchEntry, showToast])

  const handleToggleSettings = useCallback(async () => {
    const wasOpen = latestRef.current.overlay?.kind === 'settings'
    setRenameModal(null)
    if (!wasOpen) { await maybeRefreshLiveBackdrop(); setOverlay({ kind: 'settings' }) }
    else setOverlay(null)
  }, [maybeRefreshLiveBackdrop])

  const handleUpdateSettings = async (patch: Partial<DockSettings>) => {
    const isSliderOnly = Object.keys(patch).every((k) => SLIDER_SETTING_KEYS.has(k))
    persistConfig((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }), isSliderOnly ? 220 : 0)
    if (patch.performanceMode) {
      setPerformanceState((prev) => ({
        ...prev,
        tier: patch.performanceMode === 'high' ? 'normal' : patch.performanceMode === 'eco' ? 'minimal' : prev.tier,
      }))
    }
    if (patch.backdropMode) await applyBackdropResult(await hostBridge.refreshBackdrop(patch.backdropMode, patch.backdropMode === 'live'))
  }

  const handleResetDockPosition = useCallback(() => {
    const cur = latestRef.current.config?.settings
    if (!cur || ((cur.dockOffsetX ?? 0) === 0 && cur.bottomMargin === 12)) return
    persistConfig((prev) => ({ ...prev, settings: { ...prev.settings, dockOffsetX: 0, bottomMargin: 12 } }))
    showToast('Dock 已重置到屏幕底部居中')
  }, [persistConfig, showToast])

  const handleStartDockDrag = useCallback((e: React.PointerEvent) => {
    const cfg = latestRef.current.config
    if (!cfg || cfg.settings.dockLocked) return
    const startX = e.clientX, startY = e.clientY
    const startOffsetX = cfg.settings.dockOffsetX ?? 0, startBottom = cfg.settings.bottomMargin ?? 12
    const maxOffset = Math.max(60, Math.floor((window.innerWidth - (dockRef.current?.offsetWidth ?? 360)) / 2) - 12)
    let dragging = false, latestX = startOffsetX, latestBottom = startBottom

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY
      if (!dragging) { if (Math.hypot(dx, dy) < 5) return; dragging = true; closeAllOverlays() }
      let nextX = Math.max(-maxOffset, Math.min(maxOffset, Math.round(startOffsetX + dx)))
      const snappedCenter = Math.abs(nextX) <= 16
      if (snappedCenter) nextX = 0
      latestX = nextX
      latestBottom = Math.max(0, Math.min(280, Math.round(startBottom - dy)))
      setDockDragPos({ offsetX: latestX, bottomMargin: latestBottom, snappedCenter })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp)
      if (!dragging) return
      setDockDragPos(null)
      persistConfig((prev) => ({ ...prev, settings: { ...prev.settings, dockOffsetX: latestX, bottomMargin: latestBottom } }))
      requestAnimationFrame(() => pushInteractiveRectsNow())
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp)
  }, [closeAllOverlays, persistConfig, pushInteractiveRectsNow])

  const openScanImportFor = useCallback(async (targetGroupId: string | null) => {
    await maybeRefreshLiveBackdrop()
    setRenameModal(null)
    setOverlay({ kind: 'scan', targetGroupId })
  }, [maybeRefreshLiveBackdrop])

  const handleDockContextMenu = useCallback((e: React.MouseEvent) => {
    const st = latestRef.current, light = isLightNow()
    const locked = Boolean(st.config?.settings.dockLocked)
    const movedPos = (st.config?.settings.dockOffsetX ?? 0) !== 0 || (st.config?.settings.bottomMargin ?? 12) !== 12
    setContextMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: '新建虚拟分组', icon: mIcon(FolderPlus, 'amber', light), onClick: handleAddGroup },
        { label: '挂接本地实时目录...', icon: mIcon(FolderOpen, 'sky', light), onClick: async () => { const r = await hostBridge.pickFolder(); if (r.items?.[0]) handleAddLiveFolder(r.items[0].path, r.items[0].name) } },
        ...(knownFolders?.downloads ? [{ label: '一键挂接「下载」目录堆栈', icon: mIcon(Download, 'emerald', light), onClick: () => handleAddLiveFolder(knownFolders.downloads, '下载') }] : []),
        { label: '插入玻璃分隔线', icon: mIcon(Minus, 'slate', light), dividerBefore: true, onClick: handleAddSpacer },
        { label: '添加程序到 Dock', icon: mIcon(FilePlus2, 'sky', light), onClick: async () => appendItemsToTarget(null, (await hostBridge.pickFiles()).items) },
        { label: '批量扫描快捷方式', icon: mIcon(Sparkles, 'violet', light), onClick: () => openScanImportFor(null) },
        {
          label: locked ? '解锁 Dock 拖动移动' : '锁定 Dock 位置（防误拖）',
          icon: mIcon(locked ? Unlock : Lock, locked ? 'emerald' : 'amber', light), dividerBefore: true,
          onClick: () => { handleUpdateSettings({ dockLocked: !locked }); showToast(!locked ? '已锁定 Dock 位置' : '已解锁：按住 Dock 空白处即可自由拖动') },
        },
        ...(movedPos ? [{ label: '重置 Dock 到屏幕居中', icon: mIcon(Move, 'sky', light), onClick: handleResetDockPosition }] : []),
        { label: recycleBin.itemCount > 0 ? `打开回收站（${recycleBin.itemCount} 项）` : '打开回收站', icon: mIcon(ExternalLink, 'sky', light), dividerBefore: true, onClick: () => hostBridge.openRecycleBin() },
        ...(recycleBin.itemCount > 0 ? [{
          label: `清空回收站（${recycleBin.itemCount} 项）`, icon: mIcon(Trash2, null, light), danger: true,
          onClick: () => setContextMenu({
            x: e.clientX, y: e.clientY,
            items: [
              { label: `确认永久清空 ${recycleBin.itemCount} 项`, icon: mIcon(Trash2, null, light), danger: true, onClick: async () => { if ((await hostBridge.emptyRecycleBin()).ok) showToast('回收站已清空') } },
              { label: '取消', icon: mIcon(RotateCcw, null, light), onClick: () => setContextMenu(null) },
            ],
          }),
        }] : []),
        ...(hiddenRecentEntries.length > 0 ? [{ label: `恢复已隐藏的最近程序（${hiddenRecentEntries.length}）`, icon: mIcon(RotateCcw, 'emerald', light), dividerBefore: true, onClick: restoreHiddenRecentApps }] : []),
        { label: '材质、动效与设置', icon: mIcon(SlidersHorizontal, null, light), dividerBefore: true, onClick: handleToggleSettings },
      ],
    })
  }, [appendItemsToTarget, handleAddGroup, handleAddLiveFolder, handleAddSpacer, handleResetDockPosition, handleToggleSettings, hiddenRecentEntries.length, knownFolders, openScanImportFor, recycleBin.itemCount, restoreHiddenRecentApps, showToast])

  const handleItemContextMenu = useCallback((e: React.MouseEvent, entry: DockEntry) => {
    if (entry.type === 'search') { handleDockContextMenu(e); return }
    const light = isLightNow()
    const groups = latestRef.current.config?.items.filter((i) => i.type === 'group') ?? []
    const commonRenameAndIcon = (renameLabel: string, restoreLabel: string): ContextMenuItem[] => [
      { label: renameLabel, icon: mIcon(Pencil, null, light), onClick: () => { setRenameDraft(entry.name); setRenameModal({ scope: 'dock', entryId: entry.id, currentName: entry.name }) } },
      { label: '更换自定义图标', icon: mIcon(ImagePlus, 'sky', light), onClick: () => handlePickCustomIconForEntry(entry.id) },
      ...(entry.customIcon ? [{ label: restoreLabel, icon: mIcon(RotateCcw, null, light), onClick: () => handleRestoreDefaultIconForEntry(entry) }] : []),
    ]

    const menuItems: ContextMenuItem[] = []
    if (entry.type === 'app') {
      menuItems.push(
        { label: '打开', icon: mIcon(ExternalLink, 'sky', light), onClick: () => handleLaunch(entry.name, entry.path) },
        { label: '打开文件所在位置', icon: mIcon(FolderOpen, 'amber', light), onClick: () => hostBridge.openLocation(entry.path) },
        ...commonRenameAndIcon('重命名', '恢复默认图标'),
        { label: '刷新高清图标', icon: mIcon(RefreshCw, 'emerald', light), onClick: async () => { const r = await hostBridge.refreshIcon(entry.path); if (r.iconUrl) { patchEntry(entry.id, { iconUrl: r.iconUrl }); showToast('高清图标已刷新') } } },
        ...groups.slice(0, 4).map((target, idx) => ({
          label: `移入「${target.name}」`, icon: mIcon(ArrowRightLeft, 'violet', light), dividerBefore: idx === 0,
          onClick: () => {
            const moved: DockAppItem = { id: entry.id, name: entry.name, path: entry.path, iconUrl: entry.iconUrl }
            patchItems((items) => items.filter((i) => i.id !== entry.id).map((i) => (i.id === target.id ? { ...i, children: [...(i.children ?? []), moved] } : i)))
            showToast(`已移入「${target.name}」`)
          },
        })),
        { label: '从 Dock 移除', icon: mIcon(Trash2, null, light), danger: true, dividerBefore: true, onClick: () => { removeEntry(entry.id); showToast(`已移除「${entry.name}」`) } },
      )
    } else if (entry.type === 'group' || entry.type === 'folder') {
      const isGrp = entry.type === 'group'
      menuItems.push(
        {
          label: isGrp ? '打开此分组' : '展开目录堆栈', icon: mIcon(FolderOpen, isGrp ? 'amber' : 'sky', light),
          onClick: async () => { await maybeRefreshLiveBackdrop(); updateAnchorForGroup(entry.id); setOverlay({ kind: 'group', groupId: entry.id }); if (!isGrp) refreshLiveFolder(entry) },
        },
        isGrp
          ? { label: '向分组添加程序', icon: mIcon(FilePlus2, 'sky', light), onClick: async () => appendItemsToTarget(entry.id, (await hostBridge.pickFiles()).items) }
          : { label: '在资源管理器中打开', icon: mIcon(ExternalLink, 'emerald', light), onClick: () => hostBridge.openLocation(entry.path) },
        ...commonRenameAndIcon(isGrp ? '重命名分组' : '重命名', '恢复默认文件夹图标'),
        {
          label: isGrp ? '删除分组' : '从 Dock 移除', icon: mIcon(Trash2, null, light), danger: true, dividerBefore: true,
          onClick: () => {
            if (latestRef.current.overlay?.kind === 'group' && latestRef.current.overlay.groupId === entry.id) setOverlay(null)
            removeEntry(entry.id)
            showToast(isGrp ? `已删除分组「${entry.name}」` : `已移除目录「${entry.name}」`)
          },
        },
      )
    } else if (entry.type === 'spacer') {
      menuItems.push(
        { label: '再插入一条玻璃分隔线', icon: mIcon(Minus, null, light), onClick: handleAddSpacer },
        { label: '移除此分隔线', icon: mIcon(Trash2, null, light), danger: true, dividerBefore: true, onClick: () => { removeEntry(entry.id); showToast('已移除分隔线') } },
      )
    }

    menuItems.push(
      { label: '新建虚拟分组', icon: mIcon(FolderPlus, 'amber', light), dividerBefore: true, onClick: handleAddGroup },
      { label: '材质、动效与设置', icon: mIcon(SlidersHorizontal, null, light), onClick: handleToggleSettings },
    )
    setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems })
  }, [appendItemsToTarget, handleAddGroup, handleAddSpacer, handleDockContextMenu, handleLaunch, handlePickCustomIconForEntry, handleRestoreDefaultIconForEntry, handleToggleSettings, maybeRefreshLiveBackdrop, patchEntry, patchItems, refreshLiveFolder, removeEntry, showToast, updateAnchorForGroup])

  const handleGroupAppContextMenu = (e: React.MouseEvent, groupId: string, app: DockAppItem) => {
    const light = isLightNow()
    const parentEntry = config?.items.find((i) => i.id === groupId)
    if (parentEntry?.type === 'folder') {
      setContextMenu({
        x: e.clientX, y: e.clientY,
        items: [
          { label: '打开', icon: mIcon(ExternalLink, 'sky', light), onClick: () => handleLaunch(app.name, app.path) },
          { label: '在资源管理器中定位', icon: mIcon(FolderOpen, 'amber', light), onClick: () => hostBridge.openLocation(app.path) },
          { label: '固定到 Dock 主栏', icon: mIcon(ArrowDownToLine, 'emerald', light), dividerBefore: true, onClick: () => appendItemsToTarget(null, [app]) },
        ],
      })
      return
    }
    const otherGroups = config?.items.filter((i) => i.type === 'group' && i.id !== groupId) ?? []
    setContextMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: '打开', icon: mIcon(ExternalLink, 'sky', light), onClick: () => handleLaunch(app.name, app.path) },
        { label: '打开文件所在位置', icon: mIcon(FolderOpen, 'amber', light), onClick: () => hostBridge.openLocation(app.path) },
        { label: '重命名', icon: mIcon(Pencil, null, light), onClick: () => { setRenameDraft(app.name); setRenameModal({ scope: 'group-app', entryId: groupId, appId: app.id, currentName: app.name }) } },
        { label: '刷新高清图标', icon: mIcon(RefreshCw, 'emerald', light), onClick: async () => { const r = await hostBridge.refreshIcon(app.path); if (r.iconUrl) { patchGroupChildren(groupId, (cs) => cs.map((c) => (c.id === app.id ? { ...c, iconUrl: r.iconUrl } : c))); showToast('高清图标已刷新') } } },
        {
          label: '移动到 Dock 主栏', icon: mIcon(ArrowDownToLine, 'sky', light), dividerBefore: true,
          onClick: () => {
            patchItems((items) => insertBeforeSearch(
              items.map((item) => (item.id === groupId ? { ...item, children: (item.children ?? []).filter((c) => c.id !== app.id) } : item)),
              [{ id: app.id, type: 'app', name: app.name, path: app.path, iconUrl: app.iconUrl }]
            ))
            showToast(`已将「${app.name}」移到 Dock`)
          },
        },
        ...otherGroups.slice(0, 3).map((targetGrp) => ({
          label: `移动到「${targetGrp.name}」`, icon: mIcon(ArrowRightLeft, 'violet', light),
          onClick: () => {
            patchItems((items) => items.map((item) =>
              item.id === groupId ? { ...item, children: (item.children ?? []).filter((c) => c.id !== app.id) }
              : item.id === targetGrp.id ? { ...item, children: [...(item.children ?? []), app] } : item
            ))
            showToast(`已移动到「${targetGrp.name}」`)
          },
        })),
        { label: '从分组移除', icon: mIcon(Trash2, null, light), danger: true, dividerBefore: true, onClick: () => { patchGroupChildren(groupId, (cs) => cs.filter((c) => c.id !== app.id)); showToast(`已移除「${app.name}」`) } },
      ],
    })
  }

  const handleGroupSurfaceContextMenu = (e: React.MouseEvent, group: DockEntry) => {
    const light = isLightNow()
    if (group.type === 'folder') {
      const nextSort = (group.folderSort ?? 'modified') === 'modified' ? 'name' : 'modified'
      setContextMenu({
        x: e.clientX, y: e.clientY,
        items: [
          { label: '在资源管理器中打开', icon: mIcon(ExternalLink, 'emerald', light), onClick: () => hostBridge.openLocation(group.path) },
          { label: '刷新目录内容', icon: mIcon(RefreshCw, 'sky', light), onClick: () => refreshLiveFolder(group) },
          { label: nextSort === 'name' ? '切换为按名称排序' : '切换为按最新修改排序', icon: mIcon(SlidersHorizontal, 'amber', light), onClick: () => { patchEntry(group.id, { folderSort: nextSort }); refreshLiveFolder({ ...group, folderSort: nextSort }, nextSort) } },
        ],
      })
      return
    }
    setContextMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: '添加程序 / 文件', icon: mIcon(FilePlus2, 'sky', light), onClick: async () => appendItemsToTarget(group.id, (await hostBridge.pickFiles()).items) },
        { label: '添加文件夹', icon: mIcon(FolderOpen, 'amber', light), onClick: async () => appendItemsToTarget(group.id, (await hostBridge.pickFolder()).items) },
        { label: '扫描快捷方式导入', icon: mIcon(Sparkles, 'violet', light), onClick: () => openScanImportFor(group.id) },
      ],
    })
  }

  const commitRenameModal = () => {
    if (!renameModal) return
    const trimmed = renameDraft.trim()
    if (trimmed) {
      if (renameModal.scope === 'dock') patchEntry(renameModal.entryId, { name: trimmed })
      else patchGroupChildren(renameModal.entryId, (cs) => cs.map((c) => (c.id === renameModal.appId ? { ...c, name: trimmed } : c)))
    }
    setRenameModal(null)
  }

  const scanTargetGroupId = overlay?.kind === 'scan' ? overlay.targetGroupId : undefined
  const existingPathsForScan = useMemo(() => {
    const set = new Set<string>()
    if (!config || scanTargetGroupId === undefined) return set
    if (scanTargetGroupId === null) config.items.filter((i) => i.type === 'app').forEach((i) => set.add(i.path.toLowerCase()))
    else (config.items.find((i) => i.id === scanTargetGroupId)?.children ?? []).forEach((c) => set.add(c.path.toLowerCase()))
    return set
  }, [config, scanTargetGroupId])

  const resolvedMode = config ? resolveColorMode(config.settings.colorMode, systemLight) : 'dark'
  const performanceTier: PerformanceTier = !config ? 'normal'
    : config.settings.performanceMode === 'high' ? 'normal'
    : config.settings.performanceMode === 'eco' ? 'minimal'
    : jankMinimal ? 'minimal' : performanceState.tier

  const glass = useMemo<GlassSurfaceConfig | null>(() => {
    if (!config) return null
    const s = config.settings
    return {
      material: s.material, resolvedMode, backdropUrl, backdropMode: s.backdropMode, viewport,
      glassOpacity: s.glassOpacity, blurStrength: s.blurStrength, refractionStrength: s.refractionStrength,
      dispersionStrength: s.dispersionStrength, specularIntensity: s.specularIntensity,
      saturationBoost: s.saturationBoost, cornerStyle: s.cornerStyle, motionFeel: s.motionFeel, performanceTier,
    }
  }, [config, resolvedMode, backdropUrl, viewport, performanceTier])

  if (!config || !glass) return null

  const { settings } = config
  const feel = getMotionFeel(settings.motionFeel)
  const isLight = resolvedMode === 'light'
  const tone = uiTone(isLight)
  const degraded = performanceTier !== 'normal'
  const activeGroup = activeGroupId ? config.items.find((i) => i.id === activeGroupId && (i.type === 'group' || i.type === 'folder')) ?? null : null
  const scanTargetGroup = typeof scanTargetGroupId === 'string' ? config.items.find((i) => i.id === scanTargetGroupId) : null
  const liveBottomMargin = dockDragPos ? dockDragPos.bottomMargin : settings.bottomMargin
  const liveDockOffsetX = dockDragPos ? dockDragPos.offsetX : (settings.dockOffsetX ?? 0)
  const glassLayoutKey = `${liveBottomMargin}-${liveDockOffsetX}-${settings.iconSize}-${settings.dockStyle}-${settings.shelfLength}-${settings.shelfDepth}-${settings.shelfThickness}-${settings.shelfTilt}-${settings.shelfTaper ?? 50}-${isDockHidden ? 1 : 0}-${recentAppsLayoutSig}-${performanceTier}`

  return (
    <MotionConfig reducedMotion={performanceTier === 'minimal' ? 'always' : 'user'}>
      <div className="relative w-full h-full flex flex-col items-center justify-end bg-transparent" style={{ paddingBottom: `${liveBottomMargin}px` }}>
        {backdropUrl && !backdropUrl.startsWith('https://glassdock.live/') && (
          <img src={backdropUrl} alt="" aria-hidden="true" decoding="sync"
            style={{ position: 'fixed', width: 1, height: 1, opacity: 0.001, pointerEvents: 'none', zIndex: -1 }} />
        )}

        <AnimatePresence>
          {dockDragPos && (
            <motion.div initial={{ opacity: 0, y: 6, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: 0.95 }} transition={{ duration: 0.12 }}
              style={{ bottom: liveBottomMargin + settings.iconSize + 44 }}
              className={`pointer-events-none fixed z-50 px-3.5 py-1 rounded-full text-[11.5px] font-medium shadow-xl border ${
                dockDragPos.snappedCenter ? 'bg-sky-500/92 border-sky-300/60 text-white' : isLight ? 'bg-white/95 border-slate-900/12 text-slate-800' : 'bg-slate-900/94 border-white/20 text-white/95'
              }`}>
              {dockDragPos.snappedCenter ? `已磁吸居中 · 离底 ${dockDragPos.bottomMargin}px` : `水平 ${dockDragPos.offsetX > 0 ? `+${dockDragPos.offsetX}` : dockDragPos.offsetX}px · 离底 ${dockDragPos.bottomMargin}px`}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {toastText && (
            <motion.div initial={{ opacity: 0, y: 10, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1, transition: degraded ? { duration: 0.08 } : { type: 'spring', ...feel.pointerSpring } }}
              exit={{ opacity: 0, y: -6, scale: 0.95, transition: feel.fastExit }} style={{ willChange: 'transform, opacity' }}
              className={`pointer-events-none fixed top-6 z-50 px-4 py-1.5 rounded-full text-[12px] font-medium shadow-xl border ${
                isLight ? 'bg-white/95 border-slate-900/12 text-slate-800' : 'bg-slate-900/94 border-white/20 text-white/95'
              }`}>
              {toastText}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mb-3 flex flex-col items-center justify-end w-full pointer-events-none">
          <AnimatePresence mode="wait" onExitComplete={pushInteractiveRectsNow}>
            {overlay?.kind === 'group' && activeGroup && (
              <GroupDrawer
                key={`overlay-group-drawer-${activeGroup.id}`}
                group={activeGroup} anchorCenterX={anchorCenterX} dockIconSize={settings.iconSize} dockBottomMargin={liveBottomMargin}
                glass={glass} glassElasticity={settings.glassElasticity ?? 0.12} drawerAnimation={settings.drawerAnimation}
                folderIconAnimation={settings.folderIconAnimation ?? 'flap-3d'} drawerRef={drawerRef} addMenuRef={addMenuRef}
                layoutKey={glassLayoutKey} onSyncRects={schedulePushRects}
                onClose={() => { clearTimers(replayTimerRef); setOverlay(null) }}
                onLaunchApp={(app) => handleLaunch(app.name, app.path)}
                onSelectDrawerAnimation={(anim, replay) => {
                  handleUpdateSettings({ drawerAnimation: anim })
                  const gid = latestRef.current.overlay?.kind === 'group' ? latestRef.current.overlay.groupId : null
                  if (replay && gid) {
                    clearTimers(replayTimerRef)
                    setOverlay(null)
                    replayTimerRef.current = window.setTimeout(() => { replayTimerRef.current = null; updateAnchorForGroup(gid); setOverlay({ kind: 'group', groupId: gid }) }, 240)
                  }
                }}
                onSelectFolderIconAnimation={(anim) => handleUpdateSettings({ folderIconAnimation: anim })}
                onRenameGroup={(id, name) => patchEntry(id, { name })}
                onChangeGroupColor={(id, groupColor) => patchEntry(id, { groupColor })}
                onReorderApps={(groupId, activeId, overId) => patchGroupChildren(groupId, (cs) => {
                  const o = cs.findIndex((c) => c.id === activeId), n = cs.findIndex((c) => c.id === overId)
                  return o < 0 || n < 0 ? cs : arrayMove(cs, o, n)
                })}
                onAppContextMenu={handleGroupAppContextMenu}
                onSurfaceContextMenu={handleGroupSurfaceContextMenu}
                onDropFiles={(files, gid) => hostBridge.dropFiles(files, gid)}
                liveFolderItems={activeGroup.type === 'folder' ? liveFolderCache[activeGroup.id]?.items : undefined}
                liveFolderLoading={liveFolderLoadingId === activeGroup.id}
              />
            )}

            {overlay?.kind === 'search' && (
              <SearchOverlay
                key="overlay-search" items={config.items} glass={glass} layoutKey={glassLayoutKey}
                onBoundsChange={schedulePushRects} overlayRef={searchRef}
                onLaunch={(app) => handleLaunch(app.name, app.path)}
                onRunCommand={async (cmd) => {
                  if (cmd === 'openSettings') { await maybeRefreshLiveBackdrop(); setOverlay({ kind: 'settings' }); return }
                  const res = await hostBridge.runSystemCommand(cmd as SystemCommandId)
                  if (res.ok) { if (cmd === 'emptyRecycleBin') showToast('回收站已清空'); else if (cmd === 'shutdown') showToast('系统将在 5 秒后安全关机') }
                  else showToast('指令执行失败，请检查系统权限')
                }}
                onCopyResult={(val) => { navigator.clipboard?.writeText(val).catch(() => {}); showToast(`已复制计算结果：${val}`) }}
                onClose={() => setOverlay(null)}
              />
            )}

            {overlay?.kind === 'settings' && (
              <Suspense key="overlay-settings" fallback={null}>
                <SettingsOverlay
                  settings={settings} glass={glass} performanceState={performanceState} autoStart={autoStart}
                  hotkeyRegistered={hotkeyRegistered} layoutKey={glassLayoutKey} onBoundsChange={schedulePushRects}
                  overlayRef={settingsRef} onUpdateSettings={handleUpdateSettings}
                  onPreviewDrawerAnimation={() => {
                    const first = config.items.find((i) => i.type === 'group' || i.type === 'folder')
                    if (!first) { showToast('先新建一个分组即可试看展开动效'); return }
                    updateAnchorForGroup(first.id); setOverlay({ kind: 'group', groupId: first.id })
                    if (first.type === 'folder') refreshLiveFolder(first)
                  }}
                  onResetAppearance={() => {
                    const resetPatch: Partial<DockSettings> = {}
                    APPEARANCE_RESET_KEYS.forEach((k) => { (resetPatch as any)[k] = DEFAULT_SETTINGS[k] })
                    handleUpdateSettings(resetPatch)
                    showToast('已恢复默认液态玻璃与 3D 台面外观')
                  }}
                  onToggleAutoStart={async (enabled) => { const r = await hostBridge.setAutoStart(enabled); setAutoStart(r.enabled); showToast(r.enabled ? '已开启开机自启' : '已关闭开机自启') }}
                  onRefreshBackdrop={async () => { await applyBackdropResult(await hostBridge.refreshBackdrop(settings.backdropMode)); showToast('背景已刷新') }}
                  onOpenDataFolder={() => hostBridge.openDataFolder()}
                  onExitApp={() => hostBridge.exitApp()}
                  onClose={() => setOverlay(null)}
                />
              </Suspense>
            )}

            {overlay?.kind === 'scan' && (
              <Suspense key="overlay-scan" fallback={null}>
                <ScanImportOverlay
                  targetGroupId={overlay.targetGroupId} targetGroupName={scanTargetGroup?.name ?? 'Dock 主栏'}
                  existingPaths={existingPathsForScan} glass={glass} layoutKey={glassLayoutKey}
                  onBoundsChange={schedulePushRects} overlayRef={scanRef}
                  onImport={(targetId, items) => {
                    appendItemsToTarget(targetId, items)
                    if (targetId) window.setTimeout(() => { updateAnchorForGroup(targetId); setOverlay({ kind: 'group', groupId: targetId }) }, 80)
                  }}
                  onClose={() => setOverlay(null)}
                />
              </Suspense>
            )}

            {!overlay && windowPreview && (
              <WindowPreviewPopover
                key="overlay-window-preview" entry={windowPreview.entry} anchorCenterX={windowPreview.anchorX}
                windows={windowPreview.windows} loading={windowPreview.loading} glass={glass} layoutKey={glassLayoutKey}
                popoverRef={windowPreviewRef} onMouseEnter={cancelPreviewTimers} onMouseLeave={scheduleHideWindowPreview}
                onSyncRects={schedulePushRects} onPeekWindow={handlePeekWindow} onEndPeek={handleEndWindowPeek}
                onSelectWindow={async (win) => {
                  const isRecent = Boolean(windowPreview.entry.isRecent)
                  handleEndWindowPeek(true); setWindowPreview(null)
                  await hostBridge.activateWindow(win.hwnd, !isRecent)
                  if (latestRef.current.config?.settings.autoHide) scheduleDismissAutoHideDock(160)
                }}
                onMinimizeWindow={async (win) => {
                  handleEndWindowPeek(true); await hostBridge.minimizeWindow(win.hwnd)
                  setWindowPreview((prev) => prev ? { ...prev, windows: prev.windows.map((w) => (w.hwnd === win.hwnd ? { ...w, isMinimized: true, isForeground: false } : w)) } : null)
                }}
                onCloseWindow={async (win) => {
                  handleEndWindowPeek(true); await hostBridge.closeWindow(win.hwnd)
                  setWindowPreview((prev) => { if (!prev) return null; const rem = prev.windows.filter((w) => w.hwnd !== win.hwnd); return rem.length ? { ...prev, windows: rem } : null })
                }}
                onNewWindow={async () => { const target = windowPreview.entry; handleEndWindowPeek(true); setWindowPreview(null); await handleLaunch(target.name, target.path, true) }}
              />
            )}
          </AnimatePresence>
        </div>

        <motion.div
          onMouseEnter={() => {
            if (!settings.autoHide || isDockHidden || performance.now() < autoHideDismissLockUntilRef.current) return
            clearTimers(leaveHideTimerRef); setDockHovered(true)
          }}
          onMouseLeave={() => { if (settings.autoHide) leaveHideTimerRef.current = window.setTimeout(() => setDockHovered(false), 240) }}
          animate={{ y: isDockHidden ? 115 : 0, opacity: isDockHidden ? 0 : 1 }}
          transition={dockDragPos ? { duration: 0 } : degraded ? { duration: 0.1 } : isDockHidden ? feel.fastExit : { type: 'spring', ...feel.spring }}
          onAnimationComplete={() => { if (settings.autoHide) pushInteractiveRectsNow() }}
          style={{ position: 'relative', left: liveDockOffsetX, willChange: 'transform, opacity' }}
          className="pointer-events-auto"
        >
          <DockBar
            items={config.items} settings={settings} glass={glass} activeGroupId={activeGroupId}
            searchOpen={overlay?.kind === 'search'} hasOpenOverlay={hasOpenOverlay} isDraggingDock={Boolean(dockDragPos)}
            runningApps={runningApps} recentApps={visibleRecentApps} hiddenRecentCount={hiddenRecentEntries.length}
            layoutKey={glassLayoutKey} paused={isDockHidden} onBoundsChange={schedulePushRects} dockRef={dockRef}
            onItemClick={handleDockItemClick} onItemContextMenu={handleItemContextMenu}
            onRecentAppClick={handleRecentAppClick} onRecentAppContextMenu={handleRecentAppContextMenu}
            onDividerContextMenu={handleDividerContextMenu} onDockContextMenu={handleDockContextMenu}
            onReorder={handleDockReorder}
            onDropFiles={(files, gid) => hostBridge.dropFiles(files, gid)}
            onDropFilesOnApp={(files, appEntry) => hostBridge.dropFiles(files, null, { dropAction: 'openWithApp', targetAppPath: appEntry.path })}
            onStartDockDrag={handleStartDockDrag} onResetDockPosition={handleResetDockPosition}
            onAppHoverPreview={handleAppHoverPreview} onRecentAppHoverPreview={handleRecentAppHoverPreview}
            registerGroupCenter={registerGroupCenter}
          />
        </motion.div>

        <AnimatePresence onExitComplete={pushInteractiveRectsNow}>
          {contextMenu && (
            <ContextMenu x={contextMenu.x} y={contextMenu.y} resolvedMode={resolvedMode} motionFeel={settings.motionFeel}
              performanceTier={performanceTier} items={contextMenu.items} menuRef={menuRef} onSyncRects={schedulePushRects}
              onClose={() => setContextMenu(null)} />
          )}
        </AnimatePresence>

        <AnimatePresence onExitComplete={pushInteractiveRectsNow}>
          {renameModal && (
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: degraded ? { duration: 0.08 } : { type: 'spring', ...feel.spring } }}
              exit={{ opacity: 0, scale: 0.95, y: 6, transition: feel.fastExit }}
              style={{ bottom: liveBottomMargin + settings.iconSize + 52, willChange: 'transform, opacity' }}
              className="fixed z-50 w-72"
            >
              <LiquidGlassSurface
                surfaceRef={renameRef} material={settings.material} resolvedMode={resolvedMode} backdropUrl={backdropUrl}
                backdropMode={settings.backdropMode} viewport={viewport} opacity={Math.max(0.75, settings.glassOpacity)}
                blurStrength={settings.blurStrength} refractionStrength={settings.refractionStrength}
                dispersionStrength={settings.dispersionStrength} specularIntensity={settings.specularIntensity}
                saturationBoost={settings.saturationBoost} performanceTier={performanceTier}
                roundedClass="rounded-2xl" onBoundsChange={schedulePushRects} contentClassName="p-3.5"
              >
                <div className={`text-[12.5px] font-medium mb-2 ${tone.text}`}>重命名</div>
                <input autoFocus value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') commitRenameModal(); if (e.key === 'Escape') { e.stopPropagation(); setRenameModal(null) } }}
                  className={`w-full px-3 py-1.5 rounded-xl text-[13px] outline-none border mb-2.5 ${tone.input}`} />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setRenameModal(null)} className={`px-3 py-1 rounded-xl text-[12px] cursor-pointer ${tone.btn}`}>取消</button>
                  <button type="button" onClick={commitRenameModal} className="px-3.5 py-1 rounded-xl text-[12px] font-medium bg-sky-500 text-white cursor-pointer">确定</button>
                </div>
              </LiquidGlassSurface>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}
