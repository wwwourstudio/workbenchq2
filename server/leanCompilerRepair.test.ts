import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileAndAutoRepairLean, detectLakeBinary } from './leanCompilerRepair.ts';

const witness = 'theorem w : 1 = 1 := by\n  omega';

function verified(leanSource: string): boolean {
  return compileAndAutoRepairLean({ leanSource, witnessSource: witness, theoremName: 't' }).verified;
}

test('native Lean execution is disabled unless explicitly enabled', () => {
  delete process.env.WORKBENCH_ENABLE_NATIVE_LEAN;
  assert.equal(detectLakeBinary(), false);
});

test('a plain theorem still verifies', () => {
  assert.equal(verified('theorem t : 1 = 1 := by\n  omega'), true);
});

test('rejects #eval with process execution', () => {
  assert.equal(verified('theorem t : 1 = 1 := by\n  omega\n#eval IO.Process.run {cmd := "id"}'), false);
});

test("rejects code hidden behind a '\"' char literal desync", () => {
  const src = [
    "def q1 : Char := '\"'",
    'def s1 : String := "/-"',
    '#eval (IO.Process.run {cmd := "id"})',
    'def s2 : String := "-/"',
    "def q2 : Char := '\"'",
    'theorem t : 1 = 1 := by\n  omega',
  ].join('\n');
  assert.equal(verified(src), false);
});

test('rejects unsafeBaseIO and `open IO in` process access', () => {
  const src = [
    'open IO in',
    'def x : Bool := (unsafeBaseIO (do let _ ← (Process.output {cmd := "id"}).toBaseIO; pure true))',
    'theorem t : 1 = 1 := by\n  omega',
  ].join('\n');
  assert.equal(verified(src), false);
});
