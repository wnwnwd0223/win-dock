import type {
  ColorMode,
  CornerStyle,
  DockStyle,
  DrawerAnimation,
  FolderIconAnimation,
  GlassMaterial,
  HoverEffect,
  MotionFeel,
  PerformanceMode,
  ResolvedColorMode,
} from '../types/dock'

export const resolveColorMode = (mode: ColorMode, isSystemLight: boolean): ResolvedColorMode =>
  mode === 'system' ? (isSystemLight ? 'light' : 'dark') : mode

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
  usesGrain: boolean
  saturatePercent: number
  preset: MaterialOpticalPreset
}

export const MATERIAL_OPTIONS: MaterialMeta[] = [
  {
    id: 'ios-liquid', name: '官方默认水滴', tagline: 'standard · 极透弯边 · 官网同款',
    category: 'liquid', liquidMode: 'standard', refractKind: 'lens', usesGrain: false, saturatePercent: 140,
    swatchDark: 'linear-gradient(135deg, rgba(255,255,255,0.68) 0%, rgba(56,189,248,0.34) 36%, rgba(15,23,42,0.55) 68%, rgba(255,255,255,0.48) 100%)',
    swatchLight: 'linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(186,230,253,0.58) 45%, rgba(255,255,255,0.88) 100%)',
    preset: { glassOpacity: 0, blurStrength: 6, refractionStrength: 70, dispersionStrength: 20, specularIntensity: 100, saturationBoost: 140, glassElasticity: 0.12 },
  },
  {
    id: 'liquid-mercury', name: 'Apple 凸镜高光', tagline: 'prominent · 强凸边折射 · 晶钻亮框',
    category: 'liquid', liquidMode: 'prominent', refractKind: 'lens', usesGrain: false, saturatePercent: 155,
    swatchDark: 'linear-gradient(135deg, rgba(255,255,255,0.88) 0%, rgba(148,163,184,0.42) 38%, rgba(30,41,59,0.68) 72%, rgba(226,232,240,0.72) 100%)',
    swatchLight: 'linear-gradient(135deg, rgba(255,255,255,1) 0%, rgba(203,213,225,0.62) 48%, rgba(248,250,252,0.95) 100%)',
    preset: { glassOpacity: 0, blurStrength: 5, refractionStrength: 85, dispersionStrength: 25, specularIntensity: 115, saturationBoost: 155, glassElasticity: 0.16 },
  },
  {
    id: 'liquid-prism', name: '棱镜水波折射', tagline: 'polar · 径向弯曲 · 彩虹 RGB 色散',
    category: 'liquid', liquidMode: 'polar', refractKind: 'prism', usesGrain: false, saturatePercent: 170,
    swatchDark: 'linear-gradient(135deg, rgba(244,114,182,0.62) 0%, rgba(56,189,248,0.58) 48%, rgba(167,139,250,0.62) 100%)',
    swatchLight: 'linear-gradient(135deg, rgba(251,207,232,0.88) 0%, rgba(186,230,253,0.88) 50%, rgba(221,214,254,0.88) 100%)',
    preset: { glassOpacity: 0, blurStrength: 4, refractionStrength: 90, dispersionStrength: 40, specularIntensity: 110, saturationBoost: 170, glassElasticity: 0.14 },
  },
  {
    id: 'liquid-frost', name: 'SDF 拟真液态镜', tagline: 'shader · 官方 SDF 数学曲面折射',
    category: 'liquid', liquidMode: 'shader', refractKind: 'lens', usesGrain: false, saturatePercent: 145,
    swatchDark: 'linear-gradient(135deg, rgba(255,255,255,0.52) 0%, rgba(30,41,59,0.62) 55%, rgba(186,230,253,0.44) 100%)',
    swatchLight: 'linear-gradient(135deg, rgba(255,255,255,0.94) 0%, rgba(226,232,240,0.72) 55%, rgba(255,255,255,0.9) 100%)',
    preset: { glassOpacity: 0, blurStrength: 7, refractionStrength: 75, dispersionStrength: 20, specularIntensity: 105, saturationBoost: 145, glassElasticity: 0.12 },
  },
  {
    id: 'frosted-acrylic', name: '磨砂亚克力（护眼）', tagline: 'Win11 细腻磨砂 · 复杂壁纸极清文字',
    category: 'classic', liquidMode: 'standard', refractKind: 'none', usesGrain: true, saturatePercent: 135,
    swatchDark: 'linear-gradient(135deg, rgba(51,56,68,0.92), rgba(24,26,32,0.96))',
    swatchLight: 'linear-gradient(135deg, rgba(248,250,252,0.92), rgba(226,232,240,0.88))',
    preset: { glassOpacity: 0.68, blurStrength: 24, refractionStrength: 0, dispersionStrength: 0, specularIntensity: 60, saturationBoost: 135, glassElasticity: 0 },
  },
  {
    id: 'mica-silk', name: '丝绸云母（护眼）', tagline: '大半径柔光晕染 · 温润低对比护眼',
    category: 'classic', liquidMode: 'standard', refractKind: 'none', usesGrain: false, saturatePercent: 190,
    swatchDark: 'linear-gradient(135deg, rgba(39,46,66,0.92), rgba(24,28,42,0.95), rgba(49,46,72,0.9))',
    swatchLight: 'linear-gradient(135deg, rgba(244,247,252,0.94), rgba(235,241,250,0.9), rgba(245,240,252,0.92))',
    preset: { glassOpacity: 0.72, blurStrength: 34, refractionStrength: 0, dispersionStrength: 0, specularIntensity: 50, saturationBoost: 190, glassElasticity: 0 },
  },
]

