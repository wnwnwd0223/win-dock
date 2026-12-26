import React from 'react'
import type { FolderIconAnimation, GroupColor, PerformanceTier } from '../types/dock'

type PaletteEntry = { label: string; back: string; front: string; glow: string; dot: string }

const mkPalette = (label: string, b1: string, b2: string, f1: string, f2: string, f3: string, glow: string): PaletteEntry => ({
  label,
  back: `linear-gradient(145deg, ${b1}, ${b2})`,
  front: `linear-gradient(160deg, ${f1} 0%, ${f2} 65%, ${f3} 100%)`,
  glow,
  dot: b1,
})

export const GROUP_COLOR_MAP: Record<GroupColor, PaletteEntry> = {
  amber: mkPalette('琥珀金', '#f59e0b', '#d97706', 'rgba(253,224,71,0.92)', 'rgba(245,158,11,0.88)', 'rgba(217,119,6,0.92)', 'rgba(251, 191, 36, 0.55)'),
  sky: mkPalette('晴空蓝', '#38bdf8', '#0284c7', 'rgba(125,211,252,0.92)', 'rgba(14,165,233,0.86)', 'rgba(3,105,161,0.92)', 'rgba(56, 189, 248, 0.55)'),
  violet: mkPalette('星云紫', '#a78bfa', '#7c3aed', 'rgba(216,180,254,0.92)', 'rgba(139,92,246,0.86)', 'rgba(109,40,217,0.92)', 'rgba(167, 139, 250, 0.55)'),
  emerald: mkPalette('翡翠绿', '#34d399', '#059669', 'rgba(110,231,183,0.92)', 'rgba(16,185,129,0.86)', 'rgba(4,120,87,0.92)', 'rgba(52, 211, 153, 0.55)'),
  rose: mkPalette('玫瑰粉', '#fb7185', '#e11d48', 'rgba(253,164,175,0.92)', 'rgba(244,63,94,0.86)', 'rgba(190,18,60,0.92)', 'rgba(251, 113, 133, 0.55)'),
  silver: mkPalette('极光银', '#cbd5e1', '#64748b', 'rgba(248,250,252,0.9)', 'rgba(203,213,225,0.84)', 'rgba(148,163,184,0.9)', 'rgba(226, 232, 240, 0.45)'),
}

const PAPER_CARDS = [
  { key: 'left', closed: 'translate3d(-4%,6%,0) rotate(-3deg) scale(0.86)', openFlap: 'translate3d(-26%,-42%,0) rotate(-18deg) scale(0.96)', openSoft: 'translate3d(-12%,-20%,0) rotate(-9deg) scale(0.88)', bg: 'rgba(241,245,249,0.92)', delay: '35ms' },
  { key: 'right', closed: 'translate3d(4%,6%,0) rotate(3deg) scale(0.86)', openFlap: 'translate3d(26%,-40%,0) rotate(18deg) scale(0.96)', openSoft: 'translate3d(12%,-18%,0) rotate(9deg) scale(0.88)', bg: 'rgba(248,250,252,0.95)', delay: '55ms' },
  { key: 'center', closed: 'translate3d(0,4%,0) rotate(0deg) scale(0.9)', openFlap: 'translate3d(0,-52%,0) rotate(-2deg) scale(1.02)', openSoft: 'translate3d(0,-26%,0) rotate(0deg) scale(0.92)', bg: 'rgba(255,255,255,0.98)', delay: '15ms' },
]

interface GroupFolderIconProps {
  color?: string
  isOpen?: boolean
  folderIconAnimation?: FolderIconAnimation
  isLiveFolder?: boolean
  performanceTier?: PerformanceTier
}

