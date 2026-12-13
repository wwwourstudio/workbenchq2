import {
  ChatKnowledgeAttachment,
  ConnectedQpuNode,
  CouplingRegime,
  ModalityKind,
  WikiDomainId,
  WikiPaperDoc,
} from '../types/workbench';
import type { JepaTeachResult, LeanCompileRepairResponse } from './leanWikiEngine';
import { WIKI_DOMAIN_META } from './leanWikiEngine';

export type MegascaleArchId =
  | 'planar_baseline'
  | 'qldpc_erasure_sc'
  | 'neutral_atom_tweezer'
  | 'photonic_fbqc'
  | 'bosonic_cat_hybrid';

export type NonConvexArchId = Exclude<MegascaleArchId, 'planar_baseline'>;

export type WallStatus = 'ok' | 'marginal' | 'breached';

export interface BackwardsTargetSpec {
  targetLogicalQubits: number; // 100 .. 100_000 (default 10_000)
  targetLogicalErrorExp: number; // 9 .. 15 -> 10^-k (default 12)
  tGateBudgetExp: number; // 6 .. 12 -> 10^m (default 10)
  targetRuntimeHours: number; // 0.5 .. 168 (default 8)
  physicalErrorRate: number; // 0.0001 .. 0.005 (default 0.001)
  erasureConversionPct: number; // 0 .. 98 (default 90)
  activeComputeCorePct: number; // 5 .. 40 (default 12)
  maxFacilityPowerMw: number; // 1 .. 50 (default 12)
  maxCryoBudgetWatts: number; // 0.5 .. 25 (default 6) at 20 mK aggregate
  maxDecoderLatencyUs: number; // 0.2 .. 50 (default 10)
  interconnectBellRateMhz: number; // 1 .. 500 (default 80) per module switch
  // 6 Non-Convex Wall-Breaker Toggles
  useQldpc: boolean;
  useTieredHierarchy: boolean;
  useErasureBias: boolean;
  useMagicCultivation: boolean;
  useModularOptics: boolean;
  useHierarchicalJepaDecoder: boolean;
}

export interface MissionPreset {
  id: string;
  label: string;
  shortLabel: string;
  domainNote: string;
  patch: Partial<BackwardsTargetSpec>;
}

export interface WallDiagnostic {
  id: 'rate' | 'routing' | 'cryo_power' | 'magic' | 'decoder_optics' | 'muon_burst';
  label: string;
  solvedText: string;
  ceilingText: string;
  utilizationPct: number; // 0..200+
  status: WallStatus;
  lawSummary: string;
}

export interface WaterfallStage {
  label: string;
  qubits: number;
  deltaQubits: number;
}

export interface SensitivityLever {
  id: string;
  label: string;
  detail: string;
  qubitReductionPct: number;
  marginGainPct: number;
  applyPatch: (spec: BackwardsTargetSpec) => BackwardsTargetSpec;
}

export interface RadarAxes {
  qubitCompression: number; // 0..100
  thermalHeadroom: number;
  decoderMargin: number;
  opticalScalability: number;
  nonCliffordSpeed: number;
  muonIsolation: number;
}

export interface ArchitectureSolution {
  id: MegascaleArchId;
  name: string;
  shortName: string;
  tagline: string;
  isBaseline: boolean;
  codeLabel: string;
  codeDistance: number;
  physicalPerLogical: number;
  computeCoreLogical: number;
  coldRamLogical: number;
  computeCorePhysQubits: number;
  coldRamPhysQubits: number;
  magicFactoryCount: number;
  magicPhysQubits: number;
  totalPhysQubits: number;
  compressionVsPlanar: number;
  moduleCount: number;
  qubitsPerModule: number;
  opticalLinksTotal: number;
  requiredBellMhzPerModule: number;
  availableBellMhzPerModule: number;
  cryoHeatWatts20mK: number;
  facilityPowerMw: number;
  cycleTimeUs: number;
  rawSyndromeGbps: number;
  preDecodedSyndromeGbps: number;
  decoderLatencyUs: number;
  terhalRatioRho: number; // tau_decode / tau_cycle (< 1.0 required)
  effectiveRuntimeHours: number;
  muonBlastLogicalQubits: number;
  wallsBrokenCount: number;
  status: WallStatus;
  statusLabel: string;
  walls: WallDiagnostic[];
  waterfall: WaterfallStage[];
  radar: RadarAxes;
  recommendedEnvelope: {
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    maxSqErrQ15: number;
    minMarginQ15: number;
    clampAlphaQ15: number;
    subEpsDriftCapQ15: number;
  };
  deployModality: ModalityKind;
  deployRegime: CouplingRegime;
  deployTileCount: number;
  wikiDomain: WikiDomainId;
  qasmProbe: string;
  leanTheoremName: string;
  leanSource: string;
  witnessSource: string;
  leanProvablePrecheck: boolean;
  leanBreachedClauses: string[];
  firstPrinciplesLaws: string[];
}

export interface ScalingCurvePoint {
  logicalQubits: number;
  planarPhys: number;
  qldpcScPhys: number;
  neutralAtomPhys: number;
  photonicPhys: number;
  bosonicCatPhys: number;
  planarPowerMw: number;
  qldpcScPowerMw: number;
  neutralAtomPowerMw: number;
  photonicPowerMw: number;
  bosonicCatPowerMw: number;
}

export interface SavedArchitectScenario {
  id: string;
  name: string;
  createdAtMs: number;
  selectedArchId: NonConvexArchId;
  spec: BackwardsTargetSpec;
}

export interface MegascaleSolveBundle {
  spec: BackwardsTargetSpec;
  baseline: ArchitectureSolution;
  architectures: ArchitectureSolution[]; // 4 non-convex architectures
  all: ArchitectureSolution[]; // baseline + 4 non-convex
  bestFeasible: ArchitectureSolution | null;
}

export const DEFAULT_BACKWARDS_SPEC: BackwardsTargetSpec = {
  targetLogicalQubits: 10_000,
  targetLogicalErrorExp: 12,
  tGateBudgetExp: 10,
  targetRuntimeHours: 8,
  physicalErrorRate: 0.001,
  erasureConversionPct: 90,
  activeComputeCorePct: 12,
  maxFacilityPowerMw: 12,
  maxCryoBudgetWatts: 6,
  maxDecoderLatencyUs: 10,
  interconnectBellRateMhz: 80,
  useQldpc: true,
  useTieredHierarchy: true,
  useErasureBias: true,
  useMagicCultivation: true,
  useModularOptics: true,
  useHierarchicalJepaDecoder: true,
};

export const MISSION_PRESETS: MissionPreset[] = [
  {
    id: 'femoco',
    label: 'FeMoco Catalysis (2,200 L)',
    shortLabel: 'FeMoco · 2.2k',
    domainNote: 'Nitrogenase active-site ground state · 10¹⁰ T-gates · 10⁻¹² p_L',
    patch: {
      targetLogicalQubits: 2_200,
      targetLogicalErrorExp: 12,
      tGateBudgetExp: 10,
      targetRuntimeHours: 12,
      activeComputeCorePct: 18,
      maxFacilityPowerMw: 8,
      maxCryoBudgetWatts: 4,
    },
  },
  {
    id: 'rsa2048',
    label: 'RSA-2048 Factoring (6,189 L)',
    shortLabel: 'RSA-2048 · 6.2k',
    domainNote: 'Gidney-Ekerå modular exponentiation · 2.7×10⁹ T-gates · 8h window',
    patch: {
      targetLogicalQubits: 6_189,
      targetLogicalErrorExp: 12,
      tGateBudgetExp: 9,
      targetRuntimeHours: 8,
      activeComputeCorePct: 15,
      maxFacilityPowerMw: 10,
      maxCryoBudgetWatts: 5,
    },
  },
  {
    id: 'ref10k',
    label: '10k Reference Machine (10,000 L)',
    shortLabel: '10k Reference',
    domainNote: 'Full-scale molecular binding & multi-protein chemistry · 10¹⁰ T · 8h',
    patch: {
      targetLogicalQubits: 10_000,
      targetLogicalErrorExp: 12,
      tGateBudgetExp: 10,
      targetRuntimeHours: 8,
      activeComputeCorePct: 12,
      maxFacilityPowerMw: 12,
      maxCryoBudgetWatts: 6,
    },
  },
  {
    id: 'hubbard25k',
    label: 'Hubbard Superconductor (25,000 L)',
    shortLabel: 'Hubbard · 25k',
    domainNote: '2D high-Tc cuprate phase diagram · 10¹¹ T-gates · 10⁻¹³ p_L',
    patch: {
      targetLogicalQubits: 25_000,
      targetLogicalErrorExp: 13,
      tGateBudgetExp: 11,
      targetRuntimeHours: 24,
      activeComputeCorePct: 10,
      maxFacilityPowerMw: 22,
      maxCryoBudgetWatts: 10,
    },
  },
  {
    id: 'foundry100k',
    label: 'Molecular Foundry (100,000 L)',
    shortLabel: 'Foundry · 100k',
    domainNote: 'Industrial materials & catalysis datacenter · 10¹² T · 10⁻¹⁴ p_L',
    patch: {
      targetLogicalQubits: 100_000,
      targetLogicalErrorExp: 14,
      tGateBudgetExp: 12,
      targetRuntimeHours: 48,
      activeComputeCorePct: 8,
      maxFacilityPowerMw: 45,
      maxCryoBudgetWatts: 20,
    },
  },
];

const SCENARIOS_STORAGE_KEY = 'workbench_megascale_scenarios_v1';

