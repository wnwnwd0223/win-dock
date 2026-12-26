import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  AppWindow,
  Calculator,
  Camera,
  CornerDownLeft,
  FolderOpen,
  Lock,
  Moon,
  Power,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockAppItem,
  DockEntry,
  GlassMaterial,
  MotionFeel,
  ResolvedColorMode,
  SystemCommandId,
  ViewportMetrics,
} from '../types/dock'
import { getCornerRadiusClass, getMotionFeel } from '../theme/designTokens'
import { LiquidGlassSurface } from './LiquidGlassSurface'

type SearchRow =
  | {
      kind: 'calc'
      id: string
      expression: string
      resultText: string
    }
  | {
      kind: 'command'
      id: string
      command: SystemCommandId | 'openSettings'
      label: string
      subtitle: string
      keywords: string
      danger?: boolean
    }
  | {
      kind: 'app'
      id: string
      app: DockAppItem
      sourceLabel: string
      isFolder?: boolean
    }

/**
 * Safe recursive-descent arithmetic evaluator (zero eval/Function).
 * Supports + - * / ^ % ( ) and Chinese full-width operators × ÷ （ ）.
 */
function evaluateSafeMath(raw: string): string | null {
  const normalized = raw
    .trim()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/\s+/g, '')
  if (!normalized || normalized.length > 64) return null
  if (!/[+\-*/^%()]/.test(normalized) || !/\d/.test(normalized)) return null
  if (!/^[0-9.+\-*/^%()]+$/.test(normalized)) return null

  let pos = 0
  const peek = () => normalized[pos] ?? ''
  const consume = () => normalized[pos++] ?? ''

  const parseExpression = (): number => {
    let val = parseTerm()
    while (peek() === '+' || peek() === '-') {
      const op = consume()
      const right = parseTerm()
      val = op === '+' ? val + right : val - right
    }
    return val
  }

  const parseTerm = (): number => {
    let val = parsePower()
    while (peek() === '*' || peek() === '/') {
      const op = consume()
      const right = parsePower()
      if (op === '/') {
        if (Math.abs(right) < 1e-12) return Number.NaN
        val = val / right
      } else {
        val = val * right
      }
    }
    return val
  }

  const parsePower = (): number => {
    let val = parseUnary()
    if (peek() === '^') {
      consume()
      val = Math.pow(val, parsePower())
    }
    return val
  }

  const parseUnary = (): number => {
    if (peek() === '+') {
      consume()
      return parseUnary()
    }
    if (peek() === '-') {
      consume()
      return -parseUnary()
    }
    return parsePostfix()
  }

  const parsePostfix = (): number => {
    let val = parsePrimary()
    while (peek() === '%') {
      consume()
      val = val / 100
    }
    return val
  }

  const parsePrimary = (): number => {
    if (peek() === '(') {
      consume()
      const val = parseExpression()
      if (consume() !== ')') return Number.NaN
      return val
    }
    const start = pos
    let hasDot = false
    while (pos < normalized.length) {
      const ch = normalized[pos]
      if (ch >= '0' && ch <= '9') {
        pos++
      } else if (ch === '.' && !hasDot) {
        hasDot = true
        pos++
      } else {
        break
      }
    }
    if (start === pos) return Number.NaN
    return Number(normalized.slice(start, pos))
  }

  try {
    const res = parseExpression()
    if (pos !== normalized.length || !Number.isFinite(res)) return null
    const rounded = Math.round(res * 1e8) / 1e8
    return Number.isInteger(rounded) ? String(rounded) : String(rounded)
  } catch {
    return null
  }
}

