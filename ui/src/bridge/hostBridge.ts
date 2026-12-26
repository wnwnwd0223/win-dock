import type {
  AppWindowInfo,
  BackdropMode,
  CaptureRect,
  DockAppItem,
  DockConfig,
  DockSettings,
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
    {
      id: 'grp-default',
      type: 'group',
      name: '常用分组',
      path: '',
      iconUrl: '',
      groupColor: 'amber',
      children: [],
    },
    {
      id: 'sys-search',
      type: 'search',
      name: '搜索',
      path: '',
      iconUrl: '',
    },
  ],
}

function normalizeConfig(raw: Partial<DockConfig> | undefined): DockConfig {
  const base = raw ?? MOCK_DEFAULT_CONFIG
  const mergedSettings = { ...DEFAULT_SETTINGS, ...(base.settings ?? {}) }
  if ((mergedSettings.material as string) === 'liquid-glass') {
    mergedSettings.material = 'ios-liquid'
  }
  if ((mergedSettings.shelfMaterial as string) === 'liquid-glass' || !mergedSettings.shelfMaterial) {
    mergedSettings.shelfMaterial = 'ios-liquid'
  }
  return {
    version: base.version ?? 2,
    settings: mergedSettings,
    items: Array.isArray(base.items) ? base.items : MOCK_DEFAULT_CONFIG.items,
  }
}

class HostBridge {
  private pending = new Map<string, (payload: any) => void>()
  private listeners = new Map<string, Set<EventHandler>>()
  private seq = 0

  constructor() {
    if (isWebViewHost()) {
      window.chrome!.webview!.addEventListener('message', (ev) => {
        try {
          const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data
          if (!msg || typeof msg !== 'object') return

          if (msg.type === 'response' && msg.id && this.pending.has(msg.id)) {
            const resolve = this.pending.get(msg.id)!
            this.pending.delete(msg.id)
            resolve(msg.payload)
          } else if (msg.type === 'event' && msg.name) {
            const set = this.listeners.get(msg.name)
            if (set) {
              set.forEach((fn) => fn(msg.payload))
            }
          }
        } catch {
          // ignore malformed bridge message
        }
      })
    }
  }

  public get isNative(): boolean {
    return isWebViewHost()
  }

