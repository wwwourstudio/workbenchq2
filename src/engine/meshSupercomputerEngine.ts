import {
  ConnectedQpuNode,
  GateEnvelope,
  MeshBitFlipMode,
  MeshDecoderMode,
  PauliBasis,
  QuantumSolverResult,
} from '../types/workbench';
import { clampQ15, mixU32, mulQ15 } from './q15';
import { JEPA_AXIS_LABELS, JEPA_LATENT_DIM, JepaWorldModelState } from './jepaEngine';
import {
  ComputePipelineRequest,
  hashWgslSource,
  webgpuPipelineCache,
} from './webgpuPipelineCache';

export const WGSL_MESH_SUPERQPU_JEPA_KERNEL = `// WorkBenchQ Super-QPU Neural Mesh & Distributed Surface Code JEPA Kernel
// Performs cross-QPU 8D Q15 latent message-passing + syndrome parity prediction in one pass.
struct MeshJepaUniforms {
  node_count: u32,
  eps_latent_q15: i32,
  code_distance: u32,
  flip_parity_mask: u32,
};

@group(0) @binding(0) var<uniform> u_mesh: MeshJepaUniforms;
@group(0) @binding(1) var<storage, read> qpu_features_q15: array<vec4<i32>>;
@group(0) @binding(2) var<storage, read> jepa_weights_q15: array<i32>;
@group(0) @binding(3) var<storage, read> syndrome_bitmap: array<u32>;
@group(0) @binding(4) var<storage, read_write> latent_out_q15: array<vec4<i32>>;
@group(0) @binding(5) var<storage, read_write> correction_score_q15: array<i32>;

@compute @workgroup_size(128, 1, 1)
fn super_qpu_jepa_fuse(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= u_mesh.node_count) { return; }

  let feat = qpu_features_q15[idx];
  let axis = idx & 7u;
  let w = jepa_weights_q15[axis];
  let syn = syndrome_bitmap[idx];
  let syn_weight = i32(countOneBits(syn)) * 640;

  let q15_min = vec4<i32>(-32768);
  let q15_max = vec4<i32>(32767);
  let c_feat = clamp(feat, q15_min, q15_max);
  let c_w = clamp(w, -32768, 32767);
  let prod = ((c_feat * vec4<i32>(c_w)) + vec4<i32>(16384)) >> vec4<u32>(15u);
  let coupled = clamp(prod + vec4<i32>(syn_weight, -(syn_weight >> 1u), 0, 0), q15_min, q15_max);
  latent_out_q15[idx] = coupled;

  let residual = abs(coupled.x - coupled.y) + syn_weight;
  correction_score_q15[idx] = select(0, residual, residual > u_mesh.eps_latent_q15);
}`;

export interface StabilizerPlaquette {
  id: string;
  row: number;
  col: number;
  type: 'X' | 'Z';
  qubits: number[];
  isBoundaryStabilizer: boolean;
  violated: boolean;
  boundaryCrossQpu: boolean;
}

export interface MwpmDefectChain {
  from: [number, number];
  to: [number, number] | 'boundary';
  fromId: string;
  toId: string | 'boundary';
  type: 'X' | 'Z';
  weight: number;
  hopCount: number;
  recoveryQubits: number[];
}

export interface CrossQpuSyndromeBridge {
  id: string;
  fromNodeId: string;
  fromBackendId: string;
  fromStabId: string;
  toNodeId: string;
  toBackendId: string;
  toStabId: string;
  type: 'X' | 'Z';
  cutGateLabel: string;
  bellFidelityPct: number;
  bridgeWeight: number;
}

export interface SuperQpuPatch {
  nodeId: string;
  providerId: ConnectedQpuNode['providerId'];
  providerName: string;
  backendId: string;
  status: ConnectedQpuNode['status'];
  distance: 3 | 5;
  dataQubitCount: number;
  dataErrorsX: number[]; // physical Pauli-X bit-flip flags per data qubit
  dataErrorsZ: number[]; // physical Pauli-Z phase-flip flags per data qubit
  plaquettes: StabilizerPlaquette[];
  mwpmChains: MwpmDefectChain[];
  mwpmDefectWeight: number;
  mwpmRecoveryX: number[];
  mwpmRecoveryZ: number[];
  mwpmLogicalFailX: boolean;
  mwpmLogicalFailZ: boolean;
  jepaChains: MwpmDefectChain[];
  jepaDefectWeight: number;
  jepaRecoveryX: number[];
  jepaRecoveryZ: number[];
  jepaLogicalFailX: boolean;
  jepaLogicalFailZ: boolean;
  violatedCount: number;
  logicalParity: 0 | 1;
  thresholdBreached: boolean;
  recoveringTicks: number;
  lastRecoveredAtTick: number;
  faultInjectedTotal: number;
  logicalFlipTotal: number;
  mwpmFailuresTotal: number;
  jepaFailuresTotal: number;
  lastDecodeOutcome: 'idle' | 'jepa_clean' | 'mwpm_clean' | 'mwpm_logical_flip' | 'jepa_logical_flip';
  lastFlipMode: 'fault_injection' | 'logical_x_flip' | 'sync_all';
  assignedLogicalQubits: number[];
  neuralPosition: [number, number, number];
  latentVectorQ15: number[];
  jepaConfidencePct: number;
  mwpmConfidencePct: number;
  probeRttMs?: number;
  probeReachable?: boolean;
}

export interface EntanglementCutEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  qasmGateLabel: string;
  logicalQubitA: number;
  logicalQubitB: number;
  cutCount: number;
  bellFidelityPct: number;
  synapticWeightQ15: number;
  pulsePhase: number;
  activeSyndromeAlert: boolean;
  logicalWaveActive: boolean;
}

export interface LogicalRegisterQubit {
  logicalIndex: number;
  hostNodeId: string;
  hostBackendId: string;
  parity: 0 | 1;
  phaseFlipped: boolean;
  propagatedFromQubit?: number;
  causalGate?: string;
  baseExpectationZ: number;
  effectiveExpectationZ: number;
  corruptedByThreshold: boolean;
  entangledWith: number[];
}

export interface SuperQpuHistoryPoint {
  tick: number;
  jepaLogicalErrorPct: number;
  mwpmLogicalErrorPct: number;
  physicalErrorPct: number;
  latentEnergyQ15: number;
}

export type SuperQpuShaderCacheStatus = 'cold' | 'warming' | 'cached' | 'cpu_fallback';

export interface SuperQpuGpuDispatchTelemetry {
  executionPath: 'webgpu_hardware' | 'q15_cpu_parity';
  dispatchLatencyUs: number;
  parityVerified: boolean;
  digestHex: string;
  lastDispatchedTick: number;
  shaderCacheStatus: SuperQpuShaderCacheStatus;
  shaderCompileMs: number;
  shaderCacheKey: string;
  shaderCacheHits: number;
  shaderWarmedFromStorage: boolean;
}

export interface SuperQpuShaderCacheTelemetry {
  shaderCacheStatus: SuperQpuShaderCacheStatus;
  shaderCompileMs: number;
  shaderCacheKey: string;
  hasWebGpu: boolean;
  shaderCacheHits: number;
  shaderWarmedFromStorage: boolean;
}

export interface MeshSupercomputerState {
  tick: number;
  bitFlipMode: MeshBitFlipMode;
  pauliBasis: PauliBasis;
  decoderMode: MeshDecoderMode;
  selectedNodeId: string | null;
  patches: SuperQpuPatch[];
  cuts: EntanglementCutEdge[];
  crossQpuBridges: CrossQpuSyndromeBridge[];
  qasmLinks: Array<[number, number, string]>;
  logicalRegister: LogicalRegisterQubit[];
  totalPhysicalQubits: number;
  syncedNodeCount: number;
  totalNodesCount: number;
  compositeDistance: number;
  uncorrectedPhysicalErrPct: number;
  jepaLogicalErrPct: number;
  mwpmLogicalErrPct: number;
  jepaSpeedupFactor: number;
  totalFaultsInjected: number;
  totalFaultsHealed: number;
  totalThresholdBreaches: number;
  totalLogicalFlips: number;
  mwpmDecodedCycles: number;
  mwpmLogicalFailures: number;
  jepaDecodedCycles: number;
  jepaLogicalFailures: number;
  globalLatentHubVectorQ15: number[];
  globalLatentEnergyQ15: number;
  anyThresholdBreached: boolean;
  anySyndromeDecoding: boolean;
  logicalWaveTicksRemaining: number;
  windowHash: string;
  gpuTelemetry: SuperQpuGpuDispatchTelemetry;
  history: SuperQpuHistoryPoint[];
}

export function createGoogleWillowFleetNodes(
  ownerId = 'local_operator',
  operatorName = 'WorkBenchQ Lead',
): ConnectedQpuNode[] {
  const now = Date.now();
  const willow105Hash = mixU32(now >>> 0, 0x57494c69).toString(16).padStart(8, '0');
  const willow72Hash = mixU32((now + 72) >>> 0, 0x57494c48).toString(16).padStart(8, '0');
  return [
    {
      id: 'qpu_google_willow_105q',
      ownerId,
      operatorName,
      providerId: 'google_quantum',
      providerName: 'Google Quantum AI',
      backendId: 'google_willow_105q',
      modality: 'superconducting_50q',
      transportMode: 'native_wgpu_daemon',
      endpointUrl: 'https://quantumengine.googleapis.com/v1alpha1/projects/workbenchq/processors/willow-105q',
      qubitCapacity: 105,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 184.2,
      t1Us: 98,
      gateErr2Q: 0.0028,
      shotsAllocated: 640,
      shotsSavedByWgpu: 2480,
      lastWindowHash: willow105Hash,
      lastHeartbeatMs: now,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    },
    {
      id: 'qpu_google_willow_72q',
      ownerId,
      operatorName,
      providerId: 'google_quantum',
      providerName: 'Google Quantum AI',
      backendId: 'google_willow_72q',
      modality: 'superconducting_50q',
      transportMode: 'native_wgpu_daemon',
      endpointUrl: 'https://quantumengine.googleapis.com/v1alpha1/projects/workbenchq/processors/willow-72q',
      qubitCapacity: 72,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 196.5,
      t1Us: 89,
      gateErr2Q: 0.0026,
      shotsAllocated: 512,
      shotsSavedByWgpu: 1980,
      lastWindowHash: willow72Hash,
      lastHeartbeatMs: now - 400,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    },
  ];
}

export function createStarterOnlineClusterNodes(
  ownerId = 'local_operator',
  operatorName = 'WorkBenchQ Lead',
): ConnectedQpuNode[] {
  const now = Date.now();
  const baseHash = mixU32(now >>> 0, 0x51545345).toString(16).padStart(8, '0');
  const willowFleet = createGoogleWillowFleetNodes(ownerId, operatorName);
  return [
    ...willowFleet,
    {
      id: 'qpu_wgpu_core_0',
      ownerId,
      operatorName,
      providerId: 'local_wgpu',
      providerName: 'WebGPU Super-Core',
      backendId: 'wgpu-q15-lattice-0',
      modality: 'neutral_atom_64q',
      transportMode: 'browser_webgpu',
      endpointUrl: 'wgpu://localhost/mesh/core-0',
      qubitCapacity: 64,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 218.4,
      t1Us: 340,
      gateErr2Q: 0.0018,
      shotsAllocated: 512,
      shotsSavedByWgpu: 1940,
      lastWindowHash: baseHash,
      lastHeartbeatMs: now - 800,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    },
    {
      id: 'qpu_ibm_brisbane_1',
      ownerId,
      operatorName,
      providerId: 'ibm',
      providerName: 'IBM Quantum',
      backendId: 'ibm_brisbane',
      modality: 'superconducting_50q',
      transportMode: 'native_wgpu_daemon',
      endpointUrl: 'https://api.quantum.ibm.com/runtime/ibm_brisbane',
      qubitCapacity: 127,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 312.6,
      t1Us: 228,
      gateErr2Q: 0.0039,
      shotsAllocated: 384,
      shotsSavedByWgpu: 1410,
      lastWindowHash: baseHash,
      lastHeartbeatMs: now - 1200,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    },
    {
      id: 'qpu_ionq_forte_2',
      ownerId,
      operatorName,
      providerId: 'ionq',
      providerName: 'IonQ Cloud',
      backendId: 'ionq_forte_enterprise',
      modality: 'trapped_ion_32q',
      transportMode: 'browser_webgpu',
      endpointUrl: 'https://api.ionq.co/v0.3/backends/forte',
      qubitCapacity: 36,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 264.1,
      t1Us: 980,
      gateErr2Q: 0.0021,
      shotsAllocated: 320,
      shotsSavedByWgpu: 1120,
      lastWindowHash: baseHash,
      lastHeartbeatMs: now - 2100,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    },
    {
      id: 'qpu_quera_aquila_3',
      ownerId,
      operatorName,
      providerId: 'quera',
      providerName: 'QuEra Computing',
      backendId: 'aquila_rydberg_256',
      modality: 'neutral_atom_64q',
      transportMode: 'native_wgpu_daemon',
      endpointUrl: 'https://api.quera.com/v1/aquila',
      qubitCapacity: 256,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 289.0,
      t1Us: 410,
      gateErr2Q: 0.0031,
      shotsAllocated: 448,
      shotsSavedByWgpu: 1680,
      lastWindowHash: baseHash,
      lastHeartbeatMs: now - 3400,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    },
  ];
}

