import React, { useId, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { QpuTradeStrip } from './QpuTradeStrip';
import { buildQpu7DayHistory } from '../engine/qpuCatalogAndPricing';
import type {
  QpuCatalogSystem,
  QpuTelemetryHistoryPoint,
  TokenPurchaseSettlementReceipt,
} from '../types/workbench';

type ChartSeriesMode = 'both' | 'price' | 'telemetry';

export interface QpuCardMarketTelemetryProps {
  system: QpuCatalogSystem;
  isSignedIn: boolean;
  memberActive: boolean;
  lockedByPlan: boolean;
  paygTokenBalance: number;
  heldShotThousands: number;
  onBuyInline: (system: QpuCatalogSystem, shotThousands: number) => Promise<TokenPurchaseSettlementReceipt | null>;
  onSellInline: (
    system: QpuCatalogSystem,
    shotThousands: number,
    heldShotThousands: number,
  ) => Promise<{ receipt: TokenPurchaseSettlementReceipt; netRedemptionUsd: number } | null>;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  /** Called after any buy, sell, listing or cancel so the settlement ledger refreshes. */
  onAfterTrade?: () => void;
}

interface CustomTooltipPayloadItem {
  payload?: QpuTelemetryHistoryPoint;
}

interface CustomChartTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}

const MarketTelemetryTooltip: React.FC<CustomChartTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-lg border border-white/[0.14] bg-[#0B0D12]/95 px-2.5 py-1.5 font-mono text-[10px] tabular-nums shadow-xl">
      <div className="mb-1 flex items-center justify-between gap-3 border-b border-white/[0.08] pb-1 text-[#C8CDD9]">
        <span className="font-semibold text-white">{pt.day}</span>
        <span className="text-[#787E8F]">{pt.fullDate}</span>
      </div>
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#A8B0C2]">Spot</span>
          <span className="font-semibold text-white">${pt.pricePer1kUsd.toFixed(2)}/1k</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-cyan-300">2Q Err</span>
          <span className="font-semibold text-cyan-200">{pt.twoQubitErrorPct.toFixed(3)}%</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#8B91A2]">T₁ · Queue</span>
          <span className="text-[#D6DAE6]">
            {pt.t1Us}µs · {pt.queueLatencyMs}ms
          </span>
        </div>
      </div>
    </div>
  );
};

export const QpuCardMarketTelemetry: React.FC<QpuCardMarketTelemetryProps> = ({
  system,
  isSignedIn,
  lockedByPlan,
  paygTokenBalance,
  onSellInline,
  onOpenAuth,
  onOpenPricing,
  onAfterTrade,
}) => {
  const gradientUid = useId().replace(/:/g, '');
  const [seriesMode, setSeriesMode] = useState<ChartSeriesMode>('both');
  const history = useMemo(() => buildQpu7DayHistory(system), [system]);

  const priceDomain = useMemo<[number, number]>(() => {
    const pad = Math.max(0.08, (history.maxPriceUsd - history.minPriceUsd) * 0.28);
    return [
      Math.max(0.1, Number((history.minPriceUsd - pad).toFixed(2))),
      Number((history.maxPriceUsd + pad).toFixed(2)),
    ];
  }, [history.maxPriceUsd, history.minPriceUsd]);

  const errDomain = useMemo<[number, number]>(() => {
    const errs = history.points.map((p) => p.twoQubitErrorPct);
    const minE = Math.min(...errs);
    const maxE = Math.max(...errs);
    const pad = Math.max(0.015, (maxE - minE) * 0.35);
    return [
      Math.max(0.01, Number((minE - pad).toFixed(3))),
      Number((maxE + pad).toFixed(3)),
    ];
  }, [history.points]);

  const deltaPositive = history.priceDeltaPct >= 0;

  return (
    <div className="mt-3 space-y-2.5 border-t border-white/[0.06] pt-2.5">
      {/* 7d Spot & 2Q Error Telemetry Strip */}
      <div className="rounded-lg border border-white/[0.05] bg-[#090B11]/75 px-2.5 py-2 transition-colors hover:border-white/[0.1]">
        <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
          <div className="flex min-w-0 items-center gap-1.5 truncate text-[#8B91A2]">
            <span className="truncate">
              7d ${history.minPriceUsd.toFixed(2)}–${history.maxPriceUsd.toFixed(2)}
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span className={`shrink-0 font-semibold ${deltaPositive ? 'text-emerald-300' : 'text-rose-300'}`}>
              {deltaPositive ? '▲' : '▼'} {deltaPositive ? '+' : ''}
              {history.priceDeltaPct.toFixed(1)}%
            </span>
          </div>

          <div
            role="group"
            aria-label={`Chart metrics for ${system.name}`}
            className="inline-flex shrink-0 items-center gap-0.5 rounded border border-white/[0.07] bg-[#11141C] p-0.5 text-[9.5px]"
          >
            {(
              [
                { key: 'both', label: 'Both' },
                { key: 'price', label: '$' },
                { key: 'telemetry', label: '2Q' },
              ] as const
            ).map((item) => {
              const active = seriesMode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSeriesMode(item.key)}
                  className={`rounded px-1.5 py-0.5 whitespace-nowrap transition-colors ${
                    active ? 'bg-white/[0.14] text-white font-semibold' : 'text-[#787F92] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="h-[68px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={history.points}
              margin={{ top: 4, right: 3, left: -24, bottom: 0 }}
            >
              <defs>
                <linearGradient id={`priceFill_${gradientUid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#e2e8f0" stopOpacity={0.16} />
                  <stop offset="100%" stopColor="#e2e8f0" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="rgba(255,255,255,0.04)"
                strokeDasharray="2 3"
                vertical={false}
              />
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#687082', fontSize: 9, fontFamily: 'monospace' }}
                interval="preserveStartEnd"
                dy={2}
              />
              <YAxis
                yAxisId="price"
                domain={priceDomain}
                hide
              />
              <YAxis
                yAxisId="err"
                orientation="right"
                domain={errDomain}
                hide
              />
              <Tooltip
                content={<MarketTelemetryTooltip />}
                cursor={{ stroke: 'rgba(255,255,255,0.2)', strokeWidth: 1, strokeDasharray: '2 2' }}
              />
              {seriesMode !== 'telemetry' && (
                <Area
                  yAxisId="price"
                  type="monotone"
                  dataKey="pricePer1kUsd"
                  name="Spot Price"
                  stroke="#E4E7F0"
                  strokeWidth={1.6}
                  fill={`url(#priceFill_${gradientUid})`}
                  activeDot={{ r: 3, fill: '#FFFFFF', stroke: '#0A0C12', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}
              {seriesMode !== 'price' && (
                <Line
                  yAxisId="err"
                  type="monotone"
                  dataKey="twoQubitErrorPct"
                  name="2Q Gate Error"
                  stroke="#38BDF8"
                  strokeWidth={1.4}
                  strokeDasharray="3 2"
                  dot={false}
                  activeDot={{ r: 3, fill: '#38BDF8', stroke: '#0A0C12', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <QpuTradeStrip
        system={system}
        isSignedIn={isSignedIn}
        lockedByPlan={lockedByPlan}
        paygTokenBalance={paygTokenBalance}
        onOpenAuth={(reason) => onOpenAuth(reason)}
        onOpenPricing={onOpenPricing}
        onRedeemTokens={onSellInline}
        onAfterTrade={onAfterTrade}
      />
    </div>
  );
};
