import React, { useMemo, useState } from 'react';
import { StepBatchReport } from '../types/workbench';
import { TelemetrySeriesConfig, WebGpuTelemetryGraph } from './WebGpuTelemetryGraph';

interface OverviewTelemetryD3ChartProps {
  history: StepBatchReport[];
  epsQ15: number;
}

export const OverviewTelemetryD3Chart: React.FC<OverviewTelemetryD3ChartProps> = ({
  history,
  epsQ15,
}) => {
  const [inspectedIdx, setInspectedIdx] = useState<number | null>(null);
  const [metricView, setMetricView] = useState<'gating' | 'latency'>('gating');

  const slice = useMemo(() => history.slice(-128), [history]);
  const ticks = useMemo(() => slice.map((r) => r.tick), [slice]);

  const series = useMemo<TelemetrySeriesConfig[]>(() => {
    if (metricView === 'latency') {
      return [
        {
          id: 'gpu_us',
          label: 'WebGPU Pass',
          color: '#22D3EE',
          unit: ' µs',
          decimals: 1,
          areaFill: true,
          values: slice.map((r) =>
            Number((r.gpuLatencyUs > 0 ? r.gpuLatencyUs : r.executionUs).toFixed(2)),
          ),
        },
        {
          id: 'cpu_us',
          label: 'CPU Parity',
          color: '#FF5516',
          unit: ' µs',
          decimals: 1,
          values: slice.map((r) =>
            Number((r.cpuLatencyUs > 0 ? r.cpuLatencyUs : r.executionUs * 1.4).toFixed(2)),
          ),
        },
      ];
    }

    return [
      {
        id: 'savings',
        label: 'QPU Savings',
        color: '#10B981',
        unit: '%',
        decimals: 1,
        areaFill: true,
        values: slice.map((r) => Number(r.savingsPct.toFixed(2))),
      },
      {
        id: 'divergence',
        label: 'Q15 Divergence',
        color: '#FF5516',
        unit: '%',
        decimals: 1,
        areaFill: true,
        values: slice.map((r) =>
          Number(((r.divergentTileIds.length / Math.max(1, r.totalTiles)) * 100).toFixed(2)),
        ),
      },
    ];
  }, [metricView, slice]);

  const active =
    inspectedIdx !== null && slice[inspectedIdx]
      ? slice[inspectedIdx]
      : slice[slice.length - 1] ?? null;

  return (
    <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 sm:p-6">
      <WebGpuTelemetryGraph
        title="Real-Time WebGPU Pipeline Telemetry Stream"
        subtitle={
          active
            ? `Window: ${slice.length}/128 ticks · eps=${epsQ15} Q15 · RMSE ${active.rmseQ15} Q15 · ${active.divergentTileIds.length}/${active.totalTiles} divergent tiles`
            : `Window: ${slice.length}/128 ticks · eps=${epsQ15} Q15`
        }
        ticks={ticks}
        series={series}
        yUnit={metricView === 'latency' ? 'µs' : '%'}
        fixedYDomain={metricView === 'gating' ? [0, 100] : undefined}
        height={224}
        onInspectIndex={setInspectedIdx}
        headerRight={
          <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#101218] p-0.5 font-mono text-[10.5px]">
            <button
              type="button"
              onClick={() => setMetricView('gating')}
              className={`rounded px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                metricView === 'gating'
                  ? 'bg-[#FF5516] font-semibold text-white'
                  : 'text-[#8C919F] hover:text-white'
              }`}
            >
              Gating &amp; Drift
            </button>
            <button
              type="button"
              onClick={() => setMetricView('latency')}
              className={`rounded px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                metricView === 'latency'
                  ? 'bg-[#FF5516] font-semibold text-white'
                  : 'text-[#8C919F] hover:text-white'
              }`}
            >
              WebGPU Latency
            </button>
          </div>
        }
      />
    </div>
  );
};