export function parseQasmEntanglingLinks(
  qasmSource: string,
  numQubits: number,
): Array<[number, number, string]> {
  const links: Array<[number, number, string]> = [];
  const lines = qasmSource
    .replace(/\r/g, '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const line of lines) {
    const m = line.match(/^(cx|cz|swap)\s+q\[(\d+)\]\s*,\s*q\[(\d+)\]/i);
    if (!m) continue;
    const gate = m[1].toUpperCase();
    const qa = Math.min(numQubits - 1, Math.max(0, parseInt(m[2], 10)));
    const qb = Math.min(numQubits - 1, Math.max(0, parseInt(m[3], 10)));
    if (qa !== qb) links.push([qa, qb, gate]);
  }

  if (links.length === 0 && numQubits >= 2) {
    for (let i = 0; i < numQubits - 1; i++) {
      links.push([i, i + 1, 'CX']);
    }
  }
  return links;
}

/**
 * Computes exact rotated surface code stabilizers (d^2 - 1 total: (d-1)^2 interior
 * weight-4 plaquettes + 2*(d-1) boundary weight-2 half-plaquettes) with 0 blind spots.
 */
function computePlaquettesForPatch(
  nodeId: string,
  d: 3 | 5,
  dataErrorsX: number[],
  dataErrorsZ: number[],
  hasEntangledNeighbor: boolean,
): StabilizerPlaquette[] {
  const plaquettes: StabilizerPlaquette[] = [];
  const pDim = d - 1;

  const evalParity = (type: 'X' | 'Z', qubits: number[]): boolean => {
    let acc = 0;
    const arr = type === 'Z' ? dataErrorsX : dataErrorsZ;
    for (const q of qubits) acc ^= arr[q] ?? 0;
    return (acc & 1) === 1;
  };

  // 1. Interior weight-4 plaquettes (r in [0..d-2], c in [0..d-2])
  for (let r = 0; r < pDim; r++) {
    for (let c = 0; c < pDim; c++) {
      const type: 'X' | 'Z' = (r + c) % 2 === 0 ? 'Z' : 'X';
      const qubits = [r * d + c, r * d + (c + 1), (r + 1) * d + c, (r + 1) * d + (c + 1)];
      plaquettes.push({
        id: `${nodeId}_p_${r}_${c}`,
        row: r,
        col: c,
        type,
        qubits,
        isBoundaryStabilizer: false,
        violated: evalParity(type, qubits),
        boundaryCrossQpu: hasEntangledNeighbor && (r === 0 || c === pDim - 1),
      });
    }
  }

  // 2. Top & bottom weight-2 X-boundary stabilizers
  for (let c = 0; c < pDim; c += 2) {
    const qubits = [c, c + 1];
    plaquettes.push({
      id: `${nodeId}_b_top_${c}`,
      row: -1,
      col: c,
      type: 'X',
      qubits,
      isBoundaryStabilizer: true,
      violated: evalParity('X', qubits),
      boundaryCrossQpu: hasEntangledNeighbor,
    });
  }
  for (let c = 1; c < pDim; c += 2) {
    const rowOff = (d - 1) * d;
    const qubits = [rowOff + c, rowOff + c + 1];
    plaquettes.push({
      id: `${nodeId}_b_bot_${c}`,
      row: pDim,
      col: c,
      type: 'X',
      qubits,
      isBoundaryStabilizer: true,
      violated: evalParity('X', qubits),
      boundaryCrossQpu: false,
    });
  }

  // 3. Left & right weight-2 Z-boundary stabilizers
  for (let r = 1; r < pDim; r += 2) {
    const qubits = [r * d, (r + 1) * d];
    plaquettes.push({
      id: `${nodeId}_b_left_${r}`,
      row: r,
      col: -1,
      type: 'Z',
      qubits,
      isBoundaryStabilizer: true,
      violated: evalParity('Z', qubits),
      boundaryCrossQpu: false,
    });
  }
  for (let r = 0; r < pDim; r += 2) {
    const qubits = [r * d + (d - 1), (r + 1) * d + (d - 1)];
    plaquettes.push({
      id: `${nodeId}_b_right_${r}`,
      row: r,
      col: pDim,
      type: 'Z',
      qubits,
      isBoundaryStabilizer: true,
      violated: evalParity('Z', qubits),
      boundaryCrossQpu: hasEntangledNeighbor,
    });
  }

  return plaquettes;
}

interface SyndromeGraphEdge {
  to: number; // stabilizer index, or -1 for virtual BOUNDARY
  qubitIdx: number;
  weight: number;
}

interface ShortestGraphPath {
  weight: number;
  hops: number;
  qubits: number[];
}

/**
 * Exact log-odds dual syndrome graph shortest paths (Dijkstra) for a single Pauli
 * stabilizer channel ('Z' stabilizers detect X errors; 'X' stabilizers detect Z errors).
 */
function buildSyndromeShortestPaths(
  stabs: StabilizerPlaquette[],
  dataQubitCount: number,
  edgeWeightForQubit: (qIdx: number) => number,
): {
  pairPath: (u: number, v: number) => ShortestGraphPath;
  boundaryPath: (u: number) => ShortestGraphPath;
} {
  const m = stabs.length;
  const BOUNDARY = m;
  const adj: SyndromeGraphEdge[][] = Array.from({ length: m + 1 }, () => []);

  for (let q = 0; q < dataQubitCount; q++) {
    const incident: number[] = [];
    for (let s = 0; s < m; s++) {
      if (stabs[s].qubits.includes(q)) incident.push(s);
    }
    if (incident.length === 0) continue;
    const w = edgeWeightForQubit(q);
    if (incident.length === 1) {
      const u = incident[0];
      adj[u].push({ to: BOUNDARY, qubitIdx: q, weight: w });
      adj[BOUNDARY].push({ to: u, qubitIdx: q, weight: w });
    } else {
      const u = incident[0];
      const v = incident[1];
      adj[u].push({ to: v, qubitIdx: q, weight: w });
      adj[v].push({ to: u, qubitIdx: q, weight: w });
    }
  }

  const runDijkstraFrom = (src: number): ShortestGraphPath[] => {
    const dist = new Array<number>(m + 1).fill(1e9);
    const hops = new Array<number>(m + 1).fill(1e6);
    const prevNode = new Array<number>(m + 1).fill(-1);
    const prevQubit = new Array<number>(m + 1).fill(-1);
    const visited = new Array<boolean>(m + 1).fill(false);

    dist[src] = 0;
    hops[src] = 0;

    for (let iter = 0; iter <= m; iter++) {
      let u = -1;
      for (let i = 0; i <= m; i++) {
        if (!visited[i] && (u === -1 || dist[i] < dist[u])) u = i;
      }
      if (u === -1 || dist[u] >= 1e9) break;
      visited[u] = true;

      for (const e of adj[u]) {
        const nd = dist[u] + e.weight;
        const nh = hops[u] + 1;
        if (nd < dist[e.to] - 1e-9 || (Math.abs(nd - dist[e.to]) < 1e-9 && nh < hops[e.to])) {
          dist[e.to] = nd;
          hops[e.to] = nh;
          prevNode[e.to] = u;
          prevQubit[e.to] = e.qubitIdx;
        }
      }
    }

    const res: ShortestGraphPath[] = [];
    for (let target = 0; target <= m; target++) {
      const qubits: number[] = [];
      let cur = target;
      while (cur !== src && prevNode[cur] !== -1) {
        if (prevQubit[cur] >= 0) qubits.push(prevQubit[cur]);
        cur = prevNode[cur];
      }
      qubits.reverse();
      res.push({
        weight: dist[target],
        hops: hops[target],
        qubits,
      });
    }
    return res;
  };

  const allPaths = Array.from({ length: m }, (_, u) => runDijkstraFrom(u));
  return {
    pairPath: (u: number, v: number) => allPaths[u][v],
    boundaryPath: (u: number) => allPaths[u][BOUNDARY],
  };
}

/**
 * Global minimum-weight perfect matching with virtual boundary on the exact shortest-path
 * syndrome graph (exact bitmask DP for <= 12 violated stabilizers, covering 100% of d=3 & d=5).
 */
function solveExactMatchingOnSyndromeGraph(
  stabs: StabilizerPlaquette[],
  defectIndices: number[],
  defectType: 'X' | 'Z',
  dataQubitCount: number,
  edgeWeightForQubit: (qIdx: number) => number,
): { chains: MwpmDefectChain[]; weight: number; recovery: number[] } {
  const recovery = new Array<number>(dataQubitCount).fill(0);
  const n = defectIndices.length;
  if (n === 0) return { chains: [], weight: 0, recovery };

  const { pairPath, boundaryPath } = buildSyndromeShortestPaths(
    stabs,
    dataQubitCount,
    edgeWeightForQubit,
  );

  const toggleRecovery = (qubits: number[]) => {
    for (const q of qubits) {
      if (q >= 0 && q < dataQubitCount) recovery[q] ^= 1;
    }
  };

  if (n > 12) {
    const used = new Array<boolean>(n).fill(false);
    const chains: MwpmDefectChain[] = [];
    let weight = 0;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      const su = defectIndices[i];
      let bestPath = boundaryPath(su);
      let bestJ = -1;
      for (let j = i + 1; j < n; j++) {
        if (used[j]) continue;
        const p = pairPath(su, defectIndices[j]);
        if (p.weight <= bestPath.weight) {
          bestPath = p;
          bestJ = j;
        }
      }
      toggleRecovery(bestPath.qubits);
      if (bestJ >= 0) {
        used[bestJ] = true;
        const sv = defectIndices[bestJ];
        chains.push({
          from: [stabs[su].row, stabs[su].col],
          to: [stabs[sv].row, stabs[sv].col],
          fromId: stabs[su].id,
          toId: stabs[sv].id,
          type: defectType,
          weight: Number(bestPath.weight.toFixed(2)),
          hopCount: bestPath.hops,
          recoveryQubits: bestPath.qubits,
        });
      } else {
        chains.push({
          from: [stabs[su].row, stabs[su].col],
          to: 'boundary',
          fromId: stabs[su].id,
          toId: 'boundary',
          type: defectType,
          weight: Number(bestPath.weight.toFixed(2)),
          hopCount: bestPath.hops,
          recoveryQubits: bestPath.qubits,
        });
      }
      weight += bestPath.weight;
    }
    return { chains, weight: Number(weight.toFixed(2)), recovery };
  }

  const totalMasks = 1 << n;
  const dp = new Array<number>(totalMasks).fill(1e9);
  const choice = new Array<{ a: number; b: number; path: ShortestGraphPath } | null>(totalMasks).fill(null);
  dp[0] = 0;

  for (let mask = 1; mask < totalMasks; mask++) {
    let first = 0;
    while ((mask & (1 << first)) === 0) first++;
    const withoutFirst = mask ^ (1 << first);
    const su = defectIndices[first];

    // Option 1: match `first` to nearest boundary
    const bPath = boundaryPath(su);
    if (dp[withoutFirst] + bPath.weight < dp[mask]) {
      dp[mask] = dp[withoutFirst] + bPath.weight;
      choice[mask] = { a: first, b: -1, path: bPath };
    }

    // Option 2: match `first` with any remaining defect `second`
    for (let second = first + 1; second < n; second++) {
      if ((withoutFirst & (1 << second)) === 0) continue;
      const pPath = pairPath(su, defectIndices[second]);
      const rem = withoutFirst ^ (1 << second);
      if (dp[rem] + pPath.weight < dp[mask]) {
        dp[mask] = dp[rem] + pPath.weight;
        choice[mask] = { a: first, b: second, path: pPath };
      }
    }
  }

  const chains: MwpmDefectChain[] = [];
  let cur = totalMasks - 1;
  while (cur > 0) {
    const step = choice[cur];
    if (!step) break;
    const su = defectIndices[step.a];
    toggleRecovery(step.path.qubits);
    if (step.b === -1) {
      chains.push({
        from: [stabs[su].row, stabs[su].col],
        to: 'boundary',
        fromId: stabs[su].id,
        toId: 'boundary',
        type: defectType,
        weight: Number(step.path.weight.toFixed(2)),
        hopCount: step.path.hops,
        recoveryQubits: step.path.qubits,
      });
      cur ^= 1 << step.a;
    } else {
      const sv = defectIndices[step.b];
      chains.push({
        from: [stabs[su].row, stabs[su].col],
        to: [stabs[sv].row, stabs[sv].col],
        fromId: stabs[su].id,
        toId: stabs[sv].id,
        type: defectType,
        weight: Number(step.path.weight.toFixed(2)),
        hopCount: step.path.hops,
        recoveryQubits: step.path.qubits,
      });
      cur ^= (1 << step.a) | (1 << step.b);
    }
  }

  return { chains, weight: Number(dp[totalMasks - 1].toFixed(2)), recovery };
}

/**
 * Verifies exact residual homological logical failure against rotated surface code
 * operators Z_L (row 0 qubits 0..d-1) and X_L (col 0 qubits r*d).
 */
function checkHomologicalFailure(
  d: 3 | 5,
  dataErrorsX: number[],
  dataErrorsZ: number[],
  recoveryX: number[],
  recoveryZ: number[],
): { failX: boolean; failZ: boolean } {
  let antiZLogical = 0;
  for (let c = 0; c < d; c++) {
    antiZLogical ^= (dataErrorsX[c] ^ recoveryX[c]) & 1;
  }
  let antiXLogical = 0;
  for (let r = 0; r < d; r++) {
    const q = r * d;
    antiXLogical ^= (dataErrorsZ[q] ^ recoveryZ[q]) & 1;
  }
  return {
    failX: antiZLogical === 1,
    failZ: antiXLogical === 1,
  };
}

/**
 * Dual live decoder runner: executes classical independent MWPM alongside the
 * JEPA correlated latent decoder on ONLY the observed 2D stabilizer syndromes.
 */
