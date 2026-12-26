import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  FolderOpen, Gauge, Layers, Monitor, Moon, Palette, Play, Power, RefreshCw, RotateCcw, Sliders, Sparkles, Sun, Wand2, X,
} from 'lucide-react'
import type { BackdropMode, ColorMode, CornerStyle, DockSettings, PerformanceState } from '../types/dock'
import {
  DOCK_STYLE_OPTIONS, DRAWER_ANIMATION_OPTIONS, FOLDER_ICON_ANIMATION_OPTIONS, HOVER_EFFECT_OPTIONS,
  MATERIAL_OPTIONS, MOTION_FEEL_OPTIONS, PERFORMANCE_MODE_OPTIONS, getMaterialMeta, getMotionFeel, normalizeDrawerAnimation,
} from '../theme/designTokens'
import { GlassOverlayPanel, type GlassSurfaceConfig, uiTone } from './glassShared'

type SettingsTab = 'tray' | 'glass' | 'drawer' | 'system'

interface SettingsOverlayProps {
  settings: DockSettings
  glass: GlassSurfaceConfig
  performanceState?: PerformanceState
  autoStart: boolean
  hotkeyRegistered: boolean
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

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'tray', label: '托盘样式', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'glass', label: '液态玻璃', icon: <Palette className="w-3.5 h-3.5" /> },
  { id: 'drawer', label: '神灯与文件夹', icon: <Wand2 className="w-3.5 h-3.5" /> },
  { id: 'system', label: '系统与行为', icon: <Sliders className="w-3.5 h-3.5" /> },
]

const TIER_META: Record<string, { label: string; cls: string }> = {
  normal: { label: '满血运行', cls: 'bg-emerald-500/18 text-emerald-400 border-emerald-400/35' },
  reduced: { label: '均衡降载', cls: 'bg-amber-500/20 text-amber-400 border-amber-400/40' },
  minimal: { label: '极限节能', cls: 'bg-sky-500/20 text-sky-400 border-sky-400/40' },
}

