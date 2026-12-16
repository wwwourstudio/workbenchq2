import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bookmark,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  Loader2,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  Thermometer,
  Trash2,
} from 'lucide-react';
import {
  analyzeChipDesign,
  buildChipFormalMarkdown,
  buildChipResearchPrompt,
  CHIP_ARCH_META,
  CHIP_PRESETS,
  loadSavedChipDesigns,
  optimizeChipWithJepa,
  saveChipDesign,
  synthesizeChipOpenQasm,
  type ChipArchitectureId,
  type ChipCouplerEdge,
  type ChipDesignSpec,
  type ChipHeatmapLayer,
  type ChipJepaOptimizationResult,
  type ChipQubitNode,
  type ChipRoutingMode,
  type SavedChipDesign,
} from '../engine/chipDesignEngine';
import type { AgentJepaFabricState } from '../engine/agentJepaFabric';
import type { JepaWorldModelState } from '../engine/jepaEngine';
import type { GateEnvelope, WikiDomainId } from '../types/workbench';
import { Button, Disclosure, Panel, PanelHeader, Segmented, SliderField, Stat, StatRow } from './neural/NeuralUi';

export interface ChipDesignHandoff {
  name: string;
  architecture?: ChipArchitectureId;
  codeDistance?: number;
  seq: number;
}

export interface KnowledgeChipLabViewProps {
  envelope: GateEnvelope;
  fabric: AgentJepaFabricState;
  jepaState: JepaWorldModelState;
  certifying?: boolean;
  incomingHandoff?: ChipDesignHandoff | null;
  onShowToast: (msg: string) => void;
  onCompileQasm: (qasm: string) => void;
  onResearchChip: (prompt: string) => void;
  onCertifyChip: (name: string, markdown: string) => Promise<void>;
  onDiscussChip: (name: string, markdown: string) => void;
  onQueueArmyMission: (topic: string, domain: WikiDomainId) => void;
  onApplyRecommendedEnvelope?: (patch: Partial<GateEnvelope>) => void;
}

const HEATMAP_OPTIONS: Array<{ value: ChipHeatmapLayer; label: string }> = [
  { value: 'fidelity', label: '2Q Fidelity' },
  { value: 'crosstalk', label: 'Crosstalk' },
  { value: 'thermal', label: 'Thermal mW' },
  { value: 'jepa_surprise', label: 'JEPA Hotspot' },
];

