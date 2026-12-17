import type { JepaBusSnapshot } from './jepaFunctionBus';
import type {
  LiveQpuFleetTelemetrySnapshot,
  LiveQpuTelemetryNodeClient,
} from './liveSseClient';
import { clampQ15, mulQ15, Q15_MAX, quantizeQ15 } from './q15';
import type { CatalogCircuitScore } from './quantumComputeInsights';
import type { JepaMeshRecommendation, QpuCatalogSystem } from '../types/workbench';

export interface JepaQpuPrediction {
  systemId: string;
  affinityPct: number;
  scoreQ15: number;
  reason: string;
  liveNode?: LiveQpuTelemetryNodeClient;
}

export interface JepaMarketplacePredictionInput {
  systems: QpuCatalogSystem[];
  selectedIds: string[];
  jepaRecommendation: JepaMeshRecommendation;
  circuitScoreMap: Map<string, CatalogCircuitScore>;
  liveTelemetry: LiveQpuFleetTelemetrySnapshot | null;
  busSnapshot: JepaBusSnapshot;
  heldShotsBySystem: Record<string, number>;
  allowRoadmapQpus: boolean;
  maxMeshQpus: number;
  configuredProviders: Record<string, boolean>;
  lastDispatchSummary: string | null;
}

export interface JepaPredictedWorkflowAction {
  kind: 'add_qpu' | 'run_test' | 'open_compiler' | 'open_mesh' | 'open_4d' | 'pareto_mpc';
  label: string;
  detail: string;
  confidencePct: number;
  system?: QpuCatalogSystem;
  targetTab?: 'compiler' | 'mesh' | 'viewport';
}

export interface JepaMarketplaceForecast {
  predictionsBySystem: Map<string, JepaQpuPrediction>;
  rankedSystemIds: string[];
  topPredictedToAdd: {
    system: QpuCatalogSystem;
    affinityPct: number;
    reason: string;
  } | null;
  nextWorkflowAction: JepaPredictedWorkflowAction;
  marketSpreadPct: number;
  mpcActionLabel: string | null;
  mpcVerified: boolean;
}

/**
 * Deterministic Q15 JEPA World-Model scorer for the Quantum Compute Marketplace.
 * Blends circuit fit, active workload recommendation, live fleet Pareto telemetry,
 * mesh modality complementarity, and learned JEPA transition priors.
 */
