import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import gsap from 'gsap'
import { Flip } from 'gsap/Flip'
import { useGSAP } from '@gsap/react'
import { createGenie, type GenieInstance } from 'genie-web'
import { usePresence } from 'motion/react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  AppWindow,
  ArrowDownWideNarrow,
  Check,
  ExternalLink,
  Fan,
  FilePlus2,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type {
  BackdropMode,
  CornerStyle,
  DockAppItem,
  DockEntry,
  DrawerAnimation,
  FolderIconAnimation,
  GlassMaterial,
  GroupColor,
  MotionFeel,
  ResolvedColorMode,
  ViewportMetrics,
} from '../types/dock'
import {
  DRAWER_ANIMATION_OPTIONS,
  FOLDER_ICON_ANIMATION_OPTIONS,
  getCornerRadiusClass,
  getDrawerAnimationMeta,
  getPointerStyle,
  normalizeDrawerAnimation,
} from '../theme/designTokens'
import { LiquidGlassSurface, getLatestDecodedBackdropInfo } from './LiquidGlassSurface'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'
import { FolderFanStack } from './FolderFanStack'

gsap.registerPlugin(Flip, useGSAP)

// Module-level decoded wallpaper image cache so genie-web custom Canvas capture runs in <4ms (zero DOM/SVG clone!)
let cachedBackdropSrc: string | null = null
let cachedBackdropImg: HTMLImageElement | null = null

function primeBackdropImage(url: string | null) {
  if (!url || url.startsWith('https://glassdock.live/') || url === cachedBackdropSrc) return
  cachedBackdropSrc = url
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  cachedBackdropImg = img
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

interface GroupDrawerProps {
  group: DockEntry
  anchorCenterX: number
  dockIconSize?: number
  dockBottomMargin?: number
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
  glassElasticity?: number
  cornerStyle: CornerStyle
  drawerAnimation: DrawerAnimation
  folderIconAnimation: FolderIconAnimation
  motionFeel: MotionFeel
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

interface SortableAppTileProps {
  app: DockAppItem
  isLight: boolean
  accentGlow: string
  onLaunch: (app: DockAppItem) => void
  onContextMenu: (e: React.MouseEvent, app: DockAppItem) => void
}

const SortableAppTile: React.FC<SortableAppTileProps> = ({
  app,
  isLight,
  accentGlow,
  onLaunch,
  onContextMenu,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
  })

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    zIndex: isDragging ? 30 : 1,
  }

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <div data-gsap-tile style={{ willChange: 'transform, opacity' }}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onLaunch(app)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onContextMenu(e, app)
          }}
          title={`${app.name}\n${app.path}`}
          className={`group flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer border border-transparent transition-[transform,background-color,border-color,box-shadow] duration-150 hover:-translate-y-1 hover:scale-[1.06] active:scale-[0.91] focus:outline-none ${
            isLight
              ? 'hover:bg-white/62 hover:border-white/90 hover:shadow-[0_6px_16px_rgba(15,23,42,0.09),inset_0_1px_0_rgba(255,255,255,0.95)]'
              : 'hover:bg-white/12 hover:border-white/18 hover:shadow-[0_8px_18px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
          }`}
        >
          <div className="relative w-[46px] h-[46px] flex items-center justify-center mb-1.5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1.5 rounded-full opacity-0 group-hover:opacity-75 transition-opacity duration-150"
              style={{
                background: `radial-gradient(circle, ${accentGlow} 0%, transparent 70%)`,
              }}
            />
            {app.iconUrl ? (
              <img
                src={app.iconUrl}
                alt={app.name}
                draggable={false}
                className="relative z-10 w-full h-full object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.32)]"
              />
            ) : (
              <div
                className={`relative z-10 w-11 h-11 rounded-xl border flex items-center justify-center ${
                  isLight
                    ? 'bg-slate-900/8 border-slate-900/15 text-slate-700'
                    : 'bg-white/15 border-white/20 text-white/85'
                }`}
              >
                <AppWindow className="w-6 h-6" />
              </div>
            )}
          </div>
          <span
            className={`w-full text-center text-[11.5px] leading-[1.3] line-clamp-2 break-words px-0.5 ${
              isLight ? 'text-slate-800 font-medium' : 'text-white/92'
            }`}
          >
            {app.name}
          </span>
        </button>
      </div>
    </div>
  )
}

/**
 * Folder / Group Bubble Drawer powered by open-source animation engines:
 * - `gsap` + `@gsap/react` + `gsap/Flip` (layout morph, elastic, ribbon, 3D flip, curved fan, snappy)
 * - `genie-web` (fenxer/genie-web WebGL mesh-warp macOS Genie effect)
 * - `liquid-glass-react` (via LiquidGlassSurface)
 */
