import React from 'react';

const WORKBENCH_LOGO_SRC = '/assets/aistudio/Untitled_fa079e28.png';

interface WorkBenchLogoProps {
  size?: number;
  className?: string;
}

interface WorkBenchWordmarkProps {
  size?: number;
  textSizeClass?: string;
  heightClass?: string;
  className?: string;
}

/**
 * WorkBenchQ brand logo image.
 */
export const WorkBenchLogo: React.FC<WorkBenchLogoProps> = ({ size = 28, className = '' }) => {
  return (
    <img
      src={WORKBENCH_LOGO_SRC}
      alt="WorkBenchQ"
      style={{ height: size }}
      className={`block w-auto shrink-0 object-contain select-none ${className}`}
      draggable={false}
    />
  );
};

/**
 * Header and modal brand wordmark lockup using the uploaded WorkBenchQ logo asset.
 */
export const WorkBenchWordmark: React.FC<WorkBenchWordmarkProps> = ({
  size = 22,
  heightClass,
  className = '',
}) => {
  const renderedHeight = Math.max(24, Math.round(size * 1.28));
  return (
    <span className={`inline-flex items-center whitespace-nowrap shrink-0 ${className}`}>
      <img
        src={WORKBENCH_LOGO_SRC}
        alt="WorkBenchQ"
        style={heightClass ? undefined : { height: renderedHeight }}
        className={`block w-auto object-contain select-none ${heightClass ?? ''}`}
        draggable={false}
      />
    </span>
  );
};

/**
 * Architectural registration stamp pairing the uploaded WorkBenchQ logo with studio caption.
 */
export const WorkBenchHeroBadge: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <div className={`relative inline-flex flex-col items-start gap-1.5 px-4 py-2.5 ${className}`}>
      <span
        className="pointer-events-none absolute left-0 top-0 h-2 w-2 border-l border-t border-white/30"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute right-0 top-0 h-2 w-2 border-r border-t border-white/30"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute bottom-0 left-0 h-2 w-2 border-b border-l border-white/30"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute bottom-0 right-0 h-2 w-2 border-b border-r border-white/30"
        aria-hidden="true"
      />

      <img
        src={WORKBENCH_LOGO_SRC}
        alt="WorkBenchQ"
        className="block h-8 w-auto object-contain select-none"
        draggable={false}
      />
      <span className="font-mono text-[10px] tracking-[0.06em] text-[#7D8394]">
        QUANTUM · NEURAL STUDIO
      </span>
    </div>
  );
};