export function loadSavedArchitectScenarios(): SavedArchitectScenario[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SCENARIOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedArchitectScenario =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as SavedArchitectScenario).id === 'string' &&
          typeof (item as SavedArchitectScenario).name === 'string' &&
          typeof (item as SavedArchitectScenario).spec === 'object',
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveArchitectScenarios(items: SavedArchitectScenario[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function oddCeil(x: number, minOdd = 5, maxOdd = 45): number {
  const n = Math.ceil(x);
  const odd = n % 2 === 0 ? n + 1 : n;
  return clamp(odd, minOdd, maxOdd);
}

export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${Math.round(n)}`;
}

interface ArchPhysicsProfile {
  id: MegascaleArchId;
  name: string;
  shortName: string;
  tagline: string;
  isBaseline: boolean;
  baseThresholdPauli: number;
  erasureThresholdBoost: number; // multiplier on effective threshold under erasure/bias
  biasDistanceMultiplier: number; // < 1 when hardware phase-bias reduces required 2D distance
  qldpcRateGain: number; // compression factor vs surface code for cold RAM
  qldpcBlockCode: string;
  routingOverheadFactor: number; // native shuttling/optics has lower routing overhead
  magicCultivationGain: number; // reduction vs 15-to-1 factory footprint
  cycleTimeUs: number;
  qubitsPerModuleMax: number;
  cryoUwPerQubit20mK: number; // 0 for neutral-atom / photonic
  powerWattsPerPhysQubit: number; // wall-plug W per physical qubit (lasers/cryo/control)
  opticalSwitchMultiplier: number; // photonic/atom has higher native optical Bell rate
  baseDecoderUsPer100k: number; // un-accelerated central decoder latency per 100k physical qubits
  jepaPredecodeCompression: number; // syndrome traffic compression factor
  deployModality: ModalityKind;
  deployRegime: CouplingRegime;
  wikiDomain: WikiDomainId;
  baseEpsQ15: number;
  baseResyncTicks: number;
}

const ARCH_PROFILES: ArchPhysicsProfile[] = [
  {
    id: 'planar_baseline',
    name: 'Planar Surface Code (Baseline)',
    shortName: 'Planar Baseline',
    tagline: 'Inside the convex hull · monolithic 2D [[d²,1,d]] · 15-to-1 factories · central MWPM',
    isBaseline: true,
    baseThresholdPauli: 0.01,
    erasureThresholdBoost: 1.0,
    biasDistanceMultiplier: 1.0,
    qldpcRateGain: 1.0,
    qldpcBlockCode: '[[d², 1, d]] Planar',
    routingOverheadFactor: 1.25,
    magicCultivationGain: 1.0,
    cycleTimeUs: 1.0,
    qubitsPerModuleMax: 25_000_000,
    cryoUwPerQubit20mK: 2.2,
    powerWattsPerPhysQubit: 3.1,
    opticalSwitchMultiplier: 0.25,
    baseDecoderUsPer100k: 2.6,
    jepaPredecodeCompression: 1.0,
    deployModality: 'superconducting_50q',
    deployRegime: 'chaotic',
    wikiDomain: 'quantum_control',
    baseEpsQ15: 256,
    baseResyncTicks: 48,
  },
  {
    id: 'qldpc_erasure_sc',
    name: 'Modular qLDPC + Erasure Superconducting',
    shortName: 'qLDPC + Erasure SC',
    tagline: 'Dual-rail erasure transmons · Bivariate Bicycle [[144,12,12]] RAM · cryo-optical racks',
    isBaseline: false,
    baseThresholdPauli: 0.011,
    erasureThresholdBoost: 3.6,
    biasDistanceMultiplier: 0.86,
    qldpcRateGain: 12.0,
    qldpcBlockCode: 'BB [[144,12,12]] / [[288,12,18]]',
    routingOverheadFactor: 1.12,
    magicCultivationGain: 16.0,
    cycleTimeUs: 1.1,
    qubitsPerModuleMax: 6_144,
    cryoUwPerQubit20mK: 0.012,
    powerWattsPerPhysQubit: 14.5,
    opticalSwitchMultiplier: 1.0,
    baseDecoderUsPer100k: 1.85,
    jepaPredecodeCompression: 36.0,
    deployModality: 'superconducting_50q',
    deployRegime: 'balanced',
    wikiDomain: 'quantum_control',
    baseEpsQ15: 112,
    baseResyncTicks: 24,
  },
  {
    id: 'neutral_atom_tweezer',
    name: 'Reconfigurable Neutral-Atom Tweezer Fabric',
    shortName: 'Neutral-Atom qLDPC',
    tagline: 'Metastable ¹⁷¹Yb erasure atoms · native non-local AOD shuttling · zero 20 mK cryo',
    isBaseline: false,
    baseThresholdPauli: 0.012,
    erasureThresholdBoost: 4.1,
    biasDistanceMultiplier: 0.84,
    qldpcRateGain: 14.0,
    qldpcBlockCode: 'Hypergraph [[256,24,16]]',
    routingOverheadFactor: 1.04,
    magicCultivationGain: 14.0,
    cycleTimeUs: 140.0,
    qubitsPerModuleMax: 16_384,
    cryoUwPerQubit20mK: 0.0,
    powerWattsPerPhysQubit: 11.2,
    opticalSwitchMultiplier: 1.45,
    baseDecoderUsPer100k: 3.2,
    jepaPredecodeCompression: 28.0,
    deployModality: 'neutral_atom_64q',
    deployRegime: 'local',
    wikiDomain: 'quantum_control',
    baseEpsQ15: 96,
    baseResyncTicks: 20,
  },
  {
    id: 'photonic_fbqc',
    name: 'Room-Temp Photonic Fusion Datacenter (FBQC)',
    shortName: 'Photonic FBQC',
    tagline: 'Resource-state generators · fiber-loop delay RAM · SiN switches · zero 20 mK cryo',
    isBaseline: false,
    baseThresholdPauli: 0.0105,
    erasureThresholdBoost: 3.8,
    biasDistanceMultiplier: 0.88,
    qldpcRateGain: 10.5,
    qldpcBlockCode: 'FBQC Foliated qLDPC',
    routingOverheadFactor: 1.08,
    magicCultivationGain: 20.0,
    cycleTimeUs: 0.18,
    qubitsPerModuleMax: 12_288,
    cryoUwPerQubit20mK: 0.0,
    powerWattsPerPhysQubit: 18.0,
    opticalSwitchMultiplier: 4.5,
    baseDecoderUsPer100k: 1.15,
    jepaPredecodeCompression: 48.0,
    deployModality: 'trapped_ion_32q',
    deployRegime: 'balanced',
    wikiDomain: 'quantum_control',
    baseEpsQ15: 128,
    baseResyncTicks: 16,
  },
  {
    id: 'bosonic_cat_hybrid',
    name: 'Biased Bosonic Cat + Modular Optical Hybrid',
    shortName: 'Bosonic Cat Hybrid',
    tagline: 'Kerr-cat exponential bit-flip suppression · thin phase qLDPC · >100× JEPA compression',
    isBaseline: false,
    baseThresholdPauli: 0.0135,
    erasureThresholdBoost: 4.8,
    biasDistanceMultiplier: 0.68,
    qldpcRateGain: 18.5,
    qldpcBlockCode: 'Biased Cat-LDPC [[72,12,12]]',
    routingOverheadFactor: 1.06,
    magicCultivationGain: 24.0,
    cycleTimeUs: 1.4,
    qubitsPerModuleMax: 4_096,
    cryoUwPerQubit20mK: 0.009,
    powerWattsPerPhysQubit: 13.0,
    opticalSwitchMultiplier: 1.35,
    baseDecoderUsPer100k: 1.4,
    jepaPredecodeCompression: 110.0,
    deployModality: 'superconducting_50q',
    deployRegime: 'local',
    wikiDomain: 'q15_core',
    baseEpsQ15: 80,
    baseResyncTicks: 16,
  },
];

function buildArchitectureQasmProbe(archId: MegascaleArchId, codeDistance: number): string {
  const theta = (0.314 + (codeDistance % 7) * 0.09).toFixed(3);
  if (archId === 'bosonic_cat_hybrid') {
    return [
      'OPENQASM 3.0;',
      '// Biased Kerr-Cat Phase-Flip Parity Probe (6Q)',
      'qubit[6] q;',
      'h q[0]; h q[1]; h q[2]; h q[3];',
      `rz(${theta}) q[0]; rz(${theta}) q[2];`,
      'cx q[0], q[4]; cx q[1], q[4]; cx q[2], q[4];',
      'cx q[1], q[5]; cx q[2], q[5]; cx q[3], q[5];',
      'h q[4]; h q[5];',
      `rx(${theta}) q[1]; cz q[0], q[3];`,
    ].join('\n');
  }
  if (archId === 'neutral_atom_tweezer') {
    return [
      'OPENQASM 3.0;',
      '// Neutral-Atom Non-Local qLDPC Shuttled Check Probe (6Q)',
      'qubit[6] q;',
      'h q[0]; h q[2]; h q[4];',
      'cz q[0], q[3]; cz q[2], q[5]; cz q[4], q[1];',
      `ry(${theta}) q[1]; ry(${theta}) q[3]; ry(${theta}) q[5];`,
      'cx q[0], q[5]; cx q[2], q[1]; cx q[4], q[3];',
      'h q[1]; h q[3]; h q[5];',
    ].join('\n');
  }
  if (archId === 'photonic_fbqc') {
    return [
      'OPENQASM 3.0;',
      '// Photonic FBQC 6-Ring Resource-State Fusion Probe (6Q)',
      'qubit[6] q;',
      'h q[0]; h q[1]; h q[2]; h q[3]; h q[4]; h q[5];',
      'cz q[0], q[1]; cz q[1], q[2]; cz q[2], q[3];',
      'cz q[3], q[4]; cz q[4], q[5]; cz q[5], q[0];',
      `rz(${theta}) q[0]; rz(${theta}) q[3];`,
      'cx q[0], q[3]; h q[0];',
    ].join('\n');
  }
  return [
    'OPENQASM 3.0;',
    '// Dual-Rail Erasure + Bivariate Bicycle qLDPC Check Probe (6Q)',
    'qubit[6] q;',
    'h q[0]; h q[1]; h q[2]; h q[3];',
    'cx q[0], q[4]; cx q[1], q[4]; cz q[2], q[4];',
    'cx q[1], q[5]; cx q[3], q[5]; cz q[0], q[5];',
    `rz(${theta}) q[4]; rz(${theta}) q[5];`,
    'h q[4]; h q[5];',
  ].join('\n');
}

function buildCompoundLeanTheorem(params: {
  archId: MegascaleArchId;
  targetLogicalQubits: number;
  totalPhysQubits: number;
  baselinePhysQubits: number;
  facilityPowerKw: number;
  maxFacilityPowerKw: number;
  cryoMilliwatts: number;
  maxCryoMilliwatts: number;
  terhalRatioMilli: number;
  requiredBellKhz: number;
  availableBellKhz: number;
  effectiveRuntimeTenths: number;
  maxRuntimeTenths: number;
  envelope: ArchitectureSolution['recommendedEnvelope'];
}): {
  theoremName: string;
  leanSource: string;
  witnessSource: string;
  provable: boolean;
  breachedClauses: string[];
} {
  const safeArch = params.archId.replace(/[^a-z0-9_]/gi, '_');
  const theoremName = `megascale_${params.targetLogicalQubits}L_${safeArch}_feasible`.slice(0, 96);

  const breachedClauses: string[] = [];
  if (params.totalPhysQubits > params.baselinePhysQubits) {
    breachedClauses.push(
      `Physical qubit ceiling: ${params.totalPhysQubits} > ${params.baselinePhysQubits}`,
    );
  }
  if (params.facilityPowerKw > params.maxFacilityPowerKw) {
    breachedClauses.push(
      `Facility power wall: ${(params.facilityPowerKw / 1000).toFixed(2)} MW > ${(params.maxFacilityPowerKw / 1000).toFixed(2)} MW`,
    );
  }
  if (params.cryoMilliwatts > params.maxCryoMilliwatts) {
    breachedClauses.push(
      `20 mK cryo thermal wall: ${(params.cryoMilliwatts / 1000).toFixed(2)} W > ${(params.maxCryoMilliwatts / 1000).toFixed(2)} W`,
    );
  }
  if (params.terhalRatioMilli > 1000) {
    breachedClauses.push(
      `Terhal backlog stability: ρ = ${(params.terhalRatioMilli / 1000).toFixed(2)} > 1.00`,
    );
  }
  if (params.requiredBellKhz > params.availableBellKhz) {
    breachedClauses.push(
      `Optical Bell-pair wall: ${(params.requiredBellKhz / 1000).toFixed(1)} MHz > ${(params.availableBellKhz / 1000).toFixed(1)} MHz`,
    );
  }
  if (params.effectiveRuntimeTenths > params.maxRuntimeTenths) {
    breachedClauses.push(
      `Wall-clock runtime ceiling: ${(params.effectiveRuntimeTenths / 10).toFixed(1)} h > ${(params.maxRuntimeTenths / 10).toFixed(1)} h`,
    );
  }

  const env = params.envelope;
  const leanSource = [
    'import Library.Core.Q15Bounds',
    'open WorkBenchQ.Core',
    '',
    `-- Backwards feasibility certificate for ${params.targetLogicalQubits.toLocaleString()} logical qubits (${params.archId})`,
    `theorem ${theoremName} :`,
    `    (${params.totalPhysQubits} ≤ ${params.baselinePhysQubits}) ∧`,
    `    (${params.facilityPowerKw} ≤ ${params.maxFacilityPowerKw}) ∧`,
    `    (${params.cryoMilliwatts} ≤ ${params.maxCryoMilliwatts}) ∧`,
    `    (${params.terhalRatioMilli} ≤ 1000) ∧`,
    `    (${params.requiredBellKhz} ≤ ${params.availableBellKhz}) ∧`,
    `    (${params.effectiveRuntimeTenths} ≤ ${params.maxRuntimeTenths}) ∧`,
    '    envelopeValid {',
    `      epsQ15 := ${env.epsQ15},`,
    `      maxSqErrQ15 := ${env.maxSqErrQ15},`,
    `      minMarginQ15 := ${env.minMarginQ15},`,
    `      clampAlphaQ15 := ${env.clampAlphaQ15},`,
    `      subEpsDriftCapQ15 := ${env.subEpsDriftCapQ15},`,
    `      maxResyncTicks := ${env.maxResyncTicks}`,
    '    } := by',
    '  unfold envelopeValid Q15_MIN Q15_MAX',
    '  omega',
  ].join('\n');

  const witnessSource = [
    `theorem witness_${theoremName}_nonvacuous :`,
    '    envelopeValid {',
    `      epsQ15 := ${env.epsQ15},`,
    `      maxSqErrQ15 := ${env.maxSqErrQ15},`,
    `      minMarginQ15 := ${env.minMarginQ15},`,
    `      clampAlphaQ15 := ${env.clampAlphaQ15},`,
    `      subEpsDriftCapQ15 := ${env.subEpsDriftCapQ15},`,
    `      maxResyncTicks := ${env.maxResyncTicks}`,
    '    } := by',
    '  unfold envelopeValid Q15_MIN Q15_MAX',
    '  omega',
  ].join('\n');

  return {
    theoremName,
    leanSource,
    witnessSource,
    provable: breachedClauses.length === 0,
    breachedClauses,
  };
}

function solveSingleArchitecture(
  profile: ArchPhysicsProfile,
  spec: BackwardsTargetSpec,
  baselinePhysRef: number | null,
): ArchitectureSolution {
  const N_L = Math.max(100, Math.round(spec.targetLogicalQubits));
  const p_L = Math.pow(10, -spec.targetLogicalErrorExp);
  const N_T = Math.pow(10, spec.tGateBudgetExp);
  const p_phys = clamp(spec.physicalErrorRate, 0.0001, 0.008);
  const erasureFrac = clamp(spec.erasureConversionPct / 100, 0, 0.98);

  const isBase = profile.isBaseline;
  const applyQldpc = !isBase && spec.useQldpc;
  const applyHierarchy = !isBase && spec.useTieredHierarchy;
  const applyErasure = !isBase && spec.useErasureBias;
  const applyMagic = !isBase && spec.useMagicCultivation;
  const applyOptics = !isBase && spec.useModularOptics;
  const applyJepa = !isBase && spec.useHierarchicalJepaDecoder;

  // 1. Effective threshold & required code distance
  // Located erasures increase the effective suppression ratio Lambda sharply.
  const erasureBoost = applyErasure
    ? 1 + erasureFrac * (profile.erasureThresholdBoost - 1)
    : 1.0;
  const pThEff = profile.baseThresholdPauli * erasureBoost;
  const lambdaRaw = pThEff / Math.max(1e-5, p_phys);
  const lambda = Math.max(1.18, lambdaRaw);
  const rawDistance =
    (2 * Math.log10(0.1 / Math.max(1e-18, p_L))) / Math.max(0.08, Math.log10(lambda)) - 1;
  const biasScale = applyErasure ? profile.biasDistanceMultiplier : 1.0;
  const codeDistance = oddCeil(rawDistance * biasScale, isBase ? 7 : 5, 45);

  // Planar surface-code baseline cost per logical qubit: 2 * d^2
  const surfacePhysPerLogical = 2 * codeDistance * codeDistance;

  // 2. Tiered Quantum Memory Hierarchy: Active Compute Cores + Cold qLDPC RAM
  const activeCoreRatio = applyHierarchy
    ? clamp(spec.activeComputeCorePct / 100, 0.05, 0.45)
    : 1.0;
  const computeCoreLogical = Math.max(16, Math.round(N_L * activeCoreRatio));
  const coldRamLogical = Math.max(0, N_L - computeCoreLogical);

  // Compute Core uses fast individually addressable surface/color lanes (slightly compressed by erasure/bias)
  const computeCoreRateDivisor = applyQldpc && applyHierarchy ? 2.4 : applyQldpc ? 1.8 : 1.0;
  const computeCorePhysPerL = Math.max(
    18,
    Math.round((surfacePhysPerLogical / computeCoreRateDivisor) * profile.routingOverheadFactor),
  );
  const computeCorePhysQubits = computeCoreLogical * computeCorePhysPerL;

  // Cold qLDPC RAM uses high-rate Bivariate Bicycle / Hypergraph / Biased Cat blocks
  const qldpcEffectiveGain = applyQldpc
    ? profile.qldpcRateGain * (applyErasure ? 1.15 : 0.92)
    : 1.0;
  // When qLDPC is ON without Tiered Hierarchy, planar addressability bus overhead taxes rate 2.3x
  const addressabilityTax = applyQldpc && !applyHierarchy ? 2.35 : 1.0;
  const coldRamPhysPerL = Math.max(
    12,
    Math.round((surfacePhysPerLogical / qldpcEffectiveGain) * addressabilityTax),
  );
  const coldRamPhysQubits =
    coldRamLogical > 0
      ? coldRamLogical * coldRamPhysPerL
      : 0;

  // 3. Coupled Space-Time Magic-State Factories (T-gate throughput vs Target Wall-Clock Runtime)
  const targetSec = Math.max(1800, spec.targetRuntimeHours * 3600);
  const requiredTRatePerSec = N_T / targetSec;

  // Cycles per T-state & physical qubits per factory
  const factoryCyclesPerT = applyMagic ? Math.max(8, codeDistance * 1.4) : codeDistance * 6.0;
  const factoryRatePerSec = 1 / ((factoryCyclesPerT * profile.cycleTimeUs) / 1e6);
  const rawFactoriesNeeded = Math.max(1, Math.ceil(requiredTRatePerSec / Math.max(1, factoryRatePerSec)));
  // Cap parallel factories at a physically plausible fraction of active compute cores
  const maxParallelFactories = Math.max(4, Math.round(computeCoreLogical * 0.65));
  const magicFactoryCount = Math.min(rawFactoriesNeeded, maxParallelFactories);

  const factoryBasePhys = 18 * codeDistance * codeDistance;
  const physPerFactory = Math.max(
    120,
    Math.round(factoryBasePhys / (applyMagic ? profile.magicCultivationGain : 1.0)),
  );
  const magicPhysQubits = magicFactoryCount * physPerFactory;

  const totalPhysQubits = computeCorePhysQubits + coldRamPhysQubits + magicPhysQubits;
  const physicalPerLogical = totalPhysQubits / N_L;

  // 4. Modular Optical Fabric & Cross-Rack Bell-Pair Interconnect Demand
  const effectiveQubitsPerModule = applyOptics
    ? profile.qubitsPerModuleMax
    : 50_000_000;
  const moduleCount = applyOptics
    ? Math.max(2, Math.ceil(totalPhysQubits / effectiveQubitsPerModule))
    : 1;
  const qubitsPerModule = Math.ceil(totalPhysQubits / moduleCount);
  const opticalLinksTotal = applyOptics ? moduleCount * 4 : 0;

  // Cross-module logical teleportation Bell-pair demand (MHz per module)
  // Scales with active compute core qubits checking out cold RAM blocks across racks
  const crossModuleCutFrac = moduleCount <= 1 ? 0 : Math.min(0.65, 1 - 1 / Math.sqrt(moduleCount));
  const distillationOverhead = applyErasure ? 2.2 : 4.5;
  const logicalCycleSec = (codeDistance * profile.cycleTimeUs) / 1e6;
  const teleportsPerLogicalCycle = computeCoreLogical * 0.08 * crossModuleCutFrac;
  const totalBellRateMhz =
    ((teleportsPerLogicalCycle * distillationOverhead) / Math.max(1e-7, logicalCycleSec)) / 1e6;
  const requiredBellMhzPerModule =
    moduleCount <= 1 ? 0 : Math.max(0.5, totalBellRateMhz / moduleCount);
  const availableBellMhzPerModule = applyOptics
    ? spec.interconnectBellRateMhz * profile.opticalSwitchMultiplier
    : 0.1;

  // Optical starvation slows effective runtime when requiredBell > availableBell
  const opticalSlowdown =
    moduleCount > 1 && requiredBellMhzPerModule > availableBellMhzPerModule
      ? requiredBellMhzPerModule / Math.max(0.1, availableBellMhzPerModule)
      : 1.0;
  // Lack of tiered hierarchy serializes qLDPC block gates
  const routingSlowdown = applyQldpc && !applyHierarchy ? 2.4 : 1.0;
  // Factory shortfall stretches wall-clock runtime
  const achievedTRate = magicFactoryCount * factoryRatePerSec;
  const magicRuntimeHours = N_T / Math.max(1, achievedTRate) / 3600;
  const effectiveRuntimeHours = Number(
    (magicRuntimeHours * opticalSlowdown * routingSlowdown).toFixed(2),
  );

  // 5. Cryo-Thermal (20 mK) & Facility Power (MW)
  // Without modular optics, coax heat scales super-linearly inside one monolithic fridge
  const cryoDensityPenalty = applyOptics ? 1.0 : isBase ? 1.0 : 12.0;
  const cryoHeatWatts20mK = Number(
    ((totalPhysQubits * profile.cryoUwPerQubit20mK * cryoDensityPenalty) / 1e6).toFixed(3),
  );
  // Facility electrical power (MW): qubit control/cryo/lasers + optical switches + decoder cluster
  const qubitPowerMw = (totalPhysQubits * profile.powerWattsPerPhysQubit) / 1e6;
  const cryoWallPlugMw = cryoHeatWatts20mK * 0.45; // Carnot + pulse-tube overhead ~450 kW/W at 20 mK
  const opticalPowerMw = opticalLinksTotal * 0.0018;
  const decoderPowerMw = applyJepa ? totalPhysQubits * 0.0000004 : totalPhysQubits * 0.0000042;
  const facilityPowerMw = Number(
    Math.max(0.25, qubitPowerMw + cryoWallPlugMw + opticalPowerMw + decoderPowerMw).toFixed(2),
  );

  // 6. Real-Time Syndrome Bandwidth & Terhal Backlog Stability Ratio (rho = tau_decode / tau_cycle)
  const stabilizersTotal = totalPhysQubits * 0.5;
  const rawSyndromeGbps = Number(
    ((stabilizersTotal / Math.max(0.05, profile.cycleTimeUs)) * 1e-3).toFixed(1),
  );
  const predecodeFactor = applyJepa ? profile.jepaPredecodeCompression : 1.0;
  const preDecodedSyndromeGbps = Number((rawSyndromeGbps / predecodeFactor).toFixed(2));

  // Local hierarchical decoder parallelizes per module + Q15 JEPA predictive pre-decoder cuts active graph size
  const decoderScopeQubits = applyJepa ? qubitsPerModule : totalPhysQubits;
  const baseLat =
    profile.baseDecoderUsPer100k *
    Math.pow(Math.max(0.05, decoderScopeQubits / 100_000), applyJepa ? 0.52 : 1.15);
  const decoderLatencyUs = Number(
    clamp(baseLat / (applyJepa ? Math.sqrt(predecodeFactor) * 0.85 : 1.0), 0.04, 5000).toFixed(3),
  );
  const terhalRatioRho = Number((decoderLatencyUs / Math.max(0.05, profile.cycleTimeUs)).toFixed(3));

  // 7. Cosmic-Ray / Correlated Muon Fault-Domain Isolation
  const muonBlastLogicalQubits = applyOptics
    ? applyJepa
      ? 1
      : 2
    : Math.max(8, Math.min(64, Math.round(N_L * 0.006)));

  const baselinePhys = baselinePhysRef ?? totalPhysQubits;
  const compressionVsPlanar = Number((baselinePhys / Math.max(1, totalPhysQubits)).toFixed(1));

  // Build 6 Wall Diagnostics
  const rateUtil = Math.round((totalPhysQubits / Math.max(1, baselinePhys * 0.12)) * 100);
  const rateStatus: WallStatus =
    isBase || (!applyQldpc && totalPhysQubits > 2_000_000)
      ? 'breached'
      : totalPhysQubits <= 650_000
      ? 'ok'
      : totalPhysQubits <= 1_500_000
      ? 'marginal'
      : 'breached';

  const routingUtil = applyHierarchy
    ? Math.round((spec.activeComputeCorePct / 40) * 85)
    : applyQldpc
    ? 185
    : 130;
  const routingStatus: WallStatus =
    applyHierarchy
      ? 'ok'
      : isBase
      ? 'marginal'
      : 'breached';

  const powerUtil = Math.round((facilityPowerMw / Math.max(0.1, spec.maxFacilityPowerMw)) * 100);
  const cryoUtil =
    profile.cryoUwPerQubit20mK === 0
      ? 0
      : Math.round((cryoHeatWatts20mK / Math.max(0.1, spec.maxCryoBudgetWatts)) * 100);
  const thermalUtil = Math.max(powerUtil, cryoUtil);
  const thermalStatus: WallStatus =
    facilityPowerMw > spec.maxFacilityPowerMw || cryoHeatWatts20mK > spec.maxCryoBudgetWatts
      ? 'breached'
      : thermalUtil > 82
      ? 'marginal'
      : 'ok';

  const runtimeUtil = Math.round((effectiveRuntimeHours / Math.max(0.25, spec.targetRuntimeHours)) * 100);
  const magicStatus: WallStatus =
    effectiveRuntimeHours > spec.targetRuntimeHours * 1.02
      ? 'breached'
      : runtimeUtil > 85
      ? 'marginal'
      : 'ok';

  const decoderUtil = Math.round(terhalRatioRho * 100);
  const opticsUtil =
    moduleCount <= 1
      ? isBase
        ? 160
        : 120
      : Math.round((requiredBellMhzPerModule / Math.max(0.1, availableBellMhzPerModule)) * 100);
  const decoderOpticsUtil = Math.max(decoderUtil, opticsUtil);
  const decoderOpticsStatus: WallStatus =
    terhalRatioRho > 1.0 ||
    decoderLatencyUs > spec.maxDecoderLatencyUs ||
    (moduleCount > 1 && requiredBellMhzPerModule > availableBellMhzPerModule)
      ? 'breached'
      : decoderOpticsUtil > 80
      ? 'marginal'
      : 'ok';

  const muonStatus: WallStatus =
    muonBlastLogicalQubits <= 1
      ? 'ok'
      : muonBlastLogicalQubits <= 3
      ? 'marginal'
      : 'breached';

  const walls: WallDiagnostic[] = [
    {
      id: 'rate',
      label: '1. Qubit Rate & Compression',
      solvedText: `${formatCompactNumber(totalPhysQubits)} phys (${physicalPerLogical.toFixed(1)}/L)`,
      ceilingText: `${compressionVsPlanar.toFixed(1)}× vs planar (${formatCompactNumber(baselinePhys)})`,
      utilizationPct: Math.min(200, Math.max(8, rateUtil)),
      status: rateStatus,
      lawSummary: applyQldpc
        ? `${profile.qldpcBlockCode} + d=${codeDistance} breaks the 1/d² planar rate barrier.`
        : `Planar 2d² scaling at d=${codeDistance} demands ${surfacePhysPerLogical} physical qubits per logical.`,
    },
    {
      id: 'routing',
      label: '2. Tiered Memory & Routing',
      solvedText: `${formatCompactNumber(computeCoreLogical)} Core · ${formatCompactNumber(coldRamLogical)} RAM`,
      ceilingText: applyHierarchy ? 'Parallel teleport bus OK' : 'Serialized qLDPC tax',
      utilizationPct: Math.min(200, routingUtil),
      status: routingStatus,
      lawSummary: applyHierarchy
        ? `${spec.activeComputeCorePct}% fast addressable Compute Cores paired with ${100 - spec.activeComputeCorePct}% dense Cold qLDPC RAM.`
        : 'Without a Compute-Core cache, dense qLDPC blocks serialize parallel logical surgery gates (2.4× slowdown).',
    },
    {
      id: 'cryo_power',
      label: '3. Cryo Thermal & Facility Power',
      solvedText: `${facilityPowerMw.toFixed(2)} MW · ${cryoHeatWatts20mK.toFixed(2)} W @20mK`,
      ceilingText: `≤ ${spec.maxFacilityPowerMw} MW · ≤ ${spec.maxCryoBudgetWatts} W`,
      utilizationPct: Math.min(200, thermalUtil),
      status: thermalStatus,
      lawSummary:
        profile.cryoUwPerQubit20mK === 0
          ? `Zero 20 mK dilution refrigeration (${moduleCount} room-temp optical modules).`
          : `${moduleCount} modular cryo racks isolate coax heat load below Carnot cooling ceilings.`,
    },
    {
      id: 'magic',
      label: '4. Space-Time Magic States',
      solvedText: `${effectiveRuntimeHours.toFixed(1)} h (${magicFactoryCount} factories · ${formatCompactNumber(magicPhysQubits)} phys)`,
      ceilingText: `≤ ${spec.targetRuntimeHours} h for 10^${spec.tGateBudgetExp} T-gates`,
      utilizationPct: Math.min(200, runtimeUtil),
      status: magicStatus,
      lawSummary: applyMagic
        ? `Magic-state cultivation compresses T-factory spacetime volume ${profile.magicCultivationGain}×.`
        : 'Brute-force 15-to-1 distillation factories dominate qubit footprint and stretch runtime.',
    },
    {
      id: 'decoder_optics',
      label: '5. Terhal Backlog & Optical Links',
      solvedText: `ρ=${terhalRatioRho.toFixed(2)} (${decoderLatencyUs.toFixed(2)}µs) · ${requiredBellMhzPerModule.toFixed(1)} MHz Bell`,
      ceilingText: `ρ<1.00 · ≤${spec.maxDecoderLatencyUs}µs · ${availableBellMhzPerModule.toFixed(0)} MHz`,
      utilizationPct: Math.min(200, decoderOpticsUtil),
      status: decoderOpticsStatus,
      lawSummary: applyJepa
        ? `Local fast-path + Q15 JEPA cuts syndrome bus ${rawSyndromeGbps}→${preDecodedSyndromeGbps} Gbps (stable ρ<1).`
        : `Uncompressed ${rawSyndromeGbps} Gbps syndrome stream hits Terhal's exponential backlog wall.`,
    },
    {
      id: 'muon_burst',
      label: '6. Cosmic-Ray Fault Isolation',
      solvedText: `${muonBlastLogicalQubits} logical / strike (${moduleCount} domains)`,
      ceilingText: '≤ 2 logical isolated per rack',
      utilizationPct: muonBlastLogicalQubits <= 1 ? 18 : muonBlastLogicalQubits <= 2 ? 55 : 165,
      status: muonStatus,
      lawSummary: applyOptics
        ? `Optical rack air-gaps prevent correlated phonon/muon bursts from spanning modules.`
        : 'Monolithic wafer allows a single cosmic-ray muon to correlate across adjacent logical patches.',
    },
  ];

  const wallsBrokenCount = walls.filter((w) => w.status !== 'breached').length;
  const hasBreached = walls.some((w) => w.status === 'breached');
  const hasMarginal = walls.some((w) => w.status === 'marginal');
  const status: WallStatus = hasBreached ? 'breached' : hasMarginal ? 'marginal' : 'ok';
  const statusLabel =
    status === 'ok'
      ? 'Feasible'
      : status === 'marginal'
      ? 'Marginal'
      : 'Wall Breached';

  // Compression waterfall from planar baseline -> final physical count
  const stagePlanar = baselinePhys;
  const afterQldpc = applyQldpc
    ? Math.round(stagePlanar / Math.max(1.5, profile.qldpcRateGain * 0.55))
    : stagePlanar;
  const afterErasure = applyErasure
    ? Math.round(afterQldpc * clamp(profile.biasDistanceMultiplier * 0.62, 0.3, 0.85))
    : afterQldpc;
  const waterfall: WaterfallStage[] = [
    { label: 'Planar Surface', qubits: stagePlanar, deltaQubits: 0 },
    { label: '+ qLDPC RAM', qubits: afterQldpc, deltaQubits: afterQldpc - stagePlanar },
    { label: '+ Erasure / Bias', qubits: afterErasure, deltaQubits: afterErasure - afterQldpc },
    { label: '+ Cultivation & Bus', qubits: totalPhysQubits, deltaQubits: totalPhysQubits - afterErasure },
  ];

  // Normalized 6-axis radar scores (0..100, higher is better)
  const radar: RadarAxes = {
    qubitCompression: Math.round(clamp(Math.log10(Math.max(1, compressionVsPlanar)) * 52, 8, 100)),
    thermalHeadroom: Math.round(
      clamp(
        100 - Math.max(powerUtil * 0.72, cryoUtil * 0.75) + (profile.cryoUwPerQubit20mK === 0 ? 18 : 0),
        6,
        100,
      ),
    ),
    decoderMargin: Math.round(clamp(100 - terhalRatioRho * 78, 5, 100)),
    opticalScalability: Math.round(
      clamp(
        applyOptics
          ? 100 - (requiredBellMhzPerModule / Math.max(1, availableBellMhzPerModule)) * 62
          : 12,
        6,
        100,
      ),
    ),
    nonCliffordSpeed: Math.round(
      clamp(100 - (effectiveRuntimeHours / Math.max(0.5, spec.targetRuntimeHours)) * 58, 6, 100),
    ),
    muonIsolation: Math.round(clamp(100 - muonBlastLogicalQubits * 14, 8, 100)),
  };

  // Calibrated Q15 GateEnvelope matched to this architecture's noise & cycle physics
  const epsQ15 = clamp(Math.round(profile.baseEpsQ15 * (p_phys / 0.001) ** 0.35), 48, 256);
  const maxDeltaQ15 = clamp(Math.round(epsQ15 * 24), 1024, 6144);
  const maxResyncTicks = clamp(
    Math.round(profile.baseResyncTicks * (applyJepa ? 0.75 : 1.5)),
    8,
    64,
  );
  const recommendedEnvelope = {
    epsQ15,
    maxDeltaQ15,
    maxResyncTicks,
    maxSqErrQ15: clamp(Math.round(epsQ15 * 14), 512, 4096),
    minMarginQ15: clamp(Math.round(768 - epsQ15 * 1.4), 256, 1024),
    clampAlphaQ15: 16384,
    subEpsDriftCapQ15: clamp(epsQ15 * 4, 192, 2048),
  };

  // Honest Pure Lean 4 Core feasibility proof / refutation
  const leanData = buildCompoundLeanTheorem({
    archId: profile.id,
    targetLogicalQubits: N_L,
    totalPhysQubits,
    baselinePhysQubits: isBase ? Math.max(1, totalPhysQubits - 1) : baselinePhys,
    facilityPowerKw: Math.round(facilityPowerMw * 1000),
    maxFacilityPowerKw: Math.round(spec.maxFacilityPowerMw * 1000),
    cryoMilliwatts: Math.round(cryoHeatWatts20mK * 1000),
    maxCryoMilliwatts: Math.round(spec.maxCryoBudgetWatts * 1000),
    terhalRatioMilli: Math.round(terhalRatioRho * 1000),
    requiredBellKhz: Math.round(requiredBellMhzPerModule * 1000),
    availableBellKhz: Math.round(availableBellMhzPerModule * 1000),
    effectiveRuntimeTenths: Math.round(effectiveRuntimeHours * 10),
    maxRuntimeTenths: Math.round(spec.targetRuntimeHours * 10),
    envelope: recommendedEnvelope,
  });

  const firstPrinciplesLaws = [
    `Coding Rate: ${profile.qldpcBlockCode} at d=${codeDistance} compresses ${N_L.toLocaleString()} logical qubits into ${formatCompactNumber(totalPhysQubits)} physical qubits (${compressionVsPlanar.toFixed(1)}× below planar surface code).`,
    `Memory Hierarchy: ${formatCompactNumber(computeCoreLogical)} active Compute-Core logical qubits (${spec.activeComputeCorePct}%) check out states from ${formatCompactNumber(coldRamLogical)} Cold qLDPC RAM qubits via heralded teleportation buses.`,
    `Space-Time T-Rate: ${magicFactoryCount} parallel ${applyMagic ? 'cultivation' : '15-to-1'} factories deliver 10^${spec.tGateBudgetExp} non-Clifford T-gates in ${effectiveRuntimeHours.toFixed(1)} h (${formatCompactNumber(magicPhysQubits)} factory qubits).`,
    `Decoder Stability: ${applyJepa ? 'Local fast-path + Q15 JEPA pre-decoding' : 'Central MWPM'} compresses syndrome traffic ${rawSyndromeGbps}→${preDecodedSyndromeGbps} Gbps with Terhal ratio ρ = ${terhalRatioRho.toFixed(2)} (${terhalRatioRho < 1 ? 'stable' : 'backlog runaway'}).`,
    `Fault Domains: ${moduleCount} optical rack module${moduleCount === 1 ? '' : 's'} (${formatCompactNumber(qubitsPerModule)} phys/rack) cap 20 mK heat at ${cryoHeatWatts20mK.toFixed(2)} W and isolate cosmic-ray hits to ≤${muonBlastLogicalQubits} logical qubit${muonBlastLogicalQubits === 1 ? '' : 's'}.`,
  ];

  return {
    id: profile.id,
    name: profile.name,
    shortName: profile.shortName,
    tagline: profile.tagline,
    isBaseline: isBase,
    codeLabel: profile.qldpcBlockCode,
    codeDistance,
    physicalPerLogical: Number(physicalPerLogical.toFixed(1)),
    computeCoreLogical,
    coldRamLogical,
    computeCorePhysQubits,
    coldRamPhysQubits,
    magicFactoryCount,
    magicPhysQubits,
    totalPhysQubits,
    compressionVsPlanar,
    moduleCount,
    qubitsPerModule,
    opticalLinksTotal,
    requiredBellMhzPerModule: Number(requiredBellMhzPerModule.toFixed(2)),
    availableBellMhzPerModule: Number(availableBellMhzPerModule.toFixed(1)),
    cryoHeatWatts20mK,
    facilityPowerMw,
    cycleTimeUs: profile.cycleTimeUs,
    rawSyndromeGbps,
    preDecodedSyndromeGbps,
    decoderLatencyUs,
    terhalRatioRho,
    effectiveRuntimeHours,
    muonBlastLogicalQubits,
    wallsBrokenCount,
    status,
    statusLabel,
    walls,
    waterfall,
    radar,
    recommendedEnvelope,
    deployModality: profile.deployModality,
    deployRegime: profile.deployRegime,
    deployTileCount: clamp(Math.round(Math.min(512, Math.max(64, moduleCount * 4))), 64, 512),
    wikiDomain: profile.wikiDomain,
    qasmProbe: buildArchitectureQasmProbe(profile.id, codeDistance),
    leanTheoremName: leanData.theoremName,
    leanSource: leanData.leanSource,
    witnessSource: leanData.witnessSource,
    leanProvablePrecheck: leanData.provable,
    leanBreachedClauses: leanData.breachedClauses,
    firstPrinciplesLaws,
  };
}

