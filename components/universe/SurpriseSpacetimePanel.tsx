import React, { useMemo } from 'react';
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
  dynamicsPredictor?: { enabled: boolean; samples: number; periodTicks: number | null };
  onToggleDynamics?: (enabled: boolean) => void;
  overlayOn: boolean;
  onToggleOverlay: () => void;
  onSelectTile: (tileId: number) => void;
}

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 2) {
    return <div className="flex h-12 items-center font-mono text-[10.5px] text-[#7E8494]">Step the stream to draw the trend.</div>;
  }
  const w = 240;
  const h = 48;
  const max = Math.max(...values, 0.001);
  const min = Math.min(...values, 0);
  const span = Math.max(0.001, max - min);
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-12 w-full" aria-label="Mean curvature over recent ticks">
      <polyline points={pts.join(' ')} fill="none" stroke="var(--color-accent-muted)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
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
  overlayOn,
  onToggleOverlay,
  onSelectTile,
}) => {
  const field = useMemo(
    () => computeSurpriseField(tiles, anchorTileIds, envelope.epsQ15, { maxHotspots: 8 }),
    [tiles, anchorTileIds, envelope.epsQ15],
  );
  // ER=EPR links are computed from free-will events only: what the model failed to predict.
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
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display text-sm font-semibold text-white">Surprise Spacetime</div>
          <p className="mt-0.5 text-[11.5px] leading-snug text-[#8C919F]">
            Curvature is where the world model's predictions miss. Training flattens it.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleOverlay}
          className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md border px-2.5 font-mono text-[10.5px] transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
            overlayOn ? 'border-line-strong bg-tint text-white' : 'border-white/[0.1] bg-[#0B0D12] text-[#C8CCD8]'
          }`}
        >
          {overlayOn ? 'Heatmap on' : 'Show heatmap'}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <div className="text-[11px] text-[#8E94A4]">Flatness</div>
          <div className="font-mono text-[17px] font-semibold tabular-nums text-white">{flat.toFixed(0)}%</div>
          <div className="font-mono text-[10.5px] text-[#7E8494]">tiles within ε</div>
        </div>
        <div>
          <div className="text-[11px] text-[#8E94A4]">Mean curvature</div>
          <div className="font-mono text-[17px] font-semibold tabular-nums text-white">{regge.meanRicciScalar.toFixed(2)}</div>
          <div className="font-mono text-[10.5px] text-[#7E8494]">× ε per link</div>
        </div>
        <div>
          <div className="text-[11px] text-[#8E94A4]">Trend</div>
          <div className="font-mono text-[17px] font-semibold tabular-nums text-white">
            {trend === null ? '—' : `${trend >= 0 ? '−' : '+'}${Math.abs(trend).toFixed(0)}%`}
          </div>
          <div className="font-mono text-[10.5px] text-[#7E8494]">
            {trend === null ? 'needs 8 ticks' : trend >= 0 ? 'flattening' : 'curving'}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] px-3 pt-2.5 pb-1.5">
        <div className="flex items-center justify-between font-mono text-[10.5px] text-[#7E8494]">
          <span>Mean curvature, last {surpriseHistory.length} ticks</span>
          <span>max link {regge.maxCurvatureCurvedLink.toFixed(2)}</span>
        </div>
        <Sparkline values={surpriseHistory} />
      </div>

      {dynamicsPredictor && onToggleDynamics && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0F1117] px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-white">Rhythm predictor</div>
            <div className="truncate font-mono text-[10.5px] text-[#7E8494]">
              {!dynamicsPredictor.enabled
                ? 'Off: the model only carries the last value forward'
                : dynamicsPredictor.samples < 3
                  ? 'Learning this universe…'
                  : dynamicsPredictor.periodTicks
                    ? `Learned a rhythm of ${dynamicsPredictor.periodTicks} ticks`
                    : 'Learned the drift; no clear rhythm'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={dynamicsPredictor.enabled}
            aria-label="Rhythm predictor"
            onClick={() => onToggleDynamics(!dynamicsPredictor.enabled)}
            className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent hover:border-accent ${
              dynamicsPredictor.enabled ? 'border-line-strong bg-control' : 'border-white/[0.12] bg-[#0B0D12]'
            }`}
          >
            <span
              className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
                dynamicsPredictor.enabled ? 'left-[18px] bg-white' : 'left-0.5 bg-[#5E6372]'
              }`}
            />
          </button>
        </div>
      )}

      <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] px-3 py-2.5">
        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
          <span className="text-[#8C919F]">Predictive free will only</span>
          <span className="text-white">
            {memory.slots > 0 ? `${(100 - (memory.events / memory.slots) * 100).toFixed(0)}% silent` : '—'}
          </span>
        </div>
        <div className="mt-1 font-mono text-[10.5px] leading-relaxed text-[#7E8494]">
          Memory keeps only unpredicted tiles, as 3-bit codes: {memory.events} events in {surpriseFrames.length} ticks ·{' '}
          {memory.sparse.toLocaleString()} B vs {memory.dense.toLocaleString()} B dense
          {memory.dense > 0 && memory.sparse > 0 ? ` (${(memory.dense / memory.sparse).toFixed(1)}× smaller)` : ''}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-white">
            <Orbit className="h-3.5 w-3.5 text-emphasis" />
            Black holes
          </div>
          <span className="font-mono text-[10.5px] text-[#7E8494]">deepest surprise wells</span>
        </div>
        {field.hotspots.length === 0 ? (
          <div className="rounded-md border border-white/[0.07] bg-[#0F1117] px-3 py-2 font-mono text-[10.5px] text-[#7E8494]">
            Spacetime is flat: no tile is out-surprising its neighbours.
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-[#0F1117]">
            {field.hotspots.map((h) => (
              <li key={h.tileId}>
                <button
                  type="button"
                  onClick={() => onSelectTile(h.tileId)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11px] tabular-nums transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  title="Focus this tile in the 4D lattice"
                >
                  <span className="text-[#C8CCD8]">
                    Tile #{h.tileId}
                    <span className="ml-1.5 text-[#7E8494]">
                      ({h.coord[0]},{h.coord[1]},{h.coord[2]})
                    </span>
                    {linkedIds.has(h.tileId) && <Link2 className="ml-1.5 inline h-3 w-3 text-accent-muted" aria-label="ER=EPR linked" />}
                  </span>
                  <span className="text-white">{h.surprise.toFixed(2)}× ε</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-white">
            <Link2 className="h-3.5 w-3.5 text-emphasis" />
            ER=EPR links
          </div>
          <span className="font-mono text-[10.5px] text-[#7E8494]">
            {links.length} link{links.length === 1 ? '' : 's'} · |r| ≥ 0.6
          </span>
        </div>
        {links.length === 0 ? (
          <div className="rounded-md border border-white/[0.07] bg-[#0F1117] px-3 py-2 font-mono text-[10.5px] leading-relaxed text-[#7E8494]">
            {surpriseFrames.length < 4
              ? 'Collecting surprise history. Step a few ticks to link black holes.'
              : 'No two black holes move together right now.'}
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-[#0F1117]">
            {links.slice(0, 6).map((l) => (
              <li
                key={`${l.tileA}-${l.tileB}`}
                className="flex items-center justify-between px-3 py-1.5 font-mono text-[11px] tabular-nums"
              >
                <span className="text-[#C8CCD8]">
                  #{l.tileA} ⟷ #{l.tileB}
                </span>
                <span className={l.correlation >= 0 ? 'text-white' : 'text-[#B4BAC8]'}>
                  r = {l.correlation >= 0 ? '+' : ''}
                  {l.correlation.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1.5 text-[10.5px] leading-snug text-[#7E8494]">
          Linked black holes surprise the model together over the last {surpriseFrames.length} ticks, counting free-will events only. It is a classical
          correlation drawn as an ER=EPR bridge, not quantum entanglement.
        </p>
      </div>

      <dl className="divide-y divide-white/[0.06] border-y border-white/[0.06] font-mono text-[11px] tabular-nums">
        <div className="flex items-center justify-between py-2">
          <dt className="text-[#8C919F]">Action S (sum over {regge.linkCount ?? field.linkCount} links)</dt>
          <dd className="text-white">{regge.totalAction.toFixed(1)}</dd>
        </div>
        <div className="flex items-center justify-between py-2">
          <dt className="text-[#8C919F]">ER=EPR pair integrity (64 pairs)</dt>
          <dd className={erEprCheck.integrityPct >= 95 ? 'text-white' : 'text-amber-300'}>
            {erEprCheck.integrityPct.toFixed(1)}% ({erEprCheck.sampledPairs - erEprCheck.failedPairs}/{erEprCheck.sampledPairs})
          </dd>
        </div>
        <div className="flex items-center justify-between py-2">
          <dt className="text-[#8C919F]">Zeno cycle horizon</dt>
          <dd className={regge.zenoAdmissible ? 'text-white' : 'text-rose-400'}>
            {estimatedCycleNs} / {regge.zenoHorizonBoundNs * 2} ns
          </dd>
        </div>
      </dl>
    </div>
  );
};
