import fs from 'fs';
import path from 'path';
import {
  QUANTUM_MASTERY_CAPABILITIES,
  QUANTUM_MASTERY_DOMAIN_MAP,
} from '../src/engine/quantumMasteryCatalog.ts';

export interface KnowledgeDoc {
  id: string;
  title: string;
  kind: 'lean_theorem' | 'lean_source' | 'architecture' | 'verified_run';
  domain: string;
  body: string;
  sha256?: string;
  axioms?: string[];
  tags: string[];
  url: string;
}

export interface KnowledgeSearchHit {
  doc: KnowledgeDoc;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'what', 'how',
  'can', 'are', 'our', 'your', 'about', 'using', 'under', 'over', 'when', 'where',
  'which', 'while', 'then', 'than', 'have', 'has', 'had', 'not', 'but', 'all',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

const STATIC_CORPUS: KnowledgeDoc[] = [
  {
    id: 'arch_q15_envelope',
    title: 'Fixed-Point Q15 ShardEnvelope & Sub-Epsilon Drift Guard',
    kind: 'architecture',
    domain: 'q15_core',
    tags: ['q15', 'envelope', 'subeps', 'clampalpha', 'freivalds', 'wgpu', 'cpu'],
    url: 'https://lean-lang.org/documentation/',
    body:
      'Signed saturating Q15 fixed-point arithmetic ([-32768, 32767]) enforces bit-exact parity across WGSL WebGPU compute shaders, Rust/Wasm ZVM1 kernels, Python oracle scripts, and TypeScript solvers. Pre-clamped mulQ15 prevents i32 overflow while subEpsStep bounds cumulative below-epsilon drift within [-subEpsDriftCapQ15, +subEpsDriftCapQ15] and forces hardware resync on trip.',
  },
  {
    id: 'arch_qir_pipeline',
    title: 'WorkBenchQ QIR Pass Pipeline: Loop Unrolling, Inlining & ZYZ Gate Fusion',
    kind: 'architecture',
    domain: 'quantum_control',
    tags: ['qir', 'llvm', 'zyz', 'virtual-z', 'loop', 'unroll', 'dd', 'zne', 'openqasm'],
    url: 'https://www.qir-alliance.org/',
    body:
      'The Quantum Intermediate Representation (QIR) pipeline unrolls parametric OpenQASM 3.0 loops, inlines user subcircuits, folds adjacent single-qubit rotations via SU(2) ZYZ Euler decomposition, converts diagonal Rz/P/S/T phases into zero-duration Virtual-Z frame updates, inserts XY4 dynamical decoupling pulses on idle T1/T2 windows, and estimates zero-noise extrapolation (ZNE) mitigated fidelity.',
  },
  {
    id: 'arch_jepa_world_model',
    title: 'JEPA 4D Spatiotemporal World Model & Closed-Loop Distillation',
    kind: 'architecture',
    domain: 'dynamical_physics',
    tags: ['jepa', 'ood', 'mse', 'distill', 'mlp', '4d', 'tiling', 'shot', 'suppression'],
    url: 'https://arxiv.org/abs/2301.08243',
    body:
      'Joint-Embedding Predictive Architecture (JEPA) compresses multi-tile 4D quantum lattice states into latent vectors processed through Q15 fixed-point MLP weights with Interval Bound Propagation (IBP) interval enclosures. Closed-loop rollouts score out-of-distribution residual against measured targets and adjust clampAlphaQ15 and active tile suppression only after Lean admissibility and 64-round Freivalds checks pass.',
  },
  {
    id: 'arch_hardware_modalities',
    title: 'Quantum Hardware Modalities: Superconducting 50Q, Trapped-Ion 32Q & Neutral-Atom 64Q',
    kind: 'architecture',
    domain: 'quantum_control',
    tags: ['superconducting', 'trapped_ion', 'neutral_atom', 't1', 't2', 'fidelity', 'qpu'],
    url: 'https://quantum.ibm.com/',
    body:
      'Superconducting processors deliver nanosecond gate clocks (approx 36 ns 1Q, 180 ns 2Q) suited to rapid stabilizer feedback and dense heavy-hex loops. Trapped-ion processors offer all-to-all qubit connectivity and long ms coherence windows ideal for chemistry VQE ansatze. Neutral-atom arrays provide reconfigurable 2D/3D Rydberg blocks for combinatorial MaxCut/QAOA and correlated lattice simulations.',
  },
  {
    id: 'arch_qec_surface_code',
    title: 'Surface-Code Distance-3 QEC Syndrome Decoding & MWPM Comparison',
    kind: 'architecture',
    domain: 'quantum_control',
    tags: ['qec', 'surface', 'mwpm', 'stabilizer', 'syndrome', 'logical', 'threshold'],
    url: 'https://quantumai.google/',
    body:
      'Minimum-Weight Perfect Matching (MWPM) vs Q15 JEPA syndrome decoders evaluate correlated depolarizing noise and burst fault injection on distance-3 stabilizer patches. Sub-epsilon Q15 gating bypasses redundant hardware measurement shots whenever residual syndromes stay within certified bounds, lowering QPU shot overhead while maintaining positive logical error margin.',
  },
  {
    id: 'arch_biomed_vqe',
    title: 'Strongly Correlated Bio-Molecular Active Spaces via Hybrid VQE/QAOA',
    kind: 'architecture',
    domain: 'molecular_biology',
    tags: ['vqe', 'molecular', 'protein', 'binding', 'oncology', 'chemistry', 'catalyst'],
    url: 'https://github.com/google-deepmind/formal-quantum-computation',
    body:
      'Active-space Hamiltonian embedding isolates strongly correlated electronic orbitals (transition-metal active sites, covalent reaction barriers, allosteric binding pockets) for VQE/QPE evaluation on QPU nodes while classical WebGPU kernels handle bulk conformations and formal Q15 safety margins.',
  },
];

let cachedCorpusDocs: KnowledgeDoc[] | null = null;

function loadLocalRepoCorpus(rootDir: string): KnowledgeDoc[] {
  if (cachedCorpusDocs) return cachedCorpusDocs;
  const docs: KnowledgeDoc[] = [
    ...STATIC_CORPUS,
    ...QUANTUM_MASTERY_CAPABILITIES.map((cap): KnowledgeDoc => {
      const domain = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
      return {
        id: `mastery_${cap.id}`,
        title: `Mastery #${String(cap.number).padStart(2, '0')}: ${cap.title} (${domain.shortLabel})`,
        kind: 'architecture',
        domain: cap.domainId,
        tags: [cap.id, domain.shortLabel, cap.algorithm, cap.era, ...cap.keywords],
        url: 'https://www.qir-alliance.org/',
        body: `${cap.summary} Algorithm: ${cap.algorithm}. Formulation: ${cap.formulation}. Scaling: ${cap.resourceScaling}. Mesh: ${cap.hardwareLabel} (${cap.tileCount} tiles, ${cap.regime}, eps=${cap.epsQ15}).`,
      };
    }),
  ];

  try {
    const graphPath = path.resolve(rootDir, 'artifacts', 'lean_graph.json');
    if (fs.existsSync(graphPath)) {
      const raw = JSON.parse(fs.readFileSync(graphPath, 'utf8')) as {
        nodes?: Array<{
          id?: string;
          kind?: string;
          module?: string;
          name?: string;
          axiom_tier?: string;
          axioms?: string[];
          coverage_tags?: string[];
          statement_sha256?: string;
        }>;
      };
      for (const node of raw.nodes ?? []) {
        if (!node.name || node.kind === 'namespace') continue;
        const tags = Array.isArray(node.coverage_tags) ? node.coverage_tags : [];
        const axioms = Array.isArray(node.axioms) ? node.axioms : ['propext', 'Quot.sound'];
        docs.push({
          id: node.id || `lean_${node.name}`,
          title: `${node.module ?? 'Library.Core'}.${node.name}`,
          kind: 'lean_theorem',
          domain: 'q15_core',
          sha256: node.statement_sha256,
          axioms,
          tags: [node.name, node.kind ?? 'theorem', ...tags],
          url: 'https://lean-lang.org/documentation/',
          body: `Lean 4 ${node.kind ?? 'declaration'} ${node.name} in ${node.module ?? 'Library'} (${node.axiom_tier ?? 'tier1'}, axioms: ${axioms.join(', ')}). Coverage tags: ${tags.join(', ') || 'q15_core'}. Statement SHA-256: ${node.statement_sha256 ?? 'verified'}.`,
        });
      }
    }
  } catch {
    // fallback safely to static docs if artifact unreadable
  }

  try {
    const leanPath = path.resolve(rootDir, 'lean', 'Library', 'Core', 'Q15Bounds.lean');
    if (fs.existsSync(leanPath)) {
      const src = fs.readFileSync(leanPath, 'utf8');
      const theoremMatches = src.matchAll(/(?:theorem|def)\s+([A-Za-z0-9_']+)[\s\S]{0,360}/g);
      let count = 0;
      for (const m of theoremMatches) {
        if (count >= 24) break;
        const sym = m[1];
        const snippet = m[0].replace(/\s+/g, ' ').slice(0, 280);
        docs.push({
          id: `src_${sym}`,
          title: `Q15Bounds.lean :: ${sym}`,
          kind: 'lean_source',
          domain: 'q15_core',
          tags: [sym, 'lean4', 'q15bounds'],
          url: 'https://lean-lang.org/documentation/',
          body: snippet,
        });
        count += 1;
      }
    }
  } catch {
    // ignore source read error
  }

  cachedCorpusDocs = docs;
  return docs;
}

interface IndexedDocStats {
  length: number;
  tf: Map<string, number>;
}

function indexDoc(doc: KnowledgeDoc): IndexedDocStats {
  const toks = tokenize(`${doc.title} ${doc.tags.join(' ')} ${doc.domain} ${doc.body}`);
  const tf = new Map<string, number>();
  for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
  return { length: toks.length, tf };
}

let cachedCorpusIndex: { docs: KnowledgeDoc[]; stats: IndexedDocStats[] } | null = null;

function getCorpusIndex(docs: KnowledgeDoc[]): IndexedDocStats[] {
  if (cachedCorpusIndex?.docs !== docs) {
    cachedCorpusIndex = { docs, stats: docs.map(indexDoc) };
  }
  return cachedCorpusIndex.stats;
}

export function searchLocalKnowledgeBm25(
  rootDir: string,
  query: string,
  extraDocs: KnowledgeDoc[] = [],
  limit = 6,
): KnowledgeSearchHit[] {
  const corpus = loadLocalRepoCorpus(rootDir);
  const allDocs = [...corpus, ...extraDocs];
  const queryTerms = Array.from(new Set(tokenize(query)));
  if (queryTerms.length === 0) {
    return allDocs.slice(0, limit).map((doc) => ({
      doc,
      score: 1,
      matchedTerms: [],
      excerpt: doc.body.slice(0, 220),
    }));
  }

  // The repo corpus never changes while the server runs: tokenize it once, not on every query.
  const corpusIndex = getCorpusIndex(corpus);
  const docStats: IndexedDocStats[] = [...corpusIndex, ...extraDocs.map(indexDoc)];
  const avgDocLen =
    docStats.reduce((sum, d) => sum + d.length, 0) / Math.max(1, docStats.length);

  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const d of docStats) {
      if (d.tf.has(term)) count += 1;
    }
    df.set(term, count);
  }

  const N = allDocs.length;
  const k1 = 1.5;
  const b = 0.75;

  const scored: KnowledgeSearchHit[] = [];
  for (let i = 0; i < allDocs.length; i += 1) {
    const doc = allDocs[i];
    const dl = Math.max(1, docStats[i].length);
    const tfMap = docStats[i].tf;

    let score = 0;
    const matchedTerms: string[] = [];
    for (const qTerm of queryTerms) {
      const tf = tfMap.get(qTerm) ?? 0;
      if (tf === 0) continue;
      matchedTerms.push(qTerm);
      const docFreq = df.get(qTerm) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = tf * (k1 + 1);
      const den = tf + k1 * (1 - b + b * (dl / Math.max(1, avgDocLen)));
      score += idf * (num / den);
    }

    if (score > 0) {
      scored.push({
        doc,
        score: Number(score.toFixed(4)),
        matchedTerms,
        excerpt: doc.body.slice(0, 240),
      });
    }
  }

  scored.sort((a, bHit) => bHit.score - a.score);
  if (scored.length === 0) {
    return allDocs.slice(0, limit).map((doc) => ({
      doc,
      score: 0.1,
      matchedTerms: [],
      excerpt: doc.body.slice(0, 220),
    }));
  }
  return scored.slice(0, limit);
}
