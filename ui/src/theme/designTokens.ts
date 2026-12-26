import type {
  ColorMode,
  CornerStyle,
  DockStyle,
  DrawerAnimation,
  FolderIconAnimation,
  GlassMaterial,
  HoverEffect,
  MotionFeel,
  ResolvedColorMode,
} from '../types/dock'

export function resolveColorMode(mode: ColorMode, isSystemLight: boolean): ResolvedColorMode {
  if (mode === 'system') return isSystemLight ? 'light' : 'dark'
  return mode
}

export interface MaterialOpticalPreset {
  glassOpacity: number
  blurStrength: number
  refractionStrength: number
  dispersionStrength: number
  specularIntensity: number
  saturationBoost: number
  glassElasticity: number
}

export interface MaterialMeta {
  id: GlassMaterial
  name: string
  tagline: string
  category: 'liquid' | 'classic'
  liquidMode: 'standard' | 'prominent' | 'polar' | 'shader'
  swatchDark: string
  swatchLight: string
  refractKind: 'none' | 'lens' | 'prism'
  usesFresnelRim: boolean
  usesCaustic: boolean
  usesGrain: boolean
  usesAurora: boolean
  blurMultiplier: number
  saturatePercent: number
  tintScale: number
  preset: MaterialOpticalPreset
}

export const MATERIAL_OPTIONS: MaterialMeta[] = [
  // === rdev/liquid-glass-react 官方原味 4 款预设（0% 遮挡底色 · 纯清透水滴折射） ===
  {
    id: 'ios-liquid',
    name: '官方默认水滴',
    tagline: 'standard · 极透弯边 · 官网同款',
    category: 'liquid',
    liquidMode: 'standard',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.68) 0%, rgba(56,189,248,0.34) 36%, rgba(15,23,42,0.55) 68%, rgba(255,255,255,0.48) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(186,230,253,0.58) 45%, rgba(255,255,255,0.88) 100%)',
    refractKind: 'lens',
    usesFresnelRim: true,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1,
    saturatePercent: 140,
    tintScale: 0,
    preset: {
      glassOpacity: 0,
      blurStrength: 6,
      refractionStrength: 70,
      dispersionStrength: 20,
      specularIntensity: 100,
      saturationBoost: 140,
      glassElasticity: 0.12,
    },
  },
  {
    id: 'liquid-mercury',
    name: 'Apple 凸镜高光',
    tagline: 'prominent · 强凸边折射 · 晶钻亮框',
    category: 'liquid',
    liquidMode: 'prominent',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.88) 0%, rgba(148,163,184,0.42) 38%, rgba(30,41,59,0.68) 72%, rgba(226,232,240,0.72) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,1) 0%, rgba(203,213,225,0.62) 48%, rgba(248,250,252,0.95) 100%)',
    refractKind: 'lens',
    usesFresnelRim: true,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1,
    saturatePercent: 155,
    tintScale: 0,
    preset: {
      glassOpacity: 0,
      blurStrength: 5,
      refractionStrength: 85,
      dispersionStrength: 25,
      specularIntensity: 115,
      saturationBoost: 155,
      glassElasticity: 0.16,
    },
  },
  {
    id: 'liquid-prism',
    name: '棱镜水波折射',
    tagline: 'polar · 径向弯曲 · 彩虹 RGB 色散',
    category: 'liquid',
    liquidMode: 'polar',
    swatchDark:
      'linear-gradient(135deg, rgba(244,114,182,0.62) 0%, rgba(56,189,248,0.58) 48%, rgba(167,139,250,0.62) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(251,207,232,0.88) 0%, rgba(186,230,253,0.88) 50%, rgba(221,214,254,0.88) 100%)',
    refractKind: 'prism',
    usesFresnelRim: true,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1,
    saturatePercent: 170,
    tintScale: 0,
    preset: {
      glassOpacity: 0,
      blurStrength: 4,
      refractionStrength: 90,
      dispersionStrength: 40,
      specularIntensity: 110,
      saturationBoost: 170,
      glassElasticity: 0.14,
    },
  },
  {
    id: 'liquid-frost',
    name: 'SDF 拟真液态镜',
    tagline: 'shader · 官方 SDF 数学曲面折射',
    category: 'liquid',
    liquidMode: 'shader',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.52) 0%, rgba(30,41,59,0.62) 55%, rgba(186,230,253,0.44) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,0.94) 0%, rgba(226,232,240,0.72) 55%, rgba(255,255,255,0.9) 100%)',
    refractKind: 'lens',
    usesFresnelRim: true,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1,
    saturatePercent: 145,
    tintScale: 0,
    preset: {
      glassOpacity: 0,
      blurStrength: 7,
      refractionStrength: 75,
      dispersionStrength: 20,
      specularIntensity: 105,
      saturationBoost: 145,
      glassElasticity: 0.12,
    },
  },
  // === 高磨砂护眼预设（2 款 · 复杂壁纸下强保证文字清晰） ===
  {
    id: 'frosted-acrylic',
    name: '磨砂亚克力（护眼）',
    tagline: 'Win11 细腻磨砂 · 复杂壁纸极清文字',
    category: 'classic',
    liquidMode: 'standard',
    swatchDark: 'linear-gradient(135deg, rgba(51,56,68,0.92), rgba(24,26,32,0.96))',
    swatchLight: 'linear-gradient(135deg, rgba(248,250,252,0.92), rgba(226,232,240,0.88))',
    refractKind: 'none',
    usesFresnelRim: false,
    usesCaustic: false,
    usesGrain: true,
    usesAurora: false,
    blurMultiplier: 1.5,
    saturatePercent: 135,
    tintScale: 1.12,
    preset: {
      glassOpacity: 0.68,
      blurStrength: 24,
      refractionStrength: 0,
      dispersionStrength: 0,
      specularIntensity: 60,
      saturationBoost: 135,
      glassElasticity: 0,
    },
  },
  {
    id: 'mica-silk',
    name: '丝绸云母（护眼）',
    tagline: '大半径柔光晕染 · 温润低对比护眼',
    category: 'classic',
    liquidMode: 'standard',
    swatchDark:
      'linear-gradient(135deg, rgba(39,46,66,0.92), rgba(24,28,42,0.95), rgba(49,46,72,0.9))',
    swatchLight:
      'linear-gradient(135deg, rgba(244,247,252,0.94), rgba(235,241,250,0.9), rgba(245,240,252,0.92))',
    refractKind: 'none',
    usesFresnelRim: false,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 2.1,
    saturatePercent: 190,
    tintScale: 1.15,
    preset: {
      glassOpacity: 0.72,
      blurStrength: 34,
      refractionStrength: 0,
      dispersionStrength: 0,
      specularIntensity: 50,
      saturationBoost: 190,
      glassElasticity: 0,
    },
  },
]

