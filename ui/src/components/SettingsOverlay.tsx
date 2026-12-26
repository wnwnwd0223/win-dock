import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  FolderOpen,
  Monitor,
  Moon,
  Palette,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Sun,
  Wand2,
  X,
} from 'lucide-react'
import type {
  BackdropMode,
  ColorMode,
  CornerStyle,
  DockSettings,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import {
  DOCK_STYLE_OPTIONS,
  DRAWER_ANIMATION_OPTIONS,
  HOVER_EFFECT_OPTIONS,
  MATERIAL_OPTIONS,
  MOTION_FEEL_OPTIONS,
  getCornerRadiusClass,
  getMaterialMeta,
  getMotionFeel,
} from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

type SettingsTab = 'appearance' | 'motion' | 'system'

interface SettingsOverlayProps {
  settings: DockSettings
  resolvedMode: ResolvedColorMode
  autoStart: boolean
  hotkeyRegistered: boolean
  backdropUrl: string | null
  viewport: ViewportMetrics | null
  layoutKey?: string | number
  onBoundsChange?: () => void
  overlayRef: React.RefObject<HTMLDivElement | null>
  onUpdateSettings: (patch: Partial<DockSettings>) => void
  onPreviewDrawerAnimation: () => void
  onResetAppearance: () => void
  onToggleAutoStart: (enabled: boolean) => void
  onRefreshBackdrop: () => void
  onOpenDataFolder: () => void
  onExitApp: () => void
  onClose: () => void
}

const COLOR_MODES: { id: ColorMode; label: string; icon: React.ReactNode }[] = [
  { id: 'dark', label: '深色', icon: <Moon className="w-3.5 h-3.5" /> },
  { id: 'light', label: '浅色', icon: <Sun className="w-3.5 h-3.5" /> },
  { id: 'system', label: '跟随系统', icon: <Monitor className="w-3.5 h-3.5" /> },
]

const CORNER_STYLES: { id: CornerStyle; label: string }[] = [
  { id: 'pill', label: '圆润胶囊' },
  { id: 'rounded', label: '现代圆角' },
  { id: 'sharp', label: '精致微圆' },
]

export const SettingsOverlay: React.FC<SettingsOverlayProps> = ({
  settings,
  resolvedMode,
  autoStart,
  hotkeyRegistered,
  backdropUrl,
  viewport,
  layoutKey,
  onBoundsChange,
  overlayRef,
  onUpdateSettings,
  onPreviewDrawerAnimation,
  onResetAppearance,
  onToggleAutoStart,
  onRefreshBackdrop,
  onOpenDataFolder,
  onExitApp,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('appearance')
  const [tabDir, setTabDir] = useState<number>(1)
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(settings.motionFeel)
  const roundedClass = getCornerRadiusClass(settings.cornerStyle, 'panel')
  const currentMaterialMeta = getMaterialMeta(settings.material)

  const tabOrder: SettingsTab[] = ['appearance', 'motion', 'system']
  const switchTab = (next: SettingsTab) => {
    if (next === tab) return
    setTabDir(tabOrder.indexOf(next) > tabOrder.indexOf(tab) ? 1 : -1)
    setTab(next)
  }

  const tabVariants = {
    initial: (dir: number) => ({ opacity: 0, x: dir * 14 }),
    animate: {
      opacity: 1,
      x: 0,
      transition: { duration: 0.16, ease: [0.22, 1, 0.36, 1] as const },
    },
    exit: (dir: number) => ({
      opacity: 0,
      x: -dir * 10,
      transition: { duration: 0.08, ease: 'easeIn' as const },
    }),
  }

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'appearance', label: '材质与主题', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'motion', label: '丝滑动效', icon: <Wand2 className="w-3.5 h-3.5" /> },
    { id: 'system', label: '行为与系统', icon: <Sliders className="w-3.5 h-3.5" /> },
  ]

  const subtleCard = isLight
    ? 'border-slate-900/10 bg-white/55 hover:bg-white/80 text-slate-800'
    : 'border-white/12 bg-white/6 hover:bg-white/12 text-white/92'

  // Explicitly sets readable text color in BOTH dark & light modes!
  const activeCard = isLight
    ? 'border-sky-500 bg-sky-500/18 text-slate-900 shadow-[0_0_14px_rgba(14,165,233,0.22)]'
    : 'border-sky-400 bg-sky-500/22 text-white shadow-[0_0_16px_rgba(56,189,248,0.28)]'

  const sliderTrackStyle = (val: number, min: number, max: number, disabled = false): React.CSSProperties => {
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100))
    const fill = disabled ? 'rgba(148,163,184,0.45)' : isLight ? '#0284c7' : '#38bdf8'
    const rest = isLight ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.16)'
    return {
      background: `linear-gradient(to right, ${fill} 0%, ${fill} ${pct}%, ${rest} ${pct}%, ${rest} 100%)`,
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', ...feel.spring } }}
      exit={{ opacity: 0, y: 10, scale: 0.96, transition: feel.fastExit }}
      style={{ willChange: 'transform, opacity' }}
      className="pointer-events-auto w-[min(94vw,548px)]"
    >
      <LiquidGlassSurface
        surfaceRef={overlayRef}
        material={settings.material}
        resolvedMode={resolvedMode}
        backdropUrl={backdropUrl}
        backdropMode={settings.backdropMode}
        viewport={viewport}
        opacity={settings.glassOpacity}
        blurStrength={settings.blurStrength}
        refractionStrength={settings.refractionStrength}
        roundedClass={roundedClass}
        layoutKey={layoutKey}
        onBoundsChange={onBoundsChange}
        contentClassName="p-4"
      >
        {/* Header + Animated Segmented Tabs */}
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className={`w-4 h-4 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
            <h3
              className={`text-[14px] font-semibold ${
                isLight ? 'text-slate-800' : 'text-white/95'
              }`}
            >
              GlassDock 美化工作台
            </h3>
          </div>

          <div
            className={`flex items-center p-0.5 rounded-full border ${
              isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
            }`}
          >
            {tabs.map((t) => {
              const active = tab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => switchTab(t.id)}
                  className={`relative flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'text-white'
                      : isLight
                        ? 'text-slate-700 hover:text-slate-900'
                        : 'text-white/70 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="settings-tab-pill"
                      transition={{ type: 'spring', ...feel.pointerSpring }}
                      className="absolute inset-0 rounded-full bg-sky-500 shadow-[0_2px_10px_rgba(56,189,248,0.45)]"
                    />
                  )}
                  <span className="relative z-10">{t.icon}</span>
                  <span className="relative z-10">{t.label}</span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              isLight
                ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-700'
                : 'bg-white/10 hover:bg-white/20 text-white/80'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tab Body — custom(tabDir) variants guarantee true forward/backward exit direction + zero horizontal scrollbar flash */}
        <div className="min-h-[304px] max-h-[344px] overflow-y-auto overflow-x-hidden glass-scroll pr-0.5 text-[12px]">
          <AnimatePresence mode="wait" initial={false} custom={tabDir}>
            {tab === 'appearance' && (
              <motion.div
                key="tab-appearance"
                custom={tabDir}
                variants={tabVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3.5"
              >
                {/* Color Mode + Corner Style */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                      明暗主题
                    </div>
                    <div
                      className={`grid grid-cols-3 p-0.5 rounded-xl border ${
                        isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
                      }`}
                    >
                      {COLOR_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateSettings({ colorMode: m.id })}
                          className={`flex items-center justify-center gap-1 py-1.5 rounded-[10px] text-[11px] font-medium cursor-pointer transition-colors ${
                            settings.colorMode === m.id
                              ? 'bg-sky-500 text-white shadow-xs'
                              : isLight
                                ? 'text-slate-700 hover:text-slate-900'
                                : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {m.icon}
                          <span>{m.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                      轮廓圆角
                    </div>
                    <div
                      className={`grid grid-cols-3 p-0.5 rounded-xl border ${
                        isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
                      }`}
                    >
                      {CORNER_STYLES.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onUpdateSettings({ cornerStyle: c.id })}
                          className={`py-1.5 rounded-[10px] text-[11px] font-medium cursor-pointer transition-colors ${
                            settings.cornerStyle === c.id
                              ? 'bg-sky-500 text-white shadow-xs'
                              : isLight
                                ? 'text-slate-700 hover:text-slate-900'
                                : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Dock Tray Morphology: 3D Glass Tabletop vs Floating Pill */}
                <div>
                  <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    Dock 玻璃托盘形态
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DOCK_STYLE_OPTIONS.map((opt) => {
                      const active = settings.dockStyle === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ dockStyle: opt.id })}
                          className={`flex items-center gap-2.5 p-2 rounded-2xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div className="w-11 h-7 shrink-0 flex items-end justify-center">
                            {opt.id === 'glass-shelf' ? (
                              <div className="relative w-10 h-6 flex flex-col items-center justify-end">
                                <div className="flex gap-1 mb-0.5 relative z-10">
                                  <span className="w-2 h-2 rounded-[3px] bg-sky-400" />
                                  <span className="w-2 h-2 rounded-[3px] bg-amber-400" />
                                  <span className="w-2 h-2 rounded-[3px] bg-violet-400" />
                                </div>
                                <div
                                  className={`w-10 h-2.5 rounded-t-[2px] rounded-b-[4px] border-b-2 ${
                                    isLight
                                      ? 'bg-sky-500/22 border-sky-600/60'
                                      : 'bg-white/25 border-white/70'
                                  }`}
                                  style={{ clipPath: 'polygon(12% 0%, 88% 0%, 100% 100%, 0% 100%)' }}
                                />
                              </div>
                            ) : (
                              <div
                                className={`w-10 h-4.5 rounded-full border flex items-center justify-center gap-1 ${
                                  isLight
                                    ? 'bg-sky-500/18 border-sky-600/45'
                                    : 'bg-white/16 border-white/45'
                                }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-[2px] bg-sky-400" />
                                <span className="w-1.5 h-1.5 rounded-[2px] bg-amber-400" />
                                <span className="w-1.5 h-1.5 rounded-[2px] bg-violet-400" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-[12px]">{opt.name}</div>
                            <div
                              className={`text-[10px] mt-0.5 truncate ${
                                isLight ? 'text-slate-600' : 'text-white/60'
                              }`}
                            >
                              {opt.desc}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Phone-grade Liquid Glass Series (4 Variants) */}
                <div>
                  <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    手机级液态玻璃系列（4 款 · 凸透镜弯边 + 菲涅尔高光）
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {MATERIAL_OPTIONS.filter((m) => m.category === 'liquid').map((mat) => {
                      const active = settings.material === mat.id
                      return (
                        <button
                          key={mat.id}
                          type="button"
                          onClick={() => onUpdateSettings({ material: mat.id })}
                          className={`p-2 rounded-2xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div
                            className={`w-full h-5 rounded-lg mb-1.5 border shadow-inner ${
                              isLight ? 'border-slate-900/15' : 'border-white/35'
                            }`}
                            style={{ background: isLight ? mat.swatchLight : mat.swatchDark }}
                          />
                          <div className="font-semibold text-[12px]">{mat.name}</div>
                          <div
                            className={`text-[10px] mt-0.5 truncate ${
                              isLight ? 'text-slate-600' : 'text-white/60'
                            }`}
                          >
                            {mat.tagline}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Classic Desktop Glass Series (5 Variants) */}
                <div>
                  <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    经典桌面玻璃材质（5 款）
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {MATERIAL_OPTIONS.filter((m) => m.category === 'classic').map((mat) => {
                      const active = settings.material === mat.id
                      return (
                        <button
                          key={mat.id}
                          type="button"
                          onClick={() => onUpdateSettings({ material: mat.id })}
                          className={`p-2 rounded-2xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div
                            className={`w-full h-4.5 rounded-lg mb-1.5 border shadow-inner ${
                              isLight ? 'border-slate-900/15' : 'border-white/30'
                            }`}
                            style={{ background: isLight ? mat.swatchLight : mat.swatchDark }}
                          />
                          <div className="font-semibold text-[11.5px]">{mat.name}</div>
                          <div
                            className={`text-[10px] mt-0.5 truncate ${
                              isLight ? 'text-slate-600' : 'text-white/60'
                            }`}
                          >
                            {mat.tagline}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Fine-tuning optical sliders */}
                <div className="grid grid-cols-3 gap-3 pt-0.5">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={isLight ? 'text-slate-700' : 'text-white/80'}>玻璃浓度</span>
                      <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                        {Math.round(settings.glassOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.22}
                      max={0.88}
                      step={0.02}
                      value={settings.glassOpacity}
                      style={sliderTrackStyle(settings.glassOpacity, 0.22, 0.88)}
                      onChange={(e) =>
                        onUpdateSettings({ glassOpacity: parseFloat(e.target.value) })
                      }
                      className="w-full glass-slider"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={isLight ? 'text-slate-700' : 'text-white/80'}>模糊程度</span>
                      <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                        {settings.blurStrength}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={38}
                      step={2}
                      value={settings.blurStrength}
                      style={sliderTrackStyle(settings.blurStrength, 6, 38)}
                      onChange={(e) =>
                        onUpdateSettings({ blurStrength: parseInt(e.target.value, 10) })
                      }
                      className="w-full glass-slider"
                    />
                  </div>

                  <div className={currentMaterialMeta.refractKind !== 'none' ? '' : 'opacity-45'}>
                    <div className="flex justify-between mb-1">
                      <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                        {currentMaterialMeta.refractKind === 'prism' ? '棱镜色散' : '凸镜折射'}
                      </span>
                      <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                        {currentMaterialMeta.refractKind !== 'none'
                          ? `${settings.refractionStrength}`
                          : '非折射'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={32}
                      step={2}
                      disabled={currentMaterialMeta.refractKind === 'none'}
                      value={settings.refractionStrength}
                      style={sliderTrackStyle(
                        settings.refractionStrength,
                        0,
                        32,
                        currentMaterialMeta.refractKind === 'none'
                      )}
                      onChange={(e) =>
                        onUpdateSettings({ refractionStrength: parseInt(e.target.value, 10) })
                      }
                      className="w-full glass-slider"
                    />
                  </div>
                </div>
              </motion.div>
            )}

            {tab === 'motion' && (
              <motion.div
                key="tab-motion"
                custom={tabDir}
                variants={tabVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3.5"
              >
                {/* Hover effects (5 choices + 1 live-feel hint card for balanced 3x2 grid) */}
                <div>
                  <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    Dock 图标悬停动效
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {HOVER_EFFECT_OPTIONS.map((opt) => {
                      const active = settings.hoverEffect === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ hoverEffect: opt.id })}
                          className={`p-2 rounded-2xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div className="font-semibold text-[12px]">{opt.name}</div>
                          <div
                            className={`text-[10px] mt-0.5 leading-snug ${
                              isLight ? 'text-slate-600' : 'text-white/60'
                            }`}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      )
                    })}
                    <div
                      className={`p-2 rounded-2xl border border-dashed flex flex-col justify-center ${
                        isLight
                          ? 'border-slate-900/15 bg-slate-900/4 text-slate-600'
                          : 'border-white/15 bg-white/4 text-white/60'
                      }`}
                    >
                      <div className="text-[11px] font-medium">实时试手感</div>
                      <div className="text-[10px] mt-0.5 leading-snug">
                        选完直接把鼠标滑过下方 Dock 图标即可体验
                      </div>
                    </div>
                  </div>
                </div>

                {/* Drawer animations (4 choices) + 1-click Preview button */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className={`font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                      分组气泡抽屉展开动效
                    </span>
                    <button
                      type="button"
                      onClick={onPreviewDrawerAnimation}
                      className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                        isLight
                          ? 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-700'
                          : 'bg-sky-500/20 hover:bg-sky-500/32 text-sky-300'
                      }`}
                    >
                      <Play className="w-3 h-3" />
                      <span>试看展开效果</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DRAWER_ANIMATION_OPTIONS.map((opt) => {
                      const active = settings.drawerAnimation === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ drawerAnimation: opt.id })}
                          className={`p-2 rounded-2xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div className="font-semibold text-[12px]">{opt.name}</div>
                          <div
                            className={`text-[10px] mt-0.5 ${
                              isLight ? 'text-slate-600' : 'text-white/60'
                            }`}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Physics feel + reflection/tooltip toggles */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                      物理弹簧阻尼手感
                    </div>
                    <div
                      className={`grid grid-cols-3 p-0.5 rounded-xl border ${
                        isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
                      }`}
                    >
                      {MOTION_FEEL_OPTIONS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onUpdateSettings({ motionFeel: f.id })}
                          className={`py-1.5 rounded-[10px] text-[11px] font-medium cursor-pointer transition-colors ${
                            settings.motionFeel === f.id
                              ? 'bg-sky-500 text-white shadow-xs'
                              : isLight
                                ? 'text-slate-700 hover:text-slate-900'
                                : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {f.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                      视觉细节
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        {
                          label: '底部倒影',
                          val: settings.showReflection,
                          toggle: () => onUpdateSettings({ showReflection: !settings.showReflection }),
                        },
                        {
                          label: '悬停名称',
                          val: settings.showTooltips,
                          toggle: () => onUpdateSettings({ showTooltips: !settings.showTooltips }),
                        },
                      ].map((t) => (
                        <button
                          key={t.label}
                          type="button"
                          onClick={t.toggle}
                          className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl border cursor-pointer transition-colors ${
                            t.val ? activeCard : subtleCard
                          }`}
                        >
                          <span className="text-[11.5px] font-medium">{t.label}</span>
                          <span
                            className={`w-2 h-2 rounded-full ${
                              t.val ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]' : 'bg-slate-400/45'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {tab === 'system' && (
              <motion.div
                key="tab-system"
                custom={tabDir}
                variants={tabVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3.5"
              >
                {/* Backdrop mode — theme-aware card styling */}
                <div
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-2xl border ${
                    isLight
                      ? 'border-slate-900/10 bg-white/55 text-slate-800'
                      : 'border-white/12 bg-white/6 text-white/92'
                  }`}
                >
                  <div>
                    <div className="font-medium">玻璃穿透背景来源</div>
                    <div className={`text-[10.5px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-white/55'}`}>
                      壁纸模式 0 耗电最丝滑；实时窗口模式可折射背后打开的应用
                    </div>
                  </div>
                  <div
                    className={`flex shrink-0 rounded-xl p-0.5 border ${
                      isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
                    }`}
                  >
                    {(['wallpaper', 'live'] as BackdropMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateSettings({ backdropMode: mode })}
                        className={`px-2.5 py-1 rounded-[10px] text-[11px] font-medium cursor-pointer transition-colors ${
                          settings.backdropMode === mode
                            ? 'bg-sky-500 text-white'
                            : isLight
                              ? 'text-slate-700'
                              : 'text-white/70'
                        }`}
                      >
                        {mode === 'wallpaper' ? '桌面壁纸' : '实时窗口'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Size & bottom offset sliders */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={isLight ? 'text-slate-700' : 'text-white/80'}>Dock 图标尺寸</span>
                      <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                        {settings.iconSize}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={38}
                      max={62}
                      step={2}
                      value={settings.iconSize}
                      style={sliderTrackStyle(settings.iconSize, 38, 62)}
                      onChange={(e) =>
                        onUpdateSettings({ iconSize: parseInt(e.target.value, 10) })
                      }
                      className="w-full glass-slider"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between mb-1">
                      <span className={isLight ? 'text-slate-700' : 'text-white/80'}>底部悬浮高度</span>
                      <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                        {settings.bottomMargin}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={42}
                      step={2}
                      value={settings.bottomMargin}
                      style={sliderTrackStyle(settings.bottomMargin, 4, 42)}
                      onChange={(e) =>
                        onUpdateSettings({ bottomMargin: parseInt(e.target.value, 10) })
                      }
                      className="w-full glass-slider"
                    />
                  </div>
                </div>

                {/* System behavior switches */}
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      label: '贴边自动隐藏',
                      sub: '滑到底边唤出',
                      value: settings.autoHide,
                      onClick: () => onUpdateSettings({ autoHide: !settings.autoHide }),
                    },
                    {
                      label: 'Alt+Space 秒搜',
                      sub: settings.globalHotkeyEnabled
                        ? hotkeyRegistered
                          ? '全局热键已激活'
                          : '热键被占用'
                        : '已关闭',
                      value: settings.globalHotkeyEnabled,
                      onClick: () =>
                        onUpdateSettings({ globalHotkeyEnabled: !settings.globalHotkeyEnabled }),
                    },
                    {
                      label: '开机自动启动',
                      sub: autoStart ? '随系统启动' : '手动启动',
                      value: autoStart,
                      onClick: () => onToggleAutoStart(!autoStart),
                    },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.onClick}
                      className={`p-2.5 rounded-2xl border text-left cursor-pointer transition-colors ${
                        item.value ? activeCard : subtleCard
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-[11.5px]">{item.label}</span>
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            item.value
                              ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]'
                              : 'bg-slate-400/45'
                          }`}
                        />
                      </div>
                      <div className={`text-[10px] mt-1 ${isLight ? 'text-slate-600' : 'text-white/60'}`}>
                        {item.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Persistent Footer Actions */}
        <div
          className={`flex items-center justify-between mt-3 pt-2.5 border-t ${
            isLight ? 'border-slate-900/10' : 'border-white/12'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefreshBackdrop}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] cursor-pointer transition-colors ${
                isLight
                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                  : 'bg-white/10 hover:bg-white/18 text-white/85'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>刷新背景</span>
            </button>
            <button
              type="button"
              onClick={onOpenDataFolder}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] cursor-pointer transition-colors ${
                isLight
                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                  : 'bg-white/10 hover:bg-white/18 text-white/85'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>配置目录</span>
            </button>
            <button
              type="button"
              onClick={onResetAppearance}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] cursor-pointer transition-colors ${
                isLight
                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                  : 'bg-white/10 hover:bg-white/18 text-white/85'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置外观</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onExitApp}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
              isLight
                ? 'bg-rose-500/14 hover:bg-rose-500/24 text-rose-600'
                : 'bg-rose-500/20 hover:bg-rose-500/35 text-rose-300'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>退出</span>
          </button>
        </div>
      </LiquidGlassSurface>
    </motion.div>
  )
}
