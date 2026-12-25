import React from 'react'
import { motion } from 'motion/react'
import { FolderOpen, Power, RefreshCw, Sparkles, X } from 'lucide-react'
import type { BackdropMode, DockSettings, GlassTheme, ViewportMetrics } from '../types/dock'
import { LiquidGlassSurface } from './LiquidGlassSurface'

interface SettingsOverlayProps {
  settings: DockSettings
  autoStart: boolean
  backdropUrl: string | null
  viewport: ViewportMetrics | null
  overlayRef: React.RefObject<HTMLDivElement | null>
  onUpdateSettings: (patch: Partial<DockSettings>) => void
  onToggleAutoStart: (enabled: boolean) => void
  onRefreshBackdrop: () => void
  onOpenDataFolder: () => void
  onExitApp: () => void
  onClose: () => void
}

const THEMES: { id: GlassTheme; name: string; desc: string }[] = [
  { id: 'liquid-dark', name: '深色液态玻璃', desc: '折射高光 · 深邃通透' },
  { id: 'liquid-light', name: '浅色晶透玻璃', desc: '苹果风亮透 · 柔和流光' },
  { id: 'acrylic-dark', name: 'Win11 磨砂', desc: '经典亚克力 · 低调柔和' },
]

export const SettingsOverlay: React.FC<SettingsOverlayProps> = ({
  settings,
  autoStart,
  backdropUrl,
  viewport,
  overlayRef,
  onUpdateSettings,
  onToggleAutoStart,
  onRefreshBackdrop,
  onOpenDataFolder,
  onExitApp,
  onClose,
}) => {
  const isLight = settings.theme === 'liquid-light'

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 430, damping: 30 }}
      className="w-[min(92vw,460px)]"
    >
      <LiquidGlassSurface
        surfaceRef={overlayRef}
        theme={settings.theme}
        backdropUrl={backdropUrl}
        backdropMode={settings.backdropMode}
        viewport={viewport}
        opacity={settings.glassOpacity}
        roundedClass="rounded-[24px]"
        contentClassName="p-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <h3
              className={`text-[14px] font-semibold ${
                isLight ? 'text-slate-800' : 'text-white/95'
              }`}
            >
              外观与体验设置
            </h3>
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

        <div className="space-y-3.5 text-[12.5px]">
          {/* Theme selector */}
          <div>
            <div className={`mb-1.5 font-medium ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
              玻璃材质风格
            </div>
            <div className="grid grid-cols-3 gap-2">
              {THEMES.map((t) => {
                const active = settings.theme === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: t.id })}
                    className={`p-2 rounded-2xl text-left border cursor-pointer transition-all ${
                      active
                        ? 'border-sky-400 bg-sky-500/20 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
                        : isLight
                          ? 'border-slate-900/10 bg-white/50 hover:bg-white/75'
                          : 'border-white/12 bg-white/6 hover:bg-white/12'
                    }`}
                  >
                    <div
                      className={`font-semibold text-[12px] ${
                        isLight ? 'text-slate-800' : 'text-white/95'
                      }`}
                    >
                      {t.name}
                    </div>
                    <div
                      className={`text-[10.5px] mt-0.5 ${
                        isLight ? 'text-slate-600' : 'text-white/55'
                      }`}
                    >
                      {t.desc}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Backdrop refraction source */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className={`font-medium ${isLight ? 'text-slate-800' : 'text-white/90'}`}>
                玻璃背景穿透模式
              </div>
              <div className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-white/55'}`}>
                壁纸模式最省电丝滑；实时模式可透出背后窗口
              </div>
            </div>
            <div
              className={`flex rounded-xl p-0.5 border ${
                isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/8 border-white/12'
              }`}
            >
              {(['wallpaper', 'live'] as BackdropMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdateSettings({ backdropMode: mode })}
                  className={`px-2.5 py-1 rounded-[10px] text-[11.5px] font-medium cursor-pointer transition-colors ${
                    settings.backdropMode === mode
                      ? 'bg-sky-500 text-white shadow-xs'
                      : isLight
                        ? 'text-slate-700 hover:text-slate-900'
                        : 'text-white/70 hover:text-white'
                  }`}
                >
                  {mode === 'wallpaper' ? '桌面壁纸' : '实时窗口'}
                </button>
              ))}
            </div>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="flex justify-between mb-1">
                <span className={isLight ? 'text-slate-700' : 'text-white/80'}>玻璃浓度</span>
                <span className={isLight ? 'text-slate-600' : 'text-white/60'}>
                  {Math.round(settings.glassOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.88}
                step={0.03}
                value={settings.glassOpacity}
                onChange={(e) => onUpdateSettings({ glassOpacity: parseFloat(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className={isLight ? 'text-slate-700' : 'text-white/80'}>图标尺寸</span>
                <span className={isLight ? 'text-slate-600' : 'text-white/60'}>
                  {settings.iconSize}px
                </span>
              </div>
              <input
                type="range"
                min={38}
                max={60}
                step={2}
                value={settings.iconSize}
                onChange={(e) => onUpdateSettings({ iconSize: parseInt(e.target.value, 10) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            {[
              {
                label: '波浪放大',
                value: settings.magnification,
                onClick: () => onUpdateSettings({ magnification: !settings.magnification }),
              },
              {
                label: '贴边隐藏',
                value: settings.autoHide,
                onClick: () => onUpdateSettings({ autoHide: !settings.autoHide }),
              },
              {
                label: '开机自启',
                value: autoStart,
                onClick: () => onToggleAutoStart(!autoStart),
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={`flex items-center justify-between px-2.5 py-2 rounded-xl border cursor-pointer transition-colors ${
                  item.value
                    ? 'border-sky-400/70 bg-sky-500/20'
                    : isLight
                      ? 'border-slate-900/10 bg-white/45'
                      : 'border-white/12 bg-white/6'
                }`}
              >
                <span className={`text-[12px] font-medium ${isLight ? 'text-slate-800' : 'text-white/90'}`}>
                  {item.label}
                </span>
                <span
                  className={`w-2.5 h-2.5 rounded-full transition-colors ${
                    item.value
                      ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]'
                      : isLight
                        ? 'bg-slate-400/50'
                        : 'bg-white/25'
                  }`}
                />
              </button>
            ))}
          </div>

          {/* Bottom quick actions */}
          <div
            className={`flex items-center justify-between pt-2.5 border-t ${
              isLight ? 'border-slate-900/10' : 'border-white/12'
            }`}
          >
            <div className="flex items-center gap-2">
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
            </div>

            <button
              type="button"
              onClick={onExitApp}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 cursor-pointer transition-colors"
            >
              <Power className="w-3.5 h-3.5" />
              <span>退出程序</span>
            </button>
          </div>
        </div>
      </LiquidGlassSurface>
    </motion.div>
  )
}
