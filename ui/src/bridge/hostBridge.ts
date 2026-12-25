import type {
  BackdropMode,
  DockAppItem,
  DockConfig,
  InitStatePayload,
  InteractiveRect,
  ScannedShortcut,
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

const MOCK_DEFAULT_CONFIG: DockConfig = {
  version: 1,
  settings: {
    theme: 'liquid-dark',
    backdropMode: 'wallpaper',
    autoHide: false,
    magnification: true,
    iconSize: 48,
    bottomMargin: 12,
    glassOpacity: 0.72,
  },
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

  private request<T = any>(type: string, payload?: unknown): Promise<T> {
    if (!isWebViewHost()) {
      return Promise.resolve({} as T)
    }
    const id = `req_${++this.seq}_${Date.now()}`
    return new Promise<T>((resolve) => {
      this.pending.set(id, resolve)
      window.chrome!.webview!.postMessage(JSON.stringify({ id, type, payload }))
    })
  }

  private fire(type: string, payload?: unknown): void {
    if (!isWebViewHost()) return
    window.chrome!.webview!.postMessage(JSON.stringify({ type, payload }))
  }

  public async getInitState(): Promise<InitStatePayload> {
    if (!isWebViewHost()) {
      const saved = localStorage.getItem('glassdock_preview_config')
      const config: DockConfig = saved ? JSON.parse(saved) : MOCK_DEFAULT_CONFIG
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
      }
    }
    return this.request<InitStatePayload>('getInitState')
  }

  public async saveConfig(config: DockConfig): Promise<void> {
    if (!isWebViewHost()) {
      localStorage.setItem('glassdock_preview_config', JSON.stringify(config))
      return
    }
    await this.request('saveConfig', config)
  }

  public setInteractiveRects(rects: InteractiveRect[], hasOpenOverlay: boolean): void {
    this.fire('setInteractiveRects', { rects, hasOpenOverlay })
  }

  public async launch(path: string): Promise<{ ok: boolean }> {
    if (!isWebViewHost()) return { ok: true }
    return this.request('launch', { path })
  }

  public async openLocation(path: string): Promise<void> {
    await this.request('openLocation', { path })
  }

  public async pickFiles(): Promise<{ items: DockAppItem[] }> {
    if (!isWebViewHost()) return { items: [] }
    return this.request('pickFiles')
  }

  public async pickFolder(): Promise<{ items: DockAppItem[] }> {
    if (!isWebViewHost()) return { items: [] }
    return this.request('pickFolder')
  }

  public dropFiles(files: FileList, targetGroupId: string | null): void {
    if (!isWebViewHost()) return
    const arr = Array.from(files)
    if (arr.length === 0) return
    if (window.chrome?.webview?.postMessageWithAdditionalObjects) {
      window.chrome.webview.postMessageWithAdditionalObjects(
        JSON.stringify({ type: 'dropFiles', payload: { targetGroupId } }),
        arr
      )
    }
  }

  public async scanShortcuts(): Promise<{ shortcuts: ScannedShortcut[] }> {
    if (!isWebViewHost()) return { shortcuts: [] }
    return this.request('scanShortcuts')
  }

  public async refreshBackdrop(
    mode: BackdropMode
  ): Promise<{ backdropUrl: string | null; mode: BackdropMode; viewport: ViewportMetrics }> {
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
    return this.request('refreshBackdrop', { mode })
  }

  public async setAutoStart(enabled: boolean): Promise<{ enabled: boolean }> {
    if (!isWebViewHost()) return { enabled }
    return this.request('setAutoStart', { enabled })
  }

  public async openDataFolder(): Promise<void> {
    await this.request('openDataFolder')
  }

  public exitApp(): void {
    this.fire('exitApp')
  }
}

export const hostBridge = new HostBridge()
