import React, { useMemo, useState } from 'react';
import { Layers, Play, RotateCcw, Sparkles } from 'lucide-react';
import {
  JEPA_AXIS_LABELS,
  JepaConfig,
  JepaWorldModelState,
} from '../engine/jepaEngine';
import { GateEnvelope } from '../types/workbench';

interface JepaWorldModelSectionProps {
  jepaConfig: JepaConfig;
  jepaState: JepaWorldModelState;
  envelope: GateEnvelope;
  onUpdateConfig: (patch: Partial<JepaConfig>) => void;
  onStepRollout: () => void;
  onInjectPerturbation: () => void;
  onResetEncoders: () => void;
  onSelectJepaKernel: () => void;
}

const MASK_OPTIONS: Array<{ value: 0.25 | 0.5 | 0.75; label: string }> = [
  { value: 0.25, label: 'Mask 25%' },
  { value: 0.5, label: 'Mask 50%' },
  { value: 0.75, label: 'Mask 75%' },
];

const TAU_OPTIONS: Array<{ value: 0.99 | 0.996 | 0.999; label: string }> = [
  { value: 0.99, label: 'τ=0.990' },
  { value: 0.996, label: 'τ=0.996' },
  { value: 0.999, label: 'τ=0.999' },
];

const HORIZON_OPTIONS = [2, 4, 6, 8] as const;

