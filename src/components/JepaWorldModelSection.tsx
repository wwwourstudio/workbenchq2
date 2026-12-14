import React, { useMemo, useState } from 'react';
import { Layers, Play, RotateCcw, Sparkles } from 'lucide-react';
import {
  JEPA_AXIS_LABELS,
  JepaConfig,
  JepaMaskMode,
  JepaWorldModelState,
} from '../engine/jepaEngine';
import { GateEnvelope } from '../types/workbench';
import { Button, Disclosure, Panel, PanelHeader, Segmented, Stat, StatRow } from './neural/NeuralUi';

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

const MASK_MODE_OPTIONS: Array<{ value: JepaMaskMode; label: string; title: string }> = [
  { value: 'spacetime', label: 'Spacetime tubes', title: 'Hide whole regions of space across two time slabs' },
  { value: 'surprise', label: 'Surprise first', title: 'Curriculum: hide the tiles the model gets most wrong' },
  { value: 'blocks', label: 'Tile blocks', title: 'Original rotating 4-tile blocks' },
];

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
    <Panel>
      <PanelHeader
        icon={<Layers className="h-4 w-4" />}
        title="World model"
        description="Predicts where your quantum system is heading in a compact 8-number latent space, instead of rebuilding the full state. Step it forward or shake it to see how well it tracks."
        actions={
          <>
            <Button variant="primary" icon={<Play className="h-3.5 w-3.5" />} onClick={onStepRollout}>
              Step forward
            </Button>
            <Button icon={<Sparkles className="h-3.5 w-3.5" />} onClick={onInjectPerturbation}>
              Inject shift
            </Button>
            <Button
              variant="ghost"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={onResetEncoders}
              title="Reset JEPA online & EMA encoders"
              aria-label="Reset JEPA encoders"
            >
              Reset
            </Button>
          </>
        }
      />

      <div className="mt-5">
        <StatRow>
          <Stat
            label="Prediction match"
            value={`${jepaState.latentCosinePct}%`}
            hint={`energy ${jepaState.latentEnergyQ15} Q15`}
            tone={jepaState.latentCosinePct >= 90 ? 'positive' : 'warning'}
          />
          <Stat
            label="Collapse guard"
            value={jepaState.vicregHealthy ? 'Healthy' : 'Low variance'}
            hint={`σ ${jepaState.vicregStdQ15} · cov ${jepaState.vicregCovariancePenalty}`}
            tone={jepaState.vicregHealthy ? 'positive' : 'warning'}
          />
          <Stat label="Shot-noise filtered" value={`${jepaState.shotNoiseInvariancePct}%`} hint="jitter suppressed" />
          <Stat
            label="Stays in bound"
            value={`${jepaState.torchLeanLatentBoundPct}%`}
            hint={`over ${jepaConfig.rolloutHorizon} ticks`}
            tone={jepaState.torchLeanLatentBoundPct === 100 ? 'positive' : 'warning'}
          />
        </StatRow>
      </div>

      <Disclosure
        className="mt-4"
        title="Training settings"
        summary={`${jepaConfig.maskMode ?? 'blocks'} mask ${Math.round(jepaConfig.maskRatio * 100)}% · τ ${jepaConfig.emaMomentum} · horizon ${jepaConfig.rolloutHorizon} · tick ${jepaState.tick}`}
      >
        <div className="mb-4">
          <div className="mb-1.5 text-[11.5px] text-[#8E94A4]">What to hide</div>
          <Segmented
            ariaLabel="Mask mode"
            size="sm"
            value={jepaConfig.maskMode ?? 'blocks'}
            onChange={(v) => onUpdateConfig({ maskMode: v })}
            options={MASK_MODE_OPTIONS}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="mb-1.5 text-[11.5px] text-[#8E94A4]">Masked share of input</div>
            <Segmented
              ariaLabel="Mask ratio"
              mono
              size="sm"
              value={jepaConfig.maskRatio}
              onChange={(v) => onUpdateConfig({ maskRatio: v })}
              options={MASK_OPTIONS.map((o) => ({ value: o.value, label: o.label.replace('Mask ', '') }))}
            />
          </div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-[#8E94A4]">Target smoothing (EMA τ)</div>
            <Segmented
              ariaLabel="EMA momentum"
              mono
              size="sm"
              value={jepaConfig.emaMomentum}
              onChange={(v) => onUpdateConfig({ emaMomentum: v })}
              options={TAU_OPTIONS.map((o) => ({ value: o.value, label: o.label.replace('τ=', '') }))}
            />
          </div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-[#8E94A4]">Look-ahead (ticks)</div>
            <Segmented
              ariaLabel="Rollout horizon"
              mono
              size="sm"
              value={jepaConfig.rolloutHorizon}
              onChange={(v) => onUpdateConfig({ rolloutHorizon: v })}
              options={HORIZON_OPTIONS.map((h) => ({ value: h, label: String(h) }))}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] tabular-nums text-[#7E8494]">
            {jepaState.contextPatchCount} context blocks · {jepaState.targetPatchCount} target blocks
          </span>
          <Button size="sm" onClick={onSelectJepaKernel}>
            Benchmark the JEPA GPU kernel
          </Button>
        </div>
      </Disclosure>

      {/* Main Split: 8D Latent Alignment Chart + Multi-Step Rollout & Patch Mask Map */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: 8D Latent Coordinate Alignment (s_y_hat vs s_y EMA Target) */}
        <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="text-[#D4D6DF]">Predicted vs target, per latent axis</span>
            <div className="flex items-center gap-3 text-[#8C919F] tabular-nums">
              <span className="text-emphasis">■ ŝ_y Pred</span>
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
                    fill="#ff4d00"
                    fillOpacity={isSelected ? 0.95 : 0.72}
                  />
                  {/* EMA target diamond marker */}
                  <polygon
                    points={`${colX + 17},${targetY - 5} ${colX + 23},${targetY} ${colX + 17},${targetY + 5} ${colX + 11},${targetY}`}
                    fill="#9ABFAA"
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
            <span className="text-emphasis">ŝ_y={activePred}</span>
            <span className="text-emerald-400">s_y(EMA)={activeTarget}</span>
            <span className="text-[#8C919F]">|Δ|={Math.abs(activeTarget - activePred)} Q15</span>
          </div>
        </div>

        {/* Right: Multi-Step Latent Horizon Rollout & 32-Patch Context/Target Bitmap */}
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111319] p-3.5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-[#D4D6DF]">Prediction error vs proven bound</span>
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
                    stroke="#9ABFAA"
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
                    stroke="#ff4d00"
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
                          fill={step.withinBound ? '#ff4d00' : '#B77C79'}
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
              <span>Which patches the model sees vs predicts</span>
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
                      ? 'border-line-strong bg-accent-muted'
                      : 'border-emerald-500/45 bg-emerald-500/25'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
};