export const KnowledgeChipLabView: React.FC<KnowledgeChipLabViewProps> = ({
  envelope,
  fabric,
  jepaState,
  certifying = false,
  incomingHandoff,
  onShowToast,
  onCompileQasm,
  onResearchChip,
  onCertifyChip,
  onDiscussChip,
  onQueueArmyMission,
  onApplyRecommendedEnvelope,
}) => {
  const [spec, setSpec] = useState<ChipDesignSpec>(() => ({ ...CHIP_PRESETS[0].spec }));
  const [heatmap, setHeatmap] = useState<ChipHeatmapLayer>('fidelity');
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [lastOpt, setLastOpt] = useState<ChipJepaOptimizationResult | null>(null);
  const [savedDesigns, setSavedDesigns] = useState<SavedChipDesign[]>(() => loadSavedChipDesigns());

  useEffect(() => {
    if (!incomingHandoff) return;
    const basePreset =
      CHIP_PRESETS.find((p) => p.spec.architecture === incomingHandoff.architecture) ??
      CHIP_PRESETS[0];
    setSpec({
      ...basePreset.spec,
      id: `chip_${Date.now().toString(36)}`,
      name: incomingHandoff.name.slice(0, 90),
      codeDistance: incomingHandoff.codeDistance ?? basePreset.spec.codeDistance,
    });
    setLastOpt(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, [incomingHandoff]);

  const analysis = useMemo(
    () => analyzeChipDesign(spec, fabric, jepaState),
    [spec, fabric, jepaState],
  );

  const selectedNode: ChipQubitNode | null = useMemo(
    () => (selectedNodeId !== null ? analysis.nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [analysis.nodes, selectedNodeId],
  );

  const selectedEdge: ChipCouplerEdge | null = useMemo(
    () => (selectedEdgeId ? analysis.edges.find((e) => e.id === selectedEdgeId) ?? null : null),
    [analysis.edges, selectedEdgeId],
  );

  const archMeta = CHIP_ARCH_META[spec.architecture];

  const handleSelectArch = (arch: ChipArchitectureId) => {
    const preset = CHIP_PRESETS.find((p) => p.spec.architecture === arch);
    const meta = CHIP_ARCH_META[arch];
    setSpec((prev) => ({
      ...prev,
      architecture: arch,
      targetTempMk: meta.defaultTempMk,
      gateDurationNs: meta.defaultGateNs,
      routingMode: preset?.spec.routingMode ?? prev.routingMode,
      jepaTuned: false,
    }));
    setLastOpt(null);
  };

  const handleRunJepaOptimize = () => {
    const result = optimizeChipWithJepa(spec, fabric, jepaState);
    setSpec(result.afterSpec);
    setLastOpt(result);
    onShowToast(
      `JEPA tuned "${result.afterSpec.name}": yield ${result.afterAnalysis.yieldPct}% (${
        result.yieldDeltaPct >= 0 ? `+${result.yieldDeltaPct}` : result.yieldDeltaPct
      }%), collisions ${result.beforeAnalysis.frequencyCollisions} → ${result.afterAnalysis.frequencyCollisions}`,
    );
  };

  const handleSave = () => {
    const next = saveChipDesign(spec, analysis);
    setSavedDesigns(next);
    onShowToast(`Saved "${spec.name}" to local chip vault.`);
  };

  const handleExportQasm = () => {
    const qasm = synthesizeChipOpenQasm(spec, analysis);
    const blob = new Blob([qasm], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'chip'}.qasm`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Exported OpenQASM 3.0 topology benchmark.');
  };

  const handleDeleteSaved = (id: string) => {
    const next = savedDesigns.filter((d) => d.id !== id);
    setSavedDesigns(next);
    try {
      window.localStorage.setItem('workbenchq_chip_designs_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const nodeColor = (n: ChipQubitNode): { fill: string; stroke: string } => {
    if (n.role === 'defective') {
      return { fill: '#2a181c', stroke: '#ef4444' };
    }
    if (heatmap === 'thermal') {
      const hot = Math.min(1, n.thermalUw / 65);
      if (hot > 0.72) return { fill: '#4b1f16', stroke: '#ff6e30' };
      if (hot > 0.45) return { fill: '#352a16', stroke: '#f59e0b' };
      return { fill: '#15282c', stroke: '#22d3ee' };
    }
    if (heatmap === 'jepa_surprise') {
      const s = n.jepaHotspotQ15 / 16000;
      if (s > 0.85) return { fill: '#471b16', stroke: '#ff4d00' };
      if (s > 0.45) return { fill: '#2a2234', stroke: '#c084fc' };
      return { fill: '#142a22', stroke: '#34d399' };
    }
    if (n.role === 'ancilla') return { fill: '#172336', stroke: '#38bdf8' };
    if (n.role === 'systolic_mac') return { fill: '#172c26', stroke: '#34d399' };
    return { fill: '#1e212d', stroke: '#94a3b8' };
  };

  const edgeStroke = (e: ChipCouplerEdge): string => {
    if (heatmap === 'crosstalk') {
      if (e.collision) return '#ef4444';
      if (e.crosstalkRiskPct > 35) return '#f59e0b';
      return '#22d3ee';
    }
    if (heatmap === 'jepa_surprise') {
      return e.collision ? '#ff4d00' : '#64748b';
    }
    if (e.collision) return '#ef4444';
    if (e.twoQubitErrPct < 0.22) return '#34d399';
    if (e.twoQubitErrPct < 0.42) return '#38bdf8';
    return '#f59e0b';
  };

  const worstSeverity = analysis.bottlenecks.some((b) => b.severity === 'critical')
    ? 'text-rose-400'
    : analysis.bottlenecks.some((b) => b.severity === 'warning')
    ? 'text-amber-300'
    : 'text-emerald-400';

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      {/* Top Executive Header & Architecture Selector */}
      <Panel>
        <PanelHeader
          icon={<Cpu className="h-4 w-4" />}
          title="Quantum & Q15 Chip Design Lab"
          description="Architect coupler lattices, inspect crosstalk/thermal die maps, auto-tune yield with JEPA priors, and export verified circuits or Lean proofs."
          actions={
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
              <span className={worstSeverity}>
                {spec.jepaTuned ? `JEPA Tuned · Gen #${fabric.generation}` : 'Baseline Layout'}
              </span>
              <Button
                variant="primary"
                size="sm"
                icon={<Sparkles className="h-3.5 w-3.5" />}
                onClick={handleRunJepaOptimize}
                title="Optimize harmonic frequency spacing, routing, and thermal zones using live JEPA Gen weights"
              >
                JEPA Auto-Tune
              </Button>
            </div>
          }
        />

        {/* Presets Bar */}
        <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {CHIP_PRESETS.map((preset) => {
            const active =
              spec.architecture === preset.spec.architecture &&
              spec.name === preset.spec.name;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setSpec({ ...preset.spec });
                  setLastOpt(null);
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
                className={`wb-studio-card rounded-lg border px-3 py-2 text-left ${
                  active
                    ? 'border-[#ff4d00]/60 bg-[#ff4d00]/[0.1]'
                    : 'border-white/[0.08] bg-[#101218] hover:bg-[#171a23]'
                }`}
              >
                <div className="truncate text-[12px] font-medium text-white">{preset.label}</div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#8E94A4]">
                  {preset.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* High-Signal Tabular Telemetry Strip */}
        <div className="mt-4 border-t border-white/[0.07] pt-3.5">
          <StatRow cols={4}>
            <Stat
              label="Physical / Logical"
              value={`${analysis.usableQubits}Q → ${analysis.logicalQubits}L`}
              hint={`d=${analysis.effectiveCodeDistance} · ${analysis.defectiveQubits} defect`}
              tone="neutral"
            />
            <Stat
              label="Mean 2Q Error"
              value={`${analysis.mean2QErrPct}%`}
              hint={`${analysis.frequencyCollisions} freq collision(s)`}
              tone={
                analysis.frequencyCollisions === 0 && analysis.mean2QErrPct < 0.3
                  ? 'positive'
                  : analysis.frequencyCollisions > 3
                  ? 'danger'
                  : 'warning'
              }
            />
            <Stat
              label="Thermal Budget"
              value={`${analysis.thermalLoadMw} / ${analysis.coolingBudgetMw} mW`}
              hint={
                analysis.coolingHeadroomMw >= 0
                  ? `+${analysis.coolingHeadroomMw} mW headroom`
                  : `${analysis.coolingHeadroomMw} mW over`
              }
              tone={analysis.coolingHeadroomMw >= 0 ? 'positive' : 'danger'}
            />
            <Stat
              label="Die Yield · Logical Err"
              value={`${analysis.yieldPct}%`}
              hint={`${analysis.logicalErrPerCycle}/cyc · T1 ${analysis.avgT1Us}µs`}
              tone={analysis.yieldPct >= 90 ? 'positive' : analysis.yieldPct >= 75 ? 'neutral' : 'warning'}
            />
          </StatRow>
        </div>
      </Panel>

      {/* Main Split Floorplan Console: Left Controls + Interactive SVG Die Stage */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Parameter Console */}
        <Panel className="lg:col-span-4 space-y-3.5">
          <div>
            <label className="block space-y-1">
              <span className="font-mono text-[10.5px] text-[#8E94A4]">Blueprint Name</span>
              <input
                type="text"
                value={spec.name}
                onChange={(e) => setSpec((prev) => ({ ...prev, name: e.target.value.slice(0, 90) }))}
                className="h-8 w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
              />
            </label>
          </div>

          <div>
            <label className="block space-y-1">
              <span className="font-mono text-[10.5px] text-[#8E94A4]">Hardware Architecture</span>
              <select
                value={spec.architecture}
                onChange={(e) => handleSelectArch(e.target.value as ChipArchitectureId)}
                className="h-8 w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
              >
                {(Object.keys(CHIP_ARCH_META) as ChipArchitectureId[]).map((id) => (
                  <option key={id} value={id}>
                    {CHIP_ARCH_META[id].label}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1 text-[11px] leading-snug text-[#8E94A4]">{archMeta.summary}</p>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3">
            <SliderField
              label="Rows"
              ariaLabel="Lattice rows"
              valueLabel={`${spec.rows}`}
              min={4}
              max={10}
              step={1}
              value={spec.rows}
              onChange={(rows) => setSpec((p) => ({ ...p, rows, jepaTuned: false }))}
            />
            <SliderField
              label="Columns"
              ariaLabel="Lattice columns"
              valueLabel={`${spec.cols}`}
              min={4}
              max={12}
              step={1}
              value={spec.cols}
              onChange={(cols) => setSpec((p) => ({ ...p, cols, jepaTuned: false }))}
            />
          </div>

          <SliderField
            label="Coupler Detuning Spacing"
            ariaLabel="Coupler detuning spacing in MHz"
            valueLabel={`${spec.couplerSpacingMhz} MHz`}
            min={18}
            max={120}
            step={2}
            value={spec.couplerSpacingMhz}
            onChange={(couplerSpacingMhz) =>
              setSpec((p) => ({ ...p, couplerSpacingMhz, jepaTuned: false }))
            }
          />

          <SliderField
            label="2Q Gate Duration"
            ariaLabel="Two-qubit gate duration in nanoseconds"
            valueLabel={`${spec.gateDurationNs} ns`}
            min={10}
            max={280}
            step={2}
            value={spec.gateDurationNs}
            onChange={(gateDurationNs) =>
              setSpec((p) => ({ ...p, gateDurationNs, jepaTuned: false }))
            }
          />

          <div className="grid grid-cols-2 gap-3">
            <SliderField
              label="Code Distance"
              ariaLabel="Target QEC code distance"
              valueLabel={`d=${spec.codeDistance}`}
              min={3}
              max={11}
              step={2}
              value={spec.codeDistance}
              onChange={(codeDistance) => setSpec((p) => ({ ...p, codeDistance }))}
            />
            <SliderField
              label="Fab Defect Rate"
              ariaLabel="Fabrication defect rate percentage"
              valueLabel={`${spec.defectRatePct}%`}
              min={0}
              max={12}
              step={0.5}
              value={spec.defectRatePct}
              onChange={(defectRatePct) => setSpec((p) => ({ ...p, defectRatePct, jepaTuned: false }))}
            />
          </div>

          <div>
            <div className="mb-1 font-mono text-[10.5px] text-[#8E94A4]">Coupler Routing Topology</div>
            <Segmented
              ariaLabel="Coupler routing mode"
              size="sm"
              value={spec.routingMode}
              onChange={(routingMode: ChipRoutingMode) =>
                setSpec((p) => ({ ...p, routingMode, jepaTuned: false }))
              }
              options={[
                { value: 'nearest_neighbor', label: 'Static' },
                { value: 'tunable_coupler', label: 'Tunable' },
                { value: 'shuttle_all_to_all', label: 'Non-local' },
              ]}
            />
          </div>

          {/* Live Bottleneck Diagnostics */}
          <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
            <div className="font-mono text-[10.5px] text-[#8E94A4]">Physical Diagnostics</div>
            {analysis.bottlenecks.map((b) => (
              <div
                key={b.id}
                className={`rounded-lg border px-2.5 py-2 text-[11.5px] ${
                  b.severity === 'critical'
                    ? 'border-rose-500/30 bg-rose-500/[0.06] text-rose-200'
                    : b.severity === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/[0.06] text-amber-200'
                    : 'border-emerald-500/25 bg-emerald-500/[0.05] text-emerald-200'
                }`}
              >
                <div className="font-medium">{b.title}</div>
                <div className="mt-0.5 text-[11px] opacity-85">{b.detail}</div>
              </div>
            ))}
          </div>
        </Panel>

        {/* Main Interactive Die Floorplan Canvas */}
        <Panel className="lg:col-span-8 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">
                  Die Topology &amp; Physical Floorplan
                </h2>
                <p className="font-mono text-[10.5px] text-[#8E94A4] tabular-nums">
                  {analysis.edges.length} active couplers · Cycle {analysis.cycleTimeNs} ns · JEPA Resilience{' '}
                  {analysis.jepaResilienceScore}%
                </p>
              </div>
              <Segmented
                ariaLabel="Die heatmap layer"
                size="sm"
                value={heatmap}
                onChange={setHeatmap}
                options={HEATMAP_OPTIONS}
              />
            </div>

            <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0B0D12]">
              <svg
                viewBox="0 0 640 400"
                className="h-[290px] w-full sm:h-[340px] cursor-crosshair select-none"
                role="img"
                aria-label={`${spec.name} physical chip topology`}
              >
                <defs>
                  <pattern id="chip-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                    <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(255,255,255,0.035)" strokeWidth="1" />
                  </pattern>
                </defs>
                <rect width="640" height="400" fill="url(#chip-grid)" />

                {/* Coupler Edges */}
                {analysis.edges.map((e) => {
                  const isSel = selectedEdgeId === e.id;
                  return (
                    <line
                      key={e.id}
                      x1={e.x1}
                      y1={e.y1}
                      x2={e.x2}
                      y2={e.y2}
                      stroke={edgeStroke(e)}
                      strokeWidth={isSel ? 3.8 : e.collision ? 2.6 : 1.7}
                      strokeOpacity={isSel ? 1 : e.collision ? 0.92 : 0.62}
                      strokeDasharray={e.collision ? '4 3' : undefined}
                      className="cursor-pointer transition-opacity hover:opacity-100"
                      onClick={() => {
                        setSelectedEdgeId(e.id);
                        setSelectedNodeId(null);
                      }}
                    />
                  );
                })}

                {/* Qubit / Q15 Tiles */}
                {analysis.nodes.map((n) => {
                  const colors = nodeColor(n);
                  const isSel = selectedNodeId === n.id;
                  const radius = spec.rows * spec.cols > 72 ? 8.5 : 11;
                  return (
                    <g
                      key={n.id}
                      className="cursor-pointer"
                      onClick={() => {
                        setSelectedNodeId(n.id);
                        setSelectedEdgeId(null);
                      }}
                    >
                      {isSel && (
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r={radius + 5}
                          fill="none"
                          stroke="#ff4d00"
                          strokeWidth="1.5"
                          strokeDasharray="3 2"
                        />
                      )}
                      {n.role === 'systolic_mac' ? (
                        <rect
                          x={n.x - radius}
                          y={n.y - radius}
                          width={radius * 2}
                          height={radius * 2}
                          rx={3}
                          fill={colors.fill}
                          stroke={isSel ? '#ffffff' : colors.stroke}
                          strokeWidth={isSel ? 2 : 1.4}
                        />
                      ) : (
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r={radius}
                          fill={colors.fill}
                          stroke={isSel ? '#ffffff' : colors.stroke}
                          strokeWidth={isSel ? 2 : 1.4}
                        />
                      )}
                      {spec.rows * spec.cols <= 64 && (
                        <text
                          x={n.x}
                          y={n.y + 3}
                          textAnchor="middle"
                          fontSize="7.5"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#e4e5e9"
                        >
                          {n.role === 'defective' ? '×' : `Q${n.id}`}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Probe HUD Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] bg-[#10131A] px-3 py-2 font-mono text-[11px] tabular-nums text-[#C8CDD8]">
                {selectedNode ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-semibold text-white">
                      Node Q{selectedNode.id} ({selectedNode.role.toUpperCase()})
                    </span>
                    <span>f={selectedNode.frequencyGhz} GHz</span>
                    <span>T1={selectedNode.t1Us} µs</span>
                    <span>RO err={selectedNode.readoutErrPct}%</span>
                    <span>Heat={selectedNode.thermalUw} µW</span>
                    <span className="text-cyan-300">JEPA={selectedNode.jepaHotspotQ15} Q15</span>
                  </div>
                ) : selectedEdge ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-semibold text-white">
                      Coupler Q{selectedEdge.from} ↔ Q{selectedEdge.to}
                    </span>
                    <span>Δf={selectedEdge.detuningMhz} MHz</span>
                    <span>2Q err={selectedEdge.twoQubitErrPct}%</span>
                    <span>Crosstalk={selectedEdge.crosstalkRiskPct}%</span>
                    <span className={selectedEdge.collision ? 'text-rose-400' : 'text-emerald-400'}>
                      {selectedEdge.collision ? 'FREQUENCY COLLISION' : 'NOMINAL SPACING'}
                    </span>
                  </div>
                ) : (
                  <span className="text-[#8E94A4]">
                    Click any qubit tile or coupler line to inspect frequency, T1, crosstalk, and JEPA hotspot score.
                  </span>
                )}
                <div className="flex items-center gap-3 text-[10px] text-[#8E94A4]">
                  <span className="text-emerald-400">Nominal</span>
                  <span className="text-cyan-300">Ancilla</span>
                  <span className="text-rose-400">Collision / Defect</span>
                </div>
              </div>
            </div>
          </div>

          {/* JEPA Before / After Optimization Card */}
          {lastOpt && (
            <div className="wb-studio-reveal mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                  <Activity className="h-3.5 w-3.5" />
                  <span>JEPA Gen #{fabric.generation} Surrogate Optimization Delta</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-white">
                  <span>
                    Yield {lastOpt.beforeAnalysis.yieldPct}% → {lastOpt.afterAnalysis.yieldPct}%
                  </span>
                  <span>
                    Collisions {lastOpt.beforeAnalysis.frequencyCollisions} →{' '}
                    {lastOpt.afterAnalysis.frequencyCollisions}
                  </span>
                  <span>Suppression ×{lastOpt.logicalErrImprovementFactor}</span>
                </div>
              </div>
              <ul className="mt-2 space-y-0.5 text-[11.5px] text-[#C8CDD8]">
                {lastOpt.actionsApplied.map((act) => (
                  <li key={act}>· {act}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Cross-Studio Synergy Action Ribbon */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="primary"
                size="sm"
                icon={
                  certifying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )
                }
                disabled={certifying}
                onClick={() => void onCertifyChip(spec.name, buildChipFormalMarkdown(spec, analysis))}
                title="Certify this chip's error & thermal bounds into the Verified Wiki via Lean 4"
              >
                {certifying ? 'Certifying…' : 'Certify to Wiki'}
              </Button>
              <Button
                size="sm"
                icon={<Cpu className="h-3.5 w-3.5 text-cyan-300" />}
                onClick={() => onCompileQasm(synthesizeChipOpenQasm(spec, analysis))}
                title="Synthesize topology-aware OpenQASM 3.0 parity benchmark and open in Compiler"
              >
                Compile QASM
              </Button>
              <Button
                size="sm"
                icon={<Compass className="h-3.5 w-3.5 text-[#ff6e30]" />}
                onClick={() => onResearchChip(buildChipResearchPrompt(spec, analysis))}
                title="Investigate this chip's bottleneck with Deep Research"
              >
                Deep Research
              </Button>
              <Button
                size="sm"
                icon={<Swords className="h-3.5 w-3.5" />}
                onClick={() => {
                  onQueueArmyMission(
                    `Prove tighter Q15 stability & coupler frequency bounds for ${spec.name} (${analysis.frequencyCollisions} collisions, d=${analysis.effectiveCodeDistance})`,
                    analysis.domain,
                  );
                }}
                title="Queue a 0-token Agent Army mission to prove tighter stability bounds for this chip"
              >
                Queue Army
              </Button>
              <Button
                size="sm"
                icon={<MessageSquare className="h-3.5 w-3.5" />}
                onClick={() => onDiscussChip(spec.name, buildChipFormalMarkdown(spec, analysis))}
                title="Attach chip spec to Chat and audit trade-offs"
              >
                Chat
              </Button>
              {onApplyRecommendedEnvelope && (
                <Button
                  size="sm"
                  icon={<Thermometer className="h-3.5 w-3.5 text-emerald-400" />}
                  onClick={() => {
                    onApplyRecommendedEnvelope(analysis.recommendedEnvelope);
                    onShowToast(
                      `Applied chip GateEnvelope (epsQ15=${analysis.recommendedEnvelope.epsQ15}, resync=${analysis.recommendedEnvelope.maxResyncTicks}t)`,
                    );
                  }}
                  title="Sync recommended Q15 envelope bounds to the live simulator"
                >
                  Apply Envelope
                </Button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Button size="sm" icon={<Bookmark className="h-3.5 w-3.5" />} onClick={handleSave}>
                Save
              </Button>
              <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={handleExportQasm}>
                .qasm
              </Button>
              <Button
                size="sm"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => {
                  const base = CHIP_PRESETS.find((p) => p.spec.architecture === spec.architecture) ?? CHIP_PRESETS[0];
                  setSpec({ ...base.spec });
                  setLastOpt(null);
                }}
                title="Reset to architecture baseline"
              >
                Reset
              </Button>
            </div>
          </div>
        </Panel>
      </div>

      {/* Saved Chip Designs Vault & Q15 Envelope Summary */}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-white">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Synthesized Q15 GateEnvelope Projection</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-[#C8CDD8]">
            <span>epsQ15={analysis.recommendedEnvelope.epsQ15}</span>
            <span>maxSqErr={analysis.recommendedEnvelope.maxSqErrQ15}</span>
            <span>alpha={analysis.recommendedEnvelope.clampAlphaQ15}</span>
            <span>resync={analysis.recommendedEnvelope.maxResyncTicks}t</span>
            <span className="text-cyan-300">JEPA drift={analysis.jepaPredictedDriftQ15} Q15</span>
          </div>
        </div>

        <Disclosure
          className="mt-3"
          title="Saved chip blueprints"
          summary={`${savedDesigns.length} in local vault`}
        >
          {savedDesigns.length === 0 ? (
            <p className="text-xs text-[#8E94A4]">
              Click Save above to keep chip designs here for rapid side-by-side comparison.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {savedDesigns.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#101218] px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSpec({ ...d.spec });
                      setLastOpt(null);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-medium text-white">{d.spec.name}</div>
                    <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#8E94A4] tabular-nums">
                      {CHIP_ARCH_META[d.spec.architecture].shortLabel} · {d.yieldPct}% yield · {d.logicalQubits}L
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSaved(d.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#7D8291] hover:text-rose-400"
                    aria-label={`Delete ${d.spec.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Disclosure>
      </Panel>
    </div>
  );
};