export function buildJepaMarketplaceForecast(
  input: JepaMarketplacePredictionInput,
): JepaMarketplaceForecast {
  const liveBySystem = new Map<string, LiveQpuTelemetryNodeClient>();
  if (input.liveTelemetry?.nodes) {
    for (const node of input.liveTelemetry.nodes) {
      liveBySystem.set(node.systemId, node);
    }
  }

  const selectedModalities = new Set<string>();
  const selectedVendors = new Set<string>();
  for (const id of input.selectedIds) {
    const sys = input.systems.find((s) => s.id === id);
    if (sys) {
      selectedModalities.add(sys.hardwareModality);
      selectedVendors.add(sys.providerId);
    }
  }

  const recentBusHits = new Map<string, number>();
  for (const evt of input.busSnapshot.recentEvents.slice(0, 18)) {
    if (evt.moduleId !== 'qpus') continue;
    const match = evt.actionName.match(/^(?:select_qpu|trade_buy|probe):(.+)$/);
    if (match?.[1]) {
      recentBusHits.set(match[1], (recentBusHits.get(match[1]) ?? 0) + 1);
    }
  }

  const recRoleMap = new Map(
    input.jepaRecommendation.systemRoles.map((r) => [r.systemId, r]),
  );

  // Compute live price spread across available systems for MPC telemetry grounding
  const prices = input.systems.map((s) => {
    const live = liveBySystem.get(s.id);
    return live ? live.costPer1kShotsUsd : s.pricing.per1kShotsUsd;
  });
  const minP = Math.max(0.1, Math.min(...prices));
  const maxP = Math.max(minP, Math.max(...prices));
  const marketSpreadPct = Math.min(99, Math.round(((maxP - minP) / maxP) * 100));

  const predictionsBySystem = new Map<string, JepaQpuPrediction>();
  const scoredList: Array<{ sys: QpuCatalogSystem; pred: JepaQpuPrediction }> = [];

  for (const sys of input.systems) {
    const liveNode = liveBySystem.get(sys.id);
    const circuitScore = input.circuitScoreMap.get(sys.id);
    const recRole = recRoleMap.get(sys.id);
    const heldK = input.heldShotsBySystem[sys.id] ?? 0;
    const locked = sys.availability === 'upcoming' && !input.allowRoadmapQpus;

    // 5 normalized Q15 signals combined via canonical mulQ15 weights (summing to ~1.0 in Q15)
    const circuitQ15 = circuitScore?.feasible
      ? quantizeQ15(
          Math.min(1, circuitScore.successProbability * 0.72 + (circuitScore.onFrontier ? 0.28 : 0.08)) *
            Q15_MAX,
          0,
          Q15_MAX,
        )
      : quantizeQ15(sys.hardwareModality === 'annealing' ? 9830 : 4096, 0, Q15_MAX);

    const workloadQ15 = recRole
      ? quantizeQ15((recRole.fitScore / 100) * Q15_MAX, 0, Q15_MAX)
      : input.jepaRecommendation.recommendedSystemIds.includes(sys.id)
        ? 28000
        : quantizeQ15(
            sys.bestDomains.includes(input.jepaRecommendation.matchedDomain) ? 21500 : 12800,
            0,
            Q15_MAX,
          );

    const liveParetoNorm = liveNode
      ? Math.min(1, Math.max(0.2, liveNode.paretoScore / 100 + (liveNode.willowBelowThreshold ? 0.14 : 0)))
      : Math.max(0.25, 1 - sys.twoQubitErrorPct / 1.8);
    const telemetryQ15 = quantizeQ15(liveParetoNorm * Q15_MAX, 0, Q15_MAX);

    // Synergy bonus: complementary modality to active mesh, configured API, held shots, or bus priors
    let synergyFloat = 0.35;
    if (selectedModalities.size > 0 && !selectedModalities.has(sys.hardwareModality)) {
      synergyFloat += 0.28;
    }
    if (input.configuredProviders[sys.providerId]) synergyFloat += 0.14;
    if (heldK > 0) synergyFloat += 0.16;
    if ((recentBusHits.get(sys.id) ?? 0) > 0) synergyFloat += 0.12;
    if (input.liveTelemetry?.topParetoSystemId === sys.id) synergyFloat += 0.12;
    const synergyQ15 = quantizeQ15(Math.min(1, synergyFloat) * Q15_MAX, 0, Q15_MAX);

    const compositeQ15 = clampQ15(
      mulQ15(circuitQ15, 10486) + // 0.32
        mulQ15(workloadQ15, 10486) + // 0.32
        mulQ15(telemetryQ15, 7209) + // 0.22
        mulQ15(synergyQ15, 4588) - // 0.14
        (locked ? 6554 : 0),
      0,
      Q15_MAX,
    );

    const affinityPct = Math.max(24, Math.min(99, Math.round((compositeQ15 / Q15_MAX) * 100)));

    let reason = 'Balanced fleet fit';
    if (input.liveTelemetry?.topParetoSystemId === sys.id) {
      reason = 'Live Pareto leader';
    } else if (recRole) {
      reason = `Match ${recRole.fitScore}%`;
    } else if (circuitScore?.onFrontier) {
      reason = 'Frontier optimal';
    } else if (
      selectedModalities.size > 0 &&
      !selectedModalities.has(sys.hardwareModality) &&
      !input.selectedIds.includes(sys.id)
    ) {
      reason = 'Cross-modality mesh';
    } else if (heldK > 0) {
      reason = `${heldK}k held ready`;
    } else if (liveNode?.willowBelowThreshold) {
      reason = 'Below-threshold QEC';
    } else if (input.configuredProviders[sys.providerId]) {
      reason = 'Direct API ready';
    }

    const pred: JepaQpuPrediction = {
      systemId: sys.id,
      affinityPct,
      scoreQ15: compositeQ15,
      reason,
      liveNode,
    };
    predictionsBySystem.set(sys.id, pred);
    scoredList.push({ sys, pred });
  }

  scoredList.sort((a, b) => b.pred.scoreQ15 - a.pred.scoreQ15);

  // Best unselected eligible QPU to add next
  const canAddMore = input.selectedIds.length < input.maxMeshQpus;
  const bestCandidate = canAddMore
    ? scoredList.find(
        ({ sys }) =>
          !input.selectedIds.includes(sys.id) &&
          (input.allowRoadmapQpus || sys.availability === 'available_now'),
      )
    : undefined;

  const topPredictedToAdd = bestCandidate
    ? {
        system: bestCandidate.sys,
        affinityPct: bestCandidate.pred.affinityPct,
        reason: bestCandidate.pred.reason,
      }
    : null;

  // Determine the next workflow action predicted by JEPA transition priors + MPC
  const predictedNext = input.busSnapshot.predictedNextActions[0];
  const mpcBest = input.busSnapshot.lastMpcPlan?.bestCandidate ?? null;
  let nextWorkflowAction: JepaPredictedWorkflowAction;

  if (input.selectedIds.length === 0 && topPredictedToAdd) {
    nextWorkflowAction = {
      kind: 'add_qpu',
      label: `Add ${topPredictedToAdd.system.name.replace(/\s*\([^)]*\)/, '')}`,
      detail: `${topPredictedToAdd.affinityPct}% JEPA affinity · ${topPredictedToAdd.reason}`,
      confidencePct: topPredictedToAdd.affinityPct,
      system: topPredictedToAdd.system,
    };
  } else if (topPredictedToAdd && input.selectedIds.length < Math.min(2, input.maxMeshQpus)) {
    nextWorkflowAction = {
      kind: 'add_qpu',
      label: `Pair ${topPredictedToAdd.system.name.replace(/\s*\([^)]*\)/, '')}`,
      detail: `${topPredictedToAdd.affinityPct}% affinity · ${topPredictedToAdd.reason}`,
      confidencePct: topPredictedToAdd.affinityPct,
      system: topPredictedToAdd.system,
    };
  } else if (!input.lastDispatchSummary && input.selectedIds.length > 0) {
    nextWorkflowAction = {
      kind: 'run_test',
      label: 'Run API Calibration',
      detail: 'Test active circuit before full batch',
      confidencePct: predictedNext?.confidencePct ?? 86,
    };
  } else if (predictedNext?.moduleId === 'mesh' || mpcBest?.targetModule === 'mesh') {
    nextWorkflowAction = {
      kind: 'open_mesh',
      label: 'Launch Mesh Studio',
      detail: mpcBest?.shortLabel ?? 'Co-schedule QEC across active mesh',
      confidencePct: predictedNext?.confidencePct ?? 88,
      targetTab: 'mesh',
    };
  } else if (predictedNext?.moduleId === 'viewport') {
    nextWorkflowAction = {
      kind: 'open_4d',
      label: 'Open 4D Lattice',
      detail: 'Visualize spacetime stabilizers on mesh',
      confidencePct: predictedNext.confidencePct,
      targetTab: 'viewport',
    };
  } else {
    nextWorkflowAction = {
      kind: 'open_compiler',
      label: 'Transpile in Compiler',
      detail: 'Compile & verify circuit on selected QPUs',
      confidencePct: predictedNext?.confidencePct ?? 84,
      targetTab: 'compiler',
    };
  }

  return {
    predictionsBySystem,
    rankedSystemIds: scoredList.map((s) => s.sys.id),
    topPredictedToAdd,
    nextWorkflowAction,
    marketSpreadPct,
    mpcActionLabel: mpcBest ? `${mpcBest.shortLabel} (${mpcBest.energyDropPct.toFixed(1)}% ΔE)` : null,
    mpcVerified: Boolean(input.busSnapshot.lastMpcPlan?.ibpVerified),
  };
}
