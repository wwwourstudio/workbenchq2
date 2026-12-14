import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Play, FileCode } from 'lucide-react';
import {
  ROUTER_EXAMPLES,
  geometryLabel,
  routeCircuit,
  type ComponentReport,
  type RouterReport,
} from '../../engine/simRouter';
import { Button, InlineNotice, Panel, PanelHeader, Segmented, Stat, StatRow, StatusPill, type Tone } from './NeuralUi';

const SHOT_OPTIONS = [64, 256, 1024] as const;

function routeBadge(c: ComponentReport): { label: string; tone: Tone } {
  if (c.route === 'stabilizer') return { label: 'Exact · stabilizer', tone: 'positive' };
  if (c.route === 'dense') return { label: 'Exact · statevector', tone: 'positive' };
  if (c.route === 'tiled') {
    if (!c.executed) return { label: `Plan only · ${geometryLabel(c.plan!.geometry)}`, tone: 'warning' };
    return (c.discardedWeight ?? 0) > 1e-9
      ? { label: 'Approximate · chain tiles', tone: 'warning' }
      : { label: 'Exact · chain tiles', tone: 'positive' };
  }
  return { label: 'Needs QPU', tone: 'neutral' };
}

/**
 * Router panel: splits a circuit into parts and runs every part the browser can handle exactly.
 * Runs in a Web Worker; falls back to the main thread if workers are unavailable.
 */
