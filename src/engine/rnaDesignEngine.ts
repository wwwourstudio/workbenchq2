/*
 * Synthetic RNA design engine.
 *
 * Deterministic, dependency-free sequence tooling used by the Knowledge Studio
 * RNA Lab: sequence hygiene, Nussinov secondary-structure folding with a
 * nearest-neighbour stacking estimate, codon optimization against published
 * codon-usage tables, and mRNA construct assembly with design warnings.
 *
 * Everything here runs locally (0 tokens) and is deterministic: the same input
 * always produces the same structure, score and warning set, so a design can be
 * hashed, cited in the Verified Wiki, and re-derived later.
 */

export type RnaOrganismId = 'human' | 'ecoli' | 'yeast' | 'cho';

export interface RnaOrganismMeta {
  id: RnaOrganismId;
  label: string;
  shortLabel: string;
  note: string;
}

export const RNA_ORGANISMS: RnaOrganismId[] = ['human', 'ecoli', 'yeast', 'cho'];

export const RNA_ORGANISM_META: Record<RnaOrganismId, RnaOrganismMeta> = {
  human: {
    id: 'human',
    label: 'Human (Homo sapiens)',
    shortLabel: 'Human',
    note: 'Default for mRNA therapeutics and transient transfection work.',
  },
  ecoli: {
    id: 'ecoli',
    label: 'E. coli K-12',
    shortLabel: 'E. coli',
    note: 'Bacterial expression; watch internal Shine–Dalgarno-like motifs.',
  },
  yeast: {
    id: 'yeast',
    label: 'S. cerevisiae',
    shortLabel: 'Yeast',
    note: 'Strongly biased usage; A/T-rich wobble positions dominate.',
  },
  cho: {
    id: 'cho',
    label: 'CHO (Cricetulus griseus)',
    shortLabel: 'CHO',
    note: 'Standard mammalian production line for secreted proteins.',
  },
};

