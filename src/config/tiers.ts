import {
  BillingCycle,
  PaygTokenPack,
  SubscriptionTier,
  TokenActionKey,
  UserProfileDoc,
} from '../types/workbench';

export interface TierDefinition {
  id: SubscriptionTier;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  annualMonthlyPriceUsd: number;
  trialDays: number;
  includedMonthlyTokens: number;
  dailyPromptLimit: number;
  maxTiles: number;
  maxQubits: number;
  allowWebGpu: boolean;
  allowCodegen: boolean;
  allowMonteCarloDistill: boolean;
  allowPaygTokens: boolean;
  thinkingMode: 'low' | 'medium' | 'high';
  ctaLabel: string;
  features: string[];
}

export const GUEST_TOKEN_ALLOWANCE = 1500;
export const STARTER_TRIAL_DAYS = 7;

export const TOKEN_FEE_SCHEDULE: Record<
  TokenActionKey,
  { label: string; tokens: number; unitLabel: string }
> = {
  chat_low: { label: 'AI Chat (Fast)', tokens: 150, unitLabel: '150 tok / turn' },
  chat_medium: { label: 'AI Chat (Balanced)', tokens: 350, unitLabel: '350 tok / turn' },
  chat_high: { label: 'AI Chat (Deep)', tokens: 800, unitLabel: '800 tok / turn' },
  research_launch: { label: 'Deep Research Run', tokens: 4500, unitLabel: '4,500 tok / report' },
  research_followup: { label: 'Research Follow-up', tokens: 500, unitLabel: '500 tok / query' },
  qpu_dispatch: { label: 'QPU Circuit Dispatch', tokens: 250, unitLabel: '250 tok / job' },
  mesh_sync: { label: 'Online Mesh Sync', tokens: 150, unitLabel: '150 tok / sync' },
  mesh_fault_op: { label: 'QEC Fault / Heal Op', tokens: 100, unitLabel: '100 tok / op' },
  stress_audit: { label: 'Monte Carlo / MWPM Stress', tokens: 600, unitLabel: '600 tok / sweep' },
  auto_distill: { label: 'Q15 Auto-Distiller', tokens: 1200, unitLabel: '1,200 tok / run' },
  codegen_export: { label: 'Rust / Lean / WGSL Export', tokens: 400, unitLabel: '400 tok / bundle' },
};

export const PAYG_TOKEN_PACKS: PaygTokenPack[] = [
  {
    id: 'pack_50k',
    label: '50,000 PAYG Tokens',
    tokens: 50_000,
    priceUsd: 25,
    ratePer1kUsd: '$0.50 / 1k tok',
  },
  {
    id: 'pack_250k',
    label: '250,000 PAYG Tokens',
    tokens: 250_000,
    priceUsd: 100,
    ratePer1kUsd: '$0.40 / 1k tok',
  },
  {
    id: 'pack_1m',
    label: '1,000,000 PAYG Tokens',
    tokens: 1_000_000,
    priceUsd: 350,
    ratePer1kUsd: '$0.35 / 1k tok',
  },
];

export const TIER_DEFINITIONS: Record<SubscriptionTier, TierDefinition> = {
  free: {
    id: 'free',
    name: 'Starter',
    tagline: '7-day free trial, then $29/mo with PAYG token eligibility and core Q15 tooling.',
    monthlyPriceUsd: 29,
    annualMonthlyPriceUsd: 24,
    trialDays: STARTER_TRIAL_DAYS,
    includedMonthlyTokens: 25_000,
    dailyPromptLimit: 25_000,
    maxTiles: 128,
    maxQubits: 6,
    allowWebGpu: false,
    allowCodegen: false,
    allowMonteCarloDistill: false,
    allowPaygTokens: true,
    thinkingMode: 'low',
    ctaLabel: 'Start 7-Day Free Trial',
    features: [
      '7 free days included ($29/mo after trial)',
      '25,000 included tokens / cycle (token-use metered)',
      'Unlocks Pay-As-You-Go token top-ups while subscribed',
      'Up to 128 4D tiles + 6-qubit OpenQASM 3.0 solver',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Production WebGPU acceleration, 10Q Bloch inspection & high-volume token pool.',
    monthlyPriceUsd: 200,
    annualMonthlyPriceUsd: 164,
    trialDays: 0,
    includedMonthlyTokens: 250_000,
    dailyPromptLimit: 250_000,
    maxTiles: 512,
    maxQubits: 10,
    allowWebGpu: true,
    allowCodegen: true,
    allowMonteCarloDistill: false,
    allowPaygTokens: true,
    thinkingMode: 'medium',
    ctaLabel: 'Subscribe to Pro ($200/mo)',
    features: [
      '250,000 included tokens / month + PAYG token top-ups',
      'WebGPU WGSL compute up to 512 4D tiles',
      '10-qubit solver + interactive 3D Bloch sphere',
      'Cloud-saved chat threads & quantum workspaces',
      'Rust, WGSL & Lean 4 codegen export (400 tok)',
    ],
  },
  lab: {
    id: 'lab',
    name: 'Quantum Lab',
    tagline: 'Dedicated multi-QPU research lab capacity, 2M tokens/mo & formal verification.',
    monthlyPriceUsd: 1000,
    annualMonthlyPriceUsd: 820,
    trialDays: 0,
    includedMonthlyTokens: 2_000_000,
    dailyPromptLimit: 2_000_000,
    maxTiles: 1024,
    maxQubits: 10,
    allowWebGpu: true,
    allowCodegen: true,
    allowMonteCarloDistill: true,
    allowPaygTokens: true,
    thinkingMode: 'high',
    ctaLabel: 'Subscribe to Quantum Lab ($1,000/mo)',
    features: [
      '2,000,000 included tokens / month + PAYG token packs',
      '1,024+ tile batches & Deep Research agent runs',
      '200,000-trial Monte Carlo + MWPM vs JEPA stress suite',
      'Evolutionary Q15 Auto-Distiller & Causal PQC audits',
      'Priority multi-QPU online sync across devices',
    ],
  },
};

export function getTierPrice(tier: SubscriptionTier, cycle: BillingCycle): number {
  const def = TIER_DEFINITIONS[tier];
  return cycle === 'annual' ? def.annualMonthlyPriceUsd : def.monthlyPriceUsd;
}

export function getTrialDaysRemaining(profile: UserProfileDoc | null): number {
  if (!profile || profile.subscriptionStatus !== 'trialing' || !profile.trialEndsAtMs) return 0;
  const remainingMs = profile.trialEndsAtMs - Date.now();
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 86_400_000);
}

export function hasActiveMembership(profile: UserProfileDoc | null): boolean {
  if (!profile) return false;
  if (profile.subscriptionStatus === 'canceled') return false;
  if (profile.subscriptionStatus === 'trialing') {
    if (profile.trialEndsAtMs && profile.trialEndsAtMs <= Date.now()) {
      return false;
    }
    return true;
  }
  return profile.subscriptionStatus === 'active';
}

export function getTotalAvailableTokens(profile: UserProfileDoc | null): number {
  if (!profile) return 0;
  return Math.max(0, profile.tokenBalance) + Math.max(0, profile.paygTokenBalance);
}

export function formatTokenCount(count: number): string {
  return Math.max(0, Math.round(count)).toLocaleString('en-US');
}
