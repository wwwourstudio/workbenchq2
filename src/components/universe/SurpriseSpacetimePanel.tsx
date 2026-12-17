import React, { useId, useMemo, useState } from 'react';
import { Link2, Orbit, Send, Sparkles } from 'lucide-react';
import type { ErEprAuditResult, GateEnvelope, ReggeCurvatureReport, TileFrame4D } from '../../types/workbench';
import {
  type BlackHoleLink,
  computeSurpriseField,
  decodeFreeWillFrame,
  encodeFreeWillFrame,
  type FreeWillFrame,
  freeWillFrameBytes,
  linkBlackHoles,
} from '../../engine/surpriseSpacetime';
import { packZepto3BitCodes } from '../../engine/hilbertJepaController';
import { sha256HexSync } from '../../engine/formalMath';
import { liveSseClient, useLiveSseClient } from '../../engine/liveSseClient';

interface SurpriseSpacetimePanelProps {
  tiles: TileFrame4D[];
  anchorTileIds: number[];
  envelope: GateEnvelope;
  regge: ReggeCurvatureReport;
  erEprCheck: ErEprAuditResult;
  estimatedCycleNs: number;
  surpriseFrames: FreeWillFrame[];
  surpriseHistory: number[];
  blackHoleLinks?: BlackHoleLink[];
  jepaAutopilot?: {
    mode: 'auto' | 'advisory' | 'off';
    lastActionSummary: string | null;
    lastMpcEnergyDropPct: number;
  };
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
  showBridges3D?: boolean;
  onToggleBridges3D?: () => void;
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
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="h-11 w-full"
      aria-label="Mean curvature over recent ticks"
    >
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
  blackHoleLinks,
  jepaAutopilot,
  dynamicsPredictor,
  onToggleDynamics,
  onUseDynamicsPrior,
  onForgetDynamicsPrior,
  overlayOn,
  onToggleOverlay,
  showBridges3D,
  onToggleBridges3D,
  onSelectTile,
}) => {
  const sse = useLiveSseClient();
  const [fwBusy, setFwBusy] = useState(false);
  const [fwNote, setFwNote] = useState<{ ok: boolean; text: string } | null>(null);

  const field = useMemo(
    () => computeSurpriseField(tiles, anchorTileIds, envelope.epsQ15, { maxHotspots: 6 }),
    [tiles, anchorTileIds, envelope.epsQ15],
  );
  const computedLinks = useMemo(
    () => linkBlackHoles(surpriseFrames.map(decodeFreeWillFrame), tiles, field.hotspots.map((h) => h.tileId)),
    [surpriseFrames, tiles, field.hotspots],
  );
  const links = blackHoleLinks && blackHoleLinks.length > 0 ? blackHoleLinks : computedLinks;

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

  const handleSubmitFreeWillCheck = async () => {
    if (fwBusy) return;
    setFwBusy(true);
    setFwNote(null);
    try {
      const frame = encodeFreeWillFrame(tiles, envelope.epsQ15, envelope.maxDeltaQ15);
      if (frame.idx.length === 0) {
        setFwNote({
          ok: true,
          text: 'Lattice is currently 100% quiet within ε — inject a drift Spike to emit a sparse 3-bit frame.',
        });
        return;
      }
      const packed = packZepto3BitCodes(frame.codes);
      let bin = '';
      for (let i = 0; i < packed.length; i++) bin += String.fromCharCode(packed[i]);
      const packedCodesB64 = typeof btoa === 'function' ? btoa(bin) : '';
      const seq = Math.max(1, sse.lastSeq + 1, surpriseFrames.length + 1);
      const digestHex = sha256HexSync(
        `${seq}|${envelope.epsQ15}|${envelope.maxDeltaQ15}|${frame.idx.join(',')}|${frame.codes.join(',')}`,
      );
      const res = await liveSseClient.submitFreeWillFrame({
        seq,
        epsQ15: envelope.epsQ15,
        maxDeltaQ15: envelope.maxDeltaQ15,
        emittedCount: frame.idx.length,
        sparseIdx: frame.idx,
        packedCodesB64,
        digestHex,
        causalTag: 'surprise_spacetime_audit',
      });
      if (!res) {
        setFwNote({ ok: false, text: 'Could not reach /api/evolution/freewill.' });
      } else if ('error' in res) {
        setFwNote({ ok: false, text: res.rejectedReason ? `Gate rejected: ${res.rejectedReason}` : res.error });
      } else {
        setFwNote({
          ok: true,
          text: `Receipt ${res.receiptId.slice(0, 12)} · ${res.emittedCount} spikes packed into ${res.wireBytes} B`,
        });
      }
    } finally {
      setFwBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[#8E98B0]">
          Curvature tracks model misses (|actual − pred| / ε).
        </p>
        <div className="flex items-center gap-1.5">
          {onToggleBridges3D && (
            <button
              type="button"
              onClick={onToggleBridges3D}
              className={`min-h-[26px] shrink-0 whitespace-nowrap rounded border px-2 font-mono text-[10px] transition-colors ${
                showBridges3D
                  ? 'border-sky-400/50 bg-sky-500/15 font-medium text-sky-200'
                  : 'border-white/[0.1] bg-[#111319] text-[#9BA4BA] hover:text-white'
              }`}
            >
              ER=EPR {showBridges3D ? 'ON' : 'OFF'}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOverlay}
            className={`min-h-[26px] shrink-0 whitespace-nowrap rounded border px-2 font-mono text-[10px] transition-colors ${
              overlayOn
                ? 'border-[#ff4d00]/60 bg-[#ff4d00]/18 font-medium text-white'
                : 'border-white/[0.1] bg-[#111319] text-[#C8CCD8] hover:border-[#ff4d00]/50'
            }`}
          >
            Heatmap {overlayOn ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="wb-lattice-subcard px-2.5 py-2">
          <div className="text-[10px] text-[#8E98B0]">Flatness</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-white">{flat.toFixed(0)}%</div>
          <div className="font-mono text-[9.5px] text-[#78829A]">within ε</div>
        </div>
        <div className="wb-lattice-subcard px-2.5 py-2">
          <div className="text-[10px] text-[#8E98B0]">Curvature</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-white">
            {regge.meanRicciScalar.toFixed(2)}
          </div>
          <div className="font-mono text-[9.5px] text-[#78829A]">× ε / link</div>
        </div>
        <div className="wb-lattice-subcard px-2.5 py-2">
          <div className="text-[10px] text-[#8E98B0]">Trend</div>
          <div
            className={`font-mono text-sm font-semibold tabular-nums ${
              trend !== null && trend >= 0 ? 'text-emerald-300' : 'text-white'
            }`}
          >
            {trend === null ? '—' : `${trend >= 0 ? '−' : '+'}${Math.abs(trend).toFixed(0)}%`}
          </div>
          <div className="font-mono text-[9.5px] text-[#78829A]">
            {trend === null ? '8+ ticks' : trend >= 0 ? 'flattening' : 'curving'}
          </div>
        </div>
      </div>

      <div className="wb-lattice-subcard px-3 pt-2 pb-1.5">
        <div className="flex items-center justify-between font-mono text-[10px] text-[#7E89A1]">
          <span>Curvature ({surpriseHistory.length} ticks)</span>
          <span>max {regge.maxCurvatureCurvedLink.toFixed(2)}</span>
        </div>
        <Sparkline values={surpriseHistory} />
      </div>

      {jepaAutopilot && (
        <div className="wb-lattice-subcard flex items-start justify-between gap-2 px-3 py-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-white">
              <Sparkles className="h-3 w-3 text-[#ff6e30]" />
              <span>JEPA Autopilot ({jepaAutopilot.mode.toUpperCase()})</span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[10px] text-[#9AA4BA]">
              {jepaAutopilot.lastActionSummary || 'Monitoring lattice surprise & ER=EPR bridges'}
            </p>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-emerald-300 tabular-nums">
            ΔE −{jepaAutopilot.lastMpcEnergyDropPct.toFixed(1)}%
          </span>
        </div>
      )}

      {dynamicsPredictor && onToggleDynamics && (
        <div className="wb-lattice-subcard flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-white">Rhythm predictor</div>
            <div className="truncate font-mono text-[10px] text-[#7E89A1]">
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
              dynamicsPredictor.enabled ? 'border-[#ff4d00] bg-[#ff4d00]' : 'border-white/[0.12] bg-[#111319]'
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
              <div className="truncate font-mono text-[10px] text-[#7E89A1]">
                {dynamicsPredictor.prior.periodTicks
                  ? `Prior rhythm ${dynamicsPredictor.prior.periodTicks} ticks`
                  : 'Prior drift'}
                {` · ${dynamicsPredictor.prior.samples} samples`}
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
                    : 'border-white/[0.12] bg-[#111319]'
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
            <span>Gym prior warms periodic &amp; drift dynamics.</span>
            {onForgetDynamicsPrior && (
              <button
                type="button"
                onClick={onForgetDynamicsPrior}
                className="shrink-0 rounded px-1.5 py-0.5 text-[#9AA0B0] hover:text-[#ff6e30]"
              >
                Forget
              </button>
            )}
          </div>
        </div>
      )}

      <div className="wb-lattice-subcard space-y-1.5 px-3 py-2">
        <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
          <span className="text-[#8E98B0]">Free-will compaction</span>
          <span className="text-emerald-300">
            {memory.slots > 0 ? `${(100 - (memory.events / memory.slots) * 100).toFixed(0)}% silent` : '—'}
          </span>
        </div>
        <div className="font-mono text-[10px] text-[#7E89A1]">
          {memory.events} events / {surpriseFrames.length} ticks · {memory.sparse.toLocaleString()} B vs{' '}
          {memory.dense.toLocaleString()} B
          {memory.dense > 0 && memory.sparse > 0 ? ` (${(memory.dense / memory.sparse).toFixed(1)}×)` : ''}
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            disabled={fwBusy}
            onClick={() => void handleSubmitFreeWillCheck()}
            className="inline-flex h-7 items-center gap-1.5 rounded border border-white/[0.12] bg-[#141721] px-2.5 text-[10.5px] font-medium text-[#E2E6F0] transition-colors hover:border-[#ff4d00]/55 hover:text-white disabled:opacity-55"
          >
            <Send className="h-3 w-3 text-[#ff6e30]" />
            <span>{fwBusy ? 'Sealing…' : 'Verify 3-Bit Frame on Server'}</span>
          </button>
          {sse.latestFreeWillReceipts[0] && (
            <span className="font-mono text-[9.5px] text-emerald-300">
              {sse.latestFreeWillReceipts[0].wireBytes}B sealed
            </span>
          )}
        </div>
        {fwNote && (
          <div className={`font-mono text-[10px] ${fwNote.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
            {fwNote.text}
          </div>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-medium text-white">
            <Orbit className="h-3.5 w-3.5 text-[#ff6e30]" />
            Surprise wells
          </div>
          <span className="font-mono text-[10px] text-[#7E89A1]">Click to focus</span>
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
                    {linkedIds.has(h.tileId) && (
                      <Link2 className="ml-1.5 inline h-3 w-3 text-sky-400" aria-label="Linked well" />
                    )}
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
            <Link2 className="h-3.5 w-3.5 text-sky-400" />
            ER=EPR Correlated Bridges
          </div>
          <span className="font-mono text-[10px] text-[#7E89A1]">{links.length} · |r| ≥ 0.6</span>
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
                className="flex items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11px] tabular-nums"
              >
                <div className="flex items-center gap-1.5 text-[#C8CCD8]">
                  <button
                    type="button"
                    onClick={() => onSelectTile(l.tileA)}
                    className="rounded px-1 py-0.5 text-sky-300 transition-colors hover:bg-sky-500/15 hover:text-white"
                  >
                    #{l.tileA}
                  </button>
                  <span className="text-[#6E7891]">⟷</span>
                  <button
                    type="button"
                    onClick={() => onSelectTile(l.tileB)}
                    className="rounded px-1 py-0.5 text-sky-300 transition-colors hover:bg-sky-500/15 hover:text-white"
                  >
                    #{l.tileB}
                  </button>
                </div>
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
            {erEprCheck.integrityPct.toFixed(1)}% ({erEprCheck.sampledPairs - erEprCheck.failedPairs}/
            {erEprCheck.sampledPairs})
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
