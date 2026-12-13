import { QPU_SYSTEM_BY_ID } from '../../engine/qpuCatalogAndPricing.ts';
import { QPU_FEE_BPS, type MarketFill } from '../../engine/qpuMarket.ts';
import { receiptNumber, type LineItem, type ReceiptData } from './PaymentUi.tsx';

const shotsLabel = (n: number) => `${n.toLocaleString('en-US')} shots`;
const rate = (c: number) => `$${(c / 100).toFixed(2)}/1k`;

/** Turn any marketplace fill into a customer-facing receipt with the fee split spelled out. */
export function receiptFromFill(fill: MarketFill): ReceiptData {
  const sys = QPU_SYSTEM_BY_ID[fill.systemId];
  const name = sys?.name ?? fill.systemId;
  const base = { number: receiptNumber(fill.id), atMs: fill.atMs, counterparty: fill.counterparty };
  const paidWith = (): LineItem[] =>
    fill.creditUsedCents
      ? [
          { label: 'Paid with WorkBenchQ credit', cents: fill.creditUsedCents, info: true },
          ...(fill.grossCents > fill.creditUsedCents
            ? [{ label: 'Paid with card on file', cents: fill.grossCents - fill.creditUsedCents, info: true }]
            : []),
        ]
      : [{ label: 'Paid with card on file', cents: fill.grossCents, info: true }];
  switch (fill.venue) {
    case 'spot':
      return {
        ...base,
        title: `QPU shots · ${name}`,
        status: 'paid',
        items: [
          { label: shotsLabel(fill.shots), detail: rate(fill.per1kCents), cents: fill.grossCents },
          { label: `To ${fill.counterparty} (${100 - QPU_FEE_BPS.qpu_spot / 100}%)`, cents: fill.netCents, info: true },
          { label: `WorkBenchQ platform (${QPU_FEE_BPS.qpu_spot / 100}%)`, cents: fill.feeCents, info: true },
          ...paidWith(),
        ],
        totalLabel: 'Total paid',
        footnote: 'Shots are added to My QPU Shots. Unused shots can be sold back or listed for resale at any time.',
      };
    case 'resale':
      return {
        ...base,
        title: `Resale QPU shots · ${name}`,
        status: 'paid',
        items: [
          { label: shotsLabel(fill.shots), detail: rate(fill.per1kCents), cents: fill.grossCents },
          { label: 'Seller receives', cents: fill.netCents, info: true },
          { label: `Marketplace fee (${QPU_FEE_BPS.qpu_trade / 100}%, paid by seller)`, cents: fill.feeCents, info: true },
          ...paidWith(),
        ],
        totalLabel: 'Total paid',
        footnote: 'Buyers pay no fee on resale. The seller is shown only as an anonymous holder tag.',
      };
    case 'sell_back':
      return {
        ...base,
        title: `Sold QPU shots · ${name}`,
        status: 'credited',
        items: [{ label: shotsLabel(fill.shots), detail: `${rate(fill.per1kCents)} bid`, cents: fill.grossCents }],
        totalLabel: 'Credited to wallet',
        footnote: `${fill.note ? `${fill.note}. ` : ''}Credit pays for your next buy first.`,
      };
    case 'resale_sold':
      return {
        ...base,
        title: `Resale sold · ${name}`,
        status: 'credited',
        items: [
          { label: shotsLabel(fill.shots), detail: rate(fill.per1kCents), cents: fill.grossCents },
          { label: `Marketplace fee (${QPU_FEE_BPS.qpu_trade / 100}%)`, cents: -fill.feeCents },
        ],
        totalLabel: 'Credited to wallet',
      };
    case 'dispatch':
      return {
        ...base,
        title: `Shots run · ${name}`,
        status: 'used',
        items: [{ label: shotsLabel(fill.shots), detail: 'at cost basis', cents: fill.grossCents }],
        totalLabel: 'Value used',
        footnote: 'Spent by the Shot Orchestrator, oldest shots first. No tokens were billed for these shots.',
      };
    case 'bounty':
    default:
      return {
        ...base,
        title: `Compute bounty pledge · ${name}`,
        status: 'escrowed',
        items: [{ label: shotsLabel(fill.shots), detail: 'at cost basis', cents: fill.grossCents }],
        totalLabel: 'Held in escrow',
        footnote: 'Released to the solver when a verified proof solves the kernel. Returned to you if the deadline passes.',
      };
  }
}
