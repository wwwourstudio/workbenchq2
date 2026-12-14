import type { BillingCycle, SubscriptionTier } from '../src/types/workbench.ts';
import type { HoldingLot, SubscriptionDoc } from './payments/service.ts';
import { COL, type PayStore } from './payments/store.ts';

export interface ServerUserEntitlement {
  uid: string;
  tier: SubscriptionTier;
  billingCycle: BillingCycle;
  subscriptionStatus: 'active' | 'trialing' | 'canceled';
  tokenBalance: number;
  paygTokenBalance: number;
  heldShotsKBySystem: Record<string, number>;
  trialEndsAtMs?: number;
  updatedAtMs: number;
}

const TIER_TOKEN_GRANTS: Record<SubscriptionTier, number> = {
  free: 25_000,
  pro: 250_000,
  lab: 2_000_000,
};

const MAX_SANDBOX_ENTRIES = 10_000;
const MAX_PAYG_BALANCE = 50_000_000;

export class EntitlementConflictError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export interface ServerEntitlementsOptions {
  payStore?: PayStore | null;
  paypalEnabled?: boolean;
}

export interface ServerEntitlementsService {
  readonly paypalEnabled: boolean;
  getEntitlement(uid: string): Promise<ServerUserEntitlement>;
  applySandboxPlan(
    uid: string,
    tier: SubscriptionTier,
    billingCycle: BillingCycle,
  ): Promise<ServerUserEntitlement>;
  applySandboxCancel(uid: string): Promise<ServerUserEntitlement>;
  applySandboxPaygPack(uid: string, addedTokens: number): Promise<ServerUserEntitlement>;
  recordTokenPurchase(
    uid: string,
    params: { tokensAdded: number; customShotsK?: number; systemIds?: string[] },
  ): Promise<ServerUserEntitlement>;
  recordTokenSell(
    uid: string,
    params: { systemId: string; shotsK: number; tokensPer1kShots: number; tokensAmount: number },
  ): Promise<{ ok: true; entitlement: ServerUserEntitlement } | { ok: false; error: string }>;
}

function sanitizeTier(raw: unknown): SubscriptionTier {
  return raw === 'pro' || raw === 'lab' ? raw : 'free';
}