export const DOCK_STYLE_OPTIONS: { id: DockStyle; name: string; desc: string }[] = [
  { id: 'glass-shelf', name: '3D 玻璃台面', desc: '图标立在玻璃桌面上 · 软媒经典质感' },
  { id: 'floating-pill', name: '悬浮玻璃胶囊', desc: '现代 macOS 悬浮圆角托盘' },
]

export function getMaterialMeta(id: GlassMaterial): MaterialMeta {
  return MATERIAL_OPTIONS.find((m) => m.id === id) ?? MATERIAL_OPTIONS[0]
}

export interface HoverEffectMeta {
  id: HoverEffect
  name: string
  desc: string
}

export const HOVER_EFFECT_OPTIONS: HoverEffectMeta[] = [
  { id: 'macos-wave', name: '波浪放大', desc: 'macOS 邻近联动平滑放大' },
  { id: 'jelly-bounce', name: '液态果冻', desc: '悬停 Q 弹果冻跃起拉伸' },
  { id: 'float-glow', name: '静谧悬浮', desc: '稳定不挤邻居 · 底部光晕' },
  { id: 'tilt-3d', name: '3D 灵动微倾', desc: '随鼠标角度立体透视反光' },
  { id: 'minimal-scale', name: '克制微缩放', desc: '简洁干脆的轻度呼吸放大' },
]

export interface FolderIconAnimationMeta {
  id: FolderIconAnimation
  name: string
  shortName: string
  desc: string
}

export const FOLDER_ICON_ANIMATION_OPTIONS: FolderIconAnimationMeta[] = [
  {
    id: 'flap-3d',
    name: '3D 翻盖吐卡',
    shortName: '3D 翻盖',
    desc: '文件夹前盖 3D 掀开，内部 3 张预览卡片扇形弹出',
  },
  {
    id: 'ios-shrink',
    name: '液态柔缩光晕',
    shortName: '液态柔缩',
    desc: '图标轻柔微缩并点亮柔光，像融进上方气泡框',
  },
  {
    id: 'genie-beam',
    name: '神灯漏斗光束',
    shortName: '漏斗光束',
    desc: '开口微倾并向上升起柔光漏斗光柱',
  },
  {
    id: 'minimal',
    name: '简约静默',
    shortName: '静默',
    desc: '图标保持沉稳不动，仅点亮底部状态指示条',
  },
]

export function getFolderIconAnimationMeta(id: FolderIconAnimation): FolderIconAnimationMeta {
  return (
    FOLDER_ICON_ANIMATION_OPTIONS.find((f) => f.id === id) ?? FOLDER_ICON_ANIMATION_OPTIONS[0]
  )
}

