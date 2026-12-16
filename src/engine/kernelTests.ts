/**
 * Solved kernels as unit tests for the local world model.
 *
 * A solved Q15 kernel states a regime: "at eps E and clamp m, at least P% of lanes were
 * silent" (the model predicted them within E). We replay that claim against the live model:
 * the share of tiles whose miss at prediction time was within the kernel's eps. The model
 * passes when it is at least as quiet as the kernel. This reads only public kernel fields
 * and the device's own tiles; nothing leaves the device.
 *
 * Honest limits: the live tiles are not the kernel's original window (that stays with its
 * solver), so a pass means "this model reaches the kernel's regime on your stream", not a
 * replay of the solver's data.
 */
import type { PublicKernel } from './kernelsOfTruth.ts';

export interface KernelTestTile {
  actualQ15: number;
  predQ15: number;
  missQ15?: number;
}

export interface KernelTestResult {
  kernelId: string;
  title: string;
  epsQ15: number;
  maxDeltaQ15: number;
  /** Silent share the kernel proved. */
  targetPct: number;
  /** Silent share the live model reaches at the kernel's eps. */
  modelPct: number;
  passed: boolean;
}

export interface KernelTestReport {
  results: KernelTestResult[];
  passed: number;
  total: number;
  /** 0..100, or null when there is nothing to test. */
  passRatePct: number | null;
  ranAtMs: number;
}

/** Kernels that carry a testable regime: solved, Q15 world model, with envelope and silent share. */
export function testableKernels(kernels: PublicKernel[] | null | undefined): PublicKernel[] {
  if (!Array.isArray(kernels)) return [];
  return kernels.filter(
    (k) =>
      Boolean(k) &&
      k.status === 'solved' &&
      k.domain === 'q15_world_model' &&
      k.proof?.envelope !== undefined &&
      typeof k.proof?.silentPct === 'number',
  );
}

export function modelSilentPct(tiles: KernelTestTile[] | null | undefined, epsQ15: number): number {
  if (!Array.isArray(tiles) || tiles.length === 0) return 0;
  let silent = 0;
  for (const t of tiles) {
    const miss = typeof t.missQ15 === 'number' ? t.missQ15 : t.actualQ15 - t.predQ15;
    if (Math.abs(miss) <= epsQ15) silent += 1;
  }
  return Math.round((100 * silent) / tiles.length);
}

export function runKernelTests(
  kernels: PublicKernel[] | null | undefined,
  tiles: KernelTestTile[] | null | undefined,
  now = Date.now(),
): KernelTestReport {
  const safeTiles = Array.isArray(tiles) ? tiles : [];
  const results: KernelTestResult[] = testableKernels(kernels).map((k) => {
    const env = k.proof.envelope!;
    const targetPct = k.proof.silentPct!;
    const modelPct = modelSilentPct(safeTiles, env.epsQ15);
    return {
      kernelId: k.id,
      title: k.title,
      epsQ15: env.epsQ15,
      maxDeltaQ15: env.maxDeltaQ15,
      targetPct,
      modelPct,
      passed: safeTiles.length > 0 && modelPct >= targetPct,
    };
  });
  const passed = results.filter((r) => r.passed).length;
  return {
    results,
    passed,
    total: results.length,
    passRatePct: results.length ? Math.round((100 * passed) / results.length) : null,
    ranAtMs: now,
  };
}

/** Pass rate per release, kept on this device so Releases can show a trust badge. */
const RELEASE_PASS_SLOT = 'workbench_kernel_test_by_release_v1';

export interface ReleaseKernelScore {
  passed: number;
  total: number;
  ranAtMs: number;
}

export function readReleaseKernelScores(): Record<string, ReleaseKernelScore> {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(RELEASE_PASS_SLOT) ?? '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, ReleaseKernelScore>) : {};
  } catch {
    return {};
  }
}

export function recordReleaseKernelScore(releaseId: string | null, report: KernelTestReport): void {
  if (!releaseId || report.total === 0) return;
  try {
    const all = readReleaseKernelScores();
    all[releaseId] = { passed: report.passed, total: report.total, ranAtMs: report.ranAtMs };
    const entries = Object.entries(all).sort((a, b) => b[1].ranAtMs - a[1].ranAtMs).slice(0, 64);
    globalThis.localStorage?.setItem(RELEASE_PASS_SLOT, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage blocked */
  }
}
