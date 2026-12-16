import React, { useMemo, useState } from 'react';
import { Check, Gem, Minus, RefreshCw, Sparkles, Wrench } from 'lucide-react';
import { Button, InlineNotice, Panel, PanelHeader, StatusPill } from './NeuralUi';
import { refreshKernelHub, useKernelHub } from '../../services/useKernelHub.ts';
import { recordReleaseKernelScore, runKernelTests, type KernelTestReport } from '../../engine/kernelTests.ts';
import { simulationStore, useSimSelector } from '../../store/simulationStore';
import { useJepaEvolutionSnapshot } from '../JepaModuleShell';
import { liveSseClient, type LiveServerAgentMission } from '../../engine/liveSseClient';

const TRAIN_KERNELS = 3;
const TICKS_PER_KERNEL = 16;

/**
 * Solved kernels as guardrail tests for the local model, plus a local training pass on the
 * ones it fails. Runs on this device only; reads public kernel fields from the hub.
 */
export const KernelTestsPanel: React.FC<{ onOpenHub?: () => void }> = ({ onOpenHub }) => {
  const hub = useKernelHub();
  const tiles = useSimSelector((s) => s.tiles);
  const activeReleaseId = useJepaEvolutionSnapshot().activeReleaseId;
  const report = useMemo(() => runKernelTests(hub.kernels, tiles), [hub.kernels, tiles]);
  const [training, setTraining] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [repairMission, setRepairMission] = useState<LiveServerAgentMission | null>(null);
  const [lastTrain, setLastTrain] = useState<{ before: KernelTestReport; after: KernelTestReport } | null>(null);

  React.useEffect(() => {
    recordReleaseKernelScore(activeReleaseId, report);
  }, [activeReleaseId, report]);

  const failing = report.results.filter((r) => !r.passed);

  const dispatchJepaDiagnostic = async () => {
    if (diagnosing || failing.length === 0) return;
    setDiagnosing(true);
    try {
      const target = failing[0];
      const mission = await liveSseClient.createServerAgentMission({
        title: `Diagnose failing kernel: ${target.title}`,
        domain: 'q15_core',
        theoremName: target.kernelId,
        prompt: `Kernel test regression on ${failing.length} solved kernel(s) (e.g., ${target.title}: model ${target.modelPct}% vs target ${target.targetPct}% at epsQ15=${target.epsQ15}). Synthesize gate envelope & Q15 distillation repair.`,
        autoRun: true,
      });
      if (mission) setRepairMission(mission);
    } finally {
      setDiagnosing(false);
    }
  };

  const trainOnFailing = async () => {
    if (training || failing.length === 0) return;
    setTraining(true);
    const before = report;
    const orig = simulationStore.getState().envelope;
    try {
      for (const r of failing.slice(0, TRAIN_KERNELS)) {
        simulationStore.updateEnvelope({ epsQ15: r.epsQ15, maxDeltaQ15: r.maxDeltaQ15 });
        await simulationStore.executeBatchTicks({
          epsQ15: r.epsQ15,
          maxDeltaQ15: r.maxDeltaQ15,
          maxResyncTicks: orig.maxResyncTicks,
          tileCount: simulationStore.getState().tiles.length,
          ticksPerPrompt: TICKS_PER_KERNEL,
          inputSource: 'kernel-tests',
          assumeYes: true,
        });
        simulationStore.runAgentJepaFlywheel(1);
      }
    } finally {
      simulationStore.updateEnvelope({ epsQ15: orig.epsQ15, maxDeltaQ15: orig.maxDeltaQ15 });
      const after = runKernelTests(hub.kernels, simulationStore.getState().tiles);
      setLastTrain({ before, after });
      setTraining(false);
    }
  };

  return (
    <Panel>
      <PanelHeader
        icon={<Gem className="h-4 w-4" />}
        title="Kernel tests"
        description="Every solved kernel is a test: does your local model reach the kernel's quiet regime on your own stream? Nothing leaves this device."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {report.total > 0 && (
              <StatusPill tone={report.passed === report.total ? 'positive' : report.passed ? 'warning' : 'danger'}>
                {report.passed}/{report.total} pass
              </StatusPill>
            )}
            <Button variant="ghost" onClick={() => void refreshKernelHub()} title="Reload solved kernels from the hub">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            {failing.length > 0 && (
              <Button
                variant="secondary"
                busy={diagnosing}
                onClick={() => void dispatchJepaDiagnostic()}
                title="Dispatch an Agent Army JEPA repair mission for failing solved kernels"
              >
                <Wrench className="h-3.5 w-3.5 text-[#ff6e30]" />
                JEPA Diagnose
              </Button>
            )}
            <Button
              onClick={() => void trainOnFailing()}
              disabled={training || failing.length === 0}
              title={`Run ${TICKS_PER_KERNEL} ticks plus one flywheel round in each failing kernel's regime (up to ${TRAIN_KERNELS}), then restore your envelope and re-test`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {training ? 'Training…' : failing.length ? `Train on ${Math.min(TRAIN_KERNELS, failing.length)} failing` : 'All passing'}
            </Button>
          </div>
        }
      />

      {repairMission && (
        <div className="mt-3">
          <InlineNotice tone={repairMission.status === 'failed' ? 'danger' : 'positive'} icon={<Wrench className="h-3.5 w-3.5" />}>
            Agent Army repair #{repairMission.id.slice(0, 8)} ({repairMission.status}): {repairMission.summary}
          </InlineNotice>
        </div>
      )}

      {lastTrain && (
        <p className="mt-3 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2 font-mono text-[11.5px] text-[#A5AAB8]">
          Last training pass: {lastTrain.before.passed}/{lastTrain.before.total} → {lastTrain.after.passed}/
          {lastTrain.after.total} kernels reproduced
          {lastTrain.after.passed > lastTrain.before.passed ? ' · improved' : lastTrain.after.passed < lastTrain.before.passed ? ' · regressed, consider restoring a release' : ' · no change yet'}
        </p>
      )}

      {report.total === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-white/[0.1] px-4 py-6 text-center text-sm text-[#9499A8]">
          {hub.offline
            ? 'The kernel hub is unreachable right now. Tests run as soon as it answers.'
            : 'No solved Q15 kernels yet. Claim one from a verified window and it becomes a test here.'}
          {onOpenHub && (
            <div className="mt-3">
              <Button variant="secondary" onClick={onOpenHub}>
                Open Kernels of Truth
              </Button>
            </div>
          )}
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-white/[0.06] rounded-lg border border-white/[0.07]">
          {report.results.map((r) => (
            <li key={r.kernelId} className="flex items-center gap-3 px-3 py-2">
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${r.passed ? 'bg-emerald-400/15 text-emerald-400' : 'bg-white/[0.06] text-[#7E8494]'}`}
              >
                {r.passed ? <Check className="h-2.5 w-2.5" /> : <Minus className="h-2.5 w-2.5" />}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#E4E6EE]">{r.title}</span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#9499A8]">
                model {r.modelPct}% / kernel {r.targetPct}% silent · ε={r.epsQ15}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] leading-snug text-[#7E8494]">
        A pass means the live model is at least as quiet as the kernel at the kernel's ε, measured on
        your tiles' misses at prediction time. It is not a replay of the solver's window, which stays with them.
      </p>
    </Panel>
  );
};
