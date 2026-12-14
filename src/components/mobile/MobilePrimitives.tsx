import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Maximize2, Minimize2, X } from 'lucide-react';

export interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  maxHeightClass?: string;
  className?: string;
}

/**
 * Portal-mounted slide-up bottom sheet for smartphone controls, filters,
 * navigation menus, and drawers. Enforces >=44px touch targets and safe-area padding.
 */
export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  maxHeightClass = 'max-h-[86dvh]',
  className = '',
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity duration-150"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 flex w-full flex-col overflow-hidden rounded-t-3xl border-t border-white/[0.12] bg-[#13161E] text-[#F4F5F7] shadow-[0_-20px_60px_rgba(0,0,0,0.85)] ${maxHeightClass} ${className}`}
      >
        {/* Drag handle affordance */}
        <div className="flex shrink-0 justify-center pt-2.5 pb-1" onClick={onClose}>
          <div className="h-1 w-10 rounded-full bg-white/20" aria-hidden="true" />
        </div>

        {/* Sheet Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 pb-3 pt-1">
          <div className="min-w-0">
            <h2 className="truncate font-display text-[15px] font-semibold text-white">
              {title}
            </h2>
            {subtitle && (
              <p className="truncate text-[11.5px] text-[#8E94A4]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#9BA1B0] transition-colors hover:bg-white/[0.06] hover:text-white active:scale-[0.97]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Sheet Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">
          {children}
        </div>

        {/* Optional Pinned Footer CTA */}
        {footer ? (
          <div className="shrink-0 border-t border-white/[0.08] bg-[#101218]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            {footer}
          </div>
        ) : (
          <div className="h-[env(safe-area-inset-bottom)] shrink-0" aria-hidden="true" />
        )}
      </div>
    </div>,
    document.body,
  );
};

export interface MobileAccordionProps {
  title: string;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  defaultOpenMobile?: boolean;
  /** When true (default), renders fully expanded and flat on md+ viewports. */
  desktopExpanded?: boolean;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

/**
 * Collapsible disclosure on phones (< md) that keeps desktop layouts untouched.
 */
export const MobileAccordion: React.FC<MobileAccordionProps> = ({
  title,
  summary,
  defaultOpen,
  defaultOpenMobile = false,
  desktopExpanded = true,
  children,
  className = '',
  bodyClassName = '',
}) => {
  const [open, setOpen] = useState(defaultOpen ?? defaultOpenMobile);

  return (
    <div
      className={`rounded-xl border border-white/[0.08] bg-[#13161E]/85 md:rounded-none md:border-0 md:bg-transparent ${className}`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className={`flex min-h-[46px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-white/[0.04] ${
          desktopExpanded ? 'md:hidden' : ''
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[13.5px] font-semibold text-white">
            {title}
          </div>
          {summary && (
            <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[#8E94A4]">
              {summary}
            </div>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#8E94A4] transition-transform duration-150 ${
            open ? 'rotate-180 text-[#ff6e30]' : ''
          }`}
        />
      </button>

      <div
        className={`${
          open ? 'block' : 'hidden'
        } ${desktopExpanded ? 'md:block' : ''} border-t border-white/[0.06] px-3 pb-3 pt-2.5 md:border-t-0 md:p-0 ${bodyClassName}`}
      >
        {children}
      </div>
    </div>
  );
};

export interface MobileVisualizerFrameProps {
  title: string;
  subtitle?: string;
  /** Compact height applied strictly on phones (< md) when not fullscreen. */
  previewHeightClass?: string;
  /** Optional compact control strip displayed in the fullscreen top bar. */
  fullscreenControls?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Renders 3D canvases and circuit visualizers as compact interactive previews on
 * phones with a 1-tap Fullscreen Expand button, without unmounting WebGL contexts.
 * On md+ viewports it stays completely transparent to desktop sizing.
 */
export const MobileVisualizerFrame: React.FC<MobileVisualizerFrameProps> = ({
  title,
  subtitle,
  previewHeightClass = 'h-[240px]',
  fullscreenControls,
  children,
  className = '',
}) => {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const raf = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
    };
  }, [fullscreen]);

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-[75] flex h-dvh w-screen flex-col bg-[#0C0E13] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
          : `relative ${className}`
      }
    >
      {/* Fullscreen Header Bar */}
      {fullscreen && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.09] bg-[#13161E]/95 px-3 py-2 backdrop-blur-md">
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-semibold text-white">
              {title}
            </div>
            {subtitle && (
              <div className="truncate font-mono text-[10.5px] text-[#8E94A4]">
                {subtitle}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {fullscreenControls}
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              aria-label={`Exit fullscreen ${title}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#1A1E29] px-3 text-xs font-medium text-white active:scale-[0.97]"
            >
              <Minimize2 className="h-4 w-4 text-[#ff6e30]" />
              <span>Done</span>
            </button>
          </div>
        </div>
      )}

      {/* Interactive Canvas / Visualizer Slot (same mounted tree in both modes) */}
      <div
        className={
          fullscreen
            ? 'relative min-h-0 flex-1 overflow-auto p-2'
            : `relative w-full ${previewHeightClass} overflow-hidden md:h-auto md:overflow-visible`
        }
      >
        {children}

        {/* Mobile-only compact Expand Fullscreen trigger */}
        {!fullscreen && (
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label={`Expand ${title} fullscreen`}
            className="md:hidden absolute right-2 top-2 z-20 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.14] bg-[#0D1017]/88 px-2.5 text-[11.5px] font-medium text-white shadow-lg backdrop-blur-md active:scale-[0.97]"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#ff6e30]" />
            <span>Expand</span>
          </button>
        )}
      </div>
    </div>
  );
};
