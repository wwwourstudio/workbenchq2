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
import {
  buildQpu7DayHistory,
} from '../engine/qpuCatalogAndPricing';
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
    <div className="rounded-lg border border-white/[0.14] bg-[#0C0E14]/95 px-2.5 py-2 font-mono text-[10.5px] tabular-nums shadow-lg">
      <div className="mb-1 flex items-center justify-between gap-3 border-b border-white/[0.08] pb-1 text-[#C8CDD9]">
        <span className="font-semibold text-white">{pt.day}</span>
        <span className="text-[#787E8F]">{pt.fullDate}</span>
      </div>
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-emphasis">Spot Rate</span>
          <span className="font-semibold text-white">${pt.pricePer1kUsd.toFixed(2)}/1k</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-cyan-300">2Q Gate Err</span>
          <span className="font-semibold text-cyan-200">{pt.twoQubitErrorPct.toFixed(3)}%</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#8B91A2]">2Q Fidelity</span>
          <span className="text-emerald-300">{pt.fidelityPct.toFixed(2)}%</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#8B91A2]">T₁ / Queue</span>
          <span className="text-[#D6DAE6]">
            {pt.t1Us}µs · {pt.queueLatencyMs}ms
          </span>
        </div>
      </div>
    </div>
  );
};

const BUY_LOT_OPTIONS = [1, 2, 5, 10] as const;

export const QpuCardMarketTelemetry: React.FC<QpuCardMarketTelemetryProps> = ({
  system,
  isSignedIn,
  memberActive,
  lockedByPlan,
  paygTokenBalance,
  heldShotThousands,
  onBuyInline,
  onSellInline,
  onOpenAuth,
  onOpenPricing,
  onAfterTrade,
}) => {
  const gradientUid = useId().replace(/:/g, '');
  const [seriesMode, setSeriesMode] = useState<ChartSeriesMode>('both');
  const history = useMemo(() => buildQpu7DayHistory(system), [system]);

  const priceDomain = useMemo<[number, number]>(() => {
    const pad = Math.max(0.08, (history.maxPriceUsd - history.minPriceUsd) * 0.25);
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
    <div className="mt-3 space-y-2.5 border-t border-white/[0.07] pt-3">
      {/* 7-Day Telemetry & Spot Price Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums">
          <span className="text-[#9BA1B0]">7d Price &amp; 2Q Err</span>
          <span className="text-white/20" aria-hidden="true">·</span>
          <span
            className={`font-semibold ${
              deltaPositive ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {deltaPositive ? '▲' : '▼'} {deltaPositive ? '+' : ''}
            {history.priceDeltaPct.toFixed(1)}%
          </span>
        </div>

        <div
          role="group"
          aria-label={`Chart metrics for ${system.name}`}
          className="inline-flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#111319] p-0.5 font-mono text-[10px]"
        >
          {(
            [
              { key: 'both', label: 'Both' },
              { key: 'price', label: 'Price' },
              { key: 'telemetry', label: '2Q Err' },
            ] as const
          ).map((item) => {
            const active = seriesMode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setSeriesMode(item.key)}
                className={`rounded px-1.5 py-0.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-white/[0.12] text-white'
                    : 'text-[#8B91A2] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Recharts 7-Day Price & Telemetry Chart */}
      <div className="h-[122px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={history.points}
            margin={{ top: 6, right: 4, left: -18, bottom: 0 }}
          >
            <defs>
              <linearGradient id={`priceFill_${gradientUid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#B68D76" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#B68D76" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid
              stroke="rgba(255,255,255,0.055)"
              strokeDasharray="2 3"
              vertical={false}
            />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#787E8F', fontSize: 9.5, fontFamily: 'monospace' }}
              interval="preserveStartEnd"
              dy={4}
            />
            <YAxis
              yAxisId="price"
              domain={priceDomain}
              hide={seriesMode === 'telemetry'}
              axisLine={false}
              tickLine={false}
              width={44}
              tick={{ fill: '#D0A58E', fontSize: 9.5, fontFamily: 'monospace' }}
              tickFormatter={(v: number) => `$${v.toFixed(1)}`}
            />
            <YAxis
              yAxisId="err"
              orientation="right"
              domain={errDomain}
              hide={seriesMode === 'price'}
              axisLine={false}
              tickLine={false}
              width={seriesMode === 'telemetry' ? 46 : 36}
              tick={{ fill: '#B8BDC5', fontSize: 9.5, fontFamily: 'monospace' }}
              tickFormatter={(v: number) => `${v.toFixed(2)}%`}
            />
            <Tooltip
              content={<MarketTelemetryTooltip />}
              cursor={{ stroke: 'rgba(255,255,255,0.22)', strokeWidth: 1, strokeDasharray: '2 2' }}
            />
            {seriesMode !== 'telemetry' && (
              <Area
                yAxisId="price"
                type="monotone"
                dataKey="pricePer1kUsd"
                name="Spot Price"
                stroke="#BF957E"
                strokeWidth={1.75}
                fill={`url(#priceFill_${gradientUid})`}
                activeDot={{ r: 3.5, fill: '#BF957E', stroke: '#0E1016', strokeWidth: 1.5 }}
                animationDuration={220}
              />
            )}
            {seriesMode !== 'price' && (
              <Line
                yAxisId="err"
                type="monotone"
                dataKey="twoQubitErrorPct"
                name="2Q Gate Error"
                stroke="#B8BDC5"
                strokeWidth={1.6}
                strokeDasharray="3 2"
                dot={false}
                activeDot={{ r: 3.5, fill: '#B8BDC5', stroke: '#0E1016', strokeWidth: 1.5 }}
                animationDuration={220}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Quiet 7-Day Range & Holding Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-[#8B91A2]">
        <span>
          7d ${history.minPriceUsd.toFixed(2)}–${history.maxPriceUsd.toFixed(2)} · Avg 2Q{' '}
          <span className="text-cyan-300">{history.avgErrorPct.toFixed(2)}%</span>
        </span>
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
