/**
 * Universal Hilbert-Space JEPA Controller & Zeptoverse 3-Bit Free-Will Vault.
 *
 * Predicts the entire workspace—including every active quantum mesh node,
 * cross-QPU entanglement cut, logical circuit observable, and all 12 studio
 * modules—embedded in a partitioned fixed-point Q15 complex Hilbert manifold
 * (Re, Im).
 *
 * Strict Free-Will-Only Contract:
 *  - Expected channels (|actual - pred| <= epsQ15 and cumulative stealth drift
 *    within subEpsDriftCapQ15) emit 0 wire bytes, 0 disk bytes, and 0 actions.
 *  - Only unexpected "free-will" deviations (codes 1..7) are bit-packed into
 *    Zeptoverse 3-Bit Free-Will Save Frames, persisted to the 3-bit vault,
 *    optionally sealed via Groth16 ZK receipts (64-transition windows), and
 *    routed into cross-app autopilot command chains.
 *  - Full autopilot is guarded by an atomic Kill-Switch (halting JEPA chains,
 *    module evolution, and Agent Army campaigns together) and a reversible
 *    Undo Trail.
 */
import type { NavTab, StudioModuleId, WireTransition } from '../types/workbench.ts';
import {
  addQ15,
  applyResidual3,
  clampQ15,
  clampStepQ15,
  decodeResidual3,
  encodeResidual3,
  mixU32,
  mulQ15,
  Q15_MAX,
  Q15_MIN,
  quantizeQ15,
  RESIDUAL3_SILENT,
} from './q15.ts';
import { ZEPTO_WINDOW } from './zeptoWire.ts';

export const ZEPTO_VAULT_STORAGE_KEY = 'wb_zepto_freewill_vault_v1';
export const ZEPTO_MAX_VAULT_FRAMES = 48;
export const ZEPTO_MAX_UNDO_ENTRIES = 32;
export const ZEPTO_MAX_RECENT_EVENTS = 36;

export type HilbertChannelKind = 'mesh_node' | 'entanglement_cut' | 'circuit' | 'studio';

export interface HilbertChannelInput {
  id: string;
  kind: HilbertChannelKind;
  label: string;
  reQ15: number;
  imQ15: number;
}

export interface HilbertChannelState {
  index: number;
  id: string;
  kind: HilbertChannelKind;
  label: string;
  actualReQ15: number;
  actualImQ15: number;
  predReQ15: number;
  predImQ15: number;
  rhythmOffsetReQ15: number;
  rhythmOffsetImQ15: number;
  residualReQ15: number;
  residualImQ15: number;
  codeRe: number;
  codeIm: number;
  stealthAccumReQ15: number;
  stealthAccumImQ15: number;
  silent: boolean;
  surpriseEnvelopeUnits: number;
}

/**
 * Pure Zeptoverse 3-bit packed free-will save frame.
 * Every stored entry has code in 1..7 (silent code 0 is never emitted or saved).
 */
export interface ZeptoFreeWillSaveFrame {
  id: string;
  seq: number;
  tick: number;
  savedAtMs: number;
  epsQ15: number;
  maxDeltaQ15: number;
  totalComponents: number;
  /** Sparse component indices (channelIndex * 2 + (0 for Re, 1 for Im)). */
  sparseIdx: number[];
  /** Base64 of bit-packed 3-bit codes (exact ceil(count * 3 / 8) bytes). */
  packedCodesB64: string;
  /** Number of 3-bit codes stored in packedCodesB64 (always > 0). */
  emittedCount: number;
  silentCount: number;
  zeptoWireBytes: number;
  denseBaselineBytes: number;
  compressionSavedPct: number;
  hilbertFidelityPct: number;
  digestHex: string;
  causalTag: string;
  zkStatus: 'unsealed' | 'proving' | 'verified' | 'rejected' | 'unavailable';
  zkNote?: string;
  zkLatencyMs?: number;
}

export interface FreeWillGateEvent {
  id: string;
  tick: number;
  atMs: number;
  channelId: string;
  channelLabel: string;
  kind: HilbertChannelKind;
  component: 'Re' | 'Im';
  predQ15: number;
  actualQ15: number;
  residualQ15: number;
  code3: number;
  wireBits: number;
  actionTriggered: string | null;
}

export type UniversalCommandId =
  | 'nav_tab'
  | 'select_google_willow_fleet'
  | 'deploy_google_willow_mesh'
  | 'filter_vendor_google'
  | 'open_list_qpu_form'
  | 'stabilize_hilbert_mesh'
  | 'inject_freewill_anomaly'
  | 'set_mesh_decoder_jepa'
  | 'calibrate_mesh_drift'
  | 'dispatch_mesh_run'
  | 'open_qpu_wizard'
  | 'open_mesh_sync'
  | 'set_envelope'
  | 'select_preset'
  | 'toggle_sim_play'
  | 'step_sim_once'
  | 'toggle_view_3d'
  | 'run_stress_audit'
  | 'open_formal_proofs'
  | 'enqueue_agent_proof'
  | 'pause_agent_army'
  | 'evolve_active_module'
  | 'seal_zepto_checkpoint'
  | 'seal_groth16_receipt'
  | 'toggle_rhythm_silencing'
  | 'auto_configure_mesh'
  | 'export_willow_batch_qasm'
  | 'certify_200k_lean_audit'
  | 'stitch_4d_hilbert_lattice'
  | 'run_jepa_mpc_plan'
  | 'run_closed_loop_self_heal'
  | 'dispatch_server_agent_mission'
  | 'attack_lean_assumptions'
  | 'bridge_stitched_to_mesh_and_batch'
  | 'sync_jepa_memory_cloud';

export interface UniversalCommandStep {
  id: string;
  command: UniversalCommandId;
  label: string;
  detail: string;
  targetTab?: NavTab;
  params?: Record<string, unknown>;
}

export interface CommandChainRecipe {
  id: string;
  title: string;
  summary: string;
  steps: UniversalCommandStep[];
}

export interface JepaUndoEntry {
  id: string;
  atMs: number;
  source: 'autopilot' | 'chain' | 'chat' | 'manual';
  label: string;
  detail: string;
  zeptoFrameId: string | null;
  stepCount: number;
  reverted: boolean;
}

export interface JepaCommandCatalogItem {
  id: string;
  command: UniversalCommandId;
  label: string;
  detail: string;
  category: 'Navigation' | 'Google Willow & Hardware' | 'Hilbert Mesh & 3-Bit' | 'Compiler & Proofs';
  targetTab?: NavTab;
  params?: Record<string, unknown>;
}

export interface HilbertJepaSnapshot {
  tick: number;
  autopilotEnabled: boolean;
  killSwitchEngaged: boolean;
  strictFreeWillOnly: true;
  rhythmSilencingEnabled: boolean;
  epsQ15: number;
  maxDeltaQ15: number;
  subEpsDriftCapQ15: number;
  hilbertFidelityPct: number;
  meanPhaseDriftDeg: number;
  activeChannelCount: number;
  channels: HilbertChannelState[];
  totalSilentComponents: number;
  totalEmittedComponents: number;
  totalSilentTicksSkipped: number;
  totalZeptoBytesSaved: number;
  totalZeptoBytesEmitted: number;
  bandwidthSavedPct: number;
  vaultFrames: ZeptoFreeWillSaveFrame[];
  recentEvents: FreeWillGateEvent[];
  pendingZkTransitionsCount: number;
  lastZkReceiptStatus: 'idle' | 'proving' | 'verified' | 'rejected' | 'unavailable';
  lastZkReceiptNote: string | null;
  undoTrail: JepaUndoEntry[];
  activeChainStatus: {
    running: boolean;
    title: string;
    completedSteps: number;
    totalSteps: number;
    currentStepLabel: string;
  } | null;
  lastAutopilotNote: string | null;
  lastEvaluatedAtMs: number;
}

/** Bit-pack an array of 3-bit codes (1..7) into compact bytes (exact ceil(n*3/8) bytes). */
export function packZepto3BitCodes(codes: readonly number[]): Uint8Array {
  const totalBits = codes.length * 3;
  const out = new Uint8Array(Math.ceil(totalBits / 8));
  let bitPos = 0;
  for (let i = 0; i < codes.length; i++) {
    const code = clampQ15(codes[i], 0, 7) & 0x7;
    for (let b = 0; b < 3; b++) {
      if ((code & (1 << b)) !== 0) {
        const byteIdx = Math.floor(bitPos / 8);
        const bitOffset = bitPos % 8;
        out[byteIdx] |= 1 << bitOffset;
      }
      bitPos += 1;
    }
  }
  return out;
}