export const SimRouterPanel: React.FC<{
  composerQasm?: string;
  onLoadQasmToComposer?: (qasm: string) => void;
}> = ({ composerQasm, onLoadQasmToComposer }) => {
  const [exampleId, setExampleId] = useState<string>(ROUTER_EXAMPLES[0].id);
  const [qasm, setQasm] = useState<string>(ROUTER_EXAMPLES[0].qasm);
  const [shots, setShots] = useState<number>(256);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<RouterReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    if (typeof Worker === 'undefined') return undefined;
    try {
      const worker = new Worker(new URL('../../engine/simRouter.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; report?: RouterReport; error?: string }>) => {
        if (e.data.id !== requestRef.current) return;
        setBusy(false);
        if (e.data.error) setError(e.data.error);
        else if (e.data.report) setReport(e.data.report);
      };
      workerRef.current = worker;
      return () => worker.terminate();
    } catch {
      workerRef.current = null;
      return undefined;
    }
  }, []);

  const run = useCallback(() => {
    const id = ++requestRef.current;
    setBusy(true);
    setError(null);
    if (workerRef.current) {
      workerRef.current.postMessage({ id, qasm, shots, seed: 0x5eed });
      return;
    }
    window.setTimeout(() => {
      try {
        setReport(routeCircuit(qasm, { shots, seed: 0x5eed }));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    }, 0);
  }, [qasm, shots]);

  const example = ROUTER_EXAMPLES.find((e) => e.id === exampleId);

  return (
    <Panel>
      <PanelHeader
        title="Run it in the browser"
        description="Splits your circuit into independent parts. Clifford parts run exactly on a stabilizer tableau, small parts on a statevector, low-entanglement parts on chain tiles. Only what is left needs a QPU."
      />

      <div className="mt-4 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-5">
          <div className="flex flex-wrap items-center gap-2">
            {ROUTER_EXAMPLES.map((ex) => (
              <Button
                key={ex.id}
                size="sm"
                variant={ex.id === exampleId ? 'primary' : 'secondary'}
                onClick={() => {
                  setExampleId(ex.id);
                  setQasm(ex.qasm);
                  setReport(null);
                }}
              >
                {ex.label}
              </Button>
            ))}
            {composerQasm && (
              <Button
                size="sm"
                variant={exampleId === 'composer' ? 'primary' : 'ghost'}
                icon={<FileCode className="h-3 w-3" />}
                onClick={() => {
                  setExampleId('composer');
                  setQasm(composerQasm);
                  setReport(null);
                }}
              >
                Composer circuit
              </Button>
            )}
          </div>
          {example && <p className="text-[12px] text-[#9499A8]">{example.blurb}</p>}
          <textarea
            aria-label="Circuit in OpenQASM"
            spellCheck={false}
            value={qasm}
            onChange={(e) => {
              setQasm(e.target.value);
              setExampleId('custom');
            }}
            className="h-48 w-full resize-y rounded-lg border border-white/[0.08] bg-[#111319] p-3 font-mono text-[11.5px] leading-relaxed text-[#D6DAE6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              ariaLabel="Shots"
              mono
              size="sm"
              value={shots}
              onChange={setShots}
              options={SHOT_OPTIONS.map((s) => ({ value: s, label: `${s} shots` }))}
            />
            <div className="flex items-center gap-1.5">
              {onLoadQasmToComposer && (
                <Button
                  size="sm"
                  icon={<ArrowUpRight className="h-3.5 w-3.5" />}
                  onClick={() => onLoadQasmToComposer(qasm)}
                >
                  Open in Composer
                </Button>
              )}
              <Button size="sm" variant="primary" icon={<Play className="h-3.5 w-3.5" />} busy={busy} onClick={run}>
                Route and run
              </Button>
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-4 xl:col-span-7">
          {error && <InlineNotice tone="danger">{error}</InlineNotice>}
          {!report && !error && (
            <div className="flex h-full min-h-40 items-center justify-center rounded-lg border border-dashed border-white/[0.08] p-6 text-center text-[12.5px] text-[#7E8494]">
              Pick an example or paste QASM, then run. Nothing leaves this browser.
            </div>
          )}
          {report && (
            <>
              <StatRow>
                <Stat label="Qubits" value={report.numQubits.toLocaleString()} hint={`${report.totalGates.toLocaleString()} gates`} />
                <Stat
                  label="Run in the browser"
                  value={`${report.browserSharePct}%`}
                  hint={`${report.browserQubits.toLocaleString()} qubits`}
                  tone={report.browserSharePct === 100 ? 'positive' : 'neutral'}
                />
                <Stat
                  label="QPU shots"
                  value={report.qpuShots.toLocaleString()}
                  hint={
                    report.qpuShots === 0
                      ? `vs ${report.naiveQpuShots.toLocaleString()} sending it all`
                      : `on ${report.qpuQubits.toLocaleString()} qubits, not ${(report.browserQubits + report.qpuQubits).toLocaleString()}`
                  }
                  tone={report.qpuShots === 0 ? 'positive' : 'neutral'}
                />
                <Stat label="Time" value={`${report.runMs} ms`} hint="in a background worker" />
              </StatRow>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[11.5px] text-[#8E8E98]">
                      <th className="py-2 pr-3 font-medium">Part</th>
                      <th className="py-2 pr-3 text-right font-medium">Qubits</th>
                      <th className="py-2 pr-3 text-right font-medium">Non-Clifford</th>
                      <th className="py-2 pr-3 font-medium">Route</th>
                      <th className="py-2 font-medium">Top outcomes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {report.components.map((c) => {
                      const badge = routeBadge(c);
                      return (
                        <tr key={c.id} className="align-top">
                          <td className="py-2.5 pr-3 font-mono text-white">{c.id + 1}</td>
                          <td className="py-2.5 pr-3 text-right font-mono text-[#D4D4DC]">{c.qubits.length.toLocaleString()}</td>
                          <td className="py-2.5 pr-3 text-right font-mono text-[#D4D4DC]">{c.nonCliffordGates.toLocaleString()}</td>
                          <td className="py-2.5 pr-3">
                            <StatusPill tone={badge.tone}>{badge.label}</StatusPill>
                            <p className="mt-1.5 max-w-xs text-[11.5px] leading-snug text-[#8E94A4]">{c.reason}</p>
                          </td>
                          <td className="py-2.5 font-mono text-[11px] text-[#B8BCC8]">
                            {c.topOutcomes ? (
                              <>
                                {c.topOutcomes.slice(0, 3).map((o) => (
                                  <div key={o.bits} className="whitespace-nowrap">
                                    {o.bits} <span className="text-[#7E8494]">×{o.count}</span>
                                  </div>
                                ))}
                                <div className="mt-1 text-[#7E8494]">
                                  {c.shotsRun} shots
                                  {c.entropyBits !== undefined ? ` · ${c.entropyBits} bits random` : ''}
                                  {c.maxBond !== undefined ? ` · bond ${c.maxBond}` : ''}
                                </div>
                              </>
                            ) : (
                              <span className="text-[#7E8494]">{c.route === 'qpu' ? 'Send to a QPU' : 'Not run'}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {report.idleQubits > 0 && (
                <p className="text-[11.5px] text-[#7E8494]">{report.idleQubits.toLocaleString()} qubits have no gates and stay in |0⟩.</p>
              )}
              {report.warnings.slice(0, 4).map((w) => (
                <InlineNotice key={w} tone="warning">
                  {w}
                </InlineNotice>
              ))}
            </>
          )}
        </div>
      </div>
    </Panel>
  );
};
