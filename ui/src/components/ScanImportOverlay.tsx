import React, { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { AppWindow, Check, Loader2, Search, Sparkles, X } from 'lucide-react'
import type { BackdropMode, DockAppItem, GlassTheme, ScannedShortcut, ViewportMetrics } from '../types/dock'
import { hostBridge } from '../bridge/hostBridge'
import { LiquidGlassSurface } from './LiquidGlassSurface'

interface ScanImportOverlayProps {
  targetGroupId: string | null
  targetGroupName: string
  theme: GlassTheme
  backdropUrl: string | null
  backdropMode: BackdropMode
  viewport: ViewportMetrics | null
  glassOpacity: number
  overlayRef: React.RefObject<HTMLDivElement | null>
  onImport: (targetGroupId: string | null, items: DockAppItem[]) => void
  onClose: () => void
}

export const ScanImportOverlay: React.FC<ScanImportOverlayProps> = ({
  targetGroupId,
  targetGroupName,
  theme,
  backdropUrl,
  backdropMode,
  viewport,
  glassOpacity,
  overlayRef,
  onImport,
  onClose,
}) => {
  const isLight = theme === 'liquid-light'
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

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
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
      initial={{ opacity: 0, y: 20, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      className="w-[min(92vw,680px)]"
    >
      <LiquidGlassSurface
        surfaceRef={overlayRef}
        theme={theme}
        backdropUrl={backdropUrl}
        backdropMode={backdropMode}
        viewport={viewport}
        opacity={glassOpacity}
        roundedClass="rounded-[24px]"
        contentClassName="p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h3 className={`text-[14px] font-semibold ${isLight ? 'text-slate-800' : 'text-white/95'}`}>
              批量导入快捷方式到「{targetGroupName}」
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
              isLight ? 'bg-slate-900/8 text-slate-700' : 'bg-white/10 text-white/80'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Search box */}
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border mb-3 ${
            isLight
              ? 'bg-white/60 border-slate-900/10 text-slate-800'
              : 'bg-white/8 border-white/14 text-white'
          }`}
        >
          <Search className="w-4 h-4 opacity-65" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选桌面 / 开始菜单里的软件..."
            className="w-full bg-transparent outline-none text-[12.5px] placeholder:opacity-55"
          />
        </div>

        {/* Grid */}
        <div className="h-[250px] overflow-y-auto glass-scroll pr-1">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 opacity-75">
              <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
              <span className={`text-[12.5px] ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                正在扫描桌面与开始菜单图标...
              </span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="h-full flex items-center justify-center text-[12.5px] opacity-60">
              未找到匹配的快捷方式
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {filtered.map((item) => {
                const checked = selectedPaths.has(item.path)
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => togglePath(item.path)}
                    className={`relative flex items-center gap-2 p-2 rounded-xl border text-left cursor-pointer transition-all ${
                      checked
                        ? 'border-sky-400 bg-sky-500/20'
                        : isLight
                          ? 'border-slate-900/8 bg-white/45 hover:bg-white/70'
                          : 'border-white/10 bg-white/6 hover:bg-white/12'
                    }`}
                  >
                    {item.iconUrl ? (
                      <img src={item.iconUrl} alt="" className="w-7 h-7 object-contain shrink-0" />
                    ) : (
                      <AppWindow className="w-6 h-6 opacity-70 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-[11.5px] font-medium truncate ${
                          isLight ? 'text-slate-800' : 'text-white/92'
                        }`}
                      >
                        {item.name}
                      </div>
                      <div className={`text-[10px] ${isLight ? 'text-slate-500' : 'text-white/45'}`}>
                        {item.source}
                      </div>
                    </div>
                    {checked && (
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

        {/* Footer */}
        <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-white/12">
          <span className={`text-[12px] ${isLight ? 'text-slate-600' : 'text-white/65'}`}>
            已选择 <strong className="text-sky-400">{selectedPaths.size}</strong> 项
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-3.5 py-1.5 rounded-xl text-[12px] cursor-pointer ${
                isLight ? 'bg-slate-900/8 text-slate-700' : 'bg-white/10 text-white/80'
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