/** Relative synonymous codon usage weights, scaled so the best codon per amino acid is 1.0. */
const CODON_WEIGHTS: Record<RnaOrganismId, Record<string, number>> = {
  human: {
    UUU: 0.85, UUC: 1.0, UUA: 0.21, UUG: 0.33, CUU: 0.33, CUC: 0.5, CUA: 0.18, CUG: 1.0,
    AUU: 0.8, AUC: 1.0, AUA: 0.35, AUG: 1.0,
    GUU: 0.39, GUC: 0.52, GUA: 0.25, GUG: 1.0,
    UCU: 0.79, UCC: 0.94, UCA: 0.66, UCG: 0.3, AGU: 0.79, AGC: 1.0,
    CCU: 0.9, CCC: 1.0, CCA: 0.86, CCG: 0.38,
    ACU: 0.69, ACC: 1.0, ACA: 0.79, ACG: 0.33,
    GCU: 0.68, GCC: 1.0, GCA: 0.57, GCG: 0.28,
    UAU: 0.79, UAC: 1.0,
    CAU: 0.72, CAC: 1.0, CAA: 0.37, CAG: 1.0,
    AAU: 0.89, AAC: 1.0, AAA: 0.76, AAG: 1.0,
    GAU: 0.87, GAC: 1.0, GAA: 0.72, GAG: 1.0,
    UGU: 0.85, UGC: 1.0, UGG: 1.0,
    CGU: 0.38, CGC: 0.85, CGA: 0.5, CGG: 0.95, AGA: 1.0, AGG: 0.98,
    GGU: 0.47, GGC: 1.0, GGA: 0.74, GGG: 0.73,
    UAA: 0.52, UAG: 0.4, UGA: 1.0,
  },
  ecoli: {
    UUU: 1.0, UUC: 0.93, UUA: 0.34, UUG: 0.35, CUU: 0.31, CUC: 0.25, CUA: 0.08, CUG: 1.0,
    AUU: 0.9, AUC: 1.0, AUA: 0.14, AUG: 1.0,
    GUU: 0.89, GUC: 0.56, GUA: 0.44, GUG: 1.0,
    UCU: 0.55, UCC: 0.56, UCA: 0.47, UCG: 0.51, AGU: 0.5, AGC: 1.0,
    CCU: 0.3, CCC: 0.21, CCA: 0.33, CCG: 1.0,
    ACU: 0.46, ACC: 1.0, ACA: 0.3, ACG: 0.57,
    GCU: 0.57, GCC: 0.9, GCA: 0.74, GCG: 1.0,
    UAU: 1.0, UAC: 0.76,
    CAU: 1.0, CAC: 0.79, CAA: 0.53, CAG: 1.0,
    AAU: 0.83, AAC: 1.0, AAA: 1.0, AAG: 0.3,
    GAU: 1.0, GAC: 0.6, GAA: 1.0, GAG: 0.45,
    UGU: 0.88, UGC: 1.0, UGG: 1.0,
    CGU: 1.0, CGC: 0.95, CGA: 0.17, CGG: 0.26, AGA: 0.09, AGG: 0.05,
    GGU: 1.0, GGC: 1.0, GGA: 0.3, GGG: 0.42,
    UAA: 1.0, UAG: 0.09, UGA: 0.31,
  },
  yeast: {
    UUU: 1.0, UUC: 0.85, UUA: 0.82, UUG: 1.0, CUU: 0.36, CUC: 0.16, CUA: 0.26, CUG: 0.21,
    AUU: 1.0, AUC: 0.78, AUA: 0.41, AUG: 1.0,
    GUU: 1.0, GUC: 0.67, GUA: 0.3, GUG: 0.43,
    UCU: 1.0, UCC: 0.75, UCA: 0.78, UCG: 0.35, AGU: 0.56, AGC: 0.5,
    CCU: 0.9, CCC: 0.48, CCA: 1.0, CCG: 0.28,
    ACU: 1.0, ACC: 0.8, ACA: 0.76, ACG: 0.4,
    GCU: 1.0, GCC: 0.74, GCA: 0.84, GCG: 0.3,
    UAU: 1.0, UAC: 0.86,
    CAU: 1.0, CAC: 0.74, CAA: 1.0, CAG: 0.38,
    AAU: 1.0, AAC: 0.97, AAA: 1.0, AAG: 0.92,
    GAU: 1.0, GAC: 0.63, GAA: 1.0, GAG: 0.44,
    UGU: 1.0, UGC: 0.63, UGG: 1.0,
    CGU: 0.6, CGC: 0.21, CGA: 0.14, CGG: 0.17, AGA: 1.0, AGG: 0.44,
    GGU: 1.0, GGC: 0.46, GGA: 0.46, GGG: 0.27,
    UAA: 1.0, UAG: 0.48, UGA: 0.6,
  },
  cho: {
    UUU: 0.84, UUC: 1.0, UUA: 0.2, UUG: 0.35, CUU: 0.35, CUC: 0.52, CUA: 0.17, CUG: 1.0,
    AUU: 0.8, AUC: 1.0, AUA: 0.3, AUG: 1.0,
    GUU: 0.4, GUC: 0.54, GUA: 0.23, GUG: 1.0,
    UCU: 0.8, UCC: 0.95, UCA: 0.63, UCG: 0.28, AGU: 0.75, AGC: 1.0,
    CCU: 0.92, CCC: 1.0, CCA: 0.84, CCG: 0.35,
    ACU: 0.72, ACC: 1.0, ACA: 0.76, ACG: 0.3,
    GCU: 0.72, GCC: 1.0, GCA: 0.55, GCG: 0.25,
    UAU: 0.78, UAC: 1.0,
    CAU: 0.7, CAC: 1.0, CAA: 0.35, CAG: 1.0,
    AAU: 0.86, AAC: 1.0, AAA: 0.74, AAG: 1.0,
    GAU: 0.88, GAC: 1.0, GAA: 0.7, GAG: 1.0,
    UGU: 0.87, UGC: 1.0, UGG: 1.0,
    CGU: 0.4, CGC: 0.88, CGA: 0.48, CGG: 0.9, AGA: 1.0, AGG: 0.94,
    GGU: 0.5, GGC: 1.0, GGA: 0.72, GGG: 0.7,
    UAA: 0.5, UAG: 0.38, UGA: 1.0,
  },
};

export const CODON_TABLE: Record<string, string> = {
  UUU: 'F', UUC: 'F', UUA: 'L', UUG: 'L', CUU: 'L', CUC: 'L', CUA: 'L', CUG: 'L',
  AUU: 'I', AUC: 'I', AUA: 'I', AUG: 'M',
  GUU: 'V', GUC: 'V', GUA: 'V', GUG: 'V',
  UCU: 'S', UCC: 'S', UCA: 'S', UCG: 'S', AGU: 'S', AGC: 'S',
  CCU: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACU: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  GCU: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  UAU: 'Y', UAC: 'Y', UAA: '*', UAG: '*', UGA: '*',
  CAU: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAU: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  GAU: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  UGU: 'C', UGC: 'C', UGG: 'W',
  CGU: 'R', CGC: 'R', CGA: 'R', CGG: 'R', AGA: 'R', AGG: 'R',
  GGU: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

const SYNONYMS: Record<string, string[]> = (() => {
  const out: Record<string, string[]> = {};
  for (const [codon, aa] of Object.entries(CODON_TABLE)) {
    (out[aa] ||= []).push(codon);
  }
  return out;
})();

export const AMINO_ACID_NAMES: Record<string, string> = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys', Q: 'Gln', E: 'Glu', G: 'Gly',
  H: 'His', I: 'Ile', L: 'Leu', K: 'Lys', M: 'Met', F: 'Phe', P: 'Pro', S: 'Ser',
  T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val', '*': 'Stop',
};

/* ------------------------------------------------------------------ *
 * Sequence hygiene
 * ------------------------------------------------------------------ */

