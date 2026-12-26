import React, { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { AppWindow, Check, Loader2, Search, Sparkles, X } from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockAppItem,
  GlassMaterial,
  MotionFeel,
  ResolvedColorMode,
  ScannedShortcut,
  ViewportMetrics,
} from '../types/dock'
import { hostBridge } from '../bridge/hostBridge'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

interface ScanImportOverlayProps {
  targetGroupId: string | null
  targetGroupName: string
  existingPaths: Set<string>
  material: GlassMaterial
  resolvedMode: ResolvedColorMode
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  glassOpacity: number
  blurStrength: number
  refractionStrength: number
  dispersionStrength: number
  specularIntensity: number
  saturationBoost: number
  cornerStyle: CornerStyle
  motionFeel: MotionFeel
  layoutKey?: string | number
  onBoundsChange?: () => void
  overlayRef: React.RefObject<HTMLDivElement | null>
  onImport: (targetGroupId: string | null, items: DockAppItem[]) => void
  onClose: () => void
}

export const ScanImportOverlay: React.FC<ScanImportOverlayProps> = ({
  targetGroupId,
  targetGroupName,
  existingPaths,
  material,
  resolvedMode,
  backdropUrl,
  backdropMode,
  viewport,
  glassOpacity,
  blurStrength,
  refractionStrength,
  dispersionStrength,
  specularIntensity,
  saturationBoost,
  cornerStyle,
  motionFeel,
  layoutKey,
  onBoundsChange,
  overlayRef,
  onImport,
  onClose,
}) => {
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(motionFeel)
  const roundedClass = getCornerRadiusClass(cornerStyle, 'panel')
  const [loading, setLoading] = useState(true)
  const [shortcuts, setShortcuts] = useState<ScannedShortcut[]>([])
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true)
    hostBridge.scanShortcuts().then((res) => {
      if (!alive) return
      setShortcuts(res.shortcuts ?? [])
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return shortcuts
    return shortcuts.filter(
      (s) => s.name.toLowerCase().includes(q) || s.source.toLowerCase().includes(q)
    )
  }, [shortcuts, query])

  const selectableFiltered = useMemo(
    () => filtered.filter((s) => !existingPaths.has(s.path.toLowerCase())),
    [filtered, existingPaths]
  )

  const togglePath = (path: string) => {
    if (existingPaths.has(path.toLowerCase())) return
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const handleToggleSelectAll = () => {
    if (selectedPaths.size > 0) {
      setSelectedPaths(new Set())
    } else {
      setSelectedPaths(new Set(selectableFiltered.map((s) => s.path)))
    }
  }

  const handleConfirm = () => {
    const chosen = shortcuts
      .filter((s) => selectedPaths.has(s.path))
      .map<DockAppItem>((s) => ({
        id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name: s.name,
        path: s.path,
        iconUrl: s.iconUrl,
      }))
    if (chosen.length > 0) {
      onImport(targetGroupId, chosen)
    }
    onClose()
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', ...feel.spring } }}
      exit={{ opacity: 0, y: 10, scale: 0.96, transition: feel.fastExit }}
      style={{ willChange: 'transform, opacity' }}
      className="pointer-events-auto w-[min(92vw,680px)]"
    >
      <LiquidGlassSurface
        surfaceRef={overlayRef}
        material={material}
        resolvedMode={resolvedMode}
        backdropUrl={backdropUrl}
        backdropMode={backdropMode}
        viewport={viewport}
        opacity={glassOpacity}
        blurStrength={blurStrength}
        refractionStrength={refractionStrength}
        dispersionStrength={dispersionStrength}
        specularIntensity={specularIntensity}
        saturationBoost={saturationBoost}
        roundedClass={roundedClass}
        layoutKey={layoutKey}
        onBoundsChange={onBoundsChange}
        contentClassName="p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Sparkles className={`w-4 h-4 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
            <h3 className={`text-[14px] font-semibold ${isLight ? 'text-slate-800' : 'text-white/95'}`}>
              批量导入快捷方式到「{targetGroupName}」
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

        <div className="flex items-center gap-2 mb-3">
          <div
            className={`flex-1 flex items-center gap-2 px-3 py-1.5 rounded-xl border ${
              isLight
                ? 'bg-white/65 border-slate-900/10 text-slate-800'
                : 'bg-white/8 border-white/14 text-white'
            }`}
          >
            <Search className="w-4 h-4 opacity-65 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选桌面 / 开始菜单里的软件..."
              className="w-full bg-transparent outline-none text-[12.5px] placeholder:opacity-55"
            />
          </div>
          {!loading && selectableFiltered.length > 0 && (
            <button
              type="button"
              onClick={handleToggleSelectAll}
              className={`px-3 py-1.5 rounded-xl text-[12px] font-medium cursor-pointer transition-colors shrink-0 ${
                isLight
                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                  : 'bg-white/10 hover:bg-white/18 text-white/85'
              }`}
            >
              {selectedPaths.size > 0 ? '清空选择' : '全选当前'}
            </button>
          )}
        </div>

        <div className="h-[250px] overflow-y-auto glass-scroll pr-1">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 opacity-80">
              <Loader2 className={`w-6 h-6 animate-spin ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
              <span className={`text-[12.5px] ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                正在扫描桌面与开始菜单图标...
              </span>
            </div>
          ) : filtered.length === 0 ? (
            <div
              className={`h-full flex items-center justify-center text-[12.5px] ${
                isLight ? 'text-slate-600' : 'text-white/60'
              }`}
            >
              未找到匹配的快捷方式
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {filtered.map((item) => {
                const alreadyExists = existingPaths.has(item.path.toLowerCase())
                const checked = selectedPaths.has(item.path)
                return (
                  <button
                    key={item.path}
                    type="button"
                    disabled={alreadyExists}
                    title={`${item.name} (${item.source})\n${item.path}`}
                    onClick={() => togglePath(item.path)}
                    className={`relative flex items-center gap-2 p-2 rounded-xl border text-left transition-colors duration-150 ${
                      alreadyExists
                        ? isLight
                          ? 'border-slate-900/6 bg-slate-900/5 opacity-55 cursor-not-allowed'
                          : 'border-white/8 bg-white/4 opacity-50 cursor-not-allowed'
                        : checked
                          ? isLight
                            ? 'border-sky-500 bg-sky-500/18 cursor-pointer'
                            : 'border-sky-400 bg-sky-500/20 cursor-pointer'
                          : isLight
                            ? 'border-slate-900/10 bg-white/55 hover:bg-white/80 cursor-pointer'
                            : 'border-white/10 bg-white/6 hover:bg-white/12 cursor-pointer'
                    }`}
                  >
                    {item.iconUrl ? (
                      <img src={item.iconUrl} alt="" className="w-7 h-7 object-contain shrink-0" />
                    ) : (
                      <AppWindow
                        className={`w-6 h-6 shrink-0 ${
                          isLight ? 'text-slate-600' : 'text-white/75'
                        }`}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-[11.5px] font-medium truncate ${
                          isLight ? 'text-slate-800' : 'text-white/92'
                        }`}
                      >
                        {item.name}
                      </div>
                      <div className={`text-[10px] ${isLight ? 'text-slate-600' : 'text-white/50'}`}>
                        {alreadyExists ? '已在目标中' : item.source}
                      </div>
                    </div>
                    {checked && !alreadyExists && (
                      <div className="w-4 h-4 rounded-full bg-sky-500 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" strokeWidth={3} />
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div
          className={`flex items-center justify-between mt-3 pt-2.5 border-t ${
            isLight ? 'border-slate-900/10' : 'border-white/12'
          }`}
        >
          <span className={`text-[12px] ${isLight ? 'text-slate-600' : 'text-white/65'}`}>
            已选择{' '}
            <strong className={isLight ? 'text-sky-600' : 'text-sky-400'}>
              {selectedPaths.size}
            </strong>{' '}
            项
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-3.5 py-1.5 rounded-xl text-[12px] cursor-pointer transition-colors ${
                isLight
                  ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                  : 'bg-white/10 hover:bg-white/18 text-white/85'
              }`}
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedPaths.size === 0}
              onClick={handleConfirm}
              className="px-4 py-1.5 rounded-xl text-[12px] font-medium bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white cursor-pointer transition-colors"
            >
              导入选中项
            </button>
          </div>
        </div>
      </LiquidGlassSurface>
    </motion.div>
  )
}
