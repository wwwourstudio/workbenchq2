import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_QUEUE,
  enqueueMission,
  nextQueuedMission,
  promoteMission,
  sortQueuedMissions,
} from '../src/engine/missionQueueEngine.ts';
import {
  createInitialAgentArmyState,
  subscribeAgentArmyState,
  toggleAgentDivisionActive,
  updateAgentArmyState,
} from '../src/engine/wikiAgentArmyEngine.ts';
import { buildKnowledgeGraph } from '../src/engine/knowledgeGraphEngine.ts';
import {
  createCanonicalWikiPapers,
  parseEnvelopeFromPaperWitness,
  synthesizeBenchmarkQasmFromPaper,
} from '../src/engine/leanWikiEngine.ts';
import { findSourceReportForPaper } from '../src/engine/knowledgeBridge.ts';

test('promoteMission moves item up in both canonical sort order and array position', () => {
  let q = { ...EMPTY_QUEUE };
  q = enqueueMission(q, {
    id: 'm1',
    topic: 'High priority baseline',
    reason: 'r1',
    priority: 'high',
    source: 'manual',
  });
  q = enqueueMission(q, {
    id: 'm2',
    topic: 'Normal item one',
    reason: 'r2',
    priority: 'normal',
    source: 'digest',
  });
  q = enqueueMission(q, {
    id: 'm3',
    topic: 'Normal item two',
    reason: 'r3',
    priority: 'normal',
    source: 'gap',
  });

  // Promote m3 above m2
  q = promoteMission(q, 'm3');
  const orderedAfterOne = sortQueuedMissions(q.missions);
  assert.equal(orderedAfterOne[0].id, 'm1');
  assert.equal(orderedAfterOne[1].id, 'm3');
  assert.equal(orderedAfterOne[2].id, 'm2');

  // Promote m3 again above high-priority m1
  q = promoteMission(q, 'm3');
  const orderedAfterTwo = sortQueuedMissions(q.missions);
  assert.equal(orderedAfterTwo[0].id, 'm3');
  assert.equal(nextQueuedMission(q)?.id, 'm3');
});

test('enqueueMission skips duplicate active topics regardless of whitespace or casing', () => {
  let q = { ...EMPTY_QUEUE };
  q = enqueueMission(q, {
    topic: '  qLDPC   decoder bounds ',
    reason: 'r1',
    priority: 'normal',
    source: 'manual',
  });
  const countBefore = q.missions.length;
  q = enqueueMission(q, {
    topic: 'qldpc decoder bounds',
    reason: 'duplicate',
    priority: 'high',
    source: 'digest',
  });
  assert.equal(q.missions.length, countBefore);
});

test('toggleAgentDivisionActive recalculates totalUnitsDeployed and updateAgentArmyState notifies listeners', () => {
  const dummyFabric = {
    generation: 2,
    promotionsCount: 3,
  } as Parameters<typeof createInitialAgentArmyState>[1];

  const base = createInitialAgentArmyState([], dummyFabric);
  assert.equal(base.totalUnitsDeployed, 250);

  const toggled = toggleAgentDivisionActive(base, 'axiomatics_corps');
  assert.equal(toggled.totalUnitsDeployed, 250 - 64);

  let notified = 0;
  const unsub = subscribeAgentArmyState((next) => {
    notified += 1;
    assert.equal(next.campaignFocus, 'quantum_control');
  });
  try {
    const updated = updateAgentArmyState([], dummyFabric, (curr) => ({
      ...curr,
      campaignFocus: 'quantum_control',
    }));
    assert.equal(updated.campaignFocus, 'quantum_control');
    assert.equal(notified, 1);
  } finally {
    unsub();
  }
});

test('buildKnowledgeGraph creates domain hubs, paper nodes, and edges cleanly', () => {
  const graph = buildKnowledgeGraph(
    [
      {
        id: 'p1',
        ownerId: 'u1',
        title: 'Q15 Clamp Bounds',
        domain: 'q15_core',
        abstract: 'abs',
        methodology: 'meth',
        empiricalTelemetry: 'tel',
        summaryPoints: ['Theorem clamp_ok guarantees safety'],
        theoremName: 'clamp_ok',
        leanSource: 'theorem clamp_ok : True := trivial',
        witnessSource: 'theorem w : True := trivial',
        statementSha256: 'abc123',
        axiomTier: 'tier1',
        compilerMode: 'lean4_kernel',
        repairIterations: 0,
        repairLog: [],
        qaPairs: [],
        jepaTaught: true,
        jepaGeneration: 2,
        jepaOodBeforeQ15: 30,
        jepaOodAfterQ15: 18,
        freivaldsPassed: true,
        citationsCount: 2,
        createdAtMs: 1000,
        updatedAtMs: 1000,
      },
    ],
    [],
    {},
  );
  assert.ok(graph.nodes.some((n) => n.id === 'domain:q15_core'));
  assert.ok(graph.nodes.some((n) => n.id === 'paper:p1'));
  assert.ok(graph.edges.some((e) => e.source === 'paper:p1' && e.target === 'domain:q15_core'));
});

test('parseEnvelopeFromPaperWitness & synthesizeBenchmarkQasmFromPaper ground QPU circuits in Lean witnesses', () => {
  const seeds = createCanonicalWikiPapers();
  assert.ok(seeds.length > 0);
  const paper = seeds[0];
  const parsed = parseEnvelopeFromPaperWitness(paper);
  assert.ok(parsed !== null);
  assert.ok(parsed.epsQ15 >= 0 && parsed.epsQ15 <= 32767);
  assert.ok(parsed.clampAlphaQ15 >= 1024 && parsed.clampAlphaQ15 <= 32767);

  const qasm = synthesizeBenchmarkQasmFromPaper(paper, {
    epsQ15: 128,
    maxDeltaQ15: 1024,
    maxResyncTicks: 32,
    maxActiveExactSlots: 4,
    batchWindowTicks: 16,
    envelopeHash: 'test',
  });
  assert.match(qasm, /^OPENQASM 3\.0;/);
  assert.ok(qasm.includes(paper.theoremName));
  assert.ok(qasm.includes('measure q'));
});

test('findSourceReportForPaper resolves reverse lineage back to originating research report', () => {
  const seeds = createCanonicalWikiPapers();
  const target = seeds[0];
  const reports = [
    {
      id: 'rep_42',
      ownerId: 'u1',
      title: 'Origin Study',
      prompt: 'Audit Q15 invariants',
      agent: 'deep-research-preview-04-2026' as const,
      interactionId: 'int_42',
      reportMarkdown: `# Study\n\nProves \`theorem ${target.theoremName}\``,
      citations: [],
      updatedAtMs: 5000,
    },
  ];
  const foundByMap = findSourceReportForPaper(target, reports, { rep_42: target.id });
  assert.equal(foundByMap?.id, 'rep_42');
  const foundByTheorem = findSourceReportForPaper(target, reports, {});
  assert.equal(foundByTheorem?.id, 'rep_42');
});