export interface CleanedSequence {
  rna: string;
  droppedChars: number;
  wasDna: boolean;
}

/** Uppercase, strip FASTA headers / whitespace / numbering, and transcribe T -> U. */
export function cleanSequence(raw: string): CleanedSequence {
  const body = raw
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('');
  const upper = body.toUpperCase();
  let dropped = 0;
  let wasDna = false;
  let out = '';
  for (const ch of upper) {
    if (ch === 'T') {
      wasDna = true;
      out += 'U';
    } else if (ch === 'A' || ch === 'C' || ch === 'G' || ch === 'U') {
      out += ch;
    } else if (/\s|\d/.test(ch)) {
      // ignore layout characters silently
    } else {
      dropped += 1;
    }
  }
  return { rna: out, droppedChars: dropped, wasDna };
}

export function cleanProtein(raw: string): { protein: string; droppedChars: number } {
  const body = raw
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('')
    .toUpperCase();
  let dropped = 0;
  let out = '';
  for (const ch of body) {
    if (/[ACDEFGHIKLMNPQRSTVWY*]/.test(ch)) out += ch;
    else if (/\s|\d/.test(ch)) {
      // ignore
    } else dropped += 1;
  }
  return { protein: out, droppedChars: dropped };
}

export function gcContent(rna: string): number {
  if (!rna) return 0;
  let gc = 0;
  for (const ch of rna) if (ch === 'G' || ch === 'C') gc += 1;
  return gc / rna.length;
}

/** Approximate single-stranded RNA molecular weight in daltons. */
export function molecularWeight(rna: string): number {
  const W: Record<string, number> = { A: 329.2, U: 306.2, C: 305.2, G: 345.2 };
  let sum = 0;
  for (const ch of rna) sum += W[ch] ?? 0;
  return rna.length > 0 ? sum - 61.96 : 0;
}