const SYSTEM_COMMANDS: Extract<SearchRow, { kind: 'command' }>[] = [
  {
    kind: 'command',
    id: 'cmd-snip',
    command: 'snip',
    label: '系统截图工具',
    subtitle: '唤起 Windows 11 原生截图（ms-screenclip）',
    keywords: '截图 snip screenshot 截屏 jietu',
  },
  {
    kind: 'command',
    id: 'cmd-lock',
    command: 'lock',
    label: '立即锁屏',
    subtitle: '锁定当前 Windows 会话',
    keywords: '锁屏 lock suoping 锁定',
  },
  {
    kind: 'command',
    id: 'cmd-open-trash',
    command: 'openRecycleBin',
    label: '打开回收站',
    subtitle: '查看或还原回收站里的文件',
    keywords: '回收站 trash recycle bin huishouzhan',
  },
  {
    kind: 'command',
    id: 'cmd-empty-trash',
    command: 'emptyRecycleBin',
    label: '清空回收站',
    subtitle: '清空 Windows 回收站（需二次确认）',
    keywords: '清空回收站 empty trash clear recycle qingkong',
    danger: true,
  },
  {
    kind: 'command',
    id: 'cmd-sleep',
    command: 'sleep',
    label: '电脑睡眠',
    subtitle: '让电脑进入低功耗睡眠状态',
    keywords: '睡眠 休眠 sleep xiumian shuimian',
  },
  {
    kind: 'command',
    id: 'cmd-explorer',
    command: 'restartExplorer',
    label: '重启资源管理器',
    subtitle: '修复桌面/任务栏卡顿（需二次确认）',
    keywords: '重启资源管理器 explorer restart chongqi',
    danger: true,
  },
  {
    kind: 'command',
    id: 'cmd-settings',
    command: 'openSettings',
    label: '打开 Win Dock 设置',
    subtitle: '调节液态玻璃材质、3D 台面与动效全家桶',
    keywords: '设置 settings shezhi 外观 材质 动效',
  },
  {
    kind: 'command',
    id: 'cmd-shutdown',
    command: 'shutdown',
    label: '关闭电脑',
    subtitle: '5 秒后安全关机（需二次确认）',
    keywords: '关机 shutdown power off guanji',
    danger: true,
  },
]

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
  onRunCommand: (command: SystemCommandId | 'openSettings') => void
  onCopyResult: (value: string) => void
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
  onRunCommand,
  onCopyResult,
  onClose,
}) => {
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(motionFeel)
  const roundedClass = getCornerRadiusClass(cornerStyle, 'panel')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [armedCmdId, setArmedCmdId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const allAppRows = useMemo<Extract<SearchRow, { kind: 'app' }>[]>(() => {
    const out: Extract<SearchRow, { kind: 'app' }>[] = []
    for (const entry of items) {
      if (entry.type === 'app') {
        out.push({
          kind: 'app',
          id: `dock-${entry.id}`,
          app: { id: entry.id, name: entry.name, path: entry.path, iconUrl: entry.iconUrl },
          sourceLabel: 'Dock',
        })
      } else if (entry.type === 'folder') {
        out.push({
          kind: 'app',
          id: `folder-${entry.id}`,
          app: { id: entry.id, name: entry.name, path: entry.path, iconUrl: entry.iconUrl },
          sourceLabel: '实时目录',
          isFolder: true,
        })
      } else if (entry.type === 'group' && entry.children) {
        for (const child of entry.children) {
          out.push({
            kind: 'app',
            id: `grp-${entry.id}-${child.id}`,
            app: child,
            sourceLabel: entry.name,
          })
        }
      }
    }
    return out
  }, [items])

  const filtered = useMemo<SearchRow[]>(() => {
    const q = query.trim()
    const lower = q.toLowerCase()
    const rows: SearchRow[] = []

    // 1. Live math calculator row when typing an arithmetic expression
    const calcResult = evaluateSafeMath(q)
    if (calcResult !== null) {
      rows.push({
        kind: 'calc',
        id: 'calc-result',
        expression: q,
        resultText: calcResult,
      })
    }

    // 2. Matching apps / local folders
    const matchingApps = !lower
      ? allAppRows.slice(0, 10)
      : allAppRows
          .filter(
            (r) =>
              r.app.name.toLowerCase().includes(lower) ||
              r.app.path.toLowerCase().includes(lower) ||
              r.sourceLabel.toLowerCase().includes(lower)
          )
          .slice(0, 10)
    rows.push(...matchingApps)

    // 3. System quick commands (shown when query matches, or top 2 hints when empty & few apps)
    if (lower) {
      const matchingCmds = SYSTEM_COMMANDS.filter(
        (c) =>
          c.label.toLowerCase().includes(lower) ||
          c.subtitle.toLowerCase().includes(lower) ||
          c.keywords.toLowerCase().includes(lower)
      )
      rows.push(...matchingCmds)
    } else if (matchingApps.length <= 4) {
      rows.push(SYSTEM_COMMANDS[0], SYSTEM_COMMANDS[1], SYSTEM_COMMANDS[2])
    }

    return rows.slice(0, 14)
  }, [allAppRows, query])

  useEffect(() => {
    setSelectedIndex(0)
    setArmedCmdId(null)
  }, [query])

  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  const executeRow = (row: SearchRow) => {
    if (row.kind === 'calc') {
      onCopyResult(row.resultText)
      onClose()
      return
    }
    if (row.kind === 'command') {
      if (row.danger && armedCmdId !== row.id) {
        setArmedCmdId(row.id)
        return
      }
      setArmedCmdId(null)
      onRunCommand(row.command)
      onClose()
      return
    }
    onLaunch(row.app)
    onClose()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setArmedCmdId(null)
      setSelectedIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setArmedCmdId(null)
      setSelectedIndex((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault()
      executeRow(filtered[selectedIndex])
    }
  }

  const renderCommandIcon = (cmd: SystemCommandId | 'openSettings') => {
    switch (cmd) {
      case 'snip':
        return <Camera className="w-4 h-4 text-sky-400" />
      case 'lock':
        return <Lock className="w-4 h-4 text-amber-400" />
      case 'sleep':
        return <Moon className="w-4 h-4 text-indigo-400" />
      case 'openRecycleBin':
      case 'emptyRecycleBin':
        return <Trash2 className="w-4 h-4 text-rose-400" />
      case 'restartExplorer':
        return <RefreshCw className="w-4 h-4 text-emerald-400" />
      case 'shutdown':
        return <Power className="w-4 h-4 text-rose-500" />
      default:
        return <Settings className="w-4 h-4 text-sky-400" />
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', ...feel.spring } }}
      exit={{ opacity: 0, y: 10, scale: 0.96, transition: feel.fastExit }}
      style={{ willChange: 'transform, opacity' }}
      className="pointer-events-auto w-[min(90vw,560px)]"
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
            placeholder="搜软件、算算术 (198*0.85) 或输指令 (锁屏/截图/回收站)..."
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

        <div className="mt-2 max-h-[272px] overflow-y-auto glass-scroll space-y-1">
          {filtered.length === 0 ? (
            <div
              className={`py-7 text-center text-[12.5px] ${
                isLight ? 'text-slate-600' : 'text-white/55'
              }`}
            >
              没有匹配的项目 · 试试输入算式（如 `128*3.5`）或「锁屏 / 截图 / 回收站」
            </div>
          ) : (
            filtered.map((row, idx) => {
              const active = idx === selectedIndex
              const isArmed = row.kind === 'command' && armedCmdId === row.id

              return (
                <button
                  ref={(el) => {
                    itemRefs.current[idx] = el
                  }}
                  key={row.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeRow(row)}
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
                        isArmed
                          ? 'bg-rose-500/24 border border-rose-400/55'
                          : isLight
                            ? 'bg-sky-500/18'
                            : 'bg-white/16'
                      }`}
                    />
                  )}

                  {row.kind === 'calc' ? (
                    <>
                      <div className="relative z-10 flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
                          <Calculator className="w-4 h-4 text-sky-400" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[15px] font-bold tracking-tight text-sky-400 truncate">
                            = {row.resultText}
                          </div>
                          <div className="text-[11px] opacity-60 truncate">
                            算式 {row.expression} · 回车或点击复制结果
                          </div>
                        </div>
                      </div>
                      <span
                        className={`relative z-10 text-[10.5px] px-2 py-0.5 rounded-full shrink-0 ${
                          isLight ? 'bg-sky-500/15 text-sky-700' : 'bg-sky-500/20 text-sky-200'
                        }`}
                      >
                        计算器
                      </span>
                    </>
                  ) : row.kind === 'command' ? (
                    <>
                      <div className="relative z-10 flex items-center gap-3 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 ${
                            isLight
                              ? 'bg-slate-900/6 border-slate-900/10'
                              : 'bg-white/10 border-white/15'
                          }`}
                        >
                          {renderCommandIcon(row.command)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate">
                            {isArmed ? `再次点击或回车确认：${row.label}` : row.label}
                          </div>
                          <div className="text-[11px] opacity-55 truncate">{row.subtitle}</div>
                        </div>
                      </div>
                      <div className="relative z-10 flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[10.5px] px-2 py-0.5 rounded-full ${
                            isArmed
                              ? 'bg-rose-500 text-white font-semibold'
                              : isLight
                                ? 'bg-slate-900/8 text-slate-600'
                                : 'bg-white/10 text-white/65'
                          }`}
                        >
                          {isArmed ? '确认执行' : '指令'}
                        </span>
                        {active && <CornerDownLeft className="w-3.5 h-3.5 opacity-60" />}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="relative z-10 flex items-center gap-3 min-w-0">
                        {row.app.iconUrl ? (
                          <img
                            src={row.app.iconUrl}
                            alt=""
                            className="w-7 h-7 object-contain shrink-0"
                          />
                        ) : row.isFolder ? (
                          <FolderOpen className="w-6 h-6 text-sky-400 shrink-0" />
                        ) : (
                          <AppWindow className="w-6 h-6 opacity-75 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate">{row.app.name}</div>
                          <div className="text-[11px] opacity-55 truncate">{row.app.path}</div>
                        </div>
                      </div>
                      <div className="relative z-10 flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[10.5px] px-2 py-0.5 rounded-full ${
                            isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/65'
                          }`}
                        >
                          {row.sourceLabel}
                        </span>
                        {active && <CornerDownLeft className="w-3.5 h-3.5 opacity-60" />}
                      </div>
                    </>
                  )}
                </button>
              )
            })
          )}
        </div>
      </LiquidGlassSurface>
    </motion.div>
  )
}