export const DOCK_STYLE_OPTIONS: { id: DockStyle; name: string; desc: string }[] = [
  { id: 'glass-shelf', name: '3D 玻璃台面', desc: '图标立在玻璃桌面上 · 软媒经典质感' },
  { id: 'floating-pill', name: '悬浮玻璃胶囊', desc: '现代 macOS 悬浮圆角托盘' },
]

export const PERFORMANCE_MODE_OPTIONS: { id: PerformanceMode; name: string; desc: string }[] = [
  { id: 'auto', name: '智能自适应', desc: '按 CPU / 内存 / 电源自动降载保流畅' },
  { id: 'high', name: '始终满血', desc: '全时保留液态折射、倒影与 30fps 玻璃' },
  { id: 'eco', name: '始终节能', desc: '常驻极简轻量动效与零后台抓屏' },
]

export const getMaterialMeta = (id: GlassMaterial): MaterialMeta =>
  MATERIAL_OPTIONS.find((m) => m.id === id) ?? MATERIAL_OPTIONS[0]

export const HOVER_EFFECT_OPTIONS: { id: HoverEffect; name: string; desc: string }[] = [
  { id: 'macos-wave', name: '波浪放大', desc: 'macOS 邻近联动平滑放大' },
  { id: 'jelly-bounce', name: '液态果冻', desc: '悬停 Q 弹果冻跃起拉伸' },
  { id: 'float-glow', name: '静谧悬浮', desc: '稳定不挤邻居 · 底部光晕' },
  { id: 'tilt-3d', name: '3D 灵动微倾', desc: '随鼠标角度立体透视反光' },
  { id: 'minimal-scale', name: '克制微缩放', desc: '简洁干脆的轻度呼吸放大' },
]

export const FOLDER_ICON_ANIMATION_OPTIONS: {
  id: FolderIconAnimation
  name: string
  shortName: string
  desc: string
}[] = [
  { id: 'flap-3d', name: '3D 翻盖吐卡', shortName: '3D 翻盖', desc: '文件夹前盖 3D 掀开，内部 3 张预览卡片扇形弹出' },
  { id: 'ios-shrink', name: '液态柔缩光晕', shortName: '液态柔缩', desc: '图标轻柔微缩并点亮柔光，像融进上方气泡框' },
  { id: 'genie-beam', name: '神灯漏斗光束', shortName: '漏斗光束', desc: '开口微倾并向上升起柔光漏斗光柱' },
  { id: 'minimal', name: '简约静默', shortName: '静默', desc: '图标保持沉稳不动，仅点亮底部状态指示条' },
]

export type ActiveDrawerAnimation =
  | 'gsap-flip'
  | 'genie-webgl'
  | 'gsap-elastic'
  | 'gsap-ribbon'
  | 'gsap-3d-flip'
  | 'macos-fan'
  | 'gsap-snappy'