export function translate(rna: string, stopAtStop = true): string {
  let out = '';
  for (let i = 0; i + 2 < rna.length; i += 3) {
    const aa = CODON_TABLE[rna.slice(i, i + 3)];
    if (!aa) break;
    if (aa === '*') {
      out += '*';
      if (stopAtStop) break;
      continue;
    }
    out += aa;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Secondary structure: Nussinov maximum base pairing + stacking estimate
 * ------------------------------------------------------------------ */

const MIN_HAIRPIN_LOOP = 3;

function pairScore(a: string, b: string): number {
  if ((a === 'G' && b === 'C') || (a === 'C' && b === 'G')) return 3;
  if ((a === 'A' && b === 'U') || (a === 'U' && b === 'A')) return 2;
  if ((a === 'G' && b === 'U') || (a === 'U' && b === 'G')) return 1;
  return 0;
}

/** Nearest-neighbour stacking free energies (kcal/mol, 37 C), 5'->3' / 3'->5'. */
const STACK_DG: Record<string, number> = {
  'AU/AU': -0.9, 'AU/CG': -2.2, 'AU/GC': -2.1, 'AU/UA': -1.1, 'AU/GU': -0.6, 'AU/UG': -1.4,
  'CG/AU': -2.1, 'CG/CG': -3.3, 'CG/GC': -2.4, 'CG/UA': -2.1, 'CG/GU': -1.4, 'CG/UG': -2.1,
  'GC/AU': -2.4, 'GC/CG': -3.4, 'GC/GC': -3.3, 'GC/UA': -2.2, 'GC/GU': -1.5, 'GC/UG': -2.5,
  'UA/AU': -1.3, 'UA/CG': -2.4, 'UA/GC': -2.1, 'UA/UA': -0.9, 'UA/GU': -1.0, 'UA/UG': -1.3,
  'GU/AU': -1.3, 'GU/CG': -2.5, 'GU/GC': -2.1, 'GU/UA': -1.4, 'GU/GU': -0.5, 'GU/UG': 1.3,
  'UG/AU': -1.0, 'UG/CG': -1.5, 'UG/GC': -1.4, 'UG/UA': -0.6, 'UG/GU': 0.3, 'UG/UG': -0.5,
};

export interface RnaHairpin {
  start: number;
  end: number;
  stemLength: number;
  loopLength: number;
  dg: number;
}

export interface RnaFoldResult {
  dotBracket: string;
  pairs: Array<[number, number]>;
  pairedFraction: number;
  estimatedDg: number;
  hairpins: RnaHairpin[];
  truncated: boolean;
  analyzedLength: number;
}

const MAX_FOLD_LENGTH = 600;

/**
 * Nussinov maximum-pairing fold with a nearest-neighbour stacking energy read-out.
 * This is a teaching-grade estimate, not a replacement for a full
 * Zuker/ViennaRNA minimum-free-energy fold — see the note shown in the UI.
 */
export function foldRna(rnaInput: string): RnaFoldResult {
  const truncated = rnaInput.length > MAX_FOLD_LENGTH;
  const rna = truncated ? rnaInput.slice(0, MAX_FOLD_LENGTH) : rnaInput;
  const n = rna.length;
  if (n === 0) {
    return {
      dotBracket: '',
      pairs: [],
      pairedFraction: 0,
      estimatedDg: 0,
      hairpins: [],
      truncated,
      analyzedLength: 0,
    };
  }

  const dp: number[] = new Array(n * n).fill(0);
  const at = (i: number, j: number) => dp[i * n + j];
  const set = (i: number, j: number, v: number) => {
    dp[i * n + j] = v;
  };

  for (let span = MIN_HAIRPIN_LOOP + 1; span < n; span += 1) {
    for (let i = 0; i + span < n; i += 1) {
      const j = i + span;
      let best = at(i, j - 1);
      const s = pairScore(rna[i], rna[j]);
      if (s > 0) {
        const inner = j - i - 1 > MIN_HAIRPIN_LOOP ? at(i + 1, j - 1) : 0;
        best = Math.max(best, inner + s);
      }
      for (let k = i + 1; k < j; k += 1) {
        best = Math.max(best, at(i, k) + at(k + 1, j));
      }
      set(i, j, best);
    }
  }

  const pairs: Array<[number, number]> = [];
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    if (i >= j) continue;
    if (at(i, j) === at(i, j - 1)) {
      stack.push([i, j - 1]);
      continue;
    }
    const s = pairScore(rna[i], rna[j]);
    const inner = j - i - 1 > MIN_HAIRPIN_LOOP ? at(i + 1, j - 1) : 0;
    if (s > 0 && at(i, j) === inner + s) {
      pairs.push([i, j]);
      stack.push([i + 1, j - 1]);
      continue;
    }
    let split = -1;
    for (let k = i + 1; k < j; k += 1) {
      if (at(i, j) === at(i, k) + at(k + 1, j)) {
        split = k;
        break;
      }
    }
    if (split >= 0) {
      stack.push([i, split]);
      stack.push([split + 1, j]);
    }
  }

  // Nussinov maximises pair count, which scatters isolated one-off pairs across
  // the sequence. Real helices stack, so drop any helix shorter than MIN_HELIX
  // base pairs before reporting structure or energy.
  const MIN_HELIX = 3;
  const paired = new Map<number, number>();
  for (const [i, j] of pairs) {
    paired.set(i, j);
    paired.set(j, i);
  }
  const kept: Array<[number, number]> = [];
  const seen = new Set<number>();
  for (const [i, j] of pairs.slice().sort((a, b) => a[0] - b[0])) {
    if (seen.has(i)) continue;
    const helix: Array<[number, number]> = [];
    let a = i;
    let b = j;
    while (paired.get(a) === b && !seen.has(a)) {
      helix.push([a, b]);
      seen.add(a);
      seen.add(b);
      a += 1;
      b -= 1;
    }
    if (helix.length >= MIN_HELIX) kept.push(...helix);
  }
  pairs.length = 0;
  pairs.push(...kept);

  const db = new Array(n).fill('.');
  const partner = new Array<number>(n).fill(-1);
  for (const [i, j] of pairs) {
    db[i] = '(';
    db[j] = ')';
    partner[i] = j;
    partner[j] = i;
  }

  // Stacking energy over adjacent base pairs.
  let dg = 0;
  for (const [i, j] of pairs) {
    if (partner[i + 1] === j - 1 && i + 1 < j - 1) {
      const key = `${rna[i]}${rna[j]}/${rna[i + 1]}${rna[j - 1]}`;
      dg += STACK_DG[key] ?? -1.0;
    }
  }
  // Hairpin loop initiation penalty, Jacobson-Stockmayer style.
  const hairpins: RnaHairpin[] = [];
  for (const [i, j] of pairs) {
    if (partner[i + 1] === j - 1) continue; // not the innermost pair of a stem
    const loopLength = j - i - 1;
    if (loopLength < MIN_HAIRPIN_LOOP) continue;
    let stemLength = 0;
    let a = i;
    let b = j;
    while (a >= 0 && b < n && partner[a] === b) {
      stemLength += 1;
      a -= 1;
      b += 1;
    }
    const init = 4.1 + 1.75 * 0.616 * Math.log(Math.max(3, loopLength) / 3);
    dg += init;
    // Reported per-hairpin only; the stacking total above already covers these.
    let stemDg = 0;
    for (let st = 0; st < stemLength - 1; st += 1) {
      const key = `${rna[i - st - 1]}${rna[j + st + 1]}/${rna[i - st]}${rna[j + st]}`;
      stemDg += STACK_DG[key] ?? -1.0;
    }
    hairpins.push({
      start: i - stemLength + 1,
      end: j + stemLength - 1,
      stemLength,
      loopLength,
      dg: Number((stemDg + init).toFixed(1)),
    });
  }

  hairpins.sort((x, y) => x.dg - y.dg);

  return {
    dotBracket: db.join(''),
    pairs,
    pairedFraction: n > 0 ? (pairs.length * 2) / n : 0,
    estimatedDg: Number(dg.toFixed(1)),
    hairpins: hairpins.slice(0, 12),
    truncated,
    analyzedLength: n,
  };
}

/* ------------------------------------------------------------------ *
 * Codon optimization
 * ------------------------------------------------------------------ */

export interface CodonOptimizationOptions {
  organism: RnaOrganismId;
  avoidRepeats: boolean;
  balanceGc: boolean;
  targetGc: number;
  avoidSites: string[];
}

export interface CodonOptimizationResult {
  rna: string;
  protein: string;
  cai: number;
  caiBefore: number | null;
  gc: number;
  gcBefore: number | null;
  changedCodons: number;
  totalCodons: number;
  avoidedSiteHits: number;
  rareCodonsRemoved: number;
  notes: string[];
}

export function codonAdaptationIndex(rna: string, organism: RnaOrganismId): number {
  const weights = CODON_WEIGHTS[organism];
  let sum = 0;
  let count = 0;
  for (let i = 0; i + 2 < rna.length; i += 3) {
    const codon = rna.slice(i, i + 3);
    const aa = CODON_TABLE[codon];
    if (!aa || aa === '*') continue;
    const w = weights[codon];
    if (!w) continue;
    sum += Math.log(Math.max(w, 0.01));
    count += 1;
  }
  return count === 0 ? 0 : Math.exp(sum / count);
}

function hasRun(seq: string, runLength: number): boolean {
  let run = 1;
  for (let i = 1; i < seq.length; i += 1) {
    run = seq[i] === seq[i - 1] ? run + 1 : 1;
    if (run >= runLength) return true;
  }
  return false;
}

/**
 * Greedy per-codon optimizer: picks the highest-usage synonymous codon, then
 * backs off when that choice would create a homopolymer run, push local GC out
 * of band, or introduce a site the user asked to avoid.
 */
export function optimizeCodons(
  protein: string,
  opts: CodonOptimizationOptions,
  originalRna?: string,
): CodonOptimizationResult {
  const weights = CODON_WEIGHTS[opts.organism];
  const avoid = opts.avoidSites
    .map((s) => cleanSequence(s).rna)
    .filter((s) => s.length >= 4);
  const notes: string[] = [];
  let avoidedSiteHits = 0;
  let out = '';

  for (const aa of protein) {
    const options = (SYNONYMS[aa] ?? []).slice().sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0));
    if (options.length === 0) continue;
    let chosen = options[0];
    for (const candidate of options) {
      const trial = out + candidate;
      const tail = trial.slice(-12);
      if (opts.avoidRepeats && hasRun(tail, 5)) continue;
      if (avoid.some((site) => trial.slice(-(site.length + 2)).includes(site))) {
        avoidedSiteHits += 1;
        continue;
      }
      if (opts.balanceGc) {
        const window = trial.slice(-30);
        const localGc = gcContent(window);
        if (window.length >= 30 && Math.abs(localGc - opts.targetGc) > 0.22) continue;
      }
      chosen = candidate;
      break;
    }
    out += chosen;
  }

  let changedCodons = 0;
  let rareCodonsRemoved = 0;
  if (originalRna) {
    for (let i = 0; i + 2 < Math.min(originalRna.length, out.length); i += 3) {
      const before = originalRna.slice(i, i + 3);
      const after = out.slice(i, i + 3);
      if (before !== after) changedCodons += 1;
      if ((weights[before] ?? 1) < 0.3 && (weights[after] ?? 0) >= 0.3) rareCodonsRemoved += 1;
    }
  }

  if (avoidedSiteHits > 0) notes.push(`Routed around ${avoidedSiteHits} avoided-motif placement(s).`);
  if (opts.balanceGc) notes.push(`GC held within ±22 points of the ${Math.round(opts.targetGc * 100)}% target over a 30-nt window.`);
  if (opts.avoidRepeats) notes.push('Homopolymer runs of 5+ suppressed where a synonymous codon allowed it.');

  return {
    rna: out,
    protein,
    cai: codonAdaptationIndex(out, opts.organism),
    caiBefore: originalRna ? codonAdaptationIndex(originalRna, opts.organism) : null,
    gc: gcContent(out),
    gcBefore: originalRna ? gcContent(originalRna) : null,
    changedCodons,
    totalCodons: Math.floor(out.length / 3),
    avoidedSiteHits,
    rareCodonsRemoved,
    notes,
  };
}

