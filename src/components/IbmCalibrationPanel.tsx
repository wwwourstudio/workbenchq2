import React, { useCallback, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';

export interface IbmThermalCompensation {
  qubitBank: 'all' | 'core' | 'ring' | 'edge';
  cryoTempMk: number; // 8.0 to 25.0 mK thermal bath compensation target
  zzNullingKhz: number; // 0 to 120 kHz spectator ZZ crosstalk cancellation
  echoDragGainPct: number; // 0 to 100 % multi-qubit echo + DRAG phase trim
}

export const DEFAULT_IBM_THERMAL_COMPENSATION: IbmThermalCompensation = {
  qubitBank: 'all',
  cryoTempMk: 15.0,
  zzNullingKhz: 48,
  echoDragGainPct: 62,
};

type HistoryWindow = '24h' | '7d' | '30d';
type HistoryMetric = 'gate2q' | 'coherence' | 'readout';

interface CalibrationPoint {
  label: string;
  gate2qPct: number;
  t1Us: number;
  t2Us: number;
  readoutPct: number;
}

interface IbmCalibrationPanelProps {
  backendId: string;
  baseT1Us: number;
  baseGateErrPct: number;
  resilienceLevel: 0 | 1 | 2;
  dynamicalDecoupling: boolean;
  compensation: IbmThermalCompensation;
  onChangeCompensation: (patch: Partial<IbmThermalCompensation>) => void;
  onResetCompensation: () => void;
}

const QUBIT_BANK_PROFILES: Record<
  IbmThermalCompensation['qubitBank'],
  { label: string; shortLabel: string; errFactor: number; t1Factor: number; roFactor: number }
> = {
  all: { label: 'All Heavy-Hex', shortLabel: 'All', errFactor: 1.0, t1Factor: 1.0, roFactor: 1.0 },
  core: { label: 'Q0–Q31 Core', shortLabel: 'Core', errFactor: 0.91, t1Factor: 1.07, roFactor: 0.92 },
  ring: { label: 'Q32–Q95 Ring', shortLabel: 'Ring', errFactor: 1.02, t1Factor: 0.98, roFactor: 1.01 },
  edge: { label: 'Q96+ Edge', shortLabel: 'Edge', errFactor: 1.13, t1Factor: 0.92, roFactor: 1.11 },
};

const BACKEND_SIGNATURES: Record<
  string,
  { gateLabel: string; baseReadoutPct: number; t2Ratio: number; seed: number }
> = {
  ibm_torino: { gateLabel: 'CZ', baseReadoutPct: 1.42, t2Ratio: 0.78, seed: 11 },
  ibm_fez: { gateLabel: 'CZ', baseReadoutPct: 1.18, t2Ratio: 0.81, seed: 23 },
  ibm_marrakesh: { gateLabel: 'CZ', baseReadoutPct: 1.05, t2Ratio: 0.84, seed: 37 },
  ibm_brisbane: { gateLabel: 'ECR', baseReadoutPct: 1.85, t2Ratio: 0.68, seed: 53 },
};

export function computeThermalCompensationEffect(
  baseT1Us: number,
  baseGateErrPct: number,
  compensation: IbmThermalCompensation,
  resilienceLevel: 0 | 1 | 2,
  dynamicalDecoupling: boolean,
) {
  const bank = QUBIT_BANK_PROFILES[compensation.qubitBank];
  // Thermal factor: nominal mixing chamber is 15mK. Compensating lower reduces excited-state thermal leakage;
  // higher mixing-chamber load increases residual thermal population.
  const thermalDeltaMk = compensation.cryoTempMk - 15.0;
  const thermalPopPct = Math.max(
    0.18,
    Math.min(3.4, 0.72 * Math.exp(thermalDeltaMk * 0.115) * (1 - compensation.echoDragGainPct * 0.0028)),
  );

  // ZZ nulling suppresses coherent multi-qubit crosstalk error up to ~22%
  const zzReduction = (compensation.zzNullingKhz / 120) * 0.16;
  // Echo + DRAG phase trim improves coherence & mitigates single/2Q leakage
  const echoGain = (compensation.echoDragGainPct / 100) * (dynamicalDecoupling ? 0.18 : 0.1);
  const resilienceGain = resilienceLevel === 2 ? 0.14 : resilienceLevel === 1 ? 0.07 : 0;

  const thermalPenalty = Math.max(-0.08, thermalDeltaMk * 0.016);
  const netErrMultiplier = Math.max(
    0.58,
    Math.min(1.38, bank.errFactor * (1 + thermalPenalty - zzReduction - echoGain * 0.65 - resilienceGain)),
  );
  const netT1Multiplier = Math.max(
    0.72,
    Math.min(1.34, bank.t1Factor * (1 - thermalPenalty * 0.85 + echoGain * 0.9 + zzReduction * 0.3)),
  );

  const compensatedT1Us = Math.round(Math.max(20, Math.min(420, baseT1Us * netT1Multiplier)));
  const compensatedGateErrPct = Number(
    Math.max(0.08, Math.min(1.8, baseGateErrPct * netErrMultiplier)).toFixed(3),
  );
  const fidelityGainBps = Math.round((baseGateErrPct - compensatedGateErrPct) * 100);

  return {
    compensatedT1Us,
    compensatedGateErrPct,
    thermalPopPct: Number(thermalPopPct.toFixed(2)),
    fidelityGainBps,
    netErrMultiplier,
    netT1Multiplier,
    bank,
  };
}

function generateCalibrationHistory(
  backendId: string,
  windowKey: HistoryWindow,
  baseT1Us: number,
  baseGateErrPct: number,
  bank: { errFactor: number; t1Factor: number; roFactor: number },
): CalibrationPoint[] {
  const sig = BACKEND_SIGNATURES[backendId.toLowerCase()] ?? BACKEND_SIGNATURES.ibm_torino;
  const count = windowKey === '24h' ? 12 : windowKey === '7d' ? 14 : 15;
  const driftScale = windowKey === '24h' ? 0.09 : windowKey === '7d' ? 0.15 : 0.21;
  const points: CalibrationPoint[] = [];

  for (let i = 0; i < count; i += 1) {
    const t = i / Math.max(1, count - 1);
    const waveA = Math.sin(sig.seed * 0.7 + i * 0.85);
    const waveB = Math.cos(sig.seed * 0.35 + i * 1.45);
    // Simulate realistic periodic IBM recalibration dips (fresh cooldown / TLS sweep)
    const recalDip = i % 4 === 3 ? -0.06 : i % 4 === 2 ? 0.05 : 0;

    const errDrift = (waveA * 0.55 + waveB * 0.35 + recalDip) * driftScale;
    const t1Drift = (-waveA * 0.45 + waveB * 0.3 - recalDip * 0.7) * driftScale;
    const roDrift = (waveB * 0.5 - waveA * 0.25 + recalDip * 0.5) * driftScale;

    let label = '';
    if (windowKey === '24h') {
      const hrsAgo = (count - 1 - i) * 2;
      label = hrsAgo === 0 ? 'Now' : `-${hrsAgo}h`;
    } else if (windowKey === '7d') {
      const halfDaysAgo = count - 1 - i;
      label = halfDaysAgo === 0 ? 'Now' : `-${(halfDaysAgo * 0.5).toFixed(halfDaysAgo % 2 === 1 ? 1 : 0)}d`;
    } else {
      const daysAgo = (count - 1 - i) * 2;
      label = daysAgo === 0 ? 'Now' : `-${daysAgo}d`;
    }

    const gate2qPct = Number(
      Math.max(0.1, baseGateErrPct * bank.errFactor * (1 + errDrift + (1 - t) * 0.02)).toFixed(3),
    );
    const t1Us = Math.round(Math.max(25, baseT1Us * bank.t1Factor * (1 + t1Drift)));
    const t2Us = Math.round(Math.max(18, t1Us * (sig.t2Ratio + waveB * 0.04)));
    const readoutPct = Number(
      Math.max(0.45, sig.baseReadoutPct * bank.roFactor * (1 + roDrift)).toFixed(2),
    );

    points.push({ label, gate2qPct, t1Us, t2Us, readoutPct });
  }
  return points;
}

interface RotaryDialProps {
  label: string;
  sublabel: string;
  value: number;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  accentColor: string;
  decimals?: number;
  onChange: (next: number) => void;
}

const RotaryCompensationDial: React.FC<RotaryDialProps> = ({
  label,
  sublabel,
  value,
  defaultValue,
  min,
  max,
  step,
  unit,
  accentColor,
  decimals = 0,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startValue: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clampAndStep = useCallback(
    (raw: number) => {
      const clamped = Math.min(max, Math.max(min, raw));
      const stepped = Math.round((clamped - min) / step) * step + min;
      return Number(Math.min(max, Math.max(min, stepped)).toFixed(decimals));
    },
    [decimals, max, min, step],
  );

  const ratio = Math.min(1, Math.max(0, (value - min) / Math.max(1e-6, max - min)));
  const startAngleDeg = -135;
  const endAngleDeg = 135;
  const angleDeg = startAngleDeg + ratio * (endAngleDeg - startAngleDeg);

  // Arc helper for SVG (radius 30 around center 40,40)
  const cx = 40;
  const cy = 40;
  const r = 30;
  const polarToCartesian = (deg: number, radius = r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  };

  const describeArc = (fromDeg: number, toDeg: number) => {
    const start = polarToCartesian(fromDeg);
    const end = polarToCartesian(toDeg);
    const sweep = toDeg - fromDeg;
    const largeArc = sweep > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startValue: value };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const range = max - min;
    const next = clampAndStep(dragRef.current.startValue + (dy / 110) * range);
    if (next !== value) onChange(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      setDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const coarse = step * 5;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clampAndStep(value + step));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clampAndStep(value - step));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onChange(clampAndStep(value + coarse));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onChange(clampAndStep(value - coarse));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    onChange(clampAndStep(value + dir * step));
  };

  const needleOuter = polarToCartesian(angleDeg, 22);
  const needleInner = polarToCartesian(angleDeg, 10);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="flex flex-col items-center rounded-md border border-white/[0.07] bg-[#111116] px-3 py-2.5">
      <div className="w-full text-center">
        <div className="truncate text-[11px] font-medium text-[#E4E4EA]">{label}</div>
        <div className="truncate text-[9.5px] text-[#7A7A86]">{sublabel}</div>
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value.toFixed(decimals)} ${unit}`}
        title="Drag vertically, scroll, or use arrow keys. Double-click to reset."
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        onWheel={handleWheel}
        onDoubleClick={() => onChange(defaultValue)}
        className={`mt-1.5 select-none rounded-full p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[#FF5516] ${
          dragging ? 'cursor-grabbing' : 'cursor-ns-resize'
        }`}
      >
        <svg viewBox="0 0 80 80" className="h-[76px] w-[76px]">
          {/* Calibration scale ticks */}
          {ticks.map((t) => {
            const deg = startAngleDeg + t * (endAngleDeg - startAngleDeg);
            const p1 = polarToCartesian(deg, 35);
            const p2 = polarToCartesian(deg, 38);
            return (
              <line
                key={t}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            );
          })}

          {/* Track arc */}
          <path
            d={describeArc(startAngleDeg, endAngleDeg)}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="4.5"
            strokeLinecap="round"
          />

          {/* Active arc */}
          {ratio > 0.005 && (
            <path
              d={describeArc(startAngleDeg, angleDeg)}
              fill="none"
              stroke={accentColor}
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          )}

          {/* Knurled instrument dial cap */}
          <circle
            cx={cx}
            cy={cy}
            r="22"
            fill="#0A0A0E"
            stroke={dragging ? accentColor : 'rgba(255,255,255,0.14)'}
            strokeWidth="1.2"
          />
          <circle cx={cx} cy={cy} r="17" fill="#14141B" />

          {/* Indicator needle */}
          <line
            x1={needleInner.x}
            y1={needleInner.y}
            x2={needleOuter.x}
            y2={needleOuter.y}
            stroke={accentColor}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r="3" fill="#2A2A35" />
        </svg>
      </div>

      {/* Numeric readout + compact fine stepper */}
      <div className="mt-1 flex w-full items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => onChange(clampAndStep(value - step))}
          aria-label={`Decrease ${label}`}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-white/[0.08] bg-[#09090D] font-mono text-xs text-[#9CA3AF] transition-colors hover:border-white/25 hover:text-white"
        >
          -
        </button>
        <div className="font-mono text-xs font-semibold text-white tabular-nums">
          {value.toFixed(decimals)}
          <span className="ml-0.5 text-[10px] font-normal text-[#8E8E98]">{unit}</span>
        </div>
        <button
          type="button"
          onClick={() => onChange(clampAndStep(value + step))}
          aria-label={`Increase ${label}`}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-white/[0.08] bg-[#09090D] font-mono text-xs text-[#9CA3AF] transition-colors hover:border-white/25 hover:text-white"
        >
          +
        </button>
      </div>
    </div>
  );
};

export const IbmCalibrationPanel: React.FC<IbmCalibrationPanelProps> = ({
  backendId,
  baseT1Us,
  baseGateErrPct,
  resilienceLevel,
  dynamicalDecoupling,
  compensation,
  onChangeCompensation,
  onResetCompensation,
}) => {
  const [windowKey, setWindowKey] = useState<HistoryWindow>('24h');
  const [metric, setMetric] = useState<HistoryMetric>('gate2q');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const normalizedBackend = backendId.trim().toLowerCase() || 'ibm_torino';
  const sig = BACKEND_SIGNATURES[normalizedBackend] ?? BACKEND_SIGNATURES.ibm_torino;

  const effect = useMemo(
    () =>
      computeThermalCompensationEffect(
        baseT1Us,
        baseGateErrPct,
        compensation,
        resilienceLevel,
        dynamicalDecoupling,
      ),
    [baseT1Us, baseGateErrPct, compensation, resilienceLevel, dynamicalDecoupling],
  );

  const rawPoints = useMemo(
    () =>
      generateCalibrationHistory(
        normalizedBackend,
        windowKey,
        baseT1Us,
        baseGateErrPct,
        effect.bank,
      ),
    [normalizedBackend, windowKey, baseT1Us, baseGateErrPct, effect.bank],
  );

  const compensatedPoints = useMemo(() => {
    const errRatio = effect.netErrMultiplier / effect.bank.errFactor;
    const t1Ratio = effect.netT1Multiplier / effect.bank.t1Factor;
    const roRatio = Math.max(
      0.65,
      Math.min(1.25, 1 + (compensation.cryoTempMk - 15) * 0.015 - (compensation.echoDragGainPct / 100) * 0.14),
    );
    return rawPoints.map((pt) => ({
      label: pt.label,
      gate2qPct: Number(Math.max(0.08, pt.gate2qPct * errRatio).toFixed(3)),
      t1Us: Math.round(Math.max(20, pt.t1Us * t1Ratio)),
      t2Us: Math.round(Math.max(15, pt.t2Us * t1Ratio * 1.03)),
      readoutPct: Number(Math.max(0.35, pt.readoutPct * roRatio).toFixed(2)),
    }));
  }, [rawPoints, effect.netErrMultiplier, effect.netT1Multiplier, effect.bank, compensation.cryoTempMk, compensation.echoDragGainPct]);

  const activeIdx = hoverIdx !== null && hoverIdx < rawPoints.length ? hoverIdx : rawPoints.length - 1;
  const activeRaw = rawPoints[activeIdx];
  const activeComp = compensatedPoints[activeIdx];

  // Chart geometry
  const W = 600;
  const H = 148;
  const padL = 40;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const getSeriesValues = (pts: CalibrationPoint[]) => {
    if (metric === 'gate2q') return pts.map((p) => p.gate2qPct);
    if (metric === 'coherence') return pts.map((p) => p.t1Us);
    return pts.map((p) => p.readoutPct);
  };

  const rawVals = getSeriesValues(rawPoints);
  const compVals = getSeriesValues(compensatedPoints);
  const t2Vals = metric === 'coherence' ? compensatedPoints.map((p) => p.t2Us) : [];
  const allVals = [...rawVals, ...compVals, ...t2Vals];
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = Math.max(metric === 'coherence' ? 24 : 0.12, maxVal - minVal);
  const yMin = Math.max(0, minVal - span * 0.18);
  const yMax = maxVal + span * 0.18;

  const xAt = (i: number) =>
    padL + (i / Math.max(1, rawPoints.length - 1)) * plotW;
  const yAt = (v: number) =>
    padT + plotH - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

  const toPolyline = (vals: number[]) =>
    vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');

  const toAreaPath = (vals: number[]) => {
    if (!vals.length) return '';
    const linePts = vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`).join(' ');
    return `${linePts} L ${xAt(vals.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
  };

  const yTicks = [0, 0.5, 1].map((f) => yMin + f * (yMax - yMin));
  const metricUnit = metric === 'coherence' ? 'µs' : '%';
  const metricDecimals = metric === 'gate2q' ? 2 : metric === 'readout' ? 2 : 0;
  const primaryColor = metric === 'coherence' ? '#22D3EE' : '#FF5516';

  const isModified =
    compensation.qubitBank !== DEFAULT_IBM_THERMAL_COMPENSATION.qubitBank ||
    compensation.cryoTempMk !== DEFAULT_IBM_THERMAL_COMPENSATION.cryoTempMk ||
    compensation.zzNullingKhz !== DEFAULT_IBM_THERMAL_COMPENSATION.zzNullingKhz ||
    compensation.echoDragGainPct !== DEFAULT_IBM_THERMAL_COMPENSATION.echoDragGainPct;

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const clamped = Math.max(padL, Math.min(padL + plotW, relX));
    const idx = Math.round(((clamped - padL) / plotW) * (rawPoints.length - 1));
    setHoverIdx(Math.max(0, Math.min(rawPoints.length - 1, idx)));
  };

  const formatMetricVal = (v: number) => `${v.toFixed(metricDecimals)}${metricUnit}`;
  const activeRawVal = rawVals[activeIdx] ?? 0;
  const activeCompVal = compVals[activeIdx] ?? 0;
  const deltaVal = activeCompVal - activeRawVal;
  const deltaIsGood = metric === 'coherence' ? deltaVal >= 0 : deltaVal <= 0;

  return (
    <div className="mt-3 space-y-3 border-t border-white/[0.07] pt-3">
      {/* Calibration History Graph */}
      <div className="rounded-md border border-white/[0.07] bg-[#0B0B0F] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-white">
              IBM Gate Calibration History · {normalizedBackend}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#8E8E98] tabular-nums">
              <span>{sig.gateLabel} 2Q Native</span>
              <span aria-hidden="true">·</span>
              <span>{effect.bank.label}</span>
              <span aria-hidden="true">·</span>
              <span>Epoch {activeRaw?.label ?? 'Now'}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Metric channel switcher */}
            <div className="flex items-center rounded bg-white/[0.04] p-0.5">
              {(
                [
                  { id: 'gate2q', label: `2Q ${sig.gateLabel} Err` },
                  { id: 'coherence', label: 'T1 / T2' },
                  { id: 'readout', label: 'Readout' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMetric(tab.id)}
                  className={`rounded px-2 py-1 font-mono text-[10px] whitespace-nowrap transition-colors ${
                    metric === tab.id
                      ? 'bg-[#FF5516] text-white'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Horizon switcher */}
            <div className="flex items-center rounded bg-white/[0.04] p-0.5">
              {(['24h', '7d', '30d'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWindowKey(w)}
                  className={`rounded px-2 py-1 font-mono text-[10px] whitespace-nowrap transition-colors ${
                    windowKey === w
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Crosshair HUD readout row */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-y border-white/[0.06] py-1.5 font-mono text-[10.5px] tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#8E8E98]">
              Raw:{' '}
              <span className="text-[#D4D4DC]">{formatMetricVal(activeRawVal)}</span>
            </span>
            <span className="text-[#8E8E98]">
              Compensated:{' '}
              <span className="font-semibold text-white">{formatMetricVal(activeCompVal)}</span>
            </span>
            {metric === 'coherence' && activeComp && (
              <span className="text-[#8E8E98]">
                T2 Echo: <span className="text-cyan-300">{activeComp.t2Us}µs</span>
              </span>
            )}
            <span className={deltaIsGood ? 'text-emerald-400' : 'text-amber-400'}>
              {deltaVal >= 0 ? '+' : ''}
              {deltaVal.toFixed(metricDecimals)}
              {metricUnit}
            </span>
          </div>

          <div className="flex items-center gap-3 text-[10px] text-[#7A7A86]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-[1.5px] w-3 border-t border-dashed border-[#9CA3AF]" />
              Raw Sweep
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-[2px] w-3"
                style={{ backgroundColor: primaryColor }}
              />
              Thermal-Comp
            </span>
          </div>
        </div>

        {/* Precision SVG Dual-Curve History Plot */}
        <div className="mt-2">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-[148px] w-full cursor-crosshair select-none"
            onPointerMove={handleSvgPointerMove}
            onPointerLeave={() => setHoverIdx(null)}
            role="img"
            aria-label={`${normalizedBackend} calibration history chart`}
          >
            <defs>
              <linearGradient id="ibmCalFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primaryColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={primaryColor} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines & Y-axis labels */}
            {yTicks.map((tickVal, idx) => {
              const y = yAt(tickVal);
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="#7A7A86"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                  >
                    {tickVal.toFixed(metric === 'coherence' ? 0 : 2)}
                  </text>
                </g>
              );
            })}

            {/* Subtle gradient fill under compensated curve */}
            <path d={toAreaPath(compVals)} fill="url(#ibmCalFill)" />

            {/* T2 Echo secondary curve when inspecting coherence */}
            {metric === 'coherence' && t2Vals.length > 0 && (
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeOpacity="0.45"
                strokeWidth="1.3"
                strokeDasharray="2 3"
                points={toPolyline(t2Vals)}
              />
            )}

            {/* Raw uncompensated backend trace (dashed) */}
            <polyline
              fill="none"
              stroke="#9CA3AF"
              strokeOpacity="0.65"
              strokeWidth="1.4"
              strokeDasharray="4 3"
              points={toPolyline(rawVals)}
            />

            {/* Thermal-compensated curve (solid) */}
            <polyline
              fill="none"
              stroke={primaryColor}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={toPolyline(compVals)}
            />

            {/* Hairline vertical crosshair */}
            <line
              x1={xAt(activeIdx)}
              y1={padT}
              x2={xAt(activeIdx)}
              y2={padT + plotH}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />

            {/* Active raw & compensated points */}
            <circle
              cx={xAt(activeIdx)}
              cy={yAt(activeRawVal)}
              r="3"
              fill="#0B0B0F"
              stroke="#9CA3AF"
              strokeWidth="1.5"
            />
            <circle
              cx={xAt(activeIdx)}
              cy={yAt(activeCompVal)}
              r="3.8"
              fill={primaryColor}
              stroke="#0B0B0F"
              strokeWidth="1.5"
            />

            {/* X-axis epoch ticks */}
            {rawPoints.map((pt, i) => {
              const show = i === 0 || i === rawPoints.length - 1 || i % 3 === 0;
              if (!show) return null;
              return (
                <text
                  key={`${pt.label}-${i}`}
                  x={xAt(i)}
                  y={H - 6}
                  textAnchor={i === 0 ? 'start' : i === rawPoints.length - 1 ? 'end' : 'middle'}
                  fill={i === activeIdx ? '#FFFFFF' : '#6B6B76'}
                  fontSize="9"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {pt.label}
                </text>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Multi-Qubit Thermal Noise Compensation Dials */}
      <div className="rounded-md border border-white/[0.07] bg-[#0B0B0F] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-white">
              Multi-Qubit Thermal Noise Compensation
            </div>
            <div className="mt-0.5 text-[10px] text-[#8E8E98]">
              Drag dials vertically, scroll, or use arrow keys to tune cryostat thermal bath, ZZ crosstalk nulling, and echo phase trim.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center rounded bg-white/[0.04] p-0.5">
              {(Object.keys(QUBIT_BANK_PROFILES) as Array<IbmThermalCompensation['qubitBank']>).map(
                (bankKey) => (
                  <button
                    key={bankKey}
                    type="button"
                    onClick={() => onChangeCompensation({ qubitBank: bankKey })}
                    className={`rounded px-2 py-1 font-mono text-[10px] whitespace-nowrap transition-colors ${
                      compensation.qubitBank === bankKey
                        ? 'bg-[#FF5516] text-white'
                        : 'text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {QUBIT_BANK_PROFILES[bankKey].shortLabel}
                  </button>
                ),
              )}
            </div>

            {isModified && (
              <button
                type="button"
                onClick={onResetCompensation}
                className="flex items-center gap-1 rounded border border-white/[0.1] bg-[#14141A] px-2 py-1 font-mono text-[10px] text-[#D4D4DC] hover:border-[#FF5516] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* 3 Rotary Dials */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <RotaryCompensationDial
            label="Cryostat Bath Bias"
            sublabel="Mixing-chamber reset model"
            value={compensation.cryoTempMk}
            defaultValue={DEFAULT_IBM_THERMAL_COMPENSATION.cryoTempMk}
            min={8.0}
            max={25.0}
            step={0.5}
            decimals={1}
            unit="mK"
            accentColor="#22D3EE"
            onChange={(cryoTempMk) => onChangeCompensation({ cryoTempMk })}
          />
          <RotaryCompensationDial
            label="ZZ Crosstalk Nulling"
            sublabel="Heavy-hex spectator flux"
            value={compensation.zzNullingKhz}
            defaultValue={DEFAULT_IBM_THERMAL_COMPENSATION.zzNullingKhz}
            min={0}
            max={120}
            step={4}
            decimals={0}
            unit="kHz"
            accentColor="#FF5516"
            onChange={(zzNullingKhz) => onChangeCompensation({ zzNullingKhz })}
          />
          <RotaryCompensationDial
            label="Echo & DRAG Trim"
            sublabel="Multi-qubit phase compensation"
            value={compensation.echoDragGainPct}
            defaultValue={DEFAULT_IBM_THERMAL_COMPENSATION.echoDragGainPct}
            min={0}
            max={100}
            step={2}
            decimals={0}
            unit="%"
            accentColor="#34D399"
            onChange={(echoDragGainPct) => onChangeCompensation({ echoDragGainPct })}
          />
        </div>

        {/* Compensated Output Summary Strip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 font-mono text-[10.5px] tabular-nums">
          <div className="flex flex-wrap items-center gap-3 text-[#9CA3AF]">
            <span>
              Eff. T1: <span className="font-semibold text-cyan-300">{effect.compensatedT1Us} µs</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Eff. 2Q {sig.gateLabel}:{' '}
              <span className="font-semibold text-white">{effect.compensatedGateErrPct.toFixed(2)}%</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Thermal p₁:{' '}
              <span className={effect.thermalPopPct <= 0.85 ? 'text-emerald-400' : 'text-amber-400'}>
                {effect.thermalPopPct.toFixed(2)}%
              </span>
            </span>
          </div>
          <span className={effect.fidelityGainBps >= 0 ? 'text-emerald-400' : 'text-amber-400'}>
            {effect.fidelityGainBps >= 0 ? '+' : ''}
            {effect.fidelityGainBps} bps 2Q gain
          </span>
        </div>
      </div>
    </div>
  );
};
