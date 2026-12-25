import React from 'react'
import { motion } from 'motion/react'
import type { GlassTheme } from '../types/dock'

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
  theme: GlassTheme
  items: ContextMenuItem[]
  menuRef: React.RefObject<HTMLDivElement | null>
  onClose: () => void
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  theme,
  items,
  menuRef,
  onClose,
}) => {
  const isLight = theme === 'liquid-light'

  // Keep menu neatly inside viewport bounds
  const clampedX = Math.max(12, Math.min(window.innerWidth - 208, x))
  const estimatedH = items.length * 36 + 16
  const clampedY = Math.max(12, Math.min(window.innerHeight - estimatedH - 12, y - estimatedH))

  return (
    <motion.div
      ref={menuRef}
      initial={{ opacity: 0, scale: 0.92, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: 4 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      style={{ left: clampedX, top: clampedY }}
      className={`fixed z-50 w-48 p-1.5 rounded-2xl shadow-2xl backdrop-blur-2xl border ${
        isLight
          ? 'bg-white/88 border-white/85 text-slate-800'
          : 'bg-slate-900/88 border-white/20 text-white/95'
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
            {item.icon && <span className="w-4 h-4 flex items-center justify-center opacity-85">{item.icon}</span>}
            <span>{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </motion.div>
  )
}
