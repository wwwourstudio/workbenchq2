import type { GateEnvelope, WikiDomainId } from '../types/workbench';
import type { AgentJepaFabricState } from './agentJepaFabric';
import type { JepaWorldModelState } from './jepaEngine';
import { clampQ15 } from './hybridEngine';

export type ChipArchitectureId =
  | 'heavy_hex'
  | 'surface_grid'
  | 'trapped_ion_qccd'
  | 'neutral_atom'
  | 'q15_systolic';

export type ChipRoutingMode = 'nearest_neighbor' | 'tunable_coupler' | 'shuttle_all_to_all';
export type ChipHeatmapLayer = 'fidelity' | 'crosstalk' | 'thermal' | 'jepa_surprise';

export interface ChipDesignSpec {
  id: string;
  name: string;
  architecture: ChipArchitectureId;
  rows: number;
  cols: number;
  codeDistance: number;
  couplerSpacingMhz: number;
  gateDurationNs: number;
  targetTempMk: number;
  defectRatePct: number;
  routingMode: ChipRoutingMode;
  jepaTuned: boolean;
  seed: number;
}

export interface ChipQubitNode {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  role: 'data' | 'ancilla' | 'systolic_mac' | 'defective';
  frequencyGhz: number;
  t1Us: number;
  readoutErrPct: number;
  thermalUw: number;
  jepaHotspotQ15: number;
}

export interface ChipCouplerEdge {
  id: string;
  from: number;
  to: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  detuningMhz: number;
  twoQubitErrPct: number;
  collision: boolean;
  crosstalkRiskPct: number;
  jepaWeightQ15: number;
}

export interface ChipAnalysisReport {
  nodes: ChipQubitNode[];
  edges: ChipCouplerEdge[];
  physicalQubits: number;
  usableQubits: number;
  defectiveQubits: number;
  logicalQubits: number;
  effectiveCodeDistance: number;
  mean2QErrPct: number;
  meanReadoutErrPct: number;
  avgT1Us: number;
  frequencyCollisions: number;
  cycleTimeNs: number;
  thermalLoadMw: number;
  coolingHeadroomMw: number;
  coolingBudgetMw: number;
  logicalErrPerCycle: number;
  thresholdRatio: number;
  yieldPct: number;
  jepaPredictedDriftQ15: number;
  jepaResilienceScore: number;
  recommendedEnvelope: Pick<
    GateEnvelope,
    'epsQ15' | 'maxSqErrQ15' | 'minMarginQ15' | 'clampAlphaQ15' | 'subEpsDriftCapQ15' | 'maxResyncTicks'
  >;
  bottlenecks: Array<{
    id: string;
    severity: 'critical' | 'warning' | 'nominal';
    title: string;
    detail: string;
  }>;
  domain: WikiDomainId;
}

export interface ChipJepaOptimizationResult {
  beforeSpec: ChipDesignSpec;
  afterSpec: ChipDesignSpec;
  beforeAnalysis: ChipAnalysisReport;
  afterAnalysis: ChipAnalysisReport;
  yieldDeltaPct: number;
  collisionDelta: number;
  logicalErrImprovementFactor: number;
  thermalSavedMw: number;
  actionsApplied: string[];
}

export interface SavedChipDesign {
  id: string;
  spec: ChipDesignSpec;
  yieldPct: number;
  logicalQubits: number;
  mean2QErrPct: number;
  updatedAtMs: number;
}

export const CHIP_ARCH_META: Record<
  ChipArchitectureId,
  {
    label: string;
    shortLabel: string;
    summary: string;
    baseT1Us: number;
    base2QErrPct: number;
    thresholdPct: number;
    coolingBudgetMw: number;
    defaultTempMk: number;
    defaultGateNs: number;
  }
