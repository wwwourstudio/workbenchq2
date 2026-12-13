import {
  ChatThreadDoc,
  ConnectedQpuNode,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  UserProfileDoc,
  VerifiedQuantumRunDoc,
  WikiDomainId,
  WikiPaperDoc,
} from '../types/workbench';
import {
  QUANTUM_MASTERY_CAPABILITIES,
  QUANTUM_MASTERY_DOMAIN_MAP,
  QuantumMasteryCapability,
  buildCapabilityChatPrompt,
  matchQuantumMasteryCapabilities,
} from './quantumMasteryCatalog';

export type SuggestionIconKey =
  | 'shield'
  | 'cpu'
  | 'sliders'
  | 'sparkles'
  | 'compass'
  | 'activity'
  | 'book'
  | 'code'
  | 'swords';

export interface SearchSuggestionItem {
  id: string;
  icon: SuggestionIconKey;
  title: string;
  label: string;
  prompt: string;
  relationTag?: string;
}

export interface BuildSuggestionsInput {
  userProfile: UserProfileDoc | null;
  hasConnectedQpu: boolean;
  fleetNodes?: ConnectedQpuNode[];
  threads: ChatThreadDoc[];
  wikiPapers?: WikiPaperDoc[];
  savedReports?: SavedResearchReport[];
  workspaces?: QuantumWorkspaceDoc[];
  verifiedRuns?: VerifiedQuantumRunDoc[];
}

/**
 * Rich, diverse pool of scientific & quantum research prompts shown in
 * randomized order to first-time visitors (and used to fill out discovery slots).
 */
