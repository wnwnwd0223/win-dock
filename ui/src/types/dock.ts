export type ColorMode = 'dark' | 'light' | 'system'
export type ResolvedColorMode = 'dark' | 'light'

export type GlassMaterial =
  | 'ios-liquid'
  | 'liquid-mercury'
  | 'liquid-prism'
  | 'liquid-frost'
  | 'crystal-clear'
  | 'frosted-acrylic'
  | 'mica-silk'
  | 'aurora-prism'
  | 'obsidian-ceramic'

export type DockStyle = 'glass-shelf' | 'floating-pill'

export type BackdropMode = 'wallpaper' | 'live'

export type HoverEffect =
  | 'macos-wave'
  | 'jelly-bounce'
  | 'float-glow'
  | 'tilt-3d'
  | 'minimal-scale'

export type DrawerAnimation =
  | 'gsap-flip'
  | 'genie-webgl'
  | 'gsap-elastic'
  | 'gsap-ribbon'
  | 'gsap-3d-flip'
  | 'macos-fan'
  | 'gsap-snappy'
  // Legacy aliases auto-normalized at runtime for existing config.json files
  | 'genie-snapdom'
  | 'bubble-jelly'
  | 'bubble-unfold'
  | 'bubble-ribbon'
  | 'bubble-float'
  | 'ios-morph'
  | 'flap-flyout'
  | 'genie-funnel'
  | 'liquid-pop'
  | 'smooth-slide'
  | 'blur-bloom'
  | 'snappy-fade'

export type FolderIconAnimation = 'flap-3d' | 'ios-shrink' | 'genie-beam' | 'minimal'

export type MotionFeel = 'silky' | 'bouncy' | 'crisp'
export type CornerStyle = 'pill' | 'rounded' | 'sharp'
export type GroupColor = 'amber' | 'sky' | 'violet' | 'emerald' | 'rose' | 'silver'

export interface DockAppItem {
  id: string
  name: string
  path: string
  iconUrl: string
}

export interface DockEntry {
  id: string
  type: 'app' | 'group' | 'folder' | 'spacer' | 'search'
  name: string
  path: string
  iconUrl: string
  customIcon?: boolean
  groupColor?: GroupColor | string
  folderSort?: 'modified' | 'name'
  children?: DockAppItem[]
}

export interface RecycleBinState {
  itemCount: number
  sizeBytes: number
}

export interface AppWindowInfo {
  hwnd: number
  title: string
  isMinimized: boolean
  isForeground: boolean
  thumbnailDataUrl: string
}

export interface RecentRunningApp {
  appKey: string
  name: string
  exePath: string
  iconUrl: string
  windowCount: number
  hasForeground: boolean
  primaryHwnd: number
}

export interface KnownFolders {
  downloads: string
  desktop: string
  documents: string
}

export type SystemCommandId =
  | 'lock'
  | 'sleep'
  | 'openRecycleBin'
  | 'emptyRecycleBin'
  | 'snip'
  | 'restartExplorer'
  | 'shutdown'

export interface DockSettings {
  colorMode: ColorMode
  material: GlassMaterial
  dockStyle: DockStyle
  backdropMode: BackdropMode
  hoverEffect: HoverEffect
  drawerAnimation: DrawerAnimation
  folderIconAnimation: FolderIconAnimation
  motionFeel: MotionFeel
  cornerStyle: CornerStyle
  autoHide: boolean
  autoHideFullscreen: boolean
  showRunningIndicators: boolean
  showRecentApps?: boolean
  maxRecentApps?: number
  showRecycleBin: boolean
  showReflection: boolean
  showTooltips: boolean
  globalHotkeyEnabled: boolean
  iconSize: number
  bottomMargin: number
  dockOffsetX: number
  dockLocked: boolean
  glassOpacity: number
  blurStrength: number
  refractionStrength: number
  dispersionStrength: number
  specularIntensity: number
  saturationBoost: number
  glassElasticity?: number
  shelfLength: number
  shelfDepth: number
  shelfThickness: number
  shelfTilt: number
  shelfTaper?: number
  shelfBottomGlow?: boolean
  shelfCustomMaterial: boolean
  shelfMaterial: GlassMaterial
  shelfOpacity: number
  shelfBlur: number
  shelfSpecular: number
  waveIntensity: number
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

export interface CaptureRect {
  x: number
  y: number
  width: number
  height: number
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
  systemLight: boolean
  hotkeyRegistered: boolean
  recycleBin?: RecycleBinState
  knownFolders?: KnownFolders
  runningApps?: Record<string, number>
  recentApps?: RecentRunningApp[]
  fullscreen?: boolean
}