> = {
  heavy_hex: {
    label: 'Superconducting Heavy-Hex QEC',
    shortLabel: 'Heavy-Hex',
    summary: 'Low-degree-3 superconducting transmon lattice minimizing frequency collisions.',
    baseT1Us: 245,
    base2QErrPct: 0.28,
    thresholdPct: 0.72,
    coolingBudgetMw: 1.85,
    defaultTempMk: 15,
    defaultGateNs: 44,
  },
  surface_grid: {
    label: '2D Planar Surface Code Array',
    shortLabel: 'Surface Grid',
    summary: 'Degree-4 planar checkerboard for rapid stabilizer cycles and tight code distance.',
    baseT1Us: 195,
    base2QErrPct: 0.34,
    thresholdPct: 0.85,
    coolingBudgetMw: 2.1,
    defaultTempMk: 15,
    defaultGateNs: 36,
  },
  trapped_ion_qccd: {
    label: 'Trapped-Ion QCCD Shuttling Zones',
    shortLabel: 'QCCD Ion',
    summary: 'All-to-all zone shuttling with ultra-long T1 coherence and sub-0.15% 2Q gates.',
    baseT1Us: 4200,
    base2QErrPct: 0.14,
    thresholdPct: 0.95,
    coolingBudgetMw: 3.4,
    defaultTempMk: 4000,
    defaultGateNs: 240,
  },
  neutral_atom: {
    label: 'Zoned Rydberg Neutral-Atom Array',
    shortLabel: 'Neutral Atom',
    summary: 'Reconfigurable optical tweezers enabling transversal qLDPC parity checks.',
    baseT1Us: 1850,
    base2QErrPct: 0.31,
    thresholdPct: 0.78,
    coolingBudgetMw: 2.8,
    defaultTempMk: 800,
    defaultGateNs: 180,
  },
  q15_systolic: {
    label: 'Deterministic Q15 JEPA Systolic Die',
    shortLabel: 'Q15 Systolic',
    summary: 'Bit-exact saturating Q15 neural inference & syndrome-decoding tile array.',
    baseT1Us: 920,
    base2QErrPct: 0.08,
    thresholdPct: 1.0,
    coolingBudgetMw: 4.5,
    defaultTempMk: 77000,
    defaultGateNs: 12,
  },
};

export const CHIP_PRESETS: Array<{
  id: string;
  label: string;
  subtitle: string;
  spec: ChipDesignSpec;
}> = [
  {
    id: 'preset_heavy_hex_65',
    label: 'Heavy-Hex d=5 Die',
    subtitle: '7×9 superconducting array · low crosstalk',
    spec: {
      id: 'preset_heavy_hex_65',
      name: 'Heron-Class Heavy-Hex d=5',
      architecture: 'heavy_hex',
      rows: 7,
      cols: 9,
      codeDistance: 5,
      couplerSpacingMhz: 58,
      gateDurationNs: 44,
      targetTempMk: 15,
      defectRatePct: 2.5,
      routingMode: 'tunable_coupler',
      jepaTuned: false,
      seed: 1042,
    },
  },
  {
    id: 'preset_surface_100',
    label: 'Surface Code 8×8',
    subtitle: 'High-density d=7 syndrome fabric',
    spec: {
      id: 'preset_surface_100',
      name: 'Planar Surface-64 d=7',
      architecture: 'surface_grid',
      rows: 8,
      cols: 8,
      codeDistance: 7,
      couplerSpacingMhz: 42,
      gateDurationNs: 34,
      targetTempMk: 15,
      defectRatePct: 3.5,
      routingMode: 'nearest_neighbor',
      jepaTuned: false,
      seed: 2088,
    },
  },
  {
    id: 'preset_qccd_ion',
    label: 'QCCD Trapped-Ion',
    subtitle: '6×6 high-fidelity shuttling zones',
    spec: {
      id: 'preset_qccd_ion',
      name: 'QCCD Zoned Shuttling Processor',
      architecture: 'trapped_ion_qccd',
      rows: 6,
      cols: 6,
      codeDistance: 5,
      couplerSpacingMhz: 84,
      gateDurationNs: 220,
      targetTempMk: 4000,
      defectRatePct: 1.0,
      routingMode: 'shuttle_all_to_all',
      jepaTuned: false,
      seed: 3190,
    },
  },
  {
    id: 'preset_neutral_qldpc',
    label: 'Rydberg qLDPC Array',
    subtitle: '8×10 reconfigurable optical array',
    spec: {
      id: 'preset_neutral_qldpc',
      name: 'Rydberg Bivariate-Bicycle qLDPC',
      architecture: 'neutral_atom',
      rows: 8,
      cols: 10,
      codeDistance: 7,
      couplerSpacingMhz: 68,
      gateDurationNs: 165,
      targetTempMk: 800,
      defectRatePct: 2.0,
      routingMode: 'shuttle_all_to_all',
      jepaTuned: false,
      seed: 4412,
    },
  },
  {
    id: 'preset_q15_systolic',
    label: 'Q15 JEPA Co-Decoder',
    subtitle: '8×8 deterministic IBP+Q15 systolic tile',
    spec: {
      id: 'preset_q15_systolic',
      name: 'Q15 Deterministic JEPA Syndrome Core',
      architecture: 'q15_systolic',
      rows: 8,
      cols: 8,
      codeDistance: 5,
      couplerSpacingMhz: 96,
      gateDurationNs: 12,
      targetTempMk: 77000,
      defectRatePct: 0.8,
      routingMode: 'tunable_coupler',
      jepaTuned: true,
      seed: 5150,
    },
  },
];

