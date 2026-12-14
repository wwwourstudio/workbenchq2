import type {
  ChatThreadDoc,
  QuantumWorkspaceDoc,
  VerifiedQuantumRunDoc,
} from '../types/workbench';

export type StarterIconKey =
  | 'shield'
  | 'cpu'
  | 'sliders'
  | 'activity'
  | 'code'
  | 'search'
  | 'swords'
  | 'message';

export interface ChatStarterCard {
  id: string;
  iconKey: StarterIconKey;
  title: string;
  label: string;
  prompt: string;
  domain: string;
}

export interface GuestConversationRecord {
  id: string;
  title: string;
  prompt: string;
  updatedAtMs: number;
  turnCount: number;
}

const GUEST_HISTORY_STORAGE_KEY = 'workbench_guest_chat_topics_v1';
const MAX_GUEST_HISTORY = 12;

const GENERIC_THREAD_TITLES = new Set([
  'hi',
  'hello',
  'hey',
  'test',
  'testing',
  'new chat',
  'conversation',
  'help',
  'ok',
  'okay',
  'thanks',
  'thank you',
]);

export const VISITOR_STARTER_POOL: readonly ChatStarterCard[] = [
  {
    id: 'visitor-solve-cancer',
    iconKey: 'shield',
    title: 'Solve Cancer',
    label: 'JEPA clonal world model + Quantum Mesh drug binding',
    prompt:
      'Solve cancer using our JEPA-powered quantum computer mesh super-agent: map clonal resistance forecasting, undruggable molecular targets, and formal safety bounds.',
    domain: 'oncology',
  },
  {
    id: 'visitor-qaoa-6q',
    iconKey: 'cpu',
    title: 'Compile & Verify 6Q QAOA',
    label: 'Run live QIR unrolling + exact statevector',
    prompt:
      'Design a 6-qubit QAOA MaxCut OpenQASM 3.0 circuit, compile and simulate it live through QIR loop unrolling, and inspect our linked quantum computers.',
    domain: 'circuits',
  },
  {
    id: 'visitor-tile-stitch-10k',
    iconKey: 'activity',
    title: 'Stitch 10,000 Logical Qubits',
    label: 'Surface-code lattice surgery & syndrome budget',
    prompt:
      'Design a backward-engineered tile-stitching plan for 10,000 logical qubits: allocate d=11 surface-code tiles, size Wgpu decoders, and verify logical error bounds.',
    domain: 'qec_10k',
  },
  {
    id: 'visitor-lean-gate-envelope',
    iconKey: 'sliders',
    title: 'Prove Q15 GateEnvelope Bounds',
    label: 'Verify IBP Lipschitz clamp in Lean 4',
    prompt:
      'Audit our active GateEnvelope at eps_q15 = 128: derive the Lean 4 Interval Bound Propagation invariants and check QPU savings vs RMSE drift.',
    domain: 'verification',
  },
  {
    id: 'visitor-freivalds-wgpu',
    iconKey: 'code',
    title: 'Audit WebGPU ↔ CPU Parity',
    label: '64-round Freivalds check + WGSL shader trace',
    prompt:
      'Verify bit-exact Q15 parity between our WebGPU WGSL tensor kernel and Rust/CPU oracle using a 64-round Freivalds certificate.',
    domain: 'webgpu',
  },
  {
    id: 'visitor-battery-electrolyte',
    iconKey: 'search',
    title: 'Solid-State Electrolyte VQE',
    label: 'Active-space Hamiltonian + phonon stability bounds',
    prompt:
      'Model a Li-garnet solid-state electrolyte using a 4-qubit VQE active-space Hamiltonian and map finite-temperature phonon degradation bounds.',
    domain: 'materials',
  },
  {
    id: 'visitor-nitrogenase-femoco',
    iconKey: 'search',
    title: 'Catalyst FeMo-co Active Space',
    label: 'QPE orbital correlation & zero-noise extrapolation',
    prompt:
      'Analyze nitrogenase FeMo-co cofactor ground-state energy estimation with active-space reduction, QPE circuit depth bounds, and ZNE mitigation.',
    domain: 'materials',
  },
  {
    id: 'visitor-ghz-benchmark',
    iconKey: 'cpu',
    title: 'Benchmark 8Q GHZ Fidelity',
    label: 'QIR peephole passes + stabilizer verification',
    prompt:
      'Generate an 8-qubit GHZ state in OpenQASM 3.0, apply QIR gate-cancellation passes, and benchmark mitigated fidelity across noisy hardware profiles.',
    domain: 'circuits',
  },
  {
    id: 'visitor-robotics-ibp',
    iconKey: 'swords',
    title: 'Certify Contact-Rich Control',
    label: '200k Monte Carlo stress + JEPA OOD guardrails',
    prompt:
      'Stress-test a JEPA-Q15 contact-rich robotics controller with 200k adversarial bursts and tighten maxDeltaQ15 bounds before physical dispatch.',
    domain: 'robotics',
  },
  {
    id: 'visitor-mixed-qpu-mesh',
    iconKey: 'activity',
    title: 'Route Mixed-Vendor QPU Mesh',
    label: 'Superconducting 50Q × Trapped-Ion 32Q co-scheduling',
    prompt:
      'Partition a hybrid VQE + stabilizer workload across Superconducting 50Q fast gates and Trapped-Ion 32Q all-to-all links with minimal inter-tile latency.',
    domain: 'hardware',
  },
  {
    id: 'visitor-decode-d11',
    iconKey: 'swords',
    title: 'Stress Distance-11 Decoders',
    label: 'Compare Wgpu burst heat map vs MWPM latency',
    prompt:
      'Simulate correlated X/Z stabilizer syndromes on a d=11 Regge lattice and compare real-time Wgpu syndrome burst decoding against classical MWPM latency.',
    domain: 'qec_10k',
  },
  {
    id: 'visitor-kras-neoantigen',
    iconKey: 'shield',
    title: 'KRAS G12D Covalent Docking',
    label: 'VQE binding pocket + neoantigen QUBO ranking',
    prompt:
      'Formulate KRAS G12D covalent pocket scoring as a VQE active-space problem paired with a 6-qubit QAOA personalized neoantigen selection circuit.',
    domain: 'oncology',
  },
];

