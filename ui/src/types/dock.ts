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
  | 'ios-morph'
  | 'flap-flyout'
  | 'macos-fan'
  | 'genie-funnel'
  | 'liquid-pop'
  | 'smooth-slide'
  | 'blur-bloom'
  | 'snappy-fade'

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
  type: 'app' | 'group' | 'search'
  name: string
  path: string
  iconUrl: string
  groupColor?: GroupColor | string
  children?: DockAppItem[]
}

export interface DockSettings {
  colorMode: ColorMode
  material: GlassMaterial
  dockStyle: DockStyle
  backdropMode: BackdropMode
  hoverEffect: HoverEffect
  drawerAnimation: DrawerAnimation
  motionFeel: MotionFeel
  cornerStyle: CornerStyle
  autoHide: boolean
  showReflection: boolean
  showTooltips: boolean
  globalHotkeyEnabled: boolean
  iconSize: number
  bottomMargin: number
  glassOpacity: number
  blurStrength: number
  refractionStrength: number
  dispersionStrength: number
  specularIntensity: number
  saturationBoost: number
  shelfLength: number
  shelfDepth: number
  shelfThickness: number
  shelfTilt: number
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
}