const SAVED_CHIPS_KEY = 'workbenchq_chip_designs_v1';

function deterministicUnit(seed: number, idx: number): number {
  let x = (seed ^ (idx * 2654435761)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967295;
}

export function analyzeChipDesign(
  spec: ChipDesignSpec,
  fabric?: AgentJepaFabricState | null,
  jepaState?: JepaWorldModelState | null,
): ChipAnalysisReport {
  const meta = CHIP_ARCH_META[spec.architecture];
  const rows = Math.max(3, Math.min(12, Math.round(spec.rows)));
  const cols = Math.max(3, Math.min(12, Math.round(spec.cols)));
  const jepaGenBoost = Math.min(0.18, (fabric?.generation ?? 0) * 0.015);
  const tunedFactor = spec.jepaTuned ? 0.72 : 1.0;

  const nodes: ChipQubitNode[] = [];
  const viewW = 640;
  const viewH = 400;
  const padX = 56;
  const padY = 44;
  const stepX = (viewW - padX * 2) / Math.max(1, cols - 1);
  const stepY = (viewH - padY * 2) / Math.max(1, rows - 1);

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const id = r * cols + c;
      const u1 = deterministicUnit(spec.seed, id * 3 + 1);
      const u2 = deterministicUnit(spec.seed, id * 3 + 2);
      const effectiveDefectThreshold = (spec.defectRatePct / 100) * (spec.jepaTuned ? 0.65 : 1.0);
      const isDefect = u1 < effectiveDefectThreshold;
      const isCheckerAncilla = (r + c) % 2 === 1;
      const role: ChipQubitNode['role'] = isDefect
        ? 'defective'
        : spec.architecture === 'q15_systolic'
        ? 'systolic_mac'
        : isCheckerAncilla
        ? 'ancilla'
        : 'data';

      // Harmonic 3-frequency tiling modulo pattern improved under JEPA tuning
      const freqBand = spec.jepaTuned
        ? (r * 2 + c * 3) % 5
        : (r + c) % 3;
      const baseFreq = spec.architecture === 'trapped_ion_qccd' ? 12.64 : 5.02;
      const freqJitter = (u2 - 0.5) * (spec.jepaTuned ? 0.018 : 0.045);
      const frequencyGhz = Number(
        (baseFreq + (freqBand * spec.couplerSpacingMhz) / 1000 + freqJitter).toFixed(4),
      );

      // Edge qubits lose slightly less heat; center qubits experience subtle thermal gradient
      const centerDist = Math.hypot(
        (r - (rows - 1) / 2) / Math.max(1, rows / 2),
        (c - (cols - 1) / 2) / Math.max(1, cols / 2),
      );
      const tempPenalty =
        spec.architecture === 'heavy_hex' || spec.architecture === 'surface_grid'
          ? Math.max(0.75, 1 - Math.max(0, spec.targetTempMk - 15) * 0.012)
          : 1;
      const t1Us = Number(
        (
          meta.baseT1Us *
          (0.84 + u2 * 0.32) *
          tempPenalty *
          (1 + jepaGenBoost * 0.5) *
          (spec.jepaTuned ? 1.09 : 1)
        ).toFixed(1),
      );

      const thermalUw = Number(
        (
          (spec.architecture === 'q15_systolic' ? 52 : 18) *
          (1 + (1 - Math.min(1, centerDist)) * 0.34) *
          (40 / Math.max(12, spec.gateDurationNs)) *
          (spec.jepaTuned ? 0.86 : 1)
        ).toFixed(1),
      );

      const encWeight =
        (fabric?.onlineEncQ15[id % 8] ?? jepaState?.onlineEncoderWeightsQ15[id % 8] ?? 16384) / 16384;
      const jepaHotspotQ15 = clampQ15(
        Math.round(
          (isDefect ? 26000 : (thermalUw * 140 + (1 - tempPenalty) * 9000) * tunedFactor) *
            (0.85 + encWeight * 0.2),
        ),
        120,
        32767,
      );

      const readoutErrPct = Number(
        Math.max(
          0.08,
          (spec.architecture === 'q15_systolic' ? 0.02 : 0.72) *
            (0.8 + u1 * 0.4) *
            (spec.jepaTuned ? 0.82 : 1),
        ).toFixed(2),
      );

      nodes.push({
        id,
        row: r,
        col: c,
        x: Math.round(padX + c * stepX),
        y: Math.round(padY + r * stepY),
        role,
        frequencyGhz,
        t1Us,
        readoutErrPct,
        thermalUw,
        jepaHotspotQ15,
      });
    }
  }

  const edges: ChipCouplerEdge[] = [];
  const addEdge = (a: ChipQubitNode, b: ChipQubitNode) => {
    if (a.role === 'defective' || b.role === 'defective') return;
    const detuningMhz = Number(Math.abs((a.frequencyGhz - b.frequencyGhz) * 1000).toFixed(1));
    const minSafeSpacing = spec.architecture === 'heavy_hex' ? 28 : 34;
    const collision =
      spec.architecture !== 'trapped_ion_qccd' &&
      spec.architecture !== 'q15_systolic' &&
      detuningMhz < minSafeSpacing;

    const u = deterministicUnit(spec.seed + 77, a.id * 31 + b.id);
    const gateDurationPenalty =
      spec.architecture === 'heavy_hex' || spec.architecture === 'surface_grid'
        ? Math.max(0.82, Math.min(1.65, spec.gateDurationNs / Math.max(12, meta.defaultGateNs)))
        : 1.0;
    const routingPenalty =
      spec.routingMode === 'tunable_coupler'
        ? 0.88
        : spec.routingMode === 'shuttle_all_to_all'
        ? 0.94
        : 1.0;
    const collisionPenalty = collision ? 2.15 : 1.0;
    const twoQubitErrPct = Number(
      Math.max(
        0.03,
        meta.base2QErrPct *
          (0.82 + u * 0.36) *
          gateDurationPenalty *
          routingPenalty *
          collisionPenalty *
          tunedFactor *
          (1 - jepaGenBoost * 0.35),
      ).toFixed(3),
    );
    const crosstalkRiskPct = Number(
      Math.min(99, Math.max(2, (minSafeSpacing / Math.max(6, detuningMhz)) * (collision ? 62 : 24) * tunedFactor)).toFixed(1),
    );
    edges.push({
      id: `e_${a.id}_${b.id}`,
      from: a.id,
      to: b.id,
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      detuningMhz,
      twoQubitErrPct,
      collision,
      crosstalkRiskPct,
      jepaWeightQ15: fabric?.predK1Q15[(a.id + b.id) % 8] ?? 29000,
    });
  };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      const cur = nodes[idx];
      if (c + 1 < cols) {
        // Heavy-hex drops alternating horizontal bridges in even/odd checkerboard fashion
        const keepHoriz =
          spec.architecture !== 'heavy_hex' || (r + c) % 2 === 0 || c % 2 === 0;
        if (keepHoriz) addEdge(cur, nodes[r * cols + (c + 1)]);
      }
      if (r + 1 < rows) {
        const keepVert =
          spec.architecture !== 'heavy_hex' || (r + c) % 2 === 1;
        if (keepVert) addEdge(cur, nodes[(r + 1) * cols + c]);
      }
      if (
        (spec.routingMode === 'shuttle_all_to_all' || spec.architecture === 'neutral_atom') &&
        r + 1 < rows &&
        c + 2 < cols &&
        (r + c) % 4 === 0
      ) {
        addEdge(cur, nodes[(r + 1) * cols + (c + 2)]);
      }
    }
  }

  const physicalQubits = nodes.length;
  const defectiveQubits = nodes.filter((n) => n.role === 'defective').length;
  const usableQubits = physicalQubits - defectiveQubits;
  const frequencyCollisions = edges.filter((e) => e.collision).length;

  const mean2QErrPct =
    edges.length > 0
      ? Number((edges.reduce((acc, e) => acc + e.twoQubitErrPct, 0) / edges.length).toFixed(3))
      : meta.base2QErrPct;
  const meanReadoutErrPct =
    usableQubits > 0
      ? Number(
          (
            nodes
              .filter((n) => n.role !== 'defective')
              .reduce((acc, n) => acc + n.readoutErrPct, 0) / usableQubits
          ).toFixed(2),
        )
      : 0.7;
  const avgT1Us =
    usableQubits > 0
      ? Number(
          (
            nodes
              .filter((n) => n.role !== 'defective')
              .reduce((acc, n) => acc + n.t1Us, 0) / usableQubits
          ).toFixed(1),
        )
      : meta.baseT1Us;

  const maxDistAllowed = Math.max(3, Math.min(spec.codeDistance, Math.floor(Math.sqrt(usableQubits))));
  const effectiveCodeDistance =
    maxDistAllowed % 2 === 0 ? Math.max(3, maxDistAllowed - 1) : maxDistAllowed;
  const physicalPerLogical =
    spec.architecture === 'neutral_atom'
      ? Math.max(8, effectiveCodeDistance * 3)
      : spec.architecture === 'q15_systolic'
      ? 4
      : Math.max(12, effectiveCodeDistance * effectiveCodeDistance);
  const logicalQubits = Math.max(1, Math.floor(usableQubits / physicalPerLogical));

  // Cycle time = 4 two-qubit layers + readout + decoder latency
  const cycleTimeNs = Math.round(spec.gateDurationNs * 4 + (spec.architecture === 'trapped_ion_qccd' ? 350 : 280));
  const thermalLoadMw = Number(
    (nodes.reduce((acc, n) => acc + n.thermalUw, 0) / 1000).toFixed(3),
  );
  const coolingBudgetMw = meta.coolingBudgetMw;
  const coolingHeadroomMw = Number((coolingBudgetMw - thermalLoadMw).toFixed(3));

  const thresholdRatio = Number((mean2QErrPct / meta.thresholdPct).toFixed(3));
  const expPow = (effectiveCodeDistance + 1) / 2;
  const logicalErrPerCycle = Number(
    Math.min(0.15, 0.035 * Math.pow(Math.min(1.4, Math.max(0.05, thresholdRatio)), expPow)).toExponential(2),
  );

  const collisionPenaltyPct = frequencyCollisions * 2.2;
  const thermalPenaltyPct = coolingHeadroomMw < 0 ? Math.min(25, Math.abs(coolingHeadroomMw) * 18) : 0;
  const defectPenaltyPct = (defectiveQubits / Math.max(1, physicalQubits)) * 38;
  const yieldPct = Number(
    Math.max(
      18,
      Math.min(99.6, 98.4 - collisionPenaltyPct - thermalPenaltyPct - defectPenaltyPct + (spec.jepaTuned ? 4.2 : 0)),
    ).toFixed(1),
  );

  const meanHotspot =
    nodes.length > 0
      ? Math.round(nodes.reduce((acc, n) => acc + n.jepaHotspotQ15, 0) / nodes.length)
      : 1024;
  const jepaPredictedDriftQ15 = clampQ15(
    Math.round(meanHotspot * 0.08 + frequencyCollisions * 32 + mean2QErrPct * 180),
    32,
    4096,
  );
  const jepaResilienceScore = Number(
    Math.max(25, Math.min(99.8, yieldPct * 0.72 + (1 - Math.min(1, thresholdRatio)) * 28)).toFixed(1),
  );

  const recommendedEnvelope = {
    epsQ15: clampQ15(Math.round(96 + mean2QErrPct * 110 + frequencyCollisions * 4), 64, 512),
    maxSqErrQ15: clampQ15(Math.round(1400 + frequencyCollisions * 95), 768, 4096),
    minMarginQ15: clampQ15(Math.round(640 - defectiveQubits * 16), 256, 1536),
    clampAlphaQ15: spec.architecture === 'q15_systolic' ? 20480 : 16384,
    subEpsDriftCapQ15: clampQ15(Math.round(384 + frequencyCollisions * 48), 256, 1536),
    maxResyncTicks: Math.max(4, Math.min(24, Math.round(cycleTimeNs / 65))),
  };

  const bottlenecks: ChipAnalysisReport['bottlenecks'] = [];
  if (frequencyCollisions > 0) {
    bottlenecks.push({
      id: 'freq_collisions',
      severity: frequencyCollisions >= 4 ? 'critical' : 'warning',
      title: `${frequencyCollisions} frequency-collision coupler(s)`,
      detail: `Couplers under ${spec.architecture === 'heavy_hex' ? 28 : 34} MHz detuning elevate CZ spectator crosstalk.`,
    });
  }
  if (coolingHeadroomMw < 0) {
    bottlenecks.push({
      id: 'thermal_budget',
      severity: 'critical',
      title: `Cryogenic load exceeds stage budget by ${Math.abs(coolingHeadroomMw).toFixed(2)} mW`,
      detail: `Increase gate duration, lower drive density, or activate JEPA frequency/thermal zoning.`,
    });
  }
  if (thresholdRatio >= 0.65) {
    bottlenecks.push({
      id: 'threshold_margin',
      severity: thresholdRatio >= 0.9 ? 'critical' : 'warning',
      title: `2Q error near QEC threshold (${(thresholdRatio * 100).toFixed(0)}% of threshold)`,
      detail: `Mean 2Q error (${mean2QErrPct}%) narrows logical suppression scaling at d=${effectiveCodeDistance}.`,
    });
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push({
      id: 'nominal_margin',
      severity: 'nominal',
      title: 'Sub-threshold QEC & thermal margin verified',
      detail: `${logicalQubits} logical qubit(s) at d=${effectiveCodeDistance} with ${coolingHeadroomMw.toFixed(2)} mW thermal headroom.`,
    });
  }

  return {
    nodes,
    edges,
    physicalQubits,
    usableQubits,
    defectiveQubits,
    logicalQubits,
    effectiveCodeDistance,
    mean2QErrPct,
    meanReadoutErrPct,
    avgT1Us,
    frequencyCollisions,
    cycleTimeNs,
    thermalLoadMw,
    coolingHeadroomMw,
    coolingBudgetMw,
    logicalErrPerCycle,
    thresholdRatio,
    yieldPct,
    jepaPredictedDriftQ15,
    jepaResilienceScore,
    recommendedEnvelope,
    bottlenecks,
    domain: spec.architecture === 'q15_systolic' ? 'q15_core' : 'quantum_control',
  };
}