export const GroupDrawer: React.FC<GroupDrawerProps> = ({
  group,
  anchorCenterX,
  dockIconSize = 48,
  dockBottomMargin = 12,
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
  glassElasticity = 0.12,
  cornerStyle,
  drawerAnimation,
  folderIconAnimation,
  motionFeel,
  drawerRef,
  addMenuRef,
  layoutKey,
  onSyncRects,
  onClose,
  onLaunchApp,
  onSelectDrawerAnimation,
  onSelectFolderIconAnimation,
  onRenameGroup,
  onChangeGroupColor,
  onDeleteGroup,
  onReorderApps,
  onAppContextMenu,
  onPickFiles,
  onPickFolder,
  onOpenScanImport,
  onDropFiles,
  liveFolderItems,
  liveFolderTotal,
  liveFolderLoading = false,
  onRefreshLiveFolder,
  onChangeFolderSort,
  onOpenFolderInExplorer,
}) => {
  const isLight = resolvedMode === 'light'
  const isLiveFolder = group.type === 'folder'
  const apps = isLiveFolder ? (liveFolderItems ?? group.children ?? []) : (group.children ?? [])
  const activeAnim = normalizeDrawerAnimation(drawerAnimation)
  const animMeta = getDrawerAnimationMeta(activeAnim)
  const roundedClass = getCornerRadiusClass(cornerStyle, 'drawer')
  const pointerStyle = getPointerStyle(material, resolvedMode, glassOpacity)
  const groupPalette =
    GROUP_COLOR_MAP[
      (group.groupColor as GroupColor) in GROUP_COLOR_MAP
        ? (group.groupColor as GroupColor)
        : 'amber'
    ]

  const estWidth =
    apps.length <= 5
      ? Math.min(window.innerWidth * 0.92, 620)
      : apps.length <= 10
        ? Math.min(window.innerWidth * 0.92, 960)
        : Math.min(window.innerWidth * 0.94, 1260)

  const [isPresent, safeToRemove] = usePresence()
  const [isAnimating, setIsAnimating] = useState(true)
  const isGenieMode = activeAnim === 'genie-webgl'
  const [genieRevealed, setGenieRevealed] = useState(!isGenieMode)
  const [genieBackdropFrozen, setGenieBackdropFrozen] = useState(isGenieMode)
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [filterText, setFilterText] = useState('')
  const [fanForceGrid, setFanForceGrid] = useState(false)
  const [activePopover, setActivePopover] = useState<{
    kind: 'add' | 'anim'
    left: number
    top: number
  } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const computeDesiredLeft = (w: number) =>
    Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(anchorCenterX - w / 2)))

  const [drawerBounds, setDrawerBounds] = useState<{ left: number; width: number }>({
    left: computeDesiredLeft(estWidth),
    width: estWidth,
  })

  const bubbleWrapRef = useRef<HTMLDivElement | null>(null)
  const originProxyRef = useRef<HTMLDivElement | null>(null)
  const genieRef = useRef<GenieInstance | null>(null)
  const lastGenieSnapshotRef = useRef<HTMLCanvasElement | null>(null)
  const seamCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const editWrapRef = useRef<HTMLDivElement | null>(null)
  const addBtnRef = useRef<HTMLButtonElement | null>(null)
  const animBtnRef = useRef<HTMLButtonElement | null>(null)

  const isFanMode = activeAnim === 'macos-fan' && !fanForceGrid && apps.length > 0

  const originRect = useMemo(() => {
    const size = Math.max(36, dockIconSize)
    const vh = typeof window !== 'undefined' ? window.innerHeight : 900
    return {
      left: Math.round(anchorCenterX - size / 2),
      top: Math.round(vh - dockBottomMargin - size - 18),
      width: size,
      height: size,
    }
  }, [anchorCenterX, dockIconSize, dockBottomMargin])

  useEffect(() => {
    primeBackdropImage(backdropUrl)
  }, [backdropUrl])

  useEffect(() => {
    setGenieRevealed(!isGenieMode)
    setEditing(false)
    setActivePopover(null)
    setConfirmDelete(false)
    setFilterText('')
    setFanForceGrid(false)
  }, [group.id, activeAnim, isGenieMode])

  useEffect(() => {
    setDraftName(group.name)
  }, [group.name])

  useEffect(() => {
    if (!confirmDelete) return
    const t = window.setTimeout(() => setConfirmDelete(false), 3200)
    return () => window.clearTimeout(t)
  }, [confirmDelete])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  useEffect(() => {
    if (!activePopover) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (addMenuRef.current?.contains(target)) return
      if (addBtnRef.current?.contains(target)) return
      if (animBtnRef.current?.contains(target)) return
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

  useLayoutEffect(() => {
    if (isFanMode) return
    const el = drawerRef.current
    if (!el) return
    const updateBounds = () => {
      const w = el.offsetWidth || el.getBoundingClientRect().width
      if (w > 10) {
        const left = Math.max(12, Math.min(window.innerWidth - w - 12, Math.round(anchorCenterX - w / 2)))
        setDrawerBounds((prev) =>
          Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - w) < 0.5
            ? prev
            : { left, width: w }
        )
      }
    }
    updateBounds()
    const ro = new ResizeObserver(updateBounds)
    ro.observe(el)
    window.addEventListener('resize', updateBounds)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', updateBounds)
    }
  }, [drawerRef, group.id, apps.length, anchorCenterX, isFanMode])

  const filteredApps = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return apps
    return apps.filter(
      (a) => a.name.toLowerCase().includes(q) || a.path.toLowerCase().includes(q)
    )
  }, [apps, filterText])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  )

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (over && active.id !== over.id) {
      onReorderApps(group.id, String(active.id), String(over.id))
    }
  }

  const commitRename = () => {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== group.name) {
      onRenameGroup(group.id, trimmed)
    } else {
      setDraftName(group.name)
    }
    setEditing(false)
  }

  const openPopoverAtButton = (kind: 'add' | 'anim', btn: HTMLElement) => {
    if (activePopover?.kind === kind) {
      setActivePopover(null)
      return
    }
    const r = btn.getBoundingClientRect()
    const menuW = kind === 'anim' ? 276 : 188
    const menuH = kind === 'anim' ? Math.min(440, window.innerHeight - 28) : 132
    const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, r.right - menuW))
    const top =
      r.top - menuH - 8 >= 12
        ? r.top - menuH - 8
        : Math.max(12, Math.min(window.innerHeight - menuH - 12, r.bottom + 8))
    setActivePopover({ kind, left, top })
  }

  const rawPointerLeft = anchorCenterX - drawerBounds.left
  const pointerLeft = Math.max(
    36,
    Math.min(drawerBounds.width - 36, rawPointerLeft || drawerBounds.width / 2)
  )

  const maxWidthClass =
    apps.length <= 5
      ? 'w-[min(92vw,620px)]'
      : apps.length <= 10
        ? 'w-[min(92vw,960px)]'
        : 'w-[min(94vw,1260px)]'

  const baseDur = motionFeel === 'crisp' ? 0.24 : motionFeel === 'bouncy' ? 0.42 : 0.34

  // === Open-source Engine 1: GSAP + GSAP Flip Entrance ===
  useGSAP(
    () => {
      if (isFanMode || isGenieMode) return
      const bubbleEl = bubbleWrapRef.current
      if (!bubbleEl) return

      setIsAnimating(true)
      gsap.killTweensOf(bubbleEl)
      const tiles = bubbleEl.querySelectorAll<HTMLElement>('[data-gsap-tile]')
      if (tiles.length > 0) gsap.killTweensOf(tiles)

      const finish = () => {
        setIsAnimating(false)
        onSyncRects()
      }

      if (activeAnim === 'gsap-flip' && originProxyRef.current) {
        const state = Flip.getState(originProxyRef.current)
        Flip.from(state, {
          targets: bubbleEl,
          duration: baseDur,
          ease: motionFeel === 'bouncy' ? 'back.out(1.25)' : 'power3.out',
          scale: true,
          onComplete: finish,
        })
        gsap.fromTo(bubbleEl, { opacity: 0.2 }, { opacity: 1, duration: baseDur * 0.65, ease: 'power2.out' })
        if (tiles.length > 0) {
          gsap.fromTo(
            tiles,
            { opacity: 0, y: 12, scale: 0.78 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: baseDur * 0.78,
              stagger: 0.016,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
            }
          )
        }
        return
      }

      if (activeAnim === 'gsap-elastic') {
        gsap.fromTo(
          bubbleEl,
          { opacity: 0, scaleX: 0.48, scaleY: 0.38, y: 32 },
          {
            opacity: 1,
            scaleX: 1,
            scaleY: 1,
            y: 0,
            duration: baseDur * 1.25,
            ease: 'elastic.out(1, 0.7)',
            clearProps: 'transform',
            onComplete: finish,
          }
        )
        if (tiles.length > 0) {
          gsap.fromTo(
            tiles,
            { opacity: 0, y: 12, scale: 0.85 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: baseDur * 0.8,
              stagger: { amount: 0.12, from: 'center' },
              ease: 'back.out(1.4)',
              clearProps: 'transform,opacity',
            }
          )
        }
        return
      }

      if (activeAnim === 'gsap-ribbon') {
        gsap.fromTo(
          bubbleEl,
          { opacity: 0, scaleX: 0.22, scaleY: 0.78, y: 20 },
          {
            opacity: 1,
            scaleX: 1,
            scaleY: 1,
            y: 0,
            duration: baseDur,
            ease: 'expo.out',
            clearProps: 'transform',
            onComplete: finish,
          }
        )
        if (tiles.length > 0) {
          gsap.fromTo(
            tiles,
            { opacity: 0, y: 8, scale: 0.86 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: baseDur * 0.7,
              stagger: { amount: 0.1, from: 'center' },
              ease: 'power3.out',
              clearProps: 'transform,opacity',
            }
          )
        }
        return
      }

      if (activeAnim === 'gsap-3d-flip') {
        gsap.fromTo(
          bubbleEl,
          { opacity: 0, y: 28, scale: 0.8, rotationX: 48, transformPerspective: 920 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            rotationX: 0,
            duration: baseDur * 1.05,
            ease: 'back.out(1.28)',
            clearProps: 'transform',
            onComplete: finish,
          }
        )
        if (tiles.length > 0) {
          gsap.fromTo(
            tiles,
            { opacity: 0, y: 14, scale: 0.82 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: baseDur * 0.75,
              stagger: 0.015,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
            }
          )
        }
        return
      }

      // gsap-snappy (and macos-fan grid fallback)
      gsap.fromTo(
        bubbleEl,
        { opacity: 0, y: 10, scale: 0.95 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.16,
          ease: 'power3.out',
          clearProps: 'transform',
          onComplete: finish,
        }
      )
    },
    { scope: bubbleWrapRef, dependencies: [group.id, activeAnim, isFanMode, motionFeel] }
  )

  // === Open-source Engine 2: genie-web (WebGL macOS Genie Mesh Warp with Pixel-Identical Direct-Blur Snapshot & 0ms Freeze Handoff) ===
  useEffect(() => {
    if (isFanMode || !isGenieMode) {
      setGenieBackdropFrozen(false)
      return
    }
    const bubbleEl = bubbleWrapRef.current
    if (!bubbleEl) return

    let cancelled = false
    let unfreezeTimer: number | null = null
    setIsAnimating(true)
    setGenieRevealed(false)
    setGenieBackdropFrozen(true)

    const captureDrawerFast = async (targetEl: HTMLElement): Promise<HTMLCanvasElement> => {
      const wrapRect = targetEl.getBoundingClientRect()
      const cardEl = drawerRef.current ?? targetEl
      const cardRect = cardEl.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(16, Math.round(wrapRect.width))
      const h = Math.max(16, Math.round(wrapRect.height))
      const cardW = Math.max(16, Math.round(cardRect.width))
      const cardH = Math.max(16, Math.round(cardRect.height))
      const radius = cornerStyle === 'pill' ? 28 : cornerStyle === 'sharp' ? 14 : 22

      const canvas = document.createElement('canvas')
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return canvas
      ctx.scale(dpr, dpr)

      // Always use the exact latest decoded live DXGI / wallpaper image + captureRect from LiquidGlassSurface's store
      const backdropInfo = getLatestDecodedBackdropInfo()
      const hasLiveImg = Boolean(backdropInfo.img && backdropInfo.img.complete && backdropInfo.img.naturalWidth > 0)
      const liveImg = hasLiveImg ? backdropInfo.img : cachedBackdropImg
      const capRect = hasLiveImg ? backdropInfo.captureRect : null

      // 1. Rounded liquid-glass panel body — 1:1 pixel-identical copy of LiquidGlassSurface's pre-blurred canvas!
      ctx.save()
      drawRoundedRectPath(ctx, 0, 0, cardW, cardH, radius)
      ctx.clip()

      const surfCanvas = cardEl.querySelector<HTMLCanvasElement>('canvas[data-lg-bg="1"]') as
        | (HTMLCanvasElement & { __repaint?: () => void })
        | null
      surfCanvas?.__repaint?.()
      let usedSurfaceCanvas = false
      if (surfCanvas && surfCanvas.dataset.painted === '1' && surfCanvas.width > 2 && surfCanvas.height > 2) {
        const bleedPx = Math.round((surfCanvas.width - cardW) / 2)
        if (bleedPx >= 0 && bleedPx < 200) {
          if (surfCanvas.dataset.blurred === '1') {
            // Direct-blur canvas already holds exact blur + saturation => 1:1 pixel copy, ZERO blur/color mismatch!
            ctx.drawImage(surfCanvas, -bleedPx, -bleedPx)
          } else {
            ctx.filter = `blur(${Math.max(0, Math.min(40, blurStrength))}px) saturate(${Math.max(80, Math.min(250, saturationBoost))}%)`
            ctx.drawImage(surfCanvas, -bleedPx, -bleedPx)
            ctx.filter = 'none'
          }
          usedSurfaceCanvas = true
        }
      }

      const capCovers =
        !(backdropMode === 'live' && capRect && capRect.width > 1 && capRect.height > 1) ||
        (wrapRect.left >= capRect!.x - 2 &&
          wrapRect.top >= capRect!.y - 2 &&
          wrapRect.right <= capRect!.x + capRect!.width + 2 &&
          wrapRect.bottom <= capRect!.y + capRect!.height + 2)
      if (!usedSurfaceCanvas && capCovers && liveImg && liveImg.complete && liveImg.naturalWidth > 0 && viewport) {
        const imgW = liveImg.naturalWidth
        const imgH = liveImg.naturalHeight
        const bleed = Math.max(16, blurStrength + 6)
        let scaleX: number
        let scaleY: number
        let sx: number
        let sy: number

        if (backdropMode === 'live' && capRect && capRect.width > 1 && capRect.height > 1) {
          scaleX = imgW / capRect.width
          scaleY = imgH / capRect.height
          sx = (wrapRect.left - bleed - capRect.x) * scaleX
          sy = (wrapRect.top - bleed - capRect.y) * scaleY
        } else {
          const refW = backdropMode === 'live' ? viewport.winWidth : viewport.screenWidth
          const refH = backdropMode === 'live' ? viewport.winHeight : viewport.screenHeight
          const absX = backdropMode === 'live' ? wrapRect.left : viewport.winLeft + wrapRect.left
          const absY = backdropMode === 'live' ? wrapRect.top : viewport.winTop + wrapRect.top
          scaleX = imgW / Math.max(1, refW)
          scaleY = imgH / Math.max(1, refH)
          sx = (absX - bleed) * scaleX
          sy = (absY - bleed) * scaleY
        }

        const sw = (cardW + bleed * 2) * scaleX
        const sh = (cardH + bleed * 2) * scaleY
        const csx = Math.max(0, Math.min(imgW - 1, sx))
        const csy = Math.max(0, Math.min(imgH - 1, sy))
        const csw = Math.max(1, Math.min(imgW - csx, sw - (csx - sx)))
        const csh = Math.max(1, Math.min(imgH - csy, sh - (csy - sy)))
        const dx = -bleed + (csx - sx) / Math.max(0.0001, scaleX)
        const dy = -bleed + (csy - sy) / Math.max(0.0001, scaleY)
        const dw = csw / Math.max(0.0001, scaleX)
        const dh = csh / Math.max(0.0001, scaleY)

        ctx.filter = `blur(${Math.max(0, Math.min(40, blurStrength))}px) saturate(${Math.max(80, Math.min(250, saturationBoost))}%)`
        if (csw > 1 && csh > 1) {
          ctx.drawImage(liveImg, csx, csy, csw, csh, dx, dy, dw, dh)
        }
        ctx.filter = 'none'
      }

      // Match LiquidGlassSurface direct-blur mode layers in exact order: light contrast -> tint -> ambient group wash
      if (isLight) {
        ctx.save()
        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)'
        ctx.fillRect(0, 0, cardW, cardH)
        ctx.globalCompositeOperation = 'overlay'
        ctx.fillStyle = '#000000'
        ctx.fillRect(0, 0, cardW, cardH)
        ctx.restore()
      }

      if (glassOpacity > 0.01) {
        const a = Math.max(0.01, Math.min(0.96, glassOpacity))
        if (material === 'frosted-acrylic' || material === 'mica-silk') {
          const g = ctx.createLinearGradient(0, 0, 0, cardH)
          if (material === 'frosted-acrylic') {
            g.addColorStop(0, isLight ? `rgba(248,250,252,${a})` : `rgba(30,33,40,${a})`)
            g.addColorStop(
              1,
              isLight
                ? `rgba(235,240,248,${Math.min(0.96, a * 1.04)})`
                : `rgba(19,21,26,${Math.min(0.96, a * 1.06)})`
            )
          } else {
            g.addColorStop(0, isLight ? `rgba(246,249,255,${a})` : `rgba(28,33,46,${a})`)
            g.addColorStop(
              1,
              isLight
                ? `rgba(236,241,252,${a * 0.95})`
                : `rgba(20,23,33,${Math.min(0.96, a * 1.04)})`
            )
          }
          ctx.fillStyle = g
        } else {
          ctx.fillStyle = isLight ? `rgba(255, 255, 255, ${a})` : `rgba(15, 23, 42, ${a})`
        }
        ctx.fillRect(0, 0, cardW, cardH)
      }

      // Match the exact top-left ambient group-color wash rendered inside GroupDrawer
      ctx.save()
      ctx.globalAlpha = 0.45
      const wash = ctx.createRadialGradient(cardW * 0.16, 0, 2, cardW * 0.16, 0, Math.max(120, cardW * 0.42))
      wash.addColorStop(0, groupPalette.glow)
      wash.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = wash
      ctx.fillRect(0, 0, cardW, 56)
      ctx.restore()

      // 2. Group header dot + title + count badge (read exact layout coordinates from DOM)
      const headingEl = cardEl.querySelector('h2')
      const headingRect = headingEl?.getBoundingClientRect()
      const headerMidY = headingRect ? headingRect.top - wrapRect.top + headingRect.height / 2 : 24

      ctx.fillStyle = groupPalette.dot
      ctx.beginPath()
      ctx.arc(25, headerMidY, 5, 0, Math.PI * 2)
      ctx.fill()

      ctx.font = '600 14px "Segoe UI Variable", "Microsoft YaHei UI", sans-serif'
      ctx.fillStyle = isLight ? 'rgba(30,41,59,0.95)' : 'rgba(255,255,255,0.95)'
      ctx.shadowColor = isLight ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.65)'
      ctx.shadowBlur = 4
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const titleX = headingRect ? headingRect.left - wrapRect.left : 36
      ctx.fillText(group.name, titleX, headerMidY, Math.max(80, cardW - 220))

      // Mirror visible pill/icon buttons & empty-state prompt at exact DOM rects so nothing pops in after arrival
      ctx.shadowBlur = 0
      const allBtns = cardEl.querySelectorAll<HTMLButtonElement>('button')
      allBtns.forEach((btn) => {
        if (btn.closest('[data-gsap-tile]')) return
        const br = btn.getBoundingClientRect()
        if (br.width < 8 || br.height < 8) return
        const bx = br.left - wrapRect.left
        const by = br.top - wrapRect.top
        if (by + br.height < 0 || by > cardH) return
        const cs = window.getComputedStyle(btn)
        const bg = cs.backgroundColor
        const borderCol = cs.borderColor
        const borderW = parseFloat(cs.borderTopWidth) || 0
        const brRadius = Math.min(br.width / 2, br.height / 2, parseFloat(cs.borderRadius) || 10)
        ctx.save()
        drawRoundedRectPath(ctx, bx, by, br.width, br.height, brRadius)
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
          ctx.fillStyle = bg
          ctx.fill()
        }
        if (borderW > 0.2 && borderCol && borderCol !== 'rgba(0, 0, 0, 0)') {
          ctx.strokeStyle = borderCol
          ctx.lineWidth = borderW
          if (cs.borderTopStyle === 'dashed') ctx.setLineDash([4, 3])
          ctx.stroke()
          ctx.setLineDash([])
        }
        const spanEl = btn.querySelector<HTMLElement>('span')
        const labelText = (spanEl?.textContent || btn.innerText || '').trim()
        if (labelText && br.width > 34) {
          const spanCs = spanEl ? window.getComputedStyle(spanEl) : cs
          ctx.font = `${spanCs.fontWeight || '500'} ${spanCs.fontSize || cs.fontSize || '11.5px'} "Segoe UI Variable", "Microsoft YaHei UI", sans-serif`
          ctx.fillStyle = spanCs.color || cs.color || (isLight ? 'rgba(30,41,59,0.9)' : 'rgba(255,255,255,0.9)')
          ctx.textBaseline = 'middle'
          const sr = spanEl?.getBoundingClientRect()
          if (sr && sr.width > 4 && sr.height > 4) {
            ctx.textAlign = 'left'
            ctx.fillText(labelText, sr.left - wrapRect.left, sr.top - wrapRect.top + sr.height / 2, sr.width + 6)
          } else {
            ctx.textAlign = 'center'
            ctx.fillText(labelText, bx + br.width / 2, by + br.height / 2, br.width - 8)
          }
        }
        ctx.restore()
      })

      // Mirror empty-state helper text if visible
      if (apps.length === 0 && !isLiveFolder) {
        const helperText = '直接拖入桌面的软件或文件夹，或快捷添加：'
        const hintEl = Array.from(cardEl.querySelectorAll<HTMLElement>('div')).find(
          (el) => el.childElementCount === 0 && el.textContent?.trim() === helperText
        )
        if (hintEl) {
          const hr = hintEl.getBoundingClientRect()
          if (hr.width > 10 && hr.height > 8) {
            ctx.save()
            ctx.font = '400 12px "Segoe UI Variable", "Microsoft YaHei UI", sans-serif'
            ctx.fillStyle = isLight ? 'rgba(71,85,105,0.92)' : 'rgba(255,255,255,0.62)'
            ctx.textAlign = 'left'
            ctx.textBaseline = 'middle'
            ctx.fillText(helperText, hr.left - wrapRect.left, hr.top - wrapRect.top + hr.height / 2)
            ctx.restore()
          }
        }
      }

      // 3. Draw every already-decoded app icon & label directly
      const tileEls = targetEl.querySelectorAll<HTMLElement>('[data-gsap-tile]')
      ctx.font = '500 11px "Segoe UI Variable", "Microsoft YaHei UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      tileEls.forEach((tile) => {
        const img = tile.querySelector('img')
        if (img && img.complete && img.naturalWidth > 0) {
          const ir = img.getBoundingClientRect()
          const rx = ir.left - wrapRect.left
          const ry = ir.top - wrapRect.top
          if (ry < cardH && ry + ir.height > 0) {
            ctx.shadowBlur = 0
            ctx.drawImage(img, rx, ry, ir.width, ir.height)
          }
        }
        const label = tile.querySelector('span')
        if (label && label.textContent) {
          const lr = label.getBoundingClientRect()
          const lx = lr.left - wrapRect.left + lr.width / 2
          const ly = lr.top - wrapRect.top
          if (ly < cardH - 6) {
            ctx.shadowBlur = 4
            ctx.fillStyle = isLight ? 'rgba(30,41,59,0.92)' : 'rgba(255,255,255,0.94)'
            ctx.fillText(label.textContent.slice(0, 10), lx, ly, 80)
          }
        }
      })
      ctx.restore()

      // 4. Dual luminous diagonal Fresnel border — exact match with LiquidGlassSurface direct-blur rim
      const specFactor = Math.max(0, Math.min(1.5, specularIntensity / 100))
      ctx.save()
      ctx.globalAlpha = Math.max(0.55, Math.min(1, 0.72 + specFactor * 0.25))
      drawRoundedRectPath(ctx, 0.75, 0.75, cardW - 1.5, cardH - 1.5, Math.max(1, radius - 0.5))
      const rimGrad = ctx.createLinearGradient(0, 0, cardW, cardH)
      rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.52)')
      rimGrad.addColorStop(0.4, 'rgba(255, 255, 255, 0.16)')
      rimGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.34)')
      rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.62)')
      ctx.strokeStyle = rimGrad
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.restore()

      // 5. Pointer triangle below card
      if (h > cardH + 2) {
        const px = Math.round(pointerLeft)
        ctx.fillStyle = pointerStyle.background
        ctx.beginPath()
        ctx.moveTo(px - 10, cardH)
        ctx.lineTo(px + 10, cardH)
        ctx.lineTo(px, cardH + 9.5)
        ctx.closePath()
        ctx.fill()
      }

      lastGenieSnapshotRef.current = canvas
      return canvas
    }

    const revealSynchronously = () => {
      // Remove .genie-hidden synchronously in the exact same frame genie-web releases its WebGL canvas (0ms gap, zero blink!)
      seamCanvasRef.current?.remove()
      seamCanvasRef.current = null
      bubbleWrapRef.current?.classList.remove('genie-hidden')
      setGenieRevealed(true)
      setIsAnimating(false)
      onSyncRects()
      // Keep the arrival frame frozen briefly so the eye sees a rock-solid freeze-frame, then seamlessly resume live video/desktop updates
      if (unfreezeTimer) window.clearTimeout(unfreezeTimer)
      unfreezeTimer = window.setTimeout(() => {
        unfreezeTimer = null
        if (!cancelled) setGenieBackdropFrozen(false)
      }, 90)
    }

    const raf = requestAnimationFrame(() => {
      if (cancelled || !bubbleWrapRef.current) return
      try {
        genieRef.current?.destroy()
        const genieDurMs = motionFeel === 'crisp' ? 300 : motionFeel === 'bouncy' ? 460 : 380
        const genie = createGenie({
          target: bubbleWrapRef.current,
          origin: originRect,
          open: false,
          duration: genieDurMs,
          direction: 'bottom',
          easing: 'easeOut',
          curve: 'inOut',
          columns: 14,
          rows: 28,
          zIndex: 45,
          snapshot: 'last',
          capture: captureDrawerFast,
        })
        genieRef.current = genie
        void genie
          .show()
          .then(() => {
            if (!cancelled) revealSynchronously()
          })
          .catch(() => {
            if (!cancelled) {
              bubbleWrapRef.current?.classList.remove('genie-hidden')
              if (bubbleWrapRef.current) {
                bubbleWrapRef.current.style.visibility = 'visible'
                gsap.fromTo(
                  bubbleWrapRef.current,
                  { opacity: 0, y: 24, scale: 0.78 },
                  { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power3.out' }
                )
              }
              revealSynchronously()
            }
          })
      } catch {
        bubbleWrapRef.current?.classList.remove('genie-hidden')
        if (bubbleWrapRef.current) {
          bubbleWrapRef.current.style.visibility = 'visible'
          gsap.fromTo(
            bubbleWrapRef.current,
            { opacity: 0, y: 24, scale: 0.78 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.22,
              ease: 'power3.out',
              onComplete: () => {
                if (!cancelled) revealSynchronously()
              },
            }
          )
        }
      }
    })

    return () => {
      cancelled = true
      if (unfreezeTimer) window.clearTimeout(unfreezeTimer)
      cancelAnimationFrame(raf)
      if (isPresent) {
        genieRef.current?.destroy()
        genieRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id, activeAnim, isFanMode, isGenieMode, motionFeel])

  // === Unified Open-source Exit (genie-web WebGL hide OR GSAP Flip / tween exit) ===
  useEffect(() => {
    if (isPresent || isFanMode) return
    const bubbleEl = bubbleWrapRef.current
    if (!bubbleEl) {
      safeToRemove?.()
      return
    }

    if (isGenieMode && genieRef.current) {
      // Immediately hide live DOM & kill liquid-glass-react's `transition: all 0.2s` in 0ms (zero ghost transparent box!)
      seamCanvasRef.current?.remove()
      seamCanvasRef.current = null
      setGenieRevealed(false)
      bubbleEl.classList.add('genie-hidden')

      const genie = genieRef.current
      genie.set({ origin: originRect })
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        genie.destroy()
        if (genieRef.current === genie) genieRef.current = null
        safeToRemove?.()
      }
      const guard = window.setTimeout(done, Math.round(baseDur * 1500) + 350)
      void genie
        .hide({ snapshot: 'fresh' })
        .catch(() => {})
        .finally(() => {
          window.clearTimeout(guard)
          done()
        })
      return
    }

    setIsAnimating(true)

    gsap.killTweensOf(bubbleEl)
    if (activeAnim === 'gsap-flip' && originProxyRef.current) {
      Flip.fit(bubbleEl, originProxyRef.current, {
        scale: true,
        duration: 0.16,
        ease: 'power3.in',
        onComplete: () => safeToRemove?.(),
      })
      gsap.to(bubbleEl, { opacity: 0, duration: 0.14, ease: 'power2.in' })
      return
    }

    const exitVars: gsap.TweenVars =
      activeAnim === 'gsap-ribbon'
        ? { opacity: 0, scaleX: 0.26, scaleY: 0.8, y: 16, duration: 0.14, ease: 'power2.in' }
        : activeAnim === 'gsap-3d-flip'
          ? { opacity: 0, y: 20, scale: 0.84, rotationX: 40, duration: 0.15, ease: 'power2.in' }
          : activeAnim === 'gsap-elastic'
            ? { opacity: 0, scaleX: 0.58, scaleY: 0.42, y: 24, duration: 0.14, ease: 'power2.in' }
            : { opacity: 0, y: 8, scale: 0.96, duration: 0.11, ease: 'power2.in' }

    gsap.to(bubbleEl, {
      ...exitVars,
      onComplete: () => safeToRemove?.(),
    })
  }, [isPresent, isFanMode, activeAnim, originRect, baseDur, safeToRemove])

  // Cleanup genie-web & seam overlay on unmount
  useEffect(() => {
    return () => {
      seamCanvasRef.current?.remove()
      seamCanvasRef.current = null
      genieRef.current?.destroy()
      genieRef.current = null
    }
  }, [])

  const bubbleAnims = DRAWER_ANIMATION_OPTIONS.filter((a) => a.category === 'bubble')
  const classicAnims = DRAWER_ANIMATION_OPTIONS.filter((a) => a.category === 'classic')

  // Shared Portal Popover ("+ 添加" OR "动效切换与重播")
  const portalPopover = createPortal(
    <>
      {activePopover?.kind === 'add' && (
        <div
          key="popover-add"
          ref={addMenuRef}
          style={{ left: activePopover.left, top: activePopover.top }}
          className={`fixed z-50 w-[188px] p-1.5 rounded-2xl shadow-2xl border ${
            isLight
              ? 'bg-white/96 border-slate-900/12 text-slate-800'
              : 'bg-slate-900/95 border-white/20 text-white/95'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setActivePopover(null)
              onPickFiles(group.id)
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
            }`}
          >
            <FilePlus2 className={`w-4 h-4 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />
            <span>添加程序 / 文件</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActivePopover(null)
              onPickFolder(group.id)
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
            }`}
          >
            <FolderOpen className={`w-4 h-4 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
            <span>添加文件夹</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActivePopover(null)
              onOpenScanImport(group.id)
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
              isLight ? 'hover:bg-slate-900/8' : 'hover:bg-white/12'
            }`}
          >
            <Sparkles className={`w-4 h-4 ${isLight ? 'text-violet-600' : 'text-violet-400'}`} />
            <span>扫描快捷方式导入</span>
          </button>
        </div>
      )}

      {activePopover?.kind === 'anim' && (
        <div
          key="popover-anim"
          ref={addMenuRef}
          style={{ left: activePopover.left, top: activePopover.top }}
          className={`fixed z-50 w-[276px] max-h-[440px] overflow-y-auto glass-scroll p-2 rounded-2xl shadow-2xl border ${
            isLight
              ? 'bg-white/96 border-slate-900/12 text-slate-800'
              : 'bg-slate-900/96 border-white/20 text-white/95'
          }`}
        >
          <div className="flex items-center justify-between px-2 pt-0.5 pb-1.5">
            <span className={`text-[11px] font-semibold ${isLight ? 'text-sky-700' : 'text-sky-300'}`}>
              开源动效引擎（GSAP / genie-web）
            </span>
            <button
              type="button"
              onClick={() => {
                setActivePopover(null)
                onSelectDrawerAnimation(activeAnim, true)
              }}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[10.5px] font-medium cursor-pointer transition-colors ${
                isLight
                  ? 'bg-sky-500/14 hover:bg-sky-500/24 text-sky-700'
                  : 'bg-sky-500/20 hover:bg-sky-500/32 text-sky-300'
              }`}
              title="立刻重播当前展开动画"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重播</span>
            </button>
          </div>

          <div className="space-y-0.5">
            {bubbleAnims.map((opt) => {
              const active = activeAnim === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActivePopover(null)
                    onSelectDrawerAnimation(opt.id, true)
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left cursor-pointer transition-colors ${
                    active
                      ? isLight
                        ? 'bg-sky-500/14 text-sky-800'
                        : 'bg-sky-500/24 text-sky-200'
                      : isLight
                        ? 'hover:bg-slate-900/6'
                        : 'hover:bg-white/10'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                      <span>{opt.name}</span>
                      {opt.badge && (
                        <span className="px-1 py-[0.5px] rounded-md text-[9.5px] font-bold bg-sky-500/20 text-sky-400">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    <div className={`text-[10px] truncate ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
                      {opt.desc}
                    </div>
                  </div>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-sky-500" />}
                </button>
              )
            })}
          </div>

          <div className={`my-1.5 h-[1px] mx-1.5 ${isLight ? 'bg-slate-900/8' : 'bg-white/10'}`} />

          <div className={`px-2 pb-1 text-[10.5px] font-semibold ${isLight ? 'text-slate-400' : 'text-white/45'}`}>
            特殊视图 / 极速展开（GSAP）
          </div>
          <div className="grid grid-cols-2 gap-1">
            {classicAnims.map((opt) => {
              const active = activeAnim === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActivePopover(null)
                    onSelectDrawerAnimation(opt.id, true)
                  }}
                  className={`px-2 py-1.5 rounded-xl text-[11.5px] font-medium text-center cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-500 text-white'
                      : isLight
                        ? 'bg-slate-900/5 hover:bg-slate-900/10 text-slate-700'
                        : 'bg-white/6 hover:bg-white/14 text-white/80'
                  }`}
                >
                  {opt.shortName}
                </button>
              )
            })}
          </div>

          <div className={`my-1.5 h-[1px] mx-1.5 ${isLight ? 'bg-slate-900/8' : 'bg-white/10'}`} />

          <div className={`px-2 pb-1 text-[10.5px] font-semibold ${isLight ? 'text-amber-700/85' : 'text-amber-300/85'}`}>
            文件夹图标动效（独立混搭）
          </div>
          <div className="grid grid-cols-2 gap-1">
            {FOLDER_ICON_ANIMATION_OPTIONS.map((opt) => {
              const active = folderIconAnimation === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onSelectFolderIconAnimation(opt.id)
                  }}
                  title={opt.desc}
                  className={`px-2 py-1.5 rounded-xl text-[11.5px] font-medium text-center cursor-pointer transition-colors ${
                    active
                      ? 'bg-amber-500 text-white shadow-xs'
                      : isLight
                        ? 'bg-slate-900/5 hover:bg-slate-900/10 text-slate-700'
                        : 'bg-white/6 hover:bg-white/14 text-white/80'
                  }`}
                >
                  {opt.shortName}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>,
    document.body
  )

  // === Curved Fan Mode (GSAP-powered FolderFanStack) ===
  if (isFanMode) {
    return (
      <div className="pointer-events-none flex justify-start w-full">
        <FolderFanStack
          group={group}
          apps={apps}
          anchorCenterX={anchorCenterX}
          resolvedMode={resolvedMode}
          motionFeel={motionFeel}
          drawerAnimation={activeAnim}
          drawerRef={drawerRef}
          animBtnRef={animBtnRef}
          isPresent={isPresent}
          safeToRemove={safeToRemove}
          onSyncRects={onSyncRects}
          onClose={onClose}
          onLaunchApp={onLaunchApp}
          onAppContextMenu={onAppContextMenu}
          onSwitchToGrid={() => setFanForceGrid(true)}
          onOpenAnimMenu={(btn) => openPopoverAtButton('anim', btn)}
          onDropFiles={onDropFiles}
        />
        {portalPopover}
      </div>
    )
  }

  return (
    <div className="w-full flex justify-start pointer-events-none">
      {/* Hidden Dock-icon origin proxy for exact GSAP Flip morphing */}
      <div
        ref={originProxyRef}
        data-flip-id="win-dock-folder-morph"
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: originRect.left,
          top: originRect.top,
          width: originRect.width,
          height: originRect.height,
          pointerEvents: 'none',
          opacity: 0,
        }}
      />

      <div
        ref={bubbleWrapRef}
        data-flip-id="win-dock-folder-morph"
        style={{
          marginLeft: drawerBounds.left,
          transformOrigin: `${pointerLeft}px bottom`,
          willChange: 'transform, opacity',
        }}
        className={`pointer-events-auto relative ${maxWidthClass} ${
          isGenieMode && !genieRevealed ? 'genie-hidden' : ''
        }`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            e.stopPropagation()
            setDragOver(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOver(false)
          }
        }}
        onDrop={(e) => {
          setDragOver(false)
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault()
            e.stopPropagation()
            onDropFiles(e.dataTransfer.files, group.id)
          }
        }}
      >
        <LiquidGlassSurface
          surfaceRef={drawerRef}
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
          elasticity={glassElasticity}
          roundedClass={roundedClass}
          layoutKey={`${layoutKey ?? ''}-${Math.round(drawerBounds.left)}-${group.id}`}
          disableSvgRefract={isAnimating || isGenieMode}
          directBlurCanvas={isGenieMode}
          freezeBackdrop={isGenieMode && genieBackdropFrozen}
          onBoundsChange={onSyncRects}
          className={dragOver ? 'ring-2 ring-sky-400 shadow-[0_0_32px_rgba(56,189,248,0.42)]' : ''}
          contentClassName="relative px-5 pt-3.5 pb-4"
        >
          {/* Subtle top ambient group-color wash */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 h-14 opacity-45 ${roundedClass}`}
            style={{
              background: `radial-gradient(60% 100% at 16% 0%, ${groupPalette.glow} 0%, transparent 100%)`,
            }}
          />

          {/* Top Header Row */}
          <div className="relative z-10 flex items-center justify-between mb-2.5 gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {editing ? (
                <div
                  ref={editWrapRef}
                  onBlur={(e) => {
                    if (!editWrapRef.current?.contains(e.relatedTarget as Node | null)) {
                      commitRename()
                    }
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    ref={inputRef}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename()
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setDraftName(group.name)
                        setEditing(false)
                      }
                    }}
                    className={`px-2.5 py-1 text-[13px] font-medium rounded-xl outline-none border ${
                      isLight
                        ? 'bg-white/85 text-slate-900 border-sky-400/80'
                        : 'bg-white/12 text-white border-sky-400/75'
                    }`}
                  />
                  <div className="flex items-center gap-1.5 ml-1">
                    {(Object.keys(GROUP_COLOR_MAP) as GroupColor[]).map((colorKey) => (
                      <button
                        key={colorKey}
                        type="button"
                        title={GROUP_COLOR_MAP[colorKey].label}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onChangeGroupColor(group.id, colorKey)}
                        className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                          (group.groupColor || 'amber') === colorKey
                            ? isLight
                              ? 'scale-125 ring-2 ring-slate-800/80'
                              : 'scale-125 ring-2 ring-white/95'
                            : 'opacity-70 hover:opacity-100 hover:scale-110'
                        }`}
                        style={{ backgroundColor: GROUP_COLOR_MAP[colorKey].dot }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={commitRename}
                    className="p-1.5 rounded-xl bg-sky-500/90 text-white hover:bg-sky-500 cursor-pointer"
                    title="保存名称"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div
                  onDoubleClick={() => setEditing(true)}
                  className="flex items-center gap-2 cursor-default min-w-0"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: groupPalette.dot,
                      boxShadow: `0 0 8px ${groupPalette.glow}`,
                    }}
                  />
                  <h2
                    className={`text-[14px] font-semibold tracking-wide truncate ${
                      isLight ? 'text-slate-800' : 'text-white/95'
                    }`}
                  >
                    {group.name}
                  </h2>
                  {isLiveFolder && (
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${
                        isLight
                          ? 'bg-emerald-500/15 text-emerald-700'
                          : 'bg-emerald-400/18 text-emerald-300'
                      }`}
                    >
                      实时目录
                    </span>
                  )}
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded-full shrink-0 ${
                      isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/60'
                    }`}
                  >
                    {isLiveFolder && typeof liveFolderTotal === 'number' && liveFolderTotal > apps.length
                      ? `${apps.length}/${liveFolderTotal}`
                      : apps.length}
                  </span>
                </div>
              )}
            </div>

            {/* Right Header Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              {apps.length >= 10 && !editing && (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] ${
                    isLight
                      ? 'bg-white/65 border-slate-900/10 text-slate-800'
                      : 'bg-white/8 border-white/14 text-white/90'
                  }`}
                >
                  <Search className={`w-3 h-3 shrink-0 ${isLight ? 'text-slate-400' : 'text-white/45'}`} />
                  <input
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="筛选..."
                    className="w-20 bg-transparent outline-none text-[11.5px] placeholder:opacity-55"
                  />
                  {filterText && (
                    <button
                      type="button"
                      onClick={() => setFilterText('')}
                      className="cursor-pointer opacity-60 hover:opacity-100"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {activeAnim === 'macos-fan' && apps.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFanForceGrid(false)}
                  title="切回 GSAP 弧形折扇视图"
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-amber-500/15 hover:bg-amber-500/24 text-amber-800'
                      : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200'
                  }`}
                >
                  <Fan className="w-3.5 h-3.5" />
                  <span>折扇</span>
                </button>
              )}

              <button
                ref={animBtnRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  openPopoverAtButton('anim', e.currentTarget)
                }}
                title="切换开源展开动效并立即重播对比"
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                  activePopover?.kind === 'anim'
                    ? 'bg-sky-500 text-white'
                    : isLight
                      ? 'bg-sky-500/12 hover:bg-sky-500/20 text-sky-700'
                      : 'bg-sky-500/18 hover:bg-sky-500/28 text-sky-200'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{animMeta.shortName}</span>
              </button>

              {isLiveFolder ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeFolderSort?.(
                        group.id,
                        (group.folderSort ?? 'modified') === 'modified' ? 'name' : 'modified'
                      )
                    }
                    title="切换目录排序（最新修改 / 按名称）"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                      isLight
                        ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                        : 'bg-white/10 hover:bg-white/18 text-white/85'
                    }`}
                  >
                    <ArrowDownWideNarrow className="w-3.5 h-3.5" />
                    <span>{(group.folderSort ?? 'modified') === 'modified' ? '最新' : '名称'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFolderInExplorer?.(group.path)}
                    title={`在资源管理器中打开：${group.path}`}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                      isLight
                        ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                        : 'bg-white/10 hover:bg-white/18 text-white/85'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>打开目录</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRefreshLiveFolder?.(group.id)}
                    title="刷新目录内容"
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                      isLight
                        ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-700'
                        : 'bg-white/10 hover:bg-white/20 text-white/85'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${liveFolderLoading ? 'animate-spin' : ''}`} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenScanImport(group.id)}
                  title="一键扫描桌面/开始菜单批量导入"
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                      : 'bg-white/10 hover:bg-white/18 text-white/85'
                  }`}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                  <span>扫描导入</span>
                </button>
              )}

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (editing ? commitRename() : setEditing(true))}
                title="编辑分组名称与颜色"
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  editing
                    ? 'bg-sky-500 text-white'
                    : isLight
                      ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-700'
                      : 'bg-white/10 hover:bg-white/20 text-white/85'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDeleteGroup(group.id)}
                    className="px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer"
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className={`px-2 py-1 rounded-full text-[11px] cursor-pointer ${
                      isLight ? 'bg-slate-900/8 text-slate-600' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title="删除此分组"
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-slate-900/8 hover:bg-rose-500/15 hover:text-rose-600 text-slate-600'
                      : 'bg-white/10 hover:bg-rose-500/25 hover:text-rose-300 text-white/75'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                title="收起分组"
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  isLight
                    ? 'bg-slate-900/8 hover:bg-slate-900/15 text-slate-600'
                    : 'bg-white/10 hover:bg-white/20 text-white/75'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Apps Grid */}
          <div className="relative z-10 overflow-hidden">
            <div className="w-full pt-1.5 max-h-[304px] overflow-y-auto glass-scroll pr-1">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext items={filteredApps.map((a) => a.id)} strategy={rectSortingStrategy}>
                  <div className="flex flex-wrap items-start gap-1.5">
                    {filteredApps.map((app) => (
                      <SortableAppTile
                        key={app.id}
                        app={app}
                        isLight={isLight}
                        accentGlow={groupPalette.glow}
                        onLaunch={onLaunchApp}
                        onContextMenu={(e, item) => onAppContextMenu(e, group.id, item)}
                      />
                    ))}

                    {!isLiveFolder && !filterText && (
                      <button
                        ref={addBtnRef}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openPopoverAtButton('add', e.currentTarget)
                        }}
                        className={`flex flex-col items-center justify-start w-[84px] px-1.5 py-2.5 rounded-2xl cursor-pointer transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:scale-105 active:scale-95 ${
                          isLight ? 'hover:bg-slate-900/6' : 'hover:bg-white/10'
                        }`}
                      >
                        <div
                          className={`w-[46px] h-[46px] mb-1.5 rounded-2xl border border-dashed flex items-center justify-center transition-colors ${
                            isLight
                              ? 'border-slate-500/45 bg-slate-900/5 text-slate-600'
                              : 'border-white/30 bg-white/6 text-white/75'
                          }`}
                        >
                          <Plus className="w-5 h-5" strokeWidth={2} />
                        </div>
                        <span
                          className={`text-[11.5px] ${
                            isLight ? 'text-slate-600 font-medium' : 'text-white/75'
                          }`}
                        >
                          添加
                        </span>
                      </button>
                    )}

                    {filterText && filteredApps.length === 0 && (
                      <div
                        className={`py-5 px-3 text-[12px] ${
                          isLight ? 'text-slate-500' : 'text-white/55'
                        }`}
                      >
                        未在「{group.name}」中找到匹配「{filterText}」的项目
                      </div>
                    )}

                    {apps.length === 0 && isLiveFolder && (
                      <div
                        className={`py-5 px-3 text-[12px] flex items-center gap-2 ${
                          isLight ? 'text-slate-600' : 'text-white/60'
                        }`}
                      >
                        {liveFolderLoading ? '正在读取本地目录内容...' : `目录「${group.path}」为空或暂无可见文件`}
                      </div>
                    )}

                    {apps.length === 0 && !isLiveFolder && (
                      <div className="self-center ml-2 flex flex-col gap-1.5">
                        <div
                          className={`text-[12px] ${
                            isLight ? 'text-slate-600' : 'text-white/60'
                          }`}
                        >
                          {activeAnim === 'macos-fan'
                            ? '先添加 3~8 个软件即可体验完整的 GSAP 弧形折扇飞出效果：'
                            : '直接拖入桌面的软件或文件夹，或快捷添加：'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPickFiles(group.id)}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
                              isLight
                                ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                                : 'bg-white/10 hover:bg-white/18 text-white/85'
                            }`}
                          >
                            <FilePlus2
                              className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-sky-400'}`}
                            />
                            <span>选程序/文件</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPickFolder(group.id)}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
                              isLight
                                ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                                : 'bg-white/10 hover:bg-white/18 text-white/85'
                            }`}
                          >
                            <FolderOpen
                              className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`}
                            />
                            <span>选文件夹</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenScanImport(group.id)}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors ${
                              isLight
                                ? 'bg-slate-900/8 hover:bg-slate-900/14 text-slate-700'
                                : 'bg-white/10 hover:bg-white/18 text-white/85'
                            }`}
                          >
                            <Sparkles
                              className={`w-3.5 h-3.5 ${isLight ? 'text-violet-600' : 'text-violet-400'}`}
                            />
                            <span>扫描快捷方式</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </SortableContext>
              </DndContext>
            </div>
          </div>

          {/* Drag-and-drop halo */}
          {dragOver && (
            <div
              className={`pointer-events-none absolute inset-0 z-30 ${roundedClass} bg-sky-500/20 flex items-center justify-center border-2 border-dashed border-sky-400/80`}
            >
              <div className="px-4 py-2 rounded-full bg-slate-950/82 text-white text-sm font-medium shadow-xl">
                松开鼠标，添加到「{group.name}」
              </div>
            </div>
          )}
        </LiquidGlassSurface>

        {/* Precision SVG downward pointer arrow (▼) */}
        <div
          style={{
            transform: `translate3d(${Math.round(pointerLeft - 10)}px, 0, 0)`,
            transition: isAnimating ? undefined : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none relative h-[10px] w-[20px] -mt-[0.5px]"
        >
          <svg width="20" height="10" viewBox="0 0 20 10" className="block overflow-visible">
            <polygon points="0,0 20,0 10,9.5" fill={pointerStyle.background} />
            <polyline
              points="0.8,0.2 10,9.2 19.2,0.2"
              fill="none"
              stroke={pointerStyle.edgeStroke}
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {portalPopover}
      </div>
    </div>
  )
}
