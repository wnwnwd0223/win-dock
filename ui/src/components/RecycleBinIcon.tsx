import React from 'react'

interface RecycleBinIconProps {
  itemCount: number
  isLight: boolean
  isDragOver?: boolean
}

/**
 * 3D Liquid-Glass Recycle Bin icon inspired by macOS & Muelle Dock:
 * - Translucent glass mesh basket with specular rim
 * - Shows crumpled paper sheets peeking inside when non-empty
 * - Opens slightly & glows rose/sky when dragging files over it
 */
export const RecycleBinIcon: React.FC<RecycleBinIconProps> = React.memo(
  ({ itemCount, isLight, isDragOver = false }) => {
    const hasItems = itemCount > 0

    return (
      <div
        className="relative w-full h-full flex items-center justify-center"
        style={{
          filter: isDragOver
            ? 'drop-shadow(0 0 10px rgba(244,63,94,0.65))'
            : 'drop-shadow(0 4px 8px rgba(0,0,0,0.34))',
          transform: isDragOver ? 'scale(1.12) translateY(-2px)' : 'scale(1)',
          transition: 'transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1), filter 180ms ease',
        }}
      >
        <svg viewBox="0 0 64 64" className="w-[90%] h-[90%] overflow-visible">
          <defs>
            <linearGradient id="rb-glass-body" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop
                offset="0%"
                stopColor={isDragOver ? 'rgba(253,164,175,0.85)' : isLight ? 'rgba(255,255,255,0.92)' : 'rgba(226,232,240,0.58)'}
              />
              <stop
                offset="55%"
                stopColor={isDragOver ? 'rgba(244,63,94,0.62)' : isLight ? 'rgba(203,213,225,0.72)' : 'rgba(100,116,139,0.44)'}
              />
              <stop
                offset="100%"
                stopColor={isDragOver ? 'rgba(190,18,60,0.72)' : isLight ? 'rgba(148,163,184,0.78)' : 'rgba(30,41,59,0.72)'}
              />
            </linearGradient>
            <linearGradient id="rb-rim" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.95)" />
              <stop offset="100%" stopColor="rgba(203,213,225,0.55)" />
            </linearGradient>
          </defs>

          {/* Back inner opening ellipse */}
          <ellipse
            cx="32"
            cy="16"
            rx="19"
            ry="5.5"
            fill={isLight ? 'rgba(71,85,105,0.28)' : 'rgba(15,23,42,0.62)'}
            stroke="url(#rb-rim)"
            strokeWidth="1.4"
          />

          {/* Crumpled paper cards inside when Recycle Bin is non-empty */}
          {hasItems && (
            <g
              style={{
                transform: isDragOver ? 'translateY(-3px) scale(1.04)' : 'translateY(0)',
                transformOrigin: '32px 22px',
                transition: 'transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)',
              }}
            >
              <rect
                x="18"
                y="11"
                width="13"
                height="15"
                rx="2.5"
                transform="rotate(-14 24 18)"
                fill="rgba(248,250,252,0.94)"
                stroke="rgba(148,163,184,0.5)"
                strokeWidth="0.9"
              />
              <rect
                x="31"
                y="9.5"
                width="14"
                height="16"
                rx="2.5"
                transform="rotate(15 38 17)"
                fill="rgba(224,242,254,0.94)"
                stroke="rgba(56,189,248,0.45)"
                strokeWidth="0.9"
              />
              <rect
                x="25"
                y="12"
                width="14"
                height="15"
                rx="2.5"
                transform="rotate(-3 32 19)"
                fill="rgba(255,255,255,0.98)"
                stroke="rgba(148,163,184,0.42)"
                strokeWidth="0.9"
              />
            </g>
          )}

          {/* Tapered translucent 3D glass basket body */}
          <path
            d="M13.5 16.5 L18.5 52.5 C19.1 56.2 24.8 58.5 32 58.5 C39.2 58.5 44.9 56.2 45.5 52.5 L50.5 16.5 C46.8 20.4 39.8 21.6 32 21.6 C24.2 21.6 17.2 20.4 13.5 16.5 Z"
            fill="url(#rb-glass-body)"
            stroke="rgba(255,255,255,0.68)"
            strokeWidth="1.25"
          />

          {/* Subtle frosted vertical ribs (Apple glass mesh look) */}
          <line x1="23" y1="22.5" x2="24.8" y2="53.5" stroke="rgba(255,255,255,0.34)" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="32" y1="23" x2="32" y2="54.5" stroke="rgba(255,255,255,0.42)" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="41" y1="22.5" x2="39.2" y2="53.5" stroke="rgba(255,255,255,0.34)" strokeWidth="1.2" strokeLinecap="round" />

          {/* Diagonal specular glass highlight */}
          <path
            d="M16.5 21 L20.4 51 C21.8 52.8 24.2 53.8 26.2 54.1 L23.5 22.8 C20.8 22.5 18.2 21.9 16.5 21 Z"
            fill="rgba(255,255,255,0.28)"
          />

          {/* Front rim specular edge */}
          <path
            d="M13.4 16.4 C17.2 20.4 24.2 21.6 32 21.6 C39.8 21.6 46.8 20.4 50.6 16.4"
            fill="none"
            stroke="rgba(255,255,255,0.92)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>

        {/* Subtle item count pill when non-empty */}
        {hasItems && (
          <span
            className={`pointer-events-none absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9.5px] font-bold flex items-center justify-center shadow-md border ${
              isLight
                ? 'bg-sky-500 text-white border-white'
                : 'bg-sky-500/95 text-white border-slate-900/70'
            }`}
          >
            {itemCount > 99 ? '99+' : itemCount}
          </span>
        )}
      </div>
    )
  }
)
