import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Briefcase, Play, Tag, Zap } from 'lucide-react';
import { QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import { summarizeHoldings, type MarketFill } from '../engine/qpuMarket';
import { qpuMarketStore, useQpuMarket } from '../store/qpuMarketStore';
import { money, ReceiptDialog } from './payments/PaymentUi';
import { receiptFromFill } from './payments/marketReceipts';
import type { QpuCatalogSystem } from '../types/workbench';

/**
 * "My QPU shots": everything you own across QPUs in one compact block —
 * holdings, listings, bounty escrow, wallet credit and recent activity —
 * with one click to run held shots through the Shot Orchestrator.
 */
interface QpuPortfolioPanelProps {
  isSignedIn: boolean;
  onRunOnHeld: (systems: QpuCatalogSystem[]) => void;
  onAfterSync?: () => void;
}

const k = (shots: number) =>
  shots >= 1000 ? `${(shots / 1000).toFixed(shots % 1000 === 0 ? 0 : 1)}k` : `${shots}`;

const fillLabel: Record<MarketFill['venue'], string> = {
  spot: 'Bought spot',
  resale: 'Bought resale',
  sell_back: 'Sold',
  resale_sold: 'Resale sold',
  dispatch: 'Ran on QPU',
  bounty: 'Bounty escrow',
};

export const QpuPortfolioPanel: React.FC<QpuPortfolioPanelProps> = ({ isSignedIn, onRunOnHeld, onAfterSync }) => {
  const { market, lastSyncMs } = useQpuMarket();
  const [showAll, setShowAll] = useState(false);
  const [receipt, setReceipt] = useState<MarketFill | null>(null);
  const holdings = useMemo(() => summarizeHoldings(market), [market]);
  const totals = holdings.reduce(
    (a, h) => ({ shots: a.shots + h.shots, cost: a.cost + h.costCents, liq: a.liq + h.liquidationCents }),
    { shots: 0, cost: 0, liq: 0 },
  );

  const afterSyncRef = useRef(onAfterSync);
  afterSyncRef.current = onAfterSync;

  // Collect sales of your listings that happened while you were away.
  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    const tick = () =>
      void qpuMarketStore.syncMine().then((fills) => {
        if (!cancelled && fills.length > 0) afterSyncRef.current?.();
      });
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [isSignedIn]);

  const heldSystems = holdings
    .filter((h) => h.available > 0)
    .map((h) => QPU_SYSTEM_BY_ID[h.systemId])
    .filter((s): s is QpuCatalogSystem => Boolean(s));

  const recent = market.fills.slice(0, showAll ? 8 : 3);

  return (
    <div className="space-y-2 border-b border-white/[0.07] pb-2.5" data-testid="qpu-portfolio">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white">
          <Briefcase className="h-3.5 w-3.5 shrink-0 text-emphasis" />
          My QPU Shots
        </span>
        <span className="font-mono text-[10px] tabular-nums text-[#8B91A2]" title="Simulated wallet credit from sales">
          Credit <span className="text-fg">{money(market.creditCents)}</span>
        </span>
      </div>

      {holdings.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-[#787E8F]">
          Buy shots on any QPU card. They land here, run through the Shot Orchestrator, and can be resold or pledged to a
          Kernel bounty.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] tabular-nums">
            <div>
              <span className="text-[#787E8F]">Held </span>
              <span className="font-semibold text-white">{k(totals.shots)}</span>
            </div>
            <div title="What you paid">
              <span className="text-[#787E8F]">Cost </span>
              <span className="text-fg">{money(totals.cost)}</span>
            </div>
            <div className="text-right" title="What the best bids would pay right now">
              <span className="text-[#787E8F]">Bid </span>
              <span className="text-fg">{money(totals.liq)}</span>
            </div>
          </div>
          <div className="max-h-28 divide-y divide-white/[0.05] overflow-y-auto pr-0.5">
            {holdings.map((h) => (
              <div key={h.systemId} className="flex items-center justify-between gap-2 py-1 text-[11px]">
                <span className="truncate text-[#E4E6EC]">{QPU_SYSTEM_BY_ID[h.systemId]?.name ?? h.systemId}</span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#9BA1B0]">
                  <span className="text-white">{k(h.available)}</span> free
                  {h.listed > 0 && (
                    <span>
                      {' · '}
                      <Tag className="inline h-2.5 w-2.5" /> {k(h.listed)}
                    </span>
                  )}
                  {h.escrowed > 0 && <span> · {k(h.escrowed)} bounty</span>}
                </span>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={heldSystems.length === 0}
            onClick={() => onRunOnHeld(heldSystems)}
            className="inline-flex min-h-[30px] w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-control px-2.5 text-[11.5px] font-semibold text-white transition-colors hover:border-accent disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Run held shots in the Shot Orchestrator
          </button>
        </>
      )}

      {recent.length > 0 && (
        <div className="space-y-0.5">
          {recent.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setReceipt(f)}
              title="View receipt"
              className="flex w-full items-center justify-between gap-2 rounded px-0.5 text-left font-mono text-[10px] tabular-nums text-[#8B91A2] transition-colors hover:bg-white/[0.03] hover:text-white"
            >
              <span className="flex min-w-0 items-center gap-1 truncate">
                {f.side === 'buy' ? (
                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                ) : f.side === 'sell' ? (
                  <ArrowDownRight className="h-3 w-3 shrink-0" />
                ) : (
                  <Zap className="h-3 w-3 shrink-0" />
                )}
                <span className="truncate">
                  {fillLabel[f.venue]} {k(f.shots)} · {QPU_SYSTEM_BY_ID[f.systemId]?.name ?? f.systemId}
                </span>
              </span>
              <span className={f.side === 'sell' ? 'text-emerald-300' : 'text-fg'}>
                {f.side === 'sell' ? '+' : f.side === 'buy' ? '−' : ''}
                {money(f.side === 'sell' ? f.netCents : f.grossCents)}
              </span>
            </button>
          ))}
          {market.fills.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="font-mono text-[10px] text-[#8B91A2] hover:text-accent"
            >
              {showAll ? 'Less' : `All activity (${market.fills.length})`}
            </button>
          )}
        </div>
      )}
      <ReceiptDialog receipt={receipt ? receiptFromFill(receipt) : null} onClose={() => setReceipt(null)} />
      {lastSyncMs && (
        <p className="font-mono text-[9.5px] text-[#5F6575]">
          Test mode · tap any row for its receipt · listings synced {new Date(lastSyncMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </p>
      )}
    </div>
  );
};
