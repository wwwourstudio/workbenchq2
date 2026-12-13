import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { verificationLabel } from '../lib/verificationLabel';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Compass,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FolderPlus,
  Layers,
  Loader2,
  MessageSquare,
  Network,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  ChatKnowledgeAttachment,
  GateEnvelope,
  UserProfileDoc,
  WikiPaperDoc,
} from '../types/workbench';
import {
  compileAndRepairLeanApi,
  JepaTeachResult,
  LeanCompileRepairResponse,
  WIKI_DOMAIN_META,
} from '../engine/leanWikiEngine';
import type { UniversalDomainId } from '../engine/agentJepaFabric';
import {
  ArchitectureSolution,
  BackwardsTargetSpec,
  buildArchitectChatAttachment,
  buildVerifiedArchitectWikiPaper,
  computeSensitivityLevers,
  DEFAULT_BACKWARDS_SPEC,
  formatBlueprintMarkdownExport,
  formatCompactNumber,
  loadSavedArchitectScenarios,
  MegascaleArchId,
  MISSION_PRESETS,
  NonConvexArchId,
  sampleScalingCurves,
  saveArchitectScenarios,
  SavedArchitectScenario,
  solveMegascaleBackwards,
  solveMinimumBreakthroughSpec,
  WallStatus,
} from '../engine/megascaleArchitectEngine';

export interface ImportedMeshTelemetrySignal {
  seq: number;
  physicalErrorRate: number;
  epsQ15: number;
  nodeCount: number;
  sourceLabel: string;
}

interface MegascaleArchitectViewProps {
  userProfile: UserProfileDoc | null;
  liveEnvelope: GateEnvelope;
  importedMeshSignal?: ImportedMeshTelemetrySignal | null;
  onDeployToMesh: (solution: ArchitectureSolution, spec: BackwardsTargetSpec) => Promise<void>;
  onPublishWikiPaper: (paper: WikiPaperDoc) => Promise<void>;
  onOpenPublishedWikiPaper: (paperId: string) => void;
  onTeachJepa: (fabricDomain: UniversalDomainId, repairedLeanSource: string) => JepaTeachResult;
  onLoadQasmToCompiler: (qasm: string) => void;
  onDiscussInChat: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast: (msg: string) => void;
}

type ArchitectStageTab = 'blueprint' | 'scaling' | 'proof';

const ARCH_COLORS: Record<MegascaleArchId, string> = {
  planar_baseline: '#CF928F',
  qldpc_erasure_sc: '#B68D76',
  neutral_atom_tweezer: '#B8BDC5',
  photonic_fbqc: '#9DA1A9',
  bosonic_cat_hybrid: '#9ABFAA',
};

const RADAR_AXES: Array<{ key: keyof ArchitectureSolution['radar']; label: string }> = [
  { key: 'qubitCompression', label: 'Compression' },
  { key: 'thermalHeadroom', label: 'Thermal' },
  { key: 'decoderMargin', label: 'Decoder ρ' },
  { key: 'opticalScalability', label: 'Optics' },
  { key: 'nonCliffordSpeed', label: 'T-Rate' },
  { key: 'muonIsolation', label: 'Muon Iso' },
];

const LOG_MIN_Q = Math.log10(100);
const LOG_MAX_Q = Math.log10(100_000);

function qubitsToLogSlider(q: number): number {
  const clamped = Math.min(100_000, Math.max(100, q));
  return Math.round(((Math.log10(clamped) - LOG_MIN_Q) / (LOG_MAX_Q - LOG_MIN_Q)) * 1000);
}

function logSliderToQubits(v: number): number {
  const frac = Math.min(1, Math.max(0, v / 1000));
  const raw = Math.pow(10, LOG_MIN_Q + frac * (LOG_MAX_Q - LOG_MIN_Q));
  if (raw < 1000) return Math.round(raw / 50) * 50;
  if (raw < 10_000) return Math.round(raw / 200) * 200;
  return Math.round(raw / 500) * 500;
}

function statusMeta(status: WallStatus): { symbol: string; label: string; colorClass: string } {
  if (status === 'ok') {
    return { symbol: '●', label: 'Feasible', colorClass: 'text-emerald-400' };
  }
  if (status === 'marginal') {
    return { symbol: '▲', label: 'Marginal', colorClass: 'text-amber-300' };
  }
  return { symbol: '✖', label: 'Wall Breached', colorClass: 'text-rose-400' };
}

