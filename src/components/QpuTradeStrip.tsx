import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Loader2, Lock, Tag, X } from 'lucide-react';
import {
  costForShots,
  feeSplit,
  formatUsd,
  QPU_FEE_BPS,
  type MarketFill,
  type MarketListing,
} from '../engine/qpuMarket';
import { FeeBreakdown, money, PaymentMethod, ReceiptDialog, SecureNote } from './payments/PaymentUi';
import { CardCheckout } from './payments/PayPalCardFields';
import { receiptFromFill } from './payments/marketReceipts';
import { qpuMarketStore, useQpuMarket } from '../store/qpuMarketStore';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import type { QpuCatalogSystem, TokenPurchaseSettlementReceipt } from '../types/workbench';

/**
 * Compact buy / sell strip for one QPU card, backed by the shared market ledger.
 * Buy picks the cheapest venue (peer resale, simulated maker or provider spot);
 * Sell either sells now into the best bid or lists shots for resale.
 * Money is simulated: no card is charged anywhere.
 */
interface QpuTradeStripProps {
  system: QpuCatalogSystem;
  isSignedIn: boolean;
  lockedByPlan: boolean;
  paygTokenBalance: number;
  onOpenAuth: (reason: string) => void;
  onOpenPricing: () => void;
  /** Legacy path kept: redeem PAYG tokens for spot credit when you hold no shots. */
  onRedeemTokens: (
    system: QpuCatalogSystem,
    shotThousands: number,
    heldShotThousands: number,
  ) => Promise<{ receipt: TokenPurchaseSettlementReceipt; netRedemptionUsd: number } | null>;
  onAfterTrade?: () => void;
}

type Mode = 'idle' | 'buy' | 'sell';
type SellMode = 'now' | 'list';
const LOTS = [1000, 2000, 5000, 10000];

const chip = (active: boolean) =>
  `min-h-[26px] rounded border px-2 font-mono text-[10.5px] tabular-nums whitespace-nowrap transition-colors ${
    active
      ? 'border-white/30 bg-white/[0.12] text-white font-semibold'
      : 'border-white/[0.08] bg-[#161922] text-[#9BA1B0] hover:border-white/25 hover:text-white'
  }`;
const primaryBtn =
  'inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.06] px-2.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:border-white/30 hover:bg-white/[0.12] disabled:opacity-50';
const submitBtn =
  'inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-2.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-50';
const ghostBtn =
  'inline-flex min-h-[32px] items-center justify-center rounded-lg border border-white/[0.09] bg-[#0A0C12] px-2.5 text-xs font-medium text-[#B8C0D0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-50';

const k = (shots: number) => (shots % 1000 === 0 ? `${shots / 1000}k` : `${(shots / 1000).toFixed(1)}k`);