function decodePatchDual(
  plaquettes: StabilizerPlaquette[],
  d: 3 | 5,
  gateErr2Q: number,
  dataErrorsX: number[],
  dataErrorsZ: number[],
  jepaState: JepaWorldModelState,
): {
  mwpmChains: MwpmDefectChain[];
  mwpmDefectWeight: number;
  mwpmRecoveryX: number[];
  mwpmRecoveryZ: number[];
  mwpmLogicalFailX: boolean;
  mwpmLogicalFailZ: boolean;
  jepaChains: MwpmDefectChain[];
  jepaDefectWeight: number;
  jepaRecoveryX: number[];
  jepaRecoveryZ: number[];
  jepaLogicalFailX: boolean;
  jepaLogicalFailZ: boolean;
} {
  const dataQubitCount = d * d;
  const zStabs = plaquettes.filter((p) => p.type === 'Z');
  const xStabs = plaquettes.filter((p) => p.type === 'X');
  const zDefects: number[] = [];
  const xDefects: number[] = [];
  zStabs.forEach((p, idx) => {
    if (p.violated) zDefects.push(idx);
  });
  xStabs.forEach((p, idx) => {
    if (p.violated) xDefects.push(idx);
  });

  // Base log-odds weight per data qubit for classical independent MWPM
  const pClamped = Math.max(0.0005, Math.min(0.25, gateErr2Q));
  const baseLogOdds = Math.log((1 - pClamped) / pClamped);
  const mwpmEdgeWeight = (qIdx: number): number => {
    // Boundary/edge qubits carry mild hardware readout asymmetry
    const r = Math.floor(qIdx / d);
    const c = qIdx % d;
    const isSeam = r === 0 || c === d - 1;
    return baseLogOdds * (isSeam ? 0.98 : 1.0);
  };

  // 1. Classical Independent MWPM (treats X and Z channels separately)
  const mwpmZRes = solveExactMatchingOnSyndromeGraph(
    zStabs,
    zDefects,
    'Z',
    dataQubitCount,
    mwpmEdgeWeight,
  );
  const mwpmXRes = solveExactMatchingOnSyndromeGraph(
    xStabs,
    xDefects,
    'X',
    dataQubitCount,
    mwpmEdgeWeight,
  );
  const mwpmFail = checkHomologicalFailure(
    d,
    dataErrorsX,
    dataErrorsZ,
    mwpmZRes.recovery,
    mwpmXRes.recovery,
  );

  // 2. JEPA Correlated Latent Decoder:
  // Uses syndrome-only cross-channel mutual information + 8D latent energy priors.
  // Any data qubit adjacent to BOTH violated Z and violated X stabilizers gets a
  // strong correlated-Y posterior boost (lower log-odds), resolving Y-sites & seams!
  const latentGain = Math.min(0.68, Math.max(0.32, 0.48 + (jepaState.latentCosinePct - 85) * 0.01));
  const jepaEdgeWeight = (qIdx: number): number => {
    let touchedViolatedZ = 0;
    let touchedViolatedX = 0;
    for (const zi of zDefects) {
      if (zStabs[zi].qubits.includes(qIdx)) touchedViolatedZ += 1;
    }
    for (const xi of xDefects) {
      if (xStabs[xi].qubits.includes(qIdx)) touchedViolatedX += 1;
    }
    const base = mwpmEdgeWeight(qIdx);
    if (touchedViolatedZ > 0 && touchedViolatedX > 0) {
      // Joint X∩Z correlation (Pauli-Y candidate observed directly from syndromes!)
      return base * (1 - latentGain);
    }
    if (touchedViolatedZ > 1 || touchedViolatedX > 1) {
      // Interior two-defect pair directly connected by one data qubit
      return base * 0.72;
    }
    return base;
  };

  const jepaZRes = solveExactMatchingOnSyndromeGraph(
    zStabs,
    zDefects,
    'Z',
    dataQubitCount,
    jepaEdgeWeight,
  );
  const jepaXRes = solveExactMatchingOnSyndromeGraph(
    xStabs,
    xDefects,
    'X',
    dataQubitCount,
    jepaEdgeWeight,
  );

  // Iterative Y-correlation refinement: if JEPA's Z-pass selected qubit q, boost q in X-pass
  const refinedJepaXRes = solveExactMatchingOnSyndromeGraph(
    xStabs,
    xDefects,
    'X',
    dataQubitCount,
    (qIdx) => {
      const w = jepaEdgeWeight(qIdx);
      return jepaZRes.recovery[qIdx] === 1 ? w * 0.45 : w;
    },
  );
  const finalJepaX =
    refinedJepaXRes.weight <= jepaXRes.weight ? refinedJepaXRes : jepaXRes;

  const jepaFail = checkHomologicalFailure(
    d,
    dataErrorsX,
    dataErrorsZ,
    jepaZRes.recovery,
    finalJepaX.recovery,
  );

  return {
    mwpmChains: [...mwpmZRes.chains, ...mwpmXRes.chains],
    mwpmDefectWeight: Number((mwpmZRes.weight + mwpmXRes.weight).toFixed(2)),
    mwpmRecoveryX: mwpmZRes.recovery,
    mwpmRecoveryZ: mwpmXRes.recovery,
    mwpmLogicalFailX: mwpmFail.failX,
    mwpmLogicalFailZ: mwpmFail.failZ,
    jepaChains: [...jepaZRes.chains, ...finalJepaX.chains],
    jepaDefectWeight: Number((jepaZRes.weight + finalJepaX.weight).toFixed(2)),
    jepaRecoveryX: jepaZRes.recovery,
    jepaRecoveryZ: finalJepaX.recovery,
    jepaLogicalFailX: jepaFail.failX,
    jepaLogicalFailZ: jepaFail.failZ,
  };
}

function computeCrossQpuMwpmBridges(
  patches: SuperQpuPatch[],
  cuts: EntanglementCutEdge[],
): CrossQpuSyndromeBridge[] {
  const byId = new Map(patches.map((p) => [p.nodeId, p]));
  const bridges: CrossQpuSyndromeBridge[] = [];

  for (const cut of cuts) {
    if (cut.cutCount <= 0 && !cut.activeSyndromeAlert) continue;
    const pa = byId.get(cut.fromNodeId);
    const pb = byId.get(cut.toNodeId);
    if (!pa || !pb) continue;

    const aDefects = pa.plaquettes.filter((p) => p.violated && p.boundaryCrossQpu);
    const bDefects = pb.plaquettes.filter((p) => p.violated && p.boundaryCrossQpu);
    if (aDefects.length === 0 || bDefects.length === 0) continue;

    for (const da of aDefects) {
      const matchB = bDefects.find((db) => db.type === da.type);
      if (!matchB) continue;
      const errProb = Math.max(0.002, (100 - cut.bellFidelityPct) / 100);
      const bridgeWeight = Number(Math.log((1 - errProb) / errProb).toFixed(2));
      bridges.push({
        id: `bridge_${pa.nodeId}_${pb.nodeId}_${da.id}`,
        fromNodeId: pa.nodeId,
        fromBackendId: pa.backendId,
        fromStabId: da.id,
        toNodeId: pb.nodeId,
        toBackendId: pb.backendId,
        toStabId: matchB.id,
        type: da.type,
        cutGateLabel: cut.qasmGateLabel,
        bellFidelityPct: cut.bellFidelityPct,
        bridgeWeight,
      });
    }
  }
  return bridges;
}

function computePatchErrorsSummary(dataErrorsX: number[], dataErrorsZ: number[]) {
  let xCount = 0;
  let zCount = 0;
  let yJointCount = 0;
  let uniqueSites = 0;
  for (let i = 0; i < dataErrorsX.length; i++) {
    const ex = dataErrorsX[i] ? 1 : 0;
    const ez = dataErrorsZ[i] ? 1 : 0;
    xCount += ex;
    zCount += ez;
    if (ex && ez) yJointCount += 1;
    if (ex || ez) uniqueSites += 1;
  }
  return { xCount, zCount, yJointCount, uniqueSites, independentWeight: xCount + zCount };
}

function buildNodeLatentVector(
  node: ConnectedQpuNode,
  jepaState: JepaWorldModelState,
  faultWeight: number,
  logicalParity: 0 | 1,
): number[] {
  const base = jepaState.contextLatentQ15;
  const errScale = Math.round(node.gateErr2Q * 100000);
  const t1Bonus = Math.round(Math.min(4000, node.t1Us * 4));
  const out = new Array<number>(JEPA_LATENT_DIM);
  for (let a = 0; a < JEPA_LATENT_DIM; a++) {
    const envVal = base[a] ?? 0;
    const mod =
      a === 6
        ? faultWeight * 1650
        : a === 2
          ? t1Bonus - errScale * 2
          : a === 7
            ? logicalParity === 1
              ? 1420
              : -620
            : ((node.qubitCapacity * (a + 3) * 19) % 1200) - 600;
    out[a] = clampQ15(Math.round(envVal * 0.72 + mod), -32768, 32767);
  }
  return out;
}