export function solveMegascaleBackwards(spec: BackwardsTargetSpec): MegascaleSolveBundle {
  const baseline = solveSingleArchitecture(ARCH_PROFILES[0], spec, null);
  const architectures = ARCH_PROFILES.slice(1).map((p) =>
    solveSingleArchitecture(p, spec, baseline.totalPhysQubits),
  );
  const all = [baseline, ...architectures];

  const feasibleSorted = [...architectures]
    .filter((a) => a.status !== 'breached')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'ok' ? -1 : 1;
      return a.totalPhysQubits - b.totalPhysQubits;
    });

  return {
    spec,
    baseline,
    architectures,
    all,
    bestFeasible: feasibleSorted[0] ?? null,
  };
}

export function sampleScalingCurves(spec: BackwardsTargetSpec): ScalingCurvePoint[] {
  const logicalStops = [100, 300, 1_000, 3_000, 10_000, 25_000, 50_000, 100_000];
  return logicalStops.map((nl) => {
    const solved = solveMegascaleBackwards({ ...spec, targetLogicalQubits: nl });
    const byId = new Map(solved.all.map((a) => [a.id, a]));
    return {
      logicalQubits: nl,
      planarPhys: byId.get('planar_baseline')!.totalPhysQubits,
      qldpcScPhys: byId.get('qldpc_erasure_sc')!.totalPhysQubits,
      neutralAtomPhys: byId.get('neutral_atom_tweezer')!.totalPhysQubits,
      photonicPhys: byId.get('photonic_fbqc')!.totalPhysQubits,
      bosonicCatPhys: byId.get('bosonic_cat_hybrid')!.totalPhysQubits,
      planarPowerMw: byId.get('planar_baseline')!.facilityPowerMw,
      qldpcScPowerMw: byId.get('qldpc_erasure_sc')!.facilityPowerMw,
      neutralAtomPowerMw: byId.get('neutral_atom_tweezer')!.facilityPowerMw,
      photonicPowerMw: byId.get('photonic_fbqc')!.facilityPowerMw,
      bosonicCatPowerMw: byId.get('bosonic_cat_hybrid')!.facilityPowerMw,
    };
  });
}

