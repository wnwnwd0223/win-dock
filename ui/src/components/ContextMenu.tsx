import React, { useLayoutEffect, useState } from 'react'
import { motion } from 'motion/react'
import type { MotionFeel, ResolvedColorMode } from '../types/dock'
import { getMotionFeel } from '../theme/designTokens'

export interface ContextMenuItem {
  label: string
  icon?: React.ReactNode
  danger?: boolean
  dividerBefore?: boolean
  onClick: () => void
}

interface ContextMenuProps {
  x: number
  y: number
  resolvedMode: ResolvedColorMode
  motionFeel: MotionFeel
  items: ContextMenuItem[]
  menuRef: React.RefObject<HTMLDivElement | null>
  onSyncRects?: () => void
  onClose: () => void
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  resolvedMode,
  motionFeel,
  items,
  menuRef,
  onSyncRects,
  onClose,
}) => {
  const isLight = resolvedMode === 'light'
  const feel = getMotionFeel(motionFeel)

  const [layout, setLayout] = useState<{ left: number; top: number; origin: string }>({
    left: Math.max(12, Math.min(window.innerWidth - 220, x)),
    top: Math.max(12, y - items.length * 34 - 16),
    origin: 'left bottom',
  })

  // Measure transform-immune offsetWidth/offsetHeight so initial scale(0.9) never skews placement!
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const w = el.offsetWidth || 208
    const h = el.offsetHeight || items.length * 34 + 16

    const openRight = x + w + 12 <= window.innerWidth
    const left = openRight
      ? Math.max(12, x)
      : Math.max(12, Math.min(window.innerWidth - w - 12, x - w))

    const openUp = y - h - 8 >= 12
    const top = openUp
      ? y - h - 8
      : Math.max(12, Math.min(window.innerHeight - h - 12, y + 8))

    const origin = `${openRight ? 'left' : 'right'} ${openUp ? 'bottom' : 'top'}`
    setLayout({ left, top, origin })
    onSyncRects?.()
    const raf = requestAnimationFrame(() => onSyncRects?.())
    return () => cancelAnimationFrame(raf)
  }, [x, y, items.length, menuRef, onSyncRects])

  return (
    <motion.div
      ref={menuRef}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1, transition: { type: 'spring', ...feel.pointerSpring } }}
      exit={{ opacity: 0, scale: 0.93, transition: feel.fastExit }}
      style={{
        left: layout.left,
        top: layout.top,
        transformOrigin: layout.origin,
        willChange: 'transform, opacity',
      }}
      className={`fixed z-50 w-52 p-1.5 rounded-2xl shadow-2xl border ${
        isLight
          ? 'bg-white/96 border-slate-900/12 text-slate-800'
          : 'bg-slate-900/95 border-white/20 text-white/95'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, idx) => (
        <React.Fragment key={idx}>
          {item.dividerBefore && (
            <div
              className={`my-1 h-[1px] mx-2 ${isLight ? 'bg-slate-900/10' : 'bg-white/12'}`}
            />
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onClose()
              item.onClick()
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer transition-colors duration-100 ${
              item.danger
                ? isLight
                  ? 'text-rose-600 hover:bg-rose-500/12'
                  : 'text-rose-300 hover:bg-rose-500/20'
                : isLight
                  ? 'hover:bg-slate-900/8'
                  : 'hover:bg-white/12'
            }`}
          >
            {item.icon && (
              <span className="w-4 h-4 flex items-center justify-center opacity-85 shrink-0">
                {item.icon}
              </span>
            )}
            <span className="truncate">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </motion.div>
  )
}
