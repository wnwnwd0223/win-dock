import type {
  AppWindowInfo,
  BackdropMode,
  CaptureRect,
  DockAppItem,
  DockConfig,
  DockSettings,
  GlassMaterial,
  InitStatePayload,
  InteractiveRect,
  RecycleBinState,
  ScannedShortcut,
  SystemCommandId,
  ViewportMetrics,
} from '../types/dock'

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage: (msg: string) => void
        postMessageWithAdditionalObjects?: (msg: string, objects: unknown[]) => void
        addEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void
        removeEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void
      }
    }
  }
}

type EventHandler = (payload: any) => void
const isWebViewHost = () => Boolean(window.chrome?.webview)

const createBrowserViewport = (): ViewportMetrics => ({
  screenWidth: window.innerWidth,
  screenHeight: window.innerHeight,
  winLeft: 0,
  winTop: 0,
  winWidth: window.innerWidth,
  winHeight: window.innerHeight,
  dpiScale: window.devicePixelRatio || 1,
})

export const DEFAULT_SETTINGS: DockSettings = {
  colorMode: 'dark',
  material: 'ios-liquid',
  dockStyle: 'glass-shelf',
  backdropMode: 'wallpaper',
  hoverEffect: 'macos-wave',
  drawerAnimation: 'gsap-flip',
  folderIconAnimation: 'flap-3d',
  motionFeel: 'silky',
  cornerStyle: 'rounded',
  performanceMode: 'auto',
  autoHide: false,
  autoHideFullscreen: true,
  showRunningIndicators: true,
  showRecentApps: true,
  maxRecentApps: 10,
  showRecycleBin: true,
  showReflection: true,
  showTooltips: true,
  globalHotkeyEnabled: true,
  iconSize: 48,
  bottomMargin: 12,
  dockOffsetX: 0,
  dockLocked: false,
  glassOpacity: 0,
  blurStrength: 6,
  refractionStrength: 70,
  dispersionStrength: 20,
  specularIntensity: 100,
  saturationBoost: 140,
  glassElasticity: 0.12,
  shelfLength: 32,
  shelfDepth: 54,
  shelfThickness: 7,
  shelfTilt: 48,
  shelfTaper: 50,
  shelfBottomGlow: false,
  shelfCustomMaterial: false,
  shelfMaterial: 'ios-liquid',
  shelfOpacity: 0.28,
  shelfBlur: 6,
  shelfSpecular: 115,
  waveIntensity: 100,
}

const MOCK_DEFAULT_CONFIG: DockConfig = {
  version: 2,
  settings: DEFAULT_SETTINGS,
  items: [
    { id: 'grp-default', type: 'group', name: '常用分组', path: '', iconUrl: '', groupColor: 'amber', children: [] },
    { id: 'sys-search', type: 'search', name: '搜索', path: '', iconUrl: '' },
  ],
}

const LEGACY_MATERIAL_MAP: Record<string, GlassMaterial> = {
  'liquid-glass': 'ios-liquid',
  'crystal-clear': 'ios-liquid',
  'aurora-prism': 'liquid-prism',
  'obsidian-ceramic': 'frosted-acrylic',
}

function normalizeMaterial(m: string | undefined): GlassMaterial {
  if (!m) return 'ios-liquid'
  return LEGACY_MATERIAL_MAP[m] ?? (m as GlassMaterial)
}

function normalizeConfig(raw: Partial<DockConfig> | undefined): DockConfig {
  const base = raw ?? MOCK_DEFAULT_CONFIG
  const s = { ...DEFAULT_SETTINGS, ...(base.settings ?? {}) }
  s.material = normalizeMaterial(s.material)
  s.shelfMaterial = normalizeMaterial(s.shelfMaterial)
  if (s.performanceMode !== 'auto' && s.performanceMode !== 'high' && s.performanceMode !== 'eco') {
    s.performanceMode = 'auto'
  }
  return {
    version: base.version ?? 2,
    settings: s,
    items: Array.isArray(base.items) ? base.items : MOCK_DEFAULT_CONFIG.items,
  }
}