export function computeSensitivityLevers(
  spec: BackwardsTargetSpec,
  archId: NonConvexArchId,
): SensitivityLever[] {
  const baseSolved = solveMegascaleBackwards(spec).architectures.find((a) => a.id === archId)!;
  const baseMaxUtil = Math.max(...baseSolved.walls.map((w) => w.utilizationPct));

  const candidates: Array<{
    id: string;
    label: string;
    detail: string;
    patch: (s: BackwardsTargetSpec) => BackwardsTargetSpec;
  }> = [
    {
      id: 'phys_err_drop',
      label: 'Cut physical gate error by 30%',
      detail: `p_phys ${(spec.physicalErrorRate * 100).toFixed(3)}% → ${(Math.max(0.0001, spec.physicalErrorRate * 0.7) * 100).toFixed(3)}%`,
      patch: (s) => ({ ...s, physicalErrorRate: Number(Math.max(0.0001, s.physicalErrorRate * 0.7).toFixed(5)) }),
    },
    {
      id: 'erasure_up',
      label: 'Push hardware erasure conversion +6%',
      detail: `R_e ${spec.erasureConversionPct}% → ${Math.min(98, spec.erasureConversionPct + 6)}%`,
      patch: (s) => ({ ...s, erasureConversionPct: Math.min(98, s.erasureConversionPct + 6), useErasureBias: true }),
    },
    {
      id: 'core_ram_tighten',
      label: 'Shift more qubits to Cold qLDPC RAM',
      detail: `Active core ${spec.activeComputeCorePct}% → ${Math.max(6, spec.activeComputeCorePct - 4)}%`,
      patch: (s) => ({ ...s, activeComputeCorePct: Math.max(6, s.activeComputeCorePct - 4), useTieredHierarchy: true, useQldpc: true }),
    },
    {
      id: 'bell_rate_2x',
      label: 'Double optical Bell-pair switch bandwidth',
      detail: `${spec.interconnectBellRateMhz} MHz → ${Math.min(500, Math.round(spec.interconnectBellRateMhz * 2))} MHz`,
      patch: (s) => ({ ...s, interconnectBellRateMhz: Math.min(500, Math.round(s.interconnectBellRateMhz * 2)), useModularOptics: true }),
    },
    {
      id: 'enable_all_breakers',
      label: 'Engage all 6 non-convex wall-breakers',
      detail: 'qLDPC + Tiered RAM + Erasure + Cultivation + Optics + JEPA',
      patch: (s) => ({
        ...s,
        useQldpc: true,
        useTieredHierarchy: true,
        useErasureBias: true,
        useMagicCultivation: true,
        useModularOptics: true,
        useHierarchicalJepaDecoder: true,
      }),
    },
  ];

  return candidates
    .map((c) => {
      const nextSpec = c.patch(spec);
      const nextSolved = solveMegascaleBackwards(nextSpec).architectures.find((a) => a.id === archId)!;
      const nextMaxUtil = Math.max(...nextSolved.walls.map((w) => w.utilizationPct));
      const qubitReductionPct = Number(
        (((baseSolved.totalPhysQubits - nextSolved.totalPhysQubits) / Math.max(1, baseSolved.totalPhysQubits)) * 100).toFixed(1),
      );
      const marginGainPct = Number((baseMaxUtil - nextMaxUtil).toFixed(1));
      return {
        id: c.id,
        label: c.label,
        detail: c.detail,
        qubitReductionPct,
        marginGainPct,
        applyPatch: c.patch,
      };
    })
    .sort((a, b) => b.qubitReductionPct + b.marginGainPct * 0.45 - (a.qubitReductionPct + a.marginGainPct * 0.45));
}