export type ActiveDrawerAnimation =
  | 'gsap-flip'
  | 'genie-webgl'
  | 'gsap-elastic'
  | 'gsap-ribbon'
  | 'gsap-3d-flip'
  | 'macos-fan'
  | 'gsap-snappy'

export function normalizeDrawerAnimation(id: DrawerAnimation | string | undefined): ActiveDrawerAnimation {
  switch (id) {
    case 'gsap-flip':
    case 'ios-morph':
    case 'liquid-pop':
      return 'gsap-flip'
    case 'genie-webgl':
    case 'genie-snapdom':
    case 'genie-funnel':
      return 'genie-webgl'
    case 'gsap-elastic':
    case 'bubble-jelly':
      return 'gsap-elastic'
    case 'gsap-ribbon':
    case 'bubble-ribbon':
      return 'gsap-ribbon'
    case 'gsap-3d-flip':
    case 'bubble-unfold':
    case 'flap-flyout':
      return 'gsap-3d-flip'
    case 'macos-fan':
      return 'macos-fan'
    case 'gsap-snappy':
    case 'snappy-fade':
    case 'smooth-slide':
    case 'blur-bloom':
    case 'bubble-float':
      return 'gsap-snappy'
    default:
      return 'gsap-flip'
  }
}

export interface DrawerAnimationMeta {
  id: ActiveDrawerAnimation
  name: string
  shortName: string
  desc: string
  category: 'bubble' | 'classic'
  badge?: string
}

export const DRAWER_ANIMATION_OPTIONS: DrawerAnimationMeta[] = [
  // === 开源引擎驱动 · 气泡框展开动效（5 款） ===
  {
    id: 'gsap-flip',
    name: 'GSAP Flip 液态展开',
    shortName: 'GSAP Flip',
    desc: 'gsap/Flip 插件 · 从图标位置无缝形变展开',
    category: 'bubble',
    badge: '推荐',
  },
  {
    id: 'genie-webgl',
    name: 'WebGL 真·神灯效果',
    shortName: 'WebGL 神灯',
    desc: 'genie-web 网格变形 · <4ms 极速液态对齐与无缝交接',
    category: 'bubble',
    badge: 'WebGL',
  },
  {
    id: 'gsap-elastic',
    name: 'GSAP 弹性果冻',
    shortName: 'GSAP 果冻',
    desc: 'GSAP 弹性曲线 + 居中错峰涌出',
    category: 'bubble',
  },
  {
    id: 'gsap-ribbon',
    name: 'GSAP 丝带舒展',
    shortName: 'GSAP 丝带',
    desc: 'GSAP Expo 极速横向展开 · 图标波浪入场',
    category: 'bubble',
  },
  {
    id: 'gsap-3d-flip',
    name: 'GSAP 3D 翻折',
    shortName: 'GSAP 3D',
    desc: 'GSAP 3D 透视翻转立起 · 立体纵深感',
    category: 'bubble',
  },
  // === 特殊视图 & 极速模式（2 款） ===
  {
    id: 'macos-fan',
    name: 'GSAP 弧形折扇',
    shortName: '弧形折扇',
    desc: 'GSAP 驱动的经典 macOS Stacks 弧线扇形展开',
    category: 'classic',
  },
  {
    id: 'gsap-snappy',
    name: 'GSAP 极速闪现',
    shortName: '极速闪现',
    desc: 'GSAP Power3 零拖泥带水，极致效率',
    category: 'classic',
  },
]

export function getDrawerAnimationMeta(id: DrawerAnimation): DrawerAnimationMeta {
  const normalized = normalizeDrawerAnimation(id)
  return DRAWER_ANIMATION_OPTIONS.find((d) => d.id === normalized) ?? DRAWER_ANIMATION_OPTIONS[0]
}

export interface MotionFeelMeta {
  id: MotionFeel
  name: string
  desc: string
  spring: { stiffness: number; damping: number; mass: number; restDelta: number; restSpeed: number }
  dockSpring: { stiffness: number; damping: number; mass: number; restDelta: number; restSpeed: number }
  fastExit: { duration: number; ease: [number, number, number, number] }
  pointerSpring: { stiffness: number; damping: number; mass: number; restDelta: number; restSpeed: number }
}

