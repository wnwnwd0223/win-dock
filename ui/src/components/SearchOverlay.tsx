import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  Calculator, Camera, CornerDownLeft, FolderOpen, Lock, Moon, Power, RefreshCw, Search, Settings, Trash2, X,
} from 'lucide-react'
import type { DockAppItem, DockEntry, SystemCommandId } from '../types/dock'
import { AppIconFallback, GlassOverlayPanel, type GlassSurfaceConfig, uiTone } from './glassShared'

type CommandRow = {
  kind: 'command'
  id: string
  command: SystemCommandId | 'openSettings'
  label: string
  subtitle: string
  keywords: string
  icon: React.ReactNode
  danger?: boolean
}

type SearchRow =
  | { kind: 'calc'; id: string; expression: string; resultText: string }
  | CommandRow
  | { kind: 'app'; id: string; app: DockAppItem; sourceLabel: string; isFolder?: boolean }

function evaluateSafeMath(raw: string): string | null {
  const s = raw.trim().replace(/×/g, '*').replace(/÷/g, '/').replace(/（/g, '(').replace(/）/g, ')').replace(/\s+/g, '')
  if (!s || s.length > 64 || !/[+\-*/^%()]/.test(s) || !/\d/.test(s) || !/^[0-9.+\-*/^%()]+$/.test(s)) return null

  let pos = 0
  const peek = () => s[pos] ?? ''
  const next = () => s[pos++] ?? ''

  const parseExpr = (): number => {
    let v = parseTerm()
    while (peek() === '+' || peek() === '-') v = next() === '+' ? v + parseTerm() : v - parseTerm()
    return v
  }
  const parseTerm = (): number => {
    let v = parsePow()
    while (peek() === '*' || peek() === '/') {
      const op = next(), r = parsePow()
      v = op === '/' ? (Math.abs(r) < 1e-12 ? Number.NaN : v / r) : v * r
    }
    return v
  }
  const parsePow = (): number => {
    const v = parseUnary()
    return peek() === '^' ? (next(), Math.pow(v, parsePow())) : v
  }
  const parseUnary = (): number => (peek() === '+' ? (next(), parseUnary()) : peek() === '-' ? (next(), -parseUnary()) : parsePostfix())
  const parsePostfix = (): number => {
    let v = parsePrimary()
    while (peek() === '%') { next(); v /= 100 }
    return v
  }
  const parsePrimary = (): number => {
    if (peek() === '(') { next(); const v = parseExpr(); return next() === ')' ? v : Number.NaN }
    const m = /^\d*\.?\d+/.exec(s.slice(pos))
    if (!m) return Number.NaN
    pos += m[0].length
    return Number(m[0])
  }

  try {
    const res = parseExpr()
    if (pos !== s.length || !Number.isFinite(res)) return null
    return String(Math.round(res * 1e8) / 1e8)
  } catch { return null }
}

const SYSTEM_COMMANDS: CommandRow[] = [
  { kind: 'command', id: 'cmd-snip', command: 'snip', label: '系统截图工具', subtitle: '唤起 Windows 11 原生截图（ms-screenclip）', keywords: '截图 snip screenshot 截屏 jietu', icon: <Camera className="w-4 h-4 text-sky-400" /> },
  { kind: 'command', id: 'cmd-lock', command: 'lock', label: '立即锁屏', subtitle: '锁定当前 Windows 会话', keywords: '锁屏 lock suoping 锁定', icon: <Lock className="w-4 h-4 text-amber-400" /> },
  { kind: 'command', id: 'cmd-open-trash', command: 'openRecycleBin', label: '打开回收站', subtitle: '查看或还原回收站里的文件', keywords: '回收站 trash recycle bin huishouzhan', icon: <Trash2 className="w-4 h-4 text-rose-400" /> },
  { kind: 'command', id: 'cmd-empty-trash', command: 'emptyRecycleBin', label: '清空回收站', subtitle: '清空 Windows 回收站（需二次确认）', keywords: '清空回收站 empty trash clear recycle qingkong', icon: <Trash2 className="w-4 h-4 text-rose-400" />, danger: true },
  { kind: 'command', id: 'cmd-sleep', command: 'sleep', label: '电脑睡眠', subtitle: '让电脑进入低功耗睡眠状态', keywords: '睡眠 休眠 sleep xiumian shuimian', icon: <Moon className="w-4 h-4 text-indigo-400" /> },
  { kind: 'command', id: 'cmd-explorer', command: 'restartExplorer', label: '重启资源管理器', subtitle: '修复桌面/任务栏卡顿（需二次确认）', keywords: '重启资源管理器 explorer restart chongqi', icon: <RefreshCw className="w-4 h-4 text-emerald-400" />, danger: true },
  { kind: 'command', id: 'cmd-settings', command: 'openSettings', label: '打开 Win Dock 设置', subtitle: '调节液态玻璃材质、3D 台面与动效全家桶', keywords: '设置 settings shezhi 外观 材质 动效', icon: <Settings className="w-4 h-4 text-sky-400" /> },
  { kind: 'command', id: 'cmd-shutdown', command: 'shutdown', label: '关闭电脑', subtitle: '5 秒后安全关机（需二次确认）', keywords: '关机 shutdown power off guanji', icon: <Power className="w-4 h-4 text-rose-500" />, danger: true },
]

