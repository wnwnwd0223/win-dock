import React, { useLayoutEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AppWindow, LayoutGrid, Plus, Wand2, X } from 'lucide-react'
import type {
  DockAppItem,
  DockEntry,
  DrawerAnimation,
  GroupColor,
  MotionFeel,
  ResolvedColorMode,
} from '../types/dock'
import { getDrawerAnimationMeta, getMotionFeel } from '../theme/designTokens'
import { GROUP_COLOR_MAP } from './GroupFolderIcon'

const MAX_FAN_ITEMS = 8

interface FolderFanStackProps {
  group: DockEntry
  apps: DockAppItem[]
  anchorCenterX: number
  resolvedMode: ResolvedColorMode
  motionFeel: MotionFeel
  drawerAnimation: DrawerAnimation
  drawerRef: React.RefObject<HTMLDivElement | null>
  animBtnRef: React.RefObject<HTMLButtonElement | null>
  onSyncRects: () => void
  onClose: () => void
  onLaunchApp: (app: DockAppItem) => void
  onAppContextMenu: (e: React.MouseEvent, groupId: string, app: DockAppItem) => void
  onSwitchToGrid: () => void
  onOpenAnimMenu: (btn: HTMLElement) => void
  onDropFiles: (files: FileList, groupId: string) => void
}

/**
 * Classic macOS Stacks Curved Fan (inspired by dragosol/dock-stacks, bibstha/dock-stacks & MultiScreenDock):
 * - Items fan out along a gentle parabolic arc directly above the clicked folder
 * - Auto edge-awareness: curves left when near right screen edge so glass label pills never clip
 * - Untransformed outer wrapper bound to `drawerRef` guarantees 100% WPF interactive hit-test coverage
 */