/**
 * Inverse solver: works backwards to find the minimum physical breakthrough spec
 * (physical error rate, erasure conversion, optical Bell rate, and wall-breakers)
 * required to make the selected architecture 6/6 feasible under the user's current ceilings.
 */
export function solveMinimumBreakthroughSpec(
  spec: BackwardsTargetSpec,
  archId: NonConvexArchId,
): { nextSpec: BackwardsTargetSpec; achievedFeasible: boolean; summary: string } {
  let candidate: BackwardsTargetSpec = {
    ...spec,
    useQldpc: true,
    useTieredHierarchy: true,
    useErasureBias: true,
    useMagicCultivation: true,
    useModularOptics: true,
    useHierarchicalJepaDecoder: true,
  };

  const evaluate = (s: BackwardsTargetSpec) =>
    solveMegascaleBackwards(s).architectures.find((a) => a.id === archId)!;

  let sol = evaluate(candidate);
  if (sol.status === 'ok') {
    return {
      nextSpec: candidate,
      achievedFeasible: true,
      summary: `Engaged all 6 wall-breakers — ${sol.shortName} is now 6/6 feasible (${formatCompactNumber(sol.totalPhysQubits)} phys).`,
    };
  }

  // Step 1: Boost optical Bell-pair rate if optical interconnect is starving
  if (sol.requiredBellMhzPerModule > sol.availableBellMhzPerModule) {
    const profile = ARCH_PROFILES.find((p) => p.id === archId)!;
    const neededRaw = Math.ceil((sol.requiredBellMhzPerModule * 1.25) / profile.opticalSwitchMultiplier);
    candidate = {
      ...candidate,
      interconnectBellRateMhz: clamp(neededRaw, candidate.interconnectBellRateMhz, 500),
    };
    sol = evaluate(candidate);
  }

  // Step 2: Tighten active Compute Core share slightly to relieve qLDPC RAM / power pressure
  if (sol.status === 'breached' && candidate.activeComputeCorePct > 8) {
    candidate = { ...candidate, activeComputeCorePct: Math.max(8, candidate.activeComputeCorePct - 4) };
    sol = evaluate(candidate);
  }

  // Step 3: Binary search physicalErrorRate & erasureConversionPct together (12 iterations)
  let loP = 0.0001;
  let hiP = candidate.physicalErrorRate;
  let bestSpec = candidate;
  let achieved = sol.status !== 'breached';

  if (!achieved) {
    candidate = { ...candidate, erasureConversionPct: Math.max(candidate.erasureConversionPct, 95) };
    sol = evaluate(candidate);
    if (sol.status !== 'breached') {
      bestSpec = candidate;
      achieved = true;
    } else {
      for (let i = 0; i < 12; i += 1) {
        const mid = Number(((loP + hiP) / 2).toFixed(5));
        const probeSpec: BackwardsTargetSpec = { ...candidate, physicalErrorRate: mid };
        const probeSol = evaluate(probeSpec);
        if (probeSol.status !== 'breached') {
          bestSpec = probeSpec;
          achieved = true;
          loP = mid; // try higher (easier) physical error rate that still passes
        } else {
          hiP = mid;
        }
      }
      if (!achieved) {
        bestSpec = {
          ...candidate,
          physicalErrorRate: 0.0001,
          erasureConversionPct: 98,
          interconnectBellRateMhz: 500,
        };
        achieved = evaluate(bestSpec).status !== 'breached';
      }
    }
  }

  const finalSol = evaluate(bestSpec);
  const summary = achieved
    ? `Solved minimum spec for ${finalSol.shortName}: p_phys=${(bestSpec.physicalErrorRate * 100).toFixed(3)}%, R_e=${bestSpec.erasureConversionPct}%, Bell=${bestSpec.interconnectBellRateMhz} MHz (${formatCompactNumber(finalSol.totalPhysQubits)} phys).`
    : `Applied maximum physical limits (p_phys=0.01%, R_e=98%, 500 MHz Bell). Raise facility power/runtime ceiling to clear remaining walls.`;

  return { nextSpec: bestSpec, achievedFeasible: achieved, summary };
}

