import React, { useId, useMemo } from 'react';
import { Link2, Orbit } from 'lucide-react';
import type { ErEprAuditResult, GateEnvelope, ReggeCurvatureReport, TileFrame4D } from '../../types/workbench';
import {
  computeSurpriseField,
  decodeFreeWillFrame,
  type FreeWillFrame,
  freeWillFrameBytes,
  linkBlackHoles,
} from '../../engine/surpriseSpacetime';

interface SurpriseSpacetimePanelProps {
  tiles: TileFrame4D[];
  anchorTileIds: number[];
  envelope: GateEnvelope;
  regge: ReggeCurvatureReport;
  erEprCheck: ErEprAuditResult;
  estimatedCycleNs: number;
  surpriseFrames: FreeWillFrame[];
  surpriseHistory: number[];
  dynamicsPredictor?: {
    enabled: boolean;
    samples: number;
    periodTicks: number | null;
    prior?: { savedAt: number; samples: number; periodTicks: number | null; inUse: boolean } | null;
  };
  onToggleDynamics?: (enabled: boolean) => void;
  onUseDynamicsPrior?: (use: boolean) => void;
  onForgetDynamicsPrior?: () => void;
  overlayOn: boolean;
  onToggleOverlay: () => void;
  onSelectTile: (tileId: number) => void;
}

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  const gradId = useId();
  if (values.length < 2) {
    return (
      <div className="flex h-11 items-center font-mono text-[10.5px] text-[#7E89A1]">
        Step stream to plot curvature.
      </div>
    );
  }
  const w = 240;
  const h = 44;
  const max = Math.max(...values, 0.001);
  const min = Math.min(...values, 0);
  const span = Math.max(0.001, max - min);
  const coords = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 3 - ((v - min) / span) * (h - 7);
    return { x, y };
  });
  const linePts = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPts = `0,${h} ${linePts} ${w},${h}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-11 w-full" aria-label="Mean curvature over recent ticks">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ff4d00" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ff4d00" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPts} fill={`url(#${gradId})`} />
      <polyline points={linePts} fill="none" stroke="#ff6e30" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

export const SurpriseSpacetimePanel: React.FC<SurpriseSpacetimePanelProps> = ({
  tiles,
  anchorTileIds,
  envelope,
  regge,
  erEprCheck,
  estimatedCycleNs,
  surpriseFrames,
  surpriseHistory,
  dynamicsPredictor,
  onToggleDynamics,
  onUseDynamicsPrior,
  onForgetDynamicsPrior,
  overlayOn,
  onToggleOverlay,
  onSelectTile,
}) => {
  const field = useMemo(
    () => computeSurpriseField(tiles, anchorTileIds, envelope.epsQ15, { maxHotspots: 6 }),
    [tiles, anchorTileIds, envelope.epsQ15],
  );
  const links = useMemo(
    () => linkBlackHoles(surpriseFrames.map(decodeFreeWillFrame), tiles, field.hotspots.map((h) => h.tileId)),
    [surpriseFrames, tiles, field.hotspots],
  );
  const memory = useMemo(() => {
    let sparse = 0;
    let dense = 0;
    let events = 0;
    let slots = 0;
    for (const f of surpriseFrames) {
      const b = freeWillFrameBytes(f);
      sparse += b.sparse;
      dense += b.dense;
      events += f.idx.length;
      slots += f.n;
    }
    return { sparse, dense, events, slots };
  }, [surpriseFrames]);

  const trend = useMemo(() => {
    if (surpriseHistory.length < 8) return null;
    const k = Math.min(8, Math.floor(surpriseHistory.length / 2));
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const first = avg(surpriseHistory.slice(0, k));
    const last = avg(surpriseHistory.slice(-k));
    return first > 0 ? ((first - last) / first) * 100 : 0;
  }, [surpriseHistory]);

  const flat = regge.flatnessPct ?? field.flatnessPct;
  const linkedIds = new Set(links.flatMap((l) => [l.tileA, l.tileB]));

  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display text-sm font-semibold text-white">Surprise Spacetime</div>
          <p className="mt-0.5 text-[11px] text-[#8E98B0]">
            Curvature tracks model misses (|actual − pred| / ε).
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleOverlay}
          className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md border px-2.5 font-mono text-[10.5px] transition-colors ${
            overlayOn
              ? 'border-[#ff4d00]/60 bg-[#ff4d00]/18 font-medium text-white'
              : 'border-white/[0.1] bg-[#090D1A] text-[#C8CCD8] hover:border-[#ff4d00]/50'
          }`}
        >
          {overlayOn ? 'Heatmap ON' : 'Heatmap OFF'}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="wb-lattice-subcard px-2.5 py-2">
          <div className="text-[10.5px] text-[#8E98B0]">Flatness</div>
          <div className="font-mono text-base font-semibold tabular-nums text-white">{flat.toFixed(0)}%</div>
          <div className="font-mono text-[10px] text-[#78829A]">within ε</div>
        </div>
        <div className="wb-lattice-subcard px-2.5 py-2">
          <div className="text-[10.5px] text-[#8E98B0]">Curvature</div>
          <div className="font-mono text-base font-semibold tabular-nums text-white">{regge.meanRicciScalar.toFixed(2)}</div>
          <div className="font-mono text-[10px] text-[#78829A]">× ε / link</div>
        </div>
        <div className="wb-lattice-subcard px-2.5 py-2">
          <div className="text-[10.5px] text-[#8E98B0]">Trend</div>
          <div className={`font-mono text-base font-semibold tabular-nums ${trend !== null && trend >= 0 ? 'text-emerald-300' : 'text-white'}`}>
            {trend === null ? '—' : `${trend >= 0 ? '−' : '+'}${Math.abs(trend).toFixed(0)}%`}
          </div>
          <div className="font-mono text-[10px] text-[#78829A]">
            {trend === null ? '8+ ticks' : trend >= 0 ? 'flattening' : 'curving'}
          </div>
        </div>
      </div>

      <div className="wb-lattice-subcard px-3 pt-2 pb-1.5">
        <div className="flex items-center justify-between font-mono text-[10.5px] text-[#7E89A1]">
          <span>Curvature ({surpriseHistory.length} ticks)</span>
          <span>max {regge.maxCurvatureCurvedLink.toFixed(2)}</span>
        </div>
        <Sparkline values={surpriseHistory} />
      </div>

      {dynamicsPredictor && onToggleDynamics && (
        <div className="wb-lattice-subcard flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-white">Rhythm predictor</div>
            <div className="truncate font-mono text-[10.5px] text-[#7E89A1]">
              {!dynamicsPredictor.enabled
                ? 'Off (last-value hold)'
                : dynamicsPredictor.samples < 3
                  ? 'Calibrating…'
                  : dynamicsPredictor.periodTicks
                    ? `Period ≈ ${dynamicsPredictor.periodTicks} ticks`
                    : 'Tracking drift'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={dynamicsPredictor.enabled}
            aria-label="Rhythm predictor"
            onClick={() => onToggleDynamics(!dynamicsPredictor.enabled)}
            className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
              dynamicsPredictor.enabled ? 'border-[#ff4d00] bg-[#ff4d00]' : 'border-white/[0.12] bg-[#090D1A]'
            }`}
          >
            <span
              className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-all ${
                dynamicsPredictor.enabled ? 'left-[18px]' : 'left-0.5 opacity-60'
              }`}
            />
          </button>
        </div>
      )}

      {dynamicsPredictor?.prior && dynamicsPredictor.enabled && (
        <div className="wb-lattice-subcard space-y-1.5 px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white">Start from the Gym</div>
              <div className="truncate font-mono text-[10.5px] text-[#7E89A1]">
                {dynamicsPredictor.prior.periodTicks
                  ? `Prior rhythm ${dynamicsPredictor.prior.periodTicks} ticks`
                  : 'Prior drift, no clear rhythm'}
                {` · ${dynamicsPredictor.prior.samples} samples · saved ${new Date(dynamicsPredictor.prior.savedAt).toLocaleDateString()}`}
              </div>
            </div>
            {onUseDynamicsPrior && (
              <button
                type="button"
                role="switch"
                aria-checked={dynamicsPredictor.prior.inUse}
                aria-label="Start new universes from the Gym prior"
                onClick={() => onUseDynamicsPrior(!dynamicsPredictor.prior?.inUse)}
                className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
                  dynamicsPredictor.prior.inUse
                    ? 'border-[#ff4d00] bg-[#ff4d00]'
                    : 'border-white/[0.12] bg-[#090D1A]'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-all ${
                    dynamicsPredictor.prior.inUse ? 'left-[18px]' : 'left-0.5 opacity-60'
                  }`}
                />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#78829A]">
            <span>Learned in the Gym, kept on this device. Each universe still adapts on its own.</span>
            {onForgetDynamicsPrior && (
              <button
                type="button"
                onClick={onForgetDynamicsPrior}
                className="shrink-0 rounded px-1.5 py-0.5 text-[#9AA0B0] hover:text-[#ff6e30] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ff4d00]"
              >
                Forget
              </button>
            )}
          </div>
        </div>
      )}

      <div className="wb-lattice-subcard px-3 py-2">
        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
          <span className="text-[#8E98B0]">Free-will compaction</span>
          <span className="text-emerald-300">
            {memory.slots > 0 ? `${(100 - (memory.events / memory.slots) * 100).toFixed(0)}% silent` : '—'}
          </span>
        </div>
        <div className="mt-0.5 font-mono text-[10.5px] text-[#7E89A1]">
          {memory.events} events / {surpriseFrames.length} ticks · {memory.sparse.toLocaleString()} B vs {memory.dense.toLocaleString()} B
          {memory.dense > 0 && memory.sparse > 0 ? ` (${(memory.dense / memory.sparse).toFixed(1)}×)` : ''}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-medium text-white">
            <Orbit className="h-3.5 w-3.5 text-[#ff6e30]" />
            Surprise wells
          </div>
          <span className="font-mono text-[10.5px] text-[#7E89A1]">Click to focus</span>
        </div>
        {field.hotspots.length === 0 ? (
          <div className="wb-lattice-subcard px-3 py-2 font-mono text-[10.5px] text-[#7E89A1]">
            Lattice is flat.
          </div>
        ) : (
          <ul className="wb-lattice-subcard divide-y divide-white/[0.05]">
            {field.hotspots.map((h) => (
              <li key={h.tileId}>
                <button
                  type="button"
                  onClick={() => onSelectTile(h.tileId)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-white/[0.04]"
                >
                  <span className="text-[#C8CCD8]">
                    Tile #{h.tileId}
                    <span className="ml-1.5 text-[#7E89A1]">
                      ({h.coord[0]},{h.coord[1]},{h.coord[2]})
                    </span>
                    {linkedIds.has(h.tileId) && <Link2 className="ml-1.5 inline h-3 w-3 text-[#ff6e30]" aria-label="Linked well" />}
                  </span>
                  <span className="text-[#ff6e30]">{h.surprise.toFixed(2)}× ε</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-medium text-white">
            <Link2 className="h-3.5 w-3.5 text-[#ff6e30]" />
            Correlated bridges
          </div>
          <span className="font-mono text-[10.5px] text-[#7E89A1]">
            {links.length} · |r| ≥ 0.6
          </span>
        </div>
        {links.length === 0 ? (
          <div className="wb-lattice-subcard px-3 py-2 font-mono text-[10.5px] text-[#7E89A1]">
            {surpriseFrames.length < 4 ? 'Collecting history…' : 'No correlated wells.'}
          </div>
        ) : (
          <ul className="wb-lattice-subcard divide-y divide-white/[0.05]">
            {links.slice(0, 5).map((l) => (
              <li
                key={`${l.tileA}-${l.tileB}`}
                className="flex items-center justify-between px-3 py-1.5 font-mono text-[11px] tabular-nums"
              >
                <span className="text-[#C8CCD8]">
                  #{l.tileA} ⟷ #{l.tileB}
                </span>
                <span className="text-white">
                  r = {l.correlation >= 0 ? '+' : ''}
                  {l.correlation.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className="divide-y divide-white/[0.06] border-y border-white/[0.06] font-mono text-[11px] tabular-nums">
        <div className="flex items-center justify-between py-1.5">
          <dt className="text-[#8E98B0]">Action S ({regge.linkCount ?? field.linkCount} links)</dt>
          <dd className="text-white">{regge.totalAction.toFixed(1)}</dd>
        </div>
        <div className="flex items-center justify-between py-1.5">
          <dt className="text-[#8E98B0]">Mesh pair integrity</dt>
          <dd className={erEprCheck.integrityPct >= 95 ? 'text-emerald-300' : 'text-amber-300'}>
            {erEprCheck.integrityPct.toFixed(1)}% ({erEprCheck.sampledPairs - erEprCheck.failedPairs}/{erEprCheck.sampledPairs})
          </dd>
        </div>
        <div className="flex items-center justify-between py-1.5">
          <dt className="text-[#8E98B0]">Zeno horizon</dt>
          <dd className={regge.zenoAdmissible ? 'text-white' : 'text-rose-400'}>
            {estimatedCycleNs} / {regge.zenoHorizonBoundNs * 2} ns
          </dd>
        </div>
      </dl>
    </div>
  );
};
