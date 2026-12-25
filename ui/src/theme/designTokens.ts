import type {
  ColorMode,
  CornerStyle,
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

export interface MaterialMeta {
  id: GlassMaterial
  name: string
  tagline: string
  swatchDark: string
  swatchLight: string
  usesRefraction: boolean
  usesGrain: boolean
  usesAurora: boolean
  blurMultiplier: number
  saturatePercent: number
}

export const MATERIAL_OPTIONS: MaterialMeta[] = [
  {
    id: 'liquid-glass',
    name: '液态玻璃',
    tagline: '光学折射 · 弧面高光',
    swatchDark: 'linear-gradient(135deg, rgba(125,211,252,0.55), rgba(30,41,59,0.92), rgba(167,139,250,0.45))',
    swatchLight: 'linear-gradient(135deg, rgba(255,255,255,0.95), rgba(186,230,253,0.75), rgba(233,213,255,0.72))',
    usesRefraction: true,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1.0,
    saturatePercent: 185,
  },
  {
    id: 'crystal-clear',
    name: '晶透水晶',
    tagline: '超高通透 · 钻切细边',
    swatchDark: 'linear-gradient(135deg, rgba(255,255,255,0.34), rgba(15,23,42,0.45), rgba(186,230,253,0.3))',
    swatchLight: 'linear-gradient(135deg, rgba(255,255,255,0.82), rgba(224,242,254,0.48), rgba(255,255,255,0.72))',
    usesRefraction: true,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.55,
    saturatePercent: 160,
  },
  {
    id: 'frosted-acrylic',
    name: '磨砂亚克力',
    tagline: 'Win11 颗粒 · 柔雾质感',
    swatchDark: 'linear-gradient(135deg, rgba(51,56,68,0.92), rgba(24,26,32,0.96))',
    swatchLight: 'linear-gradient(135deg, rgba(248,250,252,0.92), rgba(226,232,240,0.88))',
    usesRefraction: false,
    usesGrain: true,
    usesAurora: false,
    blurMultiplier: 1.35,
    saturatePercent: 135,
  },
  {
    id: 'mica-silk',
    name: '丝绸云母',
    tagline: '大半径晕染 · 护眼丝绒',
    swatchDark: 'linear-gradient(135deg, rgba(39,46,66,0.92), rgba(24,28,42,0.95), rgba(49,46,72,0.9))',
    swatchLight: 'linear-gradient(135deg, rgba(244,247,252,0.94), rgba(235,241,250,0.9), rgba(245,240,252,0.92))',
    usesRefraction: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 1.9,
    saturatePercent: 215,
  },
  {
    id: 'aurora-prism',
    name: '极光棱镜',
    tagline: '流光幻彩 · 折射微芒',
    swatchDark: 'linear-gradient(135deg, rgba(56,189,248,0.6), rgba(139,92,246,0.58), rgba(244,114,182,0.48))',
    swatchLight: 'linear-gradient(135deg, rgba(186,230,253,0.88), rgba(221,214,254,0.86), rgba(251,207,232,0.85))',
    usesRefraction: true,
    usesGrain: false,
    usesAurora: true,
    blurMultiplier: 1.05,
    saturatePercent: 195,
  },
  {
    id: 'obsidian-ceramic',
    name: '曜石 / 冰瓷',
    tagline: '温润高对比 · 极清文字',
    swatchDark: 'linear-gradient(145deg, rgba(36,38,44,0.96), rgba(12,13,16,0.98))',
    swatchLight: 'linear-gradient(145deg, rgba(255,255,255,0.98), rgba(236,240,246,0.95))',
    usesRefraction: false,
    usesGrain: false,
    usesAurora: false,
    blurMultiplier: 0.85,
    saturatePercent: 115,
  },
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
  desc: string
}

export const DRAWER_ANIMATION_OPTIONS: DrawerAnimationMeta[] = [
  { id: 'liquid-pop', name: '液态涌出', desc: '从分组图标位置弹性生长' },
  { id: 'smooth-slide', name: '波浪滑升', desc: '平滑上滑 · 图标依次浮现' },
  { id: 'blur-bloom', name: '柔焦绽放', desc: '光学失焦淡入，极富景深' },
  { id: 'snappy-fade', name: '极速闪现', desc: '零拖泥带水，极致效率' },
]

export interface MotionFeelMeta {
  id: MotionFeel
  name: string
  desc: string
  /** Overlay & drawer entrance spring */
  spring: { stiffness: number; damping: number; mass: number; restDelta: number; restSpeed: number }
  /** Pure-GPU dock magnification & neighbor-push spring (unitless scale / px) */
  dockSpring: { stiffness: number; damping: number; mass: number; restDelta: number; restSpeed: number }
  /** Crisp asymmetric Apple HIG exit curve */
  fastExit: { duration: number; ease: [number, number, number, number] }
  /** Snappy pointer-arrow & indicator tracking spring */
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
  const a = Math.max(0.42, Math.min(0.95, opacity + 0.12))

  if (material === 'obsidian-ceramic') {
    return isLight
      ? { background: `rgba(246, 248, 252, ${Math.min(0.96, a + 0.1)})`, edgeStroke: 'rgba(15, 23, 42, 0.16)' }
      : { background: `rgba(18, 20, 24, ${Math.min(0.96, a + 0.1)})`, edgeStroke: 'rgba(255, 255, 255, 0.22)' }
  }

  if (material === 'crystal-clear') {
    return isLight
      ? { background: `rgba(255, 255, 255, ${Math.max(0.44, opacity * 0.68)})`, edgeStroke: 'rgba(255, 255, 255, 0.92)' }
      : { background: `rgba(22, 30, 46, ${Math.max(0.4, opacity * 0.65)})`, edgeStroke: 'rgba(255, 255, 255, 0.52)' }
  }

  if (material === 'aurora-prism') {
    return isLight
      ? { background: `rgba(236, 238, 255, ${a})`, edgeStroke: 'rgba(167, 139, 250, 0.5)' }
      : { background: `rgba(34, 24, 58, ${a})`, edgeStroke: 'rgba(216, 180, 254, 0.55)' }
  }

  if (material === 'mica-silk') {
    return isLight
      ? { background: `rgba(240, 244, 250, ${a})`, edgeStroke: 'rgba(15, 23, 42, 0.12)' }
      : { background: `rgba(26, 30, 42, ${a})`, edgeStroke: 'rgba(255, 255, 255, 0.2)' }
  }

  if (material === 'frosted-acrylic') {
    return isLight
      ? { background: `rgba(244, 246, 250, ${a})`, edgeStroke: 'rgba(15, 23, 42, 0.12)' }
      : { background: `rgba(22, 24, 30, ${a})`, edgeStroke: 'rgba(255, 255, 255, 0.18)' }
  }

  // liquid-glass default
  return isLight
    ? { background: `rgba(242, 248, 255, ${a})`, edgeStroke: 'rgba(255, 255, 255, 0.9)' }
    : { background: `rgba(22, 28, 42, ${a})`, edgeStroke: 'rgba(186, 230, 253, 0.36)' }
}