function barColorClass(status: WallStatus): string {
  if (status === 'ok') return 'bg-emerald-400';
  if (status === 'marginal') return 'bg-amber-400';
  return 'bg-rose-500';
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const MegascaleArchitectView: React.FC<MegascaleArchitectViewProps> = ({
  userProfile,
  liveEnvelope,
  importedMeshSignal,
  onDeployToMesh,
  onPublishWikiPaper,
  onOpenPublishedWikiPaper,
  onTeachJepa,
  onLoadQasmToCompiler,
  onDiscussInChat,
  onShowToast,
}) => {
  const [spec, setSpec] = useState<BackwardsTargetSpec>(DEFAULT_BACKWARDS_SPEC);
  const [selectedArchId, setSelectedArchId] = useState<NonConvexArchId>('bosonic_cat_hybrid');
  const [compareArchId, setCompareArchId] = useState<MegascaleArchId>('planar_baseline');
  const [activeTab, setActiveTab] = useState<ArchitectStageTab>('blueprint');
  const [scalingMetric, setScalingMetric] = useState<'qubits' | 'power'>('qubits');
  const [hoveredCurveIdx, setHoveredCurveIdx] = useState<number | null>(4);
  const [hoveredRadarAxis, setHoveredRadarAxis] = useState<number | null>(null);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);

  const [inverseFeedback, setInverseFeedback] = useState<string | null>(null);
  const [importedNotice, setImportedNotice] = useState<string | null>(null);
  const [lastImportedSeq, setLastImportedSeq] = useState<number>(0);

  // Saved scenarios (localStorage)
  const [savedScenarios, setSavedScenarios] = useState<SavedArchitectScenario[]>(() =>
    loadSavedArchitectScenarios(),
  );
  const [scenarioDraftName, setScenarioDraftName] = useState('');

  // Lean 4 verification & Wiki export state
  const [verifyingLean, setVerifyingLean] = useState(false);
  const [compileResult, setCompileResult] = useState<LeanCompileRepairResponse | null>(null);
  const [teachResult, setTeachResult] = useState<JepaTeachResult | null>(null);
  const [verifiedSignature, setVerifiedSignature] = useState<string | null>(null);
  const [publishingWiki, setPublishingWiki] = useState(false);
  const [publishedPaperId, setPublishedPaperId] = useState<string | null>(null);
  const [deployingMesh, setDeployingMesh] = useState(false);
  const [copiedLean, setCopiedLean] = useState(false);
  const [showQasmPreview, setShowQasmPreview] = useState(false);

  // Import live Mesh telemetry when user navigates from Mesh Supercomputer
  useEffect(() => {
    if (!importedMeshSignal || importedMeshSignal.seq === lastImportedSeq) return;
    setLastImportedSeq(importedMeshSignal.seq);
    const clampedErr = Number(
      Math.min(0.005, Math.max(0.0001, importedMeshSignal.physicalErrorRate)).toFixed(5),
    );
    setSpec((prev) => ({ ...prev, physicalErrorRate: clampedErr }));
    setImportedNotice(
      `Imported live Mesh noise floor (${(clampedErr * 100).toFixed(3)}% p_phys · ε=${importedMeshSignal.epsQ15} Q15 · ${importedMeshSignal.nodeCount} QPUs)`,
    );
  }, [importedMeshSignal, lastImportedSeq]);

  // Live deterministic backwards solve across all 5 architectures
  const bundle = useMemo(() => solveMegascaleBackwards(spec), [spec]);

  const selectedSolution = useMemo(
    () =>
      bundle.architectures.find((a) => a.id === selectedArchId) ?? bundle.architectures[0],
    [bundle.architectures, selectedArchId],
  );

  const compareSolution = useMemo(
    () => bundle.all.find((a) => a.id === compareArchId) ?? bundle.baseline,
    [bundle.all, bundle.baseline, compareArchId],
  );

  const sensitivityLevers = useMemo(
    () => computeSensitivityLevers(spec, selectedArchId),
    [spec, selectedArchId],
  );

  const scalingPoints = useMemo(() => sampleScalingCurves(spec), [spec]);

  const currentProofSignature = `${selectedSolution.id}:${selectedSolution.leanTheoremName}:${selectedSolution.totalPhysQubits}:${selectedSolution.facilityPowerMw}:${selectedSolution.terhalRatioRho}:${selectedSolution.effectiveRuntimeHours}:${selectedSolution.leanProvablePrecheck}`;

  const isCompileResultFresh =
    compileResult !== null && verifiedSignature === currentProofSignature;

  // Clear stale published id when architecture or spec changes
  useEffect(() => {
    if (verifiedSignature && verifiedSignature !== currentProofSignature) {
      setPublishedPaperId(null);
    }
  }, [currentProofSignature, verifiedSignature]);

  const updateSpec = useCallback((patch: Partial<BackwardsTargetSpec>) => {
    setInverseFeedback(null);
    setSpec((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleApplyMissionPreset = (presetId: string) => {
    const preset = MISSION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setInverseFeedback(null);
    setSpec((prev) => ({ ...prev, ...preset.patch }));
    onShowToast(`Loaded mission target: ${preset.label}`);
  };

  const handleSolveMinimumSpec = () => {
    const res = solveMinimumBreakthroughSpec(spec, selectedArchId);
    setSpec(res.nextSpec);
    setInverseFeedback(res.summary);
    onShowToast(res.achievedFeasible ? 'Solved minimum feasible hardware spec' : 'Applied max physical limits');
  };

  const handleResetDefaults = () => {
    setSpec(DEFAULT_BACKWARDS_SPEC);
    setInverseFeedback(null);
    setImportedNotice(null);
    onShowToast('Reset to 10,000-logical-qubit reference spec');
  };

  const handleSaveScenario = () => {
    const trimmed =
      scenarioDraftName.trim() ||
      `${formatCompactNumber(spec.targetLogicalQubits)}L · ${selectedSolution.shortName}`;
    const next: SavedArchitectScenario = {
      id: `sc_${Date.now().toString(36)}`,
      name: trimmed.slice(0, 48),
      createdAtMs: Date.now(),
      selectedArchId,
      spec,
    };
    const updated = [next, ...savedScenarios].slice(0, 12);
    setSavedScenarios(updated);
    saveArchitectScenarios(updated);
    setScenarioDraftName('');
    onShowToast(`Saved scenario "${next.name}"`);
  };

  const handleLoadScenario = (sc: SavedArchitectScenario) => {
    setSpec(sc.spec);
    setSelectedArchId(sc.selectedArchId);
    setInverseFeedback(null);
    onShowToast(`Loaded scenario "${sc.name}"`);
  };

  const handleDeleteScenario = (id: string) => {
    const updated = savedScenarios.filter((s) => s.id !== id);
    setSavedScenarios(updated);
    saveArchitectScenarios(updated);
  };

  const handleRunLeanVerification = useCallback(async () => {
    setActiveTab('proof');
    setVerifyingLean(true);
    setPublishedPaperId(null);
    try {
      const res = await compileAndRepairLeanApi({
        theoremName: selectedSolution.leanTheoremName,
        leanSource: selectedSolution.leanSource,
        witnessSource: selectedSolution.witnessSource,
        maxIterations: 3,
        domain: selectedSolution.wikiDomain,
      });
      setCompileResult(res);
      setVerifiedSignature(currentProofSignature);

      if (res.verified && !res.quarantined) {
        const fabricDomain = WIKI_DOMAIN_META[selectedSolution.wikiDomain].fabricDomain;
        const taught = onTeachJepa(fabricDomain, res.repairedLeanSource);
        setTeachResult(taught);
        onShowToast(
          `${verificationLabel(res.compilerMode).short}: "${res.theoremName}" · JEPA OOD ${taught.oodBeforeQ15}→${taught.oodAfterQ15}`,
        );
      } else {
        setTeachResult(null);
        onShowToast(
          `Lean 4 refuted "${res.theoremName}" — one or more physical walls are breached`,
        );
      }
    } finally {
      setVerifyingLean(false);
    }
  }, [currentProofSignature, onShowToast, onTeachJepa, selectedSolution]);

  const handlePublishToWiki = async () => {
    if (!compileResult || !isCompileResultFresh || !compileResult.verified || compileResult.quarantined) {
      return;
    }
    setPublishingWiki(true);
    try {
      const fallbackTeach: JepaTeachResult = teachResult ?? {
        taught: true,
        promoted: false,
        generation: 1,
        oodBeforeQ15: 28,
        oodAfterQ15: 22,
        freivaldsPassed: true,
      };
      const paper = buildVerifiedArchitectWikiPaper({
        ownerId: userProfile?.uid ?? 'local_session',
        spec,
        solution: selectedSolution,
        baseline: bundle.baseline,
        compileResult,
        teachResult: fallbackTeach,
      });
      await onPublishWikiPaper(paper);
      setPublishedPaperId(paper.id);
      onShowToast(`Published "${paper.theoremName}" to Knowledge Studio Wiki`);
    } finally {
      setPublishingWiki(false);
    }
  };

  const handleDeployBlueprint = async () => {
    setDeployingMesh(true);
    try {
      await onDeployToMesh(selectedSolution, spec);
    } finally {
      setDeployingMesh(false);
    }
  };

  const handleCopyLean = () => {
    const text =
      isCompileResultFresh && compileResult
        ? `${compileResult.repairedLeanSource}\n\n${compileResult.repairedWitnessSource}`
        : `${selectedSolution.leanSource}\n\n${selectedSolution.witnessSource}`;
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedLean(true);
      window.setTimeout(() => setCopiedLean(false), 1600);
    });
  };

  const handleDownloadMarkdown = () => {
    const md = formatBlueprintMarkdownExport(spec, selectedSolution, bundle.baseline);
    downloadTextFile(
      `workbenchq-${spec.targetLogicalQubits}L-${selectedSolution.id}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
    onShowToast('Downloaded Markdown engineering brief');
  };

  const handleDownloadJson = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      spec,
      selectedArchitecture: selectedSolution,
      planarBaseline: {
        totalPhysQubits: bundle.baseline.totalPhysQubits,
        facilityPowerMw: bundle.baseline.facilityPowerMw,
        cryoHeatWatts20mK: bundle.baseline.cryoHeatWatts20mK,
        terhalRatioRho: bundle.baseline.terhalRatioRho,
      },
      leanReceipt: isCompileResultFresh ? compileResult : null,
    };
    downloadTextFile(
      `workbenchq-${spec.targetLogicalQubits}L-${selectedSolution.id}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
    onShowToast('Exported blueprint JSON');
  };

  // Scaling chart geometry
  const scalingChart = useMemo(() => {
    const width = 760;
    const height = 264;
    const padL = 62;
    const padR = 24;
    const padT = 18;
    const padB = 34;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const minLogX = Math.log10(100);
    const maxLogX = Math.log10(100_000);

    const values = scalingPoints.flatMap((pt) =>
      scalingMetric === 'qubits'
        ? [pt.planarPhys, pt.qldpcScPhys, pt.neutralAtomPhys, pt.photonicPhys, pt.bosonicCatPhys]
        : [
            pt.planarPowerMw,
            pt.qldpcScPowerMw,
            pt.neutralAtomPowerMw,
            pt.photonicPowerMw,
            pt.bosonicCatPowerMw,
            spec.maxFacilityPowerMw,
          ],
    );
    const minVal = Math.max(scalingMetric === 'qubits' ? 1_000 : 0.2, Math.min(...values));
    const maxVal = Math.max(scalingMetric === 'qubits' ? 100_000 : 10, Math.max(...values));
    const minLogY = Math.floor(Math.log10(minVal));
    const maxLogY = Math.ceil(Math.log10(maxVal));

    const mapX = (logicalQ: number) => {
      const f = (Math.log10(Math.max(100, logicalQ)) - minLogX) / (maxLogX - minLogX);
      return padL + f * innerW;
    };
    const mapY = (val: number) => {
      const safe = Math.max(Math.pow(10, minLogY), val);
      const f = (Math.log10(safe) - minLogY) / Math.max(0.5, maxLogY - minLogY);
      return padT + (1 - f) * innerH;
    };

    const series: Array<{
      id: MegascaleArchId;
      label: string;
      color: string;
      dashed?: boolean;
      path: string;
      pts: Array<{ x: number; y: number; raw: number }>;
    }> = (
      [
        {
          id: 'planar_baseline' as const,
          label: 'Planar Baseline',
          dashed: true,
          pick: (p: (typeof scalingPoints)[number]) =>
            scalingMetric === 'qubits' ? p.planarPhys : p.planarPowerMw,
        },
        {
          id: 'qldpc_erasure_sc' as const,
          label: 'qLDPC + Erasure SC',
          pick: (p: (typeof scalingPoints)[number]) =>
            scalingMetric === 'qubits' ? p.qldpcScPhys : p.qldpcScPowerMw,
        },
        {
          id: 'neutral_atom_tweezer' as const,
          label: 'Neutral-Atom qLDPC',
          pick: (p: (typeof scalingPoints)[number]) =>
            scalingMetric === 'qubits' ? p.neutralAtomPhys : p.neutralAtomPowerMw,
        },
        {
          id: 'photonic_fbqc' as const,
          label: 'Photonic FBQC',
          pick: (p: (typeof scalingPoints)[number]) =>
            scalingMetric === 'qubits' ? p.photonicPhys : p.photonicPowerMw,
        },
        {
          id: 'bosonic_cat_hybrid' as const,
          label: 'Bosonic Cat Hybrid',
          pick: (p: (typeof scalingPoints)[number]) =>
            scalingMetric === 'qubits' ? p.bosonicCatPhys : p.bosonicCatPowerMw,
        },
      ] as const
    ).map((s) => {
      const pts = scalingPoints.map((p) => {
        const raw = s.pick(p);
        return { x: mapX(p.logicalQubits), y: mapY(raw), raw };
      });
      const path = pts
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
        .join(' ');
      return {
        id: s.id,
        label: s.label,
        color: ARCH_COLORS[s.id],
        dashed: 'dashed' in s ? s.dashed : false,
        path,
        pts,
      };
    });

    const yTicks: number[] = [];
    for (let e = minLogY; e <= maxLogY; e += 1) {
      yTicks.push(Math.pow(10, e));
    }

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      mapX,
      mapY,
      series,
      yTicks,
      targetX: mapX(spec.targetLogicalQubits),
      powerCeilingY: scalingMetric === 'power' ? mapY(spec.maxFacilityPowerMw) : null,
    };
  }, [scalingMetric, scalingPoints, spec.maxFacilityPowerMw, spec.targetLogicalQubits]);

  // Radar SVG geometry
  const radarGeometry = useMemo(() => {
    const cx = 155;
    const cy = 132;
    const maxR = 92;
    const count = RADAR_AXES.length;
    const pointAt = (idx: number, ratio: number) => {
      const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
      return {
        x: cx + Math.cos(angle) * maxR * ratio,
        y: cy + Math.sin(angle) * maxR * ratio,
      };
    };
    const polygonFor = (radar: ArchitectureSolution['radar']) =>
      RADAR_AXES.map((axis, idx) => {
        const pt = pointAt(idx, Math.max(0.06, radar[axis.key] / 100));
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      }).join(' ');

    return {
      cx,
      cy,
      maxR,
      pointAt,
      selectedPoly: polygonFor(selectedSolution.radar),
      comparePoly: polygonFor(compareSolution.radar),
    };
  }, [compareSolution.radar, selectedSolution.radar]);

  const activePreset = MISSION_PRESETS.find(
    (p) => p.patch.targetLogicalQubits === spec.targetLogicalQubits,
  );
  const selectedStatus = statusMeta(selectedSolution.status);

  const wallBreakerRows: Array<{
    key: keyof Pick<
      BackwardsTargetSpec,
      | 'useQldpc'
      | 'useTieredHierarchy'
      | 'useErasureBias'
      | 'useMagicCultivation'
      | 'useModularOptics'
      | 'useHierarchicalJepaDecoder'
    >;
    label: string;
    detail: string;
  }> = [
    { key: 'useQldpc', label: 'High-Rate qLDPC RAM', detail: 'Breaks 1/d² planar rate' },
    { key: 'useTieredHierarchy', label: 'Tiered Compute / RAM', detail: 'Avoids qLDPC routing tax' },
    { key: 'useErasureBias', label: 'Erasure / Phase Bias', detail: 'Boosts effective threshold' },
    { key: 'useMagicCultivation', label: 'Magic Cultivation', detail: 'Replaces 15-to-1 factories' },
    { key: 'useModularOptics', label: 'Modular Optical Racks', detail: 'Breaks cryo & muon walls' },
    { key: 'useHierarchicalJepaDecoder', label: 'Local + Q15 JEPA', detail: 'Prevents Terhal backlog' },
  ];

  const controlsBody = (
    <div className="space-y-5">
      {/* Mission Presets */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C919F]">
            Landmark Missions
          </h2>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1 text-[11px] text-[#8C919F] transition-colors hover:text-white whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3 w-3" />
            Reset 10k
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {MISSION_PRESETS.map((preset) => {
            const active = preset.patch.targetLogicalQubits === spec.targetLogicalQubits;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyMissionPreset(preset.id)}
                className={`rounded-md border px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors whitespace-nowrap truncate ${
                  active
                    ? 'border-line-strong bg-tint text-white'
                    : 'border-white/[0.08] bg-[#12141B] text-[#B8BCC8] hover:border-white/20 hover:text-white'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>
        {activePreset && (
          <p className="text-[11.5px] leading-snug text-[#8C919F]">{activePreset.domainNote}</p>
        )}
      </section>

      {/* Destination Target Sliders */}
      <section className="space-y-3 border-t border-white/[0.08] pt-4">
        <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C919F]">
          Destination Target (Solve Backwards)
        </h2>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#C8CCD8]">Target Logical Qubits</span>
            <span className="font-mono tabular-nums font-semibold text-white">
              {spec.targetLogicalQubits.toLocaleString()} Q_L
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1000}
            step={5}
            value={qubitsToLogSlider(spec.targetLogicalQubits)}
            onChange={(e) =>
              updateSpec({ targetLogicalQubits: logSliderToQubits(Number(e.target.value)) })
            }
            className="h-1.5 w-full cursor-pointer accent-accent-muted"
          />
          <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#6B7182]">
            <span>100</span>
            <span>1k</span>
            <span>10k</span>
            <span>100k</span>
          </div>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">Logical p_L</span>
              <span className="font-mono tabular-nums text-cyan-300">
                10⁻{spec.targetLogicalErrorExp}
              </span>
            </div>
            <input
              type="range"
              min={9}
              max={15}
              step={1}
              value={spec.targetLogicalErrorExp}
              onChange={(e) => updateSpec({ targetLogicalErrorExp: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">T-Gates</span>
              <span className="font-mono tabular-nums text-cyan-300">
                10^{spec.tGateBudgetExp}
              </span>
            </div>
            <input
              type="range"
              min={6}
              max={12}
              step={1}
              value={spec.tGateBudgetExp}
              onChange={(e) => updateSpec({ tGateBudgetExp: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="text-[#B8BCC8]">Wall-Clock Runtime Ceiling</span>
            <span className="font-mono tabular-nums text-white">{spec.targetRuntimeHours} h</span>
          </div>
          <input
            type="range"
            min={1}
            max={72}
            step={1}
            value={spec.targetRuntimeHours}
            onChange={(e) => updateSpec({ targetRuntimeHours: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-accent-muted"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="text-[#B8BCC8]">Physical 2Q Gate Error p_phys</span>
            <span className="font-mono tabular-nums text-white">
              {(spec.physicalErrorRate * 100).toFixed(3)}%
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={50}
            step={1}
            value={Math.round(spec.physicalErrorRate * 10_000)}
            onChange={(e) =>
              updateSpec({ physicalErrorRate: Number((Number(e.target.value) / 10_000).toFixed(5)) })
            }
            className="h-1.5 w-full cursor-pointer accent-accent-muted"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">Erasure R_e</span>
              <span className="font-mono tabular-nums text-white">{spec.erasureConversionPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={98}
              step={2}
              value={spec.erasureConversionPct}
              onChange={(e) => updateSpec({ erasureConversionPct: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">Compute Core</span>
              <span className="font-mono tabular-nums text-white">{spec.activeComputeCorePct}%</span>
            </div>
            <input
              type="range"
              min={5}
              max={40}
              step={1}
              value={spec.activeComputeCorePct}
              onChange={(e) => updateSpec({ activeComputeCorePct: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>
        </div>
      </section>

      {/* Facility Ceilings & Inverse Solver */}
      <section className="space-y-3 border-t border-white/[0.08] pt-4">
        <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C919F]">
          Facility & Decoder Ceilings
        </h2>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">Max Power</span>
              <span className="font-mono tabular-nums text-white">{spec.maxFacilityPowerMw} MW</span>
            </div>
            <input
              type="range"
              min={1}
              max={50}
              step={1}
              value={spec.maxFacilityPowerMw}
              onChange={(e) => updateSpec({ maxFacilityPowerMw: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">20 mK Cryo</span>
              <span className="font-mono tabular-nums text-white">{spec.maxCryoBudgetWatts} W</span>
            </div>
            <input
              type="range"
              min={1}
              max={25}
              step={0.5}
              value={spec.maxCryoBudgetWatts}
              onChange={(e) => updateSpec({ maxCryoBudgetWatts: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">Decode Cap</span>
              <span className="font-mono tabular-nums text-white">{spec.maxDecoderLatencyUs} µs</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={50}
              step={0.5}
              value={spec.maxDecoderLatencyUs}
              onChange={(e) => updateSpec({ maxDecoderLatencyUs: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#B8BCC8]">Bell Switch</span>
              <span className="font-mono tabular-nums text-white">
                {spec.interconnectBellRateMhz} MHz
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={500}
              step={10}
              value={spec.interconnectBellRateMhz}
              onChange={(e) => updateSpec({ interconnectBellRateMhz: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent-muted"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={handleSolveMinimumSpec}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap"
        >
          <Wand2 className="h-3.5 w-3.5 shrink-0" />
          Solve Minimum Breakthrough Spec
        </button>

        {inverseFeedback && (
          <p className="text-[11.5px] leading-snug text-cyan-200/90">{inverseFeedback}</p>
        )}
      </section>

      {/* 6 Non-Convex Wall-Breaker Toggles */}
      <section className="space-y-2 border-t border-white/[0.08] pt-4">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C919F]">
            Non-Convex Wall-Breakers
          </h2>
          <span className="font-mono text-[10.5px] tabular-nums text-[#8C919F]">
            {wallBreakerRows.filter((r) => spec[r.key]).length}/6 ON
          </span>
        </div>
        <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#12141B]">
          {wallBreakerRows.map((row) => {
            const enabled = spec[row.key];
            return (
              <button
                key={row.key}
                type="button"
                onClick={() => updateSpec({ [row.key]: !enabled })}
                className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[#E8EAF0]">{row.label}</div>
                  <div className="truncate text-[10.5px] text-[#7E8494]">{row.detail}</div>
                </div>
                <span
                  className={`font-mono text-[10.5px] font-semibold uppercase shrink-0 ${
                    enabled ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {enabled ? 'ON' : 'OFF'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Saved Scenarios */}
      <section className="space-y-2 border-t border-white/[0.08] pt-4">
        <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C919F]">
          Saved Scenarios
        </h2>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={scenarioDraftName}
            onChange={(e) => setScenarioDraftName(e.target.value)}
            placeholder="Name snapshot…"
            maxLength={48}
            className="min-w-0 flex-1 rounded-md border border-white/[0.1] bg-[#101218] px-2.5 py-1.5 text-xs text-white placeholder-[#686E7F] focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveScenario}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-[#1A1D27] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/[0.08] whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-3.5 w-3.5 text-emphasis" />
            Save
          </button>
        </div>
        {savedScenarios.length > 0 && (
          <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#12141B]">
            {savedScenarios.map((sc) => (
              <div key={sc.id} className="flex items-center justify-between gap-1.5 px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => handleLoadScenario(sc)}
                  className="min-w-0 flex-1 truncate text-left text-[11.5px] text-[#D0D4E0] hover:text-white"
                >
                  {sc.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteScenario(sc.id)}
                  aria-label={`Delete ${sc.name}`}
                  className="text-[#787E8F] hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 lg:px-8">
      {/* Top Action Ribbon */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Compass className="h-5 w-5 text-emphasis shrink-0" />
            <h1 className="text-lg font-semibold tracking-tight text-white sm:text-xl">
              10k-Qubit Backwards Architect
            </h1>
            <span className="font-mono text-xs text-[#7E8494]">·</span>
            <span className={`font-mono text-xs font-semibold ${selectedStatus.colorClass}`}>
              {selectedStatus.symbol} {selectedStatus.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11.5px] tabular-nums text-[#9AA0B0]">
            <span>{spec.targetLogicalQubits.toLocaleString()} Logical</span>
            <span className="text-[#565B6B]">·</span>
            <span>p_L 10⁻{spec.targetLogicalErrorExp}</span>
            <span className="text-[#565B6B]">·</span>
            <span>10^{spec.tGateBudgetExp} T-gates</span>
            <span className="text-[#565B6B]">·</span>
            <span>≤ {spec.targetRuntimeHours}h</span>
            <span className="text-[#565B6B]">·</span>
            <span className="text-cyan-300">
              {bundle.bestFeasible
                ? `Best: ${bundle.bestFeasible.shortName} (${formatCompactNumber(bundle.bestFeasible.totalPhysQubits)} phys)`
                : 'No stack clears all walls — run Inverse Solver'}
            </span>
          </div>
          {importedNotice && (
            <div className="flex items-center gap-2 text-[11.5px] text-cyan-300/90">
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span>{importedNotice}</span>
              <button
                type="button"
                onClick={() => setImportedNotice(null)}
                className="text-[#8C919F] hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileControlsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#161922] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.08] lg:hidden whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-emphasis" />
            Controls
          </button>
          <button
            type="button"
            onClick={() => void handleRunLeanVerification()}
            disabled={verifyingLean}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#161922] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:border-cyan-400/50 hover:bg-white/[0.07] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {verifyingLean ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" />
            )}
            Verify in Lean 4 &amp; Export Wiki
          </button>
          <button
            type="button"
            onClick={() => void handleDeployBlueprint()}
            disabled={deployingMesh}
            className="inline-flex items-center gap-1.5 rounded-lg bg-control px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {deployingMesh ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Network className="h-3.5 w-3.5" />
            )}
            Deploy to Mesh &amp; JEPA
          </button>
        </div>
      </header>

      {/* Mobile Controls Drawer */}
      {mobileControlsOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileControlsOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[330px] max-w-[90vw] flex-col border-r border-white/[0.1] bg-[#13161E] p-4 overflow-y-auto">
            <div className="mb-3 flex items-center justify-between border-b border-white/[0.08] pb-3">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-white">
                Backwards Solver Controls
              </span>
              <button
                type="button"
                onClick={() => setMobileControlsOpen(false)}
                className="rounded p-1 text-[#8C919F] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {controlsBody}
          </aside>
        </div>
      )}

      {/* Asymmetric Split Console */}
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[336px_minmax(0,1fr)]">
        {/* Desktop Left Precision Control Rail */}
        <aside className="hidden lg:block rounded-xl border border-white/[0.08] bg-[#141720] p-4 self-start">
          {controlsBody}
        </aside>

        {/* Main Architectural Stage */}
        <div className="min-w-0 space-y-5">
          {/* Persistent 4-Architecture Non-Convex Selector Strip */}
          <section aria-label="Non-convex architecture stacks" className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {bundle.architectures.map((arch) => {
                const isSelected = arch.id === selectedArchId;
                const st = statusMeta(arch.status);
                return (
                  <button
                    key={arch.id}
                    type="button"
                    onClick={() => setSelectedArchId(arch.id as NonConvexArchId)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      isSelected
                        ? 'border-line-strong bg-[#191D28]'
                        : 'border-white/[0.08] bg-[#141720] hover:border-white/20 hover:bg-[#171A24]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: ARCH_COLORS[arch.id] }}
                      />
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-white">
                        {arch.shortName}
                      </span>
                      <span className={`font-mono text-[10.5px] font-semibold shrink-0 ${st.colorClass}`}>
                        {st.symbol} {arch.wallsBrokenCount}/6
                      </span>
                    </div>

                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span className="font-mono tabular-nums text-lg font-bold text-white">
                        {formatCompactNumber(arch.totalPhysQubits)}
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-cyan-300">
                        {arch.compressionVsPlanar.toFixed(1)}× vs planar
                      </span>
                    </div>

                    <div className="mt-1 truncate font-mono text-[10.5px] text-[#8C919F]">
                      {arch.codeLabel} · d={arch.codeDistance}
                    </div>

                    <div className="mt-2 flex items-center justify-between border-t border-white/[0.06] pt-2 font-mono text-[10.5px] tabular-nums text-[#B8BCC8]">
                      <span>{arch.facilityPowerMw.toFixed(1)} MW</span>
                      <span>ρ {arch.terhalRatioRho.toFixed(2)}</span>
                      <span>{arch.effectiveRuntimeHours.toFixed(1)}h</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Planar Surface-Code Convex-Hull Baseline Strip */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-white/[0.08] bg-[#12141B] px-3.5 py-2 font-mono text-[11.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-2 text-[#B8BCC8]">
                <span className="text-rose-400 font-semibold">✖ Planar Baseline (Convex Hull)</span>
                <span className="text-[#565B6B]">·</span>
                <span>{formatCompactNumber(bundle.baseline.totalPhysQubits)} phys ({bundle.baseline.physicalPerLogical}/L)</span>
                <span className="text-[#565B6B]">·</span>
                <span>{bundle.baseline.facilityPowerMw.toFixed(1)} MW</span>
                <span className="text-[#565B6B]">·</span>
                <span>{bundle.baseline.cryoHeatWatts20mK.toFixed(1)}W @20mK</span>
                <span className="text-[#565B6B]">·</span>
                <span>ρ={bundle.baseline.terhalRatioRho.toFixed(1)}</span>
              </div>
              <span className="text-emerald-400">
                Selected saves {formatCompactNumber(Math.max(0, bundle.baseline.totalPhysQubits - selectedSolution.totalPhysQubits))} physical qubits
              </span>
            </div>
          </section>

          {/* Focused 3-Tab Sub-Navigation */}
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.08]">
            <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar" aria-label="Architect views">
              {(
                [
                  { id: 'blueprint', label: 'Backwards Blueprint & Walls', icon: Layers },
                  { id: 'scaling', label: 'Scaling Curves & Head-to-Head', icon: Activity },
                  { id: 'proof', label: 'Lean 4 Proof & Live Deployment', icon: ShieldCheck },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active ? 'text-white' : 'text-[#8C919F] hover:text-white'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 ${active ? 'text-emphasis' : ''}`} />
                    <span>{tab.label}</span>
                    {tab.id === 'proof' && isCompileResultFresh && compileResult && (
                      <span
                        className={`font-mono text-[10px] ${
                          compileResult.verified ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {compileResult.verified ? '●' : '✖'}
                      </span>
                    )}
                    {active && (
                      <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent-muted" />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="hidden xl:flex items-center gap-2 font-mono text-[11px] text-[#8C919F] whitespace-nowrap shrink-0">
              <span>Live JEPA ε={liveEnvelope.epsQ15}</span>
              <span>·</span>
              <span>Target ε={selectedSolution.recommendedEnvelope.epsQ15}</span>
            </div>
          </div>

          {/* TAB 1: BACKWARDS BLUEPRINT & SIX PHYSICAL WALLS */}
          {activeTab === 'blueprint' && (
            <div className="space-y-5">
              {/* Interactive Backwards Constraint Flow SVG */}
              <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Backwards Constraint Flow — {selectedSolution.name}
                    </h2>
                    <p className="text-xs text-[#8C919F]">{selectedSolution.tagline}</p>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[#9AA0B0]">
                    d={selectedSolution.codeDistance} · {selectedSolution.physicalPerLogical} phys/L · {selectedSolution.moduleCount} racks
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <svg
                    viewBox="0 0 920 206"
                    className="h-auto w-full min-w-[680px]"
                    role="img"
                    aria-label="Backwards architecture constraint flow diagram"
                  >
                    {/* Connector Lines */}
                    <path
                      d="M 205 103 L 245 103 M 445 103 L 485 103 M 685 103 L 725 103"
                      stroke="rgba(255,255,255,0.22)"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                      fill="none"
                    />
                    <polygon points="245,99 253,103 245,107" fill="#B68D76" />
                    <polygon points="485,99 493,103 485,107" fill="#B8BDC5" />
                    <polygon points="725,99 733,103 725,107" fill="#9ABFAA" />

                    {/* Stage 1: Destination Target */}
                    <rect
                      x="8"
                      y="14"
                      width="197"
                      height="178"
                      rx="10"
                      fill="#10131B"
                      stroke="#B68D76"
                      strokeOpacity="0.6"
                    />
                    <text x="22" y="36" fill="#D0A58E" fontSize="10" fontFamily="monospace">
                      01 · DESTINATION TARGET
                    </text>
                    <text x="22" y="64" fill="#FFFFFF" fontSize="20" fontWeight="700" fontFamily="monospace">
                      {spec.targetLogicalQubits.toLocaleString()} Q_L
                    </text>
                    <text x="22" y="90" fill="#B8BCC8" fontSize="11" fontFamily="monospace">
                      p_L ≤ 10^-{spec.targetLogicalErrorExp}
                    </text>
                    <text x="22" y="110" fill="#B8BCC8" fontSize="11" fontFamily="monospace">
                      T-gates: 10^{spec.tGateBudgetExp}
                    </text>
                    <text x="22" y="130" fill="#B8BCC8" fontSize="11" fontFamily="monospace">
                      Wall-clock ≤ {spec.targetRuntimeHours} h
                    </text>
                    <text x="22" y="156" fill="#8C919F" fontSize="10" fontFamily="monospace">
                      p_phys={(spec.physicalErrorRate * 100).toFixed(3)}% · R_e={spec.erasureConversionPct}%
                    </text>
                    <text x="22" y="176" fill="#B8BDC5" fontSize="10" fontFamily="monospace">
                      Code distance d = {selectedSolution.codeDistance}
                    </text>

                    {/* Stage 2: Tiered Compute Core + Cold qLDPC RAM + Magic */}
                    <rect
                      x="253"
                      y="14"
                      width="192"
                      height="178"
                      rx="10"
                      fill="#10131B"
                      stroke="rgba(255,255,255,0.14)"
                    />
                    <text x="267" y="36" fill="#B8BDC5" fontSize="10" fontFamily="monospace">
                      02 · TIERED MEMORY + T
                    </text>
                    <text x="267" y="62" fill="#FFFFFF" fontSize="12" fontWeight="600" fontFamily="monospace">
                      Compute Core ({spec.activeComputeCorePct}%)
                    </text>
                    <text x="267" y="79" fill="#9AA0B0" fontSize="10.5" fontFamily="monospace">
                      {formatCompactNumber(selectedSolution.computeCoreLogical)} L → {formatCompactNumber(selectedSolution.computeCorePhysQubits)} phys
                    </text>
                    <text x="267" y="106" fill="#FFFFFF" fontSize="12" fontWeight="600" fontFamily="monospace">
                      Cold qLDPC RAM
                    </text>
                    <text x="267" y="123" fill="#9AA0B0" fontSize="10.5" fontFamily="monospace">
                      {formatCompactNumber(selectedSolution.coldRamLogical)} L → {formatCompactNumber(selectedSolution.coldRamPhysQubits)} phys
                    </text>
                    <text x="267" y="150" fill="#FFFFFF" fontSize="12" fontWeight="600" fontFamily="monospace">
                      Magic Cultivation (×{selectedSolution.magicFactoryCount})
                    </text>
                    <text x="267" y="167" fill="#9AA0B0" fontSize="10.5" fontFamily="monospace">
                      {formatCompactNumber(selectedSolution.magicPhysQubits)} phys · {selectedSolution.effectiveRuntimeHours.toFixed(1)}h
                    </text>

                    {/* Stage 3: Physical Racks & Syndrome Decoder */}
                    <rect
                      x="493"
                      y="14"
                      width="192"
                      height="178"
                      rx="10"
                      fill="#10131B"
                      stroke="rgba(255,255,255,0.14)"
                    />
                    <text x="507" y="36" fill="#9DA1A9" fontSize="10" fontFamily="monospace">
                      03 · MODULAR RACKS
                    </text>
                    <text x="507" y="64" fill="#FFFFFF" fontSize="18" fontWeight="700" fontFamily="monospace">
                      {formatCompactNumber(selectedSolution.totalPhysQubits)} phys
                    </text>
                    <text x="507" y="86" fill="#9ABFAA" fontSize="11" fontFamily="monospace">
                      {selectedSolution.compressionVsPlanar.toFixed(1)}× below planar
                    </text>
                    <text x="507" y="110" fill="#B8BCC8" fontSize="10.5" fontFamily="monospace">
                      {selectedSolution.moduleCount} racks · {selectedSolution.opticalLinksTotal} optics
                    </text>
                    <text x="507" y="130" fill="#B8BCC8" fontSize="10.5" fontFamily="monospace">
                      Power: {selectedSolution.facilityPowerMw.toFixed(2)} MW
                    </text>
                    <text x="507" y="150" fill="#B8BCC8" fontSize="10.5" fontFamily="monospace">
                      20 mK: {selectedSolution.cryoHeatWatts20mK.toFixed(2)} W
                    </text>
                    <text x="507" y="170" fill="#B8BCC8" fontSize="10.5" fontFamily="monospace">
                      JEPA: {selectedSolution.rawSyndromeGbps}→{selectedSolution.preDecodedSyndromeGbps} Gbps
                    </text>

                    {/* Stage 4: 6 Physical Walls Verdict */}
                    <rect
                      x="733"
                      y="14"
                      width="179"
                      height="178"
                      rx="10"
                      fill="#10131B"
                      stroke={
                        selectedSolution.status === 'ok'
                          ? '#9ABFAA'
                          : selectedSolution.status === 'marginal'
                          ? '#EBBFA7'
                          : '#CF928F'
                      }
                      strokeOpacity="0.65"
                    />
                    <text x="747" y="36" fill="#9ABFAA" fontSize="10" fontFamily="monospace">
                      04 · 6 WALL CHECKS
                    </text>
                    {selectedSolution.walls.map((w, idx) => {
                      const fill =
                        w.status === 'ok'
                          ? '#9ABFAA'
                          : w.status === 'marginal'
                          ? '#EBBFA7'
                          : '#CF928F';
                      const sym = w.status === 'ok' ? '●' : w.status === 'marginal' ? '▲' : '✖';
                      return (
                        <text
                          key={w.id}
                          x="747"
                          y={58 + idx * 21}
                          fill={fill}
                          fontSize="10.5"
                          fontFamily="monospace"
                        >
                          {sym} {w.label.replace(/^\d+\.\s*/, '').slice(0, 18)}
                        </text>
                      );
                    })}
                  </svg>
                </div>
              </section>

              {/* Qubit Compression Waterfall + Sensitivity Ranker */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                {/* Waterfall */}
                <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 xl:col-span-6">
                  <div className="flex items-center justify-between pb-3">
                    <h2 className="text-sm font-semibold text-white">
                      Physical Qubit Compression Waterfall
                    </h2>
                    <span className="font-mono text-xs tabular-nums text-cyan-300">
                      {selectedSolution.compressionVsPlanar.toFixed(1)}× total cut
                    </span>
                  </div>

                  <div className="space-y-3">
                    {selectedSolution.waterfall.map((stage, idx) => {
                      const maxLog = Math.log10(Math.max(1000, bundle.baseline.totalPhysQubits));
                      const minLog = 3;
                      const pct = Math.max(
                        8,
                        Math.min(
                          100,
                          ((Math.log10(Math.max(1000, stage.qubits)) - minLog) /
                            Math.max(0.5, maxLog - minLog)) *
                            100,
                        ),
                      );
                      const isFinal = idx === selectedSolution.waterfall.length - 1;
                      return (
                        <div key={stage.label} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={isFinal ? 'font-semibold text-white' : 'text-[#C8CCD8]'}>
                              {stage.label}
                            </span>
                            <div className="flex items-center gap-2 font-mono tabular-nums">
                              {stage.deltaQubits < 0 && (
                                <span className="text-[11px] text-emerald-400">
                                  −{formatCompactNumber(Math.abs(stage.deltaQubits))}
                                </span>
                              )}
                              <span className="font-semibold text-white">
                                {formatCompactNumber(stage.qubits)}
                              </span>
                            </div>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full transition-all duration-200"
                              style={{
                                width: `${pct}%`,
                                backgroundColor:
                                  idx === 0
                                    ? '#CF928F'
                                    : isFinal
                                    ? ARCH_COLORS[selectedSolution.id]
                                    : '#B8BDC5',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-4 border-t border-white/[0.08] pt-3 space-y-1.5">
                    {selectedSolution.firstPrinciplesLaws.slice(0, 3).map((law, i) => (
                      <p key={i} className="text-[11.5px] leading-relaxed text-[#9AA0B0]">
                        {law}
                      </p>
                    ))}
                  </div>
                </section>

                {/* Live Bottleneck Sensitivity Ranker */}
                <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 xl:col-span-6">
                  <div className="flex items-center justify-between gap-2 pb-3">
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        Bottleneck Sensitivity Ranker
                      </h2>
                      <p className="text-[11.5px] text-[#8C919F]">
                        Highest-leverage physics improvements for {selectedSolution.shortName}
                      </p>
                    </div>
                    {sensitivityLevers[0] && (
                      <button
                        type="button"
                        onClick={() => {
                          setSpec(sensitivityLevers[0].applyPatch(spec));
                          onShowToast(`Applied lever: ${sensitivityLevers[0].label}`);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-tint px-2.5 py-1.5 text-[11px] font-semibold text-emphasis hover:bg-accent/20 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3 w-3" />
                        Apply Top Lever
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {sensitivityLevers.map((lever, idx) => (
                      <div
                        key={lever.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10.5px] text-[#6E7485]">
                              0{idx + 1}
                            </span>
                            <span className="truncate text-xs font-medium text-white">
                              {lever.label}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[11px] tabular-nums text-[#8C919F]">
                            <span>{lever.detail}</span>
                            <span className="text-[#565B6B]">·</span>
                            <span
                              className={
                                lever.qubitReductionPct > 0 ? 'text-emerald-400' : 'text-[#8C919F]'
                              }
                            >
                              {lever.qubitReductionPct > 0
                                ? `−${lever.qubitReductionPct}% qubits`
                                : '0% qubit delta'}
                            </span>
                            {lever.marginGainPct > 0 && (
                              <>
                                <span className="text-[#565B6B]">·</span>
                                <span className="text-cyan-300">
                                  +{lever.marginGainPct}% margin
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSpec(lever.applyPatch(spec));
                            onShowToast(`Applied: ${lever.label}`);
                          }}
                          className="rounded-md border border-white/[0.12] bg-[#1A1E29] px-2.5 py-1 text-[11px] font-medium text-[#E4E6EE] hover:border-white/25 hover:text-white whitespace-nowrap shrink-0"
                        >
                          Apply
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Six Physical Walls Hairline Telemetry Grid */}
              <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08]">
                <div className="grid grid-cols-1 gap-px md:grid-cols-2 xl:grid-cols-3">
                  {selectedSolution.walls.map((wall) => {
                    const st = statusMeta(wall.status);
                    const pct = Math.min(100, Math.max(4, wall.utilizationPct));
                    return (
                      <div key={wall.id} className="bg-[#141720] p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-white">{wall.label}</h3>
                          <span className={`font-mono text-[11px] font-semibold shrink-0 ${st.colorClass}`}>
                            {st.symbol} {st.label}
                          </span>
                        </div>
                        <div className="space-y-0.5 font-mono tabular-nums">
                          <div className="text-sm font-semibold text-white">{wall.solvedText}</div>
                          <div className="text-[11px] text-[#8C919F]">Ceiling: {wall.ceilingText}</div>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${barColorClass(wall.status)}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-[#9AA0B0]">
                          {wall.lawSummary}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: SCALING CURVES & HEAD-TO-HEAD COMPARISON */}
          {activeTab === 'scaling' && (
            <div className="space-y-5">
              {/* Log-Log Scaling Chart */}
              <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Log-Log Scaling Trajectory (100 → 100,000 Logical Qubits)
                    </h2>
                    <p className="text-xs text-[#8C919F]">
                      Hover any logical scale stop to inspect exact physical footprint or facility power across all 5 architectures
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-white/[0.1] bg-[#101218] p-0.5">
                    <button
                      type="button"
                      onClick={() => setScalingMetric('qubits')}
                      className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        scalingMetric === 'qubits'
                          ? 'bg-control text-white'
                          : 'text-[#8C919F] hover:text-white'
                      }`}
                    >
                      Physical Qubits
                    </button>
                    <button
                      type="button"
                      onClick={() => setScalingMetric('power')}
                      className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        scalingMetric === 'power'
                          ? 'bg-control text-white'
                          : 'text-[#8C919F] hover:text-white'
                      }`}
                    >
                      Facility Power (MW)
                    </button>
                  </div>
                </div>

                {/* Live Hover Readout Bar */}
                {hoveredCurveIdx !== null && scalingPoints[hoveredCurveIdx] && (
                  <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-white/[0.07] bg-[#101218] px-3 py-2 font-mono text-[11px] tabular-nums">
                    <span className="font-semibold text-white">
                      N_L = {scalingPoints[hoveredCurveIdx].logicalQubits.toLocaleString()}
                    </span>
                    {scalingChart.series.map((s) => {
                      const val = s.pts[hoveredCurveIdx]?.raw ?? 0;
                      return (
                        <span key={s.id} className="inline-flex items-center gap-1.5 text-[#C8CCD8]">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          <span>{s.label}:</span>
                          <span className="font-semibold text-white">
                            {scalingMetric === 'qubits'
                              ? formatCompactNumber(val)
                              : `${val.toFixed(1)} MW`}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${scalingChart.width} ${scalingChart.height}`}
                    className="h-auto w-full min-w-[620px]"
                    role="img"
                    aria-label="Log-log scaling curve comparing architectures from 100 to 100,000 logical qubits"
                  >
                    {/* Horizontal Y gridlines */}
                    {scalingChart.yTicks.map((val) => {
                      const y = scalingChart.mapY(val);
                      return (
                        <g key={val}>
                          <line
                            x1={scalingChart.padL}
                            y1={y}
                            x2={scalingChart.width - scalingChart.padR}
                            y2={y}
                            stroke="rgba(255,255,255,0.07)"
                          />
                          <text
                            x={scalingChart.padL - 8}
                            y={y + 3.5}
                            textAnchor="end"
                            fill="#7E8494"
                            fontSize="10"
                            fontFamily="monospace"
                          >
                            {scalingMetric === 'qubits' ? formatCompactNumber(val) : `${val} MW`}
                          </text>
                        </g>
                      );
                    })}

                    {/* Power ceiling line */}
                    {scalingChart.powerCeilingY !== null && (
                      <g>
                        <line
                          x1={scalingChart.padL}
                          y1={scalingChart.powerCeilingY}
                          x2={scalingChart.width - scalingChart.padR}
                          y2={scalingChart.powerCeilingY}
                          stroke="#EBBFA7"
                          strokeDasharray="5 4"
                          strokeWidth="1.2"
                        />
                        <text
                          x={scalingChart.width - scalingChart.padR - 4}
                          y={scalingChart.powerCeilingY - 5}
                          textAnchor="end"
                          fill="#EBBFA7"
                          fontSize="10"
                          fontFamily="monospace"
                        >
                          Facility Ceiling ({spec.maxFacilityPowerMw} MW)
                        </text>
                      </g>
                    )}

                    {/* Current Target Vertical Marker */}
                    <line
                      x1={scalingChart.targetX}
                      y1={scalingChart.padT}
                      x2={scalingChart.targetX}
                      y2={scalingChart.height - scalingChart.padB}
                      stroke="#B68D76"
                      strokeDasharray="3 3"
                      strokeOpacity="0.8"
                    />
                    <text
                      x={scalingChart.targetX + 4}
                      y={scalingChart.padT + 10}
                      fill="#D0A58E"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      Target {formatCompactNumber(spec.targetLogicalQubits)}L
                    </text>

                    {/* Series Lines */}
                    {scalingChart.series.map((s) => (
                      <path
                        key={s.id}
                        d={s.path}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={s.id === selectedArchId ? 2.8 : 1.7}
                        strokeDasharray={s.dashed ? '6 4' : undefined}
                        strokeOpacity={
                          s.id === selectedArchId || s.id === 'planar_baseline' ? 1 : 0.72
                        }
                      />
                    ))}

                    {/* Interactive X Stops */}
                    {scalingPoints.map((pt, idx) => {
                      const x = scalingChart.mapX(pt.logicalQubits);
                      const isHovered = hoveredCurveIdx === idx;
                      return (
                        <g
                          key={pt.logicalQubits}
                          onMouseEnter={() => setHoveredCurveIdx(idx)}
                          className="cursor-pointer"
                        >
                          {isHovered && (
                            <line
                              x1={x}
                              y1={scalingChart.padT}
                              x2={x}
                              y2={scalingChart.height - scalingChart.padB}
                              stroke="rgba(255,255,255,0.22)"
                            />
                          )}
                          <rect
                            x={x - 18}
                            y={scalingChart.padT}
                            width="36"
                            height={scalingChart.height - scalingChart.padT - scalingChart.padB}
                            fill="transparent"
                          />
                          {scalingChart.series.map((s) => (
                            <circle
                              key={s.id}
                              cx={x}
                              cy={s.pts[idx].y}
                              r={isHovered ? 4 : 2.5}
                              fill={s.color}
                            />
                          ))}
                          <text
                            x={x}
                            y={scalingChart.height - 12}
                            textAnchor="middle"
                            fill={isHovered ? '#FFFFFF' : '#7E8494'}
                            fontSize="10"
                            fontFamily="monospace"
                          >
                            {formatCompactNumber(pt.logicalQubits)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </section>

              {/* 6-Axis Trade-Off Radar + Head-to-Head Diff */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                {/* Radar */}
                <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 xl:col-span-5">
                  <div className="flex items-center justify-between gap-2 pb-2">
                    <h2 className="text-sm font-semibold text-white">6-Axis Engineering Radar</h2>
                    <span className="font-mono text-[10.5px] text-[#8C919F]">0–100 score</span>
                  </div>

                  <div className="flex flex-col items-center">
                    <svg viewBox="0 0 310 264" className="h-[240px] w-full max-w-[310px]">
                      {[0.25, 0.5, 0.75, 1].map((ring) => (
                        <polygon
                          key={ring}
                          points={RADAR_AXES.map((_, idx) => {
                            const pt = radarGeometry.pointAt(idx, ring);
                            return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
                          }).join(' ')}
                          fill="none"
                          stroke="rgba(255,255,255,0.09)"
                        />
                      ))}
                      {RADAR_AXES.map((axis, idx) => {
                        const outer = radarGeometry.pointAt(idx, 1);
                        const labelPt = radarGeometry.pointAt(idx, 1.2);
                        return (
                          <g
                            key={axis.key}
                            onMouseEnter={() => setHoveredRadarAxis(idx)}
                            onMouseLeave={() => setHoveredRadarAxis(null)}
                            className="cursor-pointer"
                          >
                            <line
                              x1={radarGeometry.cx}
                              y1={radarGeometry.cy}
                              x2={outer.x}
                              y2={outer.y}
                              stroke="rgba(255,255,255,0.1)"
                            />
                            <text
                              x={labelPt.x}
                              y={labelPt.y + 3}
                              textAnchor="middle"
                              fill={hoveredRadarAxis === idx ? '#FFFFFF' : '#9AA0B0'}
                              fontSize="10"
                              fontFamily="monospace"
                            >
                              {axis.label}
                            </text>
                          </g>
                        );
                      })}
                      <polygon
                        points={radarGeometry.comparePoly}
                        fill={ARCH_COLORS[compareSolution.id]}
                        fillOpacity="0.16"
                        stroke={ARCH_COLORS[compareSolution.id]}
                        strokeWidth="1.6"
                        strokeDasharray="4 3"
                      />
                      <polygon
                        points={radarGeometry.selectedPoly}
                        fill={ARCH_COLORS[selectedSolution.id]}
                        fillOpacity="0.24"
                        stroke={ARCH_COLORS[selectedSolution.id]}
                        strokeWidth="2.2"
                      />
                    </svg>

                    <div className="flex flex-wrap items-center justify-center gap-4 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-white">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: ARCH_COLORS[selectedSolution.id] }}
                        />
                        {selectedSolution.shortName}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[#9AA0B0]">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: ARCH_COLORS[compareSolution.id] }}
                        />
                        {compareSolution.shortName}
                      </span>
                    </div>

                    {hoveredRadarAxis !== null && (
                      <div className="mt-2 font-mono text-[11px] tabular-nums text-cyan-300">
                        {RADAR_AXES[hoveredRadarAxis].label}: {selectedSolution.shortName}{' '}
                        {selectedSolution.radar[RADAR_AXES[hoveredRadarAxis].key]} vs{' '}
                        {compareSolution.shortName}{' '}
                        {compareSolution.radar[RADAR_AXES[hoveredRadarAxis].key]}
                      </div>
                    )}
                  </div>
                </section>

                {/* Head-to-Head Diff */}
                <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 xl:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <h2 className="text-sm font-semibold text-white">Head-to-Head Architecture Diff</h2>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-[#8C919F]">Compare against:</span>
                      <select
                        value={compareArchId}
                        onChange={(e) => setCompareArchId(e.target.value as MegascaleArchId)}
                        className="rounded-md border border-white/[0.12] bg-[#101218] px-2.5 py-1 font-mono text-xs text-white focus:border-accent focus:outline-none"
                      >
                        {bundle.all.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.shortName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-[10.5px] uppercase tracking-wider text-[#7E8494]">
                          <th className="py-2 pr-3 font-medium">Metric</th>
                          <th className="py-2 px-3 font-medium text-white">
                            {selectedSolution.shortName}
                          </th>
                          <th className="py-2 px-3 font-medium text-[#9AA0B0]">
                            {compareSolution.shortName}
                          </th>
                          <th className="py-2 pl-3 text-right font-medium">Advantage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {[
                          {
                            label: 'Physical Qubits',
                            a: formatCompactNumber(selectedSolution.totalPhysQubits),
                            b: formatCompactNumber(compareSolution.totalPhysQubits),
                            ratio:
                              compareSolution.totalPhysQubits /
                              Math.max(1, selectedSolution.totalPhysQubits),
                            fmt: (r: number) =>
                              r >= 1 ? `${r.toFixed(1)}× smaller` : `${(1 / r).toFixed(1)}× larger`,
                            better:
                              selectedSolution.totalPhysQubits <= compareSolution.totalPhysQubits,
                          },
                          {
                            label: 'Facility Power',
                            a: `${selectedSolution.facilityPowerMw.toFixed(2)} MW`,
                            b: `${compareSolution.facilityPowerMw.toFixed(2)} MW`,
                            ratio:
                              compareSolution.facilityPowerMw /
                              Math.max(0.01, selectedSolution.facilityPowerMw),
                            fmt: (r: number) =>
                              r >= 1 ? `${r.toFixed(1)}× lower` : `${(1 / r).toFixed(1)}× higher`,
                            better:
                              selectedSolution.facilityPowerMw <= compareSolution.facilityPowerMw,
                          },
                          {
                            label: '20 mK Cryo Load',
                            a: `${selectedSolution.cryoHeatWatts20mK.toFixed(2)} W`,
                            b: `${compareSolution.cryoHeatWatts20mK.toFixed(2)} W`,
                            ratio: 0,
                            fmt: () =>
                              selectedSolution.cryoHeatWatts20mK === 0
                                ? 'Zero 20 mK cryo'
                                : `${(
                                    compareSolution.cryoHeatWatts20mK -
                                    selectedSolution.cryoHeatWatts20mK
                                  ).toFixed(2)} W saved`,
                            better:
                              selectedSolution.cryoHeatWatts20mK <=
                              compareSolution.cryoHeatWatts20mK,
                          },
                          {
                            label: 'Terhal Ratio ρ',
                            a: `${selectedSolution.terhalRatioRho.toFixed(2)}`,
                            b: `${compareSolution.terhalRatioRho.toFixed(2)}`,
                            ratio: 0,
                            fmt: () =>
                              selectedSolution.terhalRatioRho < 1 ? 'No backlog' : 'Backlog risk',
                            better:
                              selectedSolution.terhalRatioRho <= compareSolution.terhalRatioRho,
                          },
                          {
                            label: 'Wall-Clock Runtime',
                            a: `${selectedSolution.effectiveRuntimeHours.toFixed(1)} h`,
                            b: `${compareSolution.effectiveRuntimeHours.toFixed(1)} h`,
                            ratio:
                              compareSolution.effectiveRuntimeHours /
                              Math.max(0.1, selectedSolution.effectiveRuntimeHours),
                            fmt: (r: number) =>
                              r >= 1 ? `${r.toFixed(1)}× faster` : `${(1 / r).toFixed(1)}× slower`,
                            better:
                              selectedSolution.effectiveRuntimeHours <=
                              compareSolution.effectiveRuntimeHours,
                          },
                          {
                            label: 'Muon Blast Radius',
                            a: `${selectedSolution.muonBlastLogicalQubits} Q_L`,
                            b: `${compareSolution.muonBlastLogicalQubits} Q_L`,
                            ratio: 0,
                            fmt: () =>
                              selectedSolution.muonBlastLogicalQubits <= 1
                                ? 'Isolated rack'
                                : `${selectedSolution.moduleCount} domains`,
                            better:
                              selectedSolution.muonBlastLogicalQubits <=
                              compareSolution.muonBlastLogicalQubits,
                          },
                        ].map((row) => (
                          <tr key={row.label}>
                            <td className="py-2 pr-3 text-[#B8BCC8]">{row.label}</td>
                            <td className="py-2 px-3 font-semibold text-white">{row.a}</td>
                            <td className="py-2 px-3 text-[#8C919F]">{row.b}</td>
                            <td
                              className={`py-2 pl-3 text-right ${
                                row.better ? 'text-emerald-400' : 'text-amber-300'
                              }`}
                            >
                              {row.fmt(row.ratio)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              {/* Full 5-Architecture Comparison Matrix */}
              <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4">
                <h2 className="pb-3 text-sm font-semibold text-white">
                  Full 5-Stack Engineering Matrix ({spec.targetLogicalQubits.toLocaleString()} Logical Qubits)
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[10.5px] uppercase tracking-wider text-[#7E8494]">
                        <th className="py-2 pr-3 font-medium">Architecture</th>
                        <th className="py-2 px-2.5 font-medium">Code / d</th>
                        <th className="py-2 px-2.5 text-right font-medium">Phys Qubits</th>
                        <th className="py-2 px-2.5 text-right font-medium">Compression</th>
                        <th className="py-2 px-2.5 text-right font-medium">Racks</th>
                        <th className="py-2 px-2.5 text-right font-medium">20 mK</th>
                        <th className="py-2 px-2.5 text-right font-medium">Power</th>
                        <th className="py-2 px-2.5 text-right font-medium">Terhal ρ</th>
                        <th className="py-2 px-2.5 text-right font-medium">Runtime</th>
                        <th className="py-2 pl-2.5 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {bundle.all.map((arch) => {
                        const st = statusMeta(arch.status);
                        const isSel = arch.id === selectedArchId;
                        return (
                          <tr
                            key={arch.id}
                            onClick={() => {
                              if (!arch.isBaseline) setSelectedArchId(arch.id as NonConvexArchId);
                            }}
                            className={`transition-colors ${
                              arch.isBaseline
                                ? 'bg-rose-950/10 text-[#9AA0B0]'
                                : isSel
                                ? 'bg-tint text-white cursor-pointer'
                                : 'hover:bg-white/[0.03] text-[#D2D6E2] cursor-pointer'
                            }`}
                          >
                            <td className="py-2.5 pr-3 font-sans font-medium whitespace-nowrap">
                              <span
                                className="mr-2 inline-block h-2 w-2 rounded-full"
                                style={{ backgroundColor: ARCH_COLORS[arch.id] }}
                              />
                              {arch.shortName}
                            </td>
                            <td className="py-2.5 px-2.5 text-[11px] text-[#9AA0B0] whitespace-nowrap">
                              {arch.codeLabel} · d={arch.codeDistance}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-semibold text-white">
                              {formatCompactNumber(arch.totalPhysQubits)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right text-cyan-300">
                              {arch.compressionVsPlanar.toFixed(1)}×
                            </td>
                            <td className="py-2.5 px-2.5 text-right">{arch.moduleCount}</td>
                            <td className="py-2.5 px-2.5 text-right">
                              {arch.cryoHeatWatts20mK.toFixed(2)}W
                            </td>
                            <td className="py-2.5 px-2.5 text-right">
                              {arch.facilityPowerMw.toFixed(1)} MW
                            </td>
                            <td className="py-2.5 px-2.5 text-right">
                              {arch.terhalRatioRho.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right">
                              {arch.effectiveRuntimeHours.toFixed(1)}h
                            </td>
                            <td className={`py-2.5 pl-2.5 text-right font-semibold whitespace-nowrap ${st.colorClass}`}>
                              {st.symbol} {arch.wallsBrokenCount}/6
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: LEAN 4 FORMAL FEASIBILITY PROOF & LIVE DEPLOYMENT */}
          {activeTab === 'proof' && (
            <div className="space-y-5">
              {/* Pre-Check & Trigger Bar */}
              <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedSolution.leanProvablePrecheck ? (
                        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
                      )}
                      <h2 className="text-sm font-semibold text-white">
                        Pure Lean 4 Core Feasibility Certificate —{' '}
                        <span className="font-mono text-cyan-300">
                          {selectedSolution.leanTheoremName}
                        </span>
                      </h2>
                    </div>
                    <p className="text-xs text-[#9AA0B0]">
                      {selectedSolution.leanProvablePrecheck
                        ? 'All 6 physical wall inequalities and Q15 GateEnvelope invariants hold — ready for Tier-1 Lean 4 compilation and NonVacuityAudit.'
                        : 'Honest refutation mode: one or more physical ceilings are breached. Running Lean 4 will formally falsify & quarantine this blueprint.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!selectedSolution.leanProvablePrecheck && (
                      <button
                        type="button"
                        onClick={handleSolveMinimumSpec}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        Solve Minimum Spec
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleRunLeanVerification()}
                      disabled={verifyingLean}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-control px-4 py-2 text-xs font-semibold text-white hover:bg-accent disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      {verifyingLean ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      Run Lean 4 Compile &amp; Repair
                    </button>
                  </div>
                </div>

                {selectedSolution.leanBreachedClauses.length > 0 && (
                  <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-950/20 px-3 py-2.5 text-xs text-rose-200 space-y-1">
                    <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                      ✖ Breached Proof Clauses ({selectedSolution.leanBreachedClauses.length})
                    </div>
                    {selectedSolution.leanBreachedClauses.map((clause) => (
                      <div key={clause} className="font-mono text-[11.5px]">
                        · {clause}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Code & Verification Receipt Split */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                {/* Lean 4 Source & Witness */}
                <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 xl:col-span-7 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#8C919F]">
                      Compound Theorem + NonVacuityAudit Witness
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLean}
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#101218] px-2.5 py-1 text-[11px] text-[#C8CCD8] hover:text-white whitespace-nowrap shrink-0"
                    >
                      {copiedLean ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedLean ? 'Copied' : 'Copy Lean 4'}
                    </button>
                  </div>

                  <pre className="max-h-[340px] overflow-auto rounded-lg border border-white/[0.07] bg-[#0D0F14] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#D8DCE8]">
                    {isCompileResultFresh && compileResult
                      ? `${compileResult.repairedLeanSource}\n\n${compileResult.repairedWitnessSource}`
                      : `${selectedSolution.leanSource}\n\n${selectedSolution.witnessSource}`}
                  </pre>
                </section>

                {/* Compilation Receipt & JEPA Teaching */}
                <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 xl:col-span-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#8C919F]">
                      Kernel Compilation Receipt
                    </span>
                    {isCompileResultFresh && compileResult && (
                      <span
                        className={`font-mono text-xs font-semibold ${
                          compileResult.verified ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {compileResult.verified ? '● Tier-1 Certified' : '✖ Refuted & Quarantined'}
                      </span>
                    )}
                  </div>

                  {!isCompileResultFresh || !compileResult ? (
                    <div className="rounded-lg border border-white/[0.06] bg-[#101218] p-4 text-xs leading-relaxed text-[#8C919F]">
                      Click <span className="font-semibold text-white">Run Lean 4 Compile &amp; Repair</span> to
                      execute the Pure Lean 4 Core verifier on the live 6-wall inequalities and train
                      the Q15 JEPA world model on the certified GateEnvelope.
                    </div>
                  ) : (
                    <div className="space-y-3 font-mono text-xs tabular-nums">
                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/[0.07] bg-[#101218] p-3 text-[11.5px]">
                        <div>
                          <div className="text-[10px] uppercase text-[#787E8F]">Mode</div>
                          <div className="text-white">{compileResult.compilerMode}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-[#787E8F]">Axioms</div>
                          <div className="text-cyan-300">
                            {compileResult.axioms.join(', ') || 'none'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-[#787E8F]">Repair Passes</div>
                          <div className="text-white">{compileResult.repairIterations}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-[#787E8F]">Duration</div>
                          <div className="text-white">{compileResult.compileDurationMs} ms</div>
                        </div>
                        <div className="col-span-2 border-t border-white/[0.06] pt-2">
                          <div className="text-[10px] uppercase text-[#787E8F]">Statement SHA-256</div>
                          <div className="truncate text-[11px] text-[#B8BCC8]">
                            {compileResult.statementSha256}
                          </div>
                        </div>
                      </div>

                      {teachResult && compileResult.verified && (
                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3 text-[11.5px] text-emerald-200 space-y-1">
                          <div className="font-semibold text-emerald-300">
                            ● Q15 JEPA Trained on Certified Blueprint
                          </div>
                          <div>
                            Gen #{teachResult.generation} · OOD {teachResult.oodBeforeQ15}→
                            {teachResult.oodAfterQ15} Q15 · Freivalds{' '}
                            {teachResult.freivaldsPassed ? 'PASS' : 'HOLD'}
                          </div>
                        </div>
                      )}

                      {compileResult.diagnostics.length > 0 && (
                        <div className="rounded-lg border border-white/[0.07] bg-[#101218] p-3 space-y-1">
                          <div className="text-[10px] uppercase text-[#787E8F]">Diagnostics</div>
                          {compileResult.diagnostics.slice(0, 4).map((d, i) => (
                            <div key={i} className="text-[11px] text-[#D0D4E0]">
                              · {d}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {/* Action & Handoff Dock */}
              <section className="rounded-xl border border-white/[0.08] bg-[#141720] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Live WorkBenchQ Deployment &amp; Export
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowQasmPreview((v) => !v)}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    {showQasmPreview ? 'Hide OpenQASM 3.0 Probe' : 'Inspect OpenQASM 3.0 Probe'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handlePublishToWiki()}
                    disabled={
                      publishingWiki ||
                      !isCompileResultFresh ||
                      !compileResult?.verified ||
                      Boolean(compileResult?.quarantined)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    {publishingWiki ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <BookOpen className="h-3.5 w-3.5" />
                    )}
                    Publish Verified Blueprint to Wiki
                  </button>

                  {publishedPaperId && (
                    <button
                      type="button"
                      onClick={() => onOpenPublishedWikiPaper(publishedPaperId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap shrink-0"
                    >
                      Open in Knowledge Studio
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDeployBlueprint()}
                    disabled={deployingMesh}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Network className="h-3.5 w-3.5" />
                    Deploy Rack Fleet to Mesh &amp; JEPA
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onLoadQasmToCompiler(selectedSolution.qasmProbe);
                      onShowToast(`Loaded ${selectedSolution.shortName} syndrome probe into Compiler`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#1A1E29] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.08] whitespace-nowrap shrink-0"
                  >
                    <Cpu className="h-3.5 w-3.5 text-cyan-300" />
                    Load OpenQASM 3.0 Probe
                    <ArrowRight className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const att = buildArchitectChatAttachment(
                        spec,
                        selectedSolution,
                        bundle.baseline,
                      );
                      onDiscussInChat(
                        att,
                        `Critique this ${spec.targetLogicalQubits.toLocaleString()}-logical-qubit ${selectedSolution.shortName} architecture (${formatCompactNumber(selectedSolution.totalPhysQubits)} physical qubits, ${selectedSolution.compressionVsPlanar.toFixed(1)}× compression, ρ=${selectedSolution.terhalRatioRho.toFixed(2)}) and identify the hardest hardware risk.`,
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#1A1E29] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.08] whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                    Discuss Blueprint in Chat
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#12151E] px-3 py-2 text-xs text-[#C8CCD8] hover:text-white whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Brief (.md)
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#12151E] px-3 py-2 text-xs text-[#C8CCD8] hover:text-white whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Spec (.json)
                  </button>
                </div>

                {showQasmPreview && (
                  <pre className="overflow-x-auto rounded-lg border border-white/[0.07] bg-[#0D0F14] p-3 font-mono text-[11.5px] leading-relaxed text-cyan-200/90">
                    {selectedSolution.qasmProbe}
                  </pre>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