/** Unpack `count` 3-bit codes from compact packed bytes. */
export function unpackZepto3BitCodes(bytes: Uint8Array, count: number): number[] {
  const out = new Array<number>(count);
  let bitPos = 0;
  for (let i = 0; i < count; i++) {
    let code = 0;
    for (let b = 0; b < 3; b++) {
      const byteIdx = Math.floor(bitPos / 8);
      const bitOffset = bitPos % 8;
      if (byteIdx < bytes.length && (bytes[byteIdx] & (1 << bitOffset)) !== 0) {
        code |= 1 << b;
      }
      bitPos += 1;
    }
    out[i] = code;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Exact Zeptoverse 3-bit wire byte footprint: 16 bits sparse index + 3 bits code per unexpected entry. */
export function zeptoFrameWireBytes(emittedCount: number): number {
  if (emittedCount <= 0) return 0;
  return Math.ceil((emittedCount * (16 + 3)) / 8);
}

/** Reconstructs receiver-side Q15 components deterministically from a Zeptoverse 3-bit save frame. */
export function applyZeptoSaveFrameToVector(
  predictedQ15: readonly number[],
  frame: Pick<ZeptoFreeWillSaveFrame, 'sparseIdx' | 'packedCodesB64' | 'emittedCount' | 'maxDeltaQ15'>,
): number[] {
  const next = predictedQ15.map((v) => clampQ15(v));
  if (frame.emittedCount <= 0) return next;
  const codes = unpackZepto3BitCodes(base64ToBytes(frame.packedCodesB64), frame.emittedCount);
  const n = Math.min(frame.sparseIdx.length, codes.length);
  for (let k = 0; k < n; k++) {
    const idx = frame.sparseIdx[k];
    const code = codes[k];
    if (idx >= 0 && idx < next.length && code !== RESIDUAL3_SILENT) {
      next[idx] = applyResidual3(next[idx], code, frame.maxDeltaQ15);
    }
  }
  return next;
}

/**
 * Computes fixed-point Q15 Hilbert overlap fidelity |<psi_pred | psi_actual>|^2 / (||pred||^2 ||actual||^2)
 * expressed cleanly in [0, 100]%.
 */
export function computeHilbertOverlapFidelityPct(
  channels: ReadonlyArray<{
    actualReQ15: number;
    actualImQ15: number;
    predReQ15: number;
    predImQ15: number;
  }>,
): number {
  if (channels.length === 0) return 100;
  let innerRe = 0;
  let innerIm = 0;
  let normPredSq = 0;
  let normActualSq = 0;
  for (let i = 0; i < channels.length; i++) {
    const c = channels[i];
    const pr = c.predReQ15 / 32768;
    const pi = c.predImQ15 / 32768;
    const ar = c.actualReQ15 / 32768;
    const ai = c.actualImQ15 / 32768;
    // <psi_pred | psi_actual> = sum (pr - i*pi)(ar + i*ai)
    innerRe += pr * ar + pi * ai;
    innerIm += pr * ai - pi * ar;
    normPredSq += pr * pr + pi * pi;
    normActualSq += ar * ar + ai * ai;
  }
  const denom = normPredSq * normActualSq;
  if (denom < 1e-9) {
    return normPredSq < 1e-9 && normActualSq < 1e-9 ? 100 : 88;
  }
  const overlapSq = Math.max(0, Math.min(1, (innerRe * innerRe + innerIm * innerIm) / denom));
  return Number((overlapSq * 100).toFixed(2));
}

export const UNIVERSAL_COMMAND_CATALOG: JepaCommandCatalogItem[] = [
  {
    id: 'cmd_willow_fleet',
    command: 'select_google_willow_fleet',
    label: 'Select Google Willow 105Q + 72Q Fleet',
    detail: 'Isolate & select Google Willow below-threshold QEC chips',
    category: 'Google Willow & Hardware',
    targetTab: 'qpus',
  },
  {
    id: 'cmd_deploy_willow_mesh',
    command: 'deploy_google_willow_mesh',
    label: 'Deploy Google Willow Cluster to Mesh',
    detail: 'Launch Willow 105Q + 72Q into Multi-QPU Mesh Supercomputer',
    category: 'Google Willow & Hardware',
    targetTab: 'mesh',
  },
  {
    id: 'cmd_filter_google',
    command: 'filter_vendor_google',
    label: 'Show All 8 Google Quantum AI Chips',
    detail: 'Willow 105Q/72Q, Sycamore 70Q/53Q, Bristlecone & Milestones',
    category: 'Google Willow & Hardware',
    targetTab: 'qpus',
  },
  {
    id: 'cmd_list_qpu',
    command: 'open_list_qpu_form',
    label: 'List Your QPU (Company Onboarding Form)',
    detail: 'Submit a quantum processor & email WorkBenchQ',
    category: 'Google Willow & Hardware',
    targetTab: 'qpus',
  },
  {
    id: 'cmd_hilbert_stabilize',
    command: 'stabilize_hilbert_mesh',
    label: 'Stabilize Hilbert-Space Quantum Mesh',
    detail: 'Switch decoder to JEPA, heal syndromes & tighten ε envelope',
    category: 'Hilbert Mesh & 3-Bit',
    targetTab: 'mesh',
  },
  {
    id: 'cmd_inject_freewill',
    command: 'inject_freewill_anomaly',
    label: 'Inject Unexpected Free-Will Move',
    detail: 'Test 3-bit Zeptoverse gate & autonomous Hilbert recovery',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_seal_zepto',
    command: 'seal_zepto_checkpoint',
    label: 'Save Zeptoverse 3-Bit Checkpoint',
    detail: 'Persist sparse 3-bit free-will frame (0 bits for predicted)',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_seal_zk',
    command: 'seal_groth16_receipt',
    label: 'Seal Groth16 ZK Free-Will Receipt',
    detail: 'Prove 64-lane 3-bit window via /api/zepto/prove',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_rhythm_silence',
    command: 'toggle_rhythm_silencing',
    label: 'Toggle Rhythm-Prior Drift Silencing',
    detail: 'Predict & zero-wire repeating thermal/crosstalk cycles',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_calibrate_mesh',
    command: 'calibrate_mesh_drift',
    label: 'Recalibrate Quantum Mesh Q15 Thresholds',
    detail: 'Measure live node drift & optimize error envelope',
    category: 'Hilbert Mesh & 3-Bit',
    targetTab: 'mesh',
  },
  {
    id: 'cmd_dispatch_mesh',
    command: 'dispatch_mesh_run',
    label: 'Dispatch Distributed Multi-QPU Run',
    detail: 'Run synchronized circuit across connected mesh nodes',
    category: 'Hilbert Mesh & 3-Bit',
    targetTab: 'mesh',
  },
  {
    id: 'cmd_compile_surface',
    command: 'select_preset',
    label: 'Load Surface Code QEC Circuit',
    detail: 'Open Compiler with fault-tolerant stabilizer preset',
    category: 'Compiler & Proofs',
    targetTab: 'compiler',
    params: { presetId: 'surface_qec_d3' },
  },
  {
    id: 'cmd_compile_ghz',
    command: 'select_preset',
    label: 'Load GHZ Entanglement Circuit',
    detail: 'Open Compiler with multi-qubit Bell/GHZ benchmark',
    category: 'Compiler & Proofs',
    targetTab: 'compiler',
    params: { presetId: 'ghz_5q' },
  },
  {
    id: 'cmd_stress_audit',
    command: 'run_stress_audit',
    label: 'Run Lean 4 Audit & 200k Stress Suite',
    detail: 'Verify IBP bounds & 64-round Freivalds parity',
    category: 'Compiler & Proofs',
    targetTab: 'audit',
  },
  {
    id: 'cmd_formal_proofs',
    command: 'open_formal_proofs',
    label: 'Open Lean 4 Formal Proof Graph',
    detail: 'Inspect Q15 theorems & zero-sorry axiom surface',
    category: 'Compiler & Proofs',
    targetTab: 'audit',
  },
  {
    id: 'cmd_agent_proof',
    command: 'enqueue_agent_proof',
    label: 'Enqueue Agent Army Formal Proof Mission',
    detail: 'Dispatch autonomous Lean 4 verification on weakest domain',
    category: 'Compiler & Proofs',
    targetTab: 'overview',
  },
  {
    id: 'cmd_evolve_mod',
    command: 'evolve_active_module',
    label: 'Evolve Active Studio Module',
    detail: 'Run Q15 JEPA policy adaptation on current tab',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_willow_batch_qasm',
    command: 'export_willow_batch_qasm',
    label: 'Willow QEC → Batch QIR & Quil Queue',
    detail: 'Export 105Q+72Q OpenQASM 3.0 scripts & open Compiler Batch Queue',
    category: 'Compiler & Proofs',
    targetTab: 'compiler',
  },
  {
    id: 'cmd_certify_200k_lean',
    command: 'certify_200k_lean_audit',
    label: 'Certify 200k Q15 Drift & Lean 4 Proof',
    detail: 'Run server-verified 200k heavy-tail audit & 8/8 NonVacuity witnesses',
    category: 'Compiler & Proofs',
    targetTab: 'audit',
  },
  {
    id: 'cmd_stitch_4d_hilbert',
    command: 'stitch_4d_hilbert_lattice',
    label: 'Stitch 4D Hilbert Lattice & Open Viewport',
    detail: 'Compute Schmidt entanglement cuts via /api/lattice/stitch',
    category: 'Hilbert Mesh & 3-Bit',
    targetTab: 'viewport',
  },
  {
    id: 'cmd_jepa_mpc_plan',
    command: 'run_jepa_mpc_plan',
    label: 'Run 8×8 Q15 JEPA MPC Rollout Planner',
    detail: 'Evaluate 6 horizon-6 interventions via /api/jepa/plan',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_closed_loop_heal',
    command: 'run_closed_loop_self_heal',
    label: 'Closed-Loop MPC Self-Heal + FTQC Verify',
    detail: 'Run MPC planner, heal Willow mesh & certify /api/mesh/ftqc-verify',
    category: 'Hilbert Mesh & 3-Bit',
    targetTab: 'mesh',
  },
  {
    id: 'cmd_server_agent_mission',
    command: 'dispatch_server_agent_mission',
    label: 'Dispatch Live Server Agent Army Mission',
    detail: 'Execute & verify Lean 4 mission via /api/agents/missions',
    category: 'Compiler & Proofs',
    targetTab: 'overview',
  },
  {
    id: 'cmd_attack_lean_assumptions',
    command: 'attack_lean_assumptions',
    label: 'Attack Weak Lean 4 Assumptions',
    detail: 'Run adversarial assumption refutation via /api/lean-attack-assumption',
    category: 'Compiler & Proofs',
    targetTab: 'audit',
  },
  {
    id: 'cmd_bridge_stitched_batch',
    command: 'bridge_stitched_to_mesh_and_batch',
    label: '4D Stitched Cuts → Mesh Match → Batch QIR+Quil',
    detail: 'Partition 4D lattice, match QPU & queue QIR+Quil compilation',
    category: 'Compiler & Proofs',
    targetTab: 'compiler',
  },
  {
    id: 'cmd_sync_jepa_cloud',
    command: 'sync_jepa_memory_cloud',
    label: 'Sync JEPA 8×8 Memory & Priors to Cloud',
    detail: 'Checkpoint Q15 coupling matrix & action priors to Firestore',
    category: 'Hilbert Mesh & 3-Bit',
  },
  {
    id: 'cmd_nav_chat',
    command: 'nav_tab',
    label: 'Go to Chat Studio',
    detail: 'Switch to local formal verification chat',
    category: 'Navigation',
    targetTab: 'chat',
  },
  {
    id: 'cmd_nav_qpus',
    command: 'nav_tab',
    label: 'Go to Quantum Hardware & Market',
    detail: 'Google Willow, Sycamore, IBM, Quantinuum & onboarding',
    category: 'Navigation',
    targetTab: 'qpus',
  },
  {
    id: 'cmd_nav_compiler',
    command: 'nav_tab',
    label: 'Go to OpenQASM 3.0 & QIR Compiler',
    detail: 'Circuit composer, transpiler & hardware fit scorer',
    category: 'Navigation',
    targetTab: 'compiler',
  },
  {
    id: 'cmd_nav_mesh',
    command: 'nav_tab',
    label: 'Go to Multi-QPU Mesh Supercomputer',
    detail: 'Cross-QPU syndrome decoder & neural topology',
    category: 'Navigation',
    targetTab: 'mesh',
  },
  {
    id: 'cmd_nav_viewport',
    command: 'nav_tab',
    label: 'Go to 3D Regge & WebGPU Viewport',
    detail: 'Instanced 4D spacetime lattice & surface heatmap',
    category: 'Navigation',
    targetTab: 'viewport',
  },
  {
    id: 'cmd_nav_overview',
    command: 'nav_tab',
    label: 'Go to Knowledge Studio & Wiki',
    detail: 'Lean 4 papers, Agent Army & deep research',
    category: 'Navigation',
    targetTab: 'overview',
  },
  {
    id: 'cmd_nav_neural',
    command: 'nav_tab',
    label: 'Go to Q15 JEPA Neural Engine',
    detail: 'World model, Universe Gym & Q15 shards',
    category: 'Navigation',
    targetTab: 'neural',
  },
  {
    id: 'cmd_nav_kernels',
    command: 'nav_tab',
    label: 'Go to Kernels of Truth & Arena',
    detail: 'Frontier bounties & verified breakthroughs',
    category: 'Navigation',
    targetTab: 'kernels',
  },
  {
    id: 'cmd_nav_releases',
    command: 'nav_tab',
    label: 'Go to JEPA Releases & Vault',
    detail: 'Hash-chained releases & 3-bit checkpoints',
    category: 'Navigation',
    targetTab: 'releases',
  },
];

export const COMMAND_CHAIN_RECIPES: CommandChainRecipe[] = [
  {
    id: 'recipe_willow_hilbert_audit',
    title: 'Willow 105Q+72Q → Audit',
    summary: 'Deploy Willow fleet, stabilize Hilbert drift, and certify 200k Q15 + Lean 4 proofs.',
    steps: [
      { id: 'r1_1', command: 'deploy_google_willow_mesh', label: 'Deploy Willow 105Q + 72Q', detail: 'Attach Google Willow processors to live mesh', targetTab: 'mesh' },
      { id: 'r1_2', command: 'stabilize_hilbert_mesh', label: 'Stabilize Hilbert Drift', detail: 'Engage JEPA decoder & tighten ε envelope', targetTab: 'mesh' },
      { id: 'r1_3', command: 'certify_200k_lean_audit', label: 'Certify 200k + Lean 4', detail: 'Run server-verified heavy-tail Q15 & Lean 4 audit', targetTab: 'audit' },
      { id: 'r1_4', command: 'seal_zepto_checkpoint', label: 'Seal 3-Bit Checkpoint', detail: 'Persist only unexpected residuals (codes 1..7)' },
    ],
  },
  {
    id: 'recipe_freewill_anomaly_drill',
    title: 'Free-Will Spike → Groth16 ZK',
    summary: 'Perturb Hilbert phase past ε, auto-heal mesh syndromes, and seal a ZK receipt.',
    steps: [
      { id: 'r2_1', command: 'inject_freewill_anomaly', label: 'Inject Free-Will Spike', detail: 'Perturb Hilbert complex phase beyond ε' },
      { id: 'r2_2', command: 'stabilize_hilbert_mesh', label: 'Auto-Heal Syndromes', detail: 'Apply Q15 JEPA recovery across patches', targetTab: 'mesh' },
      { id: 'r2_3', command: 'seal_groth16_receipt', label: 'Seal Groth16 ZK Receipt', detail: 'Cryptographically verify 3-bit window' },
    ],
  },
  {
    id: 'recipe_willow_batch_qir',
    title: 'Willow QASM → Batch QIR+Quil',
    summary: 'Deploy Willow processors and queue OpenQASM 3.0 scripts for parallel QIR + Quil.',
    steps: [
      { id: 'r3_1', command: 'deploy_google_willow_mesh', label: 'Activate Willow Fleet', detail: 'Certify 105Q + 72Q fleet via /api/mesh/willow-deploy', targetTab: 'mesh' },
      { id: 'r3_2', command: 'export_willow_batch_qasm', label: 'Queue Willow QASM 3.0', detail: 'Send scripts to Compiler Batch Queue', targetTab: 'compiler' },
    ],
  },
  {
    id: 'recipe_stitch_lattice_proof',
    title: '4D Stitch → QIR+Quil → Agent',
    summary: 'Stitch 4D Hilbert cuts, queue QIR+Quil batch compilation, and run a live server Agent Army Lean 4 mission.',
    steps: [
      { id: 'r4_1', command: 'bridge_stitched_to_mesh_and_batch', label: 'Stitch 4D → Batch QIR+Quil', detail: 'Cut lattice, match QPU & queue batch compiler', targetTab: 'compiler' },
      { id: 'r4_2', command: 'dispatch_server_agent_mission', label: 'Run Live Agent Proof', detail: 'Verify Lean 4 Q15 bounds on server & broadcast SSE', targetTab: 'overview' },
    ],
  },
  {
    id: 'recipe_mpc_closed_loop_heal',
    title: 'MPC Rollout → Auto-Heal → Attack',
    summary: 'Run 8×8 Q15 MPC planning, auto-heal mesh syndromes, attack weak Lean assumptions, and checkpoint to Firestore.',
    steps: [
      { id: 'r5_1', command: 'run_jepa_mpc_plan', label: 'Plan 8×8 Q15 MPC Rollout', detail: 'Rank 6 cross-studio interventions via /api/jepa/plan' },
      { id: 'r5_2', command: 'run_closed_loop_self_heal', label: 'Auto-Heal + FTQC Verify', detail: 'Stabilize mesh & certify /api/mesh/ftqc-verify', targetTab: 'mesh' },
      { id: 'r5_3', command: 'attack_lean_assumptions', label: 'Attack Weak Assumptions', detail: 'Run /api/lean-attack-assumption & repair debt', targetTab: 'audit' },
      { id: 'r5_4', command: 'sync_jepa_memory_cloud', label: 'Cloud Checkpoint', detail: 'Persist 8×8 Q15 coupling matrix to Firestore' },
    ],
  },
];

/**
 * Parses a natural multi-step instruction into a typed Cross-App Command Chain.
 */
export function parseNaturalCommandChain(input: string): UniversalCommandStep[] {
  const cleaned = input.trim();
  if (!cleaned) return [];
  const clauses = cleaned
    .split(/\s*(?:->|→|;|\bthen\b|\band then\b|,)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const steps: UniversalCommandStep[] = [];
  clauses.forEach((clause, idx) => {
    const q = clause.toLowerCase();
    const sid = `parsed_${idx}_${q.slice(0, 12).replace(/[^a-z0-9]/g, '')}`;

    if (/\bwillow\b/.test(q) && /\b(deploy|mesh|cluster|run)\b/.test(q)) {
      steps.push({ id: sid, command: 'deploy_google_willow_mesh', label: 'Deploy Google Willow 105Q + 72Q Mesh', detail: clause, targetTab: 'mesh' });
    } else if (/\b(willow|sycamore|google)\b/.test(q)) {
      steps.push({ id: sid, command: 'filter_vendor_google', label: 'Show All Google Quantum AI Chips', detail: clause, targetTab: 'qpus' });
    } else if (/\b(list|add|submit|email|onboard)\b/.test(q) && /\b(qpu|company|hardware|vendor|chip)\b/.test(q)) {
      steps.push({ id: sid, command: 'open_list_qpu_form', label: 'Open List Your QPU Form', detail: clause, targetTab: 'qpus' });
    } else if (/\b(inject|anomaly|spike|surprise|free[\s-]?will)\b/.test(q) && !/\b(seal|save|zk|receipt)\b/.test(q)) {
      steps.push({ id: sid, command: 'inject_freewill_anomaly', label: 'Inject Unexpected Free-Will Move', detail: clause });
    } else if (/\b(groth16|zk|receipt|snark)\b/.test(q)) {
      steps.push({ id: sid, command: 'seal_groth16_receipt', label: 'Seal Groth16 ZK Free-Will Receipt', detail: clause });
    } else if (/\b(3[\s-]?bit|zepto|checkpoint|save)\b/.test(q)) {
      steps.push({ id: sid, command: 'seal_zepto_checkpoint', label: 'Save Zeptoverse 3-Bit Checkpoint', detail: clause });
    } else if (/\b(stabilize|heal|hilbert|fix mesh|jepa decoder)\b/.test(q)) {
      steps.push({ id: sid, command: 'stabilize_hilbert_mesh', label: 'Stabilize Hilbert-Space Mesh', detail: clause, targetTab: 'mesh' });
    } else if (/\b(calibrat|drift|threshold)\b/.test(q)) {
      steps.push({ id: sid, command: 'calibrate_mesh_drift', label: 'Recalibrate Mesh Q15 Thresholds', detail: clause, targetTab: 'mesh' });
    } else if (/\b(dispatch|distribute)\b/.test(q)) {
      steps.push({ id: sid, command: 'dispatch_mesh_run', label: 'Dispatch Distributed Mesh Run', detail: clause, targetTab: 'mesh' });
    } else if (/\b(stitch|schmidt|4d lattice)\b/.test(q)) {
      steps.push({ id: sid, command: 'stitch_4d_hilbert_lattice', label: 'Stitch 4D Hilbert Lattice', detail: clause, targetTab: 'viewport' });
    } else if (/\b(batch|qir|quil)\b/.test(q)) {
      steps.push({ id: sid, command: 'export_willow_batch_qasm', label: 'Queue Willow QASM → Batch QIR+Quil', detail: clause, targetTab: 'compiler' });
    } else if (/\b(certify|non-?vacuity|monte[\s-]?carlo|heavy[\s-]?tail)\b/.test(q)) {
      steps.push({ id: sid, command: 'certify_200k_lean_audit', label: 'Certify 200k Q15 & Lean 4 Audit', detail: clause, targetTab: 'audit' });
    } else if (/\b(stress|audit|200k|freivalds|ibp)\b/.test(q)) {
      steps.push({ id: sid, command: 'run_stress_audit', label: 'Run Lean 4 Audit & Stress', detail: clause, targetTab: 'audit' });
    } else if (/\b(proof|lean|theorem)\b/.test(q) && /\b(agent|army|queue|mission)\b/.test(q)) {
      steps.push({ id: sid, command: 'enqueue_agent_proof', label: 'Enqueue Agent Army Proof Mission', detail: clause });
    } else if (/\b(proof|lean)\b/.test(q)) {
      steps.push({ id: sid, command: 'open_formal_proofs', label: 'Open Lean 4 Formal Proof Graph', detail: clause, targetTab: 'audit' });
    } else if (/\b(agent|army)\b/.test(q)) {
      steps.push({ id: sid, command: 'enqueue_agent_proof', label: 'Enqueue Agent Army Proof Mission', detail: clause });
    } else if (/\b(evolve|adapt|tune)\b/.test(q)) {
      steps.push({ id: sid, command: 'evolve_active_module', label: 'Evolve Active Studio Module', detail: clause });
    } else if (/\b(surface|qec|compile|circuit|qasm|ghz)\b/.test(q)) {
      const presetId = /\bghz\b/.test(q) ? 'ghz_5q' : 'surface_qec_d3';
      steps.push({ id: sid, command: 'select_preset', label: presetId === 'ghz_5q' ? 'Compile GHZ Circuit' : 'Compile Surface Code QEC', detail: clause, targetTab: 'compiler', params: { presetId } });
    } else if (/\b(rhythm|periodic|silence)\b/.test(q)) {
      steps.push({ id: sid, command: 'toggle_rhythm_silencing', label: 'Toggle Rhythm Drift Silencing', detail: clause });
    } else if (/\b(kernel|bounty|arena)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to Kernels of Truth', detail: clause, targetTab: 'kernels' });
    } else if (/\b(viewport|3d|regge)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to 3D Regge Viewport', detail: clause, targetTab: 'viewport' });
    } else if (/\b(wiki|knowledge|research)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to Knowledge Studio', detail: clause, targetTab: 'overview' });
    } else if (/\b(neural|universe|gym)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to Neural Engine', detail: clause, targetTab: 'neural' });
    } else if (/\b(release|backup|vault)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to JEPA Releases & Vault', detail: clause, targetTab: 'releases' });
    } else if (/\b(hardware|qpu|market)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to Quantum Hardware', detail: clause, targetTab: 'qpus' });
    } else if (/\b(mesh)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to Multi-QPU Mesh', detail: clause, targetTab: 'mesh' });
    } else if (/\b(chat)\b/.test(q)) {
      steps.push({ id: sid, command: 'nav_tab', label: 'Go to Chat Studio', detail: clause, targetTab: 'chat' });
    } else if (/\b(mpc|plan|rollout|coupling)\b/.test(q)) {
      steps.push({ id: sid, command: 'run_jepa_mpc_plan', label: 'Run 8×8 Q15 JEPA MPC Planner', detail: clause });
    } else if (/\b(self[\s-]?heal|auto[\s-]?heal|closed[\s-]?loop)\b/.test(q)) {
      steps.push({ id: sid, command: 'run_closed_loop_self_heal', label: 'Run Closed-Loop MPC Self-Heal', detail: clause, targetTab: 'mesh' });
    } else if (/\b(attack|assumption|refute)\b/.test(q)) {
      steps.push({ id: sid, command: 'attack_lean_assumptions', label: 'Attack Weak Lean 4 Assumptions', detail: clause, targetTab: 'audit' });
    } else if (/\b(cloud|firestore|sync memory)\b/.test(q)) {
      steps.push({ id: sid, command: 'sync_jepa_memory_cloud', label: 'Sync JEPA Memory to Firestore', detail: clause });
    } else if (/\b(tighten|envelope|eps)\b/.test(q)) {
      steps.push({ id: sid, command: 'set_envelope', label: 'Tighten Q15 Surprise Envelope', detail: clause, params: { epsQ15: 96, maxDeltaQ15: 768 } });
    }
  });

  return steps;
}

export interface CommandExecutorCallbacks {
  executeCommand: (step: UniversalCommandStep) => Promise<{
    summary: string;
    undo?: () => void;
  }>;
  onKillSwitch?: (engaged: boolean) => void;
  onAutopilotAnomaly?: (reason: string, kind: HilbertChannelKind) => Promise<{
    summary: string;
    undo?: () => void;
  } | null>;
  onSealGroth16Window?: (
    seq: number,
    env: { epsQ15: number; maxDeltaQ15: number },
    transitions: WireTransition[],
  ) => Promise<{
    status: 'verified' | 'rejected' | 'unavailable';
    note?: string;
    latencyMs?: number;
  }>;
}

interface InternalChannelMemory {
  predReQ15: number;
  predImQ15: number;
  historyReQ15: number[];
  historyImQ15: number[];
  stealthAccumReQ15: number;
  stealthAccumImQ15: number;
}

interface PersistedZeptoVault {
  schemaVersion: 1;
  epsQ15: number;
  maxDeltaQ15: number;
  rhythmSilencingEnabled: boolean;
  anchorChannels: Array<{ id: string; reQ15: number; imQ15: number }>;
  frames: ZeptoFreeWillSaveFrame[];
}

export class HilbertJepaController {
  private listeners = new Set<() => void>();
  private callbacks: CommandExecutorCallbacks | null = null;
  private undoClosures = new Map<string, () => void>();
  private channelMemory = new Map<string, InternalChannelMemory>();
  private pendingZkTransitions: WireTransition[] = [];
  private anchorChannels: Array<{ id: string; reQ15: number; imQ15: number }> = [];
  private frameSeq = 0;
  private lastAutopilotFiredAtMs = 0;
  private anomalyInjectionTicks = 0;
  private cachedSnapshot: HilbertJepaSnapshot;

  private tick = 0;
  private autopilotEnabled = true;
  private killSwitchEngaged = false;
  private rhythmSilencingEnabled = true;
  private epsQ15 = 128;
  private maxDeltaQ15 = 1024;
  private subEpsDriftCapQ15 = 512;
  private hilbertFidelityPct = 100;
  private meanPhaseDriftDeg = 0;
  private channels: HilbertChannelState[] = [];
  private totalSilentComponents = 0;
  private totalEmittedComponents = 0;
  private totalSilentTicksSkipped = 0;
  private totalZeptoBytesSaved = 0;
  private totalZeptoBytesEmitted = 0;
  private vaultFrames: ZeptoFreeWillSaveFrame[] = [];
  private recentEvents: FreeWillGateEvent[] = [];
  private lastZkReceiptStatus: HilbertJepaSnapshot['lastZkReceiptStatus'] = 'idle';
  private lastZkReceiptNote: string | null = null;
  private undoTrail: JepaUndoEntry[] = [];
  private activeChainStatus: HilbertJepaSnapshot['activeChainStatus'] = null;
  private lastAutopilotNote: string | null = null;
  private lastEvaluatedAtMs = Date.now();

  constructor() {
    this.hydrateFromZeptoVault();
    this.cachedSnapshot = this.buildSnapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): HilbertJepaSnapshot => this.cachedSnapshot;

  registerCallbacks(callbacks: CommandExecutorCallbacks | null): void {
    this.callbacks = callbacks;
  }

  private emit(): void {
    this.cachedSnapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private buildSnapshot(): HilbertJepaSnapshot {
    const totalBaseline = this.totalZeptoBytesSaved + this.totalZeptoBytesEmitted;
    const bandwidthSavedPct =
      totalBaseline > 0
        ? Number(((this.totalZeptoBytesSaved / totalBaseline) * 100).toFixed(1))
        : 100;
    return {
      tick: this.tick,
      autopilotEnabled: this.autopilotEnabled,
      killSwitchEngaged: this.killSwitchEngaged,
      strictFreeWillOnly: true,
      rhythmSilencingEnabled: this.rhythmSilencingEnabled,
      epsQ15: this.epsQ15,
      maxDeltaQ15: this.maxDeltaQ15,
      subEpsDriftCapQ15: this.subEpsDriftCapQ15,
      hilbertFidelityPct: this.hilbertFidelityPct,
      meanPhaseDriftDeg: this.meanPhaseDriftDeg,
      activeChannelCount: this.channels.length,
      channels: this.channels,
      totalSilentComponents: this.totalSilentComponents,
      totalEmittedComponents: this.totalEmittedComponents,
      totalSilentTicksSkipped: this.totalSilentTicksSkipped,
      totalZeptoBytesSaved: this.totalZeptoBytesSaved,
      totalZeptoBytesEmitted: this.totalZeptoBytesEmitted,
      bandwidthSavedPct,
      vaultFrames: this.vaultFrames,
      recentEvents: this.recentEvents,
      pendingZkTransitionsCount: this.pendingZkTransitions.length,
      lastZkReceiptStatus: this.lastZkReceiptStatus,
      lastZkReceiptNote: this.lastZkReceiptNote,
      undoTrail: this.undoTrail,
      activeChainStatus: this.activeChainStatus,
      lastAutopilotNote: this.lastAutopilotNote,
      lastEvaluatedAtMs: this.lastEvaluatedAtMs,
    };
  }

  private hydrateFromZeptoVault(): void {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(ZEPTO_VAULT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedZeptoVault>;
      if (parsed.schemaVersion !== 1) return;
      if (typeof parsed.epsQ15 === 'number') this.epsQ15 = clampQ15(parsed.epsQ15, 16, 4096);
      if (typeof parsed.maxDeltaQ15 === 'number') this.maxDeltaQ15 = clampQ15(parsed.maxDeltaQ15, 64, 16384);
      if (typeof parsed.rhythmSilencingEnabled === 'boolean') {
        this.rhythmSilencingEnabled = parsed.rhythmSilencingEnabled;
      }
      if (Array.isArray(parsed.anchorChannels)) {
        this.anchorChannels = parsed.anchorChannels.slice(0, 128);
      }
      if (Array.isArray(parsed.frames)) {
        this.vaultFrames = parsed.frames
          .filter((f) => f && typeof f.emittedCount === 'number' && f.emittedCount > 0)
          .slice(0, ZEPTO_MAX_VAULT_FRAMES);
        this.frameSeq = this.vaultFrames.reduce((max, f) => Math.max(max, f.seq || 0), 0);
      }
    } catch {
      // Corrupt local vault ignored cleanly
    }
  }

  /**
   * Strictly Free-Will-Only Persistence:
   * Never invoked on silent ticks. Only writes compact anchor + 3-bit sparse delta frames.
   */
  private persistZeptoVault(): void {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    try {
      const payload: PersistedZeptoVault = {
        schemaVersion: 1,
        epsQ15: this.epsQ15,
        maxDeltaQ15: this.maxDeltaQ15,
        rhythmSilencingEnabled: this.rhythmSilencingEnabled,
        anchorChannels: this.anchorChannels.slice(0, 128),
        frames: this.vaultFrames.slice(0, ZEPTO_MAX_VAULT_FRAMES),
      };
      window.localStorage.setItem(ZEPTO_VAULT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage full or unavailable
    }
  }

  setEnvelope(epsQ15: number, maxDeltaQ15?: number): void {
    this.epsQ15 = clampQ15(epsQ15, 16, 4096);
    if (typeof maxDeltaQ15 === 'number') {
      this.maxDeltaQ15 = clampQ15(maxDeltaQ15, 64, 16384);
    }
    this.subEpsDriftCapQ15 = Math.max(128, this.epsQ15 * 4);
    this.emit();
  }

  setRhythmSilencing(enabled: boolean): void {
    this.rhythmSilencingEnabled = enabled;
    this.emit();
  }

  setAutopilotEnabled(enabled: boolean): void {
    this.autopilotEnabled = enabled;
    if (enabled && this.killSwitchEngaged) {
      this.killSwitchEngaged = false;
      this.callbacks?.onKillSwitch?.(false);
    }
    this.emit();
  }

  /**
   * Atomic Kill-Switch: halts JEPA autopilot, aborts active chains,
   * and signals App/Evolution/Agent Army to pause immediately.
   */
  engageKillSwitch(): void {
    this.killSwitchEngaged = true;
    this.autopilotEnabled = false;
    this.activeChainStatus = null;
    this.lastAutopilotNote = 'Kill-Switch engaged — autopilot, command chains & Agent Army halted.';
    this.callbacks?.onKillSwitch?.(true);
    this.emit();
  }

  resumeFromKillSwitch(): void {
    this.killSwitchEngaged = false;
    this.autopilotEnabled = true;
    this.lastAutopilotNote = 'Autopilot resumed under strict 3-bit Free-Will Gate.';
    this.callbacks?.onKillSwitch?.(false);
    this.emit();
  }

  toggleKillSwitch(): boolean {
    if (this.killSwitchEngaged) {
      this.resumeFromKillSwitch();
      return false;
    }
    this.engageKillSwitch();
    return true;
  }

  injectUnexpectedMove(ticks = 2): void {
    this.anomalyInjectionTicks = Math.max(this.anomalyInjectionTicks, ticks);
    this.lastAutopilotNote = 'Unexpected free-will perturbation queued for next Hilbert tick.';
    this.emit();
  }

  stabilizeAll(): void {
    this.anomalyInjectionTicks = 0;
    for (const mem of this.channelMemory.values()) {
      mem.stealthAccumReQ15 = 0;
      mem.stealthAccumImQ15 = 0;
    }
    this.lastAutopilotNote = 'Hilbert channels stabilized within Q15 ε envelope.';
    this.emit();
  }

  private computeRhythmForecastQ15(history: readonly number[], basePredQ15: number): number {
    if (!this.rhythmSilencingEnabled || history.length < 4) return 0;
    const n = history.length;
    const h1 = history[n - 1];
    const h2 = history[n - 2];
    const h3 = history[n - 3];
    const h4 = history[n - 4];

    // Period-2 lock-in: (h1 ≈ h3) and (h2 ≈ h4) with distinct phases (h1 != h2)
    if (
      Math.abs(h1 - h3) <= this.epsQ15 &&
      Math.abs(h2 - h4) <= this.epsQ15 &&
      Math.abs(h1 - h2) > 0
    ) {
      return clampQ15(h2 - basePredQ15, -this.maxDeltaQ15, this.maxDeltaQ15);
    }

    // Period-4 lock-in when 8+ samples are available
    if (n >= 8) {
      const h5 = history[n - 5];
      const h6 = history[n - 6];
      if (Math.abs(h1 - h5) <= this.epsQ15 && Math.abs(h2 - h6) <= this.epsQ15) {
        return clampQ15(h4 - basePredQ15, -this.maxDeltaQ15, this.maxDeltaQ15);
      }
    }

    return 0;
  }

  /**
   * Core Hilbert-Space Prediction & Strict Free-Will Gate.
   * Returns a ZeptoFreeWillSaveFrame ONLY if at least one component breached epsQ15
   * (or tripped sub-epsilon stealth drift); returns null when 100% predicted (0 wire, 0 disk).
   */
  evaluateHilbertState(
    inputs: readonly HilbertChannelInput[],
    causalTag = 'hilbert_tick',
    forceSave = false,
  ): ZeptoFreeWillSaveFrame | null {
    if (inputs.length === 0) return null;

    this.tick += 1;
    const now = Date.now();
    this.lastEvaluatedAtMs = now;

    if (this.anchorChannels.length === 0) {
      this.anchorChannels = inputs.map((ch) => ({
        id: ch.id,
        reQ15: clampQ15(ch.reQ15),
        imQ15: clampQ15(ch.imQ15),
      }));
    }

    const injectActive = this.anomalyInjectionTicks > 0;
    if (injectActive) {
      this.anomalyInjectionTicks -= 1;
    }

    const evaluatedChannels: HilbertChannelState[] = [];
    const sparseIdx: number[] = [];
    const sparseCodes: number[] = [];
    const newEvents: FreeWillGateEvent[] = [];
    let silentCompCount = 0;
    let phaseDriftDegSum = 0;
    let worstAnomalyKind: HilbertChannelKind = 'mesh_node';
    let worstAnomalyMag = 0;
    let worstAnomalyLabel = '';
    let digest = mixU32(0x4a455041, this.tick >>> 0);

    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      let actualRe = clampQ15(inp.reQ15);
      let actualIm = clampQ15(inp.imQ15);

      if (injectActive && (i === 0 || i % 3 === 0)) {
        const impulse = clampQ15(this.epsQ15 * 3 + 220, 256, this.maxDeltaQ15);
        actualRe = addQ15(actualRe, i % 2 === 0 ? impulse : -impulse);
        actualIm = addQ15(actualIm, i % 2 === 0 ? -Math.floor(impulse / 2) : Math.floor(impulse / 2));
      }

      let mem = this.channelMemory.get(inp.id);
      if (!mem) {
        mem = {
          predReQ15: actualRe,
          predImQ15: actualIm,
          historyReQ15: [actualRe],
          historyImQ15: [actualIm],
          stealthAccumReQ15: 0,
          stealthAccumImQ15: 0,
        };
        this.channelMemory.set(inp.id, mem);
      }

      const rhythmRe = this.computeRhythmForecastQ15(mem.historyReQ15, mem.predReQ15);
      const rhythmIm = this.computeRhythmForecastQ15(mem.historyImQ15, mem.predImQ15);
      const predRe = addQ15(mem.predReQ15, rhythmRe);
      const predIm = addQ15(mem.predImQ15, rhythmIm);

      const resRe = clampQ15(actualRe - predRe);
      const resIm = clampQ15(actualIm - predIm);
      const absRe = Math.abs(resRe);
      const absIm = Math.abs(resIm);

      // Signed sub-epsilon stealth drift integrator
      const accumReRaw = mem.stealthAccumReQ15 + resRe;
      const accumImRaw = mem.stealthAccumImQ15 + resIm;
      const stealthRe = Math.abs(accumReRaw) > this.subEpsDriftCapQ15;
      const stealthIm = Math.abs(accumImRaw) > this.subEpsDriftCapQ15;
      mem.stealthAccumReQ15 = stealthRe
        ? 0
        : clampQ15(accumReRaw, -this.subEpsDriftCapQ15, this.subEpsDriftCapQ15);
      mem.stealthAccumImQ15 = stealthIm
        ? 0
        : clampQ15(accumImRaw, -this.subEpsDriftCapQ15, this.subEpsDriftCapQ15);

      const triggerRe = absRe > this.epsQ15 || stealthRe || (forceSave && absRe > 0);
      const triggerIm = absIm > this.epsQ15 || stealthIm || (forceSave && absIm > 0);

      let codeRe = RESIDUAL3_SILENT;
      let codeIm = RESIDUAL3_SILENT;

      if (triggerRe) {
        const effRe = stealthRe ? accumReRaw : resRe;
        codeRe = encodeResidual3(clampQ15(effRe, -this.maxDeltaQ15, this.maxDeltaQ15), this.maxDeltaQ15);
      }
      if (triggerIm) {
        const effIm = stealthIm ? accumImRaw : resIm;
        codeIm = encodeResidual3(clampQ15(effIm, -this.maxDeltaQ15, this.maxDeltaQ15), this.maxDeltaQ15);
      }

      // Sender & receiver both advance on the decoded 3-bit value when emitted,
      // or stay locked on the EMA prediction when silent (error-feedback parity).
      if (codeRe !== RESIDUAL3_SILENT) {
        const nextRe = applyResidual3(predRe, codeRe, this.maxDeltaQ15);
        mem.predReQ15 = clampStepQ15(nextRe, actualRe, 8192);
        sparseIdx.push(i * 2);
        sparseCodes.push(codeRe);
        digest = mixU32(digest, (((i * 2) << 4) | codeRe) >>> 0);
        this.pushZkTransition({ tileId: i * 2, pred: predRe, actual: actualRe, code: codeRe });
        if (newEvents.length < 8) {
          newEvents.push({
            id: `fw_evt_${this.tick}_${i}_re`,
            tick: this.tick,
            atMs: now,
            channelId: inp.id,
            channelLabel: inp.label,
            kind: inp.kind,
            component: 'Re',
            predQ15: predRe,
            actualQ15: actualRe,
            residualQ15: resRe,
            code3: codeRe,
            wireBits: 19,
            actionTriggered: null,
          });
        }
        if (absRe > worstAnomalyMag) {
          worstAnomalyMag = absRe;
          worstAnomalyKind = inp.kind;
          worstAnomalyLabel = inp.label;
        }
      } else {
        silentCompCount += 1;
        mem.predReQ15 = clampStepQ15(predRe, actualRe, 4096);
      }

      if (codeIm !== RESIDUAL3_SILENT) {
        const nextIm = applyResidual3(predIm, codeIm, this.maxDeltaQ15);
        mem.predImQ15 = clampStepQ15(nextIm, actualIm, 8192);
        sparseIdx.push(i * 2 + 1);
        sparseCodes.push(codeIm);
        digest = mixU32(digest, (((i * 2 + 1) << 4) | codeIm) >>> 0);
        this.pushZkTransition({ tileId: i * 2 + 1, pred: predIm, actual: actualIm, code: codeIm });
        if (newEvents.length < 8) {
          newEvents.push({
            id: `fw_evt_${this.tick}_${i}_im`,
            tick: this.tick,
            atMs: now,
            channelId: inp.id,
            channelLabel: inp.label,
            kind: inp.kind,
            component: 'Im',
            predQ15: predIm,
            actualQ15: actualIm,
            residualQ15: resIm,
            code3: codeIm,
            wireBits: 19,
            actionTriggered: null,
          });
        }
        if (absIm > worstAnomalyMag) {
          worstAnomalyMag = absIm;
          worstAnomalyKind = inp.kind;
          worstAnomalyLabel = inp.label;
        }
      } else {
        silentCompCount += 1;
        mem.predImQ15 = clampStepQ15(predIm, actualIm, 4096);
      }

      mem.historyReQ15 = [...mem.historyReQ15.slice(-7), actualRe];
      mem.historyImQ15 = [...mem.historyImQ15.slice(-7), actualIm];

      const predAngle = Math.atan2(predIm, predRe);
      const actualAngle = Math.atan2(actualIm, actualRe);
      let dAngle = Math.abs(actualAngle - predAngle);
      if (dAngle > Math.PI) dAngle = 2 * Math.PI - dAngle;
      phaseDriftDegSum += (dAngle * 180) / Math.PI;

      const surpriseEnv = Number(
        (Math.max(absRe, absIm) / Math.max(1, this.epsQ15)).toFixed(2),
      );

      evaluatedChannels.push({
        index: i,
        id: inp.id,
        kind: inp.kind,
        label: inp.label,
        actualReQ15: actualRe,
        actualImQ15: actualIm,
        predReQ15: predRe,
        predImQ15: predIm,
        rhythmOffsetReQ15: rhythmRe,
        rhythmOffsetImQ15: rhythmIm,
        residualReQ15: resRe,
        residualImQ15: resIm,
        codeRe,
        codeIm,
        stealthAccumReQ15: mem.stealthAccumReQ15,
        stealthAccumImQ15: mem.stealthAccumImQ15,
        silent: codeRe === RESIDUAL3_SILENT && codeIm === RESIDUAL3_SILENT,
        surpriseEnvelopeUnits: surpriseEnv,
      });
    }

    this.channels = evaluatedChannels;
    this.hilbertFidelityPct = computeHilbertOverlapFidelityPct(evaluatedChannels);
    this.meanPhaseDriftDeg = Number(
      (phaseDriftDegSum / Math.max(1, evaluatedChannels.length)).toFixed(2),
    );

    const totalComponents = inputs.length * 2;
    const emittedCount = sparseCodes.length;
    const denseBaselineBytes = totalComponents * 2; // 2 bytes per Q15 int16 dense

    this.totalSilentComponents += silentCompCount;
    this.totalEmittedComponents += emittedCount;

    // STRICT FREE-WILL-ONLY GATE:
    // If every channel stayed within epsQ15, emit 0 bytes, write 0 bytes to disk, trigger 0 actions.
    if (emittedCount === 0) {
      this.totalSilentTicksSkipped += 1;
      this.totalZeptoBytesSaved += denseBaselineBytes;
      this.emit();
      return null;
    }

    const packedBytes = packZepto3BitCodes(sparseCodes);
    const zeptoWireBytes = zeptoFrameWireBytes(emittedCount);
    const savedBytes = Math.max(0, denseBaselineBytes - zeptoWireBytes);
    this.totalZeptoBytesEmitted += zeptoWireBytes;
    this.totalZeptoBytesSaved += savedBytes;

    this.frameSeq += 1;
    const frame: ZeptoFreeWillSaveFrame = {
      id: `z3_${this.frameSeq}_${this.tick}`,
      seq: this.frameSeq,
      tick: this.tick,
      savedAtMs: now,
      epsQ15: this.epsQ15,
      maxDeltaQ15: this.maxDeltaQ15,
      totalComponents,
      sparseIdx,
      packedCodesB64: bytesToBase64(packedBytes),
      emittedCount,
      silentCount: silentCompCount,
      zeptoWireBytes,
      denseBaselineBytes,
      compressionSavedPct: Number(
        ((savedBytes / Math.max(1, denseBaselineBytes)) * 100).toFixed(1),
      ),
      hilbertFidelityPct: this.hilbertFidelityPct,
      digestHex: `0x${(digest >>> 0).toString(16).padStart(8, '0')}`,
      causalTag,
      zkStatus: 'unsealed',
    };

    this.vaultFrames = [frame, ...this.vaultFrames].slice(0, ZEPTO_MAX_VAULT_FRAMES);
    this.recentEvents = [...newEvents, ...this.recentEvents].slice(0, ZEPTO_MAX_RECENT_EVENTS);
    this.persistZeptoVault();
    this.emit();

    // Autonomous Free-Will Autopilot Remediation (never runs if Kill-Switch engaged)
    if (
      this.autopilotEnabled &&
      !this.killSwitchEngaged &&
      worstAnomalyMag > this.epsQ15 * 2 &&
      now - this.lastAutopilotFiredAtMs > 8000 &&
      this.callbacks?.onAutopilotAnomaly
    ) {
      this.lastAutopilotFiredAtMs = now;
      const reason = `Free-will ${worstAnomalyKind.replace('_', ' ')} spike on ${worstAnomalyLabel} (|Δ|=${worstAnomalyMag} Q15 > ε=${this.epsQ15})`;
      void this.triggerAutopilotRemediation(reason, worstAnomalyKind, frame.id);
    }

    return frame;
  }

  private pushZkTransition(t: WireTransition): void {
    this.pendingZkTransitions = [...this.pendingZkTransitions.slice(-(ZEPTO_WINDOW - 1)), t];
  }

  private async triggerAutopilotRemediation(
    reason: string,
    kind: HilbertChannelKind,
    frameId: string,
  ): Promise<void> {
    if (this.killSwitchEngaged || !this.autopilotEnabled || !this.callbacks?.onAutopilotAnomaly) {
      return;
    }
    try {
      const outcome = await this.callbacks.onAutopilotAnomaly(reason, kind);
      if (!outcome || this.killSwitchEngaged) return;
      this.lastAutopilotNote = outcome.summary;
      this.pushUndoEntry({
        source: 'autopilot',
        label: 'Autopilot Free-Will Remediation',
        detail: outcome.summary,
        zeptoFrameId: frameId,
        stepCount: 1,
        undo: outcome.undo,
      });
      this.emit();
    } catch {
      // Autopilot remediation failed cleanly without crashing UI
    }
  }

  pushUndoEntry(entry: {
    source: JepaUndoEntry['source'];
    label: string;
    detail: string;
    zeptoFrameId: string | null;
    stepCount: number;
    undo?: () => void;
  }): string {
    const id = `undo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (entry.undo) {
      this.undoClosures.set(id, entry.undo);
    }
    this.undoTrail = [
      {
        id,
        atMs: Date.now(),
        source: entry.source,
        label: entry.label,
        detail: entry.detail,
        zeptoFrameId: entry.zeptoFrameId,
        stepCount: entry.stepCount,
        reverted: false,
      },
      ...this.undoTrail,
    ].slice(0, ZEPTO_MAX_UNDO_ENTRIES);
    this.emit();
    return id;
  }

  undoEntry(entryId: string): { ok: boolean; message: string } {
    const target = this.undoTrail.find((e) => e.id === entryId && !e.reverted);
    if (!target) {
      return { ok: false, message: 'No reversible action found to undo.' };
    }
    const fn = this.undoClosures.get(entryId);
    if (fn) {
      try {
        fn();
      } catch {
        return { ok: false, message: `Rollback failed for "${target.label}".` };
      }
      this.undoClosures.delete(entryId);
    }
    this.undoTrail = this.undoTrail.map((e) =>
      e.id === entryId ? { ...e, reverted: true } : e,
    );
    this.lastAutopilotNote = `Undid: ${target.label}`;
    this.emit();
    return { ok: true, message: `Undid ${target.label}` };
  }

  undoLastMove(): { ok: boolean; message: string } {
    const latest = this.undoTrail.find((e) => !e.reverted);
    if (!latest) return { ok: false, message: 'Undo trail is clear.' };
    return this.undoEntry(latest.id);
  }

  /**
   * Executes a multi-step Cross-App Command Chain across any studio tabs,
   * recording one atomic reversible transaction on the Undo Trail.
   */
  async executeCommandChain(
    title: string,
    steps: readonly UniversalCommandStep[],
    source: JepaUndoEntry['source'] = 'chain',
  ): Promise<{ ok: boolean; executedCount: number; message: string }> {
    if (steps.length === 0) {
      return { ok: false, executedCount: 0, message: 'No recognized commands in chain.' };
    }
    if (!this.callbacks?.executeCommand) {
      return { ok: false, executedCount: 0, message: 'Controller is still initializing.' };
    }
    if (this.killSwitchEngaged && source === 'autopilot') {
      return { ok: false, executedCount: 0, message: 'Kill-Switch is engaged.' };
    }

    const rollbackFns: Array<() => void> = [];
    const summaries: string[] = [];

    this.activeChainStatus = {
      running: true,
      title,
      completedSteps: 0,
      totalSteps: steps.length,
      currentStepLabel: steps[0].label,
    };
    this.emit();

    for (let i = 0; i < steps.length; i++) {
      if (this.killSwitchEngaged && source === 'autopilot') {
        this.activeChainStatus = null;
        this.emit();
        return {
          ok: false,
          executedCount: i,
          message: `Chain halted by Kill-Switch after ${i}/${steps.length} steps.`,
        };
      }
      const step = steps[i];
      this.activeChainStatus = {
        running: true,
        title,
        completedSteps: i,
        totalSteps: steps.length,
        currentStepLabel: step.label,
      };
      this.emit();

      try {
        const res = await this.callbacks.executeCommand(step);
        summaries.push(res.summary);
        if (res.undo) rollbackFns.push(res.undo);
      } catch (err) {
        this.activeChainStatus = null;
        this.emit();
        return {
          ok: false,
          executedCount: i,
          message: err instanceof Error ? err.message : `Step "${step.label}" failed.`,
        };
      }
    }

    this.activeChainStatus = null;
    const summaryText = summaries.join(' → ');
    this.lastAutopilotNote = summaryText;

    const latestFrameId = this.vaultFrames[0]?.id ?? null;
    this.pushUndoEntry({
      source,
      label: title,
      detail: summaryText,
      zeptoFrameId: latestFrameId,
      stepCount: steps.length,
      undo:
        rollbackFns.length > 0
          ? () => {
              for (let k = rollbackFns.length - 1; k >= 0; k--) {
                rollbackFns[k]();
              }
            }
          : undefined,
    });

    this.emit();
    return {
      ok: true,
      executedCount: steps.length,
      message: summaryText,
    };
  }

  /**
   * Seals accumulated unexpected 3-bit Hilbert transitions via WorkBenchQ's
   * existing Groth16 ZK prover (/api/zepto/prove & /api/zepto/verify).
   */
  async sealGroth16Receipt(): Promise<{ ok: boolean; message: string }> {
    if (!this.callbacks?.onSealGroth16Window) {
      return { ok: false, message: 'Groth16 prover callback is not connected.' };
    }
    const transitions = this.pendingZkTransitions.slice(-ZEPTO_WINDOW);
    if (transitions.length === 0) {
      return {
        ok: false,
        message: '0 unexpected 3-bit transitions pending — all Hilbert channels are silent.',
      };
    }

    this.lastZkReceiptStatus = 'proving';
    this.lastZkReceiptNote = `Proving ${transitions.length} unexpected 3-bit Hilbert lanes...`;
    if (this.vaultFrames[0]) {
      this.vaultFrames = this.vaultFrames.map((f, idx) =>
        idx === 0 ? { ...f, zkStatus: 'proving' } : f,
      );
    }
    this.emit();

    const seq = this.frameSeq + 1;
    const outcome = await this.callbacks.onSealGroth16Window(
      seq,
      { epsQ15: this.epsQ15, maxDeltaQ15: this.maxDeltaQ15 },
      transitions,
    );

    this.lastZkReceiptStatus = outcome.status;
    this.lastZkReceiptNote =
      outcome.status === 'verified'
        ? `Groth16 ZK receipt verified (${transitions.length} 3-bit lanes · ${outcome.latencyMs ?? 0}ms)`
        : outcome.note ?? `Prover status: ${outcome.status}`;

    if (this.vaultFrames[0]) {
      this.vaultFrames = this.vaultFrames.map((f, idx) =>
        idx === 0
          ? {
              ...f,
              zkStatus: outcome.status,
              zkNote: this.lastZkReceiptNote ?? undefined,
              zkLatencyMs: outcome.latencyMs,
            }
          : f,
      );
      this.persistZeptoVault();
    }
    if (outcome.status === 'verified') {
      this.pendingZkTransitions = [];
    }
    this.emit();
    return { ok: outcome.status === 'verified', message: this.lastZkReceiptNote };
  }

  /** Restores Hilbert predictor coordinates from a specific Zeptoverse 3-bit save frame. */
  restoreZeptoFrame(frameId: string): { ok: boolean; message: string } {
    const idx = this.vaultFrames.findIndex((f) => f.id === frameId);
    if (idx === -1) return { ok: false, message: 'Zeptoverse 3-bit frame not found.' };

    // Replay chronologically from oldest anchor up to selected frame
    const chronological = this.vaultFrames.slice(idx).reverse();
    let vec: number[] = [];
    for (const a of this.anchorChannels) {
      vec.push(a.reQ15, a.imQ15);
    }
    for (const frame of chronological) {
      if (vec.length < frame.totalComponents) {
        while (vec.length < frame.totalComponents) vec.push(0);
      }
      vec = applyZeptoSaveFrameToVector(vec, frame);
    }

    for (let i = 0; i < this.anchorChannels.length; i++) {
      const id = this.anchorChannels[i].id;
      const mem = this.channelMemory.get(id);
      if (mem) {
        mem.predReQ15 = vec[i * 2] ?? 0;
        mem.predImQ15 = vec[i * 2 + 1] ?? 0;
        mem.stealthAccumReQ15 = 0;
        mem.stealthAccumImQ15 = 0;
      }
    }

    const target = this.vaultFrames[idx];
    this.lastAutopilotNote = `Restored Hilbert state from 3-bit frame #${target.seq} (${target.zeptoWireBytes}B sparse).`;
    this.emit();
    return {
      ok: true,
      message: `Restored Hilbert state from 3-bit checkpoint #${target.seq}.`,
    };
  }

  exportZeptoVaultJson(): string {
    const payload: PersistedZeptoVault = {
      schemaVersion: 1,
      epsQ15: this.epsQ15,
      maxDeltaQ15: this.maxDeltaQ15,
      rhythmSilencingEnabled: this.rhythmSilencingEnabled,
      anchorChannels: this.anchorChannels,
      frames: this.vaultFrames,
    };
    return JSON.stringify(payload, null, 2);
  }

  /** Utility to check whether an outbound telemetry/evolution payload contains real unexpected residuals. */
  shouldAllowFreeWillSubmission(residualsQ15: readonly number[]): {
    allowed: boolean;
    emittedCodes: number[];
    sparseIdx: number[];
    wireBytes: number;
  } {
    const sparseIdx: number[] = [];
    const emittedCodes: number[] = [];
    for (let i = 0; i < residualsQ15.length; i++) {
      const r = clampQ15(residualsQ15[i]);
      if (Math.abs(r) <= this.epsQ15) continue;
      const code = encodeResidual3(clampQ15(r, -this.maxDeltaQ15, this.maxDeltaQ15), this.maxDeltaQ15);
      if (code === RESIDUAL3_SILENT) continue;
      sparseIdx.push(i);
      emittedCodes.push(code);
    }
    return {
      allowed: emittedCodes.length > 0,
      emittedCodes,
      sparseIdx,
      wireBytes: zeptoFrameWireBytes(emittedCodes.length),
    };
  }
}

export const hilbertJepaController = new HilbertJepaController();

/** Helper to decode a frame's 3-bit codes for display in the inspector tape. */
export function decodeFrameCodesForDisplay(
  frame: ZeptoFreeWillSaveFrame,
): Array<{ compIdx: number; code3: number; decodedQ15: number }> {
  const codes = unpackZepto3BitCodes(base64ToBytes(frame.packedCodesB64), frame.emittedCount);
  const out: Array<{ compIdx: number; code3: number; decodedQ15: number }> = [];
  const n = Math.min(frame.sparseIdx.length, codes.length);
  for (let i = 0; i < n; i++) {
    out.push({
      compIdx: frame.sparseIdx[i],
      code3: codes[i],
      decodedQ15: decodeResidual3(codes[i], frame.maxDeltaQ15),
    });
  }
  return out;
}