export const QpuTradeStrip: React.FC<QpuTradeStripProps> = ({
  system,
  isSignedIn,
  lockedByPlan,
  paygTokenBalance,
  onOpenAuth,
  onOpenPricing,
  onRedeemTokens,
  onAfterTrade,
}) => {
  const { market, books, paid } = useQpuMarket();
  const [mode, setMode] = useState<Mode>('idle');
  const [sellMode, setSellMode] = useState<SellMode>('now');
  const [shots, setShots] = useState(1000);
  const [venueId, setVenueId] = useState<string | null>(null);
  const [askCents, setAskCents] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [lastFill, setLastFill] = useState<MarketFill | null>(null);
  const [receiptOpen, setReceiptOpen] = useState<MarketFill | null>(null);

  const book = useMemo(() => qpuMarketStore.bookFor(system), [system, books, market.listings]);
  const lots = market.lots.filter((l) => l.systemId === system.id);
  const held = lots.reduce((a, l) => a + l.shots, 0);
  const available = qpuMarketStore.availableShots(system.id);
  const listed = lots.reduce((a, l) => a + l.listedShots, 0);
  const myListings = market.listings.filter((l) => l.systemId === system.id);
  const paygK = Math.floor(Math.max(0, paygTokenBalance) / Math.max(1, system.pricing.tokensPer1kShots));

  useEffect(() => {
    if (mode !== 'idle') void qpuMarketStore.refreshBook(system.id);
  }, [mode, system.id]);

  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(null), 12000);
    return () => window.clearTimeout(t);
  }, [done]);

  // Venues that can fill the chosen size, cheapest first (provider spot always can).
  const venues = useMemo(
    () =>
      book.asks
        // Real money only buys real shots: the provider (spot) or another holder's paid listing.
        .filter((a) => a.seller !== 'you' && (!paid || a.seller === 'provider' || a.seller === 'peer') && a.shots >= Math.min(shots, 1000))
        .slice(0, 3),
    [book.asks, shots, paid],
  );
  const venue: MarketListing | undefined = venues.find((v) => v.id === venueId) ?? venues[0];
  const fillShots = venue ? Math.min(shots, venue.shots) : shots;
  const buyTotal = venue ? costForShots(fillShots, venue.askPer1kCents) : 0;
  const bestBid = book.bids[0];
  const sellNowTotal = bestBid ? costForShots(Math.min(shots, bestBid.shots), bestBid.bidPer1kCents) : 0;
  const listNet = feeSplit(costForShots(shots, askCents), QPU_FEE_BPS.qpu_trade);
  const spotSplit = feeSplit(buyTotal, QPU_FEE_BPS.qpu_spot);
  const resaleSplit = feeSplit(buyTotal, QPU_FEE_BPS.qpu_trade);

  const gate = (verb: string): boolean => {
    if (lockedByPlan) {
      onOpenPricing();
      return false;
    }
    if (!isSignedIn) {
      onOpenAuth(`Sign in to ${verb} shots on ${system.name}.`);
      return false;
    }
    return true;
  };

  const open = (next: Mode) => {
    setError(null);
    setDone(null);
    setVenueId(null);
    if (next === 'sell') {
      const start = available > 0 ? Math.min(available, 1000) : 1000;
      setShots(start);
      setSellMode('now');
      setAskCents(Math.max(1, Math.round(book.bestAskPer1kCents * 0.99)));
    } else {
      setShots(1000);
    }
    setMode(next);
  };

  const run = async (verb: string, fn: () => Promise<string>) => {
    if (!gate(verb)) return;
    setBusy(true);
    setError(null);
    try {
      setDone(await fn());
      setMode('idle');
      onAfterTrade?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Trade failed. Try again.');
      // Prices may have moved (or a listing sold out): show the fresh book behind the error.
      void qpuMarketStore.refreshBook(system.id);
    } finally {
      setBusy(false);
    }
  };

  const confirmBuy = () =>
    run('buy', async () => {
      const fill = await qpuMarketStore.buy(system, fillShots, venue);
      setLastFill(fill);
      jepaFunctionBus.invoke(
        'qpus',
        `trade_buy:${system.id}`,
        () => fill.shots,
        { payloadHint: Math.round(fill.grossCents / 100), summary: `Market buy ${k(fill.shots)} on ${system.name}` },
      );
      return `Bought ${k(fill.shots)} · ${formatUsd(fill.grossCents)} · ${fill.venue === 'spot' ? 'spot' : 'resale'}`;
    });

  const confirmSell = () =>
    run('sell', async () => {
      if (sellMode === 'list') {
        const l = await qpuMarketStore.list(system, shots, askCents);
        setLastFill(null);
        jepaFunctionBus.invoke(
          'qpus',
          `trade_list:${system.id}`,
          () => l.shots,
          { payloadHint: Math.round(askCents / 100), summary: `Listed ${k(l.shots)} on ${system.name}` },
        );
        return `Listed ${k(l.shots)} at ${formatUsd(l.askPer1kCents)}/1k`;
      }
      const fill = await qpuMarketStore.sellNow(system, shots, bestBid);
      setLastFill(fill);
      jepaFunctionBus.invoke(
        'qpus',
        `trade_sell:${system.id}`,
        () => fill.shots,
        { payloadHint: Math.round(fill.netCents / 100), summary: `Sold ${k(fill.shots)} on ${system.name}` },
      );
      return `Sold ${k(fill.shots)} · +${formatUsd(fill.netCents)} credit`;
    });

  const redeem = () =>
    run('redeem', async () => {
      const r = await onRedeemTokens(system, 1, 0);
      if (!r) throw new Error('Token redemption failed.');
      jepaFunctionBus.invoke(
        'qpus',
        `trade_redeem:${system.id}`,
        () => 1000,
        { payloadHint: Math.round(r.netRedemptionUsd), summary: `Redeemed 1k shots on ${system.name}` },
      );
      return `Redeemed 1k shots of tokens · +$${r.netRedemptionUsd.toFixed(2)}`;
    });

  return (
    <div className="border-t border-white/[0.07] pt-2.5" data-testid={`trade-${system.id}`}>
      {/* Price ladder: spot, resale, bid and held on one fixed line */}
      <div className="mb-2 flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums text-[#8B91A2]">
        <span className="min-w-0 truncate">
          Spot <span className="font-semibold text-[#E8EAF0]">{formatUsd(book.spotPer1kCents)}</span>
          {book.resaleDiscountPct > 0 && (
            <>
              {' · '}Resale <span className="font-semibold text-emerald-300">{formatUsd(book.bestAskPer1kCents)}</span>
            </>
          )}
          {bestBid && (
            <>
              {' · '}Bid <span className="text-[#D6DAE6]">{formatUsd(bestBid.bidPer1kCents)}</span>
            </>
          )}
        </span>
        <span className={`shrink-0 ${held > 0 ? 'font-semibold text-emerald-300' : 'text-[#787F92]'}`}>
          {held > 0 ? `${k(held)} held` : '0 held'}
        </span>
      </div>

      {mode === 'idle' && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => open('buy')} className={primaryBtn}>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#ff8f59]" />
            <span>Buy · from {formatUsd(book.bestAskPer1kCents)}</span>
          </button>
          <button
            type="button"
            onClick={() => open('sell')}
            className={ghostBtn}
            title={available > 0 ? 'Sell now or list for resale' : 'Buy shots first, then sell or list them'}
          >
            <ArrowDownRight className="mr-1.5 h-3.5 w-3.5 shrink-0 text-[#9BA1B0]" />
            <span>{available > 0 ? `Sell · ${k(available)}` : 'Sell'}</span>
          </button>
        </div>
      )}

      {mode !== 'idle' && (
        <div className="space-y-2 rounded-lg border border-white/[0.1] bg-[#121419] p-2.5">
          <div className="flex items-center justify-between gap-2">
            {mode === 'buy' ? (
              <span className="font-mono text-[10.5px] font-semibold text-emphasis">Buy shots</span>
            ) : (
              <div className="inline-flex gap-1">
                <button type="button" className={chip(sellMode === 'now')} onClick={() => setSellMode('now')}>
                  Sell now
                </button>
                <button type="button" className={chip(sellMode === 'list')} onClick={() => setSellMode('list')}>
                  List for resale
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setMode('idle')}
              aria-label="Close trade panel"
              className="rounded p-0.5 text-[#8B91A2] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {mode === 'sell' && available < 1 ? (
            <div className="space-y-2">
              <p className="text-[11px] leading-relaxed text-[#C8CDD9]">
                You hold no free {system.name} shots yet.
                {listed > 0 ? ` ${k(listed)} are listed; cancel a listing to sell them now.` : ''}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={primaryBtn} onClick={() => open('buy')}>
                  Buy 1k · {formatUsd(book.bestAskPer1kCents)}
                </button>
                <button
                  type="button"
                  className={ghostBtn}
                  disabled={busy || paygK < 1}
                  onClick={() => void redeem()}
                  title={paygK < 1 ? 'No PAYG tokens to redeem' : 'Redeem 1k shots worth of PAYG tokens'}
                >
                  Redeem tokens
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1">
                {LOTS.filter((n) => mode === 'buy' || n <= available).map((n) => (
                  <button key={n} type="button" className={chip(shots === n)} onClick={() => setShots(n)}>
                    {k(n)}
                  </button>
                ))}
                {mode === 'sell' && !LOTS.includes(available) && available > 0 && (
                  <button type="button" className={chip(shots === available)} onClick={() => setShots(available)}>
                    All {k(available)}
                  </button>
                )}
              </div>

              {mode === 'buy' && (
                <div className="space-y-1" role="radiogroup" aria-label="Where to buy">
                  {venues.map((v) => {
                    const active = venue?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setVenueId(v.id)}
                        className={`flex w-full items-center justify-between rounded border px-2 py-1 font-mono text-[10.5px] tabular-nums transition-colors ${
                          active ? 'border-line-strong bg-tint text-white' : 'border-white/[0.06] text-[#9BA1B0] hover:border-accent'
                        }`}
                      >
                        <span className="truncate">
                          {v.seller === 'provider' ? `Spot · ${v.sellerTag}` : v.sellerTag}
                          {v.seller !== 'provider' && <span className="text-[#6E7484]"> · {k(v.shots)} left</span>}
                        </span>
                        <span>{formatUsd(v.askPer1kCents)}/1k</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {mode === 'sell' && sellMode === 'list' && (
                <label className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#9BA1B0]">
                  <span>Ask per 1k</span>
                  <span className="inline-flex items-center gap-1">
                    $
                    <input
                      type="number"
                      min={0.01}
                      step={0.01}
                      value={(askCents / 100).toFixed(2)}
                      onChange={(e) => setAskCents(Math.max(1, Math.round(Number(e.target.value) * 100)))}
                      className="w-20 rounded border border-white/[0.1] bg-[#161922] px-1.5 py-0.5 text-right text-white focus:border-accent focus:outline-none"
                      aria-label="Ask price per 1k shots"
                    />
                  </span>
                </label>
              )}

              {/* Itemized review: what you pay, who gets what, and how it is paid */}
              {mode === 'buy' && venue && (
                <>
                  <FeeBreakdown
                    items={
                      venue.seller === 'provider'
                        ? [
                            { label: `${fillShots.toLocaleString('en-US')} shots`, detail: `${money(venue.askPer1kCents)}/1k`, cents: buyTotal },
                            { label: `To ${venue.sellerTag} (75%)`, cents: buyTotal - spotSplit.fee, info: true },
                            { label: 'WorkBenchQ platform (25%)', cents: spotSplit.fee, info: true },
                          ]
                        : [
                            { label: `${fillShots.toLocaleString('en-US')} shots`, detail: `${money(venue.askPer1kCents)}/1k`, cents: buyTotal },
                            { label: 'Buyer fee', cents: 0 },
                            { label: `Seller pays ${QPU_FEE_BPS.qpu_trade / 100}% marketplace fee`, cents: resaleSplit.fee, info: true },
                          ]
                    }
                    totalLabel="Total due"
                  />
                  {paid && isSignedIn && !lockedByPlan ? (
                    <CardCheckout
                      key={`${venue.id}:${fillShots}`}
                      purpose={venue.seller === 'provider' ? 'qpu_spot' : 'qpu_resale'}
                      params={venue.seller === 'provider' ? { systemId: system.id, shots: fillShots } : { listingId: venue.id, shots: fillShots }}
                      amountCents={buyTotal}
                      onBusyChange={setBusy}
                      onPaid={(receipt) => {
                        void qpuMarketStore
                          .recordPaidBuy(system, fillShots, venue.seller === 'provider' ? 'spot' : 'resale', receipt, venue.sellerTag)
                          .then((fill) => {
                            setLastFill(fill);
                            setDone(`Bought ${k(fill.shots)} · ${formatUsd(fill.grossCents)} · paid by card`);
                            setMode('idle');
                            onAfterTrade?.();
                          });
                      }}
                    />
                  ) : (
                    <PaymentMethod creditCents={market.creditCents} dueCents={buyTotal} compact />
                  )}
                </>
              )}
              {paid && mode === 'sell' && sellMode === 'now' && (
                <p className="font-mono text-[10px] text-[#9BA1B0]">Instant sell-back is not available with card payments yet. List your shots for resale instead.</p>
              )}
              {mode === 'sell' && sellMode === 'now' && bestBid && (
                <FeeBreakdown
                  items={[
                    { label: `${Math.min(shots, bestBid.shots).toLocaleString('en-US')} shots`, detail: `${money(bestBid.bidPer1kCents)}/1k · ${bestBid.label}`, cents: sellNowTotal },
                    { label: 'Fee', cents: 0 },
                  ]}
                  totalLabel="Credited to your wallet"
                />
              )}
              {mode === 'sell' && sellMode === 'list' && (
                <FeeBreakdown
                  items={[
                    { label: `${shots.toLocaleString('en-US')} shots`, detail: `${money(askCents)}/1k`, cents: listNet.gross },
                    { label: `Marketplace fee (${QPU_FEE_BPS.qpu_trade / 100}%, on sale only)`, cents: -listNet.fee },
                  ]}
                  totalLabel="You receive when it sells"
                />
              )}

              {error && <p className="font-mono text-[10px] text-amber-300">{error}</p>}

              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={`${ghostBtn} ${paid && mode === 'buy' && isSignedIn && !lockedByPlan ? 'col-span-2' : ''}`} disabled={busy} onClick={() => setMode('idle')}>
                  Cancel
                </button>
                {!(paid && mode === 'buy' && isSignedIn && !lockedByPlan) && <button
                  type="button"
                  className={submitBtn}
                  disabled={busy || (paid && mode === 'sell' && sellMode === 'now')}
                  onClick={() => void (mode === 'buy' ? confirmBuy() : confirmSell())}
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : lockedByPlan ? (
                    <>
                      <Lock className="h-3 w-3" /> Unlock Pro
                    </>
                  ) : !isSignedIn ? (
                    'Sign in'
                  ) : mode === 'buy' ? (
                    <>
                      <Lock className="h-3 w-3" /> Pay {money(buyTotal)}
                    </>
                  ) : sellMode === 'now' ? (
                    `Sell ${k(shots)}`
                  ) : (
                    `List ${k(shots)}`
                  )}
                </button>}
              </div>
              {!paid && <SecureNote />}
            </>
          )}
        </div>
      )}

      {done && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{done}</span>
          {lastFill && (
            <button
              type="button"
              onClick={() => setReceiptOpen(lastFill)}
              className="shrink-0 underline decoration-white/30 underline-offset-2 hover:text-accent"
            >
              Receipt
            </button>
          )}
        </div>
      )}
      <ReceiptDialog receipt={receiptOpen ? receiptFromFill(receiptOpen) : null} onClose={() => setReceiptOpen(null)} />

      {myListings.length > 0 && (
        <div className="mt-2 space-y-1">
          {myListings.map((l) => (
            <div key={l.id} className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#9BA1B0]">
              <span className="inline-flex items-center gap-1">
                <Tag className="h-3 w-3" /> Listed {k(l.shots)} at {formatUsd(l.askPer1kCents)}/1k
              </span>
              <button
                type="button"
                className="rounded px-1.5 text-[#C8CDD9] hover:text-accent"
                onClick={() => void qpuMarketStore.cancel(l.id).then(() => onAfterTrade?.())}
              >
                Cancel
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
