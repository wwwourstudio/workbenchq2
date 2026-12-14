/**
 * Where the Agent Army finds work outside the Verified Wiki itself.
 *
 * Two sources, both already in the app and both visible to the person:
 *  - Kernels of Truth that are still open, with or without a bounty behind them.
 *  - Mastery 100 capabilities that have an active bounty but no solved kernel.
 *
 * Nothing here claims a bounty or touches money: it only turns a public,
 * unsolved statement into a topic the local agents can try to prove.
 */
import type { WikiDomainId } from '../types/workbench.ts';
import {
  totalPledgedCents,
  type KernelDomain,
  type PublicKernel,
} from './kernelsOfTruth.ts';
import {
  QUANTUM_MASTERY_CAPABILITIES,
  type QuantumMasteryCapability,
  type QuantumMasteryDomainId,
} from './quantumMasteryCatalog.ts';

export interface SourcedMission {
  id: string;
  topic: string;
  domain?: WikiDomainId;
  reason: string;
  priority: 'high' | 'normal';
  kernelId?: string;
  bountyCents?: number;
}

/** Kernel domains map onto the Wiki's own domains so the proof lands in the right shelf. */
const KERNEL_DOMAIN_TO_WIKI: Record<KernelDomain, WikiDomainId> = {
  q15_world_model: 'q15_core',
  lean_proof: 'q15_core',
  quantum_circuit: 'quantum_control',
  guardrail: 'robotics_control',
};

const MASTERY_DOMAIN_TO_WIKI: Record<QuantumMasteryDomainId, WikiDomainId> = {
  chemistry_molecular: 'materials_lattice',
  pharma_biophysics: 'materials_lattice',
  materials_cleantech: 'materials_lattice',
  condensed_matter: 'dynamical_physics',
  combinatorial_opt: 'q15_core',
  financial_engineering: 'q15_core',
  quantum_ml: 'q15_core',
  math_pde_crypto: 'q15_core',
  open_systems_mitigation: 'quantum_control',
  ftqc_2050_horizon: 'quantum_control',
};

/**
 * Link a Mastery capability to a live kernel by tag, number, or strong keyword
 * overlap. Deterministic: the same catalogue and kernels always match the same way.
 */
export function matchCapabilityToKernel(
  cap: QuantumMasteryCapability,
  kernels: PublicKernel[],
): PublicKernel | null {
  const numTag = `mastery-${cap.number}`;
  const numTagPadded = `mastery-${String(cap.number).padStart(2, '0')}`;
  const capIdLower = cap.id.toLowerCase();
  const titleWords = cap.title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);
  const kwLower = cap.keywords.map((k) => k.toLowerCase()).filter((k) => k.length >= 4);

  let best: { kernel: PublicKernel; score: number } | null = null;

  for (const k of kernels) {
    const tagsLower = k.tags.map((t) => t.toLowerCase());
    if (
      tagsLower.includes(numTag) ||
      tagsLower.includes(numTagPadded) ||
      tagsLower.includes(capIdLower)
    ) {
      return k;
    }
    const hay = `${k.title} ${k.statement} ${tagsLower.join(' ')}`.toLowerCase();
    if (hay.includes(`#${String(cap.number).padStart(2, '0')}`) && hay.includes(titleWords[0] ?? '')) {
      return k;
    }

    let score = 0;
    for (const w of titleWords) {
      if (hay.includes(w)) score += 2;
    }
    for (const kw of kwLower) {
      if (hay.includes(kw)) score += 2;
    }
    if (score >= 6 && (!best || score > best.score || (score === best.score && k.status === 'solved'))) {
      best = { kernel: k, score };
    }
  }
  return best?.kernel ?? null;
}

function kernelTopic(k: PublicKernel): string {
  const statement = k.statement.replace(/\s+/g, ' ').trim();
  // The statement is the thing to prove; the title is what people recognise it by.
  return statement.length >= 24 ? statement.slice(0, 200) : `${k.title}: ${statement}`.slice(0, 200);
}

/**
 * Open kernels, hardest money first. A kernel with a deadline that has already
 * passed is skipped: its bounties have lapsed and nobody is waiting on it.
 */
export function missionsFromKernels(
  kernels: PublicKernel[],
  now = Date.now(),
  limit = 8,
): SourcedMission[] {
  return kernels
    .filter((k) => k.status !== 'solved')
    .filter((k) => k.deadlineMs === null || k.deadlineMs > now)
    .map((k) => ({ k, cents: totalPledgedCents(k) }))
    .sort((a, b) => b.cents - a.cents || a.k.createdAtMs - b.k.createdAtMs)
    .slice(0, limit)
    .map(({ k, cents }) => ({
      id: `k_${k.id}`,
      topic: kernelTopic(k),
      domain: KERNEL_DOMAIN_TO_WIKI[k.domain],
      reason:
        cents > 0
          ? `Open kernel with $${(cents / 100).toFixed(2)} pledged · ${k.hunters} hunter(s).`
          : `Open kernel, no bounty yet · ${k.hunters} hunter(s).`,
      priority: cents > 0 ? ('high' as const) : ('normal' as const),
      kernelId: k.id,
      bountyCents: cents,
    }));
}

/**
 * Mastery 100 capabilities that someone has put a bounty behind and nobody has
 * solved. These are the capabilities the app itself says are still missing.
 */
export function missionsFromMasteryBounties(
  kernels: PublicKernel[],
  limit = 6,
): SourcedMission[] {
  const out: SourcedMission[] = [];
  for (const cap of QUANTUM_MASTERY_CAPABILITIES) {
    const matched = matchCapabilityToKernel(cap, kernels);
    if (!matched || matched.status === 'solved') continue;
    const cents = totalPledgedCents(matched);
    if (cents <= 0) continue;
    out.push({
      id: `m_${cap.id}`,
      topic: `Mastery #${cap.number} — ${cap.title}: ${cap.summary}`.slice(0, 200),
      domain: MASTERY_DOMAIN_TO_WIKI[cap.domainId],
      reason: `Mastery 100 capability with $${(cents / 100).toFixed(2)} pledged and no solution.`,
      priority: 'high',
      kernelId: matched.id,
      bountyCents: cents,
    });
    if (out.length >= limit) break;
  }
  return out.sort((a, b) => (b.bountyCents ?? 0) - (a.bountyCents ?? 0));
}