class HostBridge {
  private pending = new Map<string, (payload: any) => void>()
  private listeners = new Map<string, Set<EventHandler>>()
  private seq = 0

  constructor() {
    if (!isWebViewHost()) return
    window.chrome!.webview!.addEventListener('message', (ev) => {
      try {
        const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data
        if (!msg || typeof msg !== 'object') return
        if (msg.type === 'response' && msg.id && this.pending.has(msg.id)) {
          const resolve = this.pending.get(msg.id)!
          this.pending.delete(msg.id)
          resolve(msg.payload)
        } else if (msg.type === 'event' && msg.name) {
          this.listeners.get(msg.name)?.forEach((fn) => fn(msg.payload))
        }
      } catch { /* ignore malformed bridge message */ }
    })
  }

  public on(eventName: string, handler: EventHandler): () => void {
    let set = this.listeners.get(eventName)
    if (!set) this.listeners.set(eventName, (set = new Set()))
    set.add(handler)
    return () => { set!.delete(handler) }
  }

  private request<T = any>(type: string, payload?: unknown, timeoutMs = 15000): Promise<T> {
    if (!isWebViewHost()) return Promise.resolve({} as T)
    const id = `req_${++this.seq}_${Date.now()}`
    return new Promise<T>((resolve) => {
      const timer = timeoutMs > 0
        ? window.setTimeout(() => {
            if (this.pending.delete(id)) resolve({ ok: false, error: 'timeout' } as T)
          }, timeoutMs)
        : undefined
      this.pending.set(id, (res) => {
        if (timer !== undefined) window.clearTimeout(timer)
        resolve(res)
      })
      window.chrome!.webview!.postMessage(JSON.stringify({ id, type, payload }))
    })
  }

  private call<T>(type: string, fallback: T, payload?: unknown, timeoutMs = 15000): Promise<T> {
    return isWebViewHost() ? this.request<T>(type, payload, timeoutMs) : Promise.resolve(fallback)
  }

  private fire(type: string, payload?: unknown): void {
    if (isWebViewHost()) window.chrome!.webview!.postMessage(JSON.stringify({ type, payload }))
  }

  public async getInitState(): Promise<InitStatePayload> {
    if (!isWebViewHost()) {
      const saved = localStorage.getItem('glassdock_preview_config_v2')
      return {
        config: normalizeConfig(saved ? JSON.parse(saved) : undefined),
        wallpaperUrl: null,
        viewport: createBrowserViewport(),
        autoStart: false,
        systemLight: window.matchMedia?.('(prefers-color-scheme: light)').matches ?? false,
        hotkeyRegistered: true,
        performanceState: { tier: 'normal', cpu: 12, gpu: 8, mem: 42, onBattery: false, powerSaver: false },
      }
    }
    const res = await this.request<InitStatePayload>('getInitState')
    return { ...res, config: normalizeConfig(res.config) }
  }

  public async saveConfig(config: DockConfig): Promise<{ ok?: boolean; hotkeyRegistered?: boolean }> {
    if (!isWebViewHost()) {
      localStorage.setItem('glassdock_preview_config_v2', JSON.stringify(config))
      return { ok: true, hotkeyRegistered: config.settings.globalHotkeyEnabled }
    }
    return this.request('saveConfig', config)
  }

  public setInteractiveRects = (rects: InteractiveRect[], hasOpenOverlay: boolean) => this.fire('setInteractiveRects', { rects, hasOpenOverlay })
  public setDockVisibility = (visible: boolean) => this.fire('setDockVisibility', { visible })
  public peekWindow = (hwnd: number) => this.fire('peekWindow', { hwnd })
  public endWindowPeek = () => this.fire('endWindowPeek')
  public dismissAutoHideDock = () => this.fire('dismissAutoHideDock')
  public exitApp = () => this.fire('exitApp')