export function optimizeChipWithJepa(
  spec: ChipDesignSpec,
  fabric?: AgentJepaFabricState | null,
  jepaState?: JepaWorldModelState | null,
): ChipJepaOptimizationResult {
  const beforeAnalysis = analyzeChipDesign(spec, fabric, jepaState);
  const actionsApplied: string[] = [];

  let nextSpacing = spec.couplerSpacingMhz;
  if (beforeAnalysis.frequencyCollisions > 0 || nextSpacing < 62) {
    nextSpacing = Math.min(110, Math.max(nextSpacing + 22, 68));
    actionsApplied.push(`Remapped 5-band harmonic frequency grid (spacing -> ${nextSpacing} MHz)`);
  }

  let nextRouting = spec.routingMode;
  if (nextRouting === 'nearest_neighbor' && beforeAnalysis.thresholdRatio > 0.4) {
    nextRouting = 'tunable_coupler';
    actionsApplied.push('Upgraded static couplers to flux-tunable adiabatic couplers');
  }

  let nextGateNs = spec.gateDurationNs;
  if (beforeAnalysis.coolingHeadroomMw < 0.15 && nextGateNs < 56) {
    nextGateNs = Math.min(64, Math.round(nextGateNs * 1.18));
    actionsApplied.push(`Extended gate pulse envelope to ${nextGateNs} ns to reclaim cryo headroom`);
  }

  let nextDist = spec.codeDistance;
  if (beforeAnalysis.thresholdRatio < 0.45 && spec.rows * spec.cols >= 64 && nextDist < 7) {
    nextDist = 7;
    actionsApplied.push('Increased surface code distance target to d=7 under improved threshold ratio');
  }

  actionsApplied.push(
    `Applied JEPA Gen #${fabric?.generation ?? 0} defect-avoidance syndrome routing & Q15 clamp prior`,
  );

  const afterSpec: ChipDesignSpec = {
    ...spec,
    couplerSpacingMhz: nextSpacing,
    routingMode: nextRouting,
    gateDurationNs: nextGateNs,
    codeDistance: nextDist,
    jepaTuned: true,
    seed: spec.seed + 17,
  };
  const afterAnalysis = analyzeChipDesign(afterSpec, fabric, jepaState);

  return {
    beforeSpec: spec,
    afterSpec,
    beforeAnalysis,
    afterAnalysis,
    yieldDeltaPct: Number((afterAnalysis.yieldPct - beforeAnalysis.yieldPct).toFixed(1)),
    collisionDelta: afterAnalysis.frequencyCollisions - beforeAnalysis.frequencyCollisions,
    logicalErrImprovementFactor: Number(
      (beforeAnalysis.logicalErrPerCycle / Math.max(1e-12, afterAnalysis.logicalErrPerCycle)).toFixed(2),
    ),
    thermalSavedMw: Number((beforeAnalysis.thermalLoadMw - afterAnalysis.thermalLoadMw).toFixed(3)),
    actionsApplied,
  };
}

