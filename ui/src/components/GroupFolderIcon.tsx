import React from 'react'
import type { DockAppItem, FolderIconAnimation, GroupColor } from '../types/dock'

export const GROUP_COLOR_MAP: Record<
  GroupColor,
  { label: string; back: string; front: string; glow: string; dot: string }
> = {
  amber: {
    label: '琥珀金',
    back: 'linear-gradient(145deg, #f59e0b, #d97706)',
    front:
      'linear-gradient(160deg, rgba(253,224,71,0.92) 0%, rgba(245,158,11,0.88) 65%, rgba(217,119,6,0.92) 100%)',
    glow: 'rgba(251, 191, 36, 0.55)',
    dot: '#f59e0b',
  },
  sky: {
    label: '晴空蓝',
    back: 'linear-gradient(145deg, #38bdf8, #0284c7)',
    front:
      'linear-gradient(160deg, rgba(125,211,252,0.92) 0%, rgba(14,165,233,0.86) 65%, rgba(3,105,161,0.92) 100%)',
    glow: 'rgba(56, 189, 248, 0.55)',
    dot: '#38bdf8',
  },
  violet: {
    label: '星云紫',
    back: 'linear-gradient(145deg, #a78bfa, #7c3aed)',
    front:
      'linear-gradient(160deg, rgba(216,180,254,0.92) 0%, rgba(139,92,246,0.86) 65%, rgba(109,40,217,0.92) 100%)',
    glow: 'rgba(167, 139, 250, 0.55)',
    dot: '#a78bfa',
  },
  emerald: {
    label: '翡翠绿',
    back: 'linear-gradient(145deg, #34d399, #059669)',
    front:
      'linear-gradient(160deg, rgba(110,231,183,0.92) 0%, rgba(16,185,129,0.86) 65%, rgba(4,120,87,0.92) 100%)',
    glow: 'rgba(52, 211, 153, 0.55)',
    dot: '#34d399',
  },
  rose: {
    label: '玫瑰粉',
    back: 'linear-gradient(145deg, #fb7185, #e11d48)',
    front:
      'linear-gradient(160deg, rgba(253,164,175,0.92) 0%, rgba(244,63,94,0.86) 65%, rgba(190,18,60,0.92) 100%)',
    glow: 'rgba(251, 113, 133, 0.55)',
    dot: '#fb7185',
  },
  silver: {
    label: '极光银',
    back: 'linear-gradient(145deg, #cbd5e1, #64748b)',
    front:
      'linear-gradient(160deg, rgba(248,250,252,0.9) 0%, rgba(203,213,225,0.84) 65%, rgba(148,163,184,0.9) 100%)',
    glow: 'rgba(226, 232, 240, 0.45)',
    dot: '#cbd5e1',
  },
}

interface GroupFolderIconProps {
  color?: string
  childrenItems?: DockAppItem[]
  isOpen?: boolean
  folderIconAnimation?: FolderIconAnimation
  isLiveFolder?: boolean
}

/**
 * Multi-layer 3D glass folder icon with its own independent animation style (freely combinable with any bubble animation):
 * - flap-3d: deep 3D front flap hinge + 3 fanned peek cards popping out of the folder mouth
 * - ios-shrink: subtle liquid-anchor recession + radiant ring so it feels like the icon morphed upward
 * - genie-beam: glowing upward funnel aura at the folder mouth
 * - minimal: calm static icon, relies purely on the bottom active indicator pill
 * Pure GPU transform/opacity transitions only (144Hz/240Hz zero-reflow).
 */