export const FolderFanStack: React.FC<FolderFanStackProps> = ({
  group,
  apps,
  anchorCenterX,
  resolvedMode,
  motionFeel,
  drawerAnimation,
  drawerRef,
  animBtnRef,
  onSyncRects,
  onClose,
  onLaunchApp,
  onAppContextMenu,
  onSwitchToGrid,
  onOpenAnimMenu,
  onDropFiles,
}) => {
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(motionFeel)
  const animMeta = getDrawerAnimationMeta(drawerAnimation)
  const palette =
    GROUP_COLOR_MAP[
      (group.groupColor as GroupColor) in GROUP_COLOR_MAP
        ? (group.groupColor as GroupColor)
        : 'amber'
    ]

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [vpSize, setVpSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }))

  useLayoutEffect(() => {
    const onResize = () => setVpSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const visibleApps = apps.slice(0, MAX_FAN_ITEMS)
  const overflowCount = Math.max(0, apps.length - MAX_FAN_ITEMS)
  const totalSlots = visibleApps.length + (overflowCount > 0 ? 1 : 0)

  const vw = vpSize.w
  const vh = vpSize.h

  // Auto-mirror arc direction near the right edge of screen so labels always stay on-screen
  const leanLeft = anchorCenterX > vw * 0.62
  const dir = leanLeft ? -1 : 1

  // Adaptive vertical spacing so tall stacks never collide with top of viewport
  const maxAvailableH = Math.max(240, vh - 190)
  const controlBarH = 44
  const stepY = Math.min(58, Math.max(44, Math.floor((maxAvailableH - controlBarH - 36) / Math.max(totalSlots, 1))))

  const maxIdx = Math.max(0, totalSlots - 1)
  const maxArcSwing = Math.round(maxIdx * maxIdx * 2.4 + maxIdx * 4.2)

  // Bounding box tightly wraps the arc, icons, glass label pills, and bottom control bar
  const iconColW = 54
  const labelMaxW = 168
  const sidePad = 20
  const boxW = Math.min(vw - 24, Math.max(276, iconColW + labelMaxW + maxArcSwing + sidePad * 2))
  const boxH = Math.round(controlBarH + totalSlots * stepY + 34)

  // Position box so the base icon column sits cleanly over anchorCenterX
  const desiredLeft = leanLeft
    ? anchorCenterX - (boxW - sidePad - iconColW / 2)
    : anchorCenterX - (sidePad + iconColW / 2)
  const boxLeft = Math.max(12, Math.min(vw - boxW - 12, Math.round(desiredLeft)))
  const baseAnchorX = Math.max(
    sidePad + iconColW / 2,
    Math.min(boxW - sidePad - iconColW / 2, anchorCenterX - boxLeft)
  )

  useLayoutEffect(() => {
    onSyncRects()
    const raf = requestAnimationFrame(onSyncRects)
    return () => cancelAnimationFrame(raf)
  }, [onSyncRects, boxW, boxH, boxLeft, totalSlots])

  const getSlotGeometry = (i: number) => {
    const arcX = dir * (i * i * 2.4 + i * 4.2)
    const bottomY = controlBarH + 16 + i * stepY
    const rotate = dir * (i * 2.1)
    return { arcX, bottomY, rotate }
  }

  return (
    <div
      ref={drawerRef}
      style={{
        width: boxW,
        height: boxH,
        marginLeft: boxLeft,
      }}
      className="pointer-events-auto relative select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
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
      {/* Fanned items curving upward from the folder anchor */}
      {visibleApps.map((app, i) => {
        const { arcX, bottomY, rotate } = getSlotGeometry(i)
        const isHovered = hoveredIdx === i
        const enterDelay = Math.min(i * 0.024, 0.2)
        const exitDelay = Math.min((totalSlots - 1 - i) * 0.014, 0.1)

        return (
          <motion.div
            key={app.id}
            initial={{
              opacity: 0,
              x: 0,
              y: bottomY - 12,
              scale: 0.28,
              rotate: 0,
            }}
            animate={{
              opacity: 1,
              x: arcX,
              y: 0,
              scale: 1,
              rotate,
              transition: {
                type: 'spring',
                ...feel.spring,
                delay: enterDelay,
              },
            }}
            exit={{
              opacity: 0,
              x: 0,
              y: bottomY - 16,
              scale: 0.24,
              rotate: 0,
              transition: {
                duration: 0.14,
                delay: exitDelay,
                ease: [0.32, 0.72, 0, 1],
              },
            }}
            style={{
              position: 'absolute',
              bottom: bottomY,
              left: leanLeft ? undefined : baseAnchorX - 25,
              right: leanLeft ? boxW - baseAnchorX - 25 : undefined,
              transformOrigin: leanLeft ? 'right center' : 'left center',
              zIndex: isHovered ? 30 : 10 + i,
              willChange: 'transform, opacity',
            }}
          >
            {/* Inner button handles hover/tap with ALWAYS delay: 0 for zero-latency 144Hz response */}
            <motion.button
              type="button"
              whileHover={{
                x: dir * 9,
                scale: 1.07,
                rotate: -rotate * 0.55,
                transition: { type: 'spring', ...feel.spring, delay: 0 },
              }}
              whileTap={{ scale: 0.93, transition: { delay: 0 } }}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx((prev) => (prev === i ? null : prev))}
              onClick={(e) => {
                e.stopPropagation()
                onLaunchApp(app)
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onAppContextMenu(e, group.id, app)
              }}
              title={`${app.name}\n${app.path}`}
              style={{ willChange: 'transform' }}
              className={`group flex items-center gap-2.5 cursor-pointer focus:outline-none ${
                leanLeft ? 'flex-row-reverse' : 'flex-row'
              }`}
            >
              {/* Glass squircle icon badge */}
              <div
                className={`relative w-[48px] h-[48px] shrink-0 rounded-[15px] flex items-center justify-center p-1.5 border transition-shadow duration-150 ${
                  isLight
                    ? 'bg-white/82 border-white/95 shadow-[0_8px_20px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.98)]'
                    : 'bg-slate-900/72 border-white/22 shadow-[0_10px_24px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.34)]'
                }`}
                style={{
                  boxShadow: isHovered
                    ? isLight
                      ? `0 10px 24px rgba(15,23,42,0.22), 0 0 0 1.5px ${palette.dot}, inset 0 1px 0 rgba(255,255,255,1)`
                      : `0 12px 28px rgba(0,0,0,0.52), 0 0 16px ${palette.glow}, inset 0 1px 0 rgba(255,255,255,0.55)`
                    : undefined,
                }}
              >
                {app.iconUrl ? (
                  <img
                    src={app.iconUrl}
                    alt={app.name}
                    draggable={false}
                    className="w-full h-full object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.3)]"
                  />
                ) : (
                  <AppWindow className={`w-6 h-6 ${isLight ? 'text-slate-700' : 'text-white/85'}`} />
                )}
              </div>

              {/* Floating liquid-glass name pill (inspired by macOS Stacks) */}
              <span
                className={`max-w-[162px] truncate px-3 py-1.5 rounded-full text-[12px] font-medium border backdrop-blur-md transition-colors duration-150 ${
                  isLight
                    ? isHovered
                      ? 'bg-white/96 border-sky-400/70 text-slate-900 shadow-[0_6px_16px_rgba(15,23,42,0.16)]'
                      : 'bg-white/84 border-white/90 text-slate-800 shadow-[0_4px_12px_rgba(15,23,42,0.12)]'
                    : isHovered
                      ? 'bg-slate-900/92 border-white/40 text-white shadow-[0_8px_20px_rgba(0,0,0,0.45)]'
                      : 'bg-slate-950/76 border-white/18 text-white/90 shadow-[0_5px_14px_rgba(0,0,0,0.35)]'
                }`}
              >
                {app.name}
              </span>
            </motion.button>
          </motion.div>
        )
      })}

      {/* Overflow pill at top of arc when folder has > 8 apps */}
      {overflowCount > 0 && (() => {
        const idx = visibleApps.length
        const { arcX, bottomY, rotate } = getSlotGeometry(idx)
        return (
          <motion.button
            key="fan-overflow-more"
            type="button"
            initial={{ opacity: 0, x: 0, y: bottomY - 12, scale: 0.3 }}
            animate={{
              opacity: 1,
              x: arcX,
              y: 0,
              scale: 1,
              rotate,
              transition: { type: 'spring', ...feel.spring, delay: idx * 0.024 },
            }}
            exit={{
              opacity: 0,
              x: 0,
              y: bottomY - 16,
              scale: 0.25,
              transition: { duration: 0.13, ease: [0.32, 0.72, 0, 1] },
            }}
            whileHover={{ scale: 1.07, x: arcX + dir * 7 }}
            whileTap={{ scale: 0.94 }}
            onClick={(e) => {
              e.stopPropagation()
              onSwitchToGrid()
            }}
            style={{
              position: 'absolute',
              bottom: bottomY,
              left: leanLeft ? undefined : baseAnchorX - 25,
              right: leanLeft ? boxW - baseAnchorX - 25 : undefined,
              zIndex: 25,
              willChange: 'transform, opacity',
            }}
            className={`flex items-center gap-2 cursor-pointer focus:outline-none ${
              leanLeft ? 'flex-row-reverse' : 'flex-row'
            }`}
          >
            <div
              className={`w-[44px] h-[44px] rounded-[14px] flex items-center justify-center border font-semibold text-[12px] ${
                isLight
                  ? 'bg-sky-500/18 border-sky-500/45 text-sky-700 shadow-md'
                  : 'bg-sky-500/24 border-sky-400/45 text-sky-200 shadow-lg'
              }`}
            >
              +{overflowCount}
            </div>
            <span
              className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium border backdrop-blur-md ${
                isLight
                  ? 'bg-white/88 border-white/95 text-slate-700 shadow-md'
                  : 'bg-slate-900/84 border-white/22 text-white/90 shadow-lg'
              }`}
            >
              展开全部 ({apps.length})
            </span>
          </motion.button>
        )
      })()}

      {/* Compact Liquid-Glass Mini Control Bar at base of Fan (Switch Grid / Switch Animation / Close) */}
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.86 }}
        animate={{
          opacity: 1,
          y: 0,
          scale: 1,
          transition: { type: 'spring', ...feel.pointerSpring },
        }}
        exit={{ opacity: 0, y: 8, scale: 0.9, transition: feel.fastExit }}
        style={{
          position: 'absolute',
          bottom: 2,
          left: Math.max(4, Math.min(boxW - 252, baseAnchorX - 124)),
          willChange: 'transform, opacity',
        }}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border backdrop-blur-md shadow-xl ${
          isLight
            ? 'bg-white/88 border-white/95 text-slate-800 shadow-[0_8px_24px_rgba(15,23,42,0.16)]'
            : 'bg-slate-950/82 border-white/22 text-white/92 shadow-[0_10px_28px_rgba(0,0,0,0.48)]'
        }`}
      >
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: palette.dot, boxShadow: `0 0 8px ${palette.glow}` }}
        />
        <span className="text-[12px] font-semibold max-w-[74px] truncate">{group.name}</span>

        <span className={`h-3.5 w-[1px] mx-0.5 ${isLight ? 'bg-slate-900/12' : 'bg-white/15'}`} />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSwitchToGrid()
          }}
          title="切换为网格抽屉（可拖拽排序、改名、添加）"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
            isLight
              ? 'bg-slate-900/7 hover:bg-slate-900/14 text-slate-700'
              : 'bg-white/10 hover:bg-white/20 text-white/88'
          }`}
        >
          <LayoutGrid className="w-3 h-3" />
          <span>网格</span>
        </button>

        <button
          ref={animBtnRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onOpenAnimMenu(e.currentTarget)
          }}
          title="切换展开动效对比"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
            isLight
              ? 'bg-sky-500/14 hover:bg-sky-500/24 text-sky-700'
              : 'bg-sky-500/22 hover:bg-sky-500/34 text-sky-200'
          }`}
        >
          <Wand2 className="w-3 h-3" />
          <span>{animMeta.shortName}</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
          title="收起折扇"
          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
            isLight
              ? 'hover:bg-slate-900/12 text-slate-600'
              : 'hover:bg-white/18 text-white/75'
          }`}
        >
          <X className="w-3 h-3" />
        </button>
      </motion.div>

      {/* Drag-over highlight halo */}
      <AnimatePresence>
        {dragOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 z-40 rounded-3xl bg-sky-500/16 border-2 border-dashed border-sky-400/80 flex items-center justify-center"
          >
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-950/82 text-white text-[12px] font-medium shadow-xl">
              <Plus className="w-3.5 h-3.5 text-sky-400" />
              <span>松开添加到「{group.name}」</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
