import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  FolderOpen,
  Layers,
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
  FOLDER_ICON_ANIMATION_OPTIONS,
  HOVER_EFFECT_OPTIONS,
  MATERIAL_OPTIONS,
  MOTION_FEEL_OPTIONS,
  getCornerRadiusClass,
  getMaterialMeta,
  getMotionFeel,
  normalizeDrawerAnimation,
} from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

type SettingsTab = 'tray' | 'glass' | 'drawer' | 'system'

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
  const [tab, setTab] = useState<SettingsTab>('tray')
  const [tabDir, setTabDir] = useState<number>(1)
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(settings.motionFeel)
  const roundedClass = getCornerRadiusClass(settings.cornerStyle, 'panel')
  const currentMaterialMeta = getMaterialMeta(settings.material)

  const applyMaterialPreset = (matId: typeof settings.material) => {
    const meta = getMaterialMeta(matId)
    onUpdateSettings({
      material: matId,
      ...meta.preset,
    })
  }

  const applyShelfMaterialPreset = (matId: typeof settings.shelfMaterial) => {
    const meta = getMaterialMeta(matId)
    onUpdateSettings({
      shelfMaterial: matId,
      shelfOpacity: meta.preset.glassOpacity,
      shelfBlur: meta.preset.blurStrength,
      shelfSpecular: meta.preset.specularIntensity,
    })
  }

  const glassTransparencyPct = Math.round((1 - settings.glassOpacity) * 100)
  const shelfTransparencyPct = Math.round((1 - settings.shelfOpacity) * 100)
  const shelfTaperVal = settings.shelfTaper ?? 50
  const shelfBottomGlowVal = Boolean(settings.shelfBottomGlow)
  const waveScaleLabel = (1 + 0.62 * (settings.waveIntensity / 100)).toFixed(2)

  const tabOrder: SettingsTab[] = ['tray', 'glass', 'drawer', 'system']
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
    { id: 'tray', label: '托盘样式', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'glass', label: '液态玻璃', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'drawer', label: '神灯与文件夹', icon: <Wand2 className="w-3.5 h-3.5" /> },
    { id: 'system', label: '系统与行为', icon: <Sliders className="w-3.5 h-3.5" /> },
  ]

  const subtleCard = isLight
    ? 'border-slate-900/10 bg-white/55 hover:bg-white/80 text-slate-800'
    : 'border-white/12 bg-white/6 hover:bg-white/12 text-white/92'

  const activeCard = isLight
    ? 'border-sky-500 bg-sky-500/18 text-slate-900 shadow-[0_0_14px_rgba(14,165,233,0.22)]'
    : 'border-sky-400 bg-sky-500/22 text-white shadow-[0_0_16px_rgba(56,189,248,0.28)]'

  const panelSection = isLight
    ? 'p-3 rounded-2xl border border-slate-900/10 bg-white/50 text-slate-800 space-y-2.5'
    : 'p-3 rounded-2xl border border-white/14 bg-white/6 text-white/92 space-y-2.5'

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
      className="pointer-events-auto w-[min(94vw,612px)]"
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
        dispersionStrength={settings.dispersionStrength}
        specularIntensity={settings.specularIntensity}
        saturationBoost={settings.saturationBoost}
        roundedClass={roundedClass}
        layoutKey={layoutKey}
        onBoundsChange={onBoundsChange}
        contentClassName="p-4"
      >
        {/* Header + 4 Clearly Separated Category Tabs */}
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 shrink-0">
            <Sparkles className={`w-4 h-4 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
            <h3
              className={`text-[14px] font-semibold ${
                isLight ? 'text-slate-800' : 'text-white/95'
              }`}
            >
              Win Dock 工作台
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
                  className={`relative flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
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
            className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              isLight
                ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-700'
                : 'bg-white/10 hover:bg-white/20 text-white/80'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tab Body */}
        <div className="min-h-[340px] max-h-[430px] overflow-y-auto overflow-x-hidden glass-scroll pr-0.5 text-[12px]">
          <AnimatePresence mode="wait" initial={false} custom={tabDir}>
            {/* ================= TAB 1: Dock 托盘样式（形态 + 3D 几何 + 托盘独立材质 + 图标悬停） ================= */}
            {tab === 'tray' && (
              <motion.div
                key="tab-tray"
                custom={tabDir}
                variants={tabVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3.5"
              >
                {/* 1. Dock Tray Morphology + Corner Style */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className={`font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                      Dock 托盘形态
                    </span>
                    <div
                      className={`inline-flex p-0.5 rounded-xl border ${
                        isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
                      }`}
                    >
                      {CORNER_STYLES.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onUpdateSettings({ cornerStyle: c.id })}
                          className={`px-2 py-0.5 rounded-[9px] text-[10.5px] font-medium cursor-pointer transition-colors ${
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

                {/* 2. 3D Glass Tabletop Geometry & Style Fine-Tuning */}
                {settings.dockStyle === 'glass-shelf' && (
                  <div className={panelSection}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[12px]">
                        3D 玻璃托盘几何与光效
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ shelfBottomGlow: !shelfBottomGlowVal })
                          }
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                            shelfBottomGlowVal ? activeCard : subtleCard
                          }`}
                          title="关闭后彻底去除托盘底边反光带与贴地扫光"
                        >
                          <span>托盘底部光线</span>
                          <span
                            className={`w-2 h-2 rounded-full ${
                              shelfBottomGlowVal
                                ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]'
                                : 'bg-slate-400/50'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ shelfCustomMaterial: !settings.shelfCustomMaterial })
                          }
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                            settings.shelfCustomMaterial ? activeCard : subtleCard
                          }`}
                        >
                          <span>托盘独立材质</span>
                          <span
                            className={`w-2 h-2 rounded-full ${
                              settings.shelfCustomMaterial
                                ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]'
                                : 'bg-slate-400/50'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Geometry Sliders (Length, Depth, Tilt, Taper, Thickness) */}
                    <div className="grid grid-cols-2 gap-x-3.5 gap-y-2.5">
                      <div>
                        <div className="flex justify-between mb-1 text-[11.5px]">
                          <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                            托盘长度（左右延伸）
                          </span>
                          <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                            +{settings.shelfLength}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={96}
                          step={2}
                          value={settings.shelfLength}
                          style={sliderTrackStyle(settings.shelfLength, 0, 96)}
                          onChange={(e) =>
                            onUpdateSettings({ shelfLength: parseInt(e.target.value, 10) })
                          }
                          className="w-full glass-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between mb-1 text-[11.5px]">
                          <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                            托盘宽度（前后纵深）
                          </span>
                          <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                            {settings.shelfDepth}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={32}
                          max={92}
                          step={2}
                          value={settings.shelfDepth}
                          style={sliderTrackStyle(settings.shelfDepth, 32, 92)}
                          onChange={(e) =>
                            onUpdateSettings({ shelfDepth: parseInt(e.target.value, 10) })
                          }
                          className="w-full glass-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between mb-1 text-[11.5px]">
                          <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                            左右收拢角度（梯形斜度）
                          </span>
                          <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                            {shelfTaperVal === 0
                              ? '0% · 平直'
                              : shelfTaperVal === 50
                                ? '50% · 默认'
                                : `${shelfTaperVal}%`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={2}
                          value={shelfTaperVal}
                          style={sliderTrackStyle(shelfTaperVal, 0, 100)}
                          onChange={(e) =>
                            onUpdateSettings({ shelfTaper: parseInt(e.target.value, 10) })
                          }
                          className="w-full glass-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between mb-1 text-[11.5px]">
                          <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                            桌面倾斜角度
                          </span>
                          <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                            {settings.shelfTilt}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={24}
                          max={64}
                          step={1}
                          value={settings.shelfTilt}
                          style={sliderTrackStyle(settings.shelfTilt, 24, 64)}
                          onChange={(e) =>
                            onUpdateSettings({ shelfTilt: parseInt(e.target.value, 10) })
                          }
                          className="w-full glass-slider"
                        />
                      </div>

                      <div className="col-span-2">
                        <div className="flex justify-between mb-1 text-[11.5px]">
                          <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                            托盘前切厚度（拉到 0px 彻底去除底边线）
                          </span>
                          <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                            {settings.shelfThickness === 0 ? '0px · 无底边' : `${settings.shelfThickness}px`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={18}
                          step={1}
                          value={settings.shelfThickness}
                          style={sliderTrackStyle(settings.shelfThickness, 0, 18)}
                          onChange={(e) =>
                            onUpdateSettings({ shelfThickness: parseInt(e.target.value, 10) })
                          }
                          className="w-full glass-slider"
                        />
                      </div>
                    </div>

                    {/* Optional Independent Tabletop Material & Optical Sliders */}
                    {settings.shelfCustomMaterial && (
                      <div
                        className={`pt-2.5 border-t space-y-2 ${
                          isLight ? 'border-slate-900/10' : 'border-white/12'
                        }`}
                      >
                        <div className="flex flex-wrap gap-1.5">
                          {MATERIAL_OPTIONS.map((mat) => {
                            const active = settings.shelfMaterial === mat.id
                            return (
                              <button
                                key={mat.id}
                                type="button"
                                onClick={() => applyShelfMaterialPreset(mat.id)}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
                                  active ? activeCard : subtleCard
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-white/50 shrink-0"
                                  style={{ background: isLight ? mat.swatchLight : mat.swatchDark }}
                                />
                                <span>{mat.name}</span>
                              </button>
                            )
                          })}
                        </div>
                        <div className="grid grid-cols-3 gap-2.5">
                          <div>
                            <div className="flex justify-between mb-1 text-[11px]">
                              <span>托盘磨砂</span>
                              <span className="opacity-65">
                                {settings.shelfBlur === 0 ? '极清透' : `${settings.shelfBlur}px`}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={40}
                              step={1}
                              value={settings.shelfBlur}
                              style={sliderTrackStyle(settings.shelfBlur, 0, 40)}
                              onChange={(e) =>
                                onUpdateSettings({ shelfBlur: parseInt(e.target.value, 10) })
                              }
                              className="w-full glass-slider"
                            />
                          </div>
                          <div>
                            <div className="flex justify-between mb-1 text-[11px]">
                              <span>托盘通透</span>
                              <span className="opacity-65">{shelfTransparencyPct}%</span>
                            </div>
                            <input
                              type="range"
                              min={8}
                              max={95}
                              step={1}
                              value={shelfTransparencyPct}
                              style={sliderTrackStyle(shelfTransparencyPct, 8, 95)}
                              onChange={(e) => {
                                const pct = parseInt(e.target.value, 10)
                                onUpdateSettings({
                                  shelfOpacity: +((100 - pct) / 100).toFixed(2),
                                })
                              }}
                              className="w-full glass-slider"
                            />
                          </div>
                          <div>
                            <div className="flex justify-between mb-1 text-[11px]">
                              <span>托盘高光</span>
                              <span className="opacity-65">{settings.shelfSpecular}%</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={150}
                              step={5}
                              value={settings.shelfSpecular}
                              style={sliderTrackStyle(settings.shelfSpecular, 0, 150)}
                              onChange={(e) =>
                                onUpdateSettings({ shelfSpecular: parseInt(e.target.value, 10) })
                              }
                              className="w-full glass-slider"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. Dock Icons Layout + Hover Wave */}
                <div className={panelSection}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[12px]">Dock 图标尺寸与悬停波浪</span>
                    <div className="flex items-center gap-1.5">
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
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                            t.val ? activeCard : subtleCard
                          }`}
                        >
                          <span>{t.label}</span>
                          <span
                            className={`w-2 h-2 rounded-full ${
                              t.val ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]' : 'bg-slate-400/45'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/80'}>图标尺寸</span>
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
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/80'}>底部悬浮高度</span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                          {settings.bottomMargin}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={280}
                        step={2}
                        value={settings.bottomMargin}
                        style={sliderTrackStyle(settings.bottomMargin, 0, 280)}
                        onChange={(e) =>
                          onUpdateSettings({ bottomMargin: parseInt(e.target.value, 10) })
                        }
                        className="w-full glass-slider"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {HOVER_EFFECT_OPTIONS.map((opt) => {
                      const active = settings.hoverEffect === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ hoverEffect: opt.id })}
                          className={`p-2 rounded-xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div className="font-semibold text-[11.5px]">{opt.name}</div>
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
                      className={`p-2 rounded-xl border flex flex-col justify-center ${
                        settings.hoverEffect === 'macos-wave'
                          ? isLight
                            ? 'border-sky-500/40 bg-sky-500/10 text-slate-800'
                            : 'border-sky-400/40 bg-sky-500/12 text-white/90'
                          : isLight
                            ? 'border-slate-900/12 bg-slate-900/4 text-slate-500 opacity-60'
                            : 'border-white/12 bg-white/4 text-white/55 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-medium mb-1">
                        <span>波浪拱起幅度</span>
                        <span>{waveScaleLabel}×</span>
                      </div>
                      <input
                        type="range"
                        min={40}
                        max={160}
                        step={5}
                        disabled={settings.hoverEffect !== 'macos-wave'}
                        value={settings.waveIntensity}
                        style={sliderTrackStyle(
                          settings.waveIntensity,
                          40,
                          160,
                          settings.hoverEffect !== 'macos-wave'
                        )}
                        onChange={(e) =>
                          onUpdateSettings({ waveIntensity: parseInt(e.target.value, 10) })
                        }
                        className="w-full glass-slider"
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ================= TAB 2: 液态玻璃面板设置（主题 + 穿透源 + 材质预设 + 6 项光学参数） ================= */}
            {tab === 'glass' && (
              <motion.div
                key="tab-glass"
                custom={tabDir}
                variants={tabVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3.5"
              >
                {/* Color Mode + Backdrop Source */}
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
                      玻璃穿透背景来源
                    </div>
                    <div
                      className={`grid grid-cols-2 p-0.5 rounded-xl border ${
                        isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
                      }`}
                    >
                      {(['wallpaper', 'live'] as BackdropMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => onUpdateSettings({ backdropMode: mode })}
                          className={`py-1.5 rounded-[10px] text-[11px] font-medium cursor-pointer transition-colors ${
                            settings.backdropMode === mode
                              ? 'bg-sky-500 text-white shadow-xs'
                              : isLight
                                ? 'text-slate-700 hover:text-slate-900'
                                : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {mode === 'wallpaper' ? '桌面壁纸（省电）' : '实时窗口（DXGI）'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Official rdev/liquid-glass-react Presets (4 Modes · 0% tint unobstructed) */}
                <div>
                  <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    液态玻璃核心预设（4 款 · 0% 遮挡底色纯原味）
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {MATERIAL_OPTIONS.filter((m) => m.category === 'liquid').map((mat) => {
                      const active = settings.material === mat.id
                      return (
                        <button
                          key={mat.id}
                          type="button"
                          onClick={() => applyMaterialPreset(mat.id)}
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

                {/* High-Frost Eye-Care Presets (2 Variants) */}
                <div>
                  <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    高磨砂护眼预设（2 款 · 复杂壁纸下强保文字清晰）
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {MATERIAL_OPTIONS.filter((m) => m.category === 'classic').map((mat) => {
                      const active = settings.material === mat.id
                      return (
                        <button
                          key={mat.id}
                          type="button"
                          onClick={() => applyMaterialPreset(mat.id)}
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

                {/* Official liquid-glass-react Optical Fine-Tuning Panel */}
                <div className={panelSection}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[12px]">
                      液态玻璃光学参数精调（{currentMaterialMeta.name}）
                    </span>
                    <span className={`text-[10.5px] ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
                      100% 通透 = 纯水滴无底色
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3.5 gap-y-2.5">
                    <div>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>
                          磨砂雾度（blurAmount）
                        </span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/60'}>
                          {settings.blurStrength === 0 ? '0px · 极清透' : `${settings.blurStrength}px`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        step={1}
                        value={settings.blurStrength}
                        style={sliderTrackStyle(settings.blurStrength, 0, 40)}
                        onChange={(e) =>
                          onUpdateSettings({ blurStrength: parseInt(e.target.value, 10) })
                        }
                        className="w-full glass-slider"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>
                          通透度（底色透明）
                        </span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/60'}>
                          {glassTransparencyPct >= 100 ? '100% · 纯原味' : `${glassTransparencyPct}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={100}
                        step={1}
                        value={glassTransparencyPct}
                        style={sliderTrackStyle(glassTransparencyPct, 8, 100)}
                        onChange={(e) => {
                          const pct = parseInt(e.target.value, 10)
                          onUpdateSettings({ glassOpacity: +((100 - pct) / 100).toFixed(2) })
                        }}
                        className="w-full glass-slider"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>
                          折射强度（displacement）
                        </span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/60'}>
                          {settings.refractionStrength === 0 ? '关闭' : `${settings.refractionStrength}`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={140}
                        step={5}
                        value={settings.refractionStrength}
                        style={sliderTrackStyle(settings.refractionStrength, 0, 140)}
                        onChange={(e) =>
                          onUpdateSettings({ refractionStrength: parseInt(e.target.value, 10) })
                        }
                        className="w-full glass-slider"
                      />
                    </div>

                    <div className={settings.refractionStrength > 0 ? '' : 'opacity-45'}>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>
                          RGB 色散（aberration）
                        </span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/60'}>
                          {settings.refractionStrength > 0
                            ? `${(Math.min(60, settings.dispersionStrength) / 10).toFixed(1)}`
                            : '需开折射'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        step={5}
                        disabled={settings.refractionStrength === 0}
                        value={Math.min(60, settings.dispersionStrength)}
                        style={sliderTrackStyle(
                          Math.min(60, settings.dispersionStrength),
                          0,
                          60,
                          settings.refractionStrength === 0
                        )}
                        onChange={(e) =>
                          onUpdateSettings({ dispersionStrength: parseInt(e.target.value, 10) })
                        }
                        className="w-full glass-slider"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>
                          液态弹性（elasticity）
                        </span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/60'}>
                          {(settings.glassElasticity ?? 0.12) === 0
                            ? '关闭'
                            : (settings.glassElasticity ?? 0.12).toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={35}
                        step={1}
                        value={Math.round((settings.glassElasticity ?? 0.12) * 100)}
                        style={sliderTrackStyle(Math.round((settings.glassElasticity ?? 0.12) * 100), 0, 35)}
                        onChange={(e) =>
                          onUpdateSettings({
                            glassElasticity: +(parseInt(e.target.value, 10) / 100).toFixed(2),
                          })
                        }
                        className="w-full glass-slider"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1 text-[11.5px]">
                        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>
                          色彩鲜活（saturation）
                        </span>
                        <span className={isLight ? 'text-slate-500' : 'text-white/60'}>
                          {settings.saturationBoost}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={80}
                        max={250}
                        step={5}
                        value={Math.min(250, settings.saturationBoost)}
                        style={sliderTrackStyle(Math.min(250, settings.saturationBoost), 80, 250)}
                        onChange={(e) =>
                          onUpdateSettings({ saturationBoost: parseInt(e.target.value, 10) })
                        }
                        className="w-full glass-slider"
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ================= TAB 3: 神灯与文件夹动画面板（点击文件夹展开动效 + 图标姿态 + 阻尼手感） ================= */}
            {tab === 'drawer' && (
              <motion.div
                key="tab-drawer"
                custom={tabDir}
                variants={tabVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3.5"
              >
                {/* Section 1: Bubble / Genie Expand Animations */}
                <div className={panelSection}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[12px]">
                        ① 点击文件夹展开动效（神灯 WebGL / GSAP Flip）
                      </div>
                      <div className={`text-[10.5px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-white/55'}`}>
                        控制点击分组或实时目录后，气泡抽屉的弹出与收回方式
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onPreviewDrawerAnimation}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors shrink-0 ${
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
                    {DRAWER_ANIMATION_OPTIONS.filter((o) => o.category === 'bubble').map((opt) => {
                      const active = normalizeDrawerAnimation(settings.drawerAnimation) === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ drawerAnimation: opt.id })}
                          className={`p-2 rounded-xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                            active ? activeCard : subtleCard
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-[12px]">
                            <span>{opt.name}</span>
                            {opt.badge && (
                              <span
                                className={`px-1.5 py-[0.5px] rounded-md text-[9.5px] font-bold ${
                                  active
                                    ? 'bg-sky-500 text-white'
                                    : isLight
                                      ? 'bg-sky-500/15 text-sky-700'
                                      : 'bg-sky-400/20 text-sky-300'
                                }`}
                              >
                                {opt.badge}
                              </span>
                            )}
                          </div>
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
                  </div>

                  <div
                    className={`text-[10.5px] font-semibold pt-1 ${
                      isLight ? 'text-slate-500' : 'text-white/50'
                    }`}
                  >
                    特殊视图 / 极速展开
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DRAWER_ANIMATION_OPTIONS.filter((o) => o.category === 'classic').map((opt) => {
                      const active = normalizeDrawerAnimation(settings.drawerAnimation) === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ drawerAnimation: opt.id })}
                          className={`p-2 rounded-xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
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

                {/* Section 2: Folder Icon Pose Animation */}
                <div className={panelSection}>
                  <div className="font-semibold text-[12px]">
                    ② 底座文件夹图标姿态（独立混搭）
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {FOLDER_ICON_ANIMATION_OPTIONS.map((opt) => {
                      const active = (settings.folderIconAnimation ?? 'flap-3d') === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ folderIconAnimation: opt.id })}
                          className={`p-2 rounded-xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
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
                  </div>
                </div>

                {/* Section 3: Motion Feel / Speed */}
                <div className={panelSection}>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[12px]">③ 动画速度与物理弹簧手感</div>
                      <div className={`text-[10.5px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-white/55'}`}>
                        同时调节神灯展开时长（干脆 300ms / 丝滑 380ms / 弹性 460ms）与弹簧回弹阻尼
                      </div>
                    </div>
                    <div
                      className={`grid grid-cols-3 p-0.5 rounded-xl border shrink-0 w-44 ${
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
                </div>
              </motion.div>
            )}

            {/* ================= TAB 4: 系统与行为（位置锁定 + 自动隐藏 + 快捷键 + 自启） ================= */}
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
                {/* Dock Dragging / Horizontal Position & Lock Card */}
                <div className={panelSection}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[12px]">Dock 自由移动与锁定</div>
                      <div className={`text-[10.5px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-white/55'}`}>
                        未锁定时，按住 Dock 空白处可自由拖动，双击空白处自动居中
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ dockOffsetX: 0, bottomMargin: 12 })}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${
                          isLight
                            ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                            : 'bg-white/10 hover:bg-white/18 text-white/88'
                        }`}
                      >
                        居中复位
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ dockLocked: !settings.dockLocked })}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${
                          settings.dockLocked
                            ? 'bg-amber-500 text-white'
                            : isLight
                              ? 'bg-sky-500/15 hover:bg-sky-500/24 text-sky-700'
                              : 'bg-sky-500/22 hover:bg-sky-500/32 text-sky-200'
                        }`}
                      >
                        {settings.dockLocked ? '已锁定' : '可拖动'}
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-1 text-[11px]">
                      <span className={isLight ? 'text-slate-600' : 'text-white/70'}>水平偏移位置</span>
                      <span className={isLight ? 'text-slate-500' : 'text-white/55'}>
                        {(settings.dockOffsetX ?? 0) === 0
                          ? '屏幕居中 (0px)'
                          : `${(settings.dockOffsetX ?? 0) > 0 ? '+' : ''}${settings.dockOffsetX}px`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-600}
                      max={600}
                      step={4}
                      value={settings.dockOffsetX ?? 0}
                      style={sliderTrackStyle(settings.dockOffsetX ?? 0, -600, 600)}
                      onChange={(e) =>
                        onUpdateSettings({ dockOffsetX: parseInt(e.target.value, 10) })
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
                      sub: '滑底唤出 · 点外秒收',
                      value: settings.autoHide,
                      onClick: () => onUpdateSettings({ autoHide: !settings.autoHide }),
                    },
                    {
                      label: '智能全屏避让',
                      sub: settings.autoHideFullscreen ? '游戏/视频全屏隐身' : '全屏保持显示',
                      value: settings.autoHideFullscreen,
                      onClick: () =>
                        onUpdateSettings({ autoHideFullscreen: !settings.autoHideFullscreen }),
                    },
                    {
                      label: '运行光点切窗口',
                      sub: settings.showRunningIndicators ? '亮光点 · 点它切前台' : '已关闭运行状态',
                      value: settings.showRunningIndicators,
                      onClick: () =>
                        onUpdateSettings({
                          showRunningIndicators: !settings.showRunningIndicators,
                        }),
                    },
                    {
                      label: '右侧最近打开板块',
                      sub:
                        settings.showRecentApps !== false
                          ? '运行窗口 · 悬浮看预览'
                          : '已隐藏右侧板块',
                      value: settings.showRecentApps !== false,
                      onClick: () =>
                        onUpdateSettings({
                          showRecentApps: settings.showRecentApps === false,
                        }),
                    },
                    {
                      label: 'Alt+Space 命令栏',
                      sub: settings.globalHotkeyEnabled
                        ? hotkeyRegistered
                          ? '搜软件/算术/指令'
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

                {settings.showRecentApps !== false && (
                  <div className={`mt-2.5 p-2.5 rounded-2xl border ${subtleCard}`}>
                    <div className="flex items-center justify-between text-[11.5px] mb-1.5">
                      <span className="font-semibold">最近打开最多显示</span>
                      <span className="tabular-nums opacity-75">{settings.maxRecentApps ?? 10} 个程序</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={16}
                      step={1}
                      value={settings.maxRecentApps ?? 10}
                      onChange={(e) => onUpdateSettings({ maxRecentApps: Number(e.target.value) })}
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                  </div>
                )}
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
