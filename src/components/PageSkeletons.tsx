import React from 'react';

export type PageSkeletonVariant =
  | 'qpus'
  | 'compiler'
  | 'mesh'
  | 'viewport'
  | 'knowledge'
  | 'neural'
  | 'audit'
  | 'research'
  | 'architect'
  | 'sweeps'
  | 'default';

interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
  /** True when rendered inside QuantumComputeStudio which already owns outer max-w & padding */
  inStudioShell?: boolean;
}

const Bone: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`wb-skeleton-bone rounded-md ${className}`} />
);

const HeroHeaderSkeleton: React.FC<{
  titleWidth?: string;
  subtitleWidth?: string;
  actions: React.ReactNode;
  footer: React.ReactNode;
}> = ({
  titleWidth = 'w-56',
  subtitleWidth = 'w-80',
  actions,
  footer,
}) => (
  <div className="rounded-2xl border border-white/[0.1] bg-[#13161E]/70 px-5 py-5 sm:px-7 sm:py-6 space-y-4">
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="space-y-2">
        <Bone className="h-3 w-44 max-w-full" />
        <Bone className={`h-7 ${titleWidth} max-w-full`} />
        <Bone className={`h-4 ${subtitleWidth} max-w-full`} />
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.08] pt-3.5">
      {footer}
    </div>
  </div>
);

