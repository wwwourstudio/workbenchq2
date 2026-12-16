import React, { useState } from 'react';
import { BookOpen, ChevronDown } from 'lucide-react';

export interface StudioGuideStep {
  step: string;
  title: string;
  summary: string;
  accentClass?: string;
  onClick?: () => void;
}

interface StudioExpandableGuideProps {
  storageKey: string;
  title: string;
  subtitle: string;
  icon?: React.ReactNode;
  steps: StudioGuideStep[];
  footer?: React.ReactNode;
  defaultOpen?: boolean;
}

/**
 * Compact glassmorphic expandable workflow guide matching the Quantum Compute
 * pages (.wb-guide-glass, ambient orange blurs, animated gradient border).
 */
export const StudioExpandableGuide: React.FC<StudioExpandableGuideProps> = ({
  storageKey,
  title,
  subtitle,
  icon,
  steps,
  footer,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return defaultOpen;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved === '1') return true;
      if (saved === '0') return false;
      return defaultOpen;
    } catch {
      return defaultOpen;
    }
  });

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(storageKey, next ? '1' : '0');
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const gridCols =
    steps.length <= 2
      ? 'sm:grid-cols-2'
      : steps.length === 3
        ? 'sm:grid-cols-3'
        : 'sm:grid-cols-2 xl:grid-cols-4';

  return (
    <section
      aria-label={title}
      className={`wb-guide-glass ${open ? 'wb-guide-glass--expanded' : ''}`}
    >
      <div aria-hidden="true" className="wb-guide-blur-a" />
      <div aria-hidden="true" className="wb-guide-blur-b" />

      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="relative z-10 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/35 bg-[#ff4d00]/15 text-[#ff6e30]">
            {icon ?? <BookOpen className="h-3.5 w-3.5" />}
          </span>
          <span className="truncate font-display text-xs font-semibold text-white sm:text-[13px]">
            {title}
          </span>
          <span className="hidden truncate font-mono text-[11px] text-[#8E95A6] md:inline">
            · {subtitle}
          </span>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#B6BCCB]">
          <span className="hidden sm:inline">{open ? 'Collapse' : 'Expand'}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[#ff6e30] transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      <div className={`wb-guide-collapse relative z-10 ${open ? 'wb-guide-collapse--open' : ''}`}>
        <div>
          <div className="space-y-3 border-t border-white/[0.08] px-4 pb-3.5 pt-3">
            <div className={`grid grid-cols-1 gap-2 ${gridCols}`}>
              {steps.map((item) => {
                const Tag = item.onClick ? 'button' : 'div';
                return (
                  <Tag
                    key={`${item.step}-${item.title}`}
                    {...(item.onClick ? { type: 'button' as const, onClick: item.onClick } : {})}
                    className={`group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-all ${
                      item.onClick
                        ? 'cursor-pointer hover:border-[#ff4d00]/45 hover:bg-[#191C24]'
                        : ''
                    }`}
                  >
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        item.accentClass ?? 'text-[#ff6e30]'
                      }`}
                    >
                      {item.step}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">{item.title}</div>
                      <div className="line-clamp-2 text-[11px] leading-snug text-[#8E95A6]">
                        {item.summary}
                      </div>
                    </div>
                  </Tag>
                );
              })}
            </div>
            {footer && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                {footer}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
