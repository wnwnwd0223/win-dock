import React, { useLayoutEffect, useState } from 'react'
import { motion } from 'motion/react'
import type { ResolvedColorMode } from '../types/dock'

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
  items: ContextMenuItem[]
  menuRef: React.RefObject<HTMLDivElement | null>
  onClose: () => void
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  resolvedMode,
  items,
  menuRef,
  onClose,
}) => {
  const isLight = resolvedMode === 'light'
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: Math.max(12, Math.min(window.innerWidth - 220, x)),
    top: Math.max(12, y - items.length * 34 - 16),
  })

  // Measure actual rendered height and smartly flip upward vs downward so it NEVER covers the clicked icon
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const w = rect.width || 208
    const h = rect.height || items.length * 34 + 16

    const left = Math.max(12, Math.min(window.innerWidth - w - 12, x))
    const canOpenUp = y - h - 8 >= 12
    const top = canOpenUp
      ? y - h - 8
      : Math.max(12, Math.min(window.innerHeight - h - 12, y + 8))

    setPos({ left, top })
  }, [x, y, items.length, menuRef])

  return (
    <motion.div
      ref={menuRef}
      initial={{ opacity: 0, scale: 0.92, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: 4 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      style={{ left: pos.left, top: pos.top }}
      className={`fixed z-50 w-52 p-1.5 rounded-2xl shadow-2xl backdrop-blur-2xl border ${
        isLight
          ? 'bg-white/94 border-white/90 text-slate-800'
          : 'bg-slate-900/92 border-white/20 text-white/95'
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
            className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer transition-colors ${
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
