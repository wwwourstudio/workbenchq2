import React, { useId, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';

/*
 * Small presentational kit for the Neural Engine section.
 * Neutral graphite surfaces; accent only on hover / focus (see src/index.css @theme).
 */

export type Tone = 'neutral' | 'positive' | 'warning' | 'danger';

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-fg',
  positive: 'text-emerald-400',
  warning: 'text-amber-400',
  danger: 'text-rose-400',
};

const TONE_DOT: Record<Tone, string> = {
  neutral: 'bg-[#7E8494]',
  positive: 'bg-emerald-400',
  warning: 'bg-amber-400',
  danger: 'bg-rose-400',
};

export const toneText = (tone: Tone) => TONE_TEXT[tone];

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

export const Panel: React.FC<{
  className?: string;
  children: React.ReactNode;
  as?: 'section' | 'div';
  innerRef?: React.Ref<HTMLElement>;
}> = ({ className = '', children, as = 'section', innerRef }) => {
  const Tag = as as 'section';
  return (
    <Tag
      ref={innerRef as React.Ref<HTMLElement>}
      className={`wb-studio-panel p-4 ${className}`}
    >
      {children}
    </Tag>
  );
};

/** Title row of a panel: optional step number, title, one-line plain description, actions on the right. */
export const PanelHeader: React.FC<{
  step?: number;
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ step, icon, title, description, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-2.5">
    <div className="flex min-w-0 items-start gap-2.5">
      {step !== undefined && (
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/40 bg-[#ff4d00]/12 font-mono text-[10px] font-semibold text-[#ff6e30]"
        >
          0{step}
        </span>
      )}
      {icon && step === undefined && <span className="mt-0.5 shrink-0 text-[#ff4d00]">{icon}</span>}
      <div className="min-w-0">
        <h2 className="font-display text-[14.5px] font-semibold tracking-tight text-white">{title}</h2>
        {description && <p className="mt-0.5 text-[12px] leading-snug text-[#9499A8]">{description}</p>}
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
  </div>
);

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-[#ff4d00] text-white border border-[#ff6e30]/60 shadow-[0_0_16px_rgba(255,77,0,0.22)] hover:bg-[#ff5e1a] hover:border-[#ff824a]',
  secondary: 'border border-white/[0.11] bg-[#111319] text-[#D6DAE6] hover:border-[#ff4d00]/60 hover:text-white',
  ghost: 'text-[#9BA1B0] hover:bg-white/[0.05] hover:text-white',
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: 'sm' | 'md' | 'lg';
    icon?: React.ReactNode;
    busy?: boolean;
  }
> = ({ variant = 'secondary', size = 'md', icon, busy, className = '', children, disabled, ...rest }) => {
  const sizing =
    size === 'lg'
      ? 'h-10 px-4 text-sm gap-2'
      : size === 'sm'
      ? 'h-7 px-2.5 text-[11.5px] gap-1.5'
      : 'h-[34px] px-3 text-xs gap-1.5';
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sizing} ${BUTTON_VARIANT[variant]} ${FOCUS} ${className}`}
      {...rest}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {children}
    </button>
  );
};

/** Segmented single-choice control. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  mono = false,
  size = 'md',
}: {
  options: Array<{ value: T; label: React.ReactNode; title?: string; disabled?: boolean }>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  mono?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#111319] p-0.5 ${
        mono ? 'font-mono' : ''
      } ${size === 'sm' ? 'text-[11px]' : 'text-xs'}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            title={opt.title}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS} ${
              active ? 'bg-[#ff4d00] font-medium text-white shadow-[0_0_12px_rgba(255,77,0,0.28)]' : 'text-[#9499A8] hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** A single big-number readout with a plain label and a quiet hint. */
export const Stat: React.FC<{
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  className?: string;
}> = ({ label, value, hint, tone = 'neutral', className = '' }) => (
  <div className={`min-w-0 ${className}`}>
    <div className="text-[11px] text-[#8E94A4]">{label}</div>
    <div className={`mt-0.5 truncate font-mono text-[15.5px] font-semibold tabular-nums ${TONE_TEXT[tone]}`}>{value}</div>
    {hint && <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#7E8494]">{hint}</div>}
  </div>
);

export const StatRow: React.FC<{ children: React.ReactNode; cols?: 2 | 3 | 4 }> = ({ children, cols = 4 }) => (
  <div
    className={`grid grid-cols-2 gap-x-4 gap-y-3 ${
      cols === 4 ? 'sm:grid-cols-4' : cols === 3 ? 'sm:grid-cols-3' : ''
    }`}
  >
    {children}
  </div>
);

export const StatusPill: React.FC<{ tone: Tone; children: React.ReactNode; className?: string }> = ({
  tone,
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#111319] px-2.5 py-1 font-mono text-[11px] font-medium ${TONE_TEXT[tone]} ${className}`}
  >
    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-sm ${TONE_DOT[tone]}`} />
    {children}
  </span>
);

/** Progressive disclosure: smooth grid-template-rows accordion transition. */
export const Disclosure: React.FC<{
  title: React.ReactNode;
  summary?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ title, summary, badge, actions, defaultOpen = false, children, className = '' }) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={`border-t border-white/[0.07] ${className}`}>
      <div className="flex items-center justify-between gap-2 py-2.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className={`group flex min-w-0 flex-1 items-center justify-between gap-3 text-left ${FOCUS} rounded-md`}
        >
          <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-[#D6DAE4] group-hover:text-white">
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-[#7E8494] transition-transform duration-150 group-hover:text-[#ff4d00] ${open ? '' : '-rotate-90'}`}
            />
            <span className="truncate">{title}</span>
            {badge && <span className="shrink-0">{badge}</span>}
          </span>
          {summary && <span className="hidden sm:inline truncate font-mono text-[11px] text-[#7E8494]">{summary}</span>}
        </button>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
      <div id={id} className={`wb-disclosure-grid ${open ? 'wb-disclosure-grid--open' : ''}`}>
        <div>
          <div className="pb-3">{children}</div>
        </div>
      </div>
    </div>
  );
};

