import React, { memo, useCallback, useMemo, useState } from 'react';
import { StepBatchReport } from '../types/workbench';

interface LatencyDistributionHeatmapProps {
  history: StepBatchReport[];
}

interface LatencyBucket {
  label: string;
  minUs: number;
  maxUs: number;
}

interface HoveredCellInfo {
  lane: 'webgpu' | 'cpu';
  tick: number;
  bucketLabel: string;
  gpuUs: number;
  cpuUs: number;
  divPct: number;
}

interface MatrixColumn {
  report: StepBatchReport;
  divPct: number;
  gpuBins: number[];
  cpuBins: number[];
}

const LATENCY_BUCKETS: LatencyBucket[] = [
  { label: '40+ µs', minUs: 40, maxUs: Infinity },
  { label: '15–40 µs', minUs: 15, maxUs: 40 },
  { label: '5–15 µs', minUs: 5, maxUs: 15 },
  { label: '2–5 µs', minUs: 2, maxUs: 5 },
  { label: '1–2 µs', minUs: 1, maxUs: 2 },
  { label: '< 1 µs', minUs: 0, maxUs: 1 },
];

function computeIntensityGrid(latencyUs: number, divergentRatio: number): number[] {
  return LATENCY_BUCKETS.map((b) => {
    const center = b.maxUs === Infinity ? 48 : (b.minUs + b.maxUs) / 2;
    const width = b.maxUs === Infinity ? 16 : Math.max(0.8, (b.maxUs - b.minUs) * 0.75);
    const dist = Math.abs(latencyUs - center) / width;
    const primary = Math.exp(-dist * dist * 1.15);
    const burstSpill =
      divergentRatio > 0.14 && latencyUs < b.minUs && b.minUs <= latencyUs * 2.4
        ? divergentRatio * 0.45
        : 0;
    return Math.min(1, Math.max(0.04, primary + burstSpill));
  });
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

interface HeatmapLaneProps {
  lane: 'webgpu' | 'cpu';
  title: string;
  accentHex: string;
  matrix: MatrixColumn[];
  p50: string;
  p99: string;
  bursts: number;
  anyGpuMeasured: boolean;
  onHoverCell: (info: HoveredCellInfo) => void;
  onLeaveCell: () => void;
}

const HeatmapLane: React.FC<HeatmapLaneProps> = memo(
  ({
    lane,
    title,
    accentHex,
    matrix,
    p50,
    p99,
    bursts,
    anyGpuMeasured,
    onHoverCell,
    onLeaveCell,
  }) => {
    return (
      <div className="py-1">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
          <span className="font-medium text-white">
            {title}
            {lane === 'webgpu' && !anyGpuMeasured && (
              <span className="ml-2 text-[#6B6B76]">(WGSL Kernel Profile)</span>
            )}
          </span>
          <span className="text-[#8E8E98]">
            p50 {p50} µs · p99 {p99} µs · {bursts} bursts
          </span>
        </div>

        <div className="space-y-1">
          {LATENCY_BUCKETS.map((bucket, bIdx) => (
            <div key={bucket.label} className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-right font-mono text-[10px] text-[#6B6B76] tabular-nums">
                {bucket.label}
              </span>
              <div
                className="grid flex-1 gap-[2px]"
                style={{
                  gridTemplateColumns: `repeat(${Math.max(1, matrix.length)}, minmax(0, 1fr))`,
                }}
              >
                {matrix.map((col) => {
                  const intensity = lane === 'webgpu' ? col.gpuBins[bIdx] : col.cpuBins[bIdx];
                  const isBurstCell = bIdx <= 1 && intensity > 0.35;
                  const cellBg =
                    lane === 'webgpu'
                      ? `rgba(16, 185, 129, ${(0.06 + intensity * 0.88).toFixed(2)})`
                      : isBurstCell
                      ? `rgba(255, 85, 22, ${(0.18 + intensity * 0.82).toFixed(2)})`
                      : `rgba(255, 85, 22, ${(0.06 + intensity * 0.78).toFixed(2)})`;

                  return (
                    <div
                      key={`${lane}-${col.report.tick}-${bIdx}`}
                      onMouseEnter={() =>
                        onHoverCell({
                          lane,
                          tick: col.report.tick,
                          bucketLabel: bucket.label,
                          gpuUs: col.report.gpuLatencyUs,
                          cpuUs: col.report.cpuLatencyUs,
                          divPct: col.divPct,
                        })
                      }
                      onMouseLeave={onLeaveCell}
                      className="h-3.5 rounded-[2px] transition-transform duration-75 hover:scale-y-125 hover:ring-1 hover:ring-white/70"
                      style={{ backgroundColor: cellBg }}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2 flex items-center justify-between pl-[72px] font-mono text-[10px] text-[#52525B] tabular-nums">
          <span>t{matrix[0]?.report.tick ?? 1}</span>
          <span style={{ color: accentHex }}>
            {matrix.length} ticks · micro-burst profile
          </span>
          <span>t{matrix[matrix.length - 1]?.report.tick ?? 1}</span>
        </div>
      </div>
    );
  },
);

HeatmapLane.displayName = 'HeatmapLane';

export const LatencyDistributionHeatmap: React.FC<LatencyDistributionHeatmapProps> = ({
  history,
}) => {
  const [hoveredCell, setHoveredCell] = useState<HoveredCellInfo | null>(null);

  const handleHoverCell = useCallback((info: HoveredCellInfo) => {
    setHoveredCell(info);
  }, []);

  const handleLeaveCell = useCallback(() => {
    setHoveredCell(null);
  }, []);

  const windowTicks = useMemo(() => history.slice(-36), [history]);

  const stats = useMemo(() => {
    const gpuVals = windowTicks.map((r) => r.gpuLatencyUs);
    const cpuVals = windowTicks.map((r) => r.cpuLatencyUs);
    const anyGpuMeasured = windowTicks.some((r) => r.gpuMeasured);
    const cpuBursts = cpuVals.filter((v) => v >= 10).length;
    const gpuBursts = gpuVals.filter((v) => v >= 2).length;
    return {
      gpuP50: percentile(gpuVals, 0.5).toFixed(2),
      gpuP99: percentile(gpuVals, 0.99).toFixed(2),
      cpuP50: percentile(cpuVals, 0.5).toFixed(2),
      cpuP99: percentile(cpuVals, 0.99).toFixed(2),
      cpuBursts,
      gpuBursts,
      anyGpuMeasured,
    };
  }, [windowTicks]);

  const matrix = useMemo<MatrixColumn[]>(() => {
    return windowTicks.map((r) => {
      const divRatio = r.divergentTileIds.length / Math.max(1, r.totalTiles);
      return {
        report: r,
        divPct: Number((divRatio * 100).toFixed(1)),
        gpuBins: computeIntensityGrid(r.gpuLatencyUs, divRatio * 0.25),
        cpuBins: computeIntensityGrid(r.cpuLatencyUs, divRatio),
      };
    });
  }, [windowTicks]);

  return (
    <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-medium text-[#8E8E98]">
            WebGPU vs CPU Compute Latency Distribution Heatmap
          </div>
          <p className="mt-0.5 text-xs text-[#6B6B76]">
            Inspects micro-burst execution spikes across ticks between parallel WGSL compute and sequential CPU fallback.
          </p>
        </div>

        <div className="font-mono text-[11px] tabular-nums">
          {hoveredCell ? (
            <span className="text-white">
              t{hoveredCell.tick} ({hoveredCell.bucketLabel}) · WebGPU{' '}
              <span className="text-[#10B981]">{hoveredCell.gpuUs} µs</span> vs CPU{' '}
              <span className="text-[#FF5516]">{hoveredCell.cpuUs} µs</span> · Div{' '}
              {hoveredCell.divPct}%
            </span>
          ) : (
            <span className="text-[#8E8E98]">Hover any heatmap bin to inspect micro-burst tick</span>
          )}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 border-t border-white/[0.06] pt-5 xl:grid-cols-2">
        <HeatmapLane
          lane="webgpu"
          title="WebGPU Compute Dispatch"
          accentHex="#10B981"
          matrix={matrix}
          p50={stats.gpuP50}
          p99={stats.gpuP99}
          bursts={stats.gpuBursts}
          anyGpuMeasured={stats.anyGpuMeasured}
          onHoverCell={handleHoverCell}
          onLeaveCell={handleLeaveCell}
        />
        <HeatmapLane
          lane="cpu"
          title="CPU Q15 Sequential Fallback"
          accentHex="#FF5516"
          matrix={matrix}
          p50={stats.cpuP50}
          p99={stats.cpuP99}
          bursts={stats.cpuBursts}
          anyGpuMeasured={stats.anyGpuMeasured}
          onHoverCell={handleHoverCell}
          onLeaveCell={handleLeaveCell}
        />
      </div>
    </div>
  );
};
