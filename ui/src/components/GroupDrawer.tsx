import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import gsap from 'gsap'
import { Flip } from 'gsap/Flip'
import { useGSAP } from '@gsap/react'
import { createGenie, type GenieInstance } from 'genie-web'
import { usePresence } from 'motion/react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AppWindow, Check, RotateCcw } from 'lucide-react'
import type { DockAppItem, DockEntry, DrawerAnimation, FolderIconAnimation, GroupColor } from '../types/dock'
import {
  DRAWER_ANIMATION_OPTIONS, FOLDER_ICON_ANIMATION_OPTIONS, type ActiveDrawerAnimation,
  getCornerRadiusClass, normalizeDrawerAnimation,
} from '../theme/designTokens'
import { LiquidGlassSurface, getLatestDecodedBackdropInfo, getTintStops } from './LiquidGlassSurface'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'
import { FolderFanStack } from './FolderFanStack'
import {
  GlassPointerArrow, type GlassSurfaceConfig, computeBackdropCrop, uiTone, useAnchoredBounds, useFileDropTarget,
} from './glassShared'

gsap.registerPlugin(Flip, useGSAP)

interface GroupDrawerProps {
  group: DockEntry
  anchorCenterX: number
  dockIconSize?: number
  dockBottomMargin?: number
  glass: GlassSurfaceConfig
  glassElasticity?: number
  drawerAnimation: DrawerAnimation
  folderIconAnimation: FolderIconAnimation
  drawerRef: React.RefObject<HTMLDivElement | null>
  addMenuRef: React.RefObject<HTMLDivElement | null>
  layoutKey?: string | number
  onSyncRects: () => void
  onClose: () => void
  onLaunchApp: (app: DockAppItem) => void
  onSelectDrawerAnimation: (anim: DrawerAnimation, replay: boolean) => void
  onSelectFolderIconAnimation: (anim: FolderIconAnimation) => void
  onRenameGroup: (groupId: string, newName: string) => void
  onChangeGroupColor: (groupId: string, color: GroupColor) => void
  onReorderApps: (groupId: string, activeId: string, overId: string) => void
  onAppContextMenu: (e: React.MouseEvent, groupId: string, app: DockAppItem) => void
  onSurfaceContextMenu: (e: React.MouseEvent, group: DockEntry) => void
  onDropFiles: (files: FileList, groupId: string) => void
  liveFolderItems?: DockAppItem[]
  liveFolderLoading?: boolean
}

const GSAP_DRAWER_PRESETS: Record<
  Exclude<ActiveDrawerAnimation, 'gsap-flip' | 'genie-webgl' | 'macos-fan'>,
  {
    from: gsap.TweenVars
    to: (dur: number) => gsap.TweenVars
    exit: gsap.TweenVars
    tile?: { from: gsap.TweenVars; to: (dur: number) => gsap.TweenVars }
  }
> = {
  'gsap-elastic': {
    from: { opacity: 0, scaleX: 0.48, scaleY: 0.38, y: 32 },
    to: (d) => ({ opacity: 1, scaleX: 1, scaleY: 1, y: 0, duration: d * 1.25, ease: 'elastic.out(1, 0.7)' }),
    exit: { opacity: 0, scaleX: 0.58, scaleY: 0.42, y: 24, duration: 0.14, ease: 'power2.in' },
    tile: { from: { opacity: 0, y: 12, scale: 0.85 }, to: (d) => ({ opacity: 1, y: 0, scale: 1, duration: d * 0.8, stagger: { amount: 0.12, from: 'center' }, ease: 'back.out(1.4)' }) },
  },
  'gsap-ribbon': {
    from: { opacity: 0, scaleX: 0.22, scaleY: 0.78, y: 20 },
    to: (d) => ({ opacity: 1, scaleX: 1, scaleY: 1, y: 0, duration: d, ease: 'expo.out' }),
    exit: { opacity: 0, scaleX: 0.26, scaleY: 0.8, y: 16, duration: 0.14, ease: 'power2.in' },
    tile: { from: { opacity: 0, y: 8, scale: 0.86 }, to: (d) => ({ opacity: 1, y: 0, scale: 1, duration: d * 0.7, stagger: { amount: 0.1, from: 'center' }, ease: 'power3.out' }) },
  },
  'gsap-3d-flip': {
    from: { opacity: 0, y: 28, scale: 0.8, rotationX: 48, transformPerspective: 920 },
    to: (d) => ({ opacity: 1, y: 0, scale: 1, rotationX: 0, duration: d * 1.05, ease: 'back.out(1.28)' }),
    exit: { opacity: 0, y: 20, scale: 0.84, rotationX: 40, duration: 0.15, ease: 'power2.in' },
    tile: { from: { opacity: 0, y: 14, scale: 0.82 }, to: (d) => ({ opacity: 1, y: 0, scale: 1, duration: d * 0.75, stagger: 0.015, ease: 'power3.out' }) },
  },
  'gsap-snappy': {
    from: { opacity: 0, y: 8, scale: 0.96 },
    to: () => ({ opacity: 1, y: 0, scale: 1, duration: 0.14, ease: 'power3.out' }),
    exit: { opacity: 0, y: 6, scale: 0.97, duration: 0.09, ease: 'power2.in' },
  },
}