export function synthesizeChipOpenQasm(
  spec: ChipDesignSpec,
  analysis: ChipAnalysisReport,
): string {
  const usable = analysis.nodes.filter((n) => n.role !== 'defective').slice(0, 8);
  const qCount = Math.max(4, Math.min(8, usable.length));
  const idMap = new Map<number, number>();
  usable.forEach((n, idx) => idMap.set(n.id, idx));

  const entangleLines: string[] = [];
  for (const e of analysis.edges) {
    const a = idMap.get(e.from);
    const b = idMap.get(e.to);
    if (a !== undefined && b !== undefined && !e.collision) {
      entangleLines.push(`cx q[${a}], q[${b}];`);
      if (entangleLines.length >= 8) break;
    }
  }
  if (entangleLines.length === 0) {
    for (let i = 0; i < qCount - 1; i += 1) {
      entangleLines.push(`cx q[${i}], q[${i + 1}];`);
    }
  }

  return [
    'OPENQASM 3.0;',
    'include "stdgates.inc";',
    `// Chip Blueprint: ${spec.name} (${CHIP_ARCH_META[spec.architecture].shortLabel})`,
    `// Yield: ${analysis.yieldPct}% · 2Q err: ${analysis.mean2QErrPct}% · Collisions: ${analysis.frequencyCollisions}`,
    `qubit[${qCount}] q;`,
    `bit[${qCount}] c;`,
    'for int i in [0:1:' + (qCount - 1) + '] {',
    '  h q[i];',
    '}',
    ...entangleLines,
    `rz(${(analysis.mean2QErrPct * 0.08).toFixed(4)}) q[0];`,
    'c = measure q;',
  ].join('\n');
}