export function createServerEntitlements(
  options: ServerEntitlementsOptions = {},
): ServerEntitlementsService {
  const payStore = options.payStore ?? null;
  const paypalEnabled = Boolean(options.paypalEnabled);
  const store = new Map<string, ServerUserEntitlement>();
  let queue: Promise<unknown> = Promise.resolve();

  const serialize = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const makeDefault = (uid: string): ServerUserEntitlement => ({
    uid,
    tier: 'free',
    billingCycle: 'monthly',
    subscriptionStatus: 'trialing',
    tokenBalance: TIER_TOKEN_GRANTS.free,
    paygTokenBalance: 0,
    heldShotsKBySystem: {},
    trialEndsAtMs: Date.now() + 7 * 86_400_000,
    updatedAtMs: Date.now(),
  });

  const touchSet = (uid: string, state: ServerUserEntitlement) => {
    if (store.has(uid)) {
      store.delete(uid);
    } else if (store.size >= MAX_SANDBOX_ENTRIES) {
      const oldest = store.keys().next().value;
      if (oldest !== undefined) store.delete(oldest);
    }
    store.set(uid, state);
  };

  const loadFromPayStore = async (uid: string): Promise<ServerUserEntitlement> => {
    const base = makeDefault(uid);
    if (!payStore) return base;
    try {
      const [sub, userDoc, lots] = await Promise.all([
        payStore.get<SubscriptionDoc>(COL.subscriptions, uid),
        payStore.get<Record<string, unknown>>(COL.users, uid),
        payStore.query<HoldingLot>(COL.holdings, [['uid', uid]], 500),
      ]);

      const heldShotsKBySystem: Record<string, number> = {};
      for (const lot of lots) {
        const freeShots = Math.max(0, Number(lot.shots || 0) - Number(lot.listedShots || 0));
        if (freeShots > 0 && typeof lot.systemId === 'string') {
          heldShotsKBySystem[lot.systemId] =
            (heldShotsKBySystem[lot.systemId] ?? 0) + Math.floor(freeShots / 1000);
        }
      }

      if (sub && (sub.status === 'active' || sub.status === 'past_due')) {
        const tier = sanitizeTier(sub.tier);
        return {
          uid,
          tier,
          billingCycle: sub.cycle === 'annual' ? 'annual' : 'monthly',
          subscriptionStatus: 'active',
          tokenBalance:
            typeof userDoc?.tokenBalance === 'number'
              ? Math.max(0, Math.round(userDoc.tokenBalance))
              : TIER_TOKEN_GRANTS[tier],
          paygTokenBalance:
            typeof userDoc?.paygTokenBalance === 'number'
              ? Math.min(MAX_PAYG_BALANCE, Math.max(0, Math.round(userDoc.paygTokenBalance)))
              : 0,
          heldShotsKBySystem,
          updatedAtMs: Date.now(),
        };
      }

      if (userDoc) {
        const tier = sanitizeTier(userDoc.tier);
        const status =
          userDoc.subscriptionStatus === 'active' || userDoc.subscriptionStatus === 'canceled'
            ? userDoc.subscriptionStatus
            : 'trialing';
        // Without a PayPal subscription record when PayPal is enabled, non-paid accounts cap at free tier.
        const effectiveTier = paypalEnabled && status !== 'active' ? 'free' : tier;
        return {
          uid,
          tier: effectiveTier,
          billingCycle: userDoc.billingCycle === 'annual' ? 'annual' : 'monthly',
          subscriptionStatus: status,
          tokenBalance:
            typeof userDoc.tokenBalance === 'number'
              ? Math.max(0, Math.round(userDoc.tokenBalance))
              : TIER_TOKEN_GRANTS[effectiveTier],
          paygTokenBalance:
            typeof userDoc.paygTokenBalance === 'number'
              ? Math.min(MAX_PAYG_BALANCE, Math.max(0, Math.round(userDoc.paygTokenBalance)))
              : 0,
          heldShotsKBySystem,
          trialEndsAtMs:
            typeof userDoc.trialEndsAtMs === 'number' ? userDoc.trialEndsAtMs : undefined,
          updatedAtMs: Date.now(),
        };
      }
      return { ...base, heldShotsKBySystem };
    } catch {
      return base;
    }
  };

  const getOrInit = async (uid: string): Promise<ServerUserEntitlement> => {
    if (paypalEnabled) {
      return loadFromPayStore(uid);
    }
    const existing = store.get(uid);
    if (existing) return existing;
    const loaded = await loadFromPayStore(uid);
    touchSet(uid, loaded);
    return loaded;
  };

  return {
    paypalEnabled,

    async getEntitlement(uid: string): Promise<ServerUserEntitlement> {
      return serialize(() => getOrInit(uid));
    },

    async applySandboxPlan(
      uid: string,
      tier: SubscriptionTier,
      billingCycle: BillingCycle,
    ): Promise<ServerUserEntitlement> {
      if (paypalEnabled) {
        throw new EntitlementConflictError(
          'Live PayPal checkout is enabled. Complete checkout through PayPal to change your plan.',
          409,
        );
      }
      return serialize(async () => {
        const current = await getOrInit(uid);
        const safeTier = sanitizeTier(tier);
        const safeCycle: BillingCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
        const now = Date.now();
        const updated: ServerUserEntitlement = {
          ...current,
          tier: safeTier,
          billingCycle: safeCycle,
          subscriptionStatus: safeTier === 'free' ? 'trialing' : 'active',
          tokenBalance: TIER_TOKEN_GRANTS[safeTier],
          trialEndsAtMs: safeTier === 'free' ? now + 7 * 86_400_000 : undefined,
          updatedAtMs: now,
        };
        touchSet(uid, updated);
        return updated;
      });
    },

    async applySandboxCancel(uid: string): Promise<ServerUserEntitlement> {
      if (paypalEnabled) {
        throw new EntitlementConflictError(
          'Live PayPal checkout is enabled. Cancel memberships from Billing & Account.',
          409,
        );
      }
      return serialize(async () => {
        const current = await getOrInit(uid);
        const updated: ServerUserEntitlement = {
          ...current,
          tier: 'free',
          billingCycle: 'monthly',
          subscriptionStatus: 'canceled',
          tokenBalance: 0,
          trialEndsAtMs: undefined,
          updatedAtMs: Date.now(),
        };
        touchSet(uid, updated);
        return updated;
      });
    },

    async applySandboxPaygPack(uid: string, addedTokens: number): Promise<ServerUserEntitlement> {
      if (paypalEnabled) {
        throw new EntitlementConflictError(
          'Live PayPal checkout is enabled. Purchase PAYG packs via PayPal checkout.',
          409,
        );
      }
      return serialize(async () => {
        const current = await getOrInit(uid);
        const safeAdded = Math.max(0, Math.min(MAX_PAYG_BALANCE, Math.round(addedTokens)));
        const updated: ServerUserEntitlement = {
          ...current,
          paygTokenBalance: Math.min(MAX_PAYG_BALANCE, current.paygTokenBalance + safeAdded),
          updatedAtMs: Date.now(),
        };
        touchSet(uid, updated);
        return updated;
      });
    },

    async recordTokenPurchase(
      uid: string,
      params: { tokensAdded: number; customShotsK?: number; systemIds?: string[] },
    ): Promise<ServerUserEntitlement> {
      if (paypalEnabled) {
        throw new EntitlementConflictError(
          'Live PayPal checkout is enabled. Purchase QPU tokens and shots via PayPal checkout.',
          409,
        );
      }
      return serialize(async () => {
        const current = await getOrInit(uid);
        const nextHeld = { ...current.heldShotsKBySystem };
        if (params.customShotsK && params.customShotsK > 0 && Array.isArray(params.systemIds)) {
          for (const sysId of params.systemIds) {
            nextHeld[sysId] = Math.min(
              10_000,
              (nextHeld[sysId] ?? 0) + Math.round(params.customShotsK),
            );
          }
        }
        const safeAdded = Math.max(0, Math.min(MAX_PAYG_BALANCE, Math.round(params.tokensAdded)));
        const updated: ServerUserEntitlement = {
          ...current,
          paygTokenBalance: Math.min(MAX_PAYG_BALANCE, current.paygTokenBalance + safeAdded),
          heldShotsKBySystem: nextHeld,
          updatedAtMs: Date.now(),
        };
        touchSet(uid, updated);
        return updated;
      });
    },

    async recordTokenSell(
      uid: string,
      params: { systemId: string; shotsK: number; tokensPer1kShots: number; tokensAmount: number },
    ): Promise<{ ok: true; entitlement: ServerUserEntitlement } | { ok: false; error: string }> {
      if (paypalEnabled) {
        return {
          ok: false,
          error: 'Live PayPal checkout is enabled. Manage or resell QPU lots through Billing.',
        };
      }
      return serialize(async () => {
        const current = await getOrInit(uid);
        const heldForSystem = current.heldShotsKBySystem[params.systemId] ?? 0;
        const maxPaygShotsK = Math.floor(
          current.paygTokenBalance / Math.max(1, params.tokensPer1kShots),
        );
        if (params.shotsK > Math.max(heldForSystem, maxPaygShotsK)) {
          return {
            ok: false,
            error:
              'Insufficient server-verified QPU shot allocation or PAYG token balance for this sell order.',
          };
        }
        const nextHeld = { ...current.heldShotsKBySystem };
        if (heldForSystem >= params.shotsK) {
          nextHeld[params.systemId] = heldForSystem - params.shotsK;
        }
        const nextPayg = Math.max(0, current.paygTokenBalance - Math.round(params.tokensAmount));
        const updated: ServerUserEntitlement = {
          ...current,
          paygTokenBalance: nextPayg,
          heldShotsKBySystem: nextHeld,
          updatedAtMs: Date.now(),
        };
        touchSet(uid, updated);
        return { ok: true, entitlement: updated };
      });
    },
  };
}