export const VISITOR_DISCOVERY_SUGGESTIONS: SearchSuggestionItem[] = [
  {
    id: 'vis-solve-cancer',
    icon: 'shield',
    title: 'Solve Cancer',
    label: 'JEPA clonal world model + Quantum Mesh drug binding',
    prompt:
      'Solve cancer using our JEPA-powered quantum computer mesh super-agent: map clonal resistance forecasting, undruggable molecular targets, and formal safety bounds.',
  },
  {
    id: 'vis-6q-qaoa',
    icon: 'cpu',
    title: 'Compile & Verify 6Q QAOA',
    label: 'Run live QIR unrolling + exact statevector',
    prompt:
      'Design a 6-qubit QAOA MaxCut OpenQASM 3.0 circuit, compile and simulate it live through QIR loop unrolling, and inspect our linked quantum computers.',
  },
  {
    id: 'vis-superconductor',
    icon: 'sparkles',
    title: 'Room-Temp Superconductors',
    label: 'VQE electron-phonon coupling & hydride stability',
    prompt:
      'Investigate ambient-pressure hydride superconductors: build an active-space VQE Hamiltonian for electron-phonon pairing and map structural phase stability bounds.',
  },
  {
    id: 'vis-solid-state-battery',
    icon: 'activity',
    title: 'Solid-State Battery Electrolytes',
    label: 'Li-ion hopping barriers & dendrite suppression bounds',
    prompt:
      'Model Li-ion migration barriers in sulfide solid-state electrolytes, identify dendrite nucleation thresholds, and propose a quantum-verified doping screen.',
  },
  {
    id: 'vis-nitrogen-fixation',
    icon: 'compass',
    title: 'FeMo-Co Nitrogen Fixation',
    label: 'Active-space ground state & ambient ammonia catalysis',
    prompt:
      'Analyze the FeMo-cofactor active space for ambient-pressure nitrogen fixation: outline a compact VQE ansatz, qubit tapering strategy, and formal energy bounds.',
  },
  {
    id: 'vis-fusion-plasma',
    icon: 'shield',
    title: 'Tokamak Plasma Stability',
    label: 'JEPA MHD disruption forecasting & control margins',
    prompt:
      'Design a JEPA world model for tokamak MHD tearing-mode forecasting with formally verified Q15 control margins to prevent plasma disruptions.',
  },
  {
    id: 'vis-surface-code',
    icon: 'code',
    title: 'Surface Code Thresholds',
    label: 'Distance-11 logical error rate & decoder latency',
    prompt:
      'Compare distance-7 and distance-11 rotated surface codes under biased depolarizing noise, compute logical error suppression, and audit real-time decoding budgets.',
  },
  {
    id: 'vis-carbon-capture',
    icon: 'compass',
    title: 'Direct Air Carbon Capture',
    label: 'MOF sorbent binding kinetics & regeneration energy',
    prompt:
      'Screen metal-organic framework (MOF) binding sites for low-energy CO2 capture: compute adsorption enthalpy bounds and humidity degradation counterexamples.',
  },
  {
    id: 'vis-antibiotic-trap',
    icon: 'swords',
    title: 'Antibiotic Resistance Traps',
    label: 'Collateral sensitivity cycles & evolutionary bounds',
    prompt:
      'Model evolutionary escape pathways in multi-drug resistant bacteria and derive an adaptive two-drug cycling schedule with formal containment guarantees.',
  },
  {
    id: 'vis-q15-formal-bounds',
    icon: 'book',
    title: 'Formal Q15 GateEnvelope',
    label: 'Prove non-vacuous IBP margins in Lean 4',
    prompt:
      'Derive and formally verify a non-vacuous Q15 GateEnvelope interval-bound propagation theorem in Lean 4, comparing tight vs throughput QPU shot savings.',
  },
  {
    id: 'vis-rydberg-mis',
    icon: 'cpu',
    title: 'Neutral-Atom Rydberg Arrays',
    label: 'Blockade geometry for Maximum Independent Set',
    prompt:
      'Configure a 64-qubit neutral-atom Rydberg array for Maximum Independent Set optimization, analyzing blockade radius tolerances and detuning ramp schedules.',
  },
  {
    id: 'vis-regge-lattice',
    icon: 'activity',
    title: '4D Regge Lattice Curvature',
    label: 'Simplicial deficit angles & ER=EPR entanglement',
    prompt:
      'Analyze discrete 4D Regge curvature dynamics across coupled lattice tiles, relating local deficit-angle drift to ER=EPR entanglement wedge stability.',
  },
  {
    id: 'vis-protein-allostery',
    icon: 'sparkles',
    title: 'Cryptic Protein Pockets',
    label: 'Conformational sampling & allosteric ligand design',
    prompt:
      'Map transient cryptic binding pockets in intrinsically disordered oncogenic proteins using JEPA latent trajectory rollouts and quantum-assisted ligand scoring.',
  },
  {
    id: 'vis-noise-mitigation',
    icon: 'sliders',
    title: 'Zero-Noise Extrapolation',
    label: 'Gate-folding error mitigation across hybrid QPUs',
    prompt:
      'Benchmark zero-noise extrapolation and probabilistic error cancellation on a 6-qubit variational circuit, quantifying shot overhead versus fidelity gain.',
  },
];

interface TopicClusterRule {
  id: string;
  keywords: RegExp;
  suggestions: SearchSuggestionItem[];
}