const SortableAppTile: React.FC<{
  app: DockAppItem; isLight: boolean; accentGlow: string; degraded: boolean
  onLaunch: (app: DockAppItem) => void; onContextMenu: (e: React.MouseEvent, app: DockAppItem) => void
}> = ({ app, isLight, accentGlow, degraded, onLaunch, onContextMenu }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: app.id })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.55 : 1, zIndex: isDragging ? 30 : 1 }} {...attributes} {...listeners}>
      <div data-gsap-tile style={{ willChange: degraded ? undefined : 'transform, opacity' }}>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onLaunch(app) }}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContextMenu(e, app) }}
          title={`${app.name}\n${app.path}`}
          className={`group flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer border border-transparent transition-[transform,background-color,border-color,box-shadow] duration-150 hover:-translate-y-1 hover:scale-[1.06] active:scale-[0.91] focus:outline-none ${
            isLight
              ? 'hover:bg-white/62 hover:border-white/90 hover:shadow-[0_6px_16px_rgba(15,23,42,0.09),inset_0_1px_0_rgba(255,255,255,0.95)]'
              : 'hover:bg-white/12 hover:border-white/18 hover:shadow-[0_8px_18px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
          }`}
        >
          <div className="relative w-[46px] h-[46px] flex items-center justify-center mb-1.5">
            {!degraded && (
              <div aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-full opacity-0 group-hover:opacity-75 transition-opacity duration-150"
                style={{ background: `radial-gradient(circle, ${accentGlow} 0%, transparent 70%)` }} />
            )}
            {app.iconUrl ? (
              <img src={app.iconUrl} alt={app.name} draggable={false} className="relative z-10 w-full h-full object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.32)]" />
            ) : (
              <div data-genie-fallback="1" className={`relative z-10 w-11 h-11 rounded-xl border flex items-center justify-center ${
                isLight ? 'bg-slate-900/8 border-slate-900/15 text-slate-700' : 'bg-white/15 border-white/20 text-white/85'
              }`}>
                <AppWindow className="w-6 h-6" />
              </div>
            )}
          </div>
          <span className={`w-full text-center text-[11.5px] leading-[1.3] line-clamp-2 break-words px-0.5 ${isLight ? 'text-slate-800 font-medium' : 'text-white/92'}`}>
            {app.name}
          </span>
        </button>
      </div>
    </div>
  )
}