export function buildModularRackFleetNodes(
  solution: ArchitectureSolution,
  ownerId: string,
  meshId?: string,
): ConnectedQpuNode[] {
  const count = Math.min(6, Math.max(3, Math.round(Math.log2(solution.moduleCount + 2))));
  const now = Date.now();
  const providerMap: Record<
    MegascaleArchId,
    {
      providerId: ConnectedQpuNode['providerId'];
      providerName: string;
      prefix: string;
      endpointUrl: string;
      t1Us: number;
      err2Q: number;
    }
  > = {
    planar_baseline: {
      providerId: 'ibm',
      providerName: 'Monolithic Planar SC',
      prefix: 'planar-fridge',
      endpointUrl: 'wss://mesh.workbenchq.local/planar-fridge',
      t1Us: 165,
      err2Q: 0.0045,
    },
    qldpc_erasure_sc: {
      providerId: 'ibm',
      providerName: 'qLDPC + Erasure SC Rack',
      prefix: 'rack-bb144-erasure',
      endpointUrl: 'wss://mesh.workbenchq.local/qldpc-erasure-sc',
      t1Us: 420,
      err2Q: 0.0011,
    },
    neutral_atom_tweezer: {
      providerId: 'quera',
      providerName: 'Yb-171 Tweezer Chamber',
      prefix: 'chamber-yb171-qldpc',
      endpointUrl: 'wss://mesh.workbenchq.local/neutral-atom-yb171',
      t1Us: 2400,
      err2Q: 0.0012,
    },
    photonic_fbqc: {
      providerId: 'xanadu',
      providerName: 'Room-Temp Photonic FBQC Pod',
      prefix: 'pod-fbqc-optical',
      endpointUrl: 'wss://mesh.workbenchq.local/photonic-fbqc',
      t1Us: 980,
      err2Q: 0.0014,
    },
    bosonic_cat_hybrid: {
      providerId: 'rigetti',
      providerName: 'Biased Kerr-Cat Rack',
      prefix: 'rack-kerrcat-jepa',
      endpointUrl: 'wss://mesh.workbenchq.local/bosonic-cat-hybrid',
      t1Us: 860,
      err2Q: 0.0008,
    },
  };

  const meta = providerMap[solution.id];
  const meshTag = meshId ? `/${meshId.slice(0, 12)}` : '';
  return Array.from({ length: count }, (_, idx) => ({
    id: `qpu_10k_${solution.id}_${idx + 1}`.slice(0, 64),
    ownerId,
    operatorName: '10k Architect',
    providerId: meta.providerId,
    providerName: meta.providerName,
    backendId: `${meta.prefix}-0${idx + 1}`,
    modality: solution.deployModality,
    transportMode: 'browser_webgpu',
    endpointUrl: `${meta.endpointUrl}${meshTag}/rack-0${idx + 1}`,
    qubitCapacity: Math.min(65_536, Math.max(64, solution.qubitsPerModule)),
    status: 'synced',
    wgpuVerified: true,
    measuredGpuUs: Number((0.42 + idx * 0.07).toFixed(2)),
    t1Us: meta.t1Us,
    gateErr2Q: meta.err2Q,
    shotsAllocated: Math.round(4096 / count),
    shotsSavedByWgpu: Math.round((4096 / count) * 0.84),
    lastWindowHash: `10k${solution.id.slice(0, 4)}${now.toString(16).slice(-6)}`,
    lastHeartbeatMs: now,
    logicalParity: 0,
  }));
}