export function buildChipResearchPrompt(
  spec: ChipDesignSpec,
  analysis: ChipAnalysisReport,
): string {
  const arch = CHIP_ARCH_META[spec.architecture];
  const topIssue = analysis.bottlenecks[0];
  return [
    `Analyze and optimize quantum chip floorplan "${spec.name}" (${arch.label}, ${spec.rows}×${spec.cols} array, ${analysis.usableQubits}/${analysis.physicalQubits} usable qubits, effective code distance d=${analysis.effectiveCodeDistance}).`,
    `Observed telemetry: mean 2Q gate error ${analysis.mean2QErrPct}%, avg T1 ${analysis.avgT1Us} µs, ${analysis.frequencyCollisions} frequency collisions, thermal load ${analysis.thermalLoadMw} mW / ${analysis.coolingBudgetMw} mW budget, logical error ${analysis.logicalErrPerCycle}/cycle, yield ${analysis.yieldPct}%.`,
    topIssue ? `Primary bottleneck: ${topIssue.title} — ${topIssue.detail}` : '',
    `Propose coupler frequency allocation, syndrome scheduling, and Q15 JEPA envelope bounds (epsQ15=${analysis.recommendedEnvelope.epsQ15}, maxSqErrQ15=${analysis.recommendedEnvelope.maxSqErrQ15}) to maximize logical fidelity per milliwatt.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildChipFormalMarkdown(
  spec: ChipDesignSpec,
  analysis: ChipAnalysisReport,
): string {
  const arch = CHIP_ARCH_META[spec.architecture];
  return [
    `# Chip Design Specification: ${spec.name}`,
    '',
    `- **Architecture**: ${arch.label}`,
    `- **Geometry**: ${spec.rows} × ${spec.cols} (${analysis.usableQubits} usable / ${analysis.physicalQubits} physical nodes, ${analysis.defectiveQubits} defective)`,
    `- **Logical Capacity**: ${analysis.logicalQubits} logical qubits at distance d=${analysis.effectiveCodeDistance}`,
    `- **Mean 2Q Gate Error**: ${analysis.mean2QErrPct}% (threshold ratio ${analysis.thresholdRatio})`,
    `- **Logical Error Rate / Cycle**: ${analysis.logicalErrPerCycle}`,
    `- **Frequency Collisions**: ${analysis.frequencyCollisions} (spacing ${spec.couplerSpacingMhz} MHz)`,
    `- **Cryogenic Thermal Budget**: ${analysis.thermalLoadMw} mW / ${analysis.coolingBudgetMw} mW (${analysis.coolingHeadroomMw >= 0 ? `+${analysis.coolingHeadroomMw} mW headroom` : `${analysis.coolingHeadroomMw} mW deficit`})`,
    `- **Predicted Die Yield**: ${analysis.yieldPct}%`,
    `- **JEPA Tune Status**: ${spec.jepaTuned ? 'JEPA-Optimized' : 'Baseline'} (Resilience ${analysis.jepaResilienceScore}%, Predicted Q15 Drift ${analysis.jepaPredictedDriftQ15})`,
    '',
    '## Recommended Q15 GateEnvelope Bounds',
    `- epsQ15: ${analysis.recommendedEnvelope.epsQ15}`,
    `- maxSqErrQ15: ${analysis.recommendedEnvelope.maxSqErrQ15}`,
    `- minMarginQ15: ${analysis.recommendedEnvelope.minMarginQ15}`,
    `- clampAlphaQ15: ${analysis.recommendedEnvelope.clampAlphaQ15}`,
    `- subEpsDriftCapQ15: ${analysis.recommendedEnvelope.subEpsDriftCapQ15}`,
    `- maxResyncTicks: ${analysis.recommendedEnvelope.maxResyncTicks}`,
    '',
    '## Benchmark Parity Circuit',
    '```qasm',
    synthesizeChipOpenQasm(spec, analysis),
    '```',
  ].join('\n');
}

export function loadSavedChipDesigns(): SavedChipDesign[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(SAVED_CHIPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedChipDesign[]).slice(0, 24) : [];
  } catch {
    return [];
  }
}

export function saveChipDesign(
  spec: ChipDesignSpec,
  analysis: ChipAnalysisReport,
): SavedChipDesign[] {
  const nextEntry: SavedChipDesign = {
    id: spec.id || `chip_${Date.now().toString(36)}`,
    spec: { ...spec },
    yieldPct: analysis.yieldPct,
    logicalQubits: analysis.logicalQubits,
    mean2QErrPct: analysis.mean2QErrPct,
    updatedAtMs: Date.now(),
  };
  const existing = loadSavedChipDesigns().filter((d) => d.spec.name !== spec.name);
  const next = [nextEntry, ...existing].slice(0, 24);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SAVED_CHIPS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}
