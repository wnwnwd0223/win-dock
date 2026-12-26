import type {
  ColorMode,
  CornerStyle,
  DockStyle,
  DrawerAnimation,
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
}

export interface MaterialMeta {
  id: GlassMaterial
  name: string
  tagline: string
  category: 'liquid' | 'classic'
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
  // === 手机级液态玻璃系列（4 款） ===
  {
    id: 'ios-liquid',
    name: 'iOS 26 液态滴',
    tagline: '凸透镜弯边 · 极透菲涅尔',
    category: 'liquid',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.68) 0%, rgba(56,189,248,0.34) 36%, rgba(15,23,42,0.55) 68%, rgba(255,255,255,0.48) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(186,230,253,0.58) 45%, rgba(255,255,255,0.88) 100%)',
    refractKind: 'lens',
    usesFresnelRim: true,
    usesCaustic: true,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.65,
    saturatePercent: 215,
    tintScale: 0.56,
    preset: {
      glassOpacity: 0.28,
      blurStrength: 6,
      refractionStrength: 24,
      dispersionStrength: 26,
      specularIntensity: 115,
      saturationBoost: 220,
    },
  },
  {
    id: 'liquid-mercury',
    name: '水银流态镜',
    tagline: '强镜面高光 · 液态银边',
    category: 'liquid',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.88) 0%, rgba(148,163,184,0.42) 38%, rgba(30,41,59,0.68) 72%, rgba(226,232,240,0.72) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,1) 0%, rgba(203,213,225,0.62) 48%, rgba(248,250,252,0.95) 100%)',
    refractKind: 'lens',
    usesFresnelRim: true,
    usesCaustic: true,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.78,
    saturatePercent: 175,
    tintScale: 0.64,
    preset: {
      glassOpacity: 0.38,
      blurStrength: 8,
      refractionStrength: 22,
      dispersionStrength: 16,
      specularIntensity: 140,
      saturationBoost: 175,
    },
  },
  {
    id: 'liquid-prism',
    name: '棱镜彩虹滴',
    tagline: 'RGB 边缘色散 · 晶钻折射',
    category: 'liquid',
    swatchDark:
      'linear-gradient(135deg, rgba(244,114,182,0.62) 0%, rgba(56,189,248,0.58) 48%, rgba(167,139,250,0.62) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(251,207,232,0.88) 0%, rgba(186,230,253,0.88) 50%, rgba(221,214,254,0.88) 100%)',
    refractKind: 'prism',
    usesFresnelRim: true,
    usesCaustic: true,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.58,
    saturatePercent: 235,
    tintScale: 0.52,
    preset: {
      glassOpacity: 0.24,
      blurStrength: 4,
      refractionStrength: 28,
      dispersionStrength: 88,
      specularIntensity: 125,
      saturationBoost: 245,
    },
  },
  {
    id: 'liquid-frost',
    name: '柔雾液态镜',
    tagline: '曲面折射 · 柔雾护眼清字',
    category: 'liquid',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.44) 0%, rgba(30,41,59,0.78) 55%, rgba(186,230,253,0.36) 100%)',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,0.94) 0%, rgba(226,232,240,0.78) 55%, rgba(255,255,255,0.9) 100%)',
    refractKind: 'lens',
    usesFresnelRim: true,
    usesCaustic: true,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1.2,
    saturatePercent: 185,
    tintScale: 0.86,
    preset: {
      glassOpacity: 0.54,
      blurStrength: 18,
      refractionStrength: 20,
      dispersionStrength: 18,
      specularIntensity: 95,
      saturationBoost: 185,
    },
  },
  // === 经典桌面玻璃系列（5 款） ===
  {
    id: 'crystal-clear',
    name: '晶透水晶',
    tagline: '超低雾度 · 钻切细边',
    category: 'classic',
    swatchDark:
      'linear-gradient(135deg, rgba(255,255,255,0.34), rgba(15,23,42,0.45), rgba(186,230,253,0.3))',
    swatchLight:
      'linear-gradient(135deg, rgba(255,255,255,0.82), rgba(224,242,254,0.48), rgba(255,255,255,0.72))',
    refractKind: 'lens',
    usesFresnelRim: false,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.45,
    saturatePercent: 170,
    tintScale: 0.48,
    preset: {
      glassOpacity: 0.16,
      blurStrength: 2,
      refractionStrength: 16,
      dispersionStrength: 10,
      specularIntensity: 105,
      saturationBoost: 175,
    },
  },
  {
    id: 'frosted-acrylic',
    name: '磨砂亚克力',
    tagline: 'Win11 颗粒 · 柔雾质感',
    category: 'classic',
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
      specularIntensity: 55,
      saturationBoost: 135,
    },
  },
  {
    id: 'mica-silk',
    name: '丝绸云母',
    tagline: '大半径晕染 · 护眼丝绒',
    category: 'classic',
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
    saturatePercent: 215,
    tintScale: 1.15,
    preset: {
      glassOpacity: 0.72,
      blurStrength: 34,
      refractionStrength: 0,
      dispersionStrength: 0,
      specularIntensity: 45,
      saturationBoost: 215,
    },
  },
  {
    id: 'aurora-prism',
    name: '极光棱镜',
    tagline: '流光幻彩 · 呼吸极光',
    category: 'classic',
    swatchDark:
      'linear-gradient(135deg, rgba(56,189,248,0.6), rgba(139,92,246,0.58), rgba(244,114,182,0.48))',
    swatchLight:
      'linear-gradient(135deg, rgba(186,230,253,0.88), rgba(221,214,254,0.86), rgba(251,207,232,0.85))',
    refractKind: 'prism',
    usesFresnelRim: true,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: true,
    blurMultiplier: 1.0,
    saturatePercent: 205,
    tintScale: 0.78,
    preset: {
      glassOpacity: 0.44,
      blurStrength: 12,
      refractionStrength: 20,
      dispersionStrength: 62,
      specularIntensity: 110,
      saturationBoost: 210,
    },
  },
  {
    id: 'obsidian-ceramic',
    name: '曜石 / 冰瓷',
    tagline: '温润高对比 · 极清文字',
    category: 'classic',
    swatchDark: 'linear-gradient(145deg, rgba(36,38,44,0.96), rgba(12,13,16,0.98))',
    swatchLight: 'linear-gradient(145deg, rgba(255,255,255,0.98), rgba(236,240,246,0.95))',
    refractKind: 'none',
    usesFresnelRim: false,
    usesCaustic: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.9,
    saturatePercent: 115,
    tintScale: 1.45,
    preset: {
      glassOpacity: 0.88,
      blurStrength: 12,
      refractionStrength: 0,
      dispersionStrength: 0,
      specularIntensity: 40,
      saturationBoost: 115,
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

export interface DrawerAnimationMeta {
  id: DrawerAnimation
  name: string
  shortName: string
  desc: string
  category: 'folder' | 'classic'
  badge?: string
}

export const DRAWER_ANIMATION_OPTIONS: DrawerAnimationMeta[] = [
  // === 旗舰文件夹展开全家桶（4 款） ===
  {
    id: 'ios-morph',
    name: 'iOS 液态变身',
    shortName: 'iOS 变身',
    desc: '文件夹无缝放大成液态玻璃面板，收起缩回图标',
    category: 'folder',
    badge: '新',
  },
  {
    id: 'flap-flyout',
    name: '3D 翻盖吐卡',
    shortName: '3D 翻盖',
    desc: '前盖 3D 掀开吐出卡片 · 图标从开口放射落位',
    category: 'folder',
    badge: '新',
  },
  {
    id: 'macos-fan',
    name: 'macOS 弧形折扇',
    shortName: '弧形折扇',
    desc: '经典 Stacks 弧线扇形甩出 · 支持一键切网格',
    category: 'folder',
    badge: '新',
  },
  {
    id: 'genie-funnel',
    name: '神灯漏斗涌出',
    shortName: '神灯漏斗',
    desc: '从文件夹窄口透视吹胀展开 · 关闭漏斗吸回',
    category: 'folder',
    badge: '新',
  },
  // === 经典气泡抽屉动效（4 款） ===
  {
    id: 'liquid-pop',
    name: '液态涌出',
    shortName: '液态涌出',
    desc: '从分组图标位置弹性生长',
    category: 'classic',
  },
  {
    id: 'smooth-slide',
    name: '波浪滑升',
    shortName: '波浪滑升',
    desc: '平滑上滑 · 图标依次浮现',
    category: 'classic',
  },
  {
    id: 'blur-bloom',
    name: '柔焦绽放',
    shortName: '柔焦绽放',
    desc: '柔光景深淡入，极富层次',
    category: 'classic',
  },
  {
    id: 'snappy-fade',
    name: '极速闪现',
    shortName: '极速闪现',
    desc: '零拖泥带水，极致效率',
    category: 'classic',
  },
]

export function getDrawerAnimationMeta(id: DrawerAnimation): DrawerAnimationMeta {
  return DRAWER_ANIMATION_OPTIONS.find((d) => d.id === id) ?? DRAWER_ANIMATION_OPTIONS[0]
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