/** Unified sleek glassmorphic accordion section used across Neural, Proofs, and Releases. */
export const SleekAccordion: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  children: React.ReactNode;
  className?: string;
}> = ({
  title,
  subtitle,
  meta,
  icon,
  actions,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  children,
  className = '',
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const id = useId();
  const handleToggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setInternalOpen(next);
    onToggle?.(next);
  };
  return (
    <section className={`wb-accordion ${isOpen ? 'wb-accordion--open' : ''} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={handleToggle}
          className={`group flex min-w-0 flex-1 items-center gap-3 text-left ${FOCUS} rounded-md`}
        >
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#7E8494] transition-transform duration-150 group-hover:text-[#ff4d00] ${
              isOpen ? 'rotate-0 text-[#ff6e30]' : '-rotate-90'
            }`}
          />
          {icon && <span className="shrink-0 text-[#ff4d00]">{icon}</span>}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-[13.5px] sm:text-[14px] font-semibold tracking-tight text-white">
              {title}
            </span>
            {subtitle && (
              <span className="mt-0.5 block truncate text-[11.5px] text-[#8E94A4]">
                {subtitle}
              </span>
            )}
          </span>
          {meta && (
            <span className="hidden md:inline-flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums text-[#8E94A4]">
              {meta}
            </span>
          )}
        </button>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
      <div id={id} className={`wb-disclosure-grid ${isOpen ? 'wb-disclosure-grid--open' : ''}`}>
        <div>
          <div className="border-t border-white/[0.07] px-4 py-4 sm:px-5">{children}</div>
        </div>
      </div>
    </section>
  );
};

/** Friendly empty state with one clear next action. */
export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: React.ReactNode;
  body?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}> = ({ icon, title, body, action, compact }) => (
  <div
    className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.1] text-center ${
      compact ? 'px-4 py-5' : 'px-6 py-9'
    }`}
  >
    {icon && <div className="mb-2.5 text-[#7E8494]">{icon}</div>}
    <div className="text-sm font-medium text-white">{title}</div>
    {body && <p className="mt-1 max-w-md text-[13px] leading-relaxed text-[#9499A8]">{body}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const InlineNotice: React.FC<{ tone: Tone; children: React.ReactNode; icon?: React.ReactNode }> = ({
  tone,
  children,
  icon,
}) => (
  <div
    role={tone === 'danger' ? 'alert' : 'status'}
    className={`flex items-start gap-2 rounded-lg border border-white/[0.08] bg-[#111319] px-3 py-2.5 text-[12.5px] ${TONE_TEXT[tone]}`}
  >
    {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
    <div className="min-w-0 break-words">{children}</div>
  </div>
);

/** Labelled slider with live value on the right. */
export const SliderField: React.FC<{
  label: React.ReactNode;
  valueLabel: React.ReactNode;
  hint?: React.ReactNode;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  ariaLabel: string;
}> = ({ label, valueLabel, hint, min, max, step, value, onChange, ariaLabel }) => (
  <div>
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className="text-[#D4D6DF]">{label}</span>
      <span className="font-mono tabular-nums text-[#ff6e30]">{valueLabel}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label={ariaLabel}
      className="mt-1.5 w-full accent-[#ff4d00]"
    />
    {hint && <div className="mt-0.5 text-[11px] text-[#7E8494]">{hint}</div>}
  </div>
);

/** Compact bar history: one bar per run, height = value, solid when the run was a "win". */
export const HistoryBars: React.FC<{
  values: number[];
  wins?: boolean[];
  max?: number;
  min?: number;
  height?: number;
  label: string;
  emptyText?: string;
}> = ({ values, wins, max = 100, min = 0, height = 40, label, emptyText = 'Run a few rounds to see a trend' }) => {
  if (values.length === 0) {
    return (
      <div className="flex items-center font-mono text-[11px] text-[#6E7382]" style={{ height }} aria-label={label}>
        {emptyText}
      </div>
    );
  }
  const slots = Math.max(values.length, 12);
  const w = 100 / slots;
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label={label}>
      <line x1="0" y1={height - 0.5} x2="100" y2={height - 0.5} stroke="rgba(255,255,255,0.08)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {values.map((v, i) => {
        const frac = Math.max(0, Math.min(1, (v - min) / Math.max(1e-9, max - min)));
        const h = Math.max(2, frac * (height - 2));
        const win = wins?.[i] ?? true;
        return (
          <rect
            key={i}
            x={i * w + w * 0.18}
            y={height - h}
            width={w * 0.64}
            height={h}
            rx={0.6}
            fill={win ? '#ff4d00' : 'rgba(255,255,255,0.18)'}
          >
            <title>{`${v}${win ? '' : ' (held back)'}`}</title>
          </rect>
        );
      })}
    </svg>
  );
};

export const CodeBlock: React.FC<{ children: React.ReactNode; maxHeight?: number; className?: string }> = ({
  children,
  maxHeight = 220,
  className = '',
}) => (
  <pre
    style={{ maxHeight }}
    className={`overflow-auto rounded-lg border border-white/[0.07] bg-[#111319] p-3 font-mono text-[11px] leading-relaxed text-[#D4D6DF] ${className}`}
  >
    {children}
  </pre>
);
