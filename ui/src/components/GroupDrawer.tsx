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
import {
  AppWindow, ArrowDownWideNarrow, Check, ExternalLink, Fan, FilePlus2, FolderOpen,
  Pencil, Plus, RefreshCw, RotateCcw, Search, Sparkles, Trash2, Wand2, X,
} from 'lucide-react'
import type { DockAppItem, DockEntry, DrawerAnimation, FolderIconAnimation, GroupColor } from '../types/dock'
import {
  DRAWER_ANIMATION_OPTIONS, FOLDER_ICON_ANIMATION_OPTIONS, type ActiveDrawerAnimation,
  getCornerRadiusClass, getDrawerAnimationMeta, getPointerStyle, normalizeDrawerAnimation,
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
  onDeleteGroup: (groupId: string) => void
  onReorderApps: (groupId: string, activeId: string, overId: string) => void
  onAppContextMenu: (e: React.MouseEvent, groupId: string, app: DockAppItem) => void
  onPickFiles: (groupId: string) => void
  onPickFolder: (groupId: string) => void
  onOpenScanImport: (groupId: string) => void
  onDropFiles: (files: FileList, groupId: string) => void
  liveFolderItems?: DockAppItem[]
  liveFolderTotal?: number
  liveFolderLoading?: boolean
  onRefreshLiveFolder?: (folderId: string) => void
  onChangeFolderSort?: (folderId: string, sort: 'modified' | 'name') => void
  onOpenFolderInExplorer?: (path: string) => void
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
              <div className={`relative z-10 w-11 h-11 rounded-xl border flex items-center justify-center ${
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
  onDeleteGroup, onReorderApps, onAppContextMenu, onPickFiles, onPickFolder, onOpenScanImport, onDropFiles,
  liveFolderItems, liveFolderTotal, liveFolderLoading = false, onRefreshLiveFolder, onChangeFolderSort, onOpenFolderInExplorer,
}) => {
  const isLight = glass.resolvedMode === 'light'
  const tone = uiTone(isLight)
  const degraded = glass.performanceTier !== 'normal'
  const isLiveFolder = group.type === 'folder'
  const apps = isLiveFolder ? (liveFolderItems ?? group.children ?? []) : (group.children ?? [])
  const configuredAnim = normalizeDrawerAnimation(drawerAnimation)
  const activeAnim: ActiveDrawerAnimation = degraded ? 'gsap-snappy' : configuredAnim
  const animMeta = getDrawerAnimationMeta(configuredAnim)
  const roundedClass = getCornerRadiusClass(glass.cornerStyle, 'drawer')
  const pointerStyle = getPointerStyle(glass.material, glass.resolvedMode, glass.glassOpacity)
  const groupPalette = GROUP_COLOR_MAP[(group.groupColor as GroupColor) in GROUP_COLOR_MAP ? (group.groupColor as GroupColor) : 'amber']

  const estWidth = apps.length <= 5 ? Math.min(window.innerWidth * 0.92, 620)
    : apps.length <= 10 ? Math.min(window.innerWidth * 0.92, 960) : Math.min(window.innerWidth * 0.94, 1260)

  const [isPresent, safeToRemove] = usePresence()
  const [isAnimating, setIsAnimating] = useState(true)
  const isGenieMode = activeAnim === 'genie-webgl'
  const [genieRevealed, setGenieRevealed] = useState(!isGenieMode)
  const [genieBackdropFrozen, setGenieBackdropFrozen] = useState(isGenieMode)
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [filterText, setFilterText] = useState('')
  const [fanForceGrid, setFanForceGrid] = useState(false)
  const [activePopover, setActivePopover] = useState<{ kind: 'add' | 'anim'; left: number; top: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { dragOver, dropProps } = useFileDropTarget(true, (files) => onDropFiles(files, group.id))

  const bubbleWrapRef = useRef<HTMLDivElement | null>(null)
  const originProxyRef = useRef<HTMLDivElement | null>(null)
  const genieRef = useRef<GenieInstance | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const editWrapRef = useRef<HTMLDivElement | null>(null)
  const addBtnRef = useRef<HTMLButtonElement | null>(null)
  const animBtnRef = useRef<HTMLButtonElement | null>(null)

  const isFanMode = !degraded && configuredAnim === 'macos-fan' && !fanForceGrid && apps.length > 0
  const { bounds: drawerBounds, pointerLeft } = useAnchoredBounds(drawerRef, anchorCenterX, estWidth, undefined, `${group.id}-${apps.length}-${isFanMode}`)

  const originRect = useMemo(() => {
    const size = Math.max(36, dockIconSize)
    return { left: Math.round(anchorCenterX - size / 2), top: Math.round(window.innerHeight - dockBottomMargin - size - 18), width: size, height: size }
  }, [anchorCenterX, dockIconSize, dockBottomMargin])

  useEffect(() => {
    setGenieRevealed(!isGenieMode); setEditing(false); setActivePopover(null); setConfirmDelete(false); setFilterText(''); setFanForceGrid(false)
  }, [group.id, activeAnim, isGenieMode])
  useEffect(() => { setDraftName(group.name) }, [group.name])
  useEffect(() => {
    if (!confirmDelete) return
    const t = window.setTimeout(() => setConfirmDelete(false), 3200)
    return () => window.clearTimeout(t)
  }, [confirmDelete])
  useEffect(() => { if (editing) { inputRef.current?.focus(); inputRef.current?.select() } }, [editing])

  useEffect(() => {
    if (!activePopover) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (addMenuRef.current?.contains(t) || addBtnRef.current?.contains(t) || animBtnRef.current?.contains(t)) return
      setActivePopover(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [activePopover, addMenuRef])

  useLayoutEffect(() => {
    onSyncRects()
    const raf = requestAnimationFrame(onSyncRects)
    return () => cancelAnimationFrame(raf)
  }, [activePopover, isFanMode, fanForceGrid, onSyncRects])

  const filteredApps = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    return q ? apps.filter((a) => a.name.toLowerCase().includes(q) || a.path.toLowerCase().includes(q)) : apps
  }, [apps, filterText])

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

  const openPopoverAtButton = (kind: 'add' | 'anim', btn: HTMLElement) => {
    if (activePopover?.kind === kind) { setActivePopover(null); return }
    const r = btn.getBoundingClientRect()
    const menuW = kind === 'anim' ? 276 : 188
    const menuH = kind === 'anim' ? Math.min(440, window.innerHeight - 28) : 132
    setActivePopover({
      kind,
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

  // === Engine 2: genie-web WebGL Genie Mesh Warp (pixel-identical direct-blur snapshot & 0ms freeze handoff) ===
  useEffect(() => {
    if (isFanMode || !isGenieMode) { setGenieBackdropFrozen(false); return }
    const bubbleEl = bubbleWrapRef.current
    if (!bubbleEl) return

    let cancelled = false
    let unfreezeTimer: number | null = null
    setIsAnimating(true); setGenieRevealed(false); setGenieBackdropFrozen(true)

    const captureDrawerFast = async (targetEl: HTMLElement): Promise<HTMLCanvasElement> => {
      const wrapRect = targetEl.getBoundingClientRect()
      const cardEl = drawerRef.current ?? targetEl
      const cardRect = cardEl.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(16, Math.round(wrapRect.width)), h = Math.max(16, Math.round(wrapRect.height))
      const cardW = Math.max(16, Math.round(cardRect.width)), cardH = Math.max(16, Math.round(cardRect.height))
      const radius = glass.cornerStyle === 'pill' ? 28 : glass.cornerStyle === 'sharp' ? 14 : 22

      const canvas = document.createElement('canvas')
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return canvas
      ctx.scale(dpr, dpr)

      ctx.save()
      ctx.beginPath(); ctx.roundRect(0, 0, cardW, cardH, radius); ctx.clip()

      const surfCanvas = cardEl.querySelector<HTMLCanvasElement>('canvas[data-lg-bg="1"]') as (HTMLCanvasElement & { __repaint?: () => void }) | null
      surfCanvas?.__repaint?.()
      let usedSurf = false
      if (surfCanvas?.dataset.painted === '1' && surfCanvas.width > 2 && surfCanvas.height > 2) {
        const bleedPx = Math.round((surfCanvas.width - cardW) / 2)
        if (bleedPx >= 0 && bleedPx < 200) {
          if (surfCanvas.dataset.blurred !== '1') {
            ctx.filter = `blur(${Math.max(0, Math.min(40, glass.blurStrength))}px) saturate(${Math.max(80, Math.min(250, glass.saturationBoost))}%)`
          }
          ctx.drawImage(surfCanvas, -bleedPx, -bleedPx)
          ctx.filter = 'none'
          usedSurf = true
        }
      }

      const { img: liveImg, src, captureRect } = getLatestDecodedBackdropInfo()
      if (!usedSurf && liveImg?.complete && liveImg.naturalWidth > 0 && glass.viewport) {
        const bleed = Math.max(16, glass.blurStrength + 6)
        const crop = computeBackdropCrop({ left: wrapRect.left, top: wrapRect.top, width: cardW, height: cardH }, bleed, liveImg.naturalWidth, liveImg.naturalHeight, glass.viewport, glass.backdropMode, src, captureRect)
        if (crop && crop.csw > 1 && crop.csh > 1) {
          ctx.filter = `blur(${Math.max(0, Math.min(40, glass.blurStrength))}px) saturate(${Math.max(80, Math.min(250, glass.saturationBoost))}%)`
          ctx.drawImage(liveImg, crop.csx, crop.csy, crop.csw, crop.csh, crop.dx - bleed, crop.dy - bleed, crop.dw, crop.dh)
          ctx.filter = 'none'
        }
      }

      if (isLight) {
        ctx.save()
        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)'; ctx.fillRect(0, 0, cardW, cardH)
        ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, cardW, cardH)
        ctx.restore()
      }

      if (glass.glassOpacity > 0.01) {
        const a = Math.max(0.01, Math.min(0.96, glass.glassOpacity))
        if (glass.material === 'frosted-acrylic' || glass.material === 'mica-silk') {
          const g = ctx.createLinearGradient(0, 0, 0, cardH)
          const isAcr = glass.material === 'frosted-acrylic'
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

      const headingRect = cardEl.querySelector('h2')?.getBoundingClientRect()
      const headerMidY = headingRect ? headingRect.top - wrapRect.top + headingRect.height / 2 : 24
      ctx.fillStyle = groupPalette.dot
      ctx.beginPath(); ctx.arc(25, headerMidY, 5, 0, Math.PI * 2); ctx.fill()

      ctx.font = '600 14px "Segoe UI Variable", "Microsoft YaHei UI", sans-serif'
      ctx.fillStyle = isLight ? 'rgba(30,41,59,0.95)' : 'rgba(255,255,255,0.95)'
      ctx.shadowColor = isLight ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.65)'
      ctx.shadowBlur = 4; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
      ctx.fillText(group.name, headingRect ? headingRect.left - wrapRect.left : 36, headerMidY, Math.max(80, cardW - 220))
      ctx.shadowBlur = 0

      cardEl.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        if (btn.closest('[data-gsap-tile]')) return
        const br = btn.getBoundingClientRect()
        if (br.width < 8 || br.height < 8) return
        const bx = br.left - wrapRect.left, by = br.top - wrapRect.top
        if (by + br.height < 0 || by > cardH) return
        const cs = window.getComputedStyle(btn)
        ctx.save()
        ctx.beginPath(); ctx.roundRect(bx, by, br.width, br.height, Math.min(br.width / 2, br.height / 2, parseFloat(cs.borderRadius) || 10))
        if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') {
          ctx.fillStyle = cs.backgroundColor; ctx.fill()
        }
        const bw = parseFloat(cs.borderTopWidth) || 0
        if (bw > 0.2 && cs.borderColor && cs.borderColor !== 'rgba(0, 0, 0, 0)') {
          ctx.strokeStyle = cs.borderColor; ctx.lineWidth = bw
          if (cs.borderTopStyle === 'dashed') ctx.setLineDash([4, 3])
          ctx.stroke(); ctx.setLineDash([])
        }
        const spanEl = btn.querySelector<HTMLElement>('span')
        const text = (spanEl?.textContent || btn.innerText || '').trim()
        if (text && br.width > 34) {
          const scs = spanEl ? window.getComputedStyle(spanEl) : cs
          ctx.font = `${scs.fontWeight || '500'} ${scs.fontSize || cs.fontSize || '11.5px'} "Segoe UI Variable", "Microsoft YaHei UI", sans-serif`
          ctx.fillStyle = scs.color || cs.color || (isLight ? 'rgba(30,41,59,0.9)' : 'rgba(255,255,255,0.9)')
          ctx.textBaseline = 'middle'
          const sr = spanEl?.getBoundingClientRect()
          if (sr && sr.width > 4 && sr.height > 4) { ctx.textAlign = 'left'; ctx.fillText(text, sr.left - wrapRect.left, sr.top - wrapRect.top + sr.height / 2, sr.width + 6) }
          else { ctx.textAlign = 'center'; ctx.fillText(text, bx + br.width / 2, by + br.height / 2, br.width - 8) }
        }
        ctx.restore()
      })

      ctx.font = '500 11px "Segoe UI Variable", "Microsoft YaHei UI", sans-serif'
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      targetEl.querySelectorAll<HTMLElement>('[data-gsap-tile]').forEach((tile) => {
        const img = tile.querySelector('img')
        if (img?.complete && img.naturalWidth > 0) {
          const ir = img.getBoundingClientRect(), ry = ir.top - wrapRect.top
          if (ry < cardH && ry + ir.height > 0) { ctx.shadowBlur = 0; ctx.drawImage(img, ir.left - wrapRect.left, ry, ir.width, ir.height) }
        }
        const label = tile.querySelector('span')
        if (label?.textContent) {
          const lr = label.getBoundingClientRect(), ly = lr.top - wrapRect.top
          if (ly < cardH - 6) {
            ctx.shadowBlur = 4; ctx.fillStyle = isLight ? 'rgba(30,41,59,0.92)' : 'rgba(255,255,255,0.94)'
            ctx.fillText(label.textContent.slice(0, 10), lr.left - wrapRect.left + lr.width / 2, ly, 80)
          }
        }
      })
      ctx.restore()

      const specFactor = Math.max(0, Math.min(1.5, glass.specularIntensity / 100))
      ctx.save()
      ctx.globalAlpha = Math.max(0.55, Math.min(1, 0.72 + specFactor * 0.25))
      ctx.beginPath(); ctx.roundRect(0.75, 0.75, cardW - 1.5, cardH - 1.5, Math.max(1, radius - 0.5))
      const rim = ctx.createLinearGradient(0, 0, cardW, cardH)
      rim.addColorStop(0, 'rgba(255,255,255,0.52)'); rim.addColorStop(0.4, 'rgba(255,255,255,0.16)')
      rim.addColorStop(0.75, 'rgba(255,255,255,0.34)'); rim.addColorStop(1, 'rgba(255,255,255,0.62)')
      ctx.strokeStyle = rim; ctx.lineWidth = 1.5; ctx.stroke()
      ctx.restore()

      if (h > cardH + 2) {
        const px = Math.round(pointerLeft)
        ctx.fillStyle = pointerStyle.background
        ctx.beginPath(); ctx.moveTo(px - 10, cardH); ctx.lineTo(px + 10, cardH); ctx.lineTo(px, cardH + 9.5); ctx.closePath(); ctx.fill()
      }
      return canvas
    }

    const revealSynchronously = () => {
      bubbleWrapRef.current?.classList.remove('genie-hidden')
      setGenieRevealed(true); setIsAnimating(false); onSyncRects()
      if (unfreezeTimer) window.clearTimeout(unfreezeTimer)
      unfreezeTimer = window.setTimeout(() => { unfreezeTimer = null; if (!cancelled) setGenieBackdropFrozen(false) }, 90)
    }

    const fallbackGsapReveal = () => {
      if (cancelled || !bubbleWrapRef.current) return
      bubbleWrapRef.current.classList.remove('genie-hidden')
      bubbleWrapRef.current.style.visibility = 'visible'
      gsap.fromTo(bubbleWrapRef.current, { opacity: 0, y: 24, scale: 0.78 }, { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power3.out', onComplete: () => { if (!cancelled) revealSynchronously() } })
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
        void genie.show().then(() => { if (!cancelled) revealSynchronously() }).catch(fallbackGsapReveal)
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
      setGenieRevealed(false); bubbleEl.classList.add('genie-hidden')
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

  const quickAddActions = [
    { label: '添加程序 / 文件', short: '选程序/文件', icon: <FilePlus2 className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />, run: () => onPickFiles(group.id) },
    { label: '添加文件夹', short: '选文件夹', icon: <FolderOpen className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />, run: () => onPickFolder(group.id) },
    { label: '扫描快捷方式导入', short: '扫描快捷方式', icon: <Sparkles className={`w-3.5 h-3.5 ${isLight ? 'text-violet-600' : 'text-violet-400'}`} />, run: () => onOpenScanImport(group.id) },
  ]

  const popoverSurface = isLight ? 'bg-white/96 border-slate-900/12 text-slate-800' : 'bg-slate-900/96 border-white/20 text-white/95'
  const portalPopover = createPortal(
    <>
      {activePopover?.kind === 'add' && (
        <div ref={addMenuRef} style={{ left: activePopover.left, top: activePopover.top }} className={`fixed z-50 w-[188px] p-1.5 rounded-2xl shadow-2xl border ${popoverSurface}`}>
          {quickAddActions.map((a) => (
            <button key={a.label} type="button" onClick={() => { setActivePopover(null); a.run() }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'}`}>
              {a.icon}<span>{a.label}</span>
            </button>
          ))}
        </div>
      )}

      {activePopover?.kind === 'anim' && (
        <div ref={addMenuRef} style={{ left: activePopover.left, top: activePopover.top }} className={`fixed z-50 w-[276px] max-h-[440px] overflow-y-auto glass-scroll p-2 rounded-2xl shadow-2xl border ${popoverSurface}`}>
          <div className="flex items-center justify-between px-2 pt-0.5 pb-1.5">
            <span className={`text-[11px] font-semibold ${isLight ? 'text-sky-700' : 'text-sky-300'}`}>
              {degraded ? '节能模式已简化为极速淡入' : '开源动效引擎（GSAP / genie-web）'}
            </span>
            <button type="button" onClick={() => { setActivePopover(null); onSelectDrawerAnimation(configuredAnim, true) }} title="立刻重播当前展开动画"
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
                <button key={opt.id} type="button" onClick={() => { setActivePopover(null); onSelectDrawerAnimation(opt.id, true) }}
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
              <button key={opt.id} type="button" onClick={() => { setActivePopover(null); onSelectDrawerAnimation(opt.id, true) }}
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
        </div>
      )}
    </>,
    document.body
  )

  if (isFanMode) {
    return (
      <div className="pointer-events-none flex justify-start w-full">
        <FolderFanStack
          group={group} apps={apps} anchorCenterX={anchorCenterX} resolvedMode={glass.resolvedMode} motionFeel={glass.motionFeel}
          drawerAnimation={configuredAnim} performanceTier={glass.performanceTier} drawerRef={drawerRef} animBtnRef={animBtnRef}
          isPresent={isPresent} safeToRemove={safeToRemove} onSyncRects={onSyncRects} onClose={onClose} onLaunchApp={onLaunchApp}
          onAppContextMenu={onAppContextMenu} onSwitchToGrid={() => setFanForceGrid(true)}
          onOpenAnimMenu={(btn) => openPopoverAtButton('anim', btn)} onDropFiles={onDropFiles}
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
        className={`pointer-events-auto relative ${maxWidthClass} ${isGenieMode && !genieRevealed ? 'genie-hidden' : ''}`}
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
          onBoundsChange={onSyncRects}
          className={dragOver ? 'ring-2 ring-sky-400 shadow-[0_0_32px_rgba(56,189,248,0.42)]' : ''}
          contentClassName="relative px-5 pt-3.5 pb-4"
        >
          <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-14 opacity-45 ${roundedClass}`}
            style={{ background: `radial-gradient(60% 100% at 16% 0%, ${groupPalette.glow} 0%, transparent 100%)` }} />

          <div className="relative z-10 flex items-center justify-between mb-2.5 gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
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
                <div onDoubleClick={() => setEditing(true)} className="flex items-center gap-2 cursor-default min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: groupPalette.dot, boxShadow: `0 0 8px ${groupPalette.glow}` }} />
                  <h2 className={`text-[14px] font-semibold tracking-wide truncate ${tone.text}`}>{group.name}</h2>
                  {isLiveFolder && (
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${isLight ? 'bg-emerald-500/15 text-emerald-700' : 'bg-emerald-400/18 text-emerald-300'}`}>实时目录</span>
                  )}
                  <span className={`text-[11px] px-1.5 py-0.5 rounded-full shrink-0 ${tone.badge}`}>
                    {isLiveFolder && typeof liveFolderTotal === 'number' && liveFolderTotal > apps.length ? `${apps.length}/${liveFolderTotal}` : apps.length}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {apps.length >= 10 && !editing && (
                <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] ${tone.input}`}>
                  <Search className="w-3 h-3 shrink-0 opacity-50" />
                  <input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="筛选..." className="w-20 bg-transparent outline-none text-[11.5px] placeholder:opacity-55" />
                  {filterText && <button type="button" onClick={() => setFilterText('')} className="cursor-pointer opacity-60 hover:opacity-100"><X className="w-3 h-3" /></button>}
                </div>
              )}

              {configuredAnim === 'macos-fan' && !degraded && apps.length > 0 && (
                <button type="button" onClick={() => setFanForceGrid(false)} title="切回 GSAP 弧形折扇视图"
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${isLight ? 'bg-amber-500/15 hover:bg-amber-500/24 text-amber-800' : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200'}`}>
                  <Fan className="w-3.5 h-3.5" /><span>折扇</span>
                </button>
              )}

              <button ref={animBtnRef} type="button" onClick={(e) => { e.stopPropagation(); openPopoverAtButton('anim', e.currentTarget) }} title="切换开源展开动效并立即重播对比"
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                  activePopover?.kind === 'anim' ? 'bg-sky-500 text-white' : isLight ? 'bg-sky-500/12 hover:bg-sky-500/20 text-sky-700' : 'bg-sky-500/18 hover:bg-sky-500/28 text-sky-200'
                }`}>
                <Wand2 className="w-3.5 h-3.5" /><span>{degraded ? '节能淡入' : animMeta.shortName}</span>
              </button>

              {isLiveFolder ? (
                <>
                  <button type="button" onClick={() => onChangeFolderSort?.(group.id, (group.folderSort ?? 'modified') === 'modified' ? 'name' : 'modified')} title="切换目录排序（最新修改 / 按名称）"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${tone.btn}`}>
                    <ArrowDownWideNarrow className="w-3.5 h-3.5" /><span>{(group.folderSort ?? 'modified') === 'modified' ? '最新' : '名称'}</span>
                  </button>
                  <button type="button" onClick={() => onOpenFolderInExplorer?.(group.path)} title={`在资源管理器中打开：${group.path}`}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${tone.btn}`}>
                    <ExternalLink className="w-3.5 h-3.5" /><span>打开目录</span>
                  </button>
                  <button type="button" onClick={() => onRefreshLiveFolder?.(group.id)} title="刷新目录内容"
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${tone.btn}`}>
                    <RefreshCw className={`w-3.5 h-3.5 ${liveFolderLoading ? 'animate-spin' : ''}`} />
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => onOpenScanImport(group.id)} title="一键扫描桌面/开始菜单批量导入"
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${tone.btn}`}>
                  <Sparkles className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} /><span>扫描导入</span>
                </button>
              )}

              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => (editing ? commitRename() : setEditing(true))} title="编辑分组名称与颜色"
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${editing ? 'bg-sky-500 text-white' : tone.btn}`}>
                <Pencil className="w-3.5 h-3.5" />
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => onDeleteGroup(group.id)} className="px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer">确认删除</button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className={`px-2 py-1 rounded-full text-[11px] cursor-pointer ${tone.btn}`}>取消</button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} title="删除此分组"
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    isLight ? 'bg-slate-900/8 hover:bg-rose-500/15 hover:text-rose-600 text-slate-600' : 'bg-white/10 hover:bg-rose-500/25 hover:text-rose-300 text-white/75'
                  }`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

              <button type="button" onClick={onClose} title="收起分组" className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${tone.btn}`}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="relative z-10 overflow-hidden">
            <div className="w-full pt-1.5 max-h-[304px] overflow-y-auto glass-scroll pr-1">
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={filteredApps.map((a) => a.id)} strategy={rectSortingStrategy}>
                  <div className="flex flex-wrap items-start gap-1.5">
                    {filteredApps.map((app) => (
                      <SortableAppTile key={app.id} app={app} isLight={isLight} accentGlow={groupPalette.glow} degraded={degraded}
                        onLaunch={onLaunchApp} onContextMenu={(e, item) => onAppContextMenu(e, group.id, item)} />
                    ))}

                    {!isLiveFolder && !filterText && (
                      <button ref={addBtnRef} type="button" onClick={(e) => { e.stopPropagation(); openPopoverAtButton('add', e.currentTarget) }}
                        className={`flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:scale-105 active:scale-95 ${isLight ? 'hover:bg-slate-900/6' : 'hover:bg-white/10'}`}>
                        <div className={`w-[46px] h-[46px] mb-1.5 rounded-2xl border border-dashed flex items-center justify-center ${
                          isLight ? 'border-slate-500/45 bg-slate-900/5 text-slate-600' : 'border-white/30 bg-white/6 text-white/75'
                        }`}><Plus className="w-5 h-5" strokeWidth={2} /></div>
                        <span className={`text-[11.5px] ${tone.muted}`}>添加</span>
                      </button>
                    )}

                    {filterText && filteredApps.length === 0 && (
                      <div className={`py-5 px-3 text-[12px] ${tone.subtle}`}>未在「{group.name}」中找到匹配「{filterText}」的项目</div>
                    )}
                    {apps.length === 0 && isLiveFolder && (
                      <div className={`py-5 px-3 text-[12px] flex items-center gap-2 ${tone.muted}`}>
                        {liveFolderLoading ? '正在读取本地目录内容...' : `目录「${group.path}」为空或暂无可见文件`}
                      </div>
                    )}
                    {apps.length === 0 && !isLiveFolder && (
                      <div className="self-center ml-2 flex flex-col gap-1.5">
                        <div className={`text-[12px] ${tone.muted}`}>
                          {configuredAnim === 'macos-fan' ? '先添加 3~8 个软件即可体验完整的 GSAP 弧形折扇飞出效果：' : '直接拖入桌面的软件或文件夹，或快捷添加：'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {quickAddActions.map((a) => (
                            <button key={a.short} type="button" onClick={a.run}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${tone.btn}`}>
                              {a.icon}<span>{a.short}</span>
                            </button>
                          ))}
                        </div>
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

        <GlassPointerArrow
          pointerLeft={pointerLeft}
          material={glass.material}
          resolvedMode={glass.resolvedMode}
          opacity={glass.glassOpacity}
          className={isAnimating ? '' : 'transition-transform duration-180'}
        />
        {portalPopover}
      </div>
    </div>
  )
}