export const GroupFolderIcon: React.FC<GroupFolderIconProps> = React.memo(
  ({ color = 'amber', isOpen = false, folderIconAnimation = 'flap-3d', isLiveFolder = false, performanceTier = 'normal' }) => {
    const palette = GROUP_COLOR_MAP[(color as GroupColor) in GROUP_COLOR_MAP ? (color as GroupColor) : 'amber']
    const effectiveAnim: FolderIconAnimation = performanceTier !== 'normal' ? 'minimal' : folderIconAnimation
    const isFlap = effectiveAnim === 'flap-3d'
    const isMorph = effectiveAnim === 'ios-shrink'
    const isGenie = effectiveAnim === 'genie-beam'
    const isMinimal = effectiveAnim === 'minimal'

    const flapTransform =
      !isOpen || isMinimal ? 'translate3d(0,0,0) perspective(140px) rotateX(0deg)'
      : isFlap ? 'translate3d(0,9%,0) perspective(135px) rotateX(-44deg) scaleY(0.92)'
      : isGenie ? 'translate3d(0,6%,0) perspective(135px) rotateX(-28deg)'
      : 'translate3d(0,2%,0) perspective(140px) rotateX(-12deg) scale(0.96)'

    return (
      <div
        className="relative h-full w-full flex items-center justify-center"
        style={{
          filter: performanceTier === 'minimal' ? undefined : 'drop-shadow(0 4px 8px rgba(0,0,0,0.34))',
          transform: isOpen && isMorph ? 'scale(0.88)' : 'scale(1)',
          opacity: isOpen && isMorph ? 0.72 : 1,
          transition: isMinimal ? undefined : 'transform 260ms cubic-bezier(0.34,1.56,0.64,1), opacity 200ms cubic-bezier(0.22,1,0.36,1)',
        }}
      >
        {!isMinimal && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[4%] rounded-[26%] blur-md transition-opacity duration-200"
              style={{ background: palette.glow, opacity: isOpen ? (isGenie || isMorph ? 1 : 0.85) : 0 }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-[34%] inset-x-[12%] h-[58%] rounded-t-full blur-[5px]"
              style={{
                background: `linear-gradient(180deg, transparent 0%, ${palette.glow} 100%)`,
                opacity: isOpen && isGenie ? 0.9 : 0,
                transform: isOpen && isGenie ? 'scaleY(1.15) scaleX(1.25)' : 'scaleY(0.2) scaleX(0.5)',
                transformOrigin: 'bottom center',
                transition: 'transform 260ms cubic-bezier(0.22,1,0.36,1), opacity 200ms ease',
              }}
            />
          </>
        )}

        <div className="absolute left-[8%] top-[10%] h-[28%] w-[44%] rounded-t-[24%] rounded-br-[12%]" style={{ background: palette.back, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.55)' }} />
        <div className="absolute inset-x-[7%] top-[20%] bottom-[10%] rounded-[22%]" style={{ background: palette.back, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4), inset 0 6px 10px rgba(0,0,0,0.16)' }} />

        <div className="pointer-events-none absolute inset-x-[15%] top-[23%] bottom-[22%] flex items-center justify-center">
          {PAPER_CARDS.map((card) => (
            <div
              key={card.key}
              className="absolute inset-0 rounded-[22%] flex items-center justify-center overflow-hidden p-[10%]"
              style={{
                background: card.bg,
                boxShadow: '0 2px 5px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.9)',
                transform: !isOpen || isMorph || isMinimal ? card.closed : isFlap ? card.openFlap : card.openSoft,
                opacity: isOpen && !isMorph && !isMinimal ? 1 : 0.72,
                transformOrigin: 'bottom center',
                transition: isMinimal ? undefined : `transform 320ms cubic-bezier(0.34,1.56,0.64,1) ${isOpen ? card.delay : '0ms'}, opacity 180ms ease`,
                willChange: isMinimal ? undefined : 'transform',
              }}
            >
              <div className="w-[70%] space-y-[2px] opacity-35">
                <div className="h-[2px] w-full rounded-full bg-slate-500" />
                <div className="h-[2px] w-[72%] rounded-full bg-slate-500" />
              </div>
            </div>
          ))}
        </div>

        <div
          className="absolute inset-x-[7%] top-[26%] bottom-[10%] rounded-[22%] flex items-center justify-center overflow-hidden"
          style={{
            background: palette.front,
            boxShadow: isOpen
              ? 'inset 0 2px 0 rgba(255,255,255,0.88), inset 0 -1px 0 rgba(0,0,0,0.22), 0 4px 10px rgba(0,0,0,0.28)'
              : 'inset 0 1.5px 0 rgba(255,255,255,0.72), inset 0 -1px 0 rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.22)',
            transform: flapTransform,
            transformOrigin: 'bottom center',
            transition: isMinimal ? undefined : 'transform 300ms cubic-bezier(0.34,1.56,0.64,1)',
            willChange: isMinimal ? undefined : 'transform',
          }}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[42%]" style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 100%)' }} />
          <div className="relative z-10 flex items-center justify-center opacity-75">
            <div className="w-[38%] h-[3px] rounded-full bg-white/80 shadow-xs" />
          </div>
          {isLiveFolder && (
            <div aria-hidden="true" className="pointer-events-none absolute right-[8%] bottom-[8%] z-20 w-[26%] h-[26%] rounded-full bg-white/92 shadow-[0_1px_4px_rgba(0,0,0,0.3)] flex items-center justify-center">
              <div className="w-[56%] h-[56%] rounded-full" style={{ backgroundColor: palette.dot }} />
            </div>
          )}
        </div>
      </div>
    )
  }
)
