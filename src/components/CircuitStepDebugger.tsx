import React, { useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward, Footprints, X } from 'lucide-react';
import { buildCircuitStepTrace } from '../engine/quantumComputeInsights';

interface CircuitStepDebuggerProps {
  qasmSource: string;
  /** Number of columns applied, or null when the debugger is closed. */
  step: number | null;
  onStepChange: (step: number | null) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
}

function describeOp(op: { gate: string; qubit: number; targetQubit?: number; angleRad?: number }): string {
  if (op.targetQubit !== undefined) return `${op.gate} q[${op.qubit}]→q[${op.targetQubit}]`;
  if (op.angleRad !== undefined) return `${op.gate}(${op.angleRad.toFixed(2)}) q[${op.qubit}]`;
  return `${op.gate} q[${op.qubit}]`;
}

/**
 * Time-travel debugger for the composer: replays the circuit one column at a time through
 * the exact statevector solver and shows per-qubit Bloch components, entanglement and the
 * leading basis states at every step.
 */
export const CircuitStepDebugger: React.FC<CircuitStepDebuggerProps> = ({
  qasmSource,
  step,
  onStepChange,
  playing,
  onPlayingChange,
}) => {
  const open = step !== null;
  const trace = useMemo(() => (open ? buildCircuitStepTrace(qasmSource) : null), [open, qasmSource]);
  const total = trace?.totalSteps ?? 0;
  const current = open && trace ? Math.min(step, total) : 0;
  const snap = trace?.snapshots[current];

  useEffect(() => {
    if (open && step !== null && step > total) onStepChange(total);
  }, [open, onStepChange, step, total]);

  useEffect(() => {
    if (!playing || !open) return;
    if (current >= total) {
      onPlayingChange(false);
      return;
    }
    const id = window.setTimeout(() => onStepChange(current + 1), 650);
    return () => window.clearTimeout(id);
  }, [current, onPlayingChange, onStepChange, open, playing, total]);

  if (!open || !trace || !snap) {
    return (
      <button
        type="button"
        onClick={() => {
          onStepChange(0);
          onPlayingChange(false);
        }}
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-1.5 text-xs text-[#B6BCCB] transition-colors hover:border-accent/60 hover:text-white"
      >
        <Footprints className="h-3.5 w-3.5" />
        Step through this circuit
      </button>
    );
  }

  const go = (n: number) => onStepChange(Math.max(0, Math.min(total, n)));
  const btn =
    'inline-flex h-7 w-7 items-center justify-center rounded-md text-[#B6BCCB] transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-35';

  return (
    <div
      className="mt-3 rounded-lg border border-white/[0.08] bg-[#111319] p-3"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          go(current + 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          go(current - 1);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5">
          <button type="button" aria-label="First step" className={btn} disabled={current === 0} onClick={() => go(0)}>
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label="Previous step" className={btn} disabled={current === 0} onClick={() => go(current - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            className={btn}
            onClick={() => {
              if (!playing && current >= total) go(0);
              onPlayingChange(!playing);
            }}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <button type="button" aria-label="Next step" className={btn} disabled={current >= total} onClick={() => go(current + 1)}>
            <ChevronRight className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Last step" className={btn} disabled={current >= total} onClick={() => go(total)}>
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>
        <input
          type="range"
          min={0}
          max={total}
          value={current}
          onChange={(e) => go(Number(e.target.value))}
          aria-label="Circuit step"
          className="min-w-[140px] flex-1 accent-accent-muted"
        />
        <span className="font-mono text-[11px] tabular-nums text-[#9BA1B0]">
          {current === 0 ? 'initial |0…0⟩' : `after t${current - 1}`} · {current}/{total}
        </span>
        <button
          type="button"
          aria-label="Close step debugger"
          className={btn}
          onClick={() => {
            onPlayingChange(false);
            onStepChange(null);
          }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 min-h-[18px] font-mono text-[10.5px] text-[#8B91A2]">
        {snap.appliedOps.length > 0
          ? `Applied: ${snap.appliedOps.map(describeOp).join(' · ')}`
          : current === 0
            ? 'Every qubit starts in |0⟩. Step forward to watch the state evolve.'
            : 'Idle column.'}
      </div>

      <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#787E8F]">
            <span>Qubits · P(|1⟩)</span>
            <span className="w-[150px] text-right">Bloch x / y / z</span>
          </div>
          {snap.qubitStates.map((q) => {
            const entangled = q.purity < 0.98;
            return (
              <div key={q.qubitId} className="grid grid-cols-[40px_minmax(0,1fr)_150px] items-center gap-2 font-mono text-[10.5px] tabular-nums">
                <span className="text-[#9BA1B0]">q[{q.qubitId}]</span>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full bg-[#D2D4DA] transition-all duration-300" style={{ width: `${q.prob1 * 100}%` }} />
                  </div>
                  <span className="w-10 text-right text-[#D6DAE6]">{(q.prob1 * 100).toFixed(0)}%</span>
                </div>
                <span className={`text-right ${entangled ? 'text-[#C9A893]' : 'text-[#7C8293]'}`} title={entangled ? `Entangled (purity ${q.purity.toFixed(2)})` : 'Product state'}>
                  {q.x.toFixed(2)} / {q.y.toFixed(2)} / {q.z.toFixed(2)}
                  {entangled ? ' ∞' : ''}
                </span>
              </div>
            );
          })}
          <div className="pt-1 font-mono text-[10.5px] text-[#8B91A2]">
            Entanglement{' '}
            <span className="text-[#D6DAE6]">{(snap.entanglement * 100).toFixed(0)}%</span>
            <span className="text-[#6E7485]"> · ∞ marks qubits that can no longer be described alone</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#787E8F]">Leading basis states</div>
          {snap.topStates.map((b) => (
            <div key={b.bitstring} className="grid grid-cols-[minmax(64px,auto)_minmax(0,1fr)_48px] items-center gap-2 font-mono text-[10.5px] tabular-nums">
              <span className="text-[#D6DAE6]">|{b.bitstring}⟩</span>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <div className="h-full bg-accent-muted transition-all duration-300" style={{ width: `${b.probability * 100}%` }} />
              </div>
              <span className="text-right text-[#9BA1B0]">{(b.probability * 100).toFixed(1)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
