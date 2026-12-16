/**
 * One Agent Army campaign, end to end, with no React in it.
 *
 * This is the body that used to live inside the Knowledge Studio page. Keeping
 * it here lets the app register it once at startup, so a campaign keeps running
 * while the person is on any other page. Everything it calls is local: the Lean
 * compiler path, the Tier-1 gate and the JEPA distillation. No cloud model.
 */
import type {
  GateEnvelope,
  SavedResearchReport,
  WikiDomainId,
  WikiPaperDoc,
} from '../types/workbench.ts';
import { draftVerifyAndTeachPaper, WIKI_DOMAIN_META } from './leanWikiEngine.ts';
import { formalizeSourceToWikiPaper, linkReportToWikiPaper } from './knowledgeBridge.ts';
import {
  loadAgentArmyState,
  recordArmyTrainingCycle,
  selectWeakestWikiDomain,
  updateAgentArmyState,
} from './wikiAgentArmyEngine.ts';
import { envelopeFingerprint, recordPaperEnvelope } from './knowledgeGraphEngine.ts';
import { verificationLabel } from '../lib/verificationLabel.ts';
import type { MissionExecutor } from './agentArmyRunner.ts';

export interface CampaignDeps {
  getOwnerId: () => string;
  getPapers: () => WikiPaperDoc[];
  getReports: () => SavedResearchReport[];
  getSim: () => {
    envelope: GateEnvelope;
    jepaState: unknown;
    fabric: unknown;
    latestReport: unknown;
  };
  onTeachJepa: (...args: never[]) => unknown;
  publishPaper: (paper: WikiPaperDoc) => Promise<void> | void;
  showToast: (message: string) => void;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createMissionExecutor(deps: CampaignDeps): MissionExecutor {
  let seq = 0;

  return async (request, { onStep, cancelled }) => {
    const papers = deps.getPapers();
    const reports = deps.getReports();
    const sim = deps.getSim();

    const targetDomain =
      request.domain ??
      (request.mode === 'weakest'
        ? selectWeakestWikiDomain(papers).domain
        : request.mode === 'rna'
        ? ('materials_lattice' as WikiDomainId)
        : undefined);

    const sourceReport =
      request.mode === 'report'
        ? reports.find((r) => r.id === request.reportId) ?? reports[0] ?? null
        : null;

    const targetLabel =
      request.label ??
      (sourceReport
        ? sourceReport.title
        : request.topic ??
          WIKI_DOMAIN_META[(targetDomain ?? 'quantum_control') as WikiDomainId].label);

    const army = loadAgentArmyState(papers, sim.fabric as never);

    onStep('scope', 'running');
    await pause(240);
    const activeDivisions = army.divisions.filter((d) => d.active).length;
    onStep(
      'scope',
      'done',
      `${targetLabel} · ${activeDivisions} division(s), ${army.totalUnitsDeployed} units assigned.`,
    );
    if (cancelled()) return null;

    onStep('research', 'running');
    await pause(260);
    const related = papers.slice(0, 40).filter((p) => (targetDomain ? p.domain === targetDomain : true));
    onStep(
      'research',
      'done',
      sourceReport
        ? `Reusing "${sourceReport.title.slice(0, 60)}" with ${sourceReport.citations?.length ?? 0} source(s) — no new paid call.`
        : `${related.length} related verified theorem(s) and ${reports.length} saved report(s) loaded as priors.`,
    );
    if (cancelled()) return null;

    onStep('formalize', 'running', 'Synthesizing a Pure Lean 4 Core candidate…');
    onStep('verify', 'running', 'Compiling with CEGIS auto-repair…');

    let paper: WikiPaperDoc | null = null;
    let teachResult: unknown;

    if (sourceReport) {
      // Formalize research that already exists on this device: no new paid call.
      const result = await formalizeSourceToWikiPaper({
        ownerId: deps.getOwnerId(),
        title: sourceReport.title,
        prompt: sourceReport.prompt,
        markdown: sourceReport.reportMarkdown,
        citations: sourceReport.citations ?? [],
        codeSteps: [],
        envelope: sim.envelope,
        jepaState: sim.jepaState as never,
        fabric: sim.fabric as never,
        latestReport: sim.latestReport as never,
        existingPaperCount: papers.length,
        onTeachJepa: deps.onTeachJepa as never,
      });
      if (result.paper) {
        await deps.publishPaper(result.paper);
        linkReportToWikiPaper(sourceReport.id, result.paper.id);
        paper = result.paper;
        teachResult = result.teachResult;
      }
    } else {
      seq += 1;
      const result = await draftVerifyAndTeachPaper({
        ownerId: deps.getOwnerId(),
        topic: request.topic,
        domainOverride: targetDomain,
        seq,
        envelope: sim.envelope,
        jepaState: sim.jepaState as never,
        fabric: sim.fabric as never,
        latestReport: sim.latestReport as never,
        exerciseAutoRepair: true,
        onTeachJepa: deps.onTeachJepa as never,
      });
      if (result.paper) {
        await deps.publishPaper(result.paper);
        paper = result.paper;
        teachResult = result.teachResult;
      }
    }

    if (!paper) {
      onStep('formalize', 'done', 'Candidate drafted.');
      onStep('verify', 'failed', 'Tier-1 gate rejected the proof. Nothing was published.');
      onStep('distill', 'skipped', 'Skipped — no verified proof to distill.');
      onStep('file', 'skipped', 'Skipped — nothing to file.');
      deps.showToast('Campaign quarantined by the Lean 4 Tier-1 gate.');
      return null;
    }

    recordPaperEnvelope(paper.id, envelopeFingerprint(sim.envelope));
    updateAgentArmyState(papers, sim.fabric as never, (latestArmy) =>
      recordArmyTrainingCycle({
        army: latestArmy,
        paper,
        teachResult: teachResult as never,
        mode: sourceReport ? 'full_campaign' : 'auto_evolution',
      }),
    );

    onStep('formalize', 'done', `Drafted \`${paper.theoremName}\` with a concrete witness.`);
    onStep(
      'verify',
      'done',
      `${verificationLabel(paper.compilerMode).short} after ${paper.repairIterations} repair pass${
        paper.repairIterations === 1 ? '' : 'es'
      }.`,
    );
    onStep(
      'distill',
      'done',
      `JEPA trained to Gen #${paper.jepaGeneration} · OOD ${paper.jepaOodBeforeQ15} → ${paper.jepaOodAfterQ15} Q15.`,
    );
    onStep('file', 'done', 'Filed to the Verified Wiki and indexed in the library.');
    deps.showToast(`Campaign published "${paper.theoremName}" (Gen #${paper.jepaGeneration})`);
    return paper;
  };
}
