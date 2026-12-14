import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import {
  LOCAL_LLM_MODELS,
  getLocalLlmSettings,
  getLocalLlmStatus,
  isWebGpuAvailable,
  loadLocalLlm,
  setLocalLlmSettings,
  subscribeLocalLlm,
} from '../../services/localLlm.ts';
import type { LocalChatMessage } from '../ChatFirstView';

const useLocalLlm = () => {
  const status = useSyncExternalStore(subscribeLocalLlm, getLocalLlmStatus, getLocalLlmStatus);
  const settings = useSyncExternalStore(subscribeLocalLlm, getLocalLlmSettings, getLocalLlmSettings);
  return { status, settings };
};

/** Settings row for the chat's run-settings popover. */
export const LocalModelToggle: React.FC = () => {
  const { status, settings } = useLocalLlm();
  const [gpu, setGpu] = useState(true);
  useEffect(() => setGpu(isWebGpuAvailable()), []);
  const loading = status.phase === 'loading';

  return (
    <div className="mt-3.5 border-t border-white/[0.07] pt-3">
      <button
        type="button"
        onClick={() => {
          const next = setLocalLlmSettings({ enabled: !settings.enabled });
          if (next.enabled && gpu) void loadLocalLlm(next.modelId);
        }}
        className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-1 text-left"
        aria-pressed={settings.enabled}
      >
        <div className="min-w-0">
          <div className="text-xs font-medium text-white">Local model answers</div>
          <div className="mt-0.5 font-mono text-[10px] text-[#8C919F]">
            {gpu
              ? 'Small model on this device, no cloud. The engine answer stays attached.'
              : 'Needs WebGPU, which this browser does not have.'}
          </div>
        </div>
        <span
          className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
            settings.enabled ? 'bg-accent-muted' : 'bg-white/[0.14]'
          }`}
        >
          <span
            className={`h-4 w-4 rounded-full bg-white transition-transform ${
              settings.enabled ? 'translate-x-4' : 'translate-x-0'
            }`}
          />
        </span>
      </button>
      {settings.enabled && (
        <div className="mt-2 space-y-1.5 px-1">
          <select
            value={settings.modelId}
            onChange={(e) => {
              setLocalLlmSettings({ modelId: e.target.value });
              if (gpu) void loadLocalLlm(e.target.value);
            }}
            className="w-full rounded-md border border-white/[0.1] bg-[#0D0F15] px-2 py-1.5 text-[11.5px] text-white"
            aria-label="Local model"
          >
            {LOCAL_LLM_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.sizeLabel}, downloaded once)
              </option>
            ))}
          </select>
          {status.phase !== 'idle' && (
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#8C919F]">
              {loading && <Loader2 className="h-3 w-3 animate-spin" />}
              <span className="truncate">
                {loading ? `${Math.round(status.progress * 100)}% · ` : ''}
                {status.detail}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** The on-device model's answer, shown above the engine answer. */
export const LocalModelAnswer: React.FC<{
  local: NonNullable<LocalChatMessage['localModel']>;
  renderMarkdown: (md: string) => React.ReactNode;
}> = ({ local, renderMarkdown }) => (
  <div className="mb-3 border-b border-white/[0.07] pb-3">
    <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10.5px] text-[#8C919F]">
      <Cpu className="h-3 w-3" />
      <span>{local.label} · on this device</span>
      {(local.status === 'loading' || local.status === 'streaming') && (
        <Loader2 className="h-3 w-3 animate-spin" />
      )}
    </div>
    {local.status === 'error' ? (
      <div className="text-[12.5px] text-[#9A9FA8]">
        Local model did not answer: {local.detail ?? 'unavailable'}. The engine answer is below.
      </div>
    ) : local.text ? (
      renderMarkdown(local.text)
    ) : (
      <div className="text-[12.5px] text-[#9A9FA8]">Loading the model on this device…</div>
    )}
  </div>
);
