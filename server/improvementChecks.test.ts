import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Q15_MAX,
  Q15_MIN,
  clampStepQ15,
  evaluateQ15Committee,
  provedMaxResyncTicks,
  selectCommitteeActiveSamples,
} from '../src/engine/q15.ts';
import {
  getPublishedWindowSigner,
  signSealedWindow,
  verifySealedWindowSignature,
} from './ed25519Chain.ts';
import { computeSealedWindowHash } from '../src/engine/formalMath.ts';
import {
  verifySealedReceiptChainEd25519,
  type SealedShardReceipt,
} from '../src/engine/agentJepaFabric.ts';
import {
  compileOpenQasmToQirArtifacts,
  mitigateBitstringDistribution,
} from '../src/engine/qirCompiler.ts';
import {
  compileOpenFermionHamiltonian,
  computeGatingCommitmentHex,
  computeGatingWeightsDigest,
  verifyGatingCommitmentReceipt,
} from '../src/engine/neuralQuantumEngine.ts';
import {
  QUANTUM_MASTERY_CAPABILITIES,
  RESEARCH_LONG_HORIZON_TARGETS,
} from '../src/engine/quantumMasteryCatalog.ts';

test('provedMaxResyncTicks certifies convergence from worst-case [-32768, 32767] gap to <= epsQ15', () => {
  for (const [eps, gain] of [
    [64, 16384],
    [32, 16384],
    [1, 16384],
    [16, 20000],
  ] as const) {
    const ticks = provedMaxResyncTicks(eps, gain);
    let pred = Q15_MIN;
    const target = Q15_MAX;
    for (let t = 0; t < ticks; t++) {
      pred = clampStepQ15(pred, target, gain);
    }
    assert.ok(
      Math.abs(target - pred) <= eps,
      `After ${ticks} ticks, residual ${Math.abs(target - pred)} exceeded eps=${eps}`,
    );
  }
});

test('Q15 committee spread bounds member errors and ranks top disagreement lanes', () => {
  const summary = evaluateQ15Committee([100, 140, 195, 160]);
  assert.equal(summary.loQ15, 100);
  assert.equal(summary.hiQ15, 195);
  assert.equal(summary.spreadQ15, 95);
  assert.equal(summary.certifiedMaxMemberErrorQ15, 95);

  const selected = selectCommitteeActiveSamples(
    [
      { id: 0, memberPredictionsQ15: [100, 102, 101] },
      { id: 1, memberPredictionsQ15: [100, 400, 250] },
      { id: 2, memberPredictionsQ15: [50, 150, 90] },
    ],
    2,
  );
  assert.deepEqual(
    selected.map((s) => s.id),
    [1, 2],
  );
  assert.equal(selected[0].committee.spreadQ15, 300);
});

test('Ed25519 window hash chain signs, verifies, and fails closed on tampering', async () => {
  const signer = getPublishedWindowSigner();
  assert.equal(signer.pubkeyHex.length, 64);

  const prevWindowHash = '00'.repeat(32);
  const domainHash = '22'.repeat(32);
  const digestHex = '11'.repeat(32);
  const windowNonce = 1;
  const seedId = 7;
  const epsQ15 = 128;
  const maxSqErrQ15 = 2048;
  const minMarginQ15 = 512;
  const clampAlphaQ15 = 16384;
  const subEpsDriftCapQ15 = 512;

  const sealedWindowHash = computeSealedWindowHash({
    prevWindowHash,
    domainHash,
    windowNonce,
    seedId,
    epsQ15,
    maxSqErrQ15,
    minMarginQ15,
    clampAlphaQ15,
    subEpsDriftCapQ15,
    digestHex,
  });

  const { signerPubkeyHex, windowSigHex } = signSealedWindow(
    sealedWindowHash,
    windowNonce,
    domainHash,
  );
  assert.equal(signerPubkeyHex, signer.pubkeyHex);
  assert.equal(windowSigHex.length, 128);
  assert.equal(
    verifySealedWindowSignature(
      sealedWindowHash,
      windowNonce,
      domainHash,
      signerPubkeyHex,
      windowSigHex,
    ),
    true,
  );

  // Tamper hash or signature
  const tamperedHash = (sealedWindowHash[0] === '0' ? '1' : '0') + sealedWindowHash.slice(1);
  assert.equal(
    verifySealedWindowSignature(
      tamperedHash,
      windowNonce,
      domainHash,
      signerPubkeyHex,
      windowSigHex,
    ),
    false,
  );
  const badSig = (windowSigHex[0] === '0' ? '1' : '0') + windowSigHex.slice(1);
  assert.equal(
    verifySealedWindowSignature(
      sealedWindowHash,
      windowNonce,
      domainHash,
      signerPubkeyHex,
      badSig,
    ),
    false,
  );

  const validReceipt: SealedShardReceipt = {
    epistemicMode: 'formally_proved',
    round: 1,
    windowNonce,
    domainHash,
    prevWindowHash,
    digestHex,
    sealedWindowHash,
    seedId,
    epsQ15,
    maxSqErrQ15,
    minMarginQ15,
    clampAlphaQ15,
    subEpsDriftCapQ15,
    totalDivergences: 0,
    totalResyncs: 0,
    meanSqErrQ15: 0,
    marginQ15: 1024,
    stateQ15: [0, 0],
    targetQ15: [0, 0],
    weightsQ15: [16384],
    source: 'express_shard_api',
    signerPubkeyHex,
    windowSigHex,
  };

  const chainCheck = await verifySealedReceiptChainEd25519([validReceipt]);
  assert.equal(chainCheck.valid, true);
  assert.equal(chainCheck.signaturesVerified, 1);

  const forgedCheck = await verifySealedReceiptChainEd25519([
    { ...validReceipt, windowSigHex: '00'.repeat(64) },
  ]);
  assert.equal(forgedCheck.valid, false);
});