const TOPIC_CLUSTERS: TopicClusterRule[] = [
  {
    id: 'oncology_biotech',
    keywords: /\b(cancer|oncology|kras|tumor|clonal|drug|ligand|protein|mrna|neoantigen|biotech|antibody|amyloid|antibiotic|cell|genomic)\b/i,
    suggestions: [
      {
        id: 'rel-bio-kras',
        icon: 'shield',
        title: 'KRAS G12D Covalent Binding',
        label: 'Active-space VQE pocket affinity & off-target bounds',
        prompt:
          'Design a VQE active-space molecular binding simulation for KRAS G12D covalent inhibitors and verify selectivity bounds against wild-type RAS isoforms.',
        relationTag: 'Related to your biotech research',
      },
      {
        id: 'rel-bio-adaptive',
        icon: 'swords',
        title: '90-Day Adaptive Therapy Trap',
        label: 'Model resistant subclones & optimal drug switching',
        prompt:
          'Simulate a 90-day adaptive two-drug therapy schedule in JEPA latent space to suppress resistant tumor subclones and prove worst-case escape bounds.',
        relationTag: 'Related to your oncology work',
      },
      {
        id: 'rel-bio-neoantigen',
        icon: 'cpu',
        title: '6Q QAOA Neoantigen Selection',
        label: 'Personalized mRNA vaccine epitope optimization',
        prompt:
          'Formulate personalized mRNA neoantigen epitope selection as a 6-qubit QAOA combinatorial workload and simulate its top bitstring coverage.',
        relationTag: 'Related to your biotech research',
      },
    ],
  },
  {
    id: 'quantum_circuits',
    keywords: /\b(qaoa|vqe|openqasm|qasm|qir|circuit|qubit|statevector|bloch|entangle|transpil|surface code|qec|grover|shor|bell|ghz|rydberg|ansatz)\b/i,
    suggestions: [
      {
        id: 'rel-qc-qir',
        icon: 'code',
        title: 'QIR Gate-Cancellation Audit',
        label: 'Unroll loops & benchmark 2Q gate depth reduction',
        prompt:
          'Compile an OpenQASM 3.0 variational circuit through QIR loop unrolling, quantify two-qubit CNOT/CZ depth reduction, and inspect mitigated statevector fidelity.',
        relationTag: 'Related to your circuit work',
      },
      {
        id: 'rel-qc-ftqc',
        icon: 'cpu',
        title: 'FTQC Logical Footprint Study',
        label: 'Magic-state distillation & d=11 surface code overhead',
        prompt:
          'Estimate the fault-tolerant surface-code physical qubit footprint and magic-state factory overhead for a 6-qubit QAOA workload at code distance d=11.',
        relationTag: 'Related to your quantum circuits',
      },
      {
        id: 'rel-qc-noise',
        icon: 'sliders',
        title: 'Cross-Vendor Noise Routing',
        label: 'Compare superconducting vs trapped-ion fidelity',
        prompt:
          'Compare transpiled gate fidelity and T1/T2 decoherence budgets for a 6-qubit entangled circuit across superconducting, trapped-ion, and neutral-atom QPUs.',
        relationTag: 'Related to your circuit work',
      },
    ],
  },
  {
    id: 'formal_jepa_q15',
    keywords: /\b(q15|lean|theorem|proof|ibp|envelope|torchlean|freivalds|axiom|counterexample|jepa|margin|semigroup|formal|verified|bound|audit)\b/i,
    suggestions: [
      {
        id: 'rel-formal-ibp',
        icon: 'book',
        title: 'Tighten Q15 IBP Margins',
        label: 'Stress-test eps_q15=64 against 200k burst noise',
        prompt:
          'Run a 200k-trial Monte Carlo burst audit comparing eps_q15=64 vs eps_q15=256 and derive a tightened Lean 4 IBP safety invariant.',
        relationTag: 'Related to your formal proofs',
      },
      {
        id: 'rel-formal-attack',
        icon: 'swords',
        title: 'Adversarial Axiom Red-Team',
        label: 'Probe hidden assumptions & edge-case drift',
        prompt:
          'Red-team our active Q15 GateEnvelope invariants for silent-wire drift counterexamples, hidden vacuity assumptions, and WebGPU/CPU rounding divergences.',
        relationTag: 'Related to your Lean 4 work',
      },
      {
        id: 'rel-formal-freivalds',
        icon: 'shield',
        title: '64-Round Freivalds Parity',
        label: 'Prove bit-exact GPU/CPU matmul certification',
        prompt:
          'Verify how 64-round algebraic Freivalds certification guarantees deterministic parity between WebGPU shader passes and CPU reference weights.',
        relationTag: 'Related to your JEPA proofs',
      },
    ],
  },
  {
    id: 'materials_energy',
    keywords: /\b(superconduct|battery|electrolyte|catalyst|crystal|material|mof|carbon|lithium|hydride|phonon|solar|fusion|plasma|energy|alloy|semiconductor)\b/i,
    suggestions: [
      {
        id: 'rel-mat-phonon',
        icon: 'sparkles',
        title: 'Finite-Temp Phonon Stability',
        label: 'Map harmonic vs anharmonic degradation bounds',
        prompt:
          'Analyze finite-temperature anharmonic phonon stability for candidate high-Tc materials and identify structural collapse counterexamples.',
        relationTag: 'Related to your materials research',
      },
      {
        id: 'rel-mat-vqe',
        icon: 'cpu',
        title: '4Q Active-Space Correlation',
        label: 'Compile a compact VQE Hamiltonian for electron pairing',
        prompt:
          'Compile a 4-qubit Jordan-Wigner VQE circuit capturing strong electron correlation in a catalytic active site and measure shot savings.',
        relationTag: 'Related to your materials research',
      },
      {
        id: 'rel-mat-mesh',
        icon: 'activity',
        title: 'Lattice Thermal Conductivity',
        label: '4D coupled oscillator transport & defect scattering',
        prompt:
          'Model non-linear lattice phonon scattering across crystal defects using our 4D coupled oscillator framework and compute thermal transport bounds.',
        relationTag: 'Related to your materials research',
      },
    ],
  },
  {
    id: 'physics_robotics_control',
    keywords: /\b(torque|servo|robot|oscillator|regge|lattice|gravity|er=epr|dynamical|control|stability|lyapunov|manifold|trajectory|chaos|chaotic)\b/i,
    suggestions: [
      {
        id: 'rel-dyn-lyapunov',
        icon: 'activity',
        title: 'Lyapunov Stability Envelope',
        label: 'Certify multi-horizon coupled oscillator convergence',
        prompt:
          'Construct a discrete-time Lyapunov stability certificate for coupled non-linear oscillators under bounded stochastic torque perturbations.',
        relationTag: 'Related to your dynamics research',
      },
      {
        id: 'rel-dyn-chaos',
        icon: 'compass',
        title: 'Chaotic Regime Resync Horizon',
        label: 'Bound 4D tile divergence under strong coupling',
        prompt:
          'Analyze maximum resync horizon bounds when shifting the 4D quantum lattice from balanced into chaotic coupling while keeping L-infinity error capped.',
        relationTag: 'Related to your lattice work',
      },
      {
        id: 'rel-dyn-servo',
        icon: 'sliders',
        title: 'High-Freq Torque Guardrails',
        label: 'Zero-overshoot Q15 fixed-point actuation bounds',
        prompt:
          'Derive zero-overshoot fixed-point Q15 torque-margin envelopes for high-frequency robotic actuators under sensor latency jitter.',
        relationTag: 'Related to your control research',
      },
    ],
  },
];

