export type GlassTheme = 'liquid-dark' | 'liquid-light' | 'acrylic-dark'
export type BackdropMode = 'wallpaper' | 'live'
export type GroupColor = 'amber' | 'sky' | 'violet' | 'emerald' | 'rose' | 'silver'

export interface DockAppItem {
  id: string
  name: string
  path: string
  iconUrl: string
}

export interface DockEntry {
  id: string
  type: 'app' | 'group' | 'search'
  name: string
  path: string
  iconUrl: string
  groupColor?: GroupColor | string
  children?: DockAppItem[]
}

export interface DockSettings {
  theme: GlassTheme
  backdropMode: BackdropMode
  autoHide: boolean
  magnification: boolean
  iconSize: number
  bottomMargin: number
  glassOpacity: number
}

export interface DockConfig {
  version: number
  settings: DockSettings
  items: DockEntry[]
}

export interface ScannedShortcut {
  name: string
  path: string
  source: string
  iconUrl: string
}

export interface ViewportMetrics {
  screenWidth: number
  screenHeight: number
  winLeft: number
  winTop: number
  winWidth: number
  winHeight: number
  dpiScale: number
}

export interface InteractiveRect {
  x: number
  y: number
  width: number
  height: number
}

export interface InitStatePayload {
  config: DockConfig
  wallpaperUrl: string | null
  viewport: ViewportMetrics
  autoStart: boolean
}
