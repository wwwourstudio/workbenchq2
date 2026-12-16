import React from 'react';

export type QuantumHeroAccent = 'copper' | 'cyan' | 'emerald' | 'slate';

interface QuantumHeroHeaderProps {
  meta?: React.ReactNode;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  extra?: React.ReactNode;
  accent?: QuantumHeroAccent;
}

const ACCENT_STYLES: Record<
  QuantumHeroAccent,
  { primaryStyle: React.CSSProperties; secondaryStyle: React.CSSProperties; edgeGradient: string }
> = {
  copper: {
    primaryStyle: {
      background: 'radial-gradient(circle, rgba(255, 77, 0, 0.2) 0%, rgba(255, 110, 48, 0.06) 45%, transparent 72%)',
    },
    secondaryStyle: {
      background: 'radial-gradient(circle, rgba(148, 158, 180, 0.11) 0%, transparent 70%)',
    },
    edgeGradient: 'from-transparent via-[#ff4d00]/55 to-transparent',
  },
  cyan: {
    primaryStyle: {
      background: 'radial-gradient(circle, rgba(164, 174, 196, 0.16) 0%, rgba(120, 130, 152, 0.04) 45%, transparent 72%)',
    },
    secondaryStyle: {
      background: 'radial-gradient(circle, rgba(255, 77, 0, 0.15) 0%, transparent 70%)',
    },
    edgeGradient: 'from-transparent via-white/30 to-transparent',
  },
  emerald: {
    primaryStyle: {
      background: 'radial-gradient(circle, rgba(52, 211, 153, 0.16) 0%, transparent 70%)',
    },
    secondaryStyle: {
      background: 'radial-gradient(circle, rgba(148, 158, 180, 0.1) 0%, transparent 70%)',
    },
    edgeGradient: 'from-transparent via-emerald-400/45 to-transparent',
  },
  slate: {
    primaryStyle: {
      background: 'radial-gradient(circle, rgba(148, 158, 180, 0.14) 0%, transparent 70%)',
    },
    secondaryStyle: {
      background: 'radial-gradient(circle, rgba(255, 77, 0, 0.12) 0%, transparent 70%)',
    },
    edgeGradient: 'from-transparent via-white/25 to-transparent',
  },
};

/**
 * Bold editorial glassmorphic hero header shared across Quantum Compute pages.
 */
export const QuantumHeroHeader: React.FC<QuantumHeroHeaderProps> = ({
  meta,
  title,
  subtitle,
  actions,
  footer,
  extra,
  accent = 'copper',
}) => {
  const palette = ACCENT_STYLES[accent];

  return (
    <header className="relative rounded-xl sm:rounded-2xl border border-white/[0.11] bg-gradient-to-br from-[#171B26]/90 via-[#12151E]/92 to-[#0D1017]/95 px-3.5 py-3.5 backdrop-blur-xl shadow-[0_24px_60px_-36px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.09)] sm:px-7 sm:py-6">
      {/* Subtle precision grid, specular top hairline & ambient glow (clipped inside rounded corners) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        <div
          className="absolute inset-0 opacity-[0.18]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
            maskImage: 'radial-gradient(ellipse 85% 95% at 80% 0%, black 15%, transparent 80%)',
          }}
        />
        <div
          className={`absolute inset-x-10 top-0 h-px bg-gradient-to-r ${palette.edgeGradient}`}
        />
        <div
          className="absolute -top-28 right-0 h-56 w-56 sm:h-72 sm:w-72 rounded-full blur-3xl"
          style={palette.primaryStyle}
        />
        <div
          className="absolute -bottom-32 -left-10 h-48 w-48 sm:h-64 sm:w-64 rounded-full blur-3xl"
          style={palette.secondaryStyle}
        />
      </div>

      <div className="relative z-10">
        <div className="flex flex-col gap-3 sm:gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-1.5 sm:space-y-2">
            {meta && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-[11.5px] tabular-nums text-[#9BA1B0]">
                {meta}
              </div>
            )}

            <h1 className="font-display text-[20px] leading-[1.18] font-bold tracking-[-0.025em] text-white text-balance sm:text-[30px] sm:leading-[1.12]">
              {title}
            </h1>

            <p className="max-w-2xl line-clamp-2 sm:line-clamp-none text-[12.5px] sm:text-[13.5px] leading-relaxed text-[#A5ACBC]">
              {subtitle}
            </p>
          </div>

          {actions && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {actions}
            </div>
          )}
        </div>

        {footer && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 sm:mt-5 sm:gap-3 border-t border-white/[0.08] pt-2.5 sm:pt-3.5">
            {footer}
          </div>
        )}

        {extra && <div className="mt-2.5 sm:mt-3.5">{extra}</div>}
      </div>
    </header>
  );
};