const DRAWER_ANIM_ALIAS: Record<string, ActiveDrawerAnimation> = {
  'gsap-flip': 'gsap-flip', 'ios-morph': 'gsap-flip', 'liquid-pop': 'gsap-flip',
  'genie-webgl': 'genie-webgl', 'genie-snapdom': 'genie-webgl', 'genie-funnel': 'genie-webgl',
  'gsap-elastic': 'gsap-elastic', 'bubble-jelly': 'gsap-elastic',
  'gsap-ribbon': 'gsap-ribbon', 'bubble-ribbon': 'gsap-ribbon',
  'gsap-3d-flip': 'gsap-3d-flip', 'bubble-unfold': 'gsap-3d-flip', 'flap-flyout': 'gsap-3d-flip',
  'macos-fan': 'macos-fan',
  'gsap-snappy': 'gsap-snappy', 'snappy-fade': 'gsap-snappy', 'smooth-slide': 'gsap-snappy', 'blur-bloom': 'gsap-snappy', 'bubble-float': 'gsap-snappy',
}

export const normalizeDrawerAnimation = (id: DrawerAnimation | string | undefined): ActiveDrawerAnimation =>
  (id && DRAWER_ANIM_ALIAS[id]) || 'gsap-flip'

export interface DrawerAnimationMeta {
  id: ActiveDrawerAnimation
  name: string
  shortName: string
  desc: string
  category: 'bubble' | 'classic'
  badge?: string
}

export const DRAWER_ANIMATION_OPTIONS: DrawerAnimationMeta[] = [
  { id: 'gsap-flip', name: 'GSAP Flip 液态展开', shortName: 'GSAP Flip', desc: 'gsap/Flip 插件 · 从图标位置无缝形变展开', category: 'bubble', badge: '推荐' },
  { id: 'genie-webgl', name: 'WebGL 真·神灯效果', shortName: 'WebGL 神灯', desc: 'genie-web 网格变形 · <4ms 极速液态对齐与无缝交接', category: 'bubble', badge: 'WebGL' },
  { id: 'gsap-elastic', name: 'GSAP 弹性果冻', shortName: 'GSAP 果冻', desc: 'GSAP 弹性曲线 + 居中错峰涌出', category: 'bubble' },
  { id: 'gsap-ribbon', name: 'GSAP 丝带舒展', shortName: 'GSAP 丝带', desc: 'GSAP Expo 极速横向展开 · 图标波浪入场', category: 'bubble' },
  { id: 'gsap-3d-flip', name: 'GSAP 3D 翻折', shortName: 'GSAP 3D', desc: 'GSAP 3D 透视翻转立起 · 立体纵深感', category: 'bubble' },
  { id: 'macos-fan', name: 'GSAP 弧形折扇', shortName: '弧形折扇', desc: 'GSAP 驱动的经典 macOS Stacks 弧线扇形展开', category: 'classic' },
  { id: 'gsap-snappy', name: 'GSAP 极速闪现', shortName: '极速闪现', desc: 'GSAP Power3 零拖泥带水，极致效率', category: 'classic' },
]

export const getDrawerAnimationMeta = (id: DrawerAnimation): DrawerAnimationMeta =>
  DRAWER_ANIMATION_OPTIONS.find((d) => d.id === normalizeDrawerAnimation(id)) ?? DRAWER_ANIMATION_OPTIONS[0]

type SpringSpec = { stiffness: number; damping: number; mass: number; restDelta: number; restSpeed: number }

export interface MotionFeelMeta {
  id: MotionFeel
  name: string
  desc: string
  spring: SpringSpec
  dockSpring: SpringSpec
  fastExit: { duration: number; ease: [number, number, number, number] }
  pointerSpring: SpringSpec
}