export const MOTION_FEEL_OPTIONS: MotionFeelMeta[] = [
  {
    id: 'silky',
    name: '丝滑柔顺',
    desc: '如水顺滑',
    spring: { stiffness: 360, damping: 28, mass: 0.76, restDelta: 0.002, restSpeed: 0.01 },
    dockSpring: { stiffness: 260, damping: 16.5, mass: 0.22, restDelta: 0.002, restSpeed: 0.01 },
    fastExit: { duration: 0.13, ease: [0.32, 0.72, 0, 1] },
    pointerSpring: { stiffness: 440, damping: 32, mass: 0.68, restDelta: 0.2, restSpeed: 0.5 },
  },
  {
    id: 'bouncy',
    name: 'Q 弹灵动',
    desc: '苹果果冻感',
    spring: { stiffness: 440, damping: 20, mass: 0.68, restDelta: 0.002, restSpeed: 0.01 },
    dockSpring: { stiffness: 340, damping: 14, mass: 0.22, restDelta: 0.002, restSpeed: 0.01 },
    fastExit: { duration: 0.12, ease: [0.32, 0.72, 0, 1] },
    pointerSpring: { stiffness: 500, damping: 25, mass: 0.62, restDelta: 0.2, restSpeed: 0.5 },
  },
  {
    id: 'crisp',
    name: '跟手利落',
    desc: '指哪打哪',
    spring: { stiffness: 580, damping: 38, mass: 0.58, restDelta: 0.002, restSpeed: 0.01 },
    dockSpring: { stiffness: 480, damping: 22, mass: 0.2, restDelta: 0.002, restSpeed: 0.01 },
    fastExit: { duration: 0.095, ease: [0.32, 0.72, 0, 1] },
    pointerSpring: { stiffness: 660, damping: 40, mass: 0.55, restDelta: 0.2, restSpeed: 0.5 },
  },
]

export function getMotionFeel(id: MotionFeel): MotionFeelMeta {
  return MOTION_FEEL_OPTIONS.find((m) => m.id === id) ?? MOTION_FEEL_OPTIONS[0]
}

export function getCornerRadiusClass(style: CornerStyle, kind: 'dock' | 'drawer' | 'panel'): string {
  if (style === 'pill') {
    return kind === 'dock' ? 'rounded-[34px]' : 'rounded-[28px]'
  }
  if (style === 'sharp') {
    return kind === 'dock' ? 'rounded-[15px]' : 'rounded-[14px]'
  }
  return kind === 'dock' ? 'rounded-[24px]' : 'rounded-[22px]'
}

export function getPointerStyle(
  material: GlassMaterial,
  resolvedMode: ResolvedColorMode,
  opacity: number
): { background: string; edgeStroke: string } {
  const isLight = resolvedMode === 'light'
  const a = Math.max(0.32, Math.min(0.95, opacity + 0.16))

  if (material === 'obsidian-ceramic') {
    return isLight
      ? { background: `rgba(246, 248, 252, ${Math.min(0.97, a + 0.2)})`, edgeStroke: 'rgba(15, 23, 42, 0.16)' }
      : { background: `rgba(18, 20, 24, ${Math.min(0.97, a + 0.2)})`, edgeStroke: 'rgba(255, 255, 255, 0.22)' }
  }

  if (material === 'crystal-clear' || material === 'ios-liquid') {
    return isLight
      ? { background: `rgba(255, 255, 255, ${Math.max(0.42, opacity * 0.85)})`, edgeStroke: 'rgba(255, 255, 255, 0.95)' }
      : { background: `rgba(24, 32, 48, ${Math.max(0.38, opacity * 0.85)})`, edgeStroke: 'rgba(255, 255, 255, 0.62)' }
  }

  if (material === 'liquid-mercury') {
    return isLight
      ? { background: `rgba(248, 250, 252, ${Math.max(0.55, a)})`, edgeStroke: 'rgba(255, 255, 255, 0.98)' }
      : { background: `rgba(38, 46, 62, ${Math.max(0.5, a)})`, edgeStroke: 'rgba(241, 245, 249, 0.78)' }
  }

  if (material === 'liquid-prism' || material === 'aurora-prism') {
    return isLight
      ? { background: `rgba(238, 240, 255, ${a})`, edgeStroke: 'rgba(167, 139, 250, 0.58)' }
      : { background: `rgba(34, 26, 60, ${a})`, edgeStroke: 'rgba(196, 181, 253, 0.65)' }
  }

  if (material === 'mica-silk' || material === 'frosted-acrylic') {
    return isLight
      ? { background: `rgba(244, 246, 250, ${Math.min(0.92, a + 0.14)})`, edgeStroke: 'rgba(15, 23, 42, 0.12)' }
      : { background: `rgba(24, 27, 35, ${Math.min(0.92, a + 0.14)})`, edgeStroke: 'rgba(255, 255, 255, 0.18)' }
  }

  // liquid-frost
  return isLight
    ? { background: `rgba(245, 249, 255, ${Math.min(0.9, a + 0.12)})`, edgeStroke: 'rgba(255, 255, 255, 0.92)' }
    : { background: `rgba(26, 34, 50, ${Math.min(0.9, a + 0.12)})`, edgeStroke: 'rgba(224, 242, 254, 0.48)' }
}