function sanitizeTitle(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateAtWord(text: string, maxLen: number): string {
  const clean = sanitizeTitle(text);
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, Math.max(12, maxLen - 1));
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLen * 0.5) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[.,:;!?-]+$/, '')}…`;
}

function isMeaningfulTitle(raw: string): boolean {
  const clean = sanitizeTitle(raw).toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (clean.length < 3) return false;
  return !GENERIC_THREAD_TITLES.has(clean);
}

type TopicDomain =
  | 'oncology'
  | 'qec_10k'
  | 'circuits'
  | 'verification'
  | 'webgpu'
  | 'materials'
  | 'robotics'
  | 'hardware'
  | 'general';

function classifyTopicDomain(text: string): TopicDomain {
  const lower = text.toLowerCase();
  if (/cancer|kras|tumor|clonal|neoantigen|oncolog|drug|docking|protein|mrna/.test(lower)) {
    return 'oncology';
  }
  if (/10,?000|10k|tile|stitch|surface code|lattice|syndrome|regge|stabilizer|decoder|mwpm|d=11|logical qubit/.test(lower)) {
    return 'qec_10k';
  }
  if (/webgpu|wgsl|freivalds|shader|wgpu|rust|wasm|tensor kernel/.test(lower)) {
    return 'webgpu';
  }
  if (/lean\s*4|q15|ibp|gateenvelope|eps_q15|axiom|theorem|nonvacuity|sorry|formal|proof|safety bound/.test(lower)) {
    return 'verification';
  }
  if (/qaoa|vqe|qir|openqasm|qasm|statevector|circuit|qubit|ghz|ansatz|qpe|hadamard|cnot|transpil/.test(lower)) {
    return 'circuits';
  }
  if (/battery|electrolyte|catalyst|superconduct|crystal|phonon|femoco|nitrogenase|hamiltonian|material/.test(lower)) {
    return 'materials';
  }
  if (/robot|control|trajectory|contact|ood|autonomous|actuator/.test(lower)) {
    return 'robotics';
  }
  if (/qpu|mesh|trapped.?ion|neutral.?atom|hardware|vendor|routing|cryo/.test(lower)) {
    return 'hardware';
  }
  return 'general';
}

function createPrng(seed?: number): () => number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    let s = (Math.floor(seed) >>> 0) || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return () => {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] / 4294967296;
    };
  }
  return () => Math.random();
}

export function pickRandomVisitorSuggestions(
  count = 2,
  seed?: number,
  excludeIds?: ReadonlySet<string>,
): ChatStarterCard[] {
  const rng = createPrng(seed);
  const candidates = VISITOR_STARTER_POOL.filter((item) => !excludeIds?.has(item.id));
  const pool = [...(candidates.length >= count ? candidates : VISITOR_STARTER_POOL)];

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  const chosen: ChatStarterCard[] = [];
  const usedDomains = new Set<string>();

  // First pass: enforce distinct domains so the cards feel broad & balanced
  for (const item of pool) {
    if (chosen.length >= count) break;
    if (usedDomains.has(item.domain)) continue;
    chosen.push(item);
    usedDomains.add(item.domain);
  }

  // Fallback pass if pool had fewer distinct domains than count
  for (const item of pool) {
    if (chosen.length >= count) break;
    if (chosen.some((c) => c.id === item.id)) continue;
    chosen.push(item);
  }

  return chosen;
}

export function loadGuestConversationHistory(): GuestConversationRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(GUEST_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const records: GuestConversationRecord[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Partial<GuestConversationRecord>;
      const title = typeof obj.title === 'string' ? sanitizeTitle(obj.title) : '';
      const prompt = typeof obj.prompt === 'string' ? sanitizeTitle(obj.prompt) : '';
      const updatedAtMs = typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs) ? obj.updatedAtMs : 0;
      if (!title || !prompt) continue;
      records.push({
        id: typeof obj.id === 'string' ? obj.id : `guest_${updatedAtMs}`,
        title: truncateAtWord(title, 80),
        prompt: prompt.slice(0, 280),
        updatedAtMs,
        turnCount: typeof obj.turnCount === 'number' && obj.turnCount > 0 ? obj.turnCount : 1,
      });
    }
    return records.sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, MAX_GUEST_HISTORY);
  } catch {
    return [];
  }
}

export function recordGuestConversationTurn(prompt: string): GuestConversationRecord[] {
  const cleanPrompt = sanitizeTitle(prompt);
  if (!cleanPrompt || !isMeaningfulTitle(cleanPrompt)) {
    return loadGuestConversationHistory();
  }
  const now = Date.now();
  const shortTitle = truncateAtWord(cleanPrompt, 72);
  const existing = loadGuestConversationHistory();
  const normalized = shortTitle.toLowerCase();
  const matchIdx = existing.findIndex((item) => item.title.toLowerCase() === normalized);

  let next: GuestConversationRecord[];
  if (matchIdx >= 0) {
    const matched = existing[matchIdx];
    const updated: GuestConversationRecord = {
      ...matched,
      prompt: cleanPrompt.slice(0, 280),
      updatedAtMs: now,
      turnCount: matched.turnCount + 1,
    };
    next = [updated, ...existing.filter((_, idx) => idx !== matchIdx)];
  } else {
    const entry: GuestConversationRecord = {
      id: `guest_${now}`,
      title: shortTitle,
      prompt: cleanPrompt.slice(0, 280),
      updatedAtMs: now,
      turnCount: 1,
    };
    next = [entry, ...existing];
  }

  const capped = next.slice(0, MAX_GUEST_HISTORY);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(GUEST_HISTORY_STORAGE_KEY, JSON.stringify(capped));
    } catch {
      // Ignore storage quota failures
    }
  }
  return capped;
}

function buildContinuationCard(
  topicTitle: string,
  domain: TopicDomain,
  indexSuffix: number,
): ChatStarterCard {
  const shortTopic = truncateAtWord(topicTitle, 28);
  const fullTopic = truncateAtWord(topicTitle, 72);

  switch (domain) {
    case 'oncology':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'shield',
        title: `Continue: ${shortTopic}`,
        label: 'Refine molecular targets, clonal bounds & VQE pocket',
        prompt: `Continue our previous investigation on "${fullTopic}": refine the molecular binding active space, clonal escape bounds, and formal safety envelope.`,
        domain,
      };
    case 'qec_10k':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'activity',
        title: `Continue: ${shortTopic}`,
        label: 'Inspect stitched tiles, syndromes & logical error rate',
        prompt: `Continue from "${fullTopic}": verify tile boundary surgery, check d=11 stabilizer syndrome load, and benchmark 10k-qubit logical error margin.`,
        domain,
      };
    case 'circuits':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'cpu',
        title: `Continue: ${shortTopic}`,
        label: 'Optimize QIR depth, transpile & simulate fidelity',
        prompt: `Continue our previous circuit work on "${fullTopic}": apply QIR optimization passes, tighten GateEnvelope noise tolerance, and check mitigated state fidelity.`,
        domain,
      };
    case 'verification':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'sliders',
        title: `Continue: ${shortTopic}`,
        label: 'Harden Lean 4 bounds & discharge residual assumptions',
        prompt: `Continue our formal verification thread on "${fullTopic}": strengthen Lean 4 IBP bounds, verify NonVacuity witnesses, and eliminate open assumptions.`,
        domain,
      };
    case 'webgpu':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'code',
        title: `Continue: ${shortTopic}`,
        label: 'Verify WGSL tensor parity & Freivalds 64-round lock',
        prompt: `Continue our WebGPU compute work on "${fullTopic}": audit WGSL workgroup dispatch, verify 64-round Freivalds parity, and profile throughput.`,
        domain,
      };
    case 'materials':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'search',
        title: `Continue: ${shortTopic}`,
        label: 'Refine active-space Hamiltonian & stability envelope',
        prompt: `Continue our materials study on "${fullTopic}": refine the active-space VQE Hamiltonian, finite-temperature stability, and QPU routing plan.`,
        domain,
      };
    case 'robotics':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'swords',
        title: `Continue: ${shortTopic}`,
        label: 'Expand OOD burst stress & certified safe trajectory bounds',
        prompt: `Continue our control safety thread on "${fullTopic}": stress-test worst-case contact transitions and verify Q15 GateEnvelope margins.`,
        domain,
      };
    case 'hardware':
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'activity',
        title: `Continue: ${shortTopic}`,
        label: 'Rebalance QPU mesh routing & gate calibration drift',
        prompt: `Continue our QPU mesh session on "${fullTopic}": rebalance logical workload across connected nodes using latest T1/2Q error telemetry.`,
        domain,
      };
    default:
      return {
        id: `hist-continue-${indexSuffix}`,
        iconKey: 'message',
        title: `Continue: ${shortTopic}`,
        label: 'Pick up your prior thread with QIR + Lean 4 verification',
        prompt: `Pick up our previous conversation on "${fullTopic}": summarize the next concrete engineering milestone and verify its bounds.`,
        domain,
      };
  }
}

function buildComplementaryCard(
  primaryTitle: string,
  primaryDomain: TopicDomain,
  secondaryTitle: string | null,
  secondaryDomain: TopicDomain | null,
  hasConnectedQpu: boolean,
  verifiedRun: VerifiedQuantumRunDoc | undefined,
  workspace: QuantumWorkspaceDoc | undefined,
): ChatStarterCard {
  // If user has a second distinct previous conversation topic, offer revisiting/connecting it
  if (secondaryTitle && secondaryDomain && secondaryDomain !== primaryDomain) {
    const shortSecond = truncateAtWord(secondaryTitle, 28);
    const fullSecond = truncateAtWord(secondaryTitle, 72);
    return {
      id: 'hist-revisit-secondary',
      iconKey: secondaryDomain === 'circuits' ? 'cpu' : secondaryDomain === 'verification' ? 'sliders' : 'search',
      title: `Revisit: ${shortSecond}`,
      label: `Cross-check with ${truncateAtWord(primaryTitle, 24)}`,
      prompt: `Revisit "${fullSecond}" and cross-check any circuit, Q15 GateEnvelope, or formal invariants relevant to "${truncateAtWord(primaryTitle, 48)}".`,
      domain: secondaryDomain,
    };
  }

  // If a QPU mesh is actively connected, suggest running their prior topic directly on connected hardware
  if (hasConnectedQpu) {
    const shortPrimary = truncateAtWord(primaryTitle, 24);
    return {
      id: 'hist-dispatch-qpu',
      iconKey: 'sliders',
      title: 'Dispatch to Live QPU Mesh',
      label: `Tighten eps_q15 = 64 for ${shortPrimary}`,
      prompt: `Configure GateEnvelope (eps_q15 = 64) and route a verification workload for "${truncateAtWord(primaryTitle, 64)}" across our connected QPU nodes.`,
      domain: 'hardware',
    };
  }

  // Complementary next-stage engineering follow-up based on primary domain
  const fullPrimary = truncateAtWord(primaryTitle, 60);
  switch (primaryDomain) {
    case 'oncology':
      return {
        id: 'hist-next-circuit',
        iconKey: 'cpu',
        title: 'Build Binding VQE Circuit',
        label: `Compile OpenQASM 3.0 ansatz for ${truncateAtWord(primaryTitle, 22)}`,
        prompt: `Design a compact OpenQASM 3.0 VQE or QAOA circuit grounded in "${fullPrimary}" and compile it through QIR optimization.`,
        domain: 'circuits',
      };
    case 'qec_10k':
      return {
        id: 'hist-next-lean-qec',
        iconKey: 'sliders',
        title: 'Prove Logical Error Margin',
        label: 'Lean 4 NonVacuity + Wgpu syndrome parity lock',
        prompt: `Formally verify the threshold margin and 64-round Freivalds decoder parity for "${fullPrimary}" in Lean 4.`,
        domain: 'verification',
      };
    case 'circuits':
      return {
        id: 'hist-next-qec-scale',
        iconKey: 'activity',
        title: 'Scale to 10k-Qubit Mesh',
        label: `Estimate d=11 tile footprint for ${truncateAtWord(primaryTitle, 22)}`,
        prompt: `Map the circuit from "${fullPrimary}" onto a tiled 10,000-logical-qubit Regge lattice and check syndrome overhead vs eps_q15 gating.`,
        domain: 'qec_10k',
      };
    case 'verification':
      return {
        id: 'hist-next-stress',
        iconKey: 'swords',
        title: 'Run 200k Burst Stress Audit',
        label: `Adversarial counterexample hunt for ${truncateAtWord(primaryTitle, 20)}`,
        prompt: `Attack the assumptions behind "${fullPrimary}" with a 200k-sample adversarial burst and verify zero OOD escapes.`,
        domain: 'verification',
      };
    case 'webgpu':
      return {
        id: 'hist-next-10k-heat',
        iconKey: 'activity',
        title: 'Profile 10k Syndrome Heatmap',
        label: 'Test Wgpu pulse waves under peak fault injection',
        prompt: `Benchmark the WebGPU syndrome decoder for "${fullPrimary}" across 10,000 logical qubits under peak burst error injection.`,
        domain: 'qec_10k',
      };
    case 'materials':
      return {
        id: 'hist-next-qir-mat',
        iconKey: 'cpu',
        title: 'Optimize Active-Space QIR',
        label: 'Cut CNOT count + verify Q15 noise gate savings',
        prompt: `Compile and reduce two-qubit gate depth for "${fullPrimary}" using QIR unrolling and check mitigated fidelity.`,
        domain: 'circuits',
      };
    default:
      if (verifiedRun) {
        return {
          id: 'hist-next-verified-run',
          iconKey: 'cpu',
          title: `Replay ${truncateAtWord(verifiedRun.label, 22)}`,
          label: `${verifiedRun.numQubits}Q · ${verifiedRun.mitigatedFidelityPct}% fid verified memory`,
          prompt: `Load verified run "${verifiedRun.label}" (${verifiedRun.numQubits}Q) and connect its circuit invariants to "${fullPrimary}".`,
          domain: 'circuits',
        };
      }
      if (workspace) {
        return {
          id: 'hist-next-workspace',
          iconKey: 'sliders',
          title: `Audit ${truncateAtWord(workspace.name, 22)}`,
          label: `${workspace.presetId} · eps_q15=${workspace.epsQ15} snapshot`,
          prompt: `Inspect saved workspace "${workspace.name}" (${workspace.presetId}, eps_q15=${workspace.epsQ15}, maxDelta=${workspace.maxDeltaQ15}) in the context of "${fullPrimary}".`,
          domain: 'verification',
        };
      }
      return {
        id: 'hist-next-verify-general',
        iconKey: 'shield',
        title: 'Formalize & Verify Bounds',
        label: `Generate Lean 4 theorem for ${truncateAtWord(primaryTitle, 22)}`,
        prompt: `Formally prove the key safety and correctness invariants from "${fullPrimary}" in Lean 4 with a NonVacuity witness.`,
        domain: 'verification',
      };
  }
}

export interface DeriveStarterCardsInput {
  isSignedIn: boolean;
  threads: ChatThreadDoc[];
  guestHistory: GuestConversationRecord[];
  verifiedRuns?: VerifiedQuantumRunDoc[];
  workspaces?: QuantumWorkspaceDoc[];
  hasConnectedQpu?: boolean;
  visitorSeed?: number;
}

export interface DerivedStarterCardsResult {
  mode: 'visitor_random' | 'history_personalized';
  cards: ChatStarterCard[];
}

export function deriveChatStarterCards({
  isSignedIn,
  threads,
  guestHistory,
  verifiedRuns = [],
  workspaces = [],
  hasConnectedQpu = false,
  visitorSeed,
}: DeriveStarterCardsInput): DerivedStarterCardsResult {
  const sortedThreads = [...threads]
    .filter((t) => isMeaningfulTitle(t.title))
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));

  const sortedGuest = [...guestHistory]
    .filter((g) => isMeaningfulTitle(g.title))
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));

  // Combine conversation records (preferring Firestore threads for signed-in users,
  // while seamlessly including returning local guest conversations too).
  const mergedTopics: Array<{ title: string; updatedAtMs: number }> = [];
  const seenNormalized = new Set<string>();

  const pushUnique = (title: string, updatedAtMs: number) => {
    const clean = sanitizeTitle(title);
    const key = clean.toLowerCase();
    if (!clean || seenNormalized.has(key)) return;
    seenNormalized.add(key);
    mergedTopics.push({ title: clean, updatedAtMs });
  };

  for (const t of sortedThreads) {
    pushUnique(t.title, t.updatedAtMs || 0);
  }
  for (const g of sortedGuest) {
    pushUnique(g.title, g.updatedAtMs || 0);
  }

  mergedTopics.sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  // Returning user (with prior conversations) OR logged-in member with prior conversations:
  // synthesize cards grounded in their actual previous conversations.
  if (mergedTopics.length > 0) {
    const primary = mergedTopics[0];
    const primaryDomain = classifyTopicDomain(primary.title);

    // Find first earlier topic with a different domain/subject if available
    const secondary = mergedTopics.slice(1).find((candidate) => {
      const candDomain = classifyTopicDomain(candidate.title);
      return candDomain !== primaryDomain || candidate.title.toLowerCase() !== primary.title.toLowerCase();
    }) ?? null;
    const secondaryDomain = secondary ? classifyTopicDomain(secondary.title) : null;

    const card1 = buildContinuationCard(primary.title, primaryDomain, 0);
    const card2 = buildComplementaryCard(
      primary.title,
      primaryDomain,
      secondary ? secondary.title : null,
      secondaryDomain,
      hasConnectedQpu,
      verifiedRuns[0],
      workspaces[0],
    );

    return {
      mode: 'history_personalized',
      cards: [card1, card2],
    };
  }

  // Logged-in member who has no conversations yet, but has verified runs / workspaces / connected QPU:
  if (isSignedIn && (verifiedRuns.length > 0 || workspaces.length > 0)) {
    const cards: ChatStarterCard[] = [];
    if (verifiedRuns[0]) {
      const run = verifiedRuns[0];
      cards.push({
        id: 'member-verified-run',
        iconKey: 'cpu',
        title: `Extend ${truncateAtWord(run.label, 24)}`,
        label: `${run.numQubits}Q · ${run.mitigatedFidelityPct}% fid verified circuit`,
        prompt: `Load verified run "${run.label}" (${run.numQubits}Q, ${run.mitigatedFidelityPct}% fidelity), optimize its QIR depth, and propose a follow-up benchmark.`,
        domain: 'circuits',
      });
    }
    if (workspaces[0]) {
      const ws = workspaces[0];
      cards.push({
        id: 'member-workspace',
        iconKey: 'sliders',
        title: `Inspect ${truncateAtWord(ws.name, 24)}`,
        label: `${ws.presetId} · eps_q15 = ${ws.epsQ15} snapshot`,
        prompt: `Analyze saved workspace "${ws.name}" (${ws.presetId}, eps_q15=${ws.epsQ15}, maxDelta=${ws.maxDeltaQ15}) and evaluate tighter GateEnvelope bounds.`,
        domain: 'verification',
      });
    }
    while (cards.length < 2) {
      const [extra] = pickRandomVisitorSuggestions(
        1,
        visitorSeed,
        new Set(cards.map((c) => c.id)),
      );
      if (!extra) break;
      cards.push(extra);
    }
    return {
      mode: 'history_personalized',
      cards: cards.slice(0, 2),
    };
  }

  // Fresh visitor (or logged-in member with zero prior conversations/history):
  // randomize cards from the diverse catalog so every session surfaces fresh domains.
  const cards = pickRandomVisitorSuggestions(2, visitorSeed);
  return {
    mode: 'visitor_random',
    cards,
  };
}
