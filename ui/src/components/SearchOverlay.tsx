import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { AppWindow, CornerDownLeft, Search, X } from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockAppItem,
  DockEntry,
  GlassMaterial,
  MotionFeel,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

interface SearchResult {
  app: DockAppItem
  sourceLabel: string
}

interface SearchOverlayProps {
  items: DockEntry[]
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
  onLaunch: (app: DockAppItem) => void
  onClose: () => void
}

export const SearchOverlay: React.FC<SearchOverlayProps> = ({
  items,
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
  onLaunch,
  onClose,
}) => {
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(motionFeel)
  const roundedClass = getCornerRadiusClass(cornerStyle, 'panel')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const allApps = useMemo<SearchResult[]>(() => {
    const out: SearchResult[] = []
    for (const entry of items) {
      if (entry.type === 'app') {
        out.push({
          app: { id: entry.id, name: entry.name, path: entry.path, iconUrl: entry.iconUrl },
          sourceLabel: 'Dock',
        })
      } else if (entry.type === 'group' && entry.children) {
        for (const child of entry.children) {
          out.push({ app: child, sourceLabel: entry.name })
        }
      }
    }
    return out
  }, [items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allApps.slice(0, 12)
    return allApps
      .filter(
        (r) => r.app.name.toLowerCase().includes(q) || r.app.path.toLowerCase().includes(q)
      )
      .slice(0, 12)
  }, [allApps, query])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault()
      onLaunch(filtered[selectedIndex].app)
      onClose()
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', ...feel.spring } }}
      exit={{ opacity: 0, y: 10, scale: 0.96, transition: feel.fastExit }}
      style={{ willChange: 'transform, opacity' }}
      className="pointer-events-auto w-[min(90vw,540px)]"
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
        contentClassName="p-3"
      >
        <div
          className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${
            isLight
              ? 'bg-white/65 border-slate-900/10 text-slate-800'
              : 'bg-white/8 border-white/15 text-white'
          }`}
        >
          <Search className="w-4 h-4 opacity-70 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="搜索已收纳的软件或文件夹，回车秒开 (Alt+Space)..."
            className="w-full bg-transparent outline-none text-[13.5px] placeholder:opacity-55"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className={`p-1 rounded-full cursor-pointer transition-colors ${
                isLight ? 'hover:bg-slate-900/10' : 'hover:bg-white/15'
              }`}
            >
              <X className="w-3.5 h-3.5 opacity-70" />
            </button>
          )}
        </div>

        <div className="mt-2 max-h-[250px] overflow-y-auto glass-scroll space-y-1">
          {filtered.length === 0 ? (
            <div
              className={`py-7 text-center text-[12.5px] ${
                isLight ? 'text-slate-600' : 'text-white/55'
              }`}
            >
              {allApps.length === 0 ? '还没有添加任何软件，快拖几个进分组吧' : '没有匹配的项目'}
            </div>
          ) : (
            filtered.map((res, idx) => {
              const active = idx === selectedIndex
              return (
                <button
                  ref={(el) => {
                    itemRefs.current[idx] = el
                  }}
                  key={`${res.sourceLabel}-${res.app.id}`}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onLaunch(res.app)
                    onClose()
                  }}
                  className={`relative w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left cursor-pointer transition-colors duration-100 ${
                    active
                      ? isLight
                        ? 'text-slate-900'
                        : 'text-white'
                      : isLight
                        ? 'text-slate-800'
                        : 'text-white/85'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="search-active-row"
                      transition={{ type: 'spring', stiffness: 560, damping: 36, restDelta: 0.2 }}
                      className={`pointer-events-none absolute inset-0 rounded-xl ${
                        isLight ? 'bg-sky-500/18' : 'bg-white/16'
                      }`}
                    />
                  )}
                  <div className="relative z-10 flex items-center gap-3 min-w-0">
                    {res.app.iconUrl ? (
                      <img src={res.app.iconUrl} alt="" className="w-7 h-7 object-contain shrink-0" />
                    ) : (
                      <AppWindow className="w-6 h-6 opacity-75 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate">{res.app.name}</div>
                      <div className="text-[11px] opacity-55 truncate">{res.app.path}</div>
                    </div>
                  </div>
                  <div className="relative z-10 flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[10.5px] px-2 py-0.5 rounded-full ${
                        isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/65'
                      }`}
                    >
                      {res.sourceLabel}
                    </span>
                    {active && <CornerDownLeft className="w-3.5 h-3.5 opacity-60" />}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </LiquidGlassSurface>
    </motion.div>
  )
}