export const JepaWorldModelSection: React.FC<JepaWorldModelSectionProps> = ({
  jepaConfig,
  jepaState,
  envelope,
  onUpdateConfig,
  onStepRollout,
  onInjectPerturbation,
  onResetEncoders,
  onSelectJepaKernel,
}) => {
  const [hoveredAxis, setHoveredAxis] = useState<number | null>(null);

  const axisAbsMax = useMemo(() => {
    let peak = 1024;
    for (let i = 0; i < JEPA_AXIS_LABELS.length; i++) {
      peak = Math.max(
        peak,
        Math.abs(jepaState.predictedLatentQ15[i] ?? 0),
        Math.abs(jepaState.targetLatentQ15[i] ?? 0),
        Math.abs(jepaState.contextLatentQ15[i] ?? 0),
      );
    }
    return peak;
  }, [jepaState.contextLatentQ15, jepaState.predictedLatentQ15, jepaState.targetLatentQ15]);

  const rolloutChartMax = useMemo(() => {
    let peak = Math.max(256, envelope.epsQ15 * 3);
    for (const s of jepaState.rolloutSteps) {
      peak = Math.max(peak, s.predictedEnergyQ15, s.boundQ15);
    }
    return Math.round(peak * 1.12);
  }, [envelope.epsQ15, jepaState.rolloutSteps]);

  const activeAxisIdx = hoveredAxis ?? 0;
  const activePred = jepaState.predictedLatentQ15[activeAxisIdx] ?? 0;
  const activeTarget = jepaState.targetLatentQ15[activeAxisIdx] ?? 0;
  const activeCtx = jepaState.contextLatentQ15[activeAxisIdx] ?? 0;

  return (
    <section className="rounded-xl border border-white/[0.1] bg-[#181A21]/92 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
            <Layers className="h-3.5 w-3.5" />
            <span>JEPA Quantum World Model · Joint-Embedding Predictive Architecture</span>
          </div>
          <h2 className="mt-1 font-display text-base font-semibold text-white">
            Latent-Space Prediction Without Statevector Reconstruction
          </h2>
          <p className="mt-0.5 max-w-3xl text-xs text-[#9499A8]">
            Encodes context tiles via online encoder E_θ and masked target patches via stop-gradient EMA target encoder E_θ̄. Predicts future latent coordinates P_φ(s_x, z) → ŝ_y while filtering raw quantum shot noise and guarding against VICReg representation collapse.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onStepRollout}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#FF5516]/60"
          >
            <Play className="h-3.5 w-3.5 text-[#FF5516]" />
            <span>Step Rollout</span>
          </button>
          <button
            type="button"
            onClick={onInjectPerturbation}
            className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#FF6A33]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Inject Latent Shift</span>
          </button>
          <button
            type="button"
            onClick={onSelectJepaKernel}
            className="rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 font-mono text-[11px] text-[#D4D6DF] transition-colors hover:border-[#FF5516]/60 hover:text-white"
          >
            WGSL JEPA Kernel
          </button>
          <button
            type="button"
            onClick={onResetEncoders}
            className="rounded-lg border border-white/[0.1] bg-[#111319] p-1.5 text-[#9499A8] transition-colors hover:text-white"
            title="Reset JEPA online & EMA encoders"
            aria-label="Reset JEPA encoders"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Hyperparameter Segmented Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3.5">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
          <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5">
            {MASK_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onUpdateConfig({ maskRatio: opt.value })}
                className={`rounded px-2.5 py-1 whitespace-nowrap transition-colors ${
                  jepaConfig.maskRatio === opt.value
                    ? 'bg-[#FF5516] text-white'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5">
            {TAU_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onUpdateConfig({ emaMomentum: opt.value })}
                className={`rounded px-2.5 py-1 whitespace-nowrap transition-colors ${
                  jepaConfig.emaMomentum === opt.value
                    ? 'bg-[#FF5516] text-white font-medium'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5">
            {HORIZON_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onUpdateConfig({ rolloutHorizon: h })}
                className={`rounded px-2.5 py-1 whitespace-nowrap transition-colors ${
                  jepaConfig.rolloutHorizon === h
                    ? 'bg-[#FF5516] text-white font-medium'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                H={h}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] text-[#8E8E98] tabular-nums">
          <span>Tick {jepaState.tick}</span>
          <span aria-hidden="true">·</span>
          <span>Context {jepaState.contextPatchCount} blocks</span>
          <span aria-hidden="true">·</span>
          <span>Target EMA {jepaState.targetPatchCount} blocks</span>
        </div>
      </div>

      {/* 4 Precision KPI Metrics (Unboxed Hairline Dividers) */}
      <div className="mt-4 grid grid-cols-2 divide-y divide-white/[0.06] border-b border-white/[0.08] pb-3.5 font-mono text-xs tabular-nums sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="py-1.5 sm:py-0 sm:pr-4">
          <div className="text-[11px] text-[#8C919F]">Latent Energy D(s_y, ŝ_y)</div>
          <div className="mt-1 text-base font-semibold text-white">
            {jepaState.latentEnergyQ15} <span className="text-xs font-normal text-[#8E8E98]">Q15</span>
          </div>
          <div className="mt-0.5 text-[10.5px] text-emerald-400">
            Cosine alignment {jepaState.latentCosinePct}%
          </div>
        </div>

        <div className="py-1.5 sm:py-0 sm:px-4">
          <div className="text-[11px] text-[#8C919F]">VICReg Collapse Guard</div>
          <div
            className={`mt-1 text-base font-semibold ${
              jepaState.vicregHealthy ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            σ={jepaState.vicregStdQ15}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
            {jepaState.vicregHealthy ? 'Nominal' : 'Low-Var'} · cov {jepaState.vicregCovariancePenalty}
          </div>
        </div>

        <div className="py-1.5 sm:py-0 sm:px-4">
          <div className="text-[11px] text-[#8C919F]">Shot-Noise Invariance</div>
          <div className="mt-1 text-base font-semibold text-[#FF5516]">
            {jepaState.shotNoiseInvariancePct}%
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
            Jitter suppressed vs raw state
          </div>
        </div>

        <div className="py-1.5 sm:py-0 sm:pl-4">
          <div className="text-[11px] text-[#8C919F]">TorchLean Latent Tube</div>
          <div
            className={`mt-1 text-base font-semibold ${
              jepaState.torchLeanLatentBoundPct === 100 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {jepaState.torchLeanLatentBoundPct}%
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
            Bounded across H={jepaConfig.rolloutHorizon} ticks
          </div>
        </div>
      </div>

      {/* Main Split: 8D Latent Alignment Chart + Multi-Step Rollout & Patch Mask Map */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: 8D Latent Coordinate Alignment (s_y_hat vs s_y EMA Target) */}
        <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="text-[#D4D6DF]">8D Q15 Latent Space (ŝ_y Predicted vs s_y EMA Target)</span>
            <div className="flex items-center gap-3 text-[#8C919F] tabular-nums">
              <span className="text-[#FF5516]">■ ŝ_y Pred</span>
              <span className="text-emerald-400">◆ s_y Target EMA</span>
            </div>
          </div>

          <svg
            viewBox="0 0 560 176"
            className="mt-2.5 w-full overflow-visible select-none"
            role="img"
            aria-label="8D JEPA latent embedding alignment chart"
          >
            {/* Zero axis & horizontal guidelines */}
            <line x1="28" y1="22" x2="544" y2="22" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
            <line x1="28" y1="84" x2="544" y2="84" stroke="rgba(255,255,255,0.18)" />
            <line x1="28" y1="146" x2="544" y2="146" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
            <text x="4" y="25" fill="#787D8C" fontSize="9" fontFamily="monospace">
              +{axisAbsMax}
            </text>
            <text x="16" y="87" fill="#787D8C" fontSize="9" fontFamily="monospace">
              0
            </text>
            <text x="4" y="149" fill="#787D8C" fontSize="9" fontFamily="monospace">
              -{axisAbsMax}
            </text>

            {JEPA_AXIS_LABELS.map((label, idx) => {
              const pred = jepaState.predictedLatentQ15[idx] ?? 0;
              const target = jepaState.targetLatentQ15[idx] ?? 0;
              const colX = 42 + idx * 63;
              const predH = Math.round((Math.abs(pred) / axisAbsMax) * 58);
              const predY = pred >= 0 ? 84 - predH : 84;
              const targetY = 84 - Math.round((target / axisAbsMax) * 58);
              const isSelected = idx === activeAxisIdx;

              return (
                <g
                  key={label}
                  onMouseEnter={() => setHoveredAxis(idx)}
                  onClick={() => setHoveredAxis(idx)}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${label} latent axis`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setHoveredAxis(idx);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  <rect
                    x={colX - 8}
                    y={14}
                    width={54}
                    height={146}
                    rx={4}
                    fill={isSelected ? 'rgba(255,255,255,0.04)' : 'transparent'}
                  />
                  {/* Predicted bar */}
                  <rect
                    x={colX + 6}
                    y={predY}
                    width={22}
                    height={Math.max(2, predH)}
                    rx={2}
                    fill="#FF5516"
                    fillOpacity={isSelected ? 0.95 : 0.72}
                  />
                  {/* EMA target diamond marker */}
                  <polygon
                    points={`${colX + 17},${targetY - 5} ${colX + 23},${targetY} ${colX + 17},${targetY + 5} ${colX + 11},${targetY}`}
                    fill="#34D399"
                    stroke="#0B0D12"
                    strokeWidth="1"
                  />
                  <text
                    x={colX + 17}
                    y="168"
                    textAnchor="middle"
                    fill={isSelected ? '#FFFFFF' : '#8C919F'}
                    fontSize="9.5"
                    fontFamily="monospace"
                  >
                    {label}
                  </text>
                </g>
              );
            })}
          </svg>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 font-mono text-[11px] tabular-nums">
            <span className="text-white">
              Axis {JEPA_AXIS_LABELS[activeAxisIdx]}: s_x={activeCtx}
            </span>
            <span className="text-[#FF5516]">ŝ_y={activePred}</span>
            <span className="text-emerald-400">s_y(EMA)={activeTarget}</span>
            <span className="text-[#8C919F]">|Δ|={Math.abs(activeTarget - activePred)} Q15</span>
          </div>
        </div>

        {/* Right: Multi-Step Latent Horizon Rollout & 32-Patch Context/Target Bitmap */}
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111319] p-3.5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-[#D4D6DF]">Latent Rollout Energy vs TorchLean Bound</span>
              <span className="text-[#8C919F] tabular-nums">1..{jepaConfig.rolloutHorizon} ticks</span>
            </div>

            <svg
              viewBox="0 0 360 112"
              className="mt-2 w-full overflow-visible"
              role="img"
              aria-label="Multi-step JEPA latent rollout energy vs formal bound"
            >
              <line x1="24" y1="16" x2="348" y2="16" stroke="rgba(255,255,255,0.06)" strokeDasharray="2 3" />
              <line x1="24" y1="90" x2="348" y2="90" stroke="rgba(255,255,255,0.14)" />
              {jepaState.rolloutSteps.length > 1 && (
                <>
                  {/* TorchLean upper latent bound curve */}
                  <polyline
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    points={jepaState.rolloutSteps
                      .map((step, i) => {
                        const x = 34 + (i / Math.max(1, jepaState.rolloutSteps.length - 1)) * 304;
                        const y = 90 - (step.boundQ15 / rolloutChartMax) * 72;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {/* Predicted JEPA rollout energy curve */}
                  <polyline
                    fill="none"
                    stroke="#FF5516"
                    strokeWidth="2"
                    points={jepaState.rolloutSteps
                      .map((step, i) => {
                        const x = 34 + (i / Math.max(1, jepaState.rolloutSteps.length - 1)) * 304;
                        const y = 90 - (step.predictedEnergyQ15 / rolloutChartMax) * 72;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {jepaState.rolloutSteps.map((step, i) => {
                    const x = 34 + (i / Math.max(1, jepaState.rolloutSteps.length - 1)) * 304;
                    const y = 90 - (step.predictedEnergyQ15 / rolloutChartMax) * 72;
                    return (
                      <g key={step.stepOffset}>
                        <circle
                          cx={x}
                          cy={y}
                          r="3.2"
                          fill={step.withinBound ? '#FF5516' : '#F43F5E'}
                          stroke="#111319"
                          strokeWidth="1"
                        />
                        <text
                          x={x}
                          y="105"
                          textAnchor="middle"
                          fill="#787D8C"
                          fontSize="9"
                          fontFamily="monospace"
                        >
                          t+{step.stepOffset}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
          </div>

          {/* 32-Patch Spatio-Temporal Mask Partition */}
          <div className="border-t border-white/[0.06] pt-2.5">
            <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8C919F]">
              <span>4D Tile Block Masking (32 Patches)</span>
              <span>Context · Masked Target · Shift</span>
            </div>
            <div className="mt-2 grid grid-cols-8 gap-1 sm:grid-cols-[repeat(16,minmax(0,1fr))]">
              {jepaState.patchMaskBitmap.map((kind, idx) => (
                <div
                  key={idx}
                  title={
                    kind === 0
                      ? `Patch #${idx}: Context M_x`
                      : kind === 2
                      ? `Patch #${idx}: Masked Target M_y (High Latent Surprise)`
                      : `Patch #${idx}: Masked Target M_y (Nominal EMA)`
                  }
                  className={`h-3.5 rounded-[2px] border ${
                    kind === 0
                      ? 'border-white/[0.08] bg-[#1C2029]'
                      : kind === 2
                      ? 'border-[#FF5516]/80 bg-[#FF5516]'
                      : 'border-emerald-500/45 bg-emerald-500/25'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
