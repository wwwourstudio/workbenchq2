import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { analyzeLeanFile, buildCatalog, createOpenAiMathRouter, isSafeLeanPath, parseFormalizationYaml } from './openAiMathRouter.ts';

const YAML = `version: "v0.4"
status:
  scope: "Partial progress."
  main_results:
    - comparator_config: ComparatorChallenges/EulerPi.json
      declaration: OAI.NumberTheory.algebraicIndependent_e_pi
      file: OAI/NumberTheory/Transcendence/EulerPi.lean

    - comparator_config: ComparatorChallenges/EulerPi.json
      declaration: OAI.NumberTheory.algebraicIndependent_exp_pi
      file: OAI/NumberTheory/Transcendence/EulerPi.lean

    - declaration: OAI.Geometry.Arnold.main
      file: OAI/Geometry/Arnold/Main.lean
automation:
  tools: []
`;

const LEAN = `import Mathlib.Data.Real.Basic
import OAI.Common

theorem foo (a b : Nat) : a + b = b + a := by
  omega

lemma bar : True := by
  sorry

def baz : Nat := 3
`;

describe('openai/math bridge', () => {
  test('parses main results from formalization.yaml', () => {
    const rows = parseFormalizationYaml(YAML);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].comparatorConfig, 'ComparatorChallenges/EulerPi.json');
    assert.equal(rows[2].file, 'OAI/Geometry/Arnold/Main.lean');
  });

  test('builds a catalog with areas, comparators and modules', () => {
    const cat = buildCatalog(parseFormalizationYaml(YAML), ['OAI/NumberTheory/Transcendence/EulerPi.lean', 'OAI/Geometry/Arnold/Main.lean', 'OAI/Geometry/Arnold/Aux.lean'], 0);
    assert.equal(cat.formalizedPapersCount, 2);
    assert.equal(cat.formalizedDeclarationsCount, 3);
    assert.equal(cat.comparatorChallengeCount, 1);
    assert.equal(cat.totalLeanFiles, 3);
    assert.ok(cat.rows.some((r) => r.kind === 'lean_file' && r.path.endsWith('Aux.lean')));
    assert.equal(cat.rows.find((r) => r.kind === 'formalized')?.area, 'NumberTheory');
  });

  test('analyzes a Lean file into declarations and a Q15 trajectory', () => {
    const a = analyzeLeanFile('OAI/X/Y.lean', LEAN);
    assert.deepEqual(a.imports, ['Mathlib.Data.Real.Basic', 'OAI.Common']);
    assert.deepEqual(a.declarations.map((d) => d.name), ['foo', 'bar', 'baz']);
    assert.equal(a.sorryCount, 1);
    assert.ok(a.q15TrajectoryMatrix.length >= 1);
    for (const row of a.q15TrajectoryMatrix) for (const v of row) assert.ok(Number.isInteger(v) && v >= -32768 && v <= 32767);
    assert.deepEqual(analyzeLeanFile('OAI/X/Y.lean', LEAN).q15TrajectoryMatrix, a.q15TrajectoryMatrix, 'deterministic');
  });

  test('refuses paths outside the Lean library', () => {
    for (const bad of ['../secrets.lean.ts', 'a/../../b.lean', '/etc/passwd', 'x.txt', '']) assert.equal(isSafeLeanPath(bad), false, bad);
    assert.equal(isSafeLeanPath('OAI/NumberTheory/EulerPi.lean'), true);
  });

  describe('routes', () => {
    let base = '';
    let server: ReturnType<express.Express['listen']>;
    before(async () => {
      const fake = async (url: string) => {
        if (url.endsWith('/lean/formalization.yaml')) return new Response(YAML);
        if (url.includes('api.github.com')) return new Response('rate limited', { status: 403 });
        if (url.endsWith('/lean/OAI/Geometry/Arnold/Main.lean')) return new Response(LEAN);
        return new Response('nope', { status: 404 });
      };
      const app = express();
      app.use('/api/openai-math', createOpenAiMathRouter((_q, _s, n) => n(), fake as typeof fetch));
      server = app.listen(0);
      await new Promise((r) => server.once('listening', r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/openai-math`;
    });
    after(() => server.close());

    test('catalog works without the tree API', async () => {
      const res = await fetch(`${base}/catalog?kind=formalized`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as { items: unknown[]; summary: { formalizedDeclarationsCount: number } };
      assert.equal(data.items.length, 3);
      assert.equal(data.summary.formalizedDeclarationsCount, 3);
    });

    test('file returns an analysis, and bad paths are refused', async () => {
      const ok = await fetch(`${base}/file?path=${encodeURIComponent('OAI/Geometry/Arnold/Main.lean')}`);
      assert.equal(ok.status, 200);
      assert.equal(((await ok.json()) as { sorryCount: number }).sorryCount, 1);
      assert.equal((await fetch(`${base}/file?path=${encodeURIComponent('../x.lean.ts')}`)).status, 400);
      assert.equal((await fetch(`${base}/file?path=${encodeURIComponent('OAI/Missing.lean')}`)).status, 404);
    });
  });
});
