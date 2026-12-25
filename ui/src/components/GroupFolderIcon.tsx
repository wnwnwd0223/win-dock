import React from 'react'
import type { DockAppItem, GroupColor } from '../types/dock'

export const GROUP_COLOR_MAP: Record<
  GroupColor,
  { label: string; back: string; front: string; glow: string; dot: string }
> = {
  amber: {
    label: '琥珀金',
    back: 'linear-gradient(145deg, #f59e0b, #d97706)',
    front: 'linear-gradient(160deg, rgba(253,224,71,0.92) 0%, rgba(245,158,11,0.88) 65%, rgba(217,119,6,0.92) 100%)',
    glow: 'rgba(251, 191, 36, 0.55)',
    dot: '#f59e0b',
  },
  sky: {
    label: '晴空蓝',
    back: 'linear-gradient(145deg, #38bdf8, #0284c7)',
    front: 'linear-gradient(160deg, rgba(125,211,252,0.92) 0%, rgba(14,165,233,0.86) 65%, rgba(3,105,161,0.92) 100%)',
    glow: 'rgba(56, 189, 248, 0.55)',
    dot: '#38bdf8',
  },
  violet: {
    label: '星云紫',
    back: 'linear-gradient(145deg, #a78bfa, #7c3aed)',
    front: 'linear-gradient(160deg, rgba(216,180,254,0.92) 0%, rgba(139,92,246,0.86) 65%, rgba(109,40,217,0.92) 100%)',
    glow: 'rgba(167, 139, 250, 0.55)',
    dot: '#a78bfa',
  },
  emerald: {
    label: '翡翠绿',
    back: 'linear-gradient(145deg, #34d399, #059669)',
    front: 'linear-gradient(160deg, rgba(110,231,183,0.92) 0%, rgba(16,185,129,0.86) 65%, rgba(4,120,87,0.92) 100%)',
    glow: 'rgba(52, 211, 153, 0.55)',
    dot: '#34d399',
  },
  rose: {
    label: '玫瑰粉',
    back: 'linear-gradient(145deg, #fb7185, #e11d48)',
    front: 'linear-gradient(160deg, rgba(253,164,175,0.92) 0%, rgba(244,63,94,0.86) 65%, rgba(190,18,60,0.92) 100%)',
    glow: 'rgba(251, 113, 133, 0.55)',
    dot: '#fb7185',
  },
  silver: {
    label: '极光银',
    back: 'linear-gradient(145deg, #cbd5e1, #64748b)',
    front: 'linear-gradient(160deg, rgba(248,250,252,0.9) 0%, rgba(203,213,225,0.84) 65%, rgba(148,163,184,0.9) 100%)',
    glow: 'rgba(226, 232, 240, 0.45)',
    dot: '#cbd5e1',
  },
}

interface GroupFolderIconProps {
  color?: string
  childrenItems?: DockAppItem[]
  isOpen?: boolean
}

export const GroupFolderIcon: React.FC<GroupFolderIconProps> = React.memo(
  ({ color = 'amber', childrenItems = [], isOpen = false }) => {
    const palette =
      GROUP_COLOR_MAP[(color as GroupColor) in GROUP_COLOR_MAP ? (color as GroupColor) : 'amber']
    const previews = childrenItems.slice(0, 4)

    return (
      <div
        className="relative h-full w-full flex items-center justify-center"
        style={{ filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.34))' }}
      >
        {/* GPU opacity glow underlay when open (avoids re-rasterizing drop-shadow on toggle) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[6%] rounded-[24%] blur-md transition-opacity duration-200"
          style={{
            background: palette.glow,
            opacity: isOpen ? 0.85 : 0,
          }}
        />

        {/* Back folder tab */}
        <div
          className="absolute left-[8%] top-[10%] h-[28%] w-[44%] rounded-t-[24%] rounded-br-[12%]"
          style={{
            background: palette.back,
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.55)',
          }}
        />
        {/* Back plate */}
        <div
          className="absolute inset-x-[7%] top-[20%] bottom-[10%] rounded-[22%]"
          style={{
            background: palette.back,
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4)',
          }}
        />
        {/* Front translucent glass flap — GPU transform-only animation */}
        <div
          className="absolute inset-x-[7%] top-[26%] bottom-[10%] rounded-[22%] transition-transform duration-200 flex items-center justify-center overflow-hidden"
          style={{
            background: palette.front,
            boxShadow:
              'inset 0 1.5px 0 rgba(255,255,255,0.72), inset 0 -1px 0 rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.22)',
            transform: isOpen ? 'translateY(5%) perspective(120px) rotateX(-16deg)' : 'translateY(0)',
            transformOrigin: 'bottom center',
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[42%]"
            style={{
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 100%)',
            }}
          />

          {previews.length > 0 ? (
            <div className="relative z-10 grid grid-cols-2 gap-[3px] p-[14%] w-full h-full place-items-center">
              {previews.map((item) => (
                <div
                  key={item.id}
                  className="w-full h-full rounded-[22%] bg-black/18 flex items-center justify-center overflow-hidden p-[1px]"
                >
                  {item.iconUrl ? (
                    <img
                      src={item.iconUrl}
                      alt=""
                      draggable={false}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-[70%] h-[70%] rounded-xs bg-white/70" />
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="relative z-10 flex items-center justify-center opacity-75">
              <div className="w-[38%] h-[3px] rounded-full bg-white/80 shadow-xs" />
            </div>
          )}
        </div>
      </div>
    )
  }
)