/**
 * Unweighted reverse translation: picks the first synonymous codon in table
 * order, giving an honest "before optimization" baseline rather than one that
 * already happens to use this organism's preferred codons.
 */
export function naiveReverseTranslate(protein: string): string {
  let out = '';
  for (const aa of protein) {
    const options = (SYNONYMS[aa] ?? []).slice().sort();
    if (options.length === 0) continue;
    out += options[0];
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * mRNA construct assembly
 * ------------------------------------------------------------------ */

export interface UtrPreset {
  id: string;
  label: string;
  five: string;
  three: string;
  note: string;
}

export const UTR_PRESETS: UtrPreset[] = [
  {
    id: 'hbb',
    label: 'Human β-globin (HBB)',
    five: 'ACAUUUGCUUCUGACACAACUGUGUUCACUAGCAACCUCAAACAGACACC',
    three:
      'GCUCGCUUUCUUGCUGUCCAAUUUCUAUUAAAGGUUCCUUUGUUCCCUAAGUCCAACUACUAAACUGGGGGAUAUUAUGAAGGGCCUUGAGCAUCUGGAUUCUGCCUAAUAAAAAACAUUUAUUUUCAUUGC',
    note: 'Long-serving pair for mRNA therapeutics; stable and well characterised.',
  },
  {
    id: 'minimal',
    label: 'Minimal Kozak-only',
    five: 'GGGAAAUAAGAGAGAAAAGAAGAGUAAGAAG',
    three: 'UGAUAAUAGGCUGGAGCCUCGGUGGCCAUGCUUCUUGCCCCUUGGGCCUCCCCCCAGCCCCUCCUCCCCUUCCUGCACCCGUACCCCC',
    note: 'Short 5′ leader for in-vitro transcription test constructs.',
  },
  {
    id: 'aes_mtrnr',
    label: 'AES / mtRNR1 (hybrid 3′)',
    five: 'GGGAGACCCAAGCUGGCUAGCGUUUAAACUUAAGCUU',
    three:
      'CUGGUACUGCAUGCACGCAAUGCUAGCUGCCCCUUUCCCGUCCUGGGUACCCCGAGUCUCCCCCGACCUCGGGUCCCAGGUAUGCUCCCACCUCCACCUGCCCCACUCACCACCUCUGCUAGUUCCAGACACCUCC',
    note: 'Hybrid 3′ UTR associated with extended cytoplasmic half-life.',
  },
  {
    id: 'none',
    label: 'No UTRs (coding only)',
    five: '',
    three: '',
    note: 'Bare CDS, for cloning into an existing vector that supplies the UTRs.',
  },
];

export interface ConstructWarning {
  level: 'info' | 'warn' | 'risk';
  title: string;
  detail: string;
}

export interface RnaConstruct {
  fiveUtr: string;
  cds: string;
  threeUtr: string;
  polyATail: number;
  full: string;
  cdsStart: number;
  cdsEnd: number;
  gc: number;
  lengthNt: number;
  warnings: ConstructWarning[];
  checksum: string;
}

/** Deterministic FNV-1a hash, used as a short design checksum. */
export function designChecksum(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let h2 = 0x9e3779b9;
  for (let i = input.length - 1; i >= 0; i -= 1) {
    h2 ^= input.charCodeAt(i);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (h.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 16);
}

export function assembleConstruct(params: {
  fiveUtr: string;
  cds: string;
  threeUtr: string;
  polyATail: number;
  addKozak: boolean;
  organism: RnaOrganismId;
}): RnaConstruct {
  const fiveUtr = cleanSequence(params.fiveUtr).rna;
  let cds = cleanSequence(params.cds).rna;
  const threeUtr = cleanSequence(params.threeUtr).rna;
  const polyATail = Math.max(0, Math.min(250, Math.round(params.polyATail)));

  const warnings: ConstructWarning[] = [];

  if (!cds.startsWith('AUG')) {
    warnings.push({
      level: 'warn',
      title: 'Coding sequence does not start with AUG',
      detail: 'Translation initiation needs a start codon. Prepend AUG, or confirm this is an intentional fragment.',
    });
  }
  const lastCodon = cds.slice(-3);
  if (CODON_TABLE[lastCodon] !== '*') {
    warnings.push({
      level: 'warn',
      title: 'No stop codon at the end of the CDS',
      detail: 'Ribosomes will read into the 3′ UTR. Append UGA (or UAA) unless a fusion tag follows.',
    });
  }
  if (cds.length % 3 !== 0) {
    warnings.push({
      level: 'risk',
      title: `CDS length is not a multiple of 3 (${cds.length} nt)`,
      detail: 'The reading frame shifts partway through. Trim or pad before synthesis.',
    });
  }

  const kozak = 'GCCACC';
  const needsKozak = params.addKozak && !fiveUtr.endsWith(kozak);
  const leader = needsKozak ? `${fiveUtr}${kozak}` : fiveUtr;

  if (/AUG/.test(leader.slice(0, Math.max(0, leader.length - 1)))) {
    warnings.push({
      level: 'warn',
      title: 'Upstream AUG in the 5′ UTR',
      detail: 'An out-of-frame upstream start codon can divert ribosomes and lower yield. Mutate it to AUC or ACG.',
    });
  }

  const cdsStart = leader.length;
  const full = `${leader}${cds}${threeUtr}${'A'.repeat(polyATail)}`;
  const cdsEnd = cdsStart + cds.length;
  const gc = gcContent(full);

  if (gc > 0.7) {
    warnings.push({
      level: 'warn',
      title: `GC content is high (${(gc * 100).toFixed(1)}%)`,
      detail: 'Very GC-rich transcripts fold tightly and can stall synthesis and reverse transcription.',
    });
  } else if (gc < 0.35) {
    warnings.push({
      level: 'info',
      title: `GC content is low (${(gc * 100).toFixed(1)}%)`,
      detail: 'Low-GC transcripts are easier to synthesise but can be less stable in cells.',
    });
  }

  if (hasRun(cds, 7)) {
    warnings.push({
      level: 'warn',
      title: 'Homopolymer run of 7+ inside the CDS',
      detail: 'Long single-base runs cause slippage during synthesis and sequencing. Re-optimise the affected codons.',
    });
  }

  if (polyATail > 0 && polyATail < 60) {
    warnings.push({
      level: 'info',
      title: `Short poly(A) tail (${polyATail} nt)`,
      detail: 'Most mRNA work uses 80–120 A residues; shorter tails shorten cytoplasmic half-life.',
    });
  }

  const startRegion = full.slice(Math.max(0, cdsStart - 20), cdsStart + 40);
  const startFold = foldRna(startRegion);
  if (startFold.estimatedDg < -18) {
    warnings.push({
      level: 'warn',
      title: 'Strong structure across the start codon',
      detail: `The −20/+40 window folds at about ${startFold.estimatedDg} kcal/mol, which can block ribosome loading. Loosen the 5′ leader.`,
    });
  }

  if (warnings.length === 0) {
    warnings.push({
      level: 'info',
      title: 'No design flags raised',
      detail: 'Frame, start/stop, GC band, repeats and start-site structure all passed the local checks.',
    });
  }

  cds = cds || '';
  return {
    fiveUtr: leader,
    cds,
    threeUtr,
    polyATail,
    full,
    cdsStart,
    cdsEnd,
    gc,
    lengthNt: full.length,
    warnings,
    checksum: designChecksum(full),
  };
}

/* ------------------------------------------------------------------ *
 * siRNA / guide candidate scan
 * ------------------------------------------------------------------ */

export interface SirnaCandidate {
  position: number;
  guide: string;
  passenger: string;
  gc: number;
  score: number;
  reasons: string[];
}

export function complementRna(rna: string): string {
  const C: Record<string, string> = { A: 'U', U: 'A', G: 'C', C: 'G' };
  return rna
    .split('')
    .map((ch) => C[ch] ?? ch)
    .join('');
}

export function reverseComplementRna(rna: string): string {
  return complementRna(rna).split('').reverse().join('');
}

/**
 * Scan a transcript for 19-mer knockdown candidates using published empirical
 * rules (GC band, 5′ antisense instability, no 4+ runs, no internal repeats).
 */
export function scanSirnaCandidates(rna: string, limit = 8): SirnaCandidate[] {
  const out: SirnaCandidate[] = [];
  const L = 19;
  for (let i = 0; i + L <= rna.length; i += 1) {
    const passenger = rna.slice(i, i + L);
    const guide = reverseComplementRna(passenger);
    const gc = gcContent(passenger);
    const reasons: string[] = [];
    let score = 50;

    if (gc >= 0.3 && gc <= 0.55) {
      score += 18;
    } else {
      reasons.push(`GC ${Math.round(gc * 100)}% outside the 30–55% band`);
      score -= 14;
    }
    if (guide[0] === 'A' || guide[0] === 'U') {
      score += 14;
    } else {
      reasons.push('Guide 5′ end is G/C — weak strand-selection asymmetry');
      score -= 8;
    }
    if (passenger[0] === 'G' || passenger[0] === 'C') score += 6;
    if (hasRun(passenger, 4)) {
      reasons.push('Contains a run of 4+ identical bases');
      score -= 16;
    }
    if (/^.{0,3}(GG|CC)/.test(guide)) score += 2;
    const auCount = passenger.slice(0, 7).split('').filter((c) => c === 'A' || c === 'U').length;
    if (auCount >= 4) score += 8;

    out.push({
      position: i,
      guide,
      passenger,
      gc,
      score: Math.max(0, Math.min(100, Math.round(score))),
      reasons,
    });
  }
  out.sort((a, b) => b.score - a.score || a.position - b.position);
  // Keep candidates at least 10 nt apart so the list is not one window slid along.
  const spread: SirnaCandidate[] = [];
  for (const c of out) {
    if (spread.every((s) => Math.abs(s.position - c.position) >= 10)) spread.push(c);
    if (spread.length >= limit) break;
  }
  return spread;
}

/* ------------------------------------------------------------------ *
 * Saved designs (local vault)
 * ------------------------------------------------------------------ */

export interface SavedRnaDesign {
  id: string;
  name: string;
  organism: RnaOrganismId;
  cds: string;
  fiveUtrPresetId: string;
  polyATail: number;
  addKozak: boolean;
  checksum: string;
  lengthNt: number;
  gc: number;
  updatedAtMs: number;
}

const DESIGN_STORE_KEY = 'wbq_rna_designs_v1';

export function loadRnaDesigns(): SavedRnaDesign[] {
  try {
    const raw = localStorage.getItem(DESIGN_STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedRnaDesign[];
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function saveRnaDesigns(designs: SavedRnaDesign[]): void {
  try {
    localStorage.setItem(DESIGN_STORE_KEY, JSON.stringify(designs.slice(0, 40)));
  } catch {
    // storage unavailable; designs stay in memory for this session
  }
}

/* ------------------------------------------------------------------ *
 * Report rendering (shared with Deep Research and the Verified Wiki)
 * ------------------------------------------------------------------ */

export function constructToMarkdown(params: {
  name: string;
  organism: RnaOrganismId;
  construct: RnaConstruct;
  fold: RnaFoldResult;
  optimization: CodonOptimizationResult | null;
  utrPresetLabel: string;
}): string {
  const { name, organism, construct, fold, optimization, utrPresetLabel } = params;
  const lines: string[] = [];
  lines.push(`# ${name}`);
  lines.push('');
  lines.push(
    `Synthetic mRNA construct designed locally in WorkBenchQ RNA Lab for ${RNA_ORGANISM_META[organism].label}. All metrics below are deterministic and reproducible from the sequence alone.`,
  );
  lines.push('');
  lines.push('## Construct');
  lines.push('');
  lines.push(`| Field | Value |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Total length | ${construct.lengthNt} nt |`);
  lines.push(`| CDS | ${construct.cdsEnd - construct.cdsStart} nt (${Math.floor((construct.cdsEnd - construct.cdsStart) / 3)} codons) |`);
  lines.push(`| UTR pair | ${utrPresetLabel} |`);
  lines.push(`| Poly(A) | ${construct.polyATail} nt |`);
  lines.push(`| GC content | ${(construct.gc * 100).toFixed(1)}% |`);
  lines.push(`| Design checksum | \`${construct.checksum}\` |`);
  lines.push('');
  if (optimization) {
    lines.push('## Codon optimization');
    lines.push('');
    lines.push(
      `CAI ${optimization.caiBefore !== null ? `${optimization.caiBefore.toFixed(3)} → ` : ''}${optimization.cai.toFixed(3)} against ${RNA_ORGANISM_META[organism].shortLabel} usage; ${optimization.changedCodons} of ${optimization.totalCodons} codons changed, ${optimization.rareCodonsRemoved} rare codons removed.`,
    );
    if (optimization.notes.length > 0) {
      lines.push('');
      for (const note of optimization.notes) lines.push(`- ${note}`);
    }
    lines.push('');
  }
  lines.push('## Predicted secondary structure');
  lines.push('');
  lines.push(
    `Nussinov maximum-pairing fold over the first ${fold.analyzedLength} nt: ${(fold.pairedFraction * 100).toFixed(1)}% of bases paired, stacking estimate ${fold.estimatedDg} kcal/mol, ${fold.hairpins.length} hairpin(s) resolved.`,
  );
  lines.push('');
  if (fold.hairpins.length > 0) {
    lines.push('| Hairpin | Span | Stem | Loop | ΔG est. |');
    lines.push('| --- | --- | --- | --- | --- |');
    fold.hairpins.slice(0, 6).forEach((h, i) => {
      lines.push(`| H${i + 1} | ${h.start}–${h.end} | ${h.stemLength} bp | ${h.loopLength} nt | ${h.dg} kcal/mol |`);
    });
    lines.push('');
  }
  lines.push('## Design checks');
  lines.push('');
  for (const w of construct.warnings) {
    lines.push(`- **${w.title}** — ${w.detail}`);
  }
  lines.push('');
  lines.push('## Sequence');
  lines.push('');
  lines.push('```');
  for (let i = 0; i < construct.full.length; i += 60) {
    lines.push(`${String(i + 1).padStart(6, ' ')}  ${construct.full.slice(i, i + 60)}`);
  }
  lines.push('```');
  lines.push('');
  lines.push(
    '> Computational design only. Any wet-lab use needs institutional biosafety review, licensed reagents, and independent sequence verification.',
  );
  return lines.join('\n');
}

export function toFasta(name: string, rna: string, asDna = false): string {
  const seq = asDna ? rna.replace(/U/g, 'T') : rna;
  const header = `>${name.replace(/\s+/g, '_')}${asDna ? '|DNA' : '|RNA'} len=${seq.length}`;
  const body: string[] = [];
  for (let i = 0; i < seq.length; i += 60) body.push(seq.slice(i, i + 60));
  return `${header}\n${body.join('\n')}\n`;
}