export const PageSkeleton: React.FC<PageSkeletonProps> = ({
  variant = 'default',
  inStudioShell = false,
}) => {
  if (variant === 'knowledge') {
    return (
      <div
        role="status"
        aria-label="Loading Knowledge Studio"
        className="flex flex-1 min-h-[calc(100vh-72px)] flex-col overflow-hidden"
      >
        {/* Top studio stage bar */}
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] bg-[#101218] px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2">
            <Bone className="h-7 w-28 rounded-lg" />
            <Bone className="h-7 w-24 rounded-lg" />
            <Bone className="h-7 w-24 rounded-lg" />
          </div>
          <Bone className="h-7 w-32 rounded-lg" />
        </div>

        {/* 3-pane Knowledge Studio grid */}
        <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
          <div className="hidden border-r border-white/[0.07] bg-[#111319] p-4 space-y-3 lg:col-span-3 lg:block">
            <Bone className="h-9 w-full rounded-lg" />
            <div className="space-y-2 pt-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-1.5 rounded-lg border border-white/[0.05] p-3">
                  <Bone className="h-3.5 w-3/4" />
                  <Bone className="h-2.5 w-1/2" />
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 sm:p-8 space-y-5 lg:col-span-6">
            <Bone className="h-3.5 w-36" />
            <Bone className="h-8 w-4/5" />
            <Bone className="h-4 w-2/3" />
            <div className="space-y-2.5 border-t border-white/[0.07] pt-5">
              <Bone className="h-4 w-full" />
              <Bone className="h-4 w-11/12" />
              <Bone className="h-4 w-5/6" />
              <Bone className="h-36 w-full rounded-xl mt-4" />
            </div>
          </div>

          <div className="hidden border-l border-white/[0.07] bg-[#111319] p-4 lg:col-span-3 lg:flex lg:flex-col lg:justify-between">
            <div className="space-y-3">
              <Bone className="h-5 w-32" />
              <Bone className="h-20 w-full rounded-xl" />
              <Bone className="h-24 w-full rounded-xl" />
            </div>
            <Bone className="h-14 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  const outerClass = inStudioShell
    ? 'space-y-5'
    : 'mx-auto w-full max-w-[1440px] space-y-5 px-4 py-5 sm:px-6 sm:py-6';

  return (
    <div role="status" aria-label={`Loading ${variant} view`} className={outerClass}>
      {variant === 'qpus' && (
        <div className="space-y-6">
          {/* Glassmorphic Hero Header Skeleton */}
          <HeroHeaderSkeleton
            titleWidth="w-60"
            subtitleWidth="w-80"
            actions={
              <>
                <Bone className="h-8 w-20 rounded-lg" />
                <Bone className="h-8 w-24 rounded-lg" />
                <Bone className="h-8 w-36 rounded-lg" />
              </>
            }
            footer={
              <>
                <Bone className="h-4 w-52 max-w-full" />
                <div className="flex items-center gap-2">
                  <Bone className="h-7 w-24 rounded-md" />
                  <Bone className="h-7 w-28 rounded-md" />
                </div>
              </>
            }
          />

          {/* 4-Step Workflow Guide Strip Skeleton */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <div className="space-y-1.5">
                <Bone className="h-4 w-52" />
                <Bone className="h-3 w-80 max-w-full" />
              </div>
              <Bone className="h-6 w-6 rounded-md" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <Bone className="h-3 w-28" />
                  <Bone className="h-8 w-full" />
                  <Bone className="h-3.5 w-28" />
                </div>
              ))}
            </div>
            <div className="border-t border-white/[0.06] pt-3">
              <Bone className="h-3 w-96 max-w-full" />
            </div>
          </div>

          {/* Workload-to-QPU Matchmaker Panel Skeleton */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1.5">
                <Bone className="h-5 w-48" />
                <Bone className="h-3.5 w-80 max-w-full" />
              </div>
              <Bone className="hidden sm:block h-3.5 w-40" />
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Bone className="h-[42px] flex-1 rounded-lg" />
              <Bone className="h-[42px] w-full sm:w-40 rounded-lg" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Bone className="h-7 w-28 rounded-lg" />
                <Bone className="h-7 w-24 rounded-lg" />
                <Bone className="h-7 w-28 rounded-lg" />
                <Bone className="h-7 w-24 rounded-lg" />
              </div>
              <div className="flex items-center gap-2">
                <Bone className="h-8 w-56 rounded-lg" />
                <Bone className="h-8 w-32 rounded-lg" />
              </div>
            </div>
            <div className="border-t border-white/[0.07] pt-4 space-y-3.5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5">
                  <Bone className="h-3.5 w-64" />
                  <Bone className="h-5 w-96 max-w-full" />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Bone className="h-8 w-24 rounded-lg" />
                  <Bone className="h-8 w-36 rounded-lg" />
                  <Bone className="h-8 w-24 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <Bone className="h-14 rounded-lg" />
                <Bone className="h-14 rounded-lg" />
                <Bone className="h-14 rounded-lg" />
              </div>
            </div>
          </div>

          {/* Circuit Cost vs. Fidelity Frontier Skeleton */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1.5">
                <Bone className="h-5 w-56" />
                <Bone className="h-3.5 w-[440px] max-w-full" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Bone className="h-8 w-44 rounded-lg" />
                <Bone className="h-8 w-36 rounded-lg" />
                <Bone className="h-8 w-32 rounded-lg" />
                <Bone className="h-8 w-32 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 border-t border-white/[0.07] pt-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <Bone className="h-[245px] w-full rounded-lg" />
              <div className="space-y-2.5">
                <Bone className="h-4 w-44" />
                {Array.from({ length: 5 }).map((_, i) => (
                  <Bone key={i} className="h-11 w-full rounded-md" />
                ))}
              </div>
            </div>
          </div>

          {/* 8-col Catalog + 4-col Sticky Dock */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="space-y-4 xl:col-span-8">
              <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Bone className="h-8 w-52 rounded-lg" />
                  <div className="flex items-center gap-2">
                    <Bone className="h-8 w-44 rounded-lg" />
                    <Bone className="h-8 w-40 rounded-lg" />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 border-t border-white/[0.07] pt-2.5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Bone key={i} className="h-7 w-24 rounded-lg" />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 flex-1">
                        <Bone className="h-10 w-10 shrink-0 rounded-lg" />
                        <div className="space-y-1.5 flex-1">
                          <Bone className="h-3 w-28" />
                          <Bone className="h-4 w-3/4" />
                        </div>
                      </div>
                      <Bone className="h-8 w-20 rounded-lg" />
                    </div>
                    <Bone className="h-3.5 w-full" />
                    <Bone className="h-5 w-full border-t border-white/[0.06] pt-2" />
                    <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-2.5">
                      <Bone className="h-8 w-full" />
                      <Bone className="h-8 w-full" />
                      <Bone className="h-8 w-full" />
                      <Bone className="h-8 w-full" />
                    </div>
                    <Bone className="h-[120px] w-full rounded-lg" />
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <Bone className="h-9 w-full rounded-lg" />
                      <Bone className="h-9 w-full rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="xl:col-span-4">
              <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-white/[0.07] pb-2.5">
                  <div className="space-y-1.5">
                    <Bone className="h-3 w-28" />
                    <Bone className="h-4 w-40" />
                  </div>
                  <Bone className="h-7 w-16 rounded-md" />
                </div>
                <div className="space-y-2 border-b border-white/[0.07] pb-2.5">
                  <Bone className="h-4 w-28" />
                  <Bone className="h-10 w-full" />
                </div>
                <div className="space-y-2 border-b border-white/[0.07] pb-2.5">
                  <Bone className="h-7 w-full" />
                  <Bone className="h-7 w-full" />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <Bone className="h-12 rounded-lg" />
                  <Bone className="h-12 rounded-lg" />
                  <Bone className="h-12 rounded-lg" />
                </div>
                <Bone className="h-9 w-full rounded-lg" />
                <Bone className="h-8 w-full rounded-lg" />
                <div className="grid grid-cols-3 gap-1.5">
                  <Bone className="h-8 rounded-lg" />
                  <Bone className="h-8 rounded-lg" />
                  <Bone className="h-8 rounded-lg" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {variant === 'viewport' && (
        <>
          {/* Row 1: Glassmorphic Hero Header + Compute & Cross-Studio Utility Row */}
          <HeroHeaderSkeleton
            titleWidth="w-52"
            subtitleWidth="w-80"
            actions={
              <>
                <Bone className="h-8 w-20 rounded-lg" />
                <Bone className="h-8 w-20 rounded-lg" />
                <Bone className="h-8 w-44 rounded-lg" />
              </>
            }
            footer={
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Bone className="h-7 w-20 rounded-md" />
                  <Bone className="h-7 w-28 rounded-md" />
                  <Bone className="h-7 w-28 rounded-md" />
                  <Bone className="h-7 w-28 rounded-md" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Bone className="h-7 w-20 rounded-md" />
                  <Bone className="h-4 w-44" />
                </div>
              </>
            }
          />

          {/* Row 2: Hairline 4-Cell KPI Rail */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-[#13161E] px-4 py-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <Bone className="h-3.5 w-24" />
                  <Bone className="h-3 w-12" />
                </div>
                <Bone className="h-6 w-28" />
                <Bone className="h-3 w-36" />
              </div>
            ))}
          </div>

          {/* Row 3: 8-Col 4D Stage + 4-Col Precision Inspector */}
          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
            <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#13161E] lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5">
                <Bone className="h-8 w-72 max-w-full rounded-lg" />
                <div className="flex items-center gap-2">
                  <Bone className="h-7 w-40 rounded-md" />
                  <Bone className="h-7 w-24 rounded-md" />
                </div>
              </div>
              <div className="bg-[#07080C] p-4">
                <Bone className="h-[380px] sm:h-[460px] lg:h-[550px] w-full rounded-lg" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] px-4 py-2.5">
                <Bone className="h-4 w-64 max-w-full" />
                <Bone className="h-7 w-56 rounded-md" />
              </div>
            </div>

            <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#13161E] lg:col-span-4 lg:max-h-[650px]">
              <div className="grid grid-cols-4 gap-2 border-b border-white/[0.07] p-2.5">
                <Bone className="h-7 rounded-md" />
                <Bone className="h-7 rounded-md" />
                <Bone className="h-7 rounded-md" />
                <Bone className="h-7 rounded-md" />
              </div>
              <div className="p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="space-y-1.5">
                    <Bone className="h-3 w-28" />
                    <Bone className="h-5 w-36" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Bone className="h-7 w-14 rounded-md" />
                    <Bone className="h-7 w-20 rounded-md" />
                  </div>
                </div>
                <Bone className="h-1.5 w-full rounded-full" />
                <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-white/[0.06] py-2.5">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="space-y-1">
                      <Bone className="h-2.5 w-20" />
                      <Bone className="h-4 w-24" />
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <Bone className="h-7 w-24 rounded-md" />
                  <Bone className="h-7 w-20 rounded-md" />
                  <Bone className="h-7 w-16 rounded-md" />
                </div>
                <div className="space-y-1.5">
                  <Bone className="h-3.5 w-36" />
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Bone key={i} className="h-8 w-full rounded-md" />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Row 4: 7-Col Telemetry + 5-Col Speculative Syndrome Futures */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-3 lg:col-span-7">
              <div className="flex items-center justify-between">
                <Bone className="h-4 w-44" />
                <Bone className="h-7 w-48 rounded-md" />
              </div>
              <Bone className="h-[190px] w-full rounded-lg" />
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-3 lg:col-span-5">
              <Bone className="h-4 w-52" />
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Bone key={i} className="h-12 w-full rounded-lg" />
                ))}
              </div>
            </div>
          </div>

          {/* Row 5: Experiment Lab */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1.5">
                <Bone className="h-4 w-36" />
                <Bone className="h-3.5 w-80 max-w-full" />
              </div>
              <div className="flex items-center gap-2">
                <Bone className="h-8 w-44 rounded-lg" />
                <Bone className="h-8 w-28 rounded-lg" />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Bone key={i} className="h-8 w-28 rounded-lg" />
              ))}
            </div>
          </div>
        </>
      )}

      {variant === 'compiler' && (
        <div className="space-y-6">
          {/* Glassmorphic Hero Header + Sub-stage Navigation Skeleton */}
          <HeroHeaderSkeleton
            titleWidth="w-48"
            subtitleWidth="w-72"
            actions={
              <>
                <Bone className="h-8 w-20 rounded-lg" />
                <Bone className="h-8 w-24 rounded-lg" />
                <Bone className="h-8 w-28 rounded-lg" />
              </>
            }
            footer={
              <>
                <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-1">
                  <Bone className="h-7 w-28 rounded-md" />
                  <Bone className="h-7 w-24 rounded-md" />
                  <Bone className="h-7 w-28 rounded-md" />
                </div>
                <div className="hidden sm:flex items-center gap-3">
                  <Bone className="h-3.5 w-24" />
                  <Bone className="h-3.5 w-24" />
                </div>
              </>
            }
          />

          {/* Workflow Guide Strip Skeleton */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <div className="space-y-1.5">
                <Bone className="h-4 w-44" />
                <Bone className="h-3 w-80 max-w-full" />
              </div>
              <Bone className="h-6 w-6 rounded-md" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <Bone className="h-3 w-24" />
                  <Bone className="h-3.5 w-40" />
                  <Bone className="h-8 w-full" />
                </div>
              ))}
            </div>
          </div>

          {/* Circuit Schematic Composer Skeleton */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1.5">
                <Bone className="h-5 w-36" />
                <Bone className="h-3.5 w-80 max-w-full" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Bone className="h-8 w-48 rounded-lg" />
                <Bone className="h-8 w-24 rounded-lg" />
                <Bone className="h-8 w-16 rounded-lg" />
                <Bone className="h-8 w-28 rounded-lg" />
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-white/[0.06] pt-3.5">
              <Bone className="h-8 w-96 max-w-full rounded-lg" />
              <Bone className="hidden sm:block h-4 w-44" />
            </div>
            <Bone className="h-48 w-full rounded-lg" />
          </div>

          {/* 7 / 5 IDE Split: Code & QIR Passes + Readout & Hardware Fit */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4 xl:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <Bone className="h-7 w-72 max-w-full rounded-lg" />
                <Bone className="h-7 w-40 rounded-md" />
              </div>
              <Bone className="h-48 w-full rounded-lg" />
              <div className="border-t border-white/[0.07] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Bone className="h-4 w-56" />
                  <Bone className="h-7 w-32 rounded-md" />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Bone className="h-12 w-full rounded-lg" />
                  <Bone className="h-12 w-full rounded-lg" />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4 xl:col-span-5">
              <div className="flex items-center justify-between">
                <Bone className="h-5 w-36" />
                <Bone className="h-4 w-32" />
              </div>
              <div className="flex items-center justify-between">
                <Bone className="h-7 w-56 rounded-lg" />
                <Bone className="h-7 w-28 rounded-lg" />
              </div>
              <div className="space-y-2.5 pt-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Bone key={i} className="h-5 w-full rounded-md" />
                ))}
              </div>
              <div className="border-t border-white/[0.07] pt-4 space-y-3">
                <Bone className="h-10 w-full rounded-md" />
                <div className="flex gap-2">
                  <Bone className="h-8 w-28 rounded-lg" />
                  <Bone className="h-8 w-28 rounded-lg" />
                  <Bone className="h-8 w-24 rounded-lg" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {variant === 'mesh' && (
        <div className="space-y-6">
          {/* Glassmorphic Hero Header + Mode & WebGPU Toolbar */}
          <HeroHeaderSkeleton
            titleWidth="w-56"
            subtitleWidth="w-80"
            actions={
              <>
                <Bone className="h-8 w-20 rounded-lg" />
                <Bone className="h-8 w-36 rounded-lg" />
              </>
            }
            footer={
              <>
                <Bone className="h-8 w-80 max-w-full rounded-lg" />
                <div className="flex flex-wrap items-center gap-2">
                  <Bone className="h-7 w-20 rounded-md" />
                  <Bone className="h-7 w-24 rounded-md" />
                  <Bone className="h-7 w-28 rounded-md" />
                  <Bone className="h-7 w-24 rounded-md" />
                </div>
              </>
            }
          />

          {/* 4-Step Workflow Guide Strip */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1.5">
                <Bone className="h-4 w-52" />
                <Bone className="h-3 w-80 max-w-full" />
              </div>
              <Bone className="h-6 w-20 rounded-md" />
            </div>
            <div className="grid grid-cols-1 gap-4 border-y border-white/[0.06] py-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Bone className="h-3 w-28" />
                  <Bone className="h-3.5 w-40" />
                  <Bone className="h-10 w-full rounded-md" />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Bone className="h-3.5 w-96 max-w-full" />
              <div className="flex items-center gap-2">
                <Bone className="h-7 w-32 rounded-lg" />
                <Bone className="h-7 w-32 rounded-lg" />
              </div>
            </div>
          </div>

          {/* 5-Cell Telemetry Hairline Strip */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-[#13161E] px-3.5 py-3 space-y-2">
                <Bone className="h-3 w-24" />
                <Bone className="h-5 w-20" />
              </div>
            ))}
          </div>

          {/* 3D Topology Canvas + Right QEC Inspector Split */}
          <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(390px,1fr)]">
            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-white/[0.07] pb-2.5">
                <Bone className="h-4 w-56" />
                <Bone className="h-4 w-28" />
              </div>
              <Bone className="h-[340px] w-full rounded-lg" />
              <div className="flex items-center justify-between border-t border-white/[0.07] pt-2">
                <Bone className="h-3 w-64" />
                <Bone className="h-3 w-44" />
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] overflow-hidden">
              <div className="border-b border-white/[0.07] p-4 space-y-2">
                <Bone className="h-4 w-44" />
                <Bone className="h-8 w-full rounded-md" />
              </div>
              <div className="grid grid-cols-3 border-b border-white/[0.07] bg-[#101218] p-2.5 gap-2">
                <Bone className="h-4 w-full" />
                <Bone className="h-4 w-full" />
                <Bone className="h-4 w-full" />
              </div>
              <div className="p-4 space-y-3">
                <Bone className="h-3.5 w-32" />
                {Array.from({ length: 3 }).map((_, i) => (
                  <Bone key={i} className="h-14 w-full rounded-lg" />
                ))}
              </div>
            </div>
          </div>

          {/* Fleet + Logical Register Split */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <Bone className="h-4 w-44" />
                <Bone className="h-3.5 w-36" />
              </div>
              <Bone className="h-16 w-full rounded-lg" />
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <Bone className="h-4 w-44" />
                <Bone className="h-3.5 w-32" />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Bone key={i} className="h-16 w-full rounded-lg" />
                ))}
              </div>
            </div>
          </div>

          {/* Stress Diagnostic + Chaos Drill Band */}
          <div className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(320px,0.85fr)_minmax(0,1.45fr)]">
            <div className="space-y-3">
              <Bone className="h-5 w-52" />
              <Bone className="h-14 w-full rounded-lg" />
              <Bone className="h-24 w-full rounded-lg" />
              <Bone className="h-9 w-full rounded-lg" />
            </div>
            <Bone className="h-[240px] w-full rounded-xl" />
          </div>
        </div>
      )}

      {(variant === 'neural' ||
        variant === 'audit' ||
        variant === 'research' ||
        variant === 'architect' ||
        variant === 'sweeps' ||
        variant === 'default') && (
        <>
          <div className="wb-studio-panel rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-2">
                <Bone className="h-3 w-36" />
                <Bone className="h-6 w-64" />
              </div>
              <div className="flex items-center gap-2">
                <Bone className="h-8 w-24 rounded-lg" />
                <Bone className="h-8 w-28 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Bone key={i} className="h-12 rounded-lg" />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-5">
              <Bone className="h-4 w-36" />
              <Bone className="h-56 w-full rounded-lg" />
              <Bone className="h-10 w-full rounded-lg" />
            </div>
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-7">
              <Bone className="h-4 w-44" />
              <Bone className="h-44 w-full rounded-lg" />
              <div className="space-y-2">
                <Bone className="h-9 w-full rounded-md" />
                <Bone className="h-9 w-full rounded-md" />
                <Bone className="h-9 w-full rounded-md" />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