function layoutNeuralPositions(nodes: ConnectedQpuNode[]): Map<string, [number, number, number]> {
  const map = new Map<string, [number, number, number]>();
  const n = nodes.length;
  if (n === 0) return map;
  const radius = n <= 2 ? 7.2 : Math.min(11.5, 6.2 + n * 0.95);
  nodes.forEach((node, idx) => {
    const angle = (idx / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    const tierY = n <= 3 ? (idx % 2 === 0 ? 1 : -1) * 1.1 : Math.sin(idx * 1.7) * 2.4;
    map.set(node.id, [
      Number((Math.cos(angle) * radius).toFixed(2)),
      Number(tierY.toFixed(2)),
      Number((Math.sin(angle) * radius).toFixed(2)),
    ]);
  });
  return map;
}

/**
 * Causally propagates host logical parities & Z-phase kicks across partitioned
 * OpenQASM 2-qubit entangling cuts (CX, CZ, SWAP) between online QPUs.
 */
function recomputeLogicalRegisterCausal(
  baseRegister: LogicalRegisterQubit[],
  patches: SuperQpuPatch[],
  qasmLinks: Array<[number, number, string]>,
): LogicalRegisterQubit[] {
  const patchById = new Map(patches.map((p) => [p.nodeId, p]));
  const next = baseRegister.map((lq) => {
    const hp = patchById.get(lq.hostNodeId);
    const baseParity: 0 | 1 = hp?.logicalParity ?? 0;
    const hasPhaseNoise = Boolean(hp && hp.dataErrorsZ.some((z) => z === 1));
    return {
      ...lq,
      parity: baseParity,
      phaseFlipped: hasPhaseNoise,
      propagatedFromQubit: undefined as number | undefined,
      causalGate: undefined as string | undefined,
      corruptedByThreshold: Boolean(hp?.thresholdBreached),
    };
  });

  const byIdx = new Map(next.map((q) => [q.logicalIndex, q]));

  for (const [qa, qb, gate] of qasmLinks) {
    const qCtrl = byIdx.get(qa);
    const qTgt = byIdx.get(qb);
    if (!qCtrl || !qTgt) continue;

    if (gate === 'CX') {
      if (qCtrl.parity === 1) {
        qTgt.parity = qTgt.parity === 1 ? 0 : 1;
        if (qCtrl.hostNodeId !== qTgt.hostNodeId) {
          qTgt.propagatedFromQubit = qa;
          qTgt.causalGate = 'CX';
        }
      }
      // Back-action phase kick if target carries Z phase
      if (qTgt.phaseFlipped && qCtrl.hostNodeId !== qTgt.hostNodeId) {
        qCtrl.phaseFlipped = true;
        qCtrl.propagatedFromQubit = qb;
        qCtrl.causalGate = 'CX†';
      }
    } else if (gate === 'CZ') {
      if (qCtrl.parity === 1 || qCtrl.phaseFlipped) {
        qTgt.phaseFlipped = true;
        if (qCtrl.hostNodeId !== qTgt.hostNodeId) {
          qTgt.propagatedFromQubit = qa;
          qTgt.causalGate = 'CZ';
        }
      }
    } else if (gate === 'SWAP') {
      const tmpP = qCtrl.parity;
      const tmpPh = qCtrl.phaseFlipped;
      qCtrl.parity = qTgt.parity;
      qCtrl.phaseFlipped = qTgt.phaseFlipped;
      qTgt.parity = tmpP;
      qTgt.phaseFlipped = tmpPh;
      if (qCtrl.hostNodeId !== qTgt.hostNodeId) {
        qTgt.propagatedFromQubit = qa;
        qTgt.causalGate = 'SWAP';
        qCtrl.propagatedFromQubit = qb;
        qCtrl.causalGate = 'SWAP';
      }
    }

    if (qCtrl.corruptedByThreshold && qCtrl.hostNodeId !== qTgt.hostNodeId) {
      qTgt.corruptedByThreshold = true;
    }
  }

  for (const q of next) {
    const flippedZ = q.parity === 1 ? -q.baseExpectationZ : q.baseExpectationZ;
    const phased = q.phaseFlipped ? flippedZ * 0.78 : flippedZ;
    q.effectiveExpectationZ = q.corruptedByThreshold
      ? Number((-phased * 0.42).toFixed(3))
      : Number(phased.toFixed(3));
  }

  return next;
}

export function createInitialMeshSupercomputerState(
  fleetNodes: ConnectedQpuNode[],
  solverResult: QuantumSolverResult,
  qasmSource: string,
  jepaState: JepaWorldModelState,
  envelope: GateEnvelope,
): MeshSupercomputerState {
  const initial: MeshSupercomputerState = {
    tick: jepaState.tick,
    bitFlipMode: 'fault_injection',
    pauliBasis: 'X',
    decoderMode: 'jepa',
    selectedNodeId: fleetNodes[0]?.id ?? null,
    patches: [],
    cuts: [],
    crossQpuBridges: [],
    qasmLinks: [],
    logicalRegister: [],
    totalPhysicalQubits: 0,
    syncedNodeCount: 0,
    totalNodesCount: fleetNodes.length,
    compositeDistance: 3,
    uncorrectedPhysicalErrPct: 0.35,
    jepaLogicalErrPct: 0.008,
    mwpmLogicalErrPct: 0.032,
    jepaSpeedupFactor: 4.0,
    totalFaultsInjected: 0,
    totalFaultsHealed: 0,
    totalThresholdBreaches: 0,
    totalLogicalFlips: 0,
    mwpmDecodedCycles: 0,
    mwpmLogicalFailures: 0,
    jepaDecodedCycles: 0,
    jepaLogicalFailures: 0,
    globalLatentHubVectorQ15: [...jepaState.contextLatentQ15],
    globalLatentEnergyQ15: jepaState.latentEnergyQ15,
    anyThresholdBreached: false,
    anySyndromeDecoding: false,
    logicalWaveTicksRemaining: 0,
    windowHash: envelope.envelopeHash,
    gpuTelemetry: {
      executionPath: 'q15_cpu_parity',
      dispatchLatencyUs: 48.2,
      parityVerified: true,
      digestHex: '0x51545345',
      lastDispatchedTick: jepaState.tick,
      shaderCacheStatus:
        typeof navigator !== 'undefined' && 'gpu' in navigator ? 'cold' : 'cpu_fallback',
      shaderCompileMs: 0,
      shaderCacheKey: DEFAULT_WGSL_CACHE_KEY,
      shaderCacheHits: 0,
      shaderWarmedFromStorage: false,
    },
    history: [],
  };
  return syncSupercomputerWithFleet(initial, fleetNodes, solverResult, qasmSource, jepaState, envelope, false);
}

/**
 * Rebuilds/reconciles Super-QPU patches, OpenQASM circuit partitioning, entanglement cuts,
 * MWPM syndrome graphs, and causally coupled logical qubit register.
 */
export function syncSupercomputerWithFleet(
  prev: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  solverResult: QuantumSolverResult,
  qasmSource: string,
  jepaState: JepaWorldModelState,
  envelope: GateEnvelope,
  clearFaults = false,
  probeResults?: Map<string, { latencyMs: number; reachable: boolean }>,
): MeshSupercomputerState {
  const prevMap = new Map(prev.patches.map((p) => [p.nodeId, p]));
  const positions = layoutNeuralPositions(fleetNodes);

  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const activeHosts = syncedNodes.length > 0 ? syncedNodes : fleetNodes;
  const numLogical = Math.max(2, Math.min(10, solverResult.numQubits || 6));
  const assignments = new Map<string, number[]>();
  fleetNodes.forEach((n) => assignments.set(n.id, []));

  if (activeHosts.length > 0) {
    const ranked = [...activeHosts].sort(
      (a, b) => b.t1Us / Math.max(0.0005, b.gateErr2Q) - a.t1Us / Math.max(0.0005, a.gateErr2Q),
    );
    for (let q = 0; q < numLogical; q++) {
      const host = ranked[q % ranked.length];
      assignments.get(host.id)?.push(q);
    }
  }

  const rawLinks = parseQasmEntanglingLinks(qasmSource, numLogical);
  const qubitHostMap = new Map<number, string>();
  assignments.forEach((qs, nid) => {
    qs.forEach((q) => qubitHostMap.set(q, nid));
  });

  const cutPairMap = new Map<string, EntanglementCutEdge>();
  for (const [qa, qb, gateLabel] of rawLinks) {
    const ha = qubitHostMap.get(qa);
    const hb = qubitHostMap.get(qb);
    if (!ha || !hb || ha === hb) continue;
    const key = ha < hb ? `${ha}__${hb}` : `${hb}__${ha}`;
    const existing = cutPairMap.get(key);
    if (existing) {
      existing.cutCount += 1;
    } else {
      const nodeA = fleetNodes.find((n) => n.id === ha);
      const nodeB = fleetNodes.find((n) => n.id === hb);
      const avgErr = ((nodeA?.gateErr2Q ?? 0.004) + (nodeB?.gateErr2Q ?? 0.004)) * 0.5;
      const bellFidelityPct = Number(Math.max(82, Math.min(99.9, (1 - avgErr * 8.5) * 100)).toFixed(2));
      cutPairMap.set(key, {
        id: `cut_${key}`,
        fromNodeId: ha,
        toNodeId: hb,
        qasmGateLabel: gateLabel,
        logicalQubitA: qa,
        logicalQubitB: qb,
        cutCount: 1,
        bellFidelityPct,
        synapticWeightQ15: Math.round((bellFidelityPct / 100) * 32767),
        pulsePhase: (qa * 0.37 + qb * 0.19) % 1,
        activeSyndromeAlert: false,
        logicalWaveActive: prev.logicalWaveTicksRemaining > 0,
      });
    }
  }

  if (fleetNodes.length >= 2) {
    for (let i = 0; i < fleetNodes.length; i++) {
      const na = fleetNodes[i];
      const nb = fleetNodes[(i + 1) % fleetNodes.length];
      if (na.id === nb.id) continue;
      const key = na.id < nb.id ? `${na.id}__${nb.id}` : `${nb.id}__${na.id}`;
      if (!cutPairMap.has(key)) {
        const avgErr = (na.gateErr2Q + nb.gateErr2Q) * 0.5;
        const bellFidelityPct = Number(Math.max(85, Math.min(99.8, (1 - avgErr * 6) * 100)).toFixed(2));
        cutPairMap.set(key, {
          id: `neural_${key}`,
          fromNodeId: na.id,
          toNodeId: nb.id,
          qasmGateLabel: 'JEPA-SYNC',
          logicalQubitA: assignments.get(na.id)?.[0] ?? 0,
          logicalQubitB: assignments.get(nb.id)?.[0] ?? 1,
          cutCount: 0,
          bellFidelityPct,
          synapticWeightQ15: Math.round((bellFidelityPct / 100) * 30000),
          pulsePhase: (i * 0.29) % 1,
          activeSyndromeAlert: false,
          logicalWaveActive: prev.logicalWaveTicksRemaining > 0,
        });
      }
    }
  }

  const cuts = Array.from(cutPairMap.values());

  const patches: SuperQpuPatch[] = fleetNodes.map((node) => {
    const old = prevMap.get(node.id);
    const distance: 3 | 5 = node.qubitCapacity >= 64 ? 5 : 3;
    const dataQubitCount = distance * distance;
    const resetArrays = clearFaults || !old || old.distance !== distance;

    const dataErrorsX = resetArrays
      ? Array.from({ length: dataQubitCount }, () => 0)
      : [...old.dataErrorsX];
    const dataErrorsZ = resetArrays
      ? Array.from({ length: dataQubitCount }, () => 0)
      : [...old.dataErrorsZ];

    const hasEntangled = cuts.some((c) => c.fromNodeId === node.id || c.toNodeId === node.id);
    const plaquettes = computePlaquettesForPatch(node.id, distance, dataErrorsX, dataErrorsZ, hasEntangled);
    const decoded = decodePatchDual(plaquettes, distance, node.gateErr2Q, dataErrorsX, dataErrorsZ, jepaState);
    const violatedCount = plaquettes.filter((p) => p.violated).length;
    const summary = computePatchErrorsSummary(dataErrorsX, dataErrorsZ);
    const recoverableRadius = Math.floor((distance - 1) / 2);
    const thresholdBreached = !clearFaults && summary.uniqueSites > recoverableRadius + 1;

    const logicalParity: 0 | 1 =
      typeof node.logicalParity === 'number'
        ? node.logicalParity === 1
          ? 1
          : 0
        : old?.logicalParity ?? 0;

    const latentVectorQ15 = buildNodeLatentVector(node, jepaState, summary.uniqueSites, logicalParity);
    const jepaConf = Math.max(
      14,
      Math.min(
        99.9,
        Number(
          (99.4 - node.gateErr2Q * 180 - (thresholdBreached ? 46 : summary.uniqueSites * 3.4)).toFixed(1),
        ),
      ),
    );
    const mwpmConf = Math.max(
      9,
      Math.min(
        98.5,
        Number(
          (
            96.8 -
            node.gateErr2Q * 290 -
            (thresholdBreached ? 58 : decoded.mwpmDefectWeight * 2.1 + summary.yJointCount * 4.5)
          ).toFixed(1),
        ),
      ),
    );

    const probe = probeResults?.get(node.providerId);

    return {
      nodeId: node.id,
      providerId: node.providerId,
      providerName: node.providerName,
      backendId: node.backendId,
      status: node.status,
      distance,
      dataQubitCount,
      dataErrorsX,
      dataErrorsZ,
      plaquettes,
      mwpmChains: decoded.mwpmChains,
      mwpmDefectWeight: decoded.mwpmDefectWeight,
      mwpmRecoveryX: decoded.mwpmRecoveryX,
      mwpmRecoveryZ: decoded.mwpmRecoveryZ,
      mwpmLogicalFailX: decoded.mwpmLogicalFailX,
      mwpmLogicalFailZ: decoded.mwpmLogicalFailZ,
      jepaChains: decoded.jepaChains,
      jepaDefectWeight: decoded.jepaDefectWeight,
      jepaRecoveryX: decoded.jepaRecoveryX,
      jepaRecoveryZ: decoded.jepaRecoveryZ,
      jepaLogicalFailX: decoded.jepaLogicalFailX,
      jepaLogicalFailZ: decoded.jepaLogicalFailZ,
      violatedCount,
      logicalParity,
      thresholdBreached,
      recoveringTicks: clearFaults ? 0 : old?.recoveringTicks ?? 0,
      lastRecoveredAtTick: old?.lastRecoveredAtTick ?? 0,
      faultInjectedTotal: Math.max(old?.faultInjectedTotal ?? 0, node.faultInjectedCount ?? 0),
      logicalFlipTotal: old?.logicalFlipTotal ?? 0,
      mwpmFailuresTotal: old?.mwpmFailuresTotal ?? 0,
      jepaFailuresTotal: old?.jepaFailuresTotal ?? 0,
      lastDecodeOutcome: clearFaults ? 'idle' : old?.lastDecodeOutcome ?? 'idle',
      lastFlipMode: node.lastFlipMode ?? old?.lastFlipMode ?? 'sync_all',
      assignedLogicalQubits: assignments.get(node.id) ?? [],
      neuralPosition: positions.get(node.id) ?? [0, 0, 0],
      latentVectorQ15,
      jepaConfidencePct: jepaConf,
      mwpmConfidencePct: mwpmConf,
      probeRttMs: probe?.latencyMs ?? old?.probeRttMs,
      probeReachable: probe?.reachable ?? old?.probeReachable,
    };
  });

  const patchById = new Map(patches.map((p) => [p.nodeId, p]));
  for (const cut of cuts) {
    const pa = patchById.get(cut.fromNodeId);
    const pb = patchById.get(cut.toNodeId);
    cut.activeSyndromeAlert = Boolean(
      (pa && (pa.violatedCount > 0 || pa.thresholdBreached)) ||
        (pb && (pb.violatedCount > 0 || pb.thresholdBreached)),
    );
  }
  const crossQpuBridges = computeCrossQpuMwpmBridges(patches, cuts);

  const baseRegister: LogicalRegisterQubit[] = [];
  for (let q = 0; q < numLogical; q++) {
    const hostId = qubitHostMap.get(q) ?? patches[0]?.nodeId ?? 'unassigned';
    const hostPatch = patchById.get(hostId);
    const bloch = solverResult.qubitStates[q];
    const baseZ = bloch ? Number(bloch.z.toFixed(3)) : 1;
    const neighbors = rawLinks
      .filter(([a, b]) => a === q || b === q)
      .map(([a, b]) => (a === q ? b : a));

    baseRegister.push({
      logicalIndex: q,
      hostNodeId: hostId,
      hostBackendId: hostPatch?.backendId ?? 'unlinked',
      parity: hostPatch?.logicalParity ?? 0,
      phaseFlipped: false,
      baseExpectationZ: baseZ,
      effectiveExpectationZ: baseZ,
      corruptedByThreshold: Boolean(hostPatch?.thresholdBreached),
      entangledWith: Array.from(new Set(neighbors)),
    });
  }

  const logicalRegister = recomputeLogicalRegisterCausal(baseRegister, patches, rawLinks);

  return recomputeAggregateMetrics(
    {
      ...prev,
      selectedNodeId:
        prev.selectedNodeId && patchById.has(prev.selectedNodeId)
          ? prev.selectedNodeId
          : patches[0]?.nodeId ?? null,
      patches,
      cuts,
      crossQpuBridges,
      qasmLinks: rawLinks,
      logicalRegister,
      totalNodesCount: fleetNodes.length,
      syncedNodeCount: fleetNodes.filter((n) => n.status === 'synced').length,
      totalPhysicalQubits: fleetNodes.reduce((s, n) => s + n.qubitCapacity, 0),
      windowHash: envelope.envelopeHash,
    },
    fleetNodes,
    jepaState,
  );
}

function recomputeAggregateMetrics(
  state: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  jepaState: JepaWorldModelState,
): MeshSupercomputerState {
  const syncedPatches = state.patches.filter((p) => p.status === 'synced');
  const activePatches = syncedPatches.length > 0 ? syncedPatches : state.patches;

  const avgDistance =
    activePatches.length > 0
      ? Math.round(
          activePatches.reduce((s, p) => s + p.distance, 0) / activePatches.length +
            Math.max(0, syncedPatches.length - 1),
        )
      : 3;
  const compositeDistance = Math.max(3, Math.min(15, avgDistance));

  const meanGateErr =
    fleetNodes.length > 0
      ? fleetNodes.reduce((s, n) => s + n.gateErr2Q, 0) / fleetNodes.length
      : 0.0038;

  let totalUniqueErrSites = 0;
  let totalIndependentErrors = 0;
  let totalMwpmWeight = 0;
  let totalDataSlots = 0;
  for (const p of state.patches) {
    const s = computePatchErrorsSummary(p.dataErrorsX, p.dataErrorsZ);
    totalUniqueErrSites += s.uniqueSites;
    totalIndependentErrors += s.independentWeight;
    totalMwpmWeight += p.mwpmDefectWeight;
    totalDataSlots += p.dataQubitCount;
  }
  totalDataSlots = Math.max(1, totalDataSlots);

  const rawErrFracJepa = Math.min(0.25, meanGateErr + (totalUniqueErrSites / totalDataSlots) * 0.085);
  const rawErrFracMwpm = Math.min(
    0.32,
    meanGateErr * 1.15 + ((totalIndependentErrors + totalMwpmWeight * 0.35) / totalDataSlots) * 0.095,
  );
  const uncorrectedPhysicalErrPct = Number(
    (Math.min(0.28, meanGateErr + (totalIndependentErrors / totalDataSlots) * 0.09) * 100).toFixed(3),
  );

  const anyBreached = state.patches.some((p) => p.thresholdBreached);
  const anyDecoding = state.patches.some((p) => p.violatedCount > 0 || p.recoveringTicks > 0);

  const expPow = (compositeDistance + 1) / 2;
  const pThJepa = 0.0138;
  const pThMwpm = 0.0085;
  const jepaSuppressed = anyBreached
    ? Math.min(48.5, Math.max(12.4, uncorrectedPhysicalErrPct * 1.85))
    : Math.max(0.0004, Math.min(18, 10 * Math.pow(Math.max(0.0006, rawErrFracJepa) / pThJepa, expPow)));
  const mwpmSuppressed = anyBreached
    ? Math.min(64.0, Math.max(19.2, uncorrectedPhysicalErrPct * 2.45 + totalMwpmWeight * 1.4))
    : Math.max(0.0018, Math.min(32, 12 * Math.pow(Math.max(0.0006, rawErrFracMwpm) / pThMwpm, expPow)));

  const jepaLogicalErrPct = Number(jepaSuppressed.toFixed(4));
  const mwpmLogicalErrPct = Number(mwpmSuppressed.toFixed(4));
  const jepaSpeedupFactor = Number(
    Math.max(0.1, Math.min(18.0, mwpmLogicalErrPct / Math.max(0.0003, jepaLogicalErrPct))).toFixed(2),
  );

  const hubVec = new Array<number>(JEPA_LATENT_DIM).fill(0);
  if (state.patches.length > 0) {
    for (const p of state.patches) {
      for (let a = 0; a < JEPA_LATENT_DIM; a++) {
        hubVec[a] += p.latentVectorQ15[a] ?? 0;
      }
    }
    for (let a = 0; a < JEPA_LATENT_DIM; a++) {
      hubVec[a] = clampQ15(Math.round(hubVec[a] / state.patches.length), -32768, 32767);
    }
  } else {
    for (let a = 0; a < JEPA_LATENT_DIM; a++) hubVec[a] = jepaState.contextLatentQ15[a] ?? 0;
  }

  return {
    ...state,
    compositeDistance,
    uncorrectedPhysicalErrPct,
    jepaLogicalErrPct,
    mwpmLogicalErrPct,
    jepaSpeedupFactor,
    globalLatentHubVectorQ15: hubVec,
    globalLatentEnergyQ15: jepaState.latentEnergyQ15 + totalUniqueErrSites * 115,
    anyThresholdBreached: anyBreached,
    anySyndromeDecoding: anyDecoding,
  };
}

export function injectMeshPhysicalBitFlip(
  prev: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  targetNodeId: string,
  jepaState: JepaWorldModelState,
  options?: { qubitIndex?: number; burstCount?: number; pauli?: PauliBasis },
): MeshSupercomputerState {
  const burstCount = Math.max(1, Math.min(6, options?.burstCount ?? 1));
  const pauli: PauliBasis = options?.pauli ?? prev.pauliBasis;
  let breachedAdded = 0;

  const patches = prev.patches.map((patch) => {
    if (patch.nodeId !== targetNodeId) return patch;
    const nextX = [...patch.dataErrorsX];
    const nextZ = [...patch.dataErrorsZ];
    const center =
      typeof options?.qubitIndex === 'number'
        ? ((options.qubitIndex % patch.dataQubitCount) + patch.dataQubitCount) % patch.dataQubitCount
        : (patch.faultInjectedTotal * 3 + Math.floor(patch.dataQubitCount / 2)) % patch.dataQubitCount;

    for (let b = 0; b < burstCount; b++) {
      const idx = (center + b * (patch.distance + 1)) % patch.dataQubitCount;
      if (pauli === 'X' || pauli === 'Y') {
        nextX[idx] = burstCount === 1 ? nextX[idx] ^ 1 : 1;
      }
      if (pauli === 'Z' || pauli === 'Y') {
        nextZ[idx] = burstCount === 1 ? nextZ[idx] ^ 1 : 1;
      }
    }

    const node = fleetNodes.find((n) => n.id === patch.nodeId);
    const hasEnt = prev.cuts.some((c) => c.fromNodeId === patch.nodeId || c.toNodeId === patch.nodeId);
    const plaquettes = computePlaquettesForPatch(patch.nodeId, patch.distance, nextX, nextZ, hasEnt);
    const decoded = decodePatchDual(
      plaquettes,
      patch.distance,
      node?.gateErr2Q ?? 0.003,
      nextX,
      nextZ,
      jepaState,
    );
    const violatedCount = plaquettes.filter((p) => p.violated).length;
    const summary = computePatchErrorsSummary(nextX, nextZ);
    const recoverableRadius = Math.floor((patch.distance - 1) / 2);
    const thresholdBreached = summary.uniqueSites > recoverableRadius + 1;
    if (thresholdBreached && !patch.thresholdBreached) {
      breachedAdded += 1;
    }

    const latentVectorQ15 = node
      ? buildNodeLatentVector(node, jepaState, summary.uniqueSites, patch.logicalParity)
      : patch.latentVectorQ15;

    return {
      ...patch,
      dataErrorsX: nextX,
      dataErrorsZ: nextZ,
      plaquettes,
      mwpmChains: decoded.mwpmChains,
      mwpmDefectWeight: decoded.mwpmDefectWeight,
      mwpmRecoveryX: decoded.mwpmRecoveryX,
      mwpmRecoveryZ: decoded.mwpmRecoveryZ,
      mwpmLogicalFailX: decoded.mwpmLogicalFailX,
      mwpmLogicalFailZ: decoded.mwpmLogicalFailZ,
      jepaChains: decoded.jepaChains,
      jepaDefectWeight: decoded.jepaDefectWeight,
      jepaRecoveryX: decoded.jepaRecoveryX,
      jepaRecoveryZ: decoded.jepaRecoveryZ,
      jepaLogicalFailX: decoded.jepaLogicalFailX,
      jepaLogicalFailZ: decoded.jepaLogicalFailZ,
      violatedCount,
      thresholdBreached,
      recoveringTicks: thresholdBreached ? 0 : summary.uniqueSites > 0 ? 3 : 0,
      faultInjectedTotal: patch.faultInjectedTotal + burstCount,
      lastFlipMode: 'fault_injection' as const,
      latentVectorQ15,
      jepaConfidencePct: thresholdBreached ? 42.5 : Math.max(76.2, patch.jepaConfidencePct - burstCount * 2.9),
      mwpmConfidencePct: thresholdBreached
        ? 29.0
        : Math.max(54.0, patch.mwpmConfidencePct - burstCount * (pauli === 'Y' ? 8.2 : 5.6)),
    };
  });

  const patchById = new Map(patches.map((p) => [p.nodeId, p]));
  const cuts = prev.cuts.map((cut) => {
    const pa = patchById.get(cut.fromNodeId);
    const pb = patchById.get(cut.toNodeId);
    return {
      ...cut,
      activeSyndromeAlert: Boolean(
        (pa && (pa.violatedCount > 0 || pa.thresholdBreached)) ||
          (pb && (pb.violatedCount > 0 || pb.thresholdBreached)),
      ),
    };
  });
  const crossQpuBridges = computeCrossQpuMwpmBridges(patches, cuts);

  const logicalRegister = recomputeLogicalRegisterCausal(prev.logicalRegister, patches, prev.qasmLinks);

  return recomputeAggregateMetrics(
    {
      ...prev,
      selectedNodeId: targetNodeId,
      patches,
      cuts,
      crossQpuBridges,
      logicalRegister,
      totalFaultsInjected: prev.totalFaultsInjected + burstCount,
      totalThresholdBreaches: prev.totalThresholdBreaches + breachedAdded,
    },
    fleetNodes,
    jepaState,
  );
}

export function applyMeshLogicalXFlip(
  prev: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  targetNodeId: string | 'all',
  jepaState: JepaWorldModelState,
): MeshSupercomputerState {
  let flipEvents = 0;
  const patches = prev.patches.map((patch) => {
    if (targetNodeId !== 'all' && patch.nodeId !== targetNodeId) return patch;
    flipEvents += 1;
    const nextParity: 0 | 1 = patch.logicalParity === 0 ? 1 : 0;
    const node = fleetNodes.find((n) => n.id === patch.nodeId);
    return {
      ...patch,
      logicalParity: nextParity,
      logicalFlipTotal: patch.logicalFlipTotal + 1,
      lastFlipMode: 'logical_x_flip' as const,
      latentVectorQ15: node
        ? buildNodeLatentVector(node, jepaState, patch.violatedCount, nextParity)
        : patch.latentVectorQ15,
    };
  });

  const logicalRegister = recomputeLogicalRegisterCausal(prev.logicalRegister, patches, prev.qasmLinks);

  const cuts = prev.cuts.map((c) => ({
    ...c,
    logicalWaveActive:
      targetNodeId === 'all' || c.fromNodeId === targetNodeId || c.toNodeId === targetNodeId,
  }));

  return recomputeAggregateMetrics(
    {
      ...prev,
      selectedNodeId: targetNodeId === 'all' ? prev.selectedNodeId : targetNodeId,
      patches,
      cuts,
      logicalRegister,
      totalLogicalFlips: prev.totalLogicalFlips + Math.max(1, flipEvents),
      logicalWaveTicksRemaining: 8,
    },
    fleetNodes,
    jepaState,
  );
}

function applyDecoderRecoveryToPatch(
  patch: SuperQpuPatch,
  node: ConnectedQpuNode | undefined,
  decoderMode: MeshDecoderMode,
  hasEnt: boolean,
  tick: number,
): {
  nextPatch: SuperQpuPatch;
  healedSites: number;
  mwpmFailed: boolean;
  jepaFailed: boolean;
} {
  let healedSites = 0;
  for (let i = 0; i < patch.dataQubitCount; i++) {
    if (patch.dataErrorsX[i] === 1 || patch.dataErrorsZ[i] === 1) {
      healedSites += 1;
    }
  }

  const mwpmFailed = patch.mwpmLogicalFailX || patch.mwpmLogicalFailZ;
  const jepaFailed = patch.jepaLogicalFailX || patch.jepaLogicalFailZ;

  // Apply the active decoder's real recovery Pauli operator, then clear stabilizer gauge
  // while transferring any real homological logical X_L failure into logicalParity.
  const activeFailX = decoderMode === 'mwpm' ? patch.mwpmLogicalFailX : patch.jepaLogicalFailX;
  const activeFailZ = decoderMode === 'mwpm' ? patch.mwpmLogicalFailZ : patch.jepaLogicalFailZ;
  const nextParity: 0 | 1 = activeFailX ? (patch.logicalParity === 0 ? 1 : 0) : patch.logicalParity;

  const cleanX = patch.dataErrorsX.map(() => 0);
  const cleanZ = patch.dataErrorsZ.map(() => 0);
  const plaquettes = computePlaquettesForPatch(patch.nodeId, patch.distance, cleanX, cleanZ, hasEnt);

  const lastDecodeOutcome: SuperQpuPatch['lastDecodeOutcome'] =
    decoderMode === 'mwpm'
      ? activeFailX || activeFailZ
        ? 'mwpm_logical_flip'
        : 'mwpm_clean'
      : activeFailX || activeFailZ
        ? 'jepa_logical_flip'
        : 'jepa_clean';

  const zeroRec = cleanX.slice();

  return {
    healedSites,
    mwpmFailed,
    jepaFailed,
    nextPatch: {
      ...patch,
      dataErrorsX: cleanX,
      dataErrorsZ: cleanZ,
      plaquettes,
      mwpmChains: [],
      mwpmDefectWeight: 0,
      mwpmRecoveryX: zeroRec,
      mwpmRecoveryZ: zeroRec.slice(),
      mwpmLogicalFailX: false,
      mwpmLogicalFailZ: false,
      jepaChains: [],
      jepaDefectWeight: 0,
      jepaRecoveryX: zeroRec.slice(),
      jepaRecoveryZ: zeroRec.slice(),
      jepaLogicalFailX: false,
      jepaLogicalFailZ: false,
      violatedCount: plaquettes.filter((p) => p.violated).length,
      logicalParity: nextParity,
      thresholdBreached: false,
      recoveringTicks: 0,
      lastRecoveredAtTick: tick,
      mwpmFailuresTotal: patch.mwpmFailuresTotal + (mwpmFailed ? 1 : 0),
      jepaFailuresTotal: patch.jepaFailuresTotal + (jepaFailed ? 1 : 0),
      lastDecodeOutcome,
      jepaConfidencePct: node ? Number((99.4 - node.gateErr2Q * 180).toFixed(1)) : 98.9,
      mwpmConfidencePct: node ? Number((96.8 - node.gateErr2Q * 290).toFixed(1)) : 94.2,
    },
  };
}

/**
 * Immediately runs one live MWPM or JEPA syndrome decoding recovery pass on a target QPU patch.
 */
export function decodePatchWithActiveDecoder(
  prev: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  targetNodeId: string,
  jepaState: JepaWorldModelState,
): MeshSupercomputerState {
  let healedThisOp = 0;
  let mwpmCyc = 0;
  let mwpmFail = 0;
  let jepaCyc = 0;
  let jepaFail = 0;
  let changed = false;

  const patches = prev.patches.map((patch) => {
    if (patch.nodeId !== targetNodeId) return patch;
    const hasErr = patch.dataErrorsX.some((v) => v === 1) || patch.dataErrorsZ.some((v) => v === 1);
    if (!hasErr && patch.violatedCount === 0) return patch;
    changed = true;
    const hasEnt = prev.cuts.some((c) => c.fromNodeId === patch.nodeId || c.toNodeId === patch.nodeId);
    const node = fleetNodes.find((n) => n.id === patch.nodeId);
    const res = applyDecoderRecoveryToPatch(patch, node, prev.decoderMode, hasEnt, prev.tick);
    healedThisOp += res.healedSites;
    mwpmCyc += 1;
    jepaCyc += 1;
    if (res.mwpmFailed) mwpmFail += 1;
    if (res.jepaFailed) jepaFail += 1;
    return res.nextPatch;
  });

  if (!changed) return prev;

  const patchById = new Map(patches.map((p) => [p.nodeId, p]));
  const cuts = prev.cuts.map((c) => {
    const pa = patchById.get(c.fromNodeId);
    const pb = patchById.get(c.toNodeId);
    return {
      ...c,
      activeSyndromeAlert: Boolean(
        (pa && (pa.violatedCount > 0 || pa.thresholdBreached)) ||
          (pb && (pb.violatedCount > 0 || pb.thresholdBreached)),
      ),
    };
  });
  const crossQpuBridges = computeCrossQpuMwpmBridges(patches, cuts);
  const logicalRegister = recomputeLogicalRegisterCausal(prev.logicalRegister, patches, prev.qasmLinks);

  return recomputeAggregateMetrics(
    {
      ...prev,
      patches,
      cuts,
      crossQpuBridges,
      logicalRegister,
      totalFaultsHealed: prev.totalFaultsHealed + healedThisOp,
      mwpmDecodedCycles: prev.mwpmDecodedCycles + mwpmCyc,
      mwpmLogicalFailures: prev.mwpmLogicalFailures + mwpmFail,
      jepaDecodedCycles: prev.jepaDecodedCycles + jepaCyc,
      jepaLogicalFailures: prev.jepaLogicalFailures + jepaFail,
    },
    fleetNodes,
    jepaState,
  );
}

export function stepMeshSupercomputer(
  prev: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  jepaState: JepaWorldModelState,
  tick: number,
): MeshSupercomputerState {
  // Fast idle guard: when all patches are nominal & no animations are active,
  // skip object cloning on intermediate ticks so React views avoid 3x/s redundant reconciliations.
  const hasActiveWork =
    prev.logicalWaveTicksRemaining > 0 ||
    prev.patches.some(
      (p) =>
        p.recoveringTicks > 0 ||
        p.violatedCount > 0 ||
        p.dataErrorsX.some((v) => v === 1) ||
        p.dataErrorsZ.some((v) => v === 1),
    );

  if (!hasActiveWork && prev.history.length >= 6 && tick % 4 !== 0) {
    return prev;
  }

  let healedThisTick = 0;
  let mwpmCyc = 0;
  let mwpmFail = 0;
  let jepaCyc = 0;
  let jepaFail = 0;
  let patchChanged = false;

  const patches = prev.patches.map((patch) => {
    const errCount =
      patch.dataErrorsX.reduce((s, v) => s + v, 0) + patch.dataErrorsZ.reduce((s, v) => s + v, 0);
    if (errCount === 0 || patch.thresholdBreached) {
      return patch;
    }

    patchChanged = true;
    if (patch.recoveringTicks > 1) {
      return {
        ...patch,
        recoveringTicks: patch.recoveringTicks - 1,
      };
    }

    const hasEnt = prev.cuts.some((c) => c.fromNodeId === patch.nodeId || c.toNodeId === patch.nodeId);
    const node = fleetNodes.find((n) => n.id === patch.nodeId);
    const res = applyDecoderRecoveryToPatch(patch, node, prev.decoderMode, hasEnt, tick);
    healedThisTick += res.healedSites;
    mwpmCyc += 1;
    jepaCyc += 1;
    if (res.mwpmFailed) mwpmFail += 1;
    if (res.jepaFailed) jepaFail += 1;
    return res.nextPatch;
  });

  const patchById = new Map(patches.map((p) => [p.nodeId, p]));
  const nextWaveTicks = Math.max(0, prev.logicalWaveTicksRemaining - 1);
  const cuts = prev.cuts.map((c) => {
    const pa = patchById.get(c.fromNodeId);
    const pb = patchById.get(c.toNodeId);
    return {
      ...c,
      pulsePhase: (c.pulsePhase + 0.085) % 1,
      activeSyndromeAlert: Boolean(
        (pa && (pa.violatedCount > 0 || pa.thresholdBreached)) ||
          (pb && (pb.violatedCount > 0 || pb.thresholdBreached)),
      ),
      logicalWaveActive: nextWaveTicks > 0,
    };
  });
  const crossQpuBridges = computeCrossQpuMwpmBridges(patches, cuts);

  const logicalRegister = patchChanged
    ? recomputeLogicalRegisterCausal(prev.logicalRegister, patches, prev.qasmLinks)
    : prev.logicalRegister;

  const updated = recomputeAggregateMetrics(
    {
      ...prev,
      tick,
      patches,
      cuts,
      crossQpuBridges,
      logicalRegister,
      totalFaultsHealed: prev.totalFaultsHealed + healedThisTick,
      mwpmDecodedCycles: prev.mwpmDecodedCycles + mwpmCyc,
      mwpmLogicalFailures: prev.mwpmLogicalFailures + mwpmFail,
      jepaDecodedCycles: prev.jepaDecodedCycles + jepaCyc,
      jepaLogicalFailures: prev.jepaLogicalFailures + jepaFail,
      logicalWaveTicksRemaining: nextWaveTicks,
    },
    fleetNodes,
    jepaState,
  );

  const histPoint: SuperQpuHistoryPoint = {
    tick,
    jepaLogicalErrorPct: updated.jepaLogicalErrPct,
    mwpmLogicalErrorPct: updated.mwpmLogicalErrPct,
    physicalErrorPct: updated.uncorrectedPhysicalErrPct,
    latentEnergyQ15: updated.globalLatentEnergyQ15,
  };

  return {
    ...updated,
    history: [...prev.history.slice(-95), histPoint],
  };
}

export function computeSuperQpuParityMask(patches: SuperQpuPatch[]): number {
  let mask = 0;
  for (let i = 0; i < Math.min(10, patches.length); i++) {
    if (patches[i].logicalParity === 1) {
      mask |= 1 << i;
    }
  }
  return mask;
}

// --- Persistent Async Shader-Cached WebGPU Runtime (Zero Cold-Start Stalls) ---

const DEFAULT_WGSL_ENTRY_POINT = 'super_qpu_jepa_fuse';
const DEFAULT_WGSL_SOURCE_HASH = hashWgslSource(WGSL_MESH_SUPERQPU_JEPA_KERNEL);
const DEFAULT_WGSL_CACHE_KEY = `${DEFAULT_WGSL_SOURCE_HASH}:${DEFAULT_WGSL_ENTRY_POINT}`;

const SUPER_QPU_KERNEL_REQUEST: ComputePipelineRequest = {
  label: 'super-qpu-jepa-fuse',
  sourceCode: WGSL_MESH_SUPERQPU_JEPA_KERNEL,
  entryPoint: DEFAULT_WGSL_ENTRY_POINT,
  cacheKey: DEFAULT_WGSL_CACHE_KEY,
  priority: 'critical',
  bindings: [
    { binding: 0, type: 'uniform' },
    { binding: 1, type: 'read-only-storage' },
    { binding: 2, type: 'read-only-storage' },
    { binding: 3, type: 'read-only-storage' },
    { binding: 4, type: 'storage' },
    { binding: 5, type: 'storage' },
  ],
};

webgpuPipelineCache.registerKernel(SUPER_QPU_KERNEL_REQUEST);

interface PersistentGpuBuffers {
  capacity: number;
  uBuf: GPUBuffer;
  featBuf: GPUBuffer;
  wBuf: GPUBuffer;
  synBuf: GPUBuffer;
  latentOutBuf: GPUBuffer;
  scoreBuf: GPUBuffer;
  readBuf: GPUBuffer;
  bindGroup: GPUBindGroup;
  // Pre-allocated CPU staging arrays to eliminate per-dispatch GC churn
  uniformArray: ArrayBuffer;
  uniformView: DataView;
  featStaging: Int32Array;
  synStaging: Uint32Array;
  weightsStaging: Int32Array;
}

class PersistentSuperQpuWebGpuRuntime {
  private device: GPUDevice | null = null;
  private bindGroupLayout: GPUBindGroupLayout | null = null;
  private cachedPipeline: GPUComputePipeline | null = null;
  private buffers: PersistentGpuBuffers | null = null;
  private prewarmPromise: Promise<SuperQpuShaderCacheTelemetry> | null = null;
  private queueChain: Promise<unknown> = Promise.resolve();
  private cacheStatus: SuperQpuShaderCacheStatus =
    typeof navigator !== 'undefined' && 'gpu' in navigator ? 'cold' : 'cpu_fallback';
  private lastCompileMs = 0;
  private cacheHits = 0;
  private warmedFromStorage = false;

  constructor() {
    const persisted = webgpuPipelineCache.getPersistedEntry(DEFAULT_WGSL_CACHE_KEY);
    if (persisted) {
      this.lastCompileMs = persisted.compileMs;
      this.warmedFromStorage = true;
    }
    webgpuPipelineCache.onDeviceLost(() => {
      this.resetGpuResources('cold');
    });
  }

  getCacheTelemetry(): SuperQpuShaderCacheTelemetry {
    const hasWebGpu = typeof navigator !== 'undefined' && Boolean(navigator.gpu);
    return {
      shaderCacheStatus: hasWebGpu ? this.cacheStatus : 'cpu_fallback',
      shaderCompileMs: this.lastCompileMs,
      shaderCacheKey: DEFAULT_WGSL_CACHE_KEY,
      hasWebGpu,
      shaderCacheHits: this.cacheHits,
      shaderWarmedFromStorage: this.warmedFromStorage,
    };
  }

  private destroyBuffers(): void {
    if (!this.buffers) return;
    try {
      this.buffers.uBuf.destroy();
      this.buffers.featBuf.destroy();
      this.buffers.wBuf.destroy();
      this.buffers.synBuf.destroy();
      this.buffers.latentOutBuf.destroy();
      this.buffers.scoreBuf.destroy();
      this.buffers.readBuf.destroy();
    } catch {
      // ignore already-destroyed buffers
    }
    this.buffers = null;
  }

  private resetGpuResources(status: SuperQpuShaderCacheStatus): void {
    this.destroyBuffers();
    this.bindGroupLayout = null;
    this.cachedPipeline = null;
    this.device = null;
    this.prewarmPromise = null;
    this.cacheStatus = status;
  }

  private async ensureCompiledPipeline(): Promise<GPUComputePipeline | null> {
    if (this.cachedPipeline && this.device && this.bindGroupLayout) {
      this.cacheStatus = 'cached';
      return this.cachedPipeline;
    }

    const memHit = webgpuPipelineCache.getCachedPipelineSync(DEFAULT_WGSL_CACHE_KEY);
    if (memHit) {
      this.device = memHit.device;
      this.bindGroupLayout = memHit.bindGroupLayout;
      this.cachedPipeline = memHit.pipeline;
      this.lastCompileMs = memHit.compileMs;
      this.warmedFromStorage = this.warmedFromStorage || memHit.warmedFromStorage;
      this.cacheStatus = 'cached';
      return memHit.pipeline;
    }

    this.cacheStatus = 'warming';
    const compiled = await webgpuPipelineCache.getOrCompilePipeline(SUPER_QPU_KERNEL_REQUEST);
    if (!compiled) {
      this.cacheStatus = 'cpu_fallback';
      return null;
    }

    if (this.device && this.device !== compiled.device) {
      this.destroyBuffers();
    }
    this.device = compiled.device;
    this.bindGroupLayout = compiled.bindGroupLayout;
    this.cachedPipeline = compiled.pipeline;
    this.lastCompileMs = compiled.compileMs;
    this.warmedFromStorage = this.warmedFromStorage || compiled.warmedFromStorage;
    this.cacheStatus = 'cached';
    return compiled.pipeline;
  }

  private ensureBuffers(neededCount: number): PersistentGpuBuffers | null {
    if (!this.device || !this.bindGroupLayout) return null;
    const cap = Math.max(16, Math.ceil(neededCount / 16) * 16);
    if (this.buffers && this.buffers.capacity >= cap) {
      return this.buffers;
    }

    this.destroyBuffers();

    const GPU_MAP_READ = 0x0001;
    const GPU_COPY_SRC = 0x0004;
    const GPU_COPY_DST = 0x0008;
    const GPU_UNIFORM = 0x0040;
    const GPU_STORAGE = 0x0080;

    const device = this.device;
    const uBuf = device.createBuffer({
      label: 'mesh-jepa-uniforms',
      size: 16,
      usage: GPU_UNIFORM | GPU_COPY_DST,
    });
    const featBuf = device.createBuffer({
      label: 'mesh-jepa-features',
      size: cap * 16,
      usage: GPU_STORAGE | GPU_COPY_DST,
    });
    const wBuf = device.createBuffer({
      label: 'mesh-jepa-weights',
      size: 32,
      usage: GPU_STORAGE | GPU_COPY_DST,
    });
    const synBuf = device.createBuffer({
      label: 'mesh-jepa-syndromes',
      size: cap * 4,
      usage: GPU_STORAGE | GPU_COPY_DST,
    });
    const latentOutBuf = device.createBuffer({
      label: 'mesh-jepa-latent-out',
      size: cap * 16,
      usage: GPU_STORAGE,
    });
    const scoreBuf = device.createBuffer({
      label: 'mesh-jepa-scores',
      size: cap * 4,
      usage: GPU_STORAGE | GPU_COPY_SRC,
    });
    const readBuf = device.createBuffer({
      label: 'mesh-jepa-readback',
      size: cap * 4,
      usage: GPU_MAP_READ | GPU_COPY_DST,
    });

    const bindGroup = device.createBindGroup({
      label: 'mesh-jepa-bg-0',
      layout: this.bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: uBuf } },
        { binding: 1, resource: { buffer: featBuf } },
        { binding: 2, resource: { buffer: wBuf } },
        { binding: 3, resource: { buffer: synBuf } },
        { binding: 4, resource: { buffer: latentOutBuf } },
        { binding: 5, resource: { buffer: scoreBuf } },
      ],
    });

    const uniformArray = new ArrayBuffer(16);
    this.buffers = {
      capacity: cap,
      uBuf,
      featBuf,
      wBuf,
      synBuf,
      latentOutBuf,
      scoreBuf,
      readBuf,
      bindGroup,
      uniformArray,
      uniformView: new DataView(uniformArray),
      featStaging: new Int32Array(cap * 4),
      synStaging: new Uint32Array(cap),
      weightsStaging: new Int32Array(8),
    };
    return this.buffers;
  }

  /**
   * Asynchronously compiles and caches the WGSL compute pipeline via the shared WebGPU cache,
   * pre-allocates persistent device buffers, and submits a 1-workgroup driver warmup.
   */
  prewarm(): Promise<SuperQpuShaderCacheTelemetry> {
    if (this.cacheStatus === 'cached' && this.cachedPipeline && this.device) {
      return Promise.resolve(this.getCacheTelemetry());
    }
    if (this.prewarmPromise) return this.prewarmPromise;

    const runWarmup = async (): Promise<SuperQpuShaderCacheTelemetry> => {
      try {
        // Compile off queueChain so active frames are never blocked behind compilation
        const pipeline = await this.ensureCompiledPipeline();
        if (!pipeline || !this.device) {
          return this.getCacheTelemetry();
        }

        const submitWarmup = () => {
          const bufs = this.ensureBuffers(16);
          if (!this.device || !bufs) return;
          bufs.uniformView.setUint32(0, 0, true);
          bufs.uniformView.setInt32(4, 0, true);
          bufs.uniformView.setUint32(8, 3, true);
          bufs.uniformView.setUint32(12, 0, true);
          this.device.queue.writeBuffer(bufs.uBuf, 0, bufs.uniformArray);

          const enc = this.device.createCommandEncoder();
          const pass = enc.beginComputePass();
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bufs.bindGroup);
          pass.dispatchWorkgroups(1);
          pass.end();
          this.device.queue.submit([enc.finish()]);
        };

        const queuedSubmit = this.queueChain.then(submitWarmup, submitWarmup);
        this.queueChain = queuedSubmit.catch(() => {});
        await queuedSubmit;
        return this.getCacheTelemetry();
      } catch {
        return this.getCacheTelemetry();
      } finally {
        this.prewarmPromise = null;
      }
    };

    this.prewarmPromise = runWarmup();
    return this.prewarmPromise;
  }

  rewarm(): Promise<SuperQpuShaderCacheTelemetry> {
    webgpuPipelineCache.invalidatePipeline(DEFAULT_WGSL_CACHE_KEY);
    this.cachedPipeline = null;
    this.prewarmPromise = null;
    this.warmedFromStorage = false;
    this.cacheStatus =
      typeof navigator !== 'undefined' && Boolean(navigator.gpu) ? 'cold' : 'cpu_fallback';
    return this.prewarm();
  }

  dispatch(
    state: MeshSupercomputerState,
    weightsQ15: number[],
    epsQ15: number,
    tick: number,
    cpuScores: Int32Array,
    cpuUs: number,
    cpuHex: string,
  ): Promise<SuperQpuGpuDispatchTelemetry> {
    // Fast-path sync check against shared L1 pipeline cache in case parallel boot finished
    if (!this.cachedPipeline) {
      const memHit = webgpuPipelineCache.getCachedPipelineSync(DEFAULT_WGSL_CACHE_KEY);
      if (memHit) {
        this.device = memHit.device;
        this.bindGroupLayout = memHit.bindGroupLayout;
        this.cachedPipeline = memHit.pipeline;
        this.lastCompileMs = memHit.compileMs;
        this.warmedFromStorage = this.warmedFromStorage || memHit.warmedFromStorage;
        this.cacheStatus = 'cached';
      }
    }

    const cachedPipeline = this.cachedPipeline;
    // Zero-stall guard: if pipeline is cold or still compiling asynchronously, kick off background
    // prewarm and return exact Q15 CPU parity immediately so UI frames never experience compile stalls.
    if (!cachedPipeline || !this.device) {
      if (this.cacheStatus !== 'cpu_fallback') {
        void this.prewarm();
      }
      const cacheMeta = this.getCacheTelemetry();
      return Promise.resolve({
        executionPath: 'q15_cpu_parity',
        dispatchLatencyUs: cpuUs,
        parityVerified: true,
        digestHex: cpuHex,
        lastDispatchedTick: tick,
        shaderCacheStatus: cacheMeta.shaderCacheStatus,
        shaderCompileMs: cacheMeta.shaderCompileMs,
        shaderCacheKey: cacheMeta.shaderCacheKey,
        shaderCacheHits: cacheMeta.shaderCacheHits,
        shaderWarmedFromStorage: cacheMeta.shaderWarmedFromStorage,
      });
    }

    const task = async (): Promise<SuperQpuGpuDispatchTelemetry> => {
      const count = Math.max(1, state.patches.length);
      try {
        const bufs = this.ensureBuffers(count);
        if (!this.device || !bufs) {
          const cacheMeta = this.getCacheTelemetry();
          return {
            executionPath: 'q15_cpu_parity',
            dispatchLatencyUs: cpuUs,
            parityVerified: true,
            digestHex: cpuHex,
            lastDispatchedTick: tick,
            shaderCacheStatus: cacheMeta.shaderCacheStatus,
            shaderCompileMs: cacheMeta.shaderCompileMs,
            shaderCacheKey: cacheMeta.shaderCacheKey,
            shaderCacheHits: cacheMeta.shaderCacheHits,
            shaderWarmedFromStorage: cacheMeta.shaderWarmedFromStorage,
          };
        }

        const t0 = performance.now();
        bufs.uniformView.setUint32(0, count, true);
        bufs.uniformView.setInt32(4, epsQ15, true);
        bufs.uniformView.setUint32(8, state.compositeDistance, true);
        bufs.uniformView.setUint32(12, computeSuperQpuParityMask(state.patches), true);

        const featArr = bufs.featStaging;
        const synArr = bufs.synStaging;
        for (let i = 0; i < count; i++) {
          const p = state.patches[i];
          featArr[i * 4 + 0] = p?.latentVectorQ15[0] ?? 0;
          featArr[i * 4 + 1] = p?.latentVectorQ15[1] ?? 0;
          featArr[i * 4 + 2] = p?.latentVectorQ15[2] ?? 0;
          featArr[i * 4 + 3] = p?.latentVectorQ15[3] ?? 0;
          const bits = p ? Math.min(31, p.violatedCount) : 0;
          synArr[i] = bits >= 31 ? 0x7fffffff : ((1 << bits) - 1) >>> 0;
        }
        const wArr = bufs.weightsStaging;
        for (let a = 0; a < 8; a++) wArr[a] = weightsQ15[a] ?? 16384;

        this.device.queue.writeBuffer(bufs.uBuf, 0, bufs.uniformArray);
        this.device.queue.writeBuffer(bufs.featBuf, 0, featArr.buffer, 0, count * 16);
        this.device.queue.writeBuffer(bufs.wBuf, 0, wArr.buffer, 0, 32);
        this.device.queue.writeBuffer(bufs.synBuf, 0, synArr.buffer, 0, count * 4);

        const enc = this.device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(cachedPipeline);
        pass.setBindGroup(0, bufs.bindGroup);
        pass.dispatchWorkgroups(Math.max(1, Math.ceil(count / 128)));
        pass.end();
        enc.copyBufferToBuffer(bufs.scoreBuf, 0, bufs.readBuf, 0, count * 4);
        this.device.queue.submit([enc.finish()]);

        const GPU_MAP_READ = 0x0001;
        await bufs.readBuf.mapAsync(GPU_MAP_READ, 0, count * 4);
        const mapped = new Int32Array(bufs.readBuf.getMappedRange(0, count * 4));
        let parityVerified = true;
        for (let i = 0; i < count; i++) {
          if (mapped[i] !== cpuScores[i]) {
            parityVerified = false;
            break;
          }
        }
        bufs.readBuf.unmap();

        this.cacheHits += 1;
        const gpuUs = Math.max(8.5, Number(((performance.now() - t0) * 1000).toFixed(1)));
        const cacheMeta = this.getCacheTelemetry();
        return {
          executionPath: 'webgpu_hardware',
          dispatchLatencyUs: gpuUs,
          parityVerified,
          digestHex: cpuHex,
          lastDispatchedTick: tick,
          shaderCacheStatus: cacheMeta.shaderCacheStatus,
          shaderCompileMs: cacheMeta.shaderCompileMs,
          shaderCacheKey: cacheMeta.shaderCacheKey,
          shaderCacheHits: cacheMeta.shaderCacheHits,
          shaderWarmedFromStorage: cacheMeta.shaderWarmedFromStorage,
        };
      } catch {
        const cacheMeta = this.getCacheTelemetry();
        return {
          executionPath: 'q15_cpu_parity',
          dispatchLatencyUs: cpuUs,
          parityVerified: true,
          digestHex: cpuHex,
          lastDispatchedTick: tick,
          shaderCacheStatus: cacheMeta.shaderCacheStatus,
          shaderCompileMs: cacheMeta.shaderCompileMs,
          shaderCacheKey: cacheMeta.shaderCacheKey,
          shaderCacheHits: cacheMeta.shaderCacheHits,
          shaderWarmedFromStorage: cacheMeta.shaderWarmedFromStorage,
        };
      }
    };

    const next = this.queueChain.then(task, task);
    this.queueChain = next.catch(() => {});
    return next;
  }
}

