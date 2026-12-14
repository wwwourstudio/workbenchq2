import type {
  BillingCycle,
  PaygTokenPack,
  SubscriptionTier,
  TokenActionKey,
  UserProfileDoc,
} from '../types/workbench.ts';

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
  maxMeshQpus: number;
  allowRoadmapQpus: boolean;
  jepaMatchLevel: string;
  includedQpuApiCreditUsd: number;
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
    tagline: '7-day free trial, then $29/mo with 2-QPU Live Mesh matching and PAYG API tokens.',
    monthlyPriceUsd: 29,
    annualMonthlyPriceUsd: 24,
    trialDays: STARTER_TRIAL_DAYS,
    includedMonthlyTokens: 25_000,
    dailyPromptLimit: 25_000,
    maxTiles: 128,
    maxQubits: 6,
    maxMeshQpus: 2,
    allowRoadmapQpus: false,
    jepaMatchLevel: 'Domain Presets & Basic Match',
    includedQpuApiCreditUsd: 9.38,
    allowWebGpu: false,
    allowCodegen: false,
    allowMonteCarloDistill: false,
    allowPaygTokens: true,
    thinkingMode: 'low',
    ctaLabel: 'Start 7-Day Free Trial',
    features: [
      '7 free days ($29/mo after) · 25,000 tokens/cycle (75% QPU API pool)',
      'Quantum Matchmaker: pool up to 2 Live GA QPUs per mesh',
      'JEPA Domain Presets + 6-qubit OpenQASM 3.0 compiler',
      'Unlocks PAYG QPU token packs (25% WBQ / 75% API payout)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'AI JEPA Mesh Architect, 5-QPU Live + Roadmap pooling, WebGPU & 250k tokens/mo.',
    monthlyPriceUsd: 200,
    annualMonthlyPriceUsd: 164,
    trialDays: 0,
    includedMonthlyTokens: 250_000,
    dailyPromptLimit: 250_000,
    maxTiles: 512,
    maxQubits: 10,
    maxMeshQpus: 5,
    allowRoadmapQpus: true,
    jepaMatchLevel: 'AI JEPA Mesh Architect',
    includedQpuApiCreditUsd: 75,
    allowWebGpu: true,
    allowCodegen: true,
    allowMonteCarloDistill: false,
    allowPaygTokens: true,
    thinkingMode: 'medium',
    ctaLabel: 'Subscribe to Pro ($200/mo)',
    features: [
      '250,000 tokens/mo ($75 QPU API pool) + PAYG direct token packs',
      'Quantum Matchmaker: up to 5 Live + 2027 Roadmap QPUs per mesh',
      'AI JEPA Mesh Architect with cost & fidelity refinement controls',
      'WebGPU 4D Lattice (512 tiles), 10Q Bloch & Rust/WGSL/Lean export',
    ],
  },
  lab: {
    id: 'lab',
    name: 'Quantum Lab',
    tagline: 'Full 12-QPU Mesh orchestration, 10k Inverse Architect, 2M tokens/mo & priority dispatch.',
    monthlyPriceUsd: 1000,
    annualMonthlyPriceUsd: 820,
    trialDays: 0,
    includedMonthlyTokens: 2_000_000,
    dailyPromptLimit: 2_000_000,
    maxTiles: 1024,
    maxQubits: 10,
    maxMeshQpus: 12,
    allowRoadmapQpus: true,
    jepaMatchLevel: 'Custom JEPA + 10k Architect',
    includedQpuApiCreditUsd: 525,
    allowWebGpu: true,
    allowCodegen: true,
    allowMonteCarloDistill: true,
    allowPaygTokens: true,
    thinkingMode: 'high',
    ctaLabel: 'Subscribe to Quantum Lab ($1,000/mo)',
    features: [
      '2,000,000 tokens/mo ($525 QPU API pool) + bulk PAYG settlement',
      'Quantum Matchmaker: pool up to 12 Live & Utility Roadmap QPUs',
      'Full AI JEPA Mesh Architect + 10k-Qubit Inverse Solver',
      '200k Monte Carlo stress suite, Q15 Distiller & cross-device sync',
    ],
  },
};

export function getTierMeshAllowance(
  profile: UserProfileDoc | null,
  isSignedIn: boolean,
): {
  tierId: SubscriptionTier;
  tierName: string;
  maxMeshQpus: number;
  allowRoadmapQpus: boolean;
  jepaMatchLevel: string;
  isGuestPreview: boolean;
} {
  if (!isSignedIn || !profile || !hasActiveMembership(profile)) {
    return {
      tierId: 'free',
      tierName: 'Guest Preview',
      maxMeshQpus: 2,
      allowRoadmapQpus: false,
      jepaMatchLevel: 'Preview Match (2 Live QPUs)',
      isGuestPreview: true,
    };
  }
  const def = TIER_DEFINITIONS[profile.tier] ?? TIER_DEFINITIONS.free;
  return {
    tierId: def.id,
    tierName: def.name,
    maxMeshQpus: def.maxMeshQpus,
    allowRoadmapQpus: def.allowRoadmapQpus,
    jepaMatchLevel: def.jepaMatchLevel,
    isGuestPreview: false,
  };
}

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
