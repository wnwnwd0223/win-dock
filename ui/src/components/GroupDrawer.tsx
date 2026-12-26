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
  getCornerRadiusClass, getPointerStyle, normalizeDrawerAnimation,
} from '../theme/designTokens'
import { LiquidGlassSurface, getLatestDecodedBackdropInfo } from './LiquidGlassSurface'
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
  const pointerStyle = getPointerStyle(glass.material, glass.resolvedMode, glass.glassOpacity)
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
  useEffect(() => { if (editing) { inputRef.current?.focus(); inputRef.current?.select() } }, [editing])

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

  const commitRename = () => {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== group.name) onRenameGroup(group.id, trimmed)
    else setDraftName(group.name)
    setEditing(false)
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

    const drawSvgToCanvas = (ctx: CanvasRenderingContext2D, svg: SVGSVGElement, wrapRect: DOMRect) => {
      const sr = svg.getBoundingClientRect()
      if (sr.width < 1 || sr.height < 1) return
      const vb = svg.viewBox?.baseVal
      const vbW = vb && vb.width > 0 ? vb.width : sr.width
      const vbH = vb && vb.height > 0 ? vb.height : sr.height
      const vbX = vb ? vb.x : 0
      const vbY = vb ? vb.y : 0
      const cs = window.getComputedStyle(svg)
      const rootColor = cs.color || (isLight ? '#1e293b' : '#ffffff')
      const rootStroke = svg.getAttribute('stroke')
      const rootFill = svg.getAttribute('fill')
      const rootSw = parseFloat(svg.getAttribute('stroke-width') || cs.strokeWidth || '2') || 2
      const opacity = parseFloat(cs.opacity || '1')

      ctx.save()
      if (Number.isFinite(opacity)) ctx.globalAlpha *= opacity
      ctx.translate(sr.left - wrapRect.left, sr.top - wrapRect.top)
      ctx.scale(sr.width / vbW, sr.height / vbH)
      if (vbX || vbY) ctx.translate(-vbX, -vbY)
      ctx.lineCap = (svg.getAttribute('stroke-linecap') as CanvasLineCap) || 'round'
      ctx.lineJoin = (svg.getAttribute('stroke-linejoin') as CanvasLineJoin) || 'round'

      const resolvePaint = (attr: string | null, fallback: string | null) => {
        const v = attr ?? fallback
        if (!v || v === 'none' || v === 'transparent') return null
        return v === 'currentColor' ? rootColor : v
      }

      svg.querySelectorAll<SVGElement>('path,circle,rect,line,polyline,polygon,ellipse').forEach((node) => {
        const tag = node.tagName.toLowerCase()
        const path = new Path2D()
        const num = (k: string, d = 0) => parseFloat(node.getAttribute(k) || '') || d
        if (tag === 'path') {
          const d = node.getAttribute('d')
          if (!d) return
          path.addPath(new Path2D(d))
        } else if (tag === 'circle') {
          path.arc(num('cx'), num('cy'), num('r'), 0, Math.PI * 2)
        } else if (tag === 'ellipse') {
          path.ellipse(num('cx'), num('cy'), num('rx'), num('ry'), 0, 0, Math.PI * 2)
        } else if (tag === 'rect') {
          const rx = num('rx') || num('ry')
          path.roundRect(num('x'), num('y'), num('width'), num('height'), rx)
        } else if (tag === 'line') {
          path.moveTo(num('x1'), num('y1')); path.lineTo(num('x2'), num('y2'))
        } else if (tag === 'polyline' || tag === 'polygon') {
          const pts = (node.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number)
          for (let i = 0; i + 1 < pts.length; i += 2) {
            if (i === 0) path.moveTo(pts[i], pts[i + 1])
            else path.lineTo(pts[i], pts[i + 1])
          }
          if (tag === 'polygon') path.closePath()
        }

        const fillPaint = resolvePaint(node.getAttribute('fill'), rootFill)
        const strokePaint = resolvePaint(node.getAttribute('stroke'), rootStroke)
        if (fillPaint) { ctx.fillStyle = fillPaint; ctx.fill(path) }
        if (strokePaint) {
          ctx.strokeStyle = strokePaint
          ctx.lineWidth = parseFloat(node.getAttribute('stroke-width') || '') || rootSw
          ctx.stroke(path)
        }
      })
      ctx.restore()
    }

    const drawBoxStyle = (ctx: CanvasRenderingContext2D, el: HTMLElement, wrapRect: DOMRect) => {
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return null
      const bx = r.left - wrapRect.left, by = r.top - wrapRect.top
      const cs = window.getComputedStyle(el)
      const rad = Math.min(r.width / 2, r.height / 2, parseFloat(cs.borderRadius) || 0)
      ctx.save()
      ctx.beginPath(); ctx.roundRect(bx, by, r.width, r.height, rad)
      if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') {
        ctx.fillStyle = cs.backgroundColor; ctx.fill()
      }
      const bw = parseFloat(cs.borderTopWidth) || 0
      if (bw > 0.2 && cs.borderTopStyle !== 'none' && cs.borderTopColor && cs.borderTopColor !== 'rgba(0, 0, 0, 0)' && cs.borderTopColor !== 'transparent') {
        ctx.strokeStyle = cs.borderTopColor; ctx.lineWidth = bw
        if (cs.borderTopStyle === 'dashed') ctx.setLineDash([4, 3])
        ctx.stroke(); ctx.setLineDash([])
      }
      ctx.restore()
      return { r, bx, by, cs }
    }

    const drawWrappedLines = (
      ctx: CanvasRenderingContext2D, text: string, cx: number, topY: number, maxW: number, lineH: number, maxLines: number
    ) => {
      const lines: string[] = []
      let cur = ''
      for (const ch of text) {
        if (ch === '\n') { lines.push(cur); cur = ''; continue }
        const next = cur + ch
        if (cur && ctx.measureText(next).width > maxW) {
          lines.push(cur)
          cur = ch
          if (lines.length >= maxLines) break
        } else {
          cur = next
        }
      }
      if (cur && lines.length < maxLines) lines.push(cur)
      if (lines.length === maxLines && text.length > lines.join('').length) {
        let last = lines[maxLines - 1]
        while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1)
        lines[maxLines - 1] = `${last}…`
      }
      lines.forEach((line, idx) => ctx.fillText(line, cx, topY + idx * lineH))
    }

    const captureDrawerFast = async (targetEl: HTMLElement): Promise<HTMLCanvasElement> => {
      const cardEl = drawerRef.current ?? targetEl
      const scrollEl = cardEl.querySelector<HTMLElement>('[data-genie-scroll="1"]')
      const scrollRect = scrollEl?.getBoundingClientRect()

      // If any visible icon isn't decoded yet (first open after launch), wait up to 50ms; 0ms when already cached
      const pendingImgs = Array.from(cardEl.querySelectorAll<HTMLImageElement>('img')).filter((img) => {
        if (img.complete && img.naturalWidth > 0) return false
        const ir = img.getBoundingClientRect()
        if (ir.width < 1 || ir.height < 1) return false
        return !scrollRect || (ir.bottom > scrollRect.top && ir.top < scrollRect.bottom)
      })
      if (pendingImgs.length > 0) {
        await Promise.race([
          Promise.allSettled(pendingImgs.map((img) => (typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve()))),
          new Promise<void>((r) => window.setTimeout(r, 50)),
        ])
      }

      const wrapRect = targetEl.getBoundingClientRect()
      const cardRect = cardEl.getBoundingClientRect()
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

      const applyTextShadow = () => {
        if (!needsLegibility) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; return }
        ctx.shadowColor = isLight ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.75)'
        ctx.shadowBlur = isLight ? 3 : 4
        ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 1
      }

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
          ctx.filter = 'none'
          usedSurf = true
        }
      }

      const { img: liveImg, src, captureRect } = getLatestDecodedBackdropInfo()
      if (!usedSurf && liveImg?.complete && liveImg.naturalWidth > 0 && glass.viewport) {
        const bleed = Math.max(36, Math.round(glass.blurStrength) + 24)
        const crop = computeBackdropCrop({ left: wrapRect.left, top: wrapRect.top, width: cardW, height: cardH }, bleed, liveImg.naturalWidth, liveImg.naturalHeight, glass.viewport, glass.backdropMode, src, captureRect)
        if (crop && crop.csw > 1 && crop.csh > 1) {
          ctx.filter = `blur(${Math.max(0, Math.min(42, Math.round(glass.blurStrength)))}px) saturate(${Math.max(80, Math.min(280, Math.round(glass.saturationBoost)))}%)`
          ctx.drawImage(liveImg, crop.csx, crop.csy, crop.csw, crop.csh, crop.dx - bleed, crop.dy - bleed, crop.dw, crop.dh)
          ctx.filter = 'none'
        }
      }

      // 2) Light-mode overlay + tint gradient + top radial accent wash
      if (isLight) {
        ctx.save()
        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)'; ctx.fillRect(0, 0, cardW, cardH)
        ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, cardW, cardH)
        ctx.restore()
      }

      if (glass.glassOpacity > 0.01) {
        const a = Math.max(0.01, Math.min(0.96, glass.glassOpacity))
        if (glass.material === 'frosted-acrylic' || glass.material === 'mica-silk') {
          const isAcr = glass.material === 'frosted-acrylic'
          const g = isAcr ? ctx.createLinearGradient(0, 0, 0, cardH) : ctx.createLinearGradient(0, 0, cardW * 0.26, cardH)
          g.addColorStop(0, isLight ? (isAcr ? `rgba(248,250,252,${a})` : `rgba(246,249,255,${a})`) : (isAcr ? `rgba(30,33,40,${a})` : `rgba(28,33,46,${a})`))
          g.addColorStop(1, isLight ? (isAcr ? `rgba(235,240,248,${Math.min(0.96, a * 1.04)})` : `rgba(236,241,252,${a * 0.95})`) : (isAcr ? `rgba(19,21,26,${Math.min(0.96, a * 1.06)})` : `rgba(20,23,33,${Math.min(0.96, a * 1.04)})`))
          ctx.fillStyle = g
        } else ctx.fillStyle = isLight ? `rgba(255,255,255,${a})` : `rgba(15,23,42,${a})`
        ctx.fillRect(0, 0, cardW, cardH)
      }

      ctx.save()
      ctx.globalAlpha = 0.45
      const wash = ctx.createRadialGradient(cardW * 0.16, 0, 2, cardW * 0.16, 0, Math.max(120, cardW * 0.42))
      wash.addColorStop(0, groupPalette.glow); wash.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = wash; ctx.fillRect(0, 0, cardW, 56)
      ctx.restore()

      // 3) Header dot & group name
      const dotEl = cardEl.querySelector<HTMLElement>('[data-genie-dot="1"]')
      const headingEl = cardEl.querySelector<HTMLElement>('h2')
      if (dotEl) {
        const dr = dotEl.getBoundingClientRect()
        ctx.save()
        ctx.fillStyle = groupPalette.dot
        ctx.shadowColor = groupPalette.glow; ctx.shadowBlur = 8
        ctx.beginPath(); ctx.arc(dr.left - wrapRect.left + dr.width / 2, dr.top - wrapRect.top + dr.height / 2, dr.width / 2, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
      }
      if (headingEl) {
        const hr = headingEl.getBoundingClientRect(), hcs = window.getComputedStyle(headingEl)
        ctx.save()
        ctx.font = `${hcs.fontWeight || '600'} ${hcs.fontSize || '14px'} "Segoe UI Variable", "Microsoft YaHei UI", sans-serif`
        ctx.fillStyle = hcs.color || (isLight ? 'rgba(30,41,59,0.95)' : 'rgba(255,255,255,0.95)')
        applyTextShadow()
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
        ctx.fillText(headingEl.textContent || group.name, hr.left - wrapRect.left, hr.top - wrapRect.top + hr.height / 2, hr.width + 2)
        ctx.restore()
      }

      // 4) Scrollable app grid (clipped to scroll container so overflow never leaks)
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
            drawBoxStyle(ctx, fb, wrapRect)
            const fSvg = fb.querySelector<SVGSVGElement>('svg')
            if (fSvg) drawSvgToCanvas(ctx, fSvg, wrapRect)
          }
        }
        const label = tile.querySelector<HTMLElement>('span')
        if (label?.textContent) {
          const lr = label.getBoundingClientRect(), lcs = window.getComputedStyle(label)
          const lineH = parseFloat(lcs.lineHeight) || 15
          ctx.save()
          ctx.font = `${lcs.fontWeight || '500'} ${lcs.fontSize || '11.5px'} "Segoe UI Variable", "Microsoft YaHei UI", sans-serif`
          ctx.fillStyle = lcs.color || (isLight ? 'rgba(30,41,59,0.92)' : 'rgba(255,255,255,0.92)')
          applyTextShadow()
          ctx.textAlign = 'center'; ctx.textBaseline = 'top'
          drawWrappedLines(ctx, label.textContent.trim(), lr.left - wrapRect.left + lr.width / 2, lr.top - wrapRect.top + 1, Math.max(24, lr.width - 2), lineH, 2)
          ctx.restore()
        }
      })

      if (scrollEl) {
        scrollEl.querySelectorAll<HTMLElement>('[data-genie-hint="1"]').forEach((hint) => {
          const hr = hint.getBoundingClientRect(), hcs = window.getComputedStyle(hint)
          const txt = (hint.textContent || '').trim()
          if (!txt || hr.width < 4) return
          ctx.save()
          ctx.font = `${hcs.fontWeight || '400'} ${hcs.fontSize || '12px'} "Segoe UI Variable", "Microsoft YaHei UI", sans-serif`
          ctx.fillStyle = hcs.color
          ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
          ctx.fillText(txt, hr.left - wrapRect.left, hr.top - wrapRect.top + hr.height / 2, hr.width + 4)
          ctx.restore()
        })
      }
      ctx.restore()
      ctx.restore() // end rounded card clip

      // 5) Specular 1.5px rim border (identical to LiquidGlassSurface directBlurCanvas rim)
      const specFactor = Math.max(0, Math.min(1.5, glass.specularIntensity / 100))
      ctx.save()
      ctx.globalAlpha = Math.max(0.55, Math.min(1, 0.72 + specFactor * 0.25))
      ctx.beginPath(); ctx.roundRect(0.75, 0.75, cardW - 1.5, cardH - 1.5, Math.max(1, radius - 0.75))
      const rim = ctx.createLinearGradient(0, 0, cardW, cardH)
      rim.addColorStop(0, 'rgba(255,255,255,0.52)'); rim.addColorStop(0.4, 'rgba(255,255,255,0.16)')
      rim.addColorStop(0.75, 'rgba(255,255,255,0.34)'); rim.addColorStop(1, 'rgba(255,255,255,0.62)')
      ctx.strokeStyle = rim; ctx.lineWidth = 1.5; ctx.stroke()
      ctx.restore()

      // 6) Pointer arrow with exact fill + edgeStroke (drawn directly from live DOM SVG)
      const arrowSvg = targetEl.querySelector<SVGSVGElement>('[data-genie-arrow="1"] svg')
      if (arrowSvg) drawSvgToCanvas(ctx, arrowSvg, wrapRect)
      else if (h > cardH + 2) {
        const px = Math.round(pointerLeft)
        ctx.fillStyle = pointerStyle.background
        ctx.beginPath(); ctx.moveTo(px - 10, cardH - 0.5); ctx.lineTo(px + 10, cardH - 0.5); ctx.lineTo(px, cardH + 9); ctx.closePath(); ctx.fill()
      }
      return canvas
    }

    const onGenieOpened = () => {
      // genie-web already restored bubbleEl visibility & released WebGL in the exact same frame; now fade in outer shadow smoothly
      setIsAnimating(false); setGenieShadowReady(true); onSyncRects()
      if (unfreezeTimer) window.clearTimeout(unfreezeTimer)
      unfreezeTimer = window.setTimeout(() => { unfreezeTimer = null; if (!cancelled) setGenieBackdropFrozen(false) }, 120)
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
              <div ref={editWrapRef} onBlur={(e) => { if (!editWrapRef.current?.contains(e.relatedTarget as Node | null)) commitRename() }} className="flex items-center gap-2">
                <input ref={inputRef} value={draftName} onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') { e.stopPropagation(); setDraftName(group.name); setEditing(false) } }}
                  className={`px-2.5 py-1 text-[13px] font-medium rounded-xl outline-none border ${isLight ? 'bg-white/85 text-slate-900 border-sky-400/80' : 'bg-white/12 text-white border-sky-400/75'}`} />
                <div className="flex items-center gap-1.5 ml-1">
                  {(Object.keys(GROUP_COLOR_MAP) as GroupColor[]).map((colorKey) => (
                    <button key={colorKey} type="button" title={GROUP_COLOR_MAP[colorKey].label} onMouseDown={(e) => e.preventDefault()} onClick={() => onChangeGroupColor(group.id, colorKey)}
                      className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                        (group.groupColor || 'amber') === colorKey
                          ? isLight ? 'scale-125 ring-2 ring-slate-800/80' : 'scale-125 ring-2 ring-white/95'
                          : 'opacity-70 hover:opacity-100 hover:scale-110'
                      }`} style={{ backgroundColor: GROUP_COLOR_MAP[colorKey].dot }} />
                  ))}
                </div>
                <button type="button" onClick={commitRename} className="p-1.5 rounded-xl bg-sky-500/90 text-white hover:bg-sky-500 cursor-pointer" title="保存名称">
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div onDoubleClick={() => setEditing(true)} title="双击编辑名称与颜色" className="flex items-center gap-2 cursor-default min-w-0">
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