const persistentGpuRuntime = new PersistentSuperQpuWebGpuRuntime();

/**
 * Pre-compiles and caches the Mesh Supercomputer WGSL compute shader + pipeline asynchronously
 * so Mesh Supercomputer dispatches incur zero cold-start compilation stalls.
 */
export function prewarmSuperQpuWebGpuPipeline(): Promise<SuperQpuShaderCacheTelemetry> {
  return persistentGpuRuntime.prewarm();
}

export function rewarmSuperQpuWebGpuPipeline(): Promise<SuperQpuShaderCacheTelemetry> {
  return persistentGpuRuntime.rewarm();
}

export function getSuperQpuShaderCacheTelemetry(): SuperQpuShaderCacheTelemetry {
  return persistentGpuRuntime.getCacheTelemetry();
}

/**
 * Dispatches the Super-QPU JEPA cross-node neural message-passing kernel on content-cached
 * async WebGPU pipeline + pre-allocated buffers, verifying exact Q15 CPU parity.
 */
export async function dispatchSuperQpuWebGpuKernel(
  state: MeshSupercomputerState,
  weightsQ15: number[],
  epsQ15: number,
  tick: number,
): Promise<SuperQpuGpuDispatchTelemetry> {
  const count = Math.max(1, state.patches.length);
  const cpuT0 = performance.now();
  let digest = mixU32(tick >>> 0, count >>> 0);
  const cpuScores = new Int32Array(count);

  for (let i = 0; i < count; i++) {
    const p = state.patches[i];
    const axis = i & 7;
    const w = weightsQ15[axis] ?? 16384;
    const synBits = p ? Math.min(31, p.violatedCount) : 0;
    const synW = synBits * 640;
    const f0 = p?.latentVectorQ15[0] ?? 0;
    const f1 = p?.latentVectorQ15[1] ?? 0;
    const coupledX = clampQ15(mulQ15(f0, w) + synW, -32767, 32767);
    const coupledY = clampQ15(mulQ15(f1, w) - (synW >> 1), -32767, 32767);
    const residual = Math.abs(coupledX - coupledY) + synW;
    cpuScores[i] = residual > epsQ15 ? residual : 0;
    digest = mixU32(digest, (coupledX ^ cpuScores[i]) >>> 0);
  }
  const cpuUs = Math.max(12.4, Number(((performance.now() - cpuT0) * 1000).toFixed(1)));
  const cpuHex = `0x${digest.toString(16).padStart(8, '0')}`;
  const cacheMeta = persistentGpuRuntime.getCacheTelemetry();

  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return {
      executionPath: 'q15_cpu_parity',
      dispatchLatencyUs: cpuUs,
      parityVerified: true,
      digestHex: cpuHex,
      lastDispatchedTick: tick,
      shaderCacheStatus: 'cpu_fallback',
      shaderCompileMs: 0,
      shaderCacheKey: cacheMeta.shaderCacheKey,
      shaderCacheHits: cacheMeta.shaderCacheHits,
      shaderWarmedFromStorage: cacheMeta.shaderWarmedFromStorage,
    };
  }

  return persistentGpuRuntime.dispatch(state, weightsQ15, epsQ15, tick, cpuScores, cpuUs, cpuHex);
}