test('display_sharpening never changes mitigatedFidelityPct and ZNE avoids Math.pow(p, 1.18)', () => {
  const qasm = 'OPENQASM 3.0;\nqubit[2] q;\nh q[0];\ncx q[0], q[1];';
  const displayArt = compileOpenQasmToQirArtifacts(qasm, 'test_display', 'superconducting_50q', {
    enabled: true,
    jitterThresholdRad: 0.06,
    mitigationMode: 'display_sharpening',
  });
  assert.equal(displayArt.mitigation.mitigatedFidelityPct, displayArt.mitigation.rawFidelityPct);
  assert.equal(displayArt.mitigation.fidelityGainPct, 0);

  const zneArt = compileOpenQasmToQirArtifacts(qasm, 'test_zne', 'superconducting_50q', {
    enabled: true,
    jitterThresholdRad: 0.06,
    mitigationMode: 'dd_zne',
  });
  const rows = [
    { bitstring: '00', probability: 0.5, shotCount: 500 },
    { bitstring: '11', probability: 0.495, shotCount: 495 },
    { bitstring: '01', probability: 0.005, shotCount: 5 },
  ];
  const out = mitigateBitstringDistribution(rows, 1000, zneArt.mitigation, qasm);
  assert.equal(out.length, 3);
  assert.equal(out.every((r) => !r.filteredJitter), true);
  assert.equal(out.some((r) => r.displayOnly === true), false);
});

test('SHA-256 GatingCommitmentReceipt verifies and rejects weight tampering', () => {
  const envelope = {
    epsQ15: 64,
    maxDeltaQ15: 256,
    maxResyncTicks: 12,
    maxActiveExactSlots: 4,
    batchWindowTicks: 16,
    envelopeHash: 'env_sha256_test_v1',
  };

  for (const api of [
    {
      digest: computeGatingWeightsDigest,
      commit: computeGatingCommitmentHex,
      verify: verifyGatingCommitmentReceipt,
    },
  ]) {
    const weights = [100, -250, 16384, -4096];
    const wd = api.digest(weights);
    assert.equal(wd.length, 64);
    const commitmentHex = api.commit(1, 5, envelope.envelopeHash, wd);
    assert.equal(commitmentHex.length, 64);

    const receipt = {
      receiptId: 'gcr_test_1',
      tick: 1,
      skippedCalls: 5,
      weightsDigestHex: wd,
      envelopeHash: envelope.envelopeHash,
      commitmentHex,
      digestBytes: 32,
      provingMs: 0.1,
      verifyMs: 0.1,
      verified: true,
    };

    const ok = api.verify(receipt, envelope, weights);
    assert.equal(ok.valid, true);
    assert.equal(ok.recomputedHex, commitmentHex);

    const bad = api.verify(receipt, envelope, [101, -250, 16384, -4096]);
    assert.equal(bad.valid, false);
  }

  const refHam = compileOpenFermionHamiltonian('H2', 'jordan_wigner');
  assert.match(refHam.trotterQasm, /Reference Hamiltonian H2/);
});

test('unreachable NiO, water-splitting, and SYK targets are moved to research_horizon', () => {
  const psii = QUANTUM_MASTERY_CAPABILITIES.find((c) => c.number === 5);
  const nio = QUANTUM_MASTERY_CAPABILITIES.find((c) => c.number === 22);
  assert.equal(psii?.roadmapStatus, 'research_horizon');
  assert.equal(nio?.roadmapStatus, 'research_horizon');
  assert.ok(RESEARCH_LONG_HORIZON_TARGETS.some((t) => /NiO/i.test(t.title)));
  assert.ok(RESEARCH_LONG_HORIZON_TARGETS.some((t) => /Photosystem II/i.test(t.title)));
  assert.ok(RESEARCH_LONG_HORIZON_TARGETS.some((t) => /SYK/i.test(t.title)));
});