const WIKI_DOMAIN_SUGGESTIONS: Record<WikiDomainId, SearchSuggestionItem> = {
  q15_core: {
    id: 'dom-q15-core',
    icon: 'book',
    title: 'Extend Q15 Core Invariants',
    label: 'Tighten fixed-point clamping & sub-epsilon drift',
    prompt:
      'Review our latest Q15 Core formal invariants and propose a tighter sub-epsilon drift bound that improves silent-wire QPU savings without losing soundness.',
    relationTag: 'Related to your Q15 Core papers',
  },
  quantum_control: {
    id: 'dom-quantum-control',
    icon: 'cpu',
    title: 'Optimal Pulse & Gate Control',
    label: 'Suppress crosstalk & leakage on coupled qubits',
    prompt:
      'Design a leakage-suppressed quantum control pulse schedule for coupled qubits and evaluate its fidelity under realistic T1/T2 drift.',
    relationTag: 'Related to your Quantum Control papers',
  },
  dynamical_physics: {
    id: 'dom-dynamical-physics',
    icon: 'activity',
    title: 'Multi-Horizon Semigroup Flow',
    label: 'Long-horizon trajectory bounds in nonlinear fields',
    prompt:
      'Extend multi-horizon semigroup alignment bounds to weakly dissipative nonlinear dynamical systems and test against adversarial initial conditions.',
    relationTag: 'Related to your Dynamical Physics papers',
  },
  robotics_control: {
    id: 'dom-robotics-control',
    icon: 'sliders',
    title: 'Certified Actuator Envelopes',
    label: 'IBP torque-margin safety under payload shift',
    prompt:
      'Extend our certified IBP torque-margin envelopes to handle abrupt payload mass shifts while preserving deterministic Q15 control stability.',
    relationTag: 'Related to your Robotics Control papers',
  },
  materials_lattice: {
    id: 'dom-materials-lattice',
    icon: 'sparkles',
    title: 'Quantum Lattice Phase Map',
    label: 'Correlated ground states & defect resilience',
    prompt:
      'Map correlated phase transitions on a 2D/4D materials lattice using hybrid JEPA prediction + VQE refinement for defect-tolerant design.',
    relationTag: 'Related to your Materials Lattice papers',
  },
};

