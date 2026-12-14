import React from 'react';
import { reloadForStaleChunk, reloadLatestBuild } from '../lib/chunkReload.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isModuleFetchError: boolean;
  autoRetried: boolean;
}

function detectModuleFetchError(raw: string): boolean {
  return (
    raw.includes('Failed to fetch dynamically imported module') ||
    raw.includes('Importing a module script failed') ||
    raw.includes('Loading chunk') ||
    raw.includes('ChunkLoadError') ||
    raw.includes("Cannot read properties of null (reading 'useState')") ||
    raw.includes("Cannot read properties of null (reading 'useContext')") ||
    raw.includes('Invalid hook call')
  );
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  private retryTimer: number | null = null;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isModuleFetchError: false,
      autoRetried: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const raw = error?.message || 'Unexpected application error.';
    const isModuleFetchError = detectModuleFetchError(raw);
    let safeMessage = raw;
    if (isModuleFetchError) {
      safeMessage =
        'A workspace module fell out of sync after an update. Click Reload WorkBenchQ or wait a moment for automatic recovery.';
    } else if (raw.startsWith('{') && raw.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(raw) as {
          error?: string;
          operationType?: string;
          path?: string | null;
        };
        safeMessage = [
          parsed.error || 'Database operation failed.',
          parsed.operationType ? `Operation: ${parsed.operationType}` : '',
          parsed.path ? `Path: ${parsed.path}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
      } catch {
        safeMessage = 'An application error occurred while syncing workspace data.';
      }
    }
    return {
      hasError: true,
      message: safeMessage,
      isModuleFetchError,
    };
  }

  componentDidCatch(error: Error) {
    const raw = error?.message || '';
    const isReactGraphMismatch =
      raw.includes("Cannot read properties of null (reading 'useState')") ||
      raw.includes("Cannot read properties of null (reading 'useContext')") ||
      raw.includes('Invalid hook call');
    if (isReactGraphMismatch) {
      const reloadKey = 'workbench_react_module_reload_ts';
      try {
        const lastReload = Number(window.sessionStorage.getItem(reloadKey) || '0');
        if (!lastReload || Date.now() - lastReload > 10_000) {
          window.sessionStorage.setItem(reloadKey, String(Date.now()));
          window.location.reload();
          return;
        }
      } catch {
        // Ignore sessionStorage restrictions in sandboxed iframes
      }
    }
    // A missing hashed chunk only resolves by loading the new index.html.
    if (detectModuleFetchError(raw) && reloadForStaleChunk()) return;
    if (detectModuleFetchError(raw) && !this.state.autoRetried) {
      this.retryTimer = window.setTimeout(() => {
        this.setState({
          hasError: false,
          message: '',
          isModuleFetchError: false,
          autoRetried: true,
        });
      }, 1200);
    }
  }

  componentWillUnmount() {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private handleSoftRetry = () => {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.setState({
      hasError: false,
      message: '',
      isModuleFetchError: false,
      autoRetried: true,
    });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#050505] p-6 text-white">
          <div className="w-full max-w-lg rounded-lg border border-rose-500/40 bg-[#0B0B0E] p-6">
            <h1 className="font-display text-lg font-semibold text-white">
              WorkBenchQ Runtime Notice
            </h1>
            <p className="mt-2 font-mono text-xs leading-relaxed text-rose-300 break-words">
              {this.state.message}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.state.isModuleFetchError ? reloadLatestBuild : this.handleSoftRetry}
                className="rounded-md bg-control px-4 py-2 text-xs font-medium text-white hover:bg-accent"
              >
                Retry View
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md border border-white/[0.14] bg-[#141418] px-4 py-2 text-xs font-medium text-[#D4D4DC] hover:text-white"
              >
                Reload WorkBenchQ
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