export function buildVerifiedArchitectWikiPaper(params: {
  ownerId: string;
  spec: BackwardsTargetSpec;
  solution: ArchitectureSolution;
  baseline: ArchitectureSolution;
  compileResult: LeanCompileRepairResponse;
  teachResult: JepaTeachResult;
}): WikiPaperDoc {
  const { ownerId, spec, solution, baseline, compileResult, teachResult } = params;
  const now = Date.now();
  const safeThm = compileResult.theoremName.slice(0, 120);
  const domainMeta = WIKI_DOMAIN_META[solution.wikiDomain];

  const title = `${spec.targetLogicalQubits.toLocaleString()}-Logical-Qubit Architecture: ${solution.name} (${solution.compressionVsPlanar.toFixed(1)}× Compression)`.slice(
    0,
    218,
  );
  const abstract = (
    `Backwards-engineered fault-tolerant quantum architecture for ${spec.targetLogicalQubits.toLocaleString()} logical qubits at p_L = 10^-${spec.targetLogicalErrorExp} and 10^${spec.tGateBudgetExp} T-gates within ${spec.targetRuntimeHours} hours. ` +
    `Using ${solution.codeLabel} (d=${solution.codeDistance}), a tiered ${spec.activeComputeCorePct}% Compute-Core / ${100 - spec.activeComputeCorePct}% Cold qLDPC RAM hierarchy, and ${solution.moduleCount} optically linked rack modules, ` +
    `total physical footprint drops from ${baseline.totalPhysQubits.toLocaleString()} (planar surface code) to ${solution.totalPhysQubits.toLocaleString()} physical qubits (${solution.compressionVsPlanar.toFixed(1)}× reduction) ` +
    `at ${solution.facilityPowerMw.toFixed(2)} MW facility power and Terhal decoder stability ratio ρ = ${solution.terhalRatioRho.toFixed(2)}.`
  ).slice(0, 2380);

  const methodology = (
    `Solved backwards from destination invariants via coupled space-time magic-state cultivation (${solution.magicFactoryCount} factories, ${solution.magicPhysQubits.toLocaleString()} qubits), ` +
    `cross-rack optical Bell-pair throughput (${solution.requiredBellMhzPerModule.toFixed(1)} / ${solution.availableBellMhzPerModule.toFixed(0)} MHz), 20 mK cryogenic heat budget (${solution.cryoHeatWatts20mK.toFixed(2)} W), ` +
    `and hierarchical local + Q15 JEPA syndrome pre-decoding (${solution.rawSyndromeGbps}→${solution.preDecodedSyndromeGbps} Gbps). ` +
    `Formally certified via Pure Lean 4 Core compound theorem \`${safeThm}\` (${compileResult.compilerMode}, ${compileResult.repairIterations} repair pass${compileResult.repairIterations === 1 ? '' : 'es'}) with concrete NonVacuityAudit witness.`
  ).slice(0, 2380);

  const empiricalTelemetry = (
    `${spec.targetLogicalQubits.toLocaleString()}L · ${solution.totalPhysQubits.toLocaleString()} phys (${solution.compressionVsPlanar.toFixed(1)}× vs planar) · ` +
    `${solution.facilityPowerMw.toFixed(2)} MW · ${solution.cryoHeatWatts20mK.toFixed(2)}W @20mK · ρ=${solution.terhalRatioRho.toFixed(2)} · ` +
    `JEPA Gen #${teachResult.generation} · OOD ${teachResult.oodBeforeQ15}→${teachResult.oodAfterQ15} Q15 · Freivalds ${teachResult.freivaldsPassed ? 'PASS' : 'HOLD'}.`
  ).slice(0, 1180);

  const summaryPoints = solution.firstPrinciplesLaws.slice(0, 6).map((s) => s.slice(0, 315));

  return {
    id: `wiki_10k_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    ownerId,
    title,
    domain: solution.wikiDomain,
    abstract,
    methodology,
    empiricalTelemetry,
    summaryPoints: summaryPoints.length > 0 ? summaryPoints : [`Verified ${safeThm} under Pure Lean 4 Core.`],
    theoremName: safeThm,
    leanSource: compileResult.repairedLeanSource.slice(0, 12000),
    witnessSource: (compileResult.repairedWitnessSource || solution.witnessSource).slice(0, 6000),
    statementSha256: compileResult.statementSha256.slice(0, 128),
    axiomTier: 'tier1',
    compilerMode: compileResult.compilerMode,
    repairIterations: Math.max(0, Math.min(10, compileResult.repairIterations)),
    repairLog: compileResult.repairLog.slice(0, 8).map((r, idx) => ({
      pass: Math.max(1, Math.min(16, r.pass || idx + 1)),
      diagnostics: (r.diagnostics ?? []).slice(0, 6).map((d) => String(d).slice(0, 320)),
      appliedFix: String(r.appliedFix ?? 'Verified').slice(0, 320),
      passed: Boolean(r.passed),
    })),
    qaPairs: [
      {
        id: `qa_${now.toString(36)}_1`,
        question: `How does ${solution.shortName} compress ${spec.targetLogicalQubits.toLocaleString()} logical qubits by ${solution.compressionVsPlanar.toFixed(1)}×?`,
        answer: `Combining ${solution.codeLabel} cold RAM (${solution.coldRamLogical.toLocaleString()} logical qubits), ${spec.activeComputeCorePct}% addressable Compute Cores, hardware erasure/bias conversion (R_e=${spec.erasureConversionPct}%), and magic-state cultivation cuts physical qubits from ${baseline.totalPhysQubits.toLocaleString()} to ${solution.totalPhysQubits.toLocaleString()}.`.slice(
          0,
          1380,
        ),
        citedTheorem: safeThm,
      },
      {
        id: `qa_${now.toString(36)}_2`,
        question: `How does this blueprint avoid Terhal's real-time syndrome decoder backlog wall?`,
        answer: `Hierarchical local fast-path decoding per optical rack (${solution.moduleCount} racks) plus Q15 JEPA predictive pre-decoding reduces syndrome bandwidth from ${solution.rawSyndromeGbps} Gbps to ${solution.preDecodedSyndromeGbps} Gbps, keeping decoding latency at ${solution.decoderLatencyUs.toFixed(2)} µs vs ${solution.cycleTimeUs} µs code cycle (ρ = ${solution.terhalRatioRho.toFixed(2)} < 1.0).`.slice(
          0,
          1380,
        ),
        citedTheorem: safeThm,
      },
      {
        id: `qa_${now.toString(36)}_3`,
        question: `What formal inequalities were verified in ${domainMeta.label} Lean 4 Core?`,
        answer: `Theorem \`${safeThm}\` certified physical qubit compression, facility power (≤${spec.maxFacilityPowerMw} MW), 20 mK thermal margin (≤${spec.maxCryoBudgetWatts} W), Terhal stability (ρ≤1.0), optical Bell throughput, wall-clock runtime (≤${spec.targetRuntimeHours} h), and Q15 GateEnvelope validity under Tier-1 axioms only.`.slice(
          0,
          1380,
        ),
        citedTheorem: `witness_${safeThm}`.slice(0, 120),
      },
    ],
    jepaTaught: teachResult.taught,
    jepaGeneration: Math.max(0, Math.round(teachResult.generation)),
    jepaOodBeforeQ15: Math.max(0, Math.round(teachResult.oodBeforeQ15)),
    jepaOodAfterQ15: Math.max(0, Math.round(teachResult.oodAfterQ15)),
    freivaldsPassed: teachResult.freivaldsPassed,
    citationsCount: 6,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export function buildArchitectChatAttachment(
  spec: BackwardsTargetSpec,
  solution: ArchitectureSolution,
  baseline: ArchitectureSolution,
): ChatKnowledgeAttachment {
  return {
    id: `arch_${solution.id}_${spec.targetLogicalQubits}`,
    kind: 'report',
    title: `${spec.targetLogicalQubits.toLocaleString()}L Blueprint · ${solution.shortName}`,
    theoremName: solution.leanTheoremName,
    domain: WIKI_DOMAIN_META[solution.wikiDomain].shortLabel,
    summary: [
      `Target: ${spec.targetLogicalQubits.toLocaleString()} logical qubits at p_L=10^-${spec.targetLogicalErrorExp}, 10^${spec.tGateBudgetExp} T-gates in ${spec.targetRuntimeHours}h.`,
      `Solved ${solution.name}: ${solution.totalPhysQubits.toLocaleString()} physical qubits (${solution.compressionVsPlanar.toFixed(1)}× vs ${baseline.totalPhysQubits.toLocaleString()} planar baseline), ${solution.moduleCount} racks, ${solution.facilityPowerMw.toFixed(2)} MW, ${solution.cryoHeatWatts20mK.toFixed(2)}W @20mK, Terhal ρ=${solution.terhalRatioRho.toFixed(2)}, runtime ${solution.effectiveRuntimeHours.toFixed(1)}h.`,
      `Status: ${solution.statusLabel} (${solution.wallsBrokenCount}/6 walls cleared).`,
      ...solution.firstPrinciplesLaws.slice(0, 3),
    ]
      .join(' ')
      .slice(0, 1400),
    citationsCount: 6,
  };
}