  public on(eventName: string, handler: EventHandler): () => void {
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set())
    }
    this.listeners.get(eventName)!.add(handler)
    return () => {
      this.listeners.get(eventName)?.delete(handler)
    }
  }

  private request<T = any>(type: string, payload?: unknown, timeoutMs = 15000): Promise<T> {
    if (!isWebViewHost()) {
      return Promise.resolve({} as T)
    }
    const id = `req_${++this.seq}_${Date.now()}`
    return new Promise<T>((resolve) => {
      let timer: number | undefined
      if (timeoutMs > 0) {
        timer = window.setTimeout(() => {
          if (this.pending.has(id)) {
            this.pending.delete(id)
            resolve({ ok: false, error: 'timeout' } as T)
          }
        }, timeoutMs)
      }
      this.pending.set(id, (res) => {
        if (timer !== undefined) window.clearTimeout(timer)
        resolve(res)
      })
      window.chrome!.webview!.postMessage(JSON.stringify({ id, type, payload }))
    })
  }

  private fire(type: string, payload?: unknown): void {
    if (!isWebViewHost()) return
    window.chrome!.webview!.postMessage(JSON.stringify({ type, payload }))
  }

  public async getInitState(): Promise<InitStatePayload> {
    if (!isWebViewHost()) {
      const saved = localStorage.getItem('glassdock_preview_config_v2')
      const config = normalizeConfig(saved ? JSON.parse(saved) : undefined)
      const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches ?? false
      return {
        config,
        wallpaperUrl: null,
        viewport: {
          screenWidth: window.innerWidth,
          screenHeight: window.innerHeight,
          winLeft: 0,
          winTop: 0,
          winWidth: window.innerWidth,
          winHeight: window.innerHeight,
          dpiScale: window.devicePixelRatio || 1,
        },
        autoStart: false,
        systemLight: prefersLight,
        hotkeyRegistered: true,
      }
    }
    const res = await this.request<InitStatePayload>('getInitState')
    return {
      ...res,
      config: normalizeConfig(res.config),
    }
  }

  public async saveConfig(config: DockConfig): Promise<{ ok?: boolean; hotkeyRegistered?: boolean }> {
    if (!isWebViewHost()) {
      localStorage.setItem('glassdock_preview_config_v2', JSON.stringify(config))
      return { ok: true, hotkeyRegistered: config.settings.globalHotkeyEnabled }
    }
    return this.request('saveConfig', config)
  }

  public setInteractiveRects(rects: InteractiveRect[], hasOpenOverlay: boolean): void {
    this.fire('setInteractiveRects', { rects, hasOpenOverlay })
  }

  public setDockVisibility(visible: boolean): void {
    this.fire('setDockVisibility', { visible })
  }

  public async launch(
    path: string,
    forceNew = false
  ): Promise<{ ok: boolean; action?: 'activated' | 'minimized' | 'launched' }> {
    if (!isWebViewHost()) return { ok: true, action: 'launched' }
    return this.request('launch', { path, forceNew })
  }

  public async listAppWindows(path: string, appKey?: string): Promise<{ windows: AppWindowInfo[] }> {
    if (!isWebViewHost()) return { windows: [] }
    return this.request('listAppWindows', { path, appKey }, 6000)
  }

  public async activateAppByKey(
    appKey: string
  ): Promise<{ ok: boolean; action?: 'activated' | 'minimized' | 'none' }> {
    if (!isWebViewHost()) return { ok: true, action: 'activated' }
    return this.request('activateAppByKey', { appKey })
  }

  public async closeAppWindows(appKey: string): Promise<{ ok: boolean; closed?: number }> {
    if (!isWebViewHost()) return { ok: true, closed: 0 }
    return this.request('closeAppWindows', { appKey })
  }

  public async activateWindow(
    hwnd: number,
    toggleMinimize = true
  ): Promise<{ ok: boolean; action?: 'activated' | 'minimized' | 'missing' }> {
    if (!isWebViewHost()) return { ok: true, action: 'activated' }
    return this.request('activateWindow', { hwnd, toggleMinimize })
  }

  public async minimizeWindow(hwnd: number): Promise<{ ok: boolean }> {
    if (!isWebViewHost()) return { ok: true }
    return this.request('minimizeWindow', { hwnd })
  }

  public async closeWindow(hwnd: number): Promise<{ ok: boolean }> {
    if (!isWebViewHost()) return { ok: true }
    return this.request('closeWindow', { hwnd })
  }

  public peekWindow(hwnd: number): void {
    this.fire('peekWindow', { hwnd })
  }

  public endWindowPeek(): void {
    this.fire('endWindowPeek')
  }

  public async openLocation(path: string): Promise<void> {
    await this.request('openLocation', { path })
  }

  public async refreshIcon(path: string): Promise<{ iconUrl: string }> {
    if (!isWebViewHost()) return { iconUrl: '' }
    return this.request('refreshIcon', { path })
  }

  public async pickFiles(): Promise<{ items: DockAppItem[] }> {
    if (!isWebViewHost()) return { items: [] }
    return this.request('pickFiles', undefined, 0)
  }

  public async pickFolder(): Promise<{ items: DockAppItem[] }> {
    if (!isWebViewHost()) return { items: [] }
    return this.request('pickFolder', undefined, 0)
  }

  public dropFiles(
    files: FileList,
    targetGroupId: string | null,
    opts?: { dropAction?: 'add' | 'openWithApp' | 'recycle'; targetAppPath?: string }
  ): void {
    if (!isWebViewHost()) return
    const arr = Array.from(files)
    if (arr.length === 0) return
    if (window.chrome?.webview?.postMessageWithAdditionalObjects) {
      window.chrome.webview.postMessageWithAdditionalObjects(
        JSON.stringify({
          type: 'dropFiles',
          payload: {
            targetGroupId,
            dropAction: opts?.dropAction ?? 'add',
            targetAppPath: opts?.targetAppPath ?? '',
          },
        }),
        arr
      )
    }
  }

  public async listFolder(
    path: string,
    sortBy: 'modified' | 'name' = 'modified',
    limit = 40
  ): Promise<{ exists: boolean; totalCount: number; items: DockAppItem[] }> {
    if (!isWebViewHost()) return { exists: true, totalCount: 0, items: [] }
    return this.request('listFolder', { path, sortBy, limit }, 20000)
  }

  public async openRecycleBin(): Promise<{ ok: boolean }> {
    if (!isWebViewHost()) return { ok: true }
    return this.request('openRecycleBin')
  }

  public async emptyRecycleBin(): Promise<{ ok: boolean } & Partial<RecycleBinState>> {
    if (!isWebViewHost()) return { ok: true, itemCount: 0, sizeBytes: 0 }
    return this.request('emptyRecycleBin', undefined, 30000)
  }

  public async runSystemCommand(command: SystemCommandId): Promise<{ ok: boolean }> {
    if (!isWebViewHost()) return { ok: true }
    return this.request('runSystemCommand', { command }, 20000)
  }

  public async pickCustomIcon(): Promise<{ iconUrl: string }> {
    if (!isWebViewHost()) return { iconUrl: '' }
    return this.request('pickCustomIcon', undefined, 0)
  }

  public async scanShortcuts(): Promise<{ shortcuts: ScannedShortcut[] }> {
    if (!isWebViewHost()) return { shortcuts: [] }
    return this.request('scanShortcuts', undefined, 60000)
  }

  public async refreshBackdrop(
    mode: BackdropMode,
    fullWindow = false
  ): Promise<{
    backdropUrl: string | null
    mode: BackdropMode
    viewport: ViewportMetrics
    captureRect?: CaptureRect | null
  }> {
    if (!isWebViewHost()) {
      return {
        backdropUrl: null,
        mode,
        viewport: {
          screenWidth: window.innerWidth,
          screenHeight: window.innerHeight,
          winLeft: 0,
          winTop: 0,
          winWidth: window.innerWidth,
          winHeight: window.innerHeight,
          dpiScale: window.devicePixelRatio || 1,
        },
      }
    }
    return this.request('refreshBackdrop', { mode, fullWindow })
  }

  public async setAutoStart(enabled: boolean): Promise<{ enabled: boolean }> {
    if (!isWebViewHost()) return { enabled }
    return this.request('setAutoStart', { enabled })
  }

  public dismissAutoHideDock(): void {
    this.fire('dismissAutoHideDock')
  }

  public async openDataFolder(): Promise<void> {
    await this.request('openDataFolder')
  }

  public exitApp(): void {
    this.fire('exitApp')
  }
}

export const hostBridge = new HostBridge()