export const SettingsOverlay: React.FC<SettingsOverlayProps> = ({
  settings, glass, performanceState, autoStart, hotkeyRegistered, layoutKey, onBoundsChange, overlayRef,
  onUpdateSettings, onPreviewDrawerAnimation, onResetAppearance, onToggleAutoStart, onRefreshBackdrop, onOpenDataFolder, onExitApp, onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('tray')
  const [tabDir, setTabDir] = useState(1)
  const isLight = glass.resolvedMode === 'light'
  const tone = uiTone(isLight)
  const feel = getMotionFeel(settings.motionFeel)
  const degraded = glass.performanceTier !== 'normal'
  const currentMaterialMeta = getMaterialMeta(settings.material)

  const applyMaterialPreset = (matId: typeof settings.material) =>
    onUpdateSettings({ material: matId, ...getMaterialMeta(matId).preset })
  const applyShelfMaterialPreset = (matId: typeof settings.shelfMaterial) => {
    const p = getMaterialMeta(matId).preset
    onUpdateSettings({ shelfMaterial: matId, shelfOpacity: p.glassOpacity, shelfBlur: p.blurStrength, shelfSpecular: p.specularIntensity })
  }

  const glassTransparencyPct = Math.round((1 - settings.glassOpacity) * 100)
  const shelfTransparencyPct = Math.round((1 - settings.shelfOpacity) * 100)
  const shelfTaperVal = settings.shelfTaper ?? 50
  const shelfBottomGlowVal = Boolean(settings.shelfBottomGlow)
  const waveScaleLabel = (1 + 0.62 * (settings.waveIntensity / 100)).toFixed(2)
  const perfMode = settings.performanceMode ?? 'auto'
  const perfInfo = performanceState ?? { tier: glass.performanceTier, cpu: 0, gpu: 0, mem: 0, onBattery: false, powerSaver: false }
  const tierMeta = TIER_META[glass.performanceTier] ?? TIER_META.normal

  const switchTab = (next: SettingsTab) => {
    if (next === tab) return
    setTabDir(TABS.findIndex((t) => t.id === next) > TABS.findIndex((t) => t.id === tab) ? 1 : -1)
    setTab(next)
  }

  const subtleCard = isLight
    ? 'border-slate-900/10 bg-white/55 hover:bg-white/80 text-slate-800'
    : 'border-white/12 bg-white/6 hover:bg-white/12 text-white/92'
  const activeCard = isLight
    ? 'border-sky-500 bg-sky-500/18 text-slate-900 shadow-[0_0_14px_rgba(14,165,233,0.22)]'
    : 'border-sky-400 bg-sky-500/22 text-white shadow-[0_0_16px_rgba(56,189,248,0.28)]'
  const panelSection = isLight
    ? 'p-3 rounded-2xl border border-slate-900/10 bg-white/50 text-slate-800 space-y-2.5'
    : 'p-3 rounded-2xl border border-white/14 bg-white/6 text-white/92 space-y-2.5'
  const segWrap = isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'

  const sliderStyle = (val: number, min: number, max: number, disabled = false): React.CSSProperties => {
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100))
    const fill = disabled ? 'rgba(148,163,184,0.45)' : isLight ? '#0284c7' : '#38bdf8'
    const rest = isLight ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.16)'
    return { background: `linear-gradient(to right, ${fill} 0%, ${fill} ${pct}%, ${rest} ${pct}%, ${rest} 100%)` }
  }

  const renderSlider = (opts: {
    label: string; valueText: string; value: number; min: number; max: number; step?: number
    disabled?: boolean; compact?: boolean; span2?: boolean; onChange: (v: number) => void
  }) => (
    <div className={`${opts.span2 ? 'col-span-2' : ''} ${opts.disabled ? 'opacity-45' : ''}`}>
      <div className={`flex justify-between mb-1 ${opts.compact ? 'text-[11px]' : 'text-[11.5px]'}`}>
        <span className={isLight ? 'text-slate-700' : 'text-white/85'}>{opts.label}</span>
        <span className={tone.subtle}>{opts.valueText}</span>
      </div>
      <input
        type="range"
        min={opts.min} max={opts.max} step={opts.step ?? 1}
        disabled={opts.disabled}
        value={opts.value}
        style={sliderStyle(opts.value, opts.min, opts.max, opts.disabled)}
        onChange={(e) => opts.onChange(parseInt(e.target.value, 10))}
        className="w-full glass-slider"
      />
    </div>
  )

  const renderTogglePill = (label: string, on: boolean, onClick: () => void, title?: string) => (
    <button
      key={label} type="button" onClick={onClick} title={title}
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${on ? activeCard : subtleCard}`}
    >
      <span>{label}</span>
      <span className={`w-2 h-2 rounded-full ${on ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]' : 'bg-slate-400/50'}`} />
    </button>
  )

  const renderSegmented = <T extends string>(
    options: { id: T; label: string; icon?: React.ReactNode }[],
    value: T,
    onSelect: (id: T) => void,
    cls = 'grid grid-cols-3'
  ) => (
    <div className={`${cls} p-0.5 rounded-xl border ${segWrap}`}>
      {options.map((o) => (
        <button
          key={o.id} type="button" onClick={() => onSelect(o.id)}
          className={`flex items-center justify-center gap-1 px-2 py-1 rounded-[10px] text-[11px] font-medium cursor-pointer transition-colors ${
            value === o.id ? 'bg-sky-500 text-white shadow-xs' : isLight ? 'text-slate-700 hover:text-slate-900' : 'text-white/70 hover:text-white'
          }`}
        >
          {o.icon}<span>{o.label}</span>
        </button>
      ))}
    </div>
  )

  const renderOptionCard = (
    key: string, title: string, desc: string, active: boolean, onClick: () => void,
    extra?: { badge?: string; swatch?: string; compact?: boolean }
  ) => (
    <button
      key={key} type="button" onClick={onClick}
      className={`p-2 ${extra?.swatch ? 'rounded-2xl' : 'rounded-xl'} text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${active ? activeCard : subtleCard}`}
    >
      {extra?.swatch && (
        <div
          className={`w-full ${extra.compact ? 'h-4.5' : 'h-5'} rounded-lg mb-1.5 border shadow-inner ${isLight ? 'border-slate-900/15' : 'border-white/35'}`}
          style={{ background: extra.swatch }}
        />
      )}
      <div className={`flex items-center gap-1.5 font-semibold ${extra?.compact ? 'text-[11.5px]' : 'text-[12px]'}`}>
        <span>{title}</span>
        {extra?.badge && (
          <span className={`px-1.5 py-[0.5px] rounded-md text-[9.5px] font-bold ${
            active ? 'bg-sky-500 text-white' : isLight ? 'bg-sky-500/15 text-sky-700' : 'bg-sky-400/20 text-sky-300'
          }`}>{extra.badge}</span>
        )}
      </div>
      <div className={`text-[10px] mt-0.5 leading-snug ${extra?.swatch ? 'truncate' : ''} ${tone.muted}`}>{desc}</div>
    </button>
  )

  const footerActions = [
    { label: '刷新背景', icon: <RefreshCw className="w-3.5 h-3.5" />, onClick: onRefreshBackdrop },
    { label: '配置目录', icon: <FolderOpen className="w-3.5 h-3.5" />, onClick: onOpenDataFolder },
    { label: '重置外观', icon: <RotateCcw className="w-3.5 h-3.5" />, onClick: onResetAppearance },
  ]

  const systemToggles = [
    { label: '贴边自动隐藏', sub: '滑底唤出 · 点外秒收', value: settings.autoHide, onClick: () => onUpdateSettings({ autoHide: !settings.autoHide }) },
    { label: '智能全屏避让', sub: settings.autoHideFullscreen ? '游戏/视频全屏隐身' : '全屏保持显示', value: settings.autoHideFullscreen, onClick: () => onUpdateSettings({ autoHideFullscreen: !settings.autoHideFullscreen }) },
    { label: '运行光点切窗口', sub: settings.showRunningIndicators ? '亮光点 · 点它切前台' : '已关闭运行状态', value: settings.showRunningIndicators, onClick: () => onUpdateSettings({ showRunningIndicators: !settings.showRunningIndicators }) },
    { label: '右侧最近打开板块', sub: settings.showRecentApps !== false ? '运行窗口 · 悬浮看预览' : '已隐藏右侧板块', value: settings.showRecentApps !== false, onClick: () => onUpdateSettings({ showRecentApps: settings.showRecentApps === false }) },
    { label: 'Alt+Space 命令栏', sub: settings.globalHotkeyEnabled ? (hotkeyRegistered ? '搜软件/算术/指令' : '热键被占用') : '已关闭', value: settings.globalHotkeyEnabled, onClick: () => onUpdateSettings({ globalHotkeyEnabled: !settings.globalHotkeyEnabled }) },
    { label: '开机自动启动', sub: autoStart ? '随系统启动' : '手动启动', value: autoStart, onClick: () => onToggleAutoStart(!autoStart) },
  ]

  return (
    <GlassOverlayPanel glass={glass} overlayRef={overlayRef} layoutKey={layoutKey} onBoundsChange={onBoundsChange} widthClass="w-[min(94vw,612px)]" contentClassName="p-4">
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-2 shrink-0">
          <Sparkles className={`w-4 h-4 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
          <h3 className={`text-[14px] font-semibold ${tone.text}`}>Win Dock 工作台</h3>
        </div>

        <div className={`flex items-center p-0.5 rounded-full border ${segWrap}`}>
          {TABS.map((t) => {
            const active = tab === t.id
            return (
              <button
                key={t.id} type="button" onClick={() => switchTab(t.id)}
                className={`relative flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  active ? 'text-white' : isLight ? 'text-slate-700 hover:text-slate-900' : 'text-white/70 hover:text-white'
                }`}
              >
                {active && (degraded ? (
                  <div className="absolute inset-0 rounded-full bg-sky-500 shadow-[0_2px_10px_rgba(56,189,248,0.45)]" />
                ) : (
                  <motion.div layoutId="settings-tab-pill" transition={{ type: 'spring', ...feel.pointerSpring }}
                    className="absolute inset-0 rounded-full bg-sky-500 shadow-[0_2px_10px_rgba(56,189,248,0.45)]" />
                ))}
                <span className="relative z-10">{t.icon}</span>
                <span className="relative z-10">{t.label}</span>
              </button>
            )
          })}
        </div>

        <button type="button" onClick={onClose} className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center cursor-pointer transition-colors ${tone.btn}`}>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="min-h-[340px] max-h-[430px] overflow-y-auto overflow-x-hidden glass-scroll pr-0.5 text-[12px]">
        <AnimatePresence mode="wait" initial={false} custom={tabDir}>
          <motion.div
            key={`tab-${tab}`}
            initial={{ opacity: 0, x: degraded ? 0 : tabDir * 14 }}
            animate={{ opacity: 1, x: 0, transition: { duration: degraded ? 0.08 : 0.16, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, x: degraded ? 0 : -tabDir * 10, transition: { duration: 0.08, ease: 'easeIn' } }}
            className="space-y-3.5"
          >
            {tab === 'tray' && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className={`font-medium ${tone.muted}`}>Dock 托盘形态</span>
                    {renderSegmented(CORNER_STYLES, settings.cornerStyle, (cornerStyle) => onUpdateSettings({ cornerStyle }), 'inline-flex')}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {DOCK_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id} type="button" onClick={() => onUpdateSettings({ dockStyle: opt.id })}
                        className={`flex items-center gap-2.5 p-2 rounded-2xl text-left border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                          settings.dockStyle === opt.id ? activeCard : subtleCard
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
                              <div className={`w-10 h-2.5 rounded-t-[2px] rounded-b-[4px] border-b-2 ${isLight ? 'bg-sky-500/22 border-sky-600/60' : 'bg-white/25 border-white/70'}`}
                                style={{ clipPath: 'polygon(12% 0%, 88% 0%, 100% 100%, 0% 100%)' }} />
                            </div>
                          ) : (
                            <div className={`w-10 h-4.5 rounded-full border flex items-center justify-center gap-1 ${isLight ? 'bg-sky-500/18 border-sky-600/45' : 'bg-white/16 border-white/45'}`}>
                              <span className="w-1.5 h-1.5 rounded-[2px] bg-sky-400" />
                              <span className="w-1.5 h-1.5 rounded-[2px] bg-amber-400" />
                              <span className="w-1.5 h-1.5 rounded-[2px] bg-violet-400" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[12px]">{opt.name}</div>
                          <div className={`text-[10px] mt-0.5 truncate ${tone.muted}`}>{opt.desc}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {settings.dockStyle === 'glass-shelf' && (
                  <div className={panelSection}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[12px]">3D 玻璃托盘几何与光效</span>
                      <div className="flex items-center gap-1.5">
                        {renderTogglePill('托盘底部光线', shelfBottomGlowVal, () => onUpdateSettings({ shelfBottomGlow: !shelfBottomGlowVal }), '关闭后彻底去除托盘底边反光带与贴地扫光')}
                        {renderTogglePill('托盘独立材质', settings.shelfCustomMaterial, () => onUpdateSettings({ shelfCustomMaterial: !settings.shelfCustomMaterial }))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3.5 gap-y-2.5">
                      {renderSlider({ label: '托盘长度（左右延伸）', valueText: `+${settings.shelfLength}px`, value: settings.shelfLength, min: 0, max: 96, step: 2, onChange: (shelfLength) => onUpdateSettings({ shelfLength }) })}
                      {renderSlider({ label: '托盘宽度（前后纵深）', valueText: `${settings.shelfDepth}px`, value: settings.shelfDepth, min: 32, max: 92, step: 2, onChange: (shelfDepth) => onUpdateSettings({ shelfDepth }) })}
                      {renderSlider({ label: '左右收拢角度（梯形斜度）', valueText: shelfTaperVal === 0 ? '0% · 平直' : shelfTaperVal === 50 ? '50% · 默认' : `${shelfTaperVal}%`, value: shelfTaperVal, min: 0, max: 100, step: 2, onChange: (shelfTaper) => onUpdateSettings({ shelfTaper }) })}
                      {renderSlider({ label: '桌面倾斜角度', valueText: `${settings.shelfTilt}°`, value: settings.shelfTilt, min: 24, max: 64, onChange: (shelfTilt) => onUpdateSettings({ shelfTilt }) })}
                      {renderSlider({ label: '托盘前切厚度（拉到 0px 彻底去除底边线）', valueText: settings.shelfThickness === 0 ? '0px · 无底边' : `${settings.shelfThickness}px`, value: settings.shelfThickness, min: 0, max: 18, span2: true, onChange: (shelfThickness) => onUpdateSettings({ shelfThickness }) })}
                    </div>

                    {settings.shelfCustomMaterial && (
                      <div className={`pt-2.5 border-t space-y-2 ${tone.border}`}>
                        <div className="flex flex-wrap gap-1.5">
                          {MATERIAL_OPTIONS.map((mat) => (
                            <button
                              key={mat.id} type="button" onClick={() => applyShelfMaterialPreset(mat.id)}
                              className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${settings.shelfMaterial === mat.id ? activeCard : subtleCard}`}
                            >
                              <span className="w-2.5 h-2.5 rounded-full border border-white/50 shrink-0" style={{ background: isLight ? mat.swatchLight : mat.swatchDark }} />
                              <span>{mat.name}</span>
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-2.5">
                          {renderSlider({ label: '托盘磨砂', valueText: settings.shelfBlur === 0 ? '极清透' : `${settings.shelfBlur}px`, value: settings.shelfBlur, min: 0, max: 40, compact: true, onChange: (shelfBlur) => onUpdateSettings({ shelfBlur }) })}
                          {renderSlider({ label: '托盘通透', valueText: `${shelfTransparencyPct}%`, value: shelfTransparencyPct, min: 8, max: 95, compact: true, onChange: (pct) => onUpdateSettings({ shelfOpacity: +((100 - pct) / 100).toFixed(2) }) })}
                          {renderSlider({ label: '托盘高光', valueText: `${settings.shelfSpecular}%`, value: settings.shelfSpecular, min: 0, max: 150, step: 5, compact: true, onChange: (shelfSpecular) => onUpdateSettings({ shelfSpecular }) })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className={panelSection}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[12px]">Dock 图标尺寸与悬停波浪</span>
                    <div className="flex items-center gap-1.5">
                      {renderTogglePill('底部倒影', settings.showReflection, () => onUpdateSettings({ showReflection: !settings.showReflection }))}
                      {renderTogglePill('悬停名称', settings.showTooltips, () => onUpdateSettings({ showTooltips: !settings.showTooltips }))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {renderSlider({ label: '图标尺寸', valueText: `${settings.iconSize}px`, value: settings.iconSize, min: 38, max: 62, step: 2, onChange: (iconSize) => onUpdateSettings({ iconSize }) })}
                    {renderSlider({ label: '底部悬浮高度', valueText: `${settings.bottomMargin}px`, value: settings.bottomMargin, min: 0, max: 280, step: 2, onChange: (bottomMargin) => onUpdateSettings({ bottomMargin }) })}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {HOVER_EFFECT_OPTIONS.map((opt) =>
                      renderOptionCard(opt.id, opt.name, opt.desc, settings.hoverEffect === opt.id, () => onUpdateSettings({ hoverEffect: opt.id }), { compact: true })
                    )}
                    <div className={`p-2 rounded-xl border flex flex-col justify-center ${
                      settings.hoverEffect === 'macos-wave'
                        ? isLight ? 'border-sky-500/40 bg-sky-500/10 text-slate-800' : 'border-sky-400/40 bg-sky-500/12 text-white/90'
                        : isLight ? 'border-slate-900/12 bg-slate-900/4 text-slate-500 opacity-60' : 'border-white/12 bg-white/4 text-white/55 opacity-60'
                    }`}>
                      {renderSlider({
                        label: '波浪拱起幅度', valueText: `${waveScaleLabel}×`, value: settings.waveIntensity, min: 40, max: 160, step: 5,
                        compact: true, disabled: settings.hoverEffect !== 'macos-wave', onChange: (waveIntensity) => onUpdateSettings({ waveIntensity }),
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}

            {tab === 'glass' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className={`mb-1.5 font-medium ${tone.muted}`}>明暗主题</div>
                    {renderSegmented(COLOR_MODES, settings.colorMode, (colorMode) => onUpdateSettings({ colorMode }))}
                  </div>
                  <div>
                    <div className={`mb-1.5 font-medium ${tone.muted}`}>玻璃穿透背景来源</div>
                    {renderSegmented<BackdropMode>(
                      [{ id: 'wallpaper', label: '桌面壁纸（省电）' }, { id: 'live', label: '实时窗口（DXGI）' }],
                      settings.backdropMode, (backdropMode) => onUpdateSettings({ backdropMode }), 'grid grid-cols-2'
                    )}
                  </div>
                </div>

                {[
                  { cat: 'liquid' as const, title: '液态玻璃核心预设（4 款 · 0% 遮挡底色纯原味）', compact: false },
                  { cat: 'classic' as const, title: '高磨砂护眼预设（2 款 · 复杂壁纸下强保文字清晰）', compact: true },
                ].map((group) => (
                  <div key={group.cat}>
                    <div className={`mb-1.5 font-medium ${tone.muted}`}>{group.title}</div>
                    <div className="grid grid-cols-2 gap-2">
                      {MATERIAL_OPTIONS.filter((m) => m.category === group.cat).map((mat) =>
                        renderOptionCard(mat.id, mat.name, mat.tagline, settings.material === mat.id, () => applyMaterialPreset(mat.id), {
                          swatch: isLight ? mat.swatchLight : mat.swatchDark, compact: group.compact,
                        })
                      )}
                    </div>
                  </div>
                ))}

                <div className={panelSection}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[12px]">液态玻璃光学参数精调（{currentMaterialMeta.name}）</span>
                    <span className={`text-[10.5px] ${tone.subtle}`}>100% 通透 = 纯水滴无底色</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3.5 gap-y-2.5">
                    {renderSlider({ label: '磨砂雾度（blurAmount）', valueText: settings.blurStrength === 0 ? '0px · 极清透' : `${settings.blurStrength}px`, value: settings.blurStrength, min: 0, max: 40, onChange: (blurStrength) => onUpdateSettings({ blurStrength }) })}
                    {renderSlider({ label: '通透度（底色透明）', valueText: glassTransparencyPct >= 100 ? '100% · 纯原味' : `${glassTransparencyPct}%`, value: glassTransparencyPct, min: 8, max: 100, onChange: (pct) => onUpdateSettings({ glassOpacity: +((100 - pct) / 100).toFixed(2) }) })}
                    {renderSlider({ label: '折射强度（displacement）', valueText: settings.refractionStrength === 0 ? '关闭' : `${settings.refractionStrength}`, value: settings.refractionStrength, min: 0, max: 140, step: 5, onChange: (refractionStrength) => onUpdateSettings({ refractionStrength }) })}
                    {renderSlider({ label: 'RGB 色散（aberration）', valueText: settings.refractionStrength > 0 ? `${(Math.min(60, settings.dispersionStrength) / 10).toFixed(1)}` : '需开折射', value: Math.min(60, settings.dispersionStrength), min: 0, max: 60, step: 5, disabled: settings.refractionStrength === 0, onChange: (dispersionStrength) => onUpdateSettings({ dispersionStrength }) })}
                    {renderSlider({ label: '液态弹性（elasticity）', valueText: (settings.glassElasticity ?? 0.12) === 0 ? '关闭' : (settings.glassElasticity ?? 0.12).toFixed(2), value: Math.round((settings.glassElasticity ?? 0.12) * 100), min: 0, max: 35, onChange: (v) => onUpdateSettings({ glassElasticity: +(v / 100).toFixed(2) }) })}
                    {renderSlider({ label: '色彩鲜活（saturation）', valueText: `${settings.saturationBoost}%`, value: Math.min(250, settings.saturationBoost), min: 80, max: 250, step: 5, onChange: (saturationBoost) => onUpdateSettings({ saturationBoost }) })}
                  </div>
                </div>
              </>
            )}

            {tab === 'drawer' && (
              <>
                <div className={panelSection}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[12px]">① 点击文件夹展开动效（神灯 WebGL / GSAP Flip）</div>
                      <div className={`text-[10.5px] mt-0.5 ${tone.muted}`}>控制点击分组或实时目录后，气泡抽屉的弹出与收回方式</div>
                    </div>
                    <button type="button" onClick={onPreviewDrawerAnimation}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors shrink-0 ${
                        isLight ? 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-700' : 'bg-sky-500/20 hover:bg-sky-500/32 text-sky-300'
                      }`}>
                      <Play className="w-3 h-3" /><span>试看展开效果</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DRAWER_ANIMATION_OPTIONS.filter((o) => o.category === 'bubble').map((opt) =>
                      renderOptionCard(opt.id, opt.name, opt.desc, normalizeDrawerAnimation(settings.drawerAnimation) === opt.id, () => onUpdateSettings({ drawerAnimation: opt.id }), { badge: opt.badge })
                    )}
                  </div>
                  <div className={`text-[10.5px] font-semibold pt-1 ${tone.subtle}`}>特殊视图 / 极速展开</div>
                  <div className="grid grid-cols-2 gap-2">
                    {DRAWER_ANIMATION_OPTIONS.filter((o) => o.category === 'classic').map((opt) =>
                      renderOptionCard(opt.id, opt.name, opt.desc, normalizeDrawerAnimation(settings.drawerAnimation) === opt.id, () => onUpdateSettings({ drawerAnimation: opt.id }))
                    )}
                  </div>
                </div>

                <div className={panelSection}>
                  <div className="font-semibold text-[12px]">② 底座文件夹图标姿态（独立混搭）</div>
                  <div className="grid grid-cols-2 gap-2">
                    {FOLDER_ICON_ANIMATION_OPTIONS.map((opt) =>
                      renderOptionCard(opt.id, opt.name, opt.desc, (settings.folderIconAnimation ?? 'flap-3d') === opt.id, () => onUpdateSettings({ folderIconAnimation: opt.id }))
                    )}
                  </div>
                </div>

                <div className={panelSection}>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[12px]">③ 动画速度与物理弹簧手感</div>
                      <div className={`text-[10.5px] mt-0.5 ${tone.muted}`}>同时调节神灯展开时长（干脆 300ms / 丝滑 380ms / 弹性 460ms）与弹簧回弹阻尼</div>
                    </div>
                    <div className="shrink-0 w-44">
                      {renderSegmented(MOTION_FEEL_OPTIONS.map((f) => ({ id: f.id, label: f.name })), settings.motionFeel, (motionFeel) => onUpdateSettings({ motionFeel }))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {tab === 'system' && (
              <>
                {/* Performance Adaptive Mode Card */}
                <div className={panelSection}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Gauge className={`w-4 h-4 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
                      <span className="font-semibold text-[12px]">性能自适应模式</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${tierMeta.cls}`}>
                        {tierMeta.label}
                      </span>
                      <span className={`text-[10.5px] tabular-nums ${tone.subtle}`}>
                        GPU {perfInfo.gpu}% · CPU {perfInfo.cpu}% · 内存 {perfInfo.mem}%
                        {perfInfo.powerSaver ? ' · 节电模式' : perfInfo.onBattery ? ' · 电池' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {PERFORMANCE_MODE_OPTIONS.map((opt) =>
                      renderOptionCard(opt.id, opt.name, opt.desc, perfMode === opt.id, () => onUpdateSettings({ performanceMode: opt.id }), { compact: true })
                    )}
                  </div>
                  <div className={`text-[10.5px] ${tone.muted}`}>
                    监测 GPU / CPU / 内存与实时帧率；显卡或系统高负载（如视频补帧/游戏）时自动切为纯 CSS 轻量模式并暂停 DXGI 抓屏，基础功能丝滑不卡死
                  </div>
                </div>

                <div className={panelSection}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[12px]">Dock 自由移动与锁定</div>
                      <div className={`text-[10.5px] mt-0.5 ${tone.muted}`}>未锁定时，按住 Dock 空白处可自由拖动，双击空白处自动居中</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button type="button" onClick={() => onUpdateSettings({ dockOffsetX: 0, bottomMargin: 12 })}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${tone.btn}`}>居中复位</button>
                      <button type="button" onClick={() => onUpdateSettings({ dockLocked: !settings.dockLocked })}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${
                          settings.dockLocked ? 'bg-amber-500 text-white' : isLight ? 'bg-sky-500/15 hover:bg-sky-500/24 text-sky-700' : 'bg-sky-500/22 hover:bg-sky-500/32 text-sky-200'
                        }`}>
                        {settings.dockLocked ? '已锁定' : '可拖动'}
                      </button>
                    </div>
                  </div>
                  {renderSlider({
                    label: '水平偏移位置',
                    valueText: (settings.dockOffsetX ?? 0) === 0 ? '屏幕居中 (0px)' : `${(settings.dockOffsetX ?? 0) > 0 ? '+' : ''}${settings.dockOffsetX}px`,
                    value: settings.dockOffsetX ?? 0, min: -600, max: 600, step: 4, compact: true,
                    onChange: (dockOffsetX) => onUpdateSettings({ dockOffsetX }),
                  })}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {systemToggles.map((item) => (
                    <button key={item.label} type="button" onClick={item.onClick}
                      className={`p-2.5 rounded-2xl border text-left cursor-pointer transition-colors ${item.value ? activeCard : subtleCard}`}>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-[11.5px]">{item.label}</span>
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.value ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]' : 'bg-slate-400/45'}`} />
                      </div>
                      <div className={`text-[10px] mt-1 ${tone.muted}`}>{item.sub}</div>
                    </button>
                  ))}
                </div>

                {settings.showRecentApps !== false && (
                  <div className={panelSection}>
                    {renderSlider({
                      label: '最近打开最多显示', valueText: `${settings.maxRecentApps ?? 10} 个程序`,
                      value: settings.maxRecentApps ?? 10, min: 4, max: 16, onChange: (maxRecentApps) => onUpdateSettings({ maxRecentApps }),
                    })}
                  </div>
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className={`flex items-center justify-between mt-3 pt-2.5 border-t ${tone.border}`}>
        <div className="flex items-center gap-1.5">
          {footerActions.map((a) => (
            <button key={a.label} type="button" onClick={a.onClick}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] cursor-pointer transition-colors ${tone.btn}`}>
              {a.icon}<span>{a.label}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onExitApp}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
            isLight ? 'bg-rose-500/14 hover:bg-rose-500/24 text-rose-600' : 'bg-rose-500/20 hover:bg-rose-500/35 text-rose-300'
          }`}>
          <Power className="w-3.5 h-3.5" /><span>退出</span>
        </button>
      </div>
    </GlassOverlayPanel>
  )
}