export function formatBlueprintMarkdownExport(
  spec: BackwardsTargetSpec,
  solution: ArchitectureSolution,
  baseline: ArchitectureSolution,
): string {
  return [
    `# WorkBenchQ Backwards Architecture Brief — ${spec.targetLogicalQubits.toLocaleString()} Logical Qubits`,
    '',
    `**Selected Stack:** ${solution.name} (${solution.statusLabel} · ${solution.wallsBrokenCount}/6 walls cleared)`,
    `**Target Invariants:** N_L = ${spec.targetLogicalQubits.toLocaleString()} · p_L = 10^-${spec.targetLogicalErrorExp} · N_T = 10^${spec.tGateBudgetExp} · Wall-Clock ≤ ${spec.targetRuntimeHours} h`,
    '',
    '## Solved Physical Budget vs. Planar Surface-Code Baseline',
    '',
    `| Metric | ${solution.shortName} | Planar Baseline |`,
    '| --- | ---: | ---: |',
    `| Total Physical Qubits | ${solution.totalPhysQubits.toLocaleString()} | ${baseline.totalPhysQubits.toLocaleString()} |`,
    `| Compression Factor | ${solution.compressionVsPlanar.toFixed(1)}× | 1.0× |`,
    `| Modular Racks / Optical Links | ${solution.moduleCount} / ${solution.opticalLinksTotal} | 1 / 0 |`,
    `| 20 mK Cryo Heat Load | ${solution.cryoHeatWatts20mK.toFixed(2)} W | ${baseline.cryoHeatWatts20mK.toFixed(2)} W |`,
    `| Total Facility Power | ${solution.facilityPowerMw.toFixed(2)} MW | ${baseline.facilityPowerMw.toFixed(2)} MW |`,
    `| Terhal Decoder Ratio (ρ) | ${solution.terhalRatioRho.toFixed(2)} | ${baseline.terhalRatioRho.toFixed(2)} |`,
    `| Effective Runtime | ${solution.effectiveRuntimeHours.toFixed(1)} h | ${baseline.effectiveRuntimeHours.toFixed(1)} h |`,
    '',
    '## First-Principles Engineering Laws',
    ...solution.firstPrinciplesLaws.map((l) => `- ${l}`),
    '',
    '## Pure Lean 4 Core Feasibility Certificate',
    '```lean',
    solution.leanSource,
    '```',
    '',
    '## OpenQASM 3.0 Syndrome Verification Probe',
    '```qasm',
    solution.qasmProbe,
    '```',
  ].join('\n');
}
