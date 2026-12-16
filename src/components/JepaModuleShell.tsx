import React, {
  createContext,
  Profiler,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { isChunkLoadError, reloadForStaleChunk, reloadLatestBuild } from '../lib/chunkReload.ts';
import { AlertTriangle, RotateCcw, ShieldCheck } from 'lucide-react';
import type { ModulePolicy, StudioModuleId } from '../types/workbench';
import { jepaModuleEvolution, JepaEngineSnapshot } from '../engine/jepaModuleEvolution';
import { MODULE_DISPLAY_NAMES, STUDIO_MODULE_REGISTRY } from '../engine/jepaModuleRegistry';

const ModulePolicyContext = createContext<{
  moduleId: StudioModuleId;
  policy: ModulePolicy;
}>({
  moduleId: 'chat',
  policy: STUDIO_MODULE_REGISTRY.chat.defaultPolicy,
});

export function useJepaEvolutionSnapshot(): JepaEngineSnapshot {
  return useSyncExternalStore(
    jepaModuleEvolution.subscribe,
    jepaModuleEvolution.getSnapshot,
    jepaModuleEvolution.getSnapshot,
  );
}

export function useModulePolicy(explicitModuleId?: StudioModuleId): ModulePolicy {
  const ctx = useContext(ModulePolicyContext);
  const snapshot = useJepaEvolutionSnapshot();
  const id = explicitModuleId ?? ctx.moduleId;
  return snapshot.modules[id]?.policy ?? STUDIO_MODULE_REGISTRY[id].defaultPolicy;
}

interface BoundaryProps {
  moduleId: StudioModuleId;
  onOpenReleases?: () => void;
  children: React.ReactNode;
}

interface BoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class ModuleErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected module runtime error.',
    };
  }

  componentDidCatch(error: Error): void {
    // Stale chunk after a redeploy: not a module fault. Reload once for the new build.
    if (isChunkLoadError(error) && reloadForStaleChunk()) return;
    jepaModuleEvolution.recordErrorRecovery(
      this.props.moduleId,
      error?.message || 'Unhandled component exception',
    );
  }

  handleRecover = (): void => {
    // React.lazy caches a failed import, so a stale chunk can only be retried
    // by loading the latest build.
    if (isChunkLoadError(this.state.errorMessage)) {
      reloadLatestBuild();
      return;
    }
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    const label = MODULE_DISPLAY_NAMES[this.props.moduleId];
    const staleChunk = isChunkLoadError(this.state.errorMessage);
    return (
      <div className="mx-auto my-10 max-w-xl rounded-xl border border-rose-500/25 bg-[#181A21] p-6 text-[#F4F5F7]">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold tracking-tight text-white">
              {staleChunk ? `A newer version of ${label} is available` : `${label} isolated and reset to safe defaults`}
            </h2>
            <p className="mt-1.5 text-sm text-[#A5AAB8]">
              {staleChunk
                ? 'WorkBenchQ was updated while this tab was open, so this page\'s code moved. Load the latest version to continue; your local work stays on this device.'
                : null}
              {staleChunk ? null : <>The JEPA module wrapper contained a runtime error inside this view without affecting the rest of WorkBenchQ, logged a safety entry in Releases &amp; Backups, and restored baseline module policies.</>}
            </p>
            <p className="mt-3 rounded-lg border border-white/[0.08] bg-[#111318] px-3 py-2 font-mono text-xs text-rose-300/90 break-words">
              {this.state.errorMessage}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={this.handleRecover}
                className="inline-flex items-center gap-2 rounded-lg bg-control px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {staleChunk ? 'Load latest version' : 'Recover Module'}
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#14161B] px-3.5 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white"
              >
                Reload App
              </button>
              {this.props.onOpenReleases && (
                <button
                  type="button"
                  onClick={this.props.onOpenReleases}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#14161B] px-3.5 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Inspect Releases &amp; Backups
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export interface JepaModuleShellProps {
  moduleId: StudioModuleId;
  onOpenInspector: (moduleId: StudioModuleId) => void;
  onOpenReleases: () => void;
  compactFooter?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const JepaModuleShell: React.FC<JepaModuleShellProps> = ({
  moduleId,
  onOpenReleases,
  className = '',
  children,
}) => {
  const snapshot = useJepaEvolutionSnapshot();
  const mod = snapshot.modules[moduleId];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastOverflowCheckRef = useRef<number>(0);

  useEffect(() => {
    jepaModuleEvolution.setFocusedModule(moduleId);
  }, [moduleId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const now = performance.now();
      if (now - lastOverflowCheckRef.current < 1500) return;
      lastOverflowCheckRef.current = now;
      const overflowPx = el.scrollWidth - el.clientWidth;
      if (overflowPx > 12) {
        jepaModuleEvolution.recordOverflowSample(moduleId, overflowPx);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [moduleId]);

  const handleProfilerRender: React.ProfilerOnRenderCallback = (
    _id,
    _phase,
    actualDuration,
  ) => {
    jepaModuleEvolution.recordProfilerCommit(moduleId, actualDuration);
  };

  return (
    <ModulePolicyContext.Provider value={{ moduleId, policy: mod.policy }}>
      <div
        ref={containerRef}
        data-wb-module={moduleId}
        data-wb-density={mod.policy.density}
        data-wb-motion={mod.policy.motionMode}
        className={`relative min-w-0 ${className}`}
      >
        <ModuleErrorBoundary moduleId={moduleId} onOpenReleases={onOpenReleases}>
          <Profiler id={`wb_mod_${moduleId}`} onRender={handleProfilerRender}>
            {children}
          </Profiler>
        </ModuleErrorBoundary>
      </div>
    </ModulePolicyContext.Provider>
  );
};