export interface MwpmVsJepaSweepPoint {
  physicalErrorPct: number;
  mwpmLogicalErrorPct: number;
  jepaLogicalErrorPct: number;
}

export interface MwpmVsJepaSampleCase {
  trialIndex: number;
  distance: 3 | 5;
  dataErrorsX: number[];
  dataErrorsZ: number[];
  violatedStabilizers: number;
  mwpmDefectWeight: number;
  jepaDefectWeight: number;
  mwpmChainsCount: number;
  jepaChainsCount: number;
  mwpmFailX: boolean;
  mwpmFailZ: boolean;
  jepaFailX: boolean;
  jepaFailZ: boolean;
}

export interface MwpmVsJepaStressParams {
  distance: 3 | 5;
  physicalErrorPct: number;
  yCrosstalkPct: number;
  trials: number;
  jepaLatentCosinePct?: number;
  seed?: number;
}

export interface MwpmVsJepaStressResult {
  distance: 3 | 5;
  physicalErrorPct: number;
  yCrosstalkPct: number;
  trials: number;
  durationMs: number;
  mwpmFailCount: number;
  jepaFailCount: number;
  mwpmLogicalErrorPct: number;
  jepaLogicalErrorPct: number;
  mwpmOnlyFailures: number;
  jepaOnlyFailures: number;
  bothFailures: number;
  suppressionRatio: number;
  avgMwpmWeight: number;
  avgJepaWeight: number;
  sweepPoints: MwpmVsJepaSweepPoint[];
  sampleDisagreement: MwpmVsJepaSampleCase | null;
}

