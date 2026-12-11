import { runEnvelopeSweep } from '../engine/hybridEngine';
import { runMonteCarloStressAsync } from '../engine/stressAndChain';
import type { GateEnvelope, TileFrame4D } from '../types/workbench';

type WorkerRequest =
  | {
      type: 'monte_carlo_stress';
      id: string;
      trials: number;
      seed: number;
      envelope: GateEnvelope;
      weightsQ15: number[];
      generation: number;
    }
  | {
      type: 'envelope_sweep';
      id: string;
      baseTiles: TileFrame4D[];
      ticks: number;
      pruneInactive: boolean;
    };

const ctx = self as unknown as {
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
};

ctx.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'monte_carlo_stress') {
      const { result, failureSamples } = await runMonteCarloStressAsync(
        msg.trials,
        msg.seed,
        msg.envelope,
        msg.weightsQ15,
        msg.generation,
        (pct) => {
          ctx.postMessage({ type: 'progress', id: msg.id, pct });
        },
      );
      const copy = new Float32Array(failureSamples);
      ctx.postMessage(
        {
          type: 'result',
          id: msg.id,
          result,
          failureSamplesBuffer: copy.buffer,
          failureSamplesLength: copy.length,
        },
        [copy.buffer],
      );
      return;
    }

    if (msg.type === 'envelope_sweep') {
      const candidates = runEnvelopeSweep(
        msg.baseTiles,
        msg.ticks,
        undefined,
        undefined,
        undefined,
        msg.pruneInactive,
      );
      ctx.postMessage({ type: 'sweep_result', id: msg.id, candidates });
    }
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      id: msg.id,
      error: err instanceof Error ? err.message : 'Compute worker execution failed.',
    });
  }
};