const CONNECTED_QPU_SUGGESTIONS: SearchSuggestionItem[] = [
  {
    id: 'conn-inspect-qaoa',
    icon: 'cpu',
    title: 'Inspect 6Q QAOA on Mesh',
    label: 'Load ring circuit & run QIR optimization',
    prompt:
      'Load the QAOA MaxCut 6Q circuit, explain its entanglement structure, and benchmark it against our connected quantum mesh nodes.',
    relationTag: 'Ready on your linked QPU',
  },
  {
    id: 'conn-tighten-envelope',
    icon: 'sliders',
    title: 'Tighten Live GateEnvelope',
    label: 'Set eps_q15 = 64 & check live QPU savings',
    prompt:
      'Tighten eps_q15 to 64 in the live GateEnvelope and analyze our current QPU shot savings vs RMSE drift across linked nodes.',
    relationTag: 'Ready on your linked QPU',
  },
];

function isGenericTitle(title?: string): boolean {
  if (!title) return true;
  const clean = title.trim().toLowerCase();
  if (clean.length < 5) return true;
  return (
    clean === 'new chat' ||
    clean === 'untitled' ||
    clean === 'untitled thread' ||
    clean === 'new conversation' ||
    clean === 'research draft' ||
    clean.startsWith('untitled ')
  );
}

