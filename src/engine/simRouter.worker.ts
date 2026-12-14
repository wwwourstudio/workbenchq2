/// Runs the simulation router off the main thread so big circuits never freeze the tab.
import { routeCircuit } from './simRouter.ts';

interface RouterRequest {
  id: number;
  qasm: string;
  shots: number;
  seed: number;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<RouterRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (e) => {
  const { id, qasm, shots, seed } = e.data;
  try {
    ctx.postMessage({ id, report: routeCircuit(qasm, { shots, seed }) });
  } catch (err) {
    ctx.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