export const GroupFolderIcon: React.FC<GroupFolderIconProps> = React.memo(
  ({
    color = 'amber',
    childrenItems = [],
    isOpen = false,
    folderIconAnimation = 'flap-3d',
    isLiveFolder = false,
  }) => {
    const palette =
      GROUP_COLOR_MAP[(color as GroupColor) in GROUP_COLOR_MAP ? (color as GroupColor) : 'amber']
    const previews = childrenItems.slice(0, 4)

    const isFlap = folderIconAnimation === 'flap-3d'
    const isMorph = folderIconAnimation === 'ios-shrink'
    const isGenie = folderIconAnimation === 'genie-beam'
    const isMinimal = folderIconAnimation === 'minimal'

    // Front flap 3D hinge transform by independent folderIconAnimation
    const flapTransform =
      !isOpen || isMinimal
        ? 'translate3d(0, 0, 0) perspective(140px) rotateX(0deg)'
        : isFlap
          ? 'translate3d(0, 9%, 0) perspective(135px) rotateX(-44deg) scaleY(0.92)'
          : isGenie
            ? 'translate3d(0, 6%, 0) perspective(135px) rotateX(-28deg)'
            : 'translate3d(0, 2%, 0) perspective(140px) rotateX(-12deg) scale(0.96)'

    // 3 inner paper/app cards tucked inside the folder pocket
    const paperCards = [
      {
        key: 'left',
        item: previews[1],
        closed: 'translate3d(-4%, 6%, 0) rotate(-3deg) scale(0.86)',
        openFlap: 'translate3d(-26%, -42%, 0) rotate(-18deg) scale(0.96)',
        openSoft: 'translate3d(-12%, -20%, 0) rotate(-9deg) scale(0.88)',
        bg: 'rgba(241, 245, 249, 0.92)',
        delay: '35ms',
      },
      {
        key: 'right',
        item: previews[2],
        closed: 'translate3d(4%, 6%, 0) rotate(3deg) scale(0.86)',
        openFlap: 'translate3d(26%, -40%, 0) rotate(18deg) scale(0.96)',
        openSoft: 'translate3d(12%, -18%, 0) rotate(9deg) scale(0.88)',
        bg: 'rgba(248, 250, 252, 0.95)',
        delay: '55ms',
      },
      {
        key: 'center',
        item: previews[0],
        closed: 'translate3d(0, 4%, 0) rotate(0deg) scale(0.9)',
        openFlap: 'translate3d(0, -52%, 0) rotate(-2deg) scale(1.02)',
        openSoft: 'translate3d(0, -26%, 0) rotate(0deg) scale(0.92)',
        bg: 'rgba(255, 255, 255, 0.98)',
        delay: '15ms',
      },
    ]

    const getCardTransform = (c: (typeof paperCards)[number]) => {
      if (!isOpen || isMorph || isMinimal) return c.closed
      if (isFlap) return c.openFlap
      return c.openSoft
    }

    return (
      <div
        className="relative h-full w-full flex items-center justify-center"
        style={{
          filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.34))',
          transform: isOpen && isMorph ? 'scale(0.88)' : 'scale(1)',
          opacity: isOpen && isMorph ? 0.72 : 1,
          transition:
            'transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* GPU opacity glow underlay when open */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[4%] rounded-[26%] blur-md transition-opacity duration-200"
          style={{
            background: palette.glow,
            opacity: isOpen && !isMinimal ? (isGenie || isMorph ? 1 : 0.85) : 0,
          }}
        />

        {/* Upward genie light funnel beam on folder mouth */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-[34%] inset-x-[12%] h-[58%] rounded-t-full blur-[5px]"
          style={{
            background: `linear-gradient(180deg, transparent 0%, ${palette.glow} 100%)`,
            opacity: isOpen && isGenie ? 0.9 : 0,
            transform: isOpen && isGenie ? 'scaleY(1.15) scaleX(1.25)' : 'scaleY(0.2) scaleX(0.5)',
            transformOrigin: 'bottom center',
            transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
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
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4), inset 0 6px 10px rgba(0,0,0,0.16)',
          }}
        />

        {/* Inner fanned paper / mini app preview cards (pop out when folder opens!) */}
        <div className="pointer-events-none absolute inset-x-[15%] top-[23%] bottom-[22%] flex items-center justify-center">
          {paperCards.map((card) => (
            <div
              key={card.key}
              className="absolute inset-0 rounded-[22%] flex items-center justify-center overflow-hidden p-[10%]"
              style={{
                background: card.bg,
                boxShadow: '0 2px 5px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.9)',
                transform: getCardTransform(card),
                opacity: isOpen && !isMorph && !isMinimal ? 1 : 0.72,
                transformOrigin: 'bottom center',
                transition: `transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1) ${isOpen ? card.delay : '0ms'}, opacity 180ms ease`,
                willChange: 'transform',
              }}
            >
              {card.item?.iconUrl ? (
                <img
                  src={card.item.iconUrl}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-[70%] space-y-[2px] opacity-35">
                  <div className="h-[2px] w-full rounded-full bg-slate-500" />
                  <div className="h-[2px] w-[72%] rounded-full bg-slate-500" />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Front translucent glass flap — GPU 3D hinge animation */}
        <div
          className="absolute inset-x-[7%] top-[26%] bottom-[10%] rounded-[22%] flex items-center justify-center overflow-hidden"
          style={{
            background: palette.front,
            boxShadow: isOpen
              ? 'inset 0 2px 0 rgba(255,255,255,0.88), inset 0 -1px 0 rgba(0,0,0,0.22), 0 4px 10px rgba(0,0,0,0.28)'
              : 'inset 0 1.5px 0 rgba(255,255,255,0.72), inset 0 -1px 0 rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.22)',
            transform: flapTransform,
            transformOrigin: 'bottom center',
            transition: 'transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1)',
            willChange: 'transform',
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
            <div
              className="relative z-10 grid grid-cols-2 gap-[3px] p-[14%] w-full h-full place-items-center"
              style={{
                opacity: isOpen && (isFlap || isMorph) ? 0.45 : 1,
                transform: isOpen && isMorph ? 'scale(1.16)' : 'scale(1)',
                transition: 'opacity 200ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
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

          {/* Tiny crisp hard-drive/folder sync pill for live local directory stacks */}
          {isLiveFolder && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-[8%] bottom-[8%] z-20 w-[26%] h-[26%] rounded-full bg-white/92 shadow-[0_1px_4px_rgba(0,0,0,0.3)] flex items-center justify-center"
            >
              <div
                className="w-[56%] h-[56%] rounded-full"
                style={{ backgroundColor: palette.dot }}
              />
            </div>
          )}
        </div>
      </div>
    )
  }
)