export const GroupDrawer: React.FC<GroupDrawerProps> = ({
  group, anchorCenterX, dockIconSize = 48, dockBottomMargin = 12, glass, glassElasticity = 0.12,
  drawerAnimation, folderIconAnimation, drawerRef, addMenuRef, layoutKey, onSyncRects, onClose,
  onLaunchApp, onSelectDrawerAnimation, onSelectFolderIconAnimation, onRenameGroup, onChangeGroupColor,
  onReorderApps, onAppContextMenu, onSurfaceContextMenu, onDropFiles,
  liveFolderItems, liveFolderLoading = false,
}) => {
  const isLight = glass.resolvedMode === 'light'
  const tone = uiTone(isLight)
  const degraded = glass.performanceTier !== 'normal'
  const isLiveFolder = group.type === 'folder'
  const apps = isLiveFolder ? (liveFolderItems ?? group.children ?? []) : (group.children ?? [])
  const configuredAnim = normalizeDrawerAnimation(drawerAnimation)
  const activeAnim: ActiveDrawerAnimation = degraded ? 'gsap-snappy' : configuredAnim
  const roundedClass = getCornerRadiusClass(glass.cornerStyle, 'drawer')
  const groupPalette = GROUP_COLOR_MAP[(group.groupColor as GroupColor) in GROUP_COLOR_MAP ? (group.groupColor as GroupColor) : 'amber']

  const estWidth = apps.length <= 5 ? Math.min(window.innerWidth * 0.92, 620)
    : apps.length <= 10 ? Math.min(window.innerWidth * 0.92, 960) : Math.min(window.innerWidth * 0.94, 1260)

  const [isPresent, safeToRemove] = usePresence()
  const [isAnimating, setIsAnimating] = useState(true)
  const isGenieMode = activeAnim === 'genie-webgl'
  const [genieShadowReady, setGenieShadowReady] = useState(!isGenieMode)
  const [genieBackdropFrozen, setGenieBackdropFrozen] = useState(isGenieMode)
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [fanForceGrid, setFanForceGrid] = useState(false)
  const [animPopover, setAnimPopover] = useState<{ left: number; top: number } | null>(null)
  const { dragOver, dropProps } = useFileDropTarget(true, (files) => onDropFiles(files, group.id))

  const bubbleWrapRef = useRef<HTMLDivElement | null>(null)
  const originProxyRef = useRef<HTMLDivElement | null>(null)
  const genieRef = useRef<GenieInstance | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const editWrapRef = useRef<HTMLDivElement | null>(null)
  const animBtnRef = useRef<HTMLButtonElement | null>(null)

  const isFanMode = !degraded && configuredAnim === 'macos-fan' && !fanForceGrid && apps.length > 0
  const { bounds: drawerBounds, pointerLeft } = useAnchoredBounds(drawerRef, anchorCenterX, estWidth, undefined, `${group.id}-${apps.length}-${isFanMode}`)

  const originRect = useMemo(() => {
    const size = Math.max(36, dockIconSize)
    return { left: Math.round(anchorCenterX - size / 2), top: Math.round(window.innerHeight - dockBottomMargin - size - 18), width: size, height: size }
  }, [anchorCenterX, dockIconSize, dockBottomMargin])

  useEffect(() => {
    setGenieShadowReady(!isGenieMode); setEditing(false); setAnimPopover(null); setFanForceGrid(false)
  }, [group.id, activeAnim, isGenieMode])
  useEffect(() => { setDraftName(group.name) }, [group.name])

  const commitRenameRef = useRef<() => void>(() => {})
  const commitRename = () => {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== group.name) onRenameGroup(group.id, trimmed)
    else setDraftName(group.name)
    setEditing(false)
  }
  commitRenameRef.current = commitRename

  // Focus input on next paint & commit ONLY on pointerdown outside editWrapRef (avoids WebView2 onBlur closing on dblclick/color pick)
  useEffect(() => {
    if (!editing) return
    let armed = false
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
      armed = true
    })
    const onOutsideDown = (e: PointerEvent) => {
      if (!armed) return
      if (editWrapRef.current?.contains(e.target as Node)) return
      commitRenameRef.current()
    }
    window.addEventListener('pointerdown', onOutsideDown, true)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('pointerdown', onOutsideDown, true) }
  }, [editing])

  useEffect(() => {
    if (!animPopover) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (addMenuRef.current?.contains(t) || animBtnRef.current?.contains(t)) return
      setAnimPopover(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [animPopover, addMenuRef])

  useLayoutEffect(() => {
    onSyncRects()
    const raf = requestAnimationFrame(onSyncRects)
    return () => cancelAnimationFrame(raf)
  }, [animPopover, isFanMode, fanForceGrid, onSyncRects])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onReorderApps(group.id, String(active.id), String(over.id))
  }

  const openAnimPopoverAt = (btn: HTMLElement) => {
    if (animPopover) { setAnimPopover(null); return }
    const r = btn.getBoundingClientRect()
    const menuW = 276, menuH = Math.min(440, window.innerHeight - 28)
    setAnimPopover({
      left: Math.max(12, Math.min(window.innerWidth - menuW - 12, r.right - menuW)),
      top: r.top - menuH - 8 >= 12 ? r.top - menuH - 8 : Math.max(12, Math.min(window.innerHeight - menuH - 12, r.bottom + 8)),
    })
  }

  const maxWidthClass = apps.length <= 5 ? 'w-[min(92vw,620px)]' : apps.length <= 10 ? 'w-[min(92vw,960px)]' : 'w-[min(94vw,1260px)]'
  const baseDur = glass.motionFeel === 'crisp' ? 0.24 : glass.motionFeel === 'bouncy' ? 0.42 : 0.34

  // === Engine 1: Table-driven GSAP + GSAP Flip Entrance ===
  useGSAP(
    () => {
      if (isFanMode || isGenieMode) return
      const bubbleEl = bubbleWrapRef.current
      if (!bubbleEl) return
      setIsAnimating(true)
      gsap.killTweensOf(bubbleEl)
      const tiles = bubbleEl.querySelectorAll<HTMLElement>('[data-gsap-tile]')
      if (tiles.length > 0) gsap.killTweensOf(tiles)
      const finish = () => { setIsAnimating(false); onSyncRects() }

      if (activeAnim === 'gsap-flip' && originProxyRef.current) {
        Flip.from(Flip.getState(originProxyRef.current), {
          targets: bubbleEl, duration: baseDur, ease: glass.motionFeel === 'bouncy' ? 'back.out(1.25)' : 'power3.out', scale: true, onComplete: finish,
        })
        gsap.fromTo(bubbleEl, { opacity: 0.2 }, { opacity: 1, duration: baseDur * 0.65, ease: 'power2.out' })
        if (tiles.length > 0) {
          gsap.fromTo(tiles, { opacity: 0, y: 12, scale: 0.78 }, { opacity: 1, y: 0, scale: 1, duration: baseDur * 0.78, stagger: 0.016, ease: 'power3.out', clearProps: 'transform,opacity' })
        }
        return
      }

      const preset = GSAP_DRAWER_PRESETS[activeAnim as keyof typeof GSAP_DRAWER_PRESETS] ?? GSAP_DRAWER_PRESETS['gsap-snappy']
      gsap.fromTo(bubbleEl, preset.from, { ...preset.to(baseDur), clearProps: 'transform', onComplete: finish })
      if (!degraded && preset.tile && tiles.length > 0) {
        gsap.fromTo(tiles, preset.tile.from, { ...preset.tile.to(baseDur), clearProps: 'transform,opacity' })
      }
    },
    { scope: bubbleWrapRef, dependencies: [group.id, activeAnim, isFanMode, glass.motionFeel, degraded] }
  )

  // === Engine 2: genie-web WebGL Genie Mesh Warp (pixel-identical full-element snapshot & 0-frame-flash handoff) ===
  // Hide target synchronously BEFORE first browser paint so real DOM never flashes prior to createGenie() taking over visibility
  useLayoutEffect(() => {
    const bubbleEl = bubbleWrapRef.current
    if (!bubbleEl) return
    if (!isFanMode && isGenieMode) {
      bubbleEl.style.setProperty('visibility', 'hidden', 'important')
      bubbleEl.style.setProperty('pointer-events', 'none', 'important')
    } else {
      bubbleEl.style.removeProperty('visibility')
      bubbleEl.style.removeProperty('pointer-events')
    }
  }, [group.id, activeAnim, isFanMode, isGenieMode])

  useEffect(() => {
    if (isFanMode || !isGenieMode) { setGenieBackdropFrozen(false); setGenieShadowReady(true); return }
    const bubbleEl = bubbleWrapRef.current
    if (!bubbleEl) return

    let cancelled = false
    let unfreezeTimer: number | null = null
    setIsAnimating(true); setGenieShadowReady(false); setGenieBackdropFrozen(true)

    const drawSimpleSvg = (ctx: CanvasRenderingContext2D, svg: SVGSVGElement, wrapRect: DOMRect) => {
      const sr = svg.getBoundingClientRect()
      if (sr.width < 1 || sr.height < 1) return
      const vb = svg.viewBox?.baseVal
      const vbW = vb?.width > 0 ? vb.width : sr.width, vbH = vb?.height > 0 ? vb.height : sr.height
      const cs = window.getComputedStyle(svg)
      const rootColor = cs.color || (isLight ? '#1e293b' : '#ffffff')
      const rootStroke = svg.getAttribute('stroke'), rootFill = svg.getAttribute('fill')
      const rootSw = parseFloat(svg.getAttribute('stroke-width') || cs.strokeWidth || '2') || 2
      const resolvePaint = (attr: string | null, fb: string | null) => {
        const v = attr ?? fb
        return !v || v === 'none' || v === 'transparent' ? null : v === 'currentColor' ? rootColor : v
      }

      ctx.save()
      ctx.translate(sr.left - wrapRect.left, sr.top - wrapRect.top)
      ctx.scale(sr.width / vbW, sr.height / vbH)
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      svg.querySelectorAll<SVGElement>('path,rect,polyline,polygon').forEach((node) => {
        const tag = node.tagName.toLowerCase(), path = new Path2D()
        const num = (k: string) => parseFloat(node.getAttribute(k) || '') || 0
        if (tag === 'path') { const d = node.getAttribute('d'); if (d) path.addPath(new Path2D(d)) }
        else if (tag === 'rect') path.roundRect(num('x'), num('y'), num('width'), num('height'), num('rx') || num('ry'))
        else {
          const pts = (node.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number)
          for (let i = 0; i + 1 < pts.length; i += 2) i === 0 ? path.moveTo(pts[i], pts[i + 1]) : path.lineTo(pts[i], pts[i + 1])
          if (tag === 'polygon') path.closePath()
        }
        const f = resolvePaint(node.getAttribute('fill'), rootFill), s = resolvePaint(node.getAttribute('stroke'), rootStroke)
        if (f) { ctx.fillStyle = f; ctx.fill(path) }
        if (s) { ctx.strokeStyle = s; ctx.lineWidth = parseFloat(node.getAttribute('stroke-width') || '') || rootSw; ctx.stroke(path) }
      })
      ctx.restore()
    }

    // Draws text using browser-computed Range line rects so line breaks, vertical baseline, fontFamily & letterSpacing match DOM ±0.2px
    const drawDomText = (ctx: CanvasRenderingContext2D, el: HTMLElement, wrapRect: DOMRect, needsLegibility: boolean) => {
      const textNode = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent?.trim().length ?? 0) > 0)
      if (!textNode?.textContent) return
      const raw = textNode.textContent, elRect = el.getBoundingClientRect(), cs = window.getComputedStyle(el)
      if (elRect.width < 2 || elRect.height < 2) return

      const lines: { text: string; left: number; top: number; bottom: number }[] = []
      const range = document.createRange()
      for (let i = 0; i < raw.length; i++) {
        range.setStart(textNode, i); range.setEnd(textNode, i + 1)
        const r = range.getBoundingClientRect()
        if (r.width <= 0 && r.height <= 0) continue
        if (r.top >= elRect.bottom - 1 || r.left >= elRect.right + 1) break
        const prev = lines[lines.length - 1]
        if (prev && Math.abs(r.top - prev.top) < 4) { prev.text += raw[i]; prev.bottom = Math.max(prev.bottom, r.bottom) }
        else lines.push({ text: raw[i], left: r.left, top: r.top, bottom: r.bottom })
      }
      if (lines.length === 0) return
      const shown = lines.reduce((s, l) => s + l.text.length, 0)
      if (shown < raw.trimEnd().length) {
        const last = lines[lines.length - 1]
        if (!last.text.endsWith('…')) last.text = `${last.text.trimEnd().slice(0, -1)}…`
      }

      ctx.save()
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      ctx.fillStyle = cs.color
      if ('letterSpacing' in ctx && cs.letterSpacing && cs.letterSpacing !== 'normal') {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing
      }
      if (needsLegibility) {
        ctx.shadowColor = isLight ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.75)'
        ctx.shadowBlur = isLight ? 4 : 5
        ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 1
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
      lines.forEach((line) => ctx.fillText(line.text.trimEnd(), line.left - wrapRect.left, (line.top + line.bottom) / 2 - wrapRect.top))
      ctx.restore()
    }

    const captureDrawerFast = async (targetEl: HTMLElement): Promise<HTMLCanvasElement> => {
      const cardEl = drawerRef.current ?? targetEl
      const scrollEl = cardEl.querySelector<HTMLElement>('[data-genie-scroll="1"]')
      const scrollRect = scrollEl?.getBoundingClientRect()

      // If any visible icon isn't decoded yet (first open after launch), wait up to 50ms; 0ms when already cached
      const pendingImgs = Array.from(cardEl.querySelectorAll<HTMLImageElement>('img')).filter((img) => {
        if (img.complete && img.naturalWidth > 0) return false
        const ir = img.getBoundingClientRect()
        return ir.width >= 1 && ir.height >= 1 && (!scrollRect || (ir.bottom > scrollRect.top && ir.top < scrollRect.bottom))
      })
      if (pendingImgs.length > 0) {
        await Promise.race([
          Promise.allSettled(pendingImgs.map((img) => (typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve()))),
          new Promise<void>((r) => window.setTimeout(r, 50)),
        ])
      }

      const wrapRect = targetEl.getBoundingClientRect(), cardRect = cardEl.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(16, Math.round(wrapRect.width)), h = Math.max(16, Math.round(wrapRect.height))
      const cardW = Math.max(16, Math.round(cardRect.width)), cardH = Math.max(16, Math.round(cardRect.height))
      const radius = glass.cornerStyle === 'pill' ? 28 : glass.cornerStyle === 'sharp' ? 14 : 22
      const needsLegibility = glass.glassOpacity < 0.45 || glass.blurStrength < 12

      const canvas = document.createElement('canvas')
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return canvas
      ctx.scale(dpr, dpr)

      ctx.save()
      ctx.beginPath(); ctx.roundRect(0, 0, cardW, cardH, radius); ctx.clip()

      // 1) Blurred desktop backdrop — sub-pixel locked to LiquidGlassSurface's own bgCanvasRef
      const surfCanvas = cardEl.querySelector<HTMLCanvasElement>('canvas[data-lg-bg="1"]') as (HTMLCanvasElement & { __repaint?: () => void }) | null
      surfCanvas?.__repaint?.()
      let usedSurf = false
      if (surfCanvas?.dataset.painted === '1' && surfCanvas.width > 2 && surfCanvas.height > 2) {
        const sr = surfCanvas.getBoundingClientRect()
        if (sr.width > 2 && sr.height > 2) {
          if (surfCanvas.dataset.blurred !== '1') {
            ctx.filter = `blur(${Math.max(0, Math.min(42, Math.round(glass.blurStrength)))}px) saturate(${Math.max(80, Math.min(280, Math.round(glass.saturationBoost)))}%)`
          }
          ctx.drawImage(surfCanvas, sr.left - wrapRect.left, sr.top - wrapRect.top, sr.width, sr.height)
          ctx.filter = 'none'; usedSurf = true
        }
      }
      if (!usedSurf) {
        const { img: liveImg, src, captureRect } = getLatestDecodedBackdropInfo()
        if (liveImg?.complete && liveImg.naturalWidth > 0 && glass.viewport) {
          const bleed = Math.max(36, Math.round(glass.blurStrength) + 24)
          const crop = computeBackdropCrop({ left: wrapRect.left, top: wrapRect.top, width: cardW, height: cardH }, bleed, liveImg.naturalWidth, liveImg.naturalHeight, glass.viewport, glass.backdropMode, src, captureRect)
          if (crop && crop.csw > 1 && crop.csh > 1) {
            ctx.filter = `blur(${Math.max(0, Math.min(42, Math.round(glass.blurStrength)))}px) saturate(${Math.max(80, Math.min(280, Math.round(glass.saturationBoost)))}%)`
            ctx.drawImage(liveImg, crop.csx, crop.csy, crop.csw, crop.csh, crop.dx - bleed, crop.dy - bleed, crop.dw, crop.dh)
            ctx.filter = 'none'
          }
        }
      }

      // 2) Light-mode overlay + shared tint gradient
      if (isLight) {
        ctx.save()
        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)'; ctx.fillRect(0, 0, cardW, cardH)
        ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, cardW, cardH)
        ctx.restore()
      }
      if (glass.glassOpacity > 0.01) {
        const [c0, c1] = getTintStops(glass.material, isLight, glass.glassOpacity)
        if (c0 === c1) ctx.fillStyle = c0
        else {
          const g = glass.material === 'frosted-acrylic' ? ctx.createLinearGradient(0, 0, 0, cardH) : ctx.createLinearGradient(0, 0, cardW * 0.26, cardH)
          g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g
        }
        ctx.fillRect(0, 0, cardW, cardH)
      }

      // 3) Exact CSS 135deg 1.5px inner specular rim (drawn INSIDE opaque clip with evenodd ring -> immune to alpha^2 darkening)
      const specFactor = Math.max(0, Math.min(1.5, glass.specularIntensity / 100))
      ctx.save()
      ctx.globalAlpha = Math.max(0.55, Math.min(1, 0.72 + specFactor * 0.25))
      const rim = ctx.createLinearGradient((cardW - cardH) / 4, (cardH - cardW) / 4, (3 * cardW + cardH) / 4, (3 * cardH + cardW) / 4)
      rim.addColorStop(0, 'rgba(255,255,255,0.52)'); rim.addColorStop(0.4, 'rgba(255,255,255,0.16)')
      rim.addColorStop(0.75, 'rgba(255,255,255,0.34)'); rim.addColorStop(1, 'rgba(255,255,255,0.62)')
      const ring = new Path2D()
      ring.roundRect(0, 0, cardW, cardH, radius)
      ring.roundRect(1.5, 1.5, Math.max(1, cardW - 3), Math.max(1, cardH - 3), Math.max(0, radius - 1.5))
      ctx.fillStyle = rim; ctx.fill(ring, 'evenodd')
      ctx.restore()

      // 4) Exact CSS elliptical top radial glow wash: radial-gradient(60% 100% at 16% 0%, glow 0%, transparent 100%)
      ctx.save()
      ctx.beginPath(); ctx.roundRect(0, 0, cardW, 56, radius); ctx.clip()
      ctx.globalAlpha = 0.45
      ctx.translate(cardW * 0.16, 0); ctx.scale(cardW * 0.6, 56)
      const wash = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      wash.addColorStop(0, groupPalette.glow); wash.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = wash; ctx.fillRect(-2, -1, 4, 2)
      ctx.restore()

      // 5) Header dot & group name
      const dotEl = cardEl.querySelector<HTMLElement>('[data-genie-dot="1"]')
      const headingEl = cardEl.querySelector<HTMLElement>('h2')
      if (dotEl) {
        const dr = dotEl.getBoundingClientRect()
        ctx.save()
        ctx.fillStyle = groupPalette.dot; ctx.shadowColor = groupPalette.glow; ctx.shadowBlur = 8
        ctx.beginPath(); ctx.arc(dr.left - wrapRect.left + dr.width / 2, dr.top - wrapRect.top + dr.height / 2, dr.width / 2, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
      }
      if (headingEl) drawDomText(ctx, headingEl, wrapRect, needsLegibility)

      // 6) Scrollable app grid (clipped to scroll container so overflow never leaks)
      ctx.save()
      if (scrollRect) {
        ctx.beginPath()
        ctx.rect(scrollRect.left - wrapRect.left, scrollRect.top - wrapRect.top, scrollRect.width, scrollRect.height)
        ctx.clip()
      }

      targetEl.querySelectorAll<HTMLElement>('[data-gsap-tile]').forEach((tile) => {
        const tr = tile.getBoundingClientRect()
        if (scrollRect && (tr.bottom < scrollRect.top || tr.top > scrollRect.bottom)) return
        const img = tile.querySelector('img')
        if (img?.complete && img.naturalWidth > 0) {
          const ir = img.getBoundingClientRect()
          ctx.save()
          ctx.shadowColor = 'rgba(0,0,0,0.32)'; ctx.shadowBlur = 6; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 3
          ctx.drawImage(img, ir.left - wrapRect.left, ir.top - wrapRect.top, ir.width, ir.height)
          ctx.restore()
        } else {
          const fb = tile.querySelector<HTMLElement>('[data-genie-fallback="1"]')
          if (fb) {
            const fr = fb.getBoundingClientRect(), fcs = window.getComputedStyle(fb)
            ctx.save()
            ctx.beginPath(); ctx.roundRect(fr.left - wrapRect.left, fr.top - wrapRect.top, fr.width, fr.height, parseFloat(fcs.borderRadius) || 12)
            ctx.fillStyle = fcs.backgroundColor; ctx.fill()
            ctx.strokeStyle = fcs.borderTopColor; ctx.lineWidth = parseFloat(fcs.borderTopWidth) || 1; ctx.stroke()
            ctx.restore()
            const fSvg = fb.querySelector<SVGSVGElement>('svg')
            if (fSvg) drawSimpleSvg(ctx, fSvg, wrapRect)
          }
        }
        const label = tile.querySelector<HTMLElement>('span')
        if (label) drawDomText(ctx, label, wrapRect, needsLegibility)
      })

      scrollEl?.querySelectorAll<HTMLElement>('[data-genie-hint="1"]').forEach((hint) => drawDomText(ctx, hint, wrapRect, needsLegibility))
      ctx.restore()
      ctx.restore() // end rounded card clip

      // 7) Pointer arrow with exact fill + edgeStroke (drawn directly from live DOM SVG)
      const arrowSvg = targetEl.querySelector<SVGSVGElement>('[data-genie-arrow="1"] svg')
      if (arrowSvg) drawSimpleSvg(ctx, arrowSvg, wrapRect)
      return canvas
    }

    const onGenieOpened = () => {
      // genie-web already restored bubbleEl visibility & released WebGL in the exact same frame; now fade in outer shadow smoothly
      setIsAnimating(false); setGenieShadowReady(true); onSyncRects()
      if (unfreezeTimer) window.clearTimeout(unfreezeTimer)
      unfreezeTimer = window.setTimeout(() => { unfreezeTimer = null; if (!cancelled) setGenieBackdropFrozen(false) }, 180)
    }

    const fallbackGsapReveal = () => {
      if (cancelled || !bubbleWrapRef.current) return
      bubbleWrapRef.current.style.removeProperty('visibility')
      bubbleWrapRef.current.style.removeProperty('pointer-events')
      gsap.fromTo(bubbleWrapRef.current, { opacity: 0, y: 24, scale: 0.78 }, { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power3.out', onComplete: () => { if (!cancelled) onGenieOpened() } })
    }

    const raf = requestAnimationFrame(() => {
      if (cancelled || !bubbleWrapRef.current) return
      try {
        genieRef.current?.destroy()
        const genie = createGenie({
          target: bubbleWrapRef.current, origin: originRect, open: false,
          duration: glass.motionFeel === 'crisp' ? 300 : glass.motionFeel === 'bouncy' ? 460 : 380,
          direction: 'bottom', easing: 'easeOut', curve: 'inOut', columns: 14, rows: 28, zIndex: 45, snapshot: 'last', capture: captureDrawerFast,
        })
        genieRef.current = genie
        void genie.show().then(() => { if (!cancelled) onGenieOpened() }).catch(fallbackGsapReveal)
      } catch { fallbackGsapReveal() }
    })

    return () => {
      cancelled = true
      if (unfreezeTimer) window.clearTimeout(unfreezeTimer)
      cancelAnimationFrame(raf)
      if (isPresent) { genieRef.current?.destroy(); genieRef.current = null }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id, activeAnim, isFanMode, isGenieMode, glass.motionFeel])

  // === Unified Exit ===
  useEffect(() => {
    if (isPresent || isFanMode) return
    const bubbleEl = bubbleWrapRef.current
    if (!bubbleEl) { safeToRemove?.(); return }

    if (isGenieMode && genieRef.current) {
      // Do NOT hide bubbleEl before genie.hide(): genie-web captures fresh snapshot first, then hides DOM & draws frame 0 on the exact same tick!
      const genie = genieRef.current
      genie.set({ origin: originRect })
      let settled = false
      const done = () => { if (settled) return; settled = true; genie.destroy(); if (genieRef.current === genie) genieRef.current = null; safeToRemove?.() }
      const guard = window.setTimeout(done, Math.round(baseDur * 1500) + 350)
      void genie.hide({ snapshot: 'fresh' }).catch(() => {}).finally(() => { window.clearTimeout(guard); done() })
      return
    }

    setIsAnimating(true)
    gsap.killTweensOf(bubbleEl)
    if (activeAnim === 'gsap-flip' && originProxyRef.current) {
      Flip.fit(bubbleEl, originProxyRef.current, { scale: true, duration: 0.16, ease: 'power3.in', onComplete: () => safeToRemove?.() })
      gsap.to(bubbleEl, { opacity: 0, duration: 0.14, ease: 'power2.in' })
      return
    }
    const exitVars = (GSAP_DRAWER_PRESETS[activeAnim as keyof typeof GSAP_DRAWER_PRESETS] ?? GSAP_DRAWER_PRESETS['gsap-snappy']).exit
    gsap.to(bubbleEl, { ...exitVars, onComplete: () => safeToRemove?.() })
  }, [isPresent, isFanMode, activeAnim, isGenieMode, originRect, baseDur, safeToRemove])

  useEffect(() => () => { genieRef.current?.destroy(); genieRef.current = null }, [])

  const popoverSurface = isLight ? 'bg-white/96 border-slate-900/12 text-slate-800' : 'bg-slate-900/96 border-white/20 text-white/95'
  const portalPopover = animPopover ? createPortal(
    <div ref={addMenuRef} style={{ left: animPopover.left, top: animPopover.top }} className={`fixed z-50 w-[276px] max-h-[440px] overflow-y-auto glass-scroll p-2 rounded-2xl shadow-2xl border ${popoverSurface}`}>
      <div className="flex items-center justify-between px-2 pt-0.5 pb-1.5">
        <span className={`text-[11px] font-semibold ${isLight ? 'text-sky-700' : 'text-sky-300'}`}>
          {degraded ? '节能模式已简化为极速淡入' : '开源动效引擎（GSAP / genie-web）'}
        </span>
        <button type="button" onClick={() => { setAnimPopover(null); onSelectDrawerAnimation(configuredAnim, true) }} title="立刻重播当前展开动画"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[10.5px] font-medium cursor-pointer transition-colors ${
            isLight ? 'bg-sky-500/14 hover:bg-sky-500/24 text-sky-700' : 'bg-sky-500/20 hover:bg-sky-500/32 text-sky-300'
          }`}>
          <RotateCcw className="w-3 h-3" /><span>重播</span>
        </button>
      </div>
      <div className="space-y-0.5">
        {DRAWER_ANIMATION_OPTIONS.filter((a) => a.category === 'bubble').map((opt) => {
          const active = configuredAnim === opt.id
          return (
            <button key={opt.id} type="button" onClick={() => { setAnimPopover(null); onSelectDrawerAnimation(opt.id, true) }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left cursor-pointer transition-colors ${
                active ? (isLight ? 'bg-sky-500/14 text-sky-800' : 'bg-sky-500/24 text-sky-200') : (isLight ? 'hover:bg-slate-900/6' : 'hover:bg-white/10')
              }`}>
              <div className="min-w-0 pr-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <span>{opt.name}</span>
                  {opt.badge && <span className="px-1 py-[0.5px] rounded-md text-[9.5px] font-bold bg-sky-500/20 text-sky-400">{opt.badge}</span>}
                </div>
                <div className={`text-[10px] truncate ${tone.subtle}`}>{opt.desc}</div>
              </div>
              {active && <Check className="w-3.5 h-3.5 shrink-0 text-sky-500" />}
            </button>
          )
        })}
      </div>
      <div className={`my-1.5 h-[1px] mx-1.5 ${tone.divider}`} />
      <div className={`px-2 pb-1 text-[10.5px] font-semibold ${tone.subtle}`}>特殊视图 / 极速展开（GSAP）</div>
      <div className="grid grid-cols-2 gap-1">
        {DRAWER_ANIMATION_OPTIONS.filter((a) => a.category === 'classic').map((opt) => (
          <button key={opt.id} type="button" onClick={() => { setAnimPopover(null); onSelectDrawerAnimation(opt.id, true) }}
            className={`px-2 py-1.5 rounded-xl text-[11.5px] font-medium text-center cursor-pointer transition-colors ${
              configuredAnim === opt.id ? 'bg-sky-500 text-white' : isLight ? 'bg-slate-900/5 hover:bg-slate-900/10 text-slate-700' : 'bg-white/6 hover:bg-white/14 text-white/80'
            }`}>{opt.shortName}</button>
        ))}
      </div>
      <div className={`my-1.5 h-[1px] mx-1.5 ${tone.divider}`} />
      <div className={`px-2 pb-1 text-[10.5px] font-semibold ${isLight ? 'text-amber-700/85' : 'text-amber-300/85'}`}>文件夹图标动效（独立混搭）</div>
      <div className="grid grid-cols-2 gap-1">
        {FOLDER_ICON_ANIMATION_OPTIONS.map((opt) => (
          <button key={opt.id} type="button" onClick={() => onSelectFolderIconAnimation(opt.id)} title={opt.desc}
            className={`px-2 py-1.5 rounded-xl text-[11.5px] font-medium text-center cursor-pointer transition-colors ${
              folderIconAnimation === opt.id ? 'bg-amber-500 text-white shadow-xs' : isLight ? 'bg-slate-900/5 hover:bg-slate-900/10 text-slate-700' : 'bg-white/6 hover:bg-white/14 text-white/80'
            }`}>{opt.shortName}</button>
        ))}
      </div>
    </div>,
    document.body
  ) : null

  if (isFanMode) {
    return (
      <div className="pointer-events-none flex justify-start w-full">
        <FolderFanStack
          group={group} apps={apps} anchorCenterX={anchorCenterX} resolvedMode={glass.resolvedMode} motionFeel={glass.motionFeel}
          drawerAnimation={configuredAnim} performanceTier={glass.performanceTier} drawerRef={drawerRef} animBtnRef={animBtnRef}
          isPresent={isPresent} safeToRemove={safeToRemove} onSyncRects={onSyncRects} onClose={onClose} onLaunchApp={onLaunchApp}
          onAppContextMenu={onAppContextMenu} onSwitchToGrid={() => setFanForceGrid(true)}
          onOpenAnimMenu={openAnimPopoverAt} onDropFiles={onDropFiles}
        />
        {portalPopover}
      </div>
    )
  }

  return (
    <div className="w-full flex justify-start pointer-events-none">
      <div ref={originProxyRef} data-flip-id="win-dock-folder-morph" aria-hidden="true"
        style={{ position: 'fixed', ...originRect, pointerEvents: 'none', opacity: 0 }} />

      <div
        ref={bubbleWrapRef}
        data-flip-id="win-dock-folder-morph"
        style={{ marginLeft: drawerBounds.left, transformOrigin: `${pointerLeft}px bottom`, willChange: 'transform, opacity' }}
        className={`pointer-events-auto relative ${maxWidthClass}`}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onSurfaceContextMenu(e, group) }}
        {...dropProps}
      >
        <LiquidGlassSurface
          surfaceRef={drawerRef}
          material={glass.material}
          resolvedMode={glass.resolvedMode}
          backdropUrl={glass.backdropUrl}
          backdropMode={glass.backdropMode}
          viewport={glass.viewport}
          opacity={glass.glassOpacity}
          blurStrength={glass.blurStrength}
          refractionStrength={glass.refractionStrength}
          dispersionStrength={glass.dispersionStrength}
          specularIntensity={glass.specularIntensity}
          saturationBoost={glass.saturationBoost}
          elasticity={glassElasticity}
          performanceTier={glass.performanceTier}
          roundedClass={roundedClass}
          layoutKey={`${layoutKey ?? ''}-${Math.round(drawerBounds.left)}-${group.id}`}
          disableSvgRefract={isAnimating || isGenieMode}
          directBlurCanvas={isGenieMode}
          freezeBackdrop={isGenieMode && genieBackdropFrozen}
          suppressOuterShadow={isGenieMode && !genieShadowReady}
          smoothOuterShadow={isGenieMode}
          onBoundsChange={onSyncRects}
          className={dragOver ? 'ring-2 ring-sky-400 shadow-[0_0_32px_rgba(56,189,248,0.42)]' : ''}
          contentClassName="relative px-5 pt-3.5 pb-4"
        >
          <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-14 opacity-45 ${roundedClass}`}
            style={{ background: `radial-gradient(60% 100% at 16% 0%, ${groupPalette.glow} 0%, transparent 100%)` }} />

          <div className="relative z-10 flex items-center mb-2.5 min-w-0">
            {editing ? (
              <div ref={editWrapRef} onMouseDown={(e) => e.stopPropagation()} className="flex items-center gap-2">
                <input ref={inputRef} value={draftName} onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') { e.stopPropagation(); setDraftName(group.name); setEditing(false) } }}
                  className={`select-text px-2.5 py-1 text-[13px] font-medium rounded-xl outline-none border ${isLight ? 'bg-white/85 text-slate-900 border-sky-400/80' : 'bg-white/12 text-white border-sky-400/75'}`} />
                <div className="flex items-center gap-1.5 ml-1">
                  {(Object.keys(GROUP_COLOR_MAP) as GroupColor[]).map((colorKey) => (
                    <button key={colorKey} type="button" title={GROUP_COLOR_MAP[colorKey].label}
                      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onChangeGroupColor(group.id, colorKey) }}
                      onClick={(e) => e.stopPropagation()}
                      className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                        (group.groupColor || 'amber') === colorKey
                          ? isLight ? 'scale-125 ring-2 ring-slate-800/80' : 'scale-125 ring-2 ring-white/95'
                          : 'opacity-70 hover:opacity-100 hover:scale-110'
                      }`} style={{ backgroundColor: GROUP_COLOR_MAP[colorKey].dot }} />
                  ))}
                </div>
                <button type="button" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); commitRename() }} onClick={(e) => e.stopPropagation()}
                  className="p-1.5 rounded-xl bg-sky-500/90 text-white hover:bg-sky-500 cursor-pointer" title="保存名称">
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div onDoubleClick={(e) => { e.stopPropagation(); setEditing(true) }} title="双击编辑名称与颜色"
                className={`flex items-center gap-2 px-1.5 py-0.5 -ml-1.5 rounded-lg cursor-text transition-colors min-w-0 ${isLight ? 'hover:bg-slate-900/6' : 'hover:bg-white/10'}`}>
                <span data-genie-dot="1" className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: groupPalette.dot, boxShadow: `0 0 8px ${groupPalette.glow}` }} />
                <h2 className={`text-[14px] font-semibold tracking-wide truncate ${tone.text}`}>{group.name}</h2>
              </div>
            )}
          </div>

          <div className="relative z-10 overflow-hidden">
            <div data-genie-scroll="1" className="w-full pt-1.5 max-h-[304px] overflow-y-auto glass-scroll pr-1">
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={apps.map((a) => a.id)} strategy={rectSortingStrategy}>
                  <div className="flex flex-wrap items-start gap-1.5">
                    {apps.map((app) => (
                      <SortableAppTile key={app.id} app={app} isLight={isLight} accentGlow={groupPalette.glow} degraded={degraded}
                        onLaunch={onLaunchApp} onContextMenu={(e, item) => onAppContextMenu(e, group.id, item)} />
                    ))}

                    {apps.length === 0 && isLiveFolder && (
                      <div data-genie-hint="1" className={`py-5 px-3 text-[12px] flex items-center gap-2 ${tone.muted}`}>
                        {liveFolderLoading ? '正在读取本地目录内容...' : `目录「${group.path}」为空或暂无可见文件`}
                      </div>
                    )}
                    {apps.length === 0 && !isLiveFolder && (
                      <div data-genie-hint="1" className={`py-5 px-3 text-[12px] ${tone.muted}`}>
                        右键空白处或直接拖入桌面软件 / 文件夹添加
                      </div>
                    )}
                  </div>
                </SortableContext>
              </DndContext>
            </div>
          </div>

          {dragOver && (
            <div className={`pointer-events-none absolute inset-0 z-30 ${roundedClass} bg-sky-500/20 flex items-center justify-center border-2 border-dashed border-sky-400/80`}>
              <div className="px-4 py-2 rounded-full bg-slate-950/82 text-white text-sm font-medium shadow-xl">松开鼠标，添加到「{group.name}」</div>
            </div>
          )}
        </LiquidGlassSurface>

        <div data-genie-arrow="1">
          <GlassPointerArrow
            pointerLeft={pointerLeft}
            material={glass.material}
            resolvedMode={glass.resolvedMode}
            opacity={glass.glassOpacity}
            className={isAnimating ? '' : 'transition-transform duration-180'}
          />
        </div>
        {portalPopover}
      </div>
    </div>
  )
}