export const MOTION_FEEL_OPTIONS: MotionFeelMeta[] = [
  {
    id: 'silky', name: '丝滑柔顺', desc: '如水顺滑',
    spring: { stiffness: 360, damping: 28, mass: 0.76, restDelta: 0.002, restSpeed: 0.01 },
    dockSpring: { stiffness: 260, damping: 16.5, mass: 0.22, restDelta: 0.002, restSpeed: 0.01 },
    fastExit: { duration: 0.13, ease: [0.32, 0.72, 0, 1] },
    pointerSpring: { stiffness: 440, damping: 32, mass: 0.68, restDelta: 0.2, restSpeed: 0.5 },
  },
  {
    id: 'bouncy', name: 'Q 弹灵动', desc: '苹果果冻感',
    spring: { stiffness: 440, damping: 20, mass: 0.68, restDelta: 0.002, restSpeed: 0.01 },
    dockSpring: { stiffness: 340, damping: 14, mass: 0.22, restDelta: 0.002, restSpeed: 0.01 },
    fastExit: { duration: 0.12, ease: [0.32, 0.72, 0, 1] },
    pointerSpring: { stiffness: 500, damping: 25, mass: 0.62, restDelta: 0.2, restSpeed: 0.5 },
  },
  {
    id: 'crisp', name: '跟手利落', desc: '指哪打哪',
    spring: { stiffness: 580, damping: 38, mass: 0.58, restDelta: 0.002, restSpeed: 0.01 },
    dockSpring: { stiffness: 480, damping: 22, mass: 0.2, restDelta: 0.002, restSpeed: 0.01 },
    fastExit: { duration: 0.095, ease: [0.32, 0.72, 0, 1] },
    pointerSpring: { stiffness: 660, damping: 40, mass: 0.55, restDelta: 0.2, restSpeed: 0.5 },
  },
]

export const getMotionFeel = (id: MotionFeel): MotionFeelMeta =>
  MOTION_FEEL_OPTIONS.find((m) => m.id === id) ?? MOTION_FEEL_OPTIONS[0]

export const getCornerRadiusClass = (style: CornerStyle, kind: 'dock' | 'drawer' | 'panel'): string =>
  style === 'pill'
    ? kind === 'dock' ? 'rounded-[34px]' : 'rounded-[28px]'
    : style === 'sharp'
      ? kind === 'dock' ? 'rounded-[15px]' : 'rounded-[14px]'
      : kind === 'dock' ? 'rounded-[24px]' : 'rounded-[22px]'

export function getPointerStyle(
  material: GlassMaterial,
  resolvedMode: ResolvedColorMode,
  opacity: number
): { background: string; edgeStroke: string } {
  const light = resolvedMode === 'light'
  const a = Math.max(0.32, Math.min(0.95, opacity + 0.16))
  const alpha = (v: number) => Math.max(0.38, Math.min(0.95, v))

  const table: Record<string, [string, string, string, string]> = {
    'ios-liquid': [`rgba(255,255,255,${Math.max(0.42, opacity * 0.85)})`, 'rgba(255,255,255,0.95)', `rgba(24,32,48,${alpha(opacity * 0.85)})`, 'rgba(255,255,255,0.62)'],
    'liquid-mercury': [`rgba(248,250,252,${Math.max(0.55, a)})`, 'rgba(255,255,255,0.98)', `rgba(38,46,62,${Math.max(0.5, a)})`, 'rgba(241,245,249,0.78)'],
    'liquid-prism': [`rgba(238,240,255,${a})`, 'rgba(167,139,250,0.58)', `rgba(34,26,60,${a})`, 'rgba(196,181,253,0.65)'],
    'mica-silk': [`rgba(244,246,250,${Math.min(0.92, a + 0.14)})`, 'rgba(15,23,42,0.12)', `rgba(24,27,35,${Math.min(0.92, a + 0.14)})`, 'rgba(255,255,255,0.18)'],
    'frosted-acrylic': [`rgba(244,246,250,${Math.min(0.92, a + 0.14)})`, 'rgba(15,23,42,0.12)', `rgba(24,27,35,${Math.min(0.92, a + 0.14)})`, 'rgba(255,255,255,0.18)'],
    'liquid-frost': [`rgba(245,249,255,${Math.min(0.9, a + 0.12)})`, 'rgba(255,255,255,0.92)', `rgba(26,34,50,${Math.min(0.9, a + 0.12)})`, 'rgba(224,242,254,0.48)'],
  }
  const [lb, le, db, de] = table[material] ?? table['liquid-frost']
  return light ? { background: lb, edgeStroke: le } : { background: db, edgeStroke: de }
}
