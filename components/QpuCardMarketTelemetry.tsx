import React, { useEffect, useId, useMemo, useState } from 'react';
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
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { formatTokenCount } from '../config/tiers';
import {
  buildQpu7DayHistory,
  computeCustomBundlePricing,
} from '../engine/qpuCatalogAndPricing';
import type {
  QpuCatalogSystem,
  QpuTelemetryHistoryPoint,
  TokenPurchaseSettlementReceipt,
} from '../types/workbench';

type ChartSeriesMode = 'both' | 'price' | 'telemetry';
type TradePanelState = 'idle' | 'confirm_buy' | 'confirm_sell' | 'confirmed';

interface ConfirmedTradeSummary {
  side: 'buy' | 'sell';
  shotThousands: number;
  tokensAmount: number;
  usdAmount: number;
  settlementId: string;
}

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
          <span className="text-[#FF8C5A]">Spot Rate</span>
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
}) => {
  const gradientUid = useId().replace(/:/g, '');
  const [seriesMode, setSeriesMode] = useState<ChartSeriesMode>('both');
  const [tradeState, setTradeState] = useState<TradePanelState>('idle');
  const [lotThousands, setLotThousands] = useState<number>(1);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [confirmedSummary, setConfirmedSummary] = useState<ConfirmedTradeSummary | null>(null);

  const history = useMemo(() => buildQpu7DayHistory(system), [system]);

  const paygConvertibleK = useMemo(
    () => Math.floor(Math.max(0, paygTokenBalance) / Math.max(1, system.pricing.tokensPer1kShots)),
    [paygTokenBalance, system.pricing.tokensPer1kShots],
  );

  const maxSellableK = Math.min(50, Math.max(heldShotThousands, paygConvertibleK));

  const activeLotK =
    tradeState === 'confirm_sell'
      ? Math.max(1, Math.min(maxSellableK || 1, lotThousands))
      : Math.max(1, Math.min(50, lotThousands));

  const lotPricing = useMemo(
    () => computeCustomBundlePricing([system.id], activeLotK),
    [activeLotK, system.id],
  );

  useEffect(() => {
    if (tradeState !== 'confirmed') return;
    const timer = window.setTimeout(() => {
      setTradeState('idle');
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [tradeState]);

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

  const openBuyConfirm = () => {
    setInlineError(null);
    setLotThousands(1);
    setTradeState('confirm_buy');
  };

  const openSellConfirm = () => {
    setInlineError(null);
    setLotThousands(Math.min(Math.max(1, heldShotThousands || 1), Math.max(1, maxSellableK)));
    setTradeState('confirm_sell');
  };

  const handleConfirmBuy = async () => {
    setInlineError(null);
    if (lockedByPlan) {
      onOpenPricing();
      return;
    }
    if (!isSignedIn) {
      onOpenAuth(`Sign in to buy ${activeLotK}k shots on ${system.name}.`);
      return;
    }
    if (!memberActive) {
      onOpenPricing();
      return;
    }
    setSubmitting(true);
    try {
      const receipt = await onBuyInline(system, activeLotK);
      if (receipt) {
        setConfirmedSummary({
          side: 'buy',
          shotThousands: activeLotK,
          tokensAmount: receipt.tokensAmount,
          usdAmount: receipt.grossUsd,
          settlementId: receipt.settlementId,
        });
        setTradeState('confirmed');
      } else {
        setInlineError('Unable to settle buy order. Check plan status and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSell = async () => {
    setInlineError(null);
    if (lockedByPlan) {
      onOpenPricing();
      return;
    }
    if (!isSignedIn) {
      onOpenAuth(`Sign in to sell ${activeLotK}k shots on ${system.name}.`);
      return;
    }
    if (maxSellableK < 1) {
      setInlineError('No held shot allocation or PAYG balance available to sell.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await onSellInline(system, activeLotK, heldShotThousands);
      if (result) {
        setConfirmedSummary({
          side: 'sell',
          shotThousands: activeLotK,
          tokensAmount: result.receipt.tokensAmount,
          usdAmount: result.netRedemptionUsd,
          settlementId: result.receipt.settlementId,
        });
        setTradeState('confirmed');
      } else {
        setInlineError('Unable to settle sell order. Verify available balance and retry.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const deltaPositive = history.priceDeltaPct >= 0;
  const sellLotOptions = useMemo(() => {
    const base = [1, 2, 5].filter((v) => v <= maxSellableK);
    if (maxSellableK > 0 && !base.includes(maxSellableK) && maxSellableK <= 50) {
      base.push(maxSellableK);
    }
    return base.length > 0 ? base : [1];
  }, [maxSellableK]);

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
                <stop offset="0%" stopColor="#FF5516" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#FF5516" stopOpacity={0.01} />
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
              tick={{ fill: '#FF8C5A', fontSize: 9.5, fontFamily: 'monospace' }}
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
              tick={{ fill: '#22D3EE', fontSize: 9.5, fontFamily: 'monospace' }}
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
                stroke="#FF6A33"
                strokeWidth={1.75}
                fill={`url(#priceFill_${gradientUid})`}
                activeDot={{ r: 3.5, fill: '#FF6A33', stroke: '#0E1016', strokeWidth: 1.5 }}
                animationDuration={220}
              />
            )}
            {seriesMode !== 'price' && (
              <Line
                yAxisId="err"
                type="monotone"
                dataKey="twoQubitErrorPct"
                name="2Q Gate Error"
                stroke="#22D3EE"
                strokeWidth={1.6}
                strokeDasharray="3 2"
                dot={false}
                activeDot={{ r: 3.5, fill: '#22D3EE', stroke: '#0E1016', strokeWidth: 1.5 }}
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
        <span className={heldShotThousands > 0 ? 'text-emerald-300' : 'text-[#787E8F]'}>
          {heldShotThousands > 0
            ? `Held ${heldShotThousands}k shots`
            : maxSellableK > 0
              ? `Pool ${maxSellableK}k sellable`
              : '0k held'}
        </span>
      </div>

      {/* Inline Buy / Sell Transaction Strip with Confirmation States */}
      <div className="border-t border-white/[0.07] pt-2.5">
        {tradeState === 'idle' && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={openBuyConfirm}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/12 px-3 text-xs font-semibold text-emerald-200 whitespace-nowrap transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20 hover:text-white"
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              <span>Buy · ${system.pricing.per1kShotsUsd.toFixed(2)}</span>
            </button>
            <button
              type="button"
              onClick={openSellConfirm}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-200 whitespace-nowrap transition-colors hover:border-rose-400/55 hover:bg-rose-500/20 hover:text-white"
            >
              <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
              <span>
                Sell{heldShotThousands > 0 ? ` · ${heldShotThousands}k` : ''}
              </span>
            </button>
          </div>
        )}

        {tradeState === 'confirm_buy' && (
          <div className="space-y-2 rounded-lg border border-emerald-400/30 bg-[#10161B] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-semibold text-emerald-300">
                Confirm Buy Allocation
              </span>
              <button
                type="button"
                onClick={() => {
                  setInlineError(null);
                  setTradeState('idle');
                }}
                aria-label="Cancel buy transaction"
                className="rounded p-0.5 text-[#8B91A2] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-[#9BA1B0]">Shot Lot</span>
              <div className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
                {BUY_LOT_OPTIONS.map((k) => {
                  const active = activeLotK === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setLotThousands(k)}
                      className={`min-h-[26px] rounded border px-2 whitespace-nowrap transition-colors ${
                        active
                          ? 'border-emerald-400/65 bg-emerald-500/20 text-white'
                          : 'border-white/[0.08] bg-[#161922] text-[#9BA1B0] hover:text-white'
                      }`}
                    >
                      {k}k
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <span className="text-[#9BA1B0]">
                +{formatTokenCount(lotPricing.tokensAmount)} tok · 75% API (${lotPricing.wholesaleQpuApiUsd.toFixed(2)})
              </span>
              <span className="font-semibold text-white">${lotPricing.grossUsd.toFixed(2)}</span>
            </div>

            {inlineError && (
              <p className="font-mono text-[10px] text-amber-300">{inlineError}</p>
            )}

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setInlineError(null);
                  setTradeState('idle');
                }}
                className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-white/[0.12] bg-[#161922] px-2.5 text-xs font-medium text-[#C8CDD9] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmBuy()}
                className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 text-xs font-semibold text-[#08120E] whitespace-nowrap transition-colors hover:bg-emerald-400 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span>Settling...</span>
                  </>
                ) : lockedByPlan ? (
                  <>
                    <Lock className="h-3 w-3 shrink-0" />
                    <span>Unlock Pro</span>
                  </>
                ) : !isSignedIn ? (
                  <span>Sign in to Buy</span>
                ) : (
                  <span>Confirm Buy</span>
                )}
              </button>
            </div>
          </div>
        )}

        {tradeState === 'confirm_sell' && (
          <div className="space-y-2 rounded-lg border border-rose-400/30 bg-[#181116] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-semibold text-rose-300">
                Confirm Sell Allocation
              </span>
              <button
                type="button"
                onClick={() => {
                  setInlineError(null);
                  setTradeState('idle');
                }}
                aria-label="Cancel sell transaction"
                className="rounded p-0.5 text-[#8B91A2] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {maxSellableK < 1 ? (
              <>
                <p className="text-[11px] leading-relaxed text-[#C8CDD9]">
                  No held shots or convertible PAYG tokens for {system.name} yet. Buy an allocation first to sell at spot rate.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setTradeState('idle')}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-white/[0.12] bg-[#161922] px-2.5 text-xs font-medium text-[#C8CDD9] whitespace-nowrap hover:border-white/25 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={openBuyConfirm}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-emerald-500 px-2.5 text-xs font-semibold text-[#08120E] whitespace-nowrap hover:bg-emerald-400"
                  >
                    Switch to Buy
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] text-[#9BA1B0]">
                    Sell Lot (max {maxSellableK}k)
                  </span>
                  <div className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
                    {sellLotOptions.map((k) => {
                      const active = activeLotK === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setLotThousands(k)}
                          className={`min-h-[26px] rounded border px-2 whitespace-nowrap transition-colors ${
                            active
                              ? 'border-rose-400/65 bg-rose-500/20 text-white'
                              : 'border-white/[0.08] bg-[#161922] text-[#9BA1B0] hover:text-white'
                          }`}
                        >
                          {k === maxSellableK && k > 5 ? `Max (${k}k)` : `${k}k`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
                  <span className="text-[#9BA1B0]">
                    -{formatTokenCount(lotPricing.tokensAmount)} tok redeemed
                  </span>
                  <span className="font-semibold text-emerald-300">
                    +${lotPricing.wholesaleQpuApiUsd.toFixed(2)} spot
                  </span>
                </div>

                {inlineError && (
                  <p className="font-mono text-[10px] text-amber-300">{inlineError}</p>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setInlineError(null);
                      setTradeState('idle');
                    }}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-white/[0.12] bg-[#161922] px-2.5 text-xs font-medium text-[#C8CDD9] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmSell()}
                    className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-rose-500 px-2.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-rose-400 disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        <span>Settling...</span>
                      </>
                    ) : !isSignedIn ? (
                      <span>Sign in to Sell</span>
                    ) : (
                      <span>Confirm Sell</span>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {tradeState === 'confirmed' && confirmedSummary && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
              <div className="min-w-0 font-mono text-[10.5px] tabular-nums">
                <div className="truncate font-semibold text-white">
                  {confirmedSummary.side === 'buy' ? 'Buy Confirmed' : 'Sell Confirmed'} ·{' '}
                  {confirmedSummary.shotThousands}k shots
                </div>
                <div className="truncate text-emerald-200/90">
                  {confirmedSummary.side === 'buy' ? '+' : '-'}
                  {formatTokenCount(confirmedSummary.tokensAmount)} tok · $
                  {confirmedSummary.usdAmount.toFixed(2)} · #{confirmedSummary.settlementId.slice(-6)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTradeState('idle')}
              className="shrink-0 rounded border border-white/[0.12] bg-[#111319] px-2 py-1 font-mono text-[10px] text-[#C8CDD9] whitespace-nowrap hover:text-white"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
