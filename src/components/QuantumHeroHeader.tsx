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

const ACCENT_BLURS: Record<
  QuantumHeroAccent,
  { primary: string; secondary: string }
> = {
  copper: {
    primary: 'bg-[radial-gradient(circle,rgba(198,139,108,0.18)_0%,transparent_70%)]',
    secondary: 'bg-[radial-gradient(circle,rgba(56,189,248,0.11)_0%,transparent_70%)]',
  },
  cyan: {
    primary: 'bg-[radial-gradient(circle,rgba(56,189,248,0.16)_0%,transparent_70%)]',
    secondary: 'bg-[radial-gradient(circle,rgba(198,139,108,0.12)_0%,transparent_70%)]',
  },
  emerald: {
    primary: 'bg-[radial-gradient(circle,rgba(52,211,153,0.14)_0%,transparent_70%)]',
    secondary: 'bg-[radial-gradient(circle,rgba(56,189,248,0.11)_0%,transparent_70%)]',
  },
  slate: {
    primary: 'bg-[radial-gradient(circle,rgba(148,163,184,0.15)_0%,transparent_70%)]',
    secondary: 'bg-[radial-gradient(circle,rgba(198,139,108,0.12)_0%,transparent_70%)]',
  },
};

/**
 * Unified glassmorphic hero header shared by all four Quantum Compute pages.
 * Keeps copy brief, actions clean, and atmospheric gradient blurs subtle.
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
  const palette = ACCENT_BLURS[accent];

  return (
    <header className="relative overflow-hidden rounded-2xl border border-white/[0.1] bg-[#13161E]/70 px-5 py-5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] sm:px-7 sm:py-6">
      {/* Atmospheric gradient blurs & delicate glass specular sheen */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-24 right-4 h-64 w-64 rounded-full blur-3xl ${palette.primary}`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-28 -left-10 h-60 w-60 rounded-full blur-3xl ${palette.secondary}`}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-white/[0.035] to-transparent"
      />

      <div className="relative z-10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            {meta && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-[#9BA1B0]">
                {meta}
              </div>
            )}

            <h1 className="font-display text-2xl font-semibold tracking-tight text-white text-balance sm:text-[26px]">
              {title}
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-[#A3A9B8]">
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
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3.5">
            {footer}
          </div>
        )}

        {extra && <div className="mt-3.5">{extra}</div>}
      </div>
    </header>
  );
};