function shortenPhrase(raw: string, maxLen: number): string {
  const cleaned = raw
    .replace(/^(solve|analyze|explain|design|compare|verify|build|create|research|investigate|how to|what is)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned.length >= 4 ? cleaned : raw.trim();
  if (base.length <= maxLen) return base;
  const slice = base.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.55 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const DOMAIN_SUGGESTION_ICONS: Record<string, SuggestionIconKey> = {
  chemistry_molecular: 'sparkles',
  pharma_biophysics: 'shield',
  materials_cleantech: 'compass',
  condensed_matter: 'activity',
  combinatorial_opt: 'cpu',
  financial_engineering: 'sliders',
  quantum_ml: 'code',
  math_pde_crypto: 'book',
  open_systems_mitigation: 'swords',
  ftqc_2050_horizon: 'sparkles',
};

function capabilityToSuggestion(
  cap: QuantumMasteryCapability,
  relationTag?: string,
): SearchSuggestionItem {
  const domain = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
  return {
    id: `mastery-${cap.id}`,
    icon: DOMAIN_SUGGESTION_ICONS[cap.domainId] ?? 'cpu',
    title: cap.title,
    label: `${domain.shortLabel} · ${cap.algorithm}`,
    prompt: buildCapabilityChatPrompt(cap),
    relationTag,
  };
}

const MASTERY_DISCOVERY_SUGGESTIONS: SearchSuggestionItem[] = QUANTUM_MASTERY_CAPABILITIES.filter(
  (c) => [4, 11, 25, 29, 33, 41, 52, 62, 71, 87, 92, 98].includes(c.number),
).map((cap) => capabilityToSuggestion(cap));

/**
 * Builds the rotating suggestion pool:
 * - Logged-out visitors: freshly randomized scientific/quantum discovery prompts spanning all 10 mastery domains.
 * - Logged-in users: personalized related topics derived from their actual
 *   conversations, saved research reports, verified wiki papers, workspaces,
 *   and connected QPUs, seamlessly padded with discovery prompts.
 */
export function buildSearchSuggestionPool(input: BuildSuggestionsInput): {
  items: SearchSuggestionItem[];
  isPersonalized: boolean;
} {
  const {
    userProfile,
    hasConnectedQpu,
    threads,
    wikiPapers = [],
    savedReports = [],
    workspaces = [],
    verifiedRuns = [],
  } = input;

  // Logged-out visitor: show randomized discovery prompts spanning all 10 quantum mastery domains
  if (!userProfile) {
    return {
      items: shuffleArray([...MASTERY_DISCOVERY_SUGGESTIONS, ...VISITOR_DISCOVERY_SUGGESTIONS]),
      isPersonalized: false,
    };
  }

  const personalized: SearchSuggestionItem[] = [];
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();

  const pushUnique = (item: SearchSuggestionItem) => {
    const normTitle = item.title.trim().toLowerCase();
    if (seenIds.has(item.id) || seenTitles.has(normTitle)) return;
    seenIds.add(item.id);
    seenTitles.add(normTitle);
    personalized.push(item);
  };

  // 1. Direct follow-ups synthesized from the user's most recent non-generic threads
  const recentThreads = [...threads]
    .filter((t) => !isGenericTitle(t.title))
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .slice(0, 4);

  recentThreads.forEach((thread, idx) => {
    const topicShort = shortenPhrase(thread.title, 34);
    const angles = [
      {
        prefix: 'Deepen:',
        icon: 'compass' as SuggestionIconKey,
        label: 'Explore adjacent mechanisms & open questions',
        prompt: `Continue and expand my research on "${thread.title}": propose 3 adjacent mechanisms, open hypotheses, and a concrete quantum or formal verification next step.`,
      },
      {
        prefix: 'Stress-Test:',
        icon: 'swords' as SuggestionIconKey,
        label: 'Probe edge cases, limits & counterexamples',
        prompt: `Red-team the key assumptions behind "${thread.title}": identify likely failure modes, physical or mathematical counterexamples, and tightened safety bounds.`,
      },
      {
        prefix: 'Quantum Circuit:',
        icon: 'cpu' as SuggestionIconKey,
        label: 'Formulate a runnable OpenQASM benchmark',
        prompt: `Translate the core bottleneck in "${thread.title}" into a concrete OpenQASM 3.0 simulation or QAOA/VQE benchmark and estimate required qubit resources.`,
      },
      {
        prefix: 'Formalize:',
        icon: 'book' as SuggestionIconKey,
        label: 'Distill verified bounds into Lean 4 lemmas',
        prompt: `Extract the central quantitative claim from "${thread.title}" and formalize its stability or error envelope as a non-vacuous Lean 4 theorem sketch.`,
      },
    ];
    const angle = angles[idx % angles.length];
    pushUnique({
      id: `thread-rel-${thread.id}`,
      icon: angle.icon,
      title: `${angle.prefix} ${topicShort}`,
      label: angle.label,
      prompt: angle.prompt,
      relationTag: 'From your recent search',
    });
  });

  // 2. Direct follow-ups from saved Deep Research reports
  const recentReports = [...savedReports]
    .filter((r) => !isGenericTitle(r.title))
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .slice(0, 3);

  recentReports.forEach((report) => {
    const topicShort = shortenPhrase(report.title, 32);
    pushUnique({
      id: `report-rel-${report.id}`,
      icon: 'sparkles',
      title: `Next Step: ${topicShort}`,
      label: 'Build on your saved deep research report',
      prompt: `Building directly on my saved research report "${report.title}", identify the highest-leverage follow-up experiment, missing citations, and a verifiable simulation plan.`,
      relationTag: 'Related to saved report',
    });
  });

  // 3. Direct follow-ups from user's verified Wiki papers
  const recentPapers = [...wikiPapers]
    .filter((p) => !isGenericTitle(p.title))
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .slice(0, 3);

  recentPapers.forEach((paper) => {
    const topicShort = shortenPhrase(paper.title, 30);
    pushUnique({
      id: `wiki-rel-${paper.id}`,
      icon: 'book',
      title: `Extend ${paper.theoremName || topicShort}`,
      label: `Related to ${shortenPhrase(paper.title, 42)}`,
      prompt: `Extend the verified results in "${paper.title}" (theorem ${paper.theoremName}): test tighter parameter regimes, cross-domain generalizations, and potential edge-case counterexamples.`,
      relationTag: 'Related to verified wiki',
    });
  });

  // 4. Domain-specific suggestions from user's Wiki paper domains
  const activeDomains = Array.from(new Set(wikiPapers.map((p) => p.domain)));
  activeDomains.forEach((domain) => {
    const domSuggestion = WIKI_DOMAIN_SUGGESTIONS[domain];
    if (domSuggestion) pushUnique(domSuggestion);
  });

  // 5. Semantic topic cluster matching across user's full activity corpus
  const corpus = [
    ...threads.map((t) => t.title),
    ...savedReports.map((r) => `${r.title} ${r.prompt}`),
    ...wikiPapers.map((p) => `${p.title} ${p.abstract}`),
    ...workspaces.map((w) => `${w.name} ${w.presetId}`),
    ...verifiedRuns.map((v) => `${v.label} ${v.summary} ${v.modality}`),
  ].join(' ');

  if (corpus.trim().length > 0) {
    for (const cluster of TOPIC_CLUSTERS) {
      if (cluster.keywords.test(corpus)) {
        for (const suggestion of cluster.suggestions) {
          pushUnique(suggestion);
        }
      }
    }
    const matchedMasteries = matchQuantumMasteryCapabilities(corpus, 4);
    for (const match of matchedMasteries) {
      pushUnique(
        capabilityToSuggestion(
          match.capability,
          `Mastery #${String(match.capability.number).padStart(2, '0')} · Matched topic`,
        ),
      );
    }
  }

  // 6. Connected QPU workflow suggestions when hardware is linked
  if (hasConnectedQpu) {
    for (const connItem of CONNECTED_QPU_SUGGESTIONS) {
      pushUnique(connItem);
    }
  }

  const hasPersonalHistory = personalized.length > 0;

  // Shuffle personalized items slightly among themselves while keeping top direct matches early,
  // then blend in shuffled discovery prompts so the rotation stays fresh and never runs dry.
  const discoveryFill = shuffleArray([...MASTERY_DISCOVERY_SUGGESTIONS, ...VISITOR_DISCOVERY_SUGGESTIONS]);
  const directTop = personalized.slice(0, 4);
  const relatedRest = shuffleArray(personalized.slice(4));
  const combined: SearchSuggestionItem[] = [...directTop, ...relatedRest];

  for (const item of discoveryFill) {
    const normTitle = item.title.trim().toLowerCase();
    if (!seenIds.has(item.id) && !seenTitles.has(normTitle)) {
      seenIds.add(item.id);
      seenTitles.add(normTitle);
      combined.push(item);
    }
  }

  return {
    items: combined,
    isPersonalized: hasPersonalHistory,
  };
}
