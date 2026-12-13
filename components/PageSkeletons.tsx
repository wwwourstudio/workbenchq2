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
        <>
          {/* Matchmaker hero */}
          <div className="wb-studio-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex-1 space-y-2.5 max-w-2xl">
                <Bone className="h-3 w-44" />
                <Bone className="h-7 w-4/5 max-w-lg" />
                <Bone className="h-4 w-full max-w-xl" />
              </div>
              <Bone className="h-24 w-full rounded-xl lg:w-[320px]" />
            </div>
            <div className="border-t border-white/[0.07] pt-4 flex flex-col gap-2 sm:flex-row">
              <Bone className="h-11 flex-1 rounded-xl" />
              <Bone className="h-11 w-full sm:w-40 rounded-xl" />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <Bone className="h-14 rounded-lg" />
              <Bone className="h-14 rounded-lg" />
              <Bone className="h-14 rounded-lg" />
            </div>
          </div>

          {/* 8-col Catalog + 4-col Sticky Dock */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="space-y-4 xl:col-span-8">
              <div className="wb-studio-panel rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Bone className="h-8 w-52 rounded-lg" />
                  <div className="flex items-center gap-2">
                    <Bone className="h-8 w-44 rounded-lg" />
                    <Bone className="h-8 w-36 rounded-lg" />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Bone key={i} className="h-7 w-24 rounded-lg" />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="wb-studio-panel rounded-xl p-4 space-y-3">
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
                    <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3">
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
              <div className="wb-studio-panel rounded-xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="space-y-1.5">
                    <Bone className="h-3 w-28" />
                    <Bone className="h-4 w-40" />
                  </div>
                  <Bone className="h-7 w-16 rounded-md" />
                </div>
                <div className="space-y-2 border-y border-white/[0.07] py-3">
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
              </div>
            </div>
          </div>
        </>
      )}

      {variant === 'viewport' && (
        <>
          {/* Row 1: Unified Precision Header + 4-Col Telemetry Rail */}
          <div className="wb-studio-panel overflow-hidden rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
              <div className="flex items-center gap-3">
                <Bone className="h-5 w-40" />
                <Bone className="hidden sm:block h-3.5 w-56" />
              </div>
              <div className="flex items-center gap-2">
                <Bone className="h-8 w-28 rounded-lg" />
                <Bone className="h-8 w-28 rounded-lg" />
                <Bone className="h-8 w-20 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-2 divide-y divide-white/[0.06] sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="px-4 py-3.5 space-y-2">
                  <Bone className="h-3 w-24" />
                  <Bone className="h-6 w-28" />
                  <Bone className="h-3 w-36" />
                </div>
              ))}
            </div>
          </div>

          {/* Row 2: 8-Col 4D Stage + 4-Col Inspector Dock */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="wb-studio-panel flex flex-col overflow-hidden rounded-xl lg:col-span-8">
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
                <Bone className="h-7 w-72 rounded-lg" />
                <Bone className="h-7 w-24 rounded-md" />
              </div>
              <div className="p-4">
                <Bone className="h-[420px] lg:h-[500px] w-full rounded-lg" />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5">
                <Bone className="h-4 w-56" />
                <Bone className="h-7 w-48 rounded-md" />
              </div>
            </div>

            <div className="wb-studio-panel flex flex-col overflow-hidden rounded-xl lg:col-span-4">
              <div className="grid grid-cols-3 gap-2 border-b border-white/[0.06] p-2.5">
                <Bone className="h-7 rounded-md" />
                <Bone className="h-7 rounded-md" />
                <Bone className="h-7 rounded-md" />
              </div>
              <div className="p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-1.5">
                    <Bone className="h-3 w-28" />
                    <Bone className="h-5 w-36" />
                  </div>
                  <Bone className="h-7 w-24 rounded-md" />
                </div>
                <Bone className="h-2 w-full rounded-full" />
                <div className="grid grid-cols-2 gap-3 border-y border-white/[0.06] py-3">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="space-y-1">
                      <Bone className="h-2.5 w-20" />
                      <Bone className="h-4 w-24" />
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <Bone className="h-3 w-36" />
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Bone key={i} className="h-8 w-full rounded-md" />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: 7-Col Telemetry + 5-Col Speculative Futures */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-7">
              <div className="flex items-center justify-between">
                <Bone className="h-4 w-44" />
                <Bone className="h-7 w-44 rounded-md" />
              </div>
              <Bone className="h-[190px] w-full rounded-lg" />
            </div>
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-5">
              <Bone className="h-4 w-48" />
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Bone key={i} className="h-11 w-full rounded-lg" />
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {variant === 'compiler' && (
        <>
          <div className="wb-studio-panel flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 sm:px-4">
            <div className="flex items-center gap-1.5">
              <Bone className="h-8 w-36 rounded-md" />
              <Bone className="h-8 w-32 rounded-md" />
              <Bone className="h-8 w-32 rounded-md" />
            </div>
            <div className="flex items-center gap-2">
              <Bone className="h-8 w-24 rounded-lg" />
              <Bone className="h-8 w-32 rounded-lg" />
            </div>
          </div>

          <div className="wb-studio-panel rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1.5">
                <Bone className="h-5 w-36" />
                <Bone className="h-3.5 w-72" />
              </div>
              <Bone className="h-8 w-56 rounded-lg" />
            </div>
            <Bone className="h-48 w-full rounded-lg" />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-7">
              <Bone className="h-4 w-40" />
              <Bone className="h-64 w-full rounded-lg" />
            </div>
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-5">
              <Bone className="h-4 w-36" />
              <Bone className="h-64 w-full rounded-lg" />
            </div>
          </div>
        </>
      )}

      {variant === 'mesh' && (
        <>
          <div className="wb-studio-panel rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Bone className="h-9 w-9 rounded-lg" />
                <div className="space-y-1.5">
                  <Bone className="h-5 w-44" />
                  <Bone className="h-3 w-64" />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Bone className="h-8 w-24 rounded-lg" />
                <Bone className="h-8 w-28 rounded-lg" />
                <Bone className="h-8 w-32 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Bone key={i} className="h-14 rounded-lg" />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-8">
              <Bone className="h-4 w-44" />
              <Bone className="h-[380px] w-full rounded-lg" />
            </div>
            <div className="wb-studio-panel rounded-xl p-4 space-y-3 lg:col-span-4">
              <Bone className="h-4 w-36" />
              {Array.from({ length: 5 }).map((_, i) => (
                <Bone key={i} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          </div>
        </>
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