interface SearchOverlayProps {
  items: DockEntry[]
  glass: GlassSurfaceConfig
  layoutKey?: string | number
  onBoundsChange?: () => void
  overlayRef: React.RefObject<HTMLDivElement | null>
  onLaunch: (app: DockAppItem) => void
  onRunCommand: (command: SystemCommandId | 'openSettings') => void
  onCopyResult: (value: string) => void
  onClose: () => void
}

export const SearchOverlay: React.FC<SearchOverlayProps> = ({
  items, glass, layoutKey, onBoundsChange, overlayRef, onLaunch, onRunCommand, onCopyResult, onClose,
}) => {
  const isLight = glass.resolvedMode === 'light'
  const tone = uiTone(isLight)
  const degraded = glass.performanceTier !== 'normal'
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [armedCmdId, setArmedCmdId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => { inputRef.current?.focus() }, [])

  const allAppRows = useMemo<Extract<SearchRow, { kind: 'app' }>[]>(() => {
    const out: Extract<SearchRow, { kind: 'app' }>[] = []
    for (const entry of items) {
      if (entry.type === 'app' || entry.type === 'folder') {
        out.push({
          kind: 'app',
          id: `${entry.type}-${entry.id}`,
          app: { id: entry.id, name: entry.name, path: entry.path, iconUrl: entry.iconUrl },
          sourceLabel: entry.type === 'folder' ? '实时目录' : 'Dock',
          isFolder: entry.type === 'folder',
        })
      } else if (entry.type === 'group' && entry.children) {
        entry.children.forEach((child) =>
          out.push({ kind: 'app', id: `grp-${entry.id}-${child.id}`, app: child, sourceLabel: entry.name })
        )
      }
    }
    return out
  }, [items])

  const filtered = useMemo<SearchRow[]>(() => {
    const q = query.trim(), lower = q.toLowerCase()
    const rows: SearchRow[] = []
    const calcResult = evaluateSafeMath(q)
    if (calcResult !== null) rows.push({ kind: 'calc', id: 'calc-result', expression: q, resultText: calcResult })

    const matchingApps = (!lower
      ? allAppRows
      : allAppRows.filter((r) => `${r.app.name} ${r.app.path} ${r.sourceLabel}`.toLowerCase().includes(lower))
    ).slice(0, 10)
    rows.push(...matchingApps)

    if (lower) {
      rows.push(...SYSTEM_COMMANDS.filter((c) => `${c.label} ${c.subtitle} ${c.keywords}`.toLowerCase().includes(lower)))
    } else if (matchingApps.length <= 4) {
      rows.push(SYSTEM_COMMANDS[0], SYSTEM_COMMANDS[1], SYSTEM_COMMANDS[2])
    }
    return rows.slice(0, 14)
  }, [allAppRows, query])

  useEffect(() => { setSelectedIndex(0); setArmedCmdId(null) }, [query])
  useEffect(() => { itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' }) }, [selectedIndex])

  const executeRow = (row: SearchRow) => {
    if (row.kind === 'calc') { onCopyResult(row.resultText); onClose(); return }
    if (row.kind === 'command') {
      if (row.danger && armedCmdId !== row.id) { setArmedCmdId(row.id); return }
      setArmedCmdId(null); onRunCommand(row.command); onClose(); return
    }
    onLaunch(row.app); onClose()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setArmedCmdId(null); setSelectedIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setArmedCmdId(null); setSelectedIndex((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter' && filtered[selectedIndex]) { e.preventDefault(); executeRow(filtered[selectedIndex]) }
  }

  return (
    <GlassOverlayPanel glass={glass} overlayRef={overlayRef} layoutKey={layoutKey} onBoundsChange={onBoundsChange} widthClass="w-[min(90vw,560px)]" contentClassName="p-3">
      <div className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${tone.input}`}>
        <Search className="w-4 h-4 opacity-70 shrink-0" />
        <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={handleKeyDown}
          placeholder="搜软件、算算术 (198*0.85) 或输指令 (锁屏/截图/回收站)..."
          className="w-full bg-transparent outline-none text-[13.5px] placeholder:opacity-55" />
        {query && (
          <button type="button" onClick={() => setQuery('')} className={`p-1 rounded-full cursor-pointer transition-colors ${tone.btnSubtle}`}>
            <X className="w-3.5 h-3.5 opacity-70" />
          </button>
        )}
      </div>

      <div className="mt-2 max-h-[272px] overflow-y-auto glass-scroll space-y-1">
        {filtered.length === 0 ? (
          <div className={`py-7 text-center text-[12.5px] ${tone.subtle}`}>
            没有匹配的项目 · 试试输入算式（如 `128*3.5`）或「锁屏 / 截图 / 回收站」
          </div>
        ) : (
          filtered.map((row, idx) => {
            const active = idx === selectedIndex
            const isArmed = row.kind === 'command' && armedCmdId === row.id
            const badgeText = row.kind === 'calc' ? '计算器' : row.kind === 'command' ? (isArmed ? '确认执行' : '指令') : row.sourceLabel
            const badgeCls = row.kind === 'calc'
              ? isLight ? 'bg-sky-500/15 text-sky-700' : 'bg-sky-500/20 text-sky-200'
              : isArmed ? 'bg-rose-500 text-white font-semibold' : tone.badge

            return (
              <button
                ref={(el) => { itemRefs.current[idx] = el }}
                key={row.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => executeRow(row)}
                className={`relative w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left cursor-pointer transition-colors duration-100 ${
                  active ? tone.textStrong : tone.text
                }`}
              >
                {active && (
                  degraded ? (
                    <div className={`pointer-events-none absolute inset-0 rounded-xl ${isArmed ? 'bg-rose-500/24 border border-rose-400/55' : isLight ? 'bg-sky-500/18' : 'bg-white/16'}`} />
                  ) : (
                    <motion.div
                      layoutId="search-active-row"
                      transition={{ type: 'spring', stiffness: 560, damping: 36, restDelta: 0.2 }}
                      className={`pointer-events-none absolute inset-0 rounded-xl ${isArmed ? 'bg-rose-500/24 border border-rose-400/55' : isLight ? 'bg-sky-500/18' : 'bg-white/16'}`}
                    />
                  )
                )}

                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  {row.kind === 'calc' ? (
                    <div className="w-7 h-7 rounded-xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
                      <Calculator className="w-4 h-4 text-sky-400" />
                    </div>
                  ) : row.kind === 'command' ? (
                    <div className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 ${isLight ? 'bg-slate-900/6 border-slate-900/10' : 'bg-white/10 border-white/15'}`}>
                      {row.icon}
                    </div>
                  ) : (
                    <AppIconFallback
                      iconUrl={row.app.iconUrl}
                      fallbackIcon={row.isFolder ? <FolderOpen className="w-6 h-6 text-sky-400 shrink-0" /> : undefined}
                    />
                  )}
                  <div className="min-w-0">
                    <div className={row.kind === 'calc' ? 'text-[15px] font-bold tracking-tight text-sky-400 truncate' : 'text-[13px] font-medium truncate'}>
                      {row.kind === 'calc' ? `= ${row.resultText}` : row.kind === 'command' ? (isArmed ? `再次点击或回车确认：${row.label}` : row.label) : row.app.name}
                    </div>
                    <div className="text-[11px] opacity-55 truncate">
                      {row.kind === 'calc' ? `算式 ${row.expression} · 回车或点击复制结果` : row.kind === 'command' ? row.subtitle : row.app.path}
                    </div>
                  </div>
                </div>

                <div className="relative z-10 flex items-center gap-2 shrink-0">
                  <span className={`text-[10.5px] px-2 py-0.5 rounded-full ${badgeCls}`}>{badgeText}</span>
                  {row.kind !== 'calc' && active && <CornerDownLeft className="w-3.5 h-3.5 opacity-60" />}
                </div>
              </button>
            )
          })
        )}
      </div>
    </GlassOverlayPanel>
  )
}
