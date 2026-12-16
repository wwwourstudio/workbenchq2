/**
 * Small language model that runs entirely in the browser (WebGPU via WebLLM).
 *
 * No cloud inference: weights are downloaded once from the public model
 * registry and cached by the browser; every token is generated on this device.
 * The deterministic JEPA/Lean template engine still produces the grounded
 * answer. The local model only rewrites that answer into plain prose for the
 * user's question, and the engine answer stays attached underneath as the
 * verifier's record.
 */

export interface LocalLlmModelOption {
  id: string;
  label: string;
  sizeLabel: string;
}

export const LOCAL_LLM_MODELS: LocalLlmModelOption[] = [
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B', sizeLabel: '~0.4 GB' },
  { id: 'SmolLM2-360M-Instruct-q4f16_1-MLC', label: 'SmolLM2 360M', sizeLabel: '~0.3 GB' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B', sizeLabel: '~0.9 GB' },
];

export interface LocalLlmSettings {
  enabled: boolean;
  modelId: string;
}

export type LocalLlmPhase = 'idle' | 'unsupported' | 'loading' | 'ready' | 'generating' | 'error';

export interface LocalLlmStatus {
  phase: LocalLlmPhase;
  progress: number; // 0..1 while loading
  detail: string;
  loadedModelId: string | null;
}

const SETTINGS_KEY = 'workbench_local_llm_v1';
const DEFAULT_SETTINGS: LocalLlmSettings = { enabled: false, modelId: LOCAL_LLM_MODELS[0].id };

type Listener = () => void;
const listeners = new Set<Listener>();
let status: LocalLlmStatus = { phase: 'idle', progress: 0, detail: '', loadedModelId: null };
let settingsCache: LocalLlmSettings | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let engine: any = null;
let enginePromise: Promise<unknown> | null = null;

const emit = () => listeners.forEach((l) => l());
const setStatus = (patch: Partial<LocalLlmStatus>) => {
  status = { ...status, ...patch };
  emit();
};

export const subscribeLocalLlm = (l: Listener): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getLocalLlmStatus = (): LocalLlmStatus => status;

export const getLocalLlmSettings = (): LocalLlmSettings => {
  if (settingsCache) return settingsCache;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as Partial<LocalLlmSettings>) : {};
    const modelId = LOCAL_LLM_MODELS.some((m) => m.id === parsed.modelId)
      ? (parsed.modelId as string)
      : DEFAULT_SETTINGS.modelId;
    settingsCache = { enabled: Boolean(parsed.enabled), modelId };
  } catch {
    settingsCache = { ...DEFAULT_SETTINGS };
  }
  return settingsCache;
};

export const setLocalLlmSettings = (patch: Partial<LocalLlmSettings>): LocalLlmSettings => {
  settingsCache = { ...getLocalLlmSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settingsCache));
  } catch {
    /* storage unavailable: keep in memory */
  }
  emit();
  return settingsCache;
};

export const isWebGpuAvailable = (): boolean =>
  typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean((navigator as { gpu?: unknown }).gpu);

export const localLlmLabel = (modelId: string): string =>
  LOCAL_LLM_MODELS.find((m) => m.id === modelId)?.label ?? modelId;

/** Load (or switch to) the chosen model. Resolves when it is ready to generate. */
export const loadLocalLlm = async (modelId = getLocalLlmSettings().modelId): Promise<boolean> => {
  if (!isWebGpuAvailable()) {
    setStatus({ phase: 'unsupported', detail: 'This browser has no WebGPU, so the local model cannot run here.' });
    return false;
  }
  if (engine && status.loadedModelId === modelId) return true;
  if (enginePromise) {
    await enginePromise.catch(() => {});
    if (engine && status.loadedModelId === modelId) return true;
  }
  setStatus({ phase: 'loading', progress: 0, detail: `Loading ${localLlmLabel(modelId)} on this device…` });
  enginePromise = (async () => {
    const webllmUrl = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
    const webllm = (await import(/* @vite-ignore */ webllmUrl)) as {
      CreateMLCEngine: (
        model: string,
        opts: { initProgressCallback: (r: { progress: number; text: string }) => void },
      ) => Promise<unknown>;
    };
    if (engine) {
      await engine.reload(modelId);
    } else {
      engine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (r: { progress: number; text: string }) =>
          setStatus({ progress: r.progress, detail: r.text }),
      });
    }
  })();
  try {
    await enginePromise;
    setStatus({ phase: 'ready', progress: 1, detail: `${localLlmLabel(modelId)} ready on this device`, loadedModelId: modelId });
    return true;
  } catch (err) {
    engine = null;
    setStatus({
      phase: 'error',
      progress: 0,
      detail: `Could not load the model${err instanceof Error && err.message ? ` (${err.message})` : ''}. The first load downloads it once; check the connection and try again.`,
      loadedModelId: null,
    });
    return false;
  } finally {
    enginePromise = null;
  }
};

const SYSTEM_PROMPT = [
  'You are the WorkBenchQ assistant running on the user\'s own device.',
  'You are given the user\'s question and an ENGINE ANSWER produced by a deterministic verifier.',
  'Write a clear, direct answer to the question in plain language, using only facts that appear in the ENGINE ANSWER or that are general knowledge.',
  'Never invent numbers, theorem names, hashes or verification results. Copy any number you use exactly.',
  'Do not claim anything was proved or machine-checked unless the ENGINE ANSWER says so. Keep it under 250 words.',
].join(' ');

export interface LocalLlmRewriteInput {
  question: string;
  engineAnswer: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  signal?: AbortSignal;
  onToken: (textSoFar: string) => void;
}

/** Stream a local-model answer grounded in the engine answer. Returns the full text. */
export const rewriteWithLocalLlm = async (input: LocalLlmRewriteInput): Promise<string> => {
  const ok = await loadLocalLlm();
  if (!ok || !engine) throw new Error(status.detail || 'Local model unavailable.');
  setStatus({ phase: 'generating' });
  const history = (input.history ?? []).slice(-4).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 1200),
  }));
  let out = '';
  try {
    const chunks = await engine.chat.completions.create({
      stream: true,
      temperature: 0.3,
      max_tokens: 420,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        ...history,
        {
          role: 'user',
          content: `QUESTION:\n${input.question}\n\nENGINE ANSWER:\n${input.engineAnswer.slice(0, 6000)}`,
        },
      ],
    });
    for await (const chunk of chunks) {
      if (input.signal?.aborted) {
        engine.interruptGenerate?.();
        break;
      }
      const delta = chunk?.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        out += delta;
        input.onToken(out);
      }
    }
  } finally {
    setStatus({ phase: 'ready' });
  }
  return out.trim();
};