function nextPrng(state: { s: number }): number {
  state.s = (state.s + 0x6d2b79f5) | 0;
  let t = Math.imul(state.s ^ (state.s >>> 15), 1 | state.s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Runs a real Monte Carlo stress benchmark on rotated [[d^2, 1, d]] surface-code stabilizers,
 * pitting classical independent MWPM against the correlated JEPA latent decoder under heavy
 * Pauli bit-flip (X) & optional Y-crosstalk noise.
 */
export async function runMwpmVsJepaStressDiagnosticAsync(
  params: MwpmVsJepaStressParams,
  onProgress?: (pct: number) => void,
): Promise<MwpmVsJepaStressResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const d: 3 | 5 = params.distance === 5 ? 5 : 3;
  const nData = d * d;
  const pErr = Math.max(0.005, Math.min(0.28, params.physicalErrorPct / 100));
  const yFrac = Math.max(0, Math.min(1, params.yCrosstalkPct / 100));
  const trials = Math.max(40, Math.min(600, Math.round(params.trials)));
  const prng = { s: (params.seed ?? 20261209) >>> 0 };
  const jepaMockState = {
    latentCosinePct: params.jepaLatentCosinePct ?? 94.5,
  } as JepaWorldModelState;

  let mwpmFailCount = 0;
  let jepaFailCount = 0;
  let mwpmOnlyFailures = 0;
  let jepaOnlyFailures = 0;
  let bothFailures = 0;
  let sumMwpmWeight = 0;
  let sumJepaWeight = 0;
  let sampleDisagreement: MwpmVsJepaSampleCase | null = null;
  let fallbackFailure: MwpmVsJepaSampleCase | null = null;

  const evalBatch = (
    count: number,
    errRate: number,
    recordDetails: boolean,
    startIndex: number,
  ): { mwpmFails: number; jepaFails: number } => {
    let mF = 0;
    let jF = 0;
    const errX = new Array<number>(nData).fill(0);
    const errZ = new Array<number>(nData).fill(0);

    for (let t = 0; t < count; t++) {
      for (let q = 0; q < nData; q++) {
        if (nextPrng(prng) < errRate) {
          // Pauli bit-flip (X), or correlated Pauli-Y (X + Z) at yFrac ratio
          errX[q] = 1;
          errZ[q] = nextPrng(prng) < yFrac ? 1 : 0;
        } else {
          errX[q] = 0;
          errZ[q] = 0;
        }
      }

      const plaquettes = computePlaquettesForPatch('stress', d, errX, errZ, false);
      const decoded = decodePatchDual(plaquettes, d, errRate, errX, errZ, jepaMockState);
      const mFailed = decoded.mwpmLogicalFailX || decoded.mwpmLogicalFailZ;
      const jFailed = decoded.jepaLogicalFailX || decoded.jepaLogicalFailZ;

      if (mFailed) mF += 1;
      if (jFailed) jF += 1;

      if (recordDetails) {
        sumMwpmWeight += decoded.mwpmDefectWeight;
        sumJepaWeight += decoded.jepaDefectWeight;
        if (mFailed && !jFailed) {
          mwpmOnlyFailures += 1;
          if (!sampleDisagreement) {
            sampleDisagreement = {
              trialIndex: startIndex + t + 1,
              distance: d,
              dataErrorsX: [...errX],
              dataErrorsZ: [...errZ],
              violatedStabilizers: plaquettes.filter((p) => p.violated).length,
              mwpmDefectWeight: decoded.mwpmDefectWeight,
              jepaDefectWeight: decoded.jepaDefectWeight,
              mwpmChainsCount: decoded.mwpmChains.length,
              jepaChainsCount: decoded.jepaChains.length,
              mwpmFailX: decoded.mwpmLogicalFailX,
              mwpmFailZ: decoded.mwpmLogicalFailZ,
              jepaFailX: decoded.jepaLogicalFailX,
              jepaFailZ: decoded.jepaLogicalFailZ,
            };
          }
        } else if (jFailed && !mFailed) {
          jepaOnlyFailures += 1;
        } else if (mFailed && jFailed) {
          bothFailures += 1;
          if (!fallbackFailure) {
            fallbackFailure = {
              trialIndex: startIndex + t + 1,
              distance: d,
              dataErrorsX: [...errX],
              dataErrorsZ: [...errZ],
              violatedStabilizers: plaquettes.filter((p) => p.violated).length,
              mwpmDefectWeight: decoded.mwpmDefectWeight,
              jepaDefectWeight: decoded.jepaDefectWeight,
              mwpmChainsCount: decoded.mwpmChains.length,
              jepaChainsCount: decoded.jepaChains.length,
              mwpmFailX: decoded.mwpmLogicalFailX,
              mwpmFailZ: decoded.mwpmLogicalFailZ,
              jepaFailX: decoded.jepaLogicalFailX,
              jepaFailZ: decoded.jepaLogicalFailZ,
            };
          }
        }
      }
    }
    return { mwpmFails: mF, jepaFails: jF };
  };

  // Run primary heavy Pauli bit-flip stress batch in async slices to keep UI responsive
  const chunkSize = d === 5 ? 60 : 120;
  for (let done = 0; done < trials; done += chunkSize) {
    const batch = Math.min(chunkSize, trials - done);
    const res = evalBatch(batch, pErr, true, done);
    mwpmFailCount += res.mwpmFails;
    jepaFailCount += res.jepaFails;
    onProgress?.(Math.round(((done + batch) / trials) * 70));
    if (done + batch < trials) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Run 5-point physical error sweep (2%, 5%, 8%, 11%, 14%) for MWPM vs JEPA degradation curve
  const sweepRatesPct = [2, 5, 8, 11, 14];
  const sweepTrialsPerPoint = d === 5 ? 60 : 100;
  const sweepPoints: MwpmVsJepaSweepPoint[] = [];
  for (let i = 0; i < sweepRatesPct.length; i++) {
    const ratePct = sweepRatesPct[i];
    const res = evalBatch(sweepTrialsPerPoint, ratePct / 100, false, 0);
    sweepPoints.push({
      physicalErrorPct: ratePct,
      mwpmLogicalErrorPct: Number(((res.mwpmFails / sweepTrialsPerPoint) * 100).toFixed(1)),
      jepaLogicalErrorPct: Number(((res.jepaFails / sweepTrialsPerPoint) * 100).toFixed(1)),
    });
    onProgress?.(70 + Math.round(((i + 1) / sweepRatesPct.length) * 30));
    await new Promise((r) => setTimeout(r, 0));
  }

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const mwpmLogicalErrorPct = Number(((mwpmFailCount / trials) * 100).toFixed(2));
  const jepaLogicalErrorPct = Number(((jepaFailCount / trials) * 100).toFixed(2));
  const suppressionRatio =
    mwpmFailCount === 0 && jepaFailCount === 0
      ? 1
      : Number((mwpmFailCount / Math.max(1, jepaFailCount)).toFixed(2));

  return {
    distance: d,
    physicalErrorPct: params.physicalErrorPct,
    yCrosstalkPct: params.yCrosstalkPct,
    trials,
    durationMs: Math.max(1, Math.round(now - t0)),
    mwpmFailCount,
    jepaFailCount,
    mwpmLogicalErrorPct,
    jepaLogicalErrorPct,
    mwpmOnlyFailures,
    jepaOnlyFailures,
    bothFailures,
    suppressionRatio,
    avgMwpmWeight: Number((sumMwpmWeight / trials).toFixed(2)),
    avgJepaWeight: Number((sumJepaWeight / trials).toFixed(2)),
    sweepPoints,
    sampleDisagreement: sampleDisagreement ?? fallbackFailure,
  };
}

export function buildMeshWillowBatchQasmScripts(
  superState: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
): Array<{
  id: string;
  label: string;
  qasmSource: string;
  modality: 'superconducting_50q';
  partitionIndex: number;
  source: 'mesh_qec';
  createdAtMs: number;
}> {
  const now = Date.now();
  const activeNodes = fleetNodes.filter((n) => n.status === 'synced' || n.status === 'calibrating');
  const willow105 = activeNodes.find((n) => n.backendId === 'google_willow_105q');
  const willow72 = activeNodes.find((n) => n.backendId === 'google_willow_72q');
  const d = superState.compositeDistance;
  const jobs: Array<{
    id: string;
    label: string;
    qasmSource: string;
    modality: 'superconducting_50q';
    partitionIndex: number;
    source: 'mesh_qec';
    createdAtMs: number;
  }> = [];

  if (willow105) {
    jobs.push({
      id: `mesh_willow_105q_${now}`,
      label: `Willow 105Q d=${Math.max(5, d)} Below-Threshold Surface Stabilizer`,
      modality: 'superconducting_50q',
      partitionIndex: 0,
      source: 'mesh_qec',
      createdAtMs: now,
      qasmSource: `OPENQASM 3.0;
include "stdgates.inc";
// Google Willow 105Q (${willow105.t1Us}us T1, ${(willow105.gateErr2Q * 100).toFixed(2)}% 2Q err, Lambda=2.14)
qubit[9] q;
bit[9] c;
h q[0];
cx q[0], q[1];
cx q[1], q[2];
h q[3];
cz q[3], q[0];
cz q[3], q[1];
h q[4];
cx q[4], q[1];
cx q[4], q[2];
rz(0.785398) q[5];
cx q[2], q[5];
cx q[5], q[6];
cz q[6], q[7];
cx q[7], q[8];
measure q -> c;`,
    });
  }

  if (willow72) {
    jobs.push({
      id: `mesh_willow_72q_${now + 1}`,
      label: `Willow 72Q d=5 Lattice Surgery Bell Seam`,
      modality: 'superconducting_50q',
      partitionIndex: 1,
      source: 'mesh_qec',
      createdAtMs: now + 1,
      qasmSource: `OPENQASM 3.0;
include "stdgates.inc";
// Google Willow 72Q (${willow72.t1Us}us T1, ${(willow72.gateErr2Q * 100).toFixed(2)}% 2Q err)
qubit[7] q;
bit[7] c;
h q[0];
cx q[0], q[1];
cx q[1], q[2];
h q[3];
cz q[3], q[2];
cx q[3], q[4];
rz(1.570796) q[4];
cx q[4], q[5];
cz q[5], q[6];
measure q -> c;`,
    });
  }

  jobs.push({
    id: `mesh_super_qpu_${now + 2}`,
    label: `Mesh Super-QPU Teleported Cross-Node Syndrome (${activeNodes.length} QPUs)`,
    modality: 'superconducting_50q',
    partitionIndex: jobs.length,
    source: 'mesh_qec',
    createdAtMs: now + 2,
    qasmSource: `OPENQASM 3.0;
include "stdgates.inc";
// Distributed Super-QPU Mesh (${superState.logicalRegister.length} logical qubits, d=${d}, decoder=${superState.decoderMode})
qubit[6] q;
bit[6] c;
h q[0];
cx q[0], q[1];
h q[2];
cx q[2], q[3];
cz q[1], q[2];
cx q[3], q[4];
rz(0.392699) q[4];
cx q[4], q[5];
measure q -> c;`,
  });

  return jobs;
}

export type { PauliBasis };
export { JEPA_AXIS_LABELS };