  public launch = (path: string, forceNew = false) =>
    this.call<{ ok: boolean; action?: 'activated' | 'minimized' | 'launched' }>('launch', { ok: true, action: 'launched' }, { path, forceNew })
  public listAppWindows = (path: string, appKey?: string) =>
    this.call<{ windows: AppWindowInfo[] }>('listAppWindows', { windows: [] }, { path, appKey }, 6000)
  public activateAppByKey = (appKey: string) =>
    this.call<{ ok: boolean; action?: 'activated' | 'minimized' | 'none' }>('activateAppByKey', { ok: true, action: 'activated' }, { appKey })
  public closeAppWindows = (appKey: string) =>
    this.call<{ ok: boolean; closed?: number }>('closeAppWindows', { ok: true, closed: 0 }, { appKey })
  public activateWindow = (hwnd: number, toggleMinimize = true) =>
    this.call<{ ok: boolean; action?: 'activated' | 'minimized' | 'missing' }>('activateWindow', { ok: true, action: 'activated' }, { hwnd, toggleMinimize })
  public minimizeWindow = (hwnd: number) => this.call<{ ok: boolean }>('minimizeWindow', { ok: true }, { hwnd })
  public closeWindow = (hwnd: number) => this.call<{ ok: boolean }>('closeWindow', { ok: true }, { hwnd })
  public openLocation = (path: string) => this.call<void>('openLocation', undefined, { path })
  public refreshIcon = (path: string) => this.call<{ iconUrl: string }>('refreshIcon', { iconUrl: '' }, { path })
  public pickFiles = () => this.call<{ items: DockAppItem[] }>('pickFiles', { items: [] }, undefined, 0)
  public pickFolder = () => this.call<{ items: DockAppItem[] }>('pickFolder', { items: [] }, undefined, 0)
  public pickCustomIcon = () => this.call<{ iconUrl: string }>('pickCustomIcon', { iconUrl: '' }, undefined, 0)
  public listFolder = (path: string, sortBy: 'modified' | 'name' = 'modified', limit = 40) =>
    this.call<{ exists: boolean; totalCount: number; items: DockAppItem[] }>('listFolder', { exists: true, totalCount: 0, items: [] }, { path, sortBy, limit }, 20000)
  public openRecycleBin = () => this.call<{ ok: boolean }>('openRecycleBin', { ok: true })
  public emptyRecycleBin = () => this.call<{ ok: boolean } & Partial<RecycleBinState>>('emptyRecycleBin', { ok: true, itemCount: 0, sizeBytes: 0 }, undefined, 30000)
  public runSystemCommand = (command: SystemCommandId) => this.call<{ ok: boolean }>('runSystemCommand', { ok: true }, { command }, 20000)
  public scanShortcuts = () => this.call<{ shortcuts: ScannedShortcut[] }>('scanShortcuts', { shortcuts: [] }, undefined, 60000)
  public setAutoStart = (enabled: boolean) => this.call<{ enabled: boolean }>('setAutoStart', { enabled }, { enabled })
  public openDataFolder = () => this.call<void>('openDataFolder', undefined)

  public refreshBackdrop(mode: BackdropMode, fullWindow = false): Promise<{
    backdropUrl: string | null
    mode: BackdropMode
    viewport: ViewportMetrics
    captureRect?: CaptureRect | null
  }> {
    return this.call('refreshBackdrop', { backdropUrl: null, mode, viewport: createBrowserViewport() }, { mode, fullWindow })
  }

  public dropFiles(
    files: FileList,
    targetGroupId: string | null,
    opts?: { dropAction?: 'add' | 'openWithApp' | 'recycle'; targetAppPath?: string }
  ): void {
    const arr = Array.from(files)
    if (!isWebViewHost() || arr.length === 0 || !window.chrome?.webview?.postMessageWithAdditionalObjects) return
    window.chrome.webview.postMessageWithAdditionalObjects(
      JSON.stringify({
        type: 'dropFiles',
        payload: { targetGroupId, dropAction: opts?.dropAction ?? 'add', targetAppPath: opts?.targetAppPath ?? '' },
      }),
      arr
    )
  }
}

export const hostBridge = new HostBridge()
