/** Lets other pages open a Neural Engine workspace without loading its chunk eagerly. */
export type NeuralWorkspaceRequest = 'train' | 'world_model' | 'kernels' | 'guardrails' | 'simulate';

const EVENT = 'wb:neural-workspace';
let pending: NeuralWorkspaceRequest | null = null;

export function requestNeuralWorkspace(tab: NeuralWorkspaceRequest): void {
  pending = tab;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: tab }));
}

export function takePendingNeuralWorkspace(): NeuralWorkspaceRequest | null {
  const p = pending;
  pending = null;
  return p;
}

export function onNeuralWorkspaceRequest(fn: (tab: NeuralWorkspaceRequest) => void): () => void {
  const h = (e: Event) => {
    pending = null;
    fn((e as CustomEvent<NeuralWorkspaceRequest>).detail);
  };
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
