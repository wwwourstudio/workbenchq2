import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileArchive,
  Play,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CliRunSpec,
  GateEnvelope,
  SealedWindowHeader,
  SweepCandidate,
  TileFrame4D,
} from '../types/workbench';
import {
  encodeTileFramesBinary,
  parsePromptToSpec,
  parseTileFramesBinary,
  parseTileFramesJson,
  runEnvelopeSweep,
} from '../engine/hybridEngine';
import { generateProductionArtifacts } from '../engine/leanSpecs';
import { buildRustWorkspaceBundle } from '../engine/rustWorkspaceExporter';

interface SweepsCliViewProps {
  tiles: TileFrame4D[];
  envelope: GateEnvelope;
  weightsQ15: number[];
  sealedWindows: SealedWindowHeader[];
  onApplyEnvelope: (epsQ15: number, maxDeltaQ15: number, maxResyncTicks: number) => void;
  onExecuteBatchTicks: (spec: CliRunSpec) => Promise<void>;
  onLoadTraceTiles: (loaded: TileFrame4D[], sourceLabel: string) => void;
}

const DRY_RUN_THRESHOLD = 16;
const MAX_BATCH_TICKS = 64;

const QUICK_COMMANDS = [
  'tight drift ticks=8',
  'balanced ticks=12',
  'fast resync eps=96 ticks=24',
  'sweep ticks=16',
  'sweep-export ticks=16',
];

export const SweepsCliView: React.FC<SweepsCliViewProps> = ({
  tiles,
  envelope,
  weightsQ15,
  sealedWindows,
  onApplyEnvelope,
  onExecuteBatchTicks,
  onLoadTraceTiles,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const [promptInput, setPromptInput] = useState('eps=128 delta=4096 resync=32 ticks=24');
  const [commandHistory, setCommandHistory] = useState<string[]>([
    'eps=128 delta=4096 resync=32 ticks=24',
  ]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [cliLog, setCliLog] = useState<string[]>([
    'WorkBenchQ CLI ready. Try `eps=64 delta=2048 resync=16 ticks=16`, `tight drift`, `balanced`, `sweep`, `status`, or `clear`.',
  ]);
  const [spec, setSpec] = useState<CliRunSpec>({
    epsQ15: envelope.epsQ15,
    maxDeltaQ15: envelope.maxDeltaQ15,
    maxResyncTicks: envelope.maxResyncTicks,
    tileCount: tiles.length,
    ticksPerPrompt: 12,
    inputSource: 'synthetic-4d',
    assumeYes: false,
  });
  const [pendingDryRun, setPendingDryRun] = useState<CliRunSpec | null>(null);
  const [executingBatch, setExecutingBatch] = useState(false);
  const [pruneInactive, setPruneInactive] = useState(true);
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [sweepResults, setSweepResults] = useState<SweepCandidate[]>(() =>
    runEnvelopeSweep(tiles, 12, undefined, undefined, undefined, true),
  );
  const [artifactTab, setArtifactTab] = useState<'rust' | 'lean' | 'wgsl' | 'bundle'>('rust');
  const [bundleFileIdx, setBundleFileIdx] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  // Keep CLI spec synchronized when live envelope or tile count changes externally
  useEffect(() => {
    setSpec((prev) => {
      if (
        prev.epsQ15 === envelope.epsQ15 &&
        prev.maxDeltaQ15 === envelope.maxDeltaQ15 &&
        prev.maxResyncTicks === envelope.maxResyncTicks &&
        prev.tileCount === tiles.length
      ) {
        return prev;
      }
      return {
        ...prev,
        epsQ15: envelope.epsQ15,
        maxDeltaQ15: envelope.maxDeltaQ15,
        maxResyncTicks: envelope.maxResyncTicks,
        tileCount: tiles.length,
      };
    });
  }, [envelope.epsQ15, envelope.maxDeltaQ15, envelope.maxResyncTicks, tiles.length]);

  // Auto-scroll CLI console to latest output line
  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [cliLog]);

  const rustBundle = useMemo(
    () => (artifactTab === 'bundle' ? buildRustWorkspaceBundle(envelope, weightsQ15) : []),
    [artifactTab, envelope, weightsQ15],
  );

  const artifacts = useMemo(
    () => (artifactTab !== 'bundle' ? generateProductionArtifacts(envelope, weightsQ15) : null),
    [artifactTab, envelope, weightsQ15],
  );

  const appendLog = (line: string) => {
    setCliLog((prev) => [...prev.slice(-39), line]);
  };

  const downloadBlob = (filename: string, content: BlobPart, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSweepJson = (ranked: SweepCandidate[]) => {
    const latestHeader = sealedWindows[sealedWindows.length - 1] ?? {
      windowId: 1,
      tickStart: 1,
      tickEnd: spec.ticksPerPrompt,
      totalQpuCallsSaved: ranked[0]?.savedCalls ?? 0,
      prevWindowHash: '0'.repeat(64),
      windowHash: envelope.envelopeHash,
    };
    const payload = {
      sealed_window: {
        tick_start: latestHeader.tickStart,
        tick_end: latestHeader.tickEnd,
        total_qpu_calls_saved: latestHeader.totalQpuCallsSaved,
        prev_window_hash: latestHeader.prevWindowHash,
        window_hash: latestHeader.windowHash,
      },
      ca_cutoff_pruned: pruneInactive,
      ranked_candidates: ranked,
    };
    downloadBlob('workbench_sweep_audit.json', JSON.stringify(payload, null, 2), 'application/json');
    appendLog(`Exported ${ranked.length} sweep candidates to workbench_sweep_audit.json`);
  };

  const runBatchExecution = async (runSpec: CliRunSpec) => {
    const actualTicks = Math.min(MAX_BATCH_TICKS, Math.max(1, runSpec.ticksPerPrompt));
    setExecutingBatch(true);
    try {
      onApplyEnvelope(runSpec.epsQ15, runSpec.maxDeltaQ15, runSpec.maxResyncTicks);
      await onExecuteBatchTicks({ ...runSpec, ticksPerPrompt: actualTicks });
      const cappedNote =
        runSpec.ticksPerPrompt > MAX_BATCH_TICKS
          ? ` (capped from ${runSpec.ticksPerPrompt} to ${MAX_BATCH_TICKS})`
          : '';
      appendLog(
        `Executed ${actualTicks} ticks${cappedNote} on ${tiles.length} tiles (eps=${runSpec.epsQ15}, delta=${runSpec.maxDeltaQ15}, resync=${runSpec.maxResyncTicks}).`,
      );
    } finally {
      setExecutingBatch(false);
    }
  };

  const handleRunPrompt = async (overrideLine?: string) => {
    const line = (overrideLine ?? promptInput).trim();
    if (!line || executingBatch) return;

    setCommandHistory((prev) =>
      prev[prev.length - 1] === line ? prev : [...prev.slice(-24), line],
    );
    setHistoryIdx(-1);

    const lower = line.toLowerCase();
    if (lower === 'clear' || lower === 'cls') {
      setCliLog(['Console cleared.']);
      return;
    }

    appendLog(`> ${line}`);

    if (lower === 'status') {
      appendLog(
        `Live Envelope: eps=${envelope.epsQ15} · delta=${envelope.maxDeltaQ15} · resync=${envelope.maxResyncTicks} · W=${envelope.batchWindowTicks} · tiles=${tiles.length} · source=${spec.inputSource}`,
      );
      return;
    }

    const parsed = parsePromptToSpec(line, spec);

    if (parsed.action === 'help') {
      appendLog(
        'Commands: `eps=64 delta=2048 resync=16 ticks=12`, `tight drift`, `balanced`, `fast resync`, `sweep`, `sweep-export`, `status`, `clear`.',
      );
      return;
    }
    if (parsed.error || !parsed.spec) {
      appendLog(`Parse error: ${parsed.error ?? 'invalid command'}`);
      return;
    }

    const nextSpec = parsed.spec;
    setSpec(nextSpec);

    if (parsed.action === 'sweep' || parsed.action === 'sweep-export') {
      const ranked = runEnvelopeSweep(
        tiles,
        nextSpec.ticksPerPrompt,
        undefined,
        undefined,
        undefined,
        pruneInactive,
      );
      setSweepResults(ranked);
      const top = ranked[0];
      if (top) {
        appendLog(
          `Sweep complete (${ranked.length}/24 configs${pruneInactive ? ', CA pruned' : ''}): best eps=${top.epsQ15} delta=${top.maxDeltaQ15} resync=${top.maxResyncTicks} → saved ${top.savedCalls}/${top.baselineCalls} (${top.savingsPct}%)`,
        );
      } else {
        appendLog('Sweep returned 0 candidates.');
      }
      if (parsed.action === 'sweep-export') {
        exportSweepJson(ranked);
      }
      return;
    }

    if (nextSpec.ticksPerPrompt > DRY_RUN_THRESHOLD && !nextSpec.assumeYes) {
      setPendingDryRun(nextSpec);
      appendLog(
        `Dry-Run Preview required: ${nextSpec.ticksPerPrompt} ticks > threshold (${DRY_RUN_THRESHOLD}). Confirm below or append "yes".`,
      );
      return;
    }

    setPendingDryRun(null);
    await runBatchExecution(nextSpec);
  };

  const handleConfirmDryRun = async () => {
    if (!pendingDryRun || executingBatch) return;
    const confirmed = { ...pendingDryRun, assumeYes: true };
    setPendingDryRun(null);
    await runBatchExecution(confirmed);
  };

  const handleApplyCandidate = (row: SweepCandidate) => {
    onApplyEnvelope(row.epsQ15, row.maxDeltaQ15, row.maxResyncTicks);
    appendLog(
      `Applied Sweep #${row.rank}: eps=${row.epsQ15}, delta=${row.maxDeltaQ15}, resync=${row.maxResyncTicks} (${row.savingsPct}% QPU calls saved).`,
    );
  };

  const handleFileUpload = async (file: File) => {
    try {
      const lower = file.name.toLowerCase();
      let loaded: TileFrame4D[];
      if (lower.endsWith('.json')) {
        const text = await file.text();
        loaded = parseTileFramesJson(text);
      } else {
        const buf = await file.arrayBuffer();
        loaded = parseTileFramesBinary(buf);
      }
      onLoadTraceTiles(loaded, file.name);
      setSpec((prev) => ({ ...prev, tileCount: loaded.length, inputSource: file.name }));
      setSweepResults(
        runEnvelopeSweep(loaded, spec.ticksPerPrompt, undefined, undefined, undefined, pruneInactive),
      );
      appendLog(
        `Loaded ${loaded.length} TileFrame records (${(loaded.length * 16).toLocaleString()} B) from ${file.name}`,
      );
    } catch (err) {
      appendLog(`Trace load error: ${err instanceof Error ? err.message : 'invalid file'}`);
    }
  };

  const selectedBundleFile = rustBundle[bundleFileIdx] ?? rustBundle[0];

  const activeArtifactText =
    artifactTab === 'lean'
      ? artifacts?.leanSpec ?? ''
      : artifactTab === 'rust'
      ? artifacts?.rustSpec ?? ''
      : artifactTab === 'wgsl'
      ? artifacts?.wgslShader ?? ''
      : selectedBundleFile?.content ?? JSON.stringify({ files: rustBundle }, null, 2);

  const activeArtifactFilename =
    artifactTab === 'lean'
      ? 'GateEnvelopeSpec.lean'
      : artifactTab === 'rust'
      ? 'lean_envelope_spec.rs'
      : artifactTab === 'wgsl'
      ? 'gate_packed.wgsl'
      : selectedBundleFile?.path.split('/').pop() ?? 'workbench-qpu-rust-crate.json';

  const visibleCandidates = showAllCandidates ? sweepResults : sweepResults.slice(0, 10);
  const topCandidate = sweepResults[0] ?? null;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-3.5 py-4 pb-20 sm:space-y-5 sm:px-5 sm:py-5 md:pb-6 lg:px-6">
      {/* Compact Live Envelope Summary Header (Unboxed Metadata) */}
      <div className="flex flex-col gap-2 border-b border-white/[0.08] pb-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-lg font-semibold tracking-tight text-white">
            Envelope Sweeps &amp; Deterministic CLI
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11.5px] text-[#8E93A2] tabular-nums">
            <span>
              eps <strong className="text-white">{envelope.epsQ15}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              delta <strong className="text-white">{envelope.maxDeltaQ15}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              resync <strong className="text-white">{envelope.maxResyncTicks}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              tiles <strong className="text-white">{tiles.length}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">source {spec.inputSource}</span>
          </div>
        </div>
        {topCandidate && (
          <div className="font-mono text-[11.5px] text-[#8E93A2] tabular-nums">
            Best sweep:{' '}
            <span className="font-semibold text-emerald-400">{topCandidate.savingsPct}% saved</span>{' '}
            <span>
              (eps={topCandidate.epsQ15}, MAE {topCandidate.meanAbsErrQ15})
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Prompt-to-Envelope CLI & Trace I/O */}
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
          {/* Prompt-to-Envelope CLI Console */}
          <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 shrink-0 text-[#FF5516]" />
                  <h2 className="font-display text-base font-semibold text-white">
                    Prompt-to-Envelope CLI
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Deterministic parser mapping commands to validated GateEnvelope batches.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCliLog(['Console cleared.'])}
                className="flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-[11px] text-[#8E93A2] transition-colors hover:border-white/25 hover:text-white"
                title="Clear console output"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </div>

            {/* Quick Command Strip */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {QUICK_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={executingBatch}
                  onClick={() => {
                    setPromptInput(cmd);
                    void handleRunPrompt(cmd);
                  }}
                  className="min-h-[34px] rounded-md border border-white/[0.08] bg-[#111319] px-2.5 py-1.5 font-mono text-[11px] text-[#D4D4DC] transition-colors hover:border-[#FF5516]/60 hover:text-white disabled:opacity-50"
                >
                  {cmd}
                </button>
              ))}
            </div>

            {/* Command Input */}
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#111319] p-1.5">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void handleRunPrompt();
                  } else if (e.key === 'ArrowUp' && commandHistory.length > 0) {
                    e.preventDefault();
                    const nextIdx =
                      historyIdx === -1 ? commandHistory.length - 1 : Math.max(0, historyIdx - 1);
                    setHistoryIdx(nextIdx);
                    setPromptInput(commandHistory[nextIdx]);
                  } else if (e.key === 'ArrowDown' && commandHistory.length > 0) {
                    e.preventDefault();
                    if (historyIdx === -1) return;
                    const nextIdx = historyIdx + 1;
                    if (nextIdx >= commandHistory.length) {
                      setHistoryIdx(-1);
                      setPromptInput('');
                    } else {
                      setHistoryIdx(nextIdx);
                      setPromptInput(commandHistory[nextIdx]);
                    }
                  }
                }}
                placeholder="eps=64 delta=2048 resync=16 ticks=16"
                aria-label="CLI prompt input"
                className="min-h-[36px] min-w-0 flex-1 bg-transparent px-2 py-1 font-mono text-xs text-white placeholder:text-[#6B6B76] focus:outline-none"
              />
              <button
                type="button"
                disabled={executingBatch}
                onClick={() => void handleRunPrompt()}
                className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md bg-[#FF5516] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#FF6A33] disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                <span>{executingBatch ? 'Running...' : 'Execute'}</span>
              </button>
            </div>

            {/* Dry-Run Guardrail Confirmation */}
            {pendingDryRun && (
              <div className="mt-3 rounded-lg border border-amber-500/40 bg-[#171109] p-3.5 text-xs">
                <div className="font-medium text-amber-300">
                  Dry-Run Preview ({pendingDryRun.ticksPerPrompt} ticks &gt; {DRY_RUN_THRESHOLD}{' '}
                  threshold)
                </div>
                <div className="mt-1.5 font-mono text-[11px] leading-relaxed text-[#D4D4DC] tabular-nums">
                  Evals: {(tiles.length * Math.min(MAX_BATCH_TICKS, pendingDryRun.ticksPerPrompt)).toLocaleString()} · Est. VRAM:{' '}
                  {((tiles.length * 16) / 1024).toFixed(2)} KB/tick · Bounds: eps={pendingDryRun.epsQ15}, delta=
                  {pendingDryRun.maxDeltaQ15}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={executingBatch}
                    onClick={() => void handleConfirmDryRun()}
                    className="min-h-[36px] rounded-md bg-[#FF5516] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33] disabled:opacity-50"
                  >
                    Confirm &amp; Execute
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDryRun(null);
                      appendLog('Cancelled dry-run batch.');
                    }}
                    className="min-h-[36px] rounded-md border border-white/[0.12] px-3.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Scrolling Terminal Output */}
            <div
              ref={logContainerRef}
              className="mt-3 h-44 overflow-y-auto rounded-lg border border-white/[0.06] bg-[#111319] p-3 font-mono text-[11px] leading-relaxed text-[#A1A1AA] sm:h-48"
            >
              {cliLog.map((line, i) => (
                <div
                  key={i}
                  className={`break-words ${line.startsWith('>') ? 'text-[#FF5516]' : ''}`}
                >
                  {line}
                </div>
              ))}
            </div>
          </section>

          {/* Binary (.bin 16B LE) & JSON Trace Loader */}
          <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-white">
                TileFrame Trace Loader
              </h2>
              <span className="font-mono text-[11px] text-[#8E93A2] tabular-nums">
                {tiles.length} records · {(tiles.length * 16).toLocaleString()} B
              </span>
            </div>
            <p className="mt-1 break-words font-mono text-[11px] text-[#8E8E98]">
              16B LE layout: [tile_id: u32][actual_q15: i32][pred_q15: i32][ticks_since_anchor: u32]
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.bin"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-medium text-[#050505] whitespace-nowrap transition-colors hover:bg-[#E4E4EA]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import .bin / .json</span>
              </button>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => {
                    const bytes = encodeTileFramesBinary(tiles);
                    const copy = new Uint8Array(bytes.byteLength);
                    copy.set(bytes);
                    downloadBlob('workbench_trace.bin', copy.buffer, 'application/octet-stream');
                    appendLog(`Downloaded workbench_trace.bin (${bytes.byteLength} B).`);
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-2 text-xs text-[#D4D4DC] whitespace-nowrap transition-colors hover:border-white/30 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Sample .bin</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const jsonArr = tiles.map((t) => ({
                      tile_id: t.tileId,
                      actual_q15: t.actualQ15,
                      pred_q15: t.predQ15,
                      ticks_since_anchor: t.ticksSinceAnchor,
                    }));
                    downloadBlob(
                      'workbench_trace.json',
                      JSON.stringify(jsonArr, null, 2),
                      'application/json',
                    );
                    appendLog(`Downloaded workbench_trace.json (${tiles.length} tiles).`);
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-2 text-xs text-[#D4D4DC] whitespace-nowrap transition-colors hover:border-white/30 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Sample .json</span>
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Multi-Point Envelope Sweep Optimizer & Production Codegen */}
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-7">
          {/* Envelope Sweep Optimizer */}
          <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-white">
                  Envelope Sweep Optimizer ({sweepResults.length}/24 Active)
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Ranked by QPU tile calls saved and bounded mean residual error.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={() => {
                    const nextPrune = !pruneInactive;
                    setPruneInactive(nextPrune);
                    setSweepResults(
                      runEnvelopeSweep(
                        tiles,
                        spec.ticksPerPrompt,
                        undefined,
                        undefined,
                        undefined,
                        nextPrune,
                      ),
                    );
                  }}
                  className={`col-span-2 min-h-[36px] rounded-lg border px-3 py-1.5 font-mono text-[11px] whitespace-nowrap transition-colors sm:col-span-1 ${
                    pruneInactive
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                      : 'border-white/[0.12] bg-[#111319] text-[#8E8E98] hover:text-white'
                  }`}
                >
                  CA Prune: {pruneInactive ? `ON (-${24 - sweepResults.length})` : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSweepResults(
                      runEnvelopeSweep(
                        tiles,
                        spec.ticksPerPrompt,
                        undefined,
                        undefined,
                        undefined,
                        pruneInactive,
                      ),
                    )
                  }
                  className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-white/30"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Re-Run</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportSweepJson(sweepResults)}
                  className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#FF6A33]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>

            {/* Mobile (< sm) Stacked Sweep Cards — Zero Horizontal Clipping on iPhone */}
            <div className="mt-4 space-y-2 sm:hidden">
              {visibleCandidates.map((row) => {
                const isLive =
                  row.epsQ15 === envelope.epsQ15 &&
                  row.maxDeltaQ15 === envelope.maxDeltaQ15 &&
                  row.maxResyncTicks === envelope.maxResyncTicks;
                return (
                  <div
                    key={`${row.epsQ15}-${row.maxDeltaQ15}-${row.maxResyncTicks}`}
                    className={`rounded-lg border p-3 font-mono text-xs tabular-nums ${
                      isLive
                        ? 'border-[#FF5516]/60 bg-[#FF5516]/[0.07]'
                        : 'border-white/[0.07] bg-[#111319]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#FF5516]">#{row.rank}</span>
                        <span className="font-semibold text-emerald-400">
                          {row.savingsPct}% saved
                        </span>
                        <span className="text-[11px] text-[#8E93A2]">
                          MAE {row.meanAbsErrQ15}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplyCandidate(row)}
                        className={`min-h-[34px] rounded-md border px-3 py-1 text-[11px] font-medium whitespace-nowrap ${
                          isLive
                            ? 'border-[#FF5516]/60 bg-[#FF5516]/20 text-[#FF875A]'
                            : 'border-white/[0.14] bg-[#181A21] text-white hover:border-[#FF5516]'
                        }`}
                      >
                        {isLive ? 'Active' : 'Apply'}
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-[11px] text-[#C8CCD6]">
                      <span>eps {row.epsQ15}</span>
                      <span className="text-white/25">·</span>
                      <span>delta {row.maxDeltaQ15}</span>
                      <span className="text-white/25">·</span>
                      <span>resync {row.maxResyncTicks}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* iPad & Desktop (sm+) Scrollable Tabular Matrix */}
            <div className="mt-4 hidden max-h-[290px] overflow-x-auto overflow-y-auto sm:block">
              <table className="w-full min-w-[540px] text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 z-10 bg-[#181A21]">
                  <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                    <th className="py-2 pr-2 font-medium">Rank</th>
                    <th className="py-2 px-2 font-medium">eps_q15</th>
                    <th className="py-2 px-2 font-medium">max_delta</th>
                    <th className="py-2 px-2 font-medium">resync</th>
                    <th className="py-2 px-2 text-right font-medium">QPU Saved</th>
                    <th className="py-2 px-2 text-right font-medium">MAE Q15</th>
                    <th className="py-2 pl-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {visibleCandidates.map((row) => {
                    const isLive =
                      row.epsQ15 === envelope.epsQ15 &&
                      row.maxDeltaQ15 === envelope.maxDeltaQ15 &&
                      row.maxResyncTicks === envelope.maxResyncTicks;
                    return (
                      <tr
                        key={`${row.epsQ15}-${row.maxDeltaQ15}-${row.maxResyncTicks}`}
                        className={isLive ? 'bg-[#FF5516]/[0.07]' : 'hover:bg-white/[0.025]'}
                      >
                        <td className="py-2.5 pr-2 text-[#FF5516]">#{row.rank}</td>
                        <td className="py-2.5 px-2 text-white">{row.epsQ15}</td>
                        <td className="py-2.5 px-2 text-[#D4D4DC]">{row.maxDeltaQ15}</td>
                        <td className="py-2.5 px-2 text-[#D4D4DC]">{row.maxResyncTicks}</td>
                        <td className="py-2.5 px-2 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <span className="hidden md:inline-block h-1.5 w-14 overflow-hidden rounded-full bg-white/[0.07]">
                              <span
                                className="block h-full bg-emerald-400"
                                style={{ width: `${Math.min(100, Math.max(4, row.savingsPct))}%` }}
                              />
                            </span>
                            <span className="text-emerald-400">{row.savingsPct}%</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right text-[#8E8E98]">
                          {row.meanAbsErrQ15}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleApplyCandidate(row)}
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                              isLive
                                ? 'border-[#FF5516]/60 bg-[#FF5516]/20 text-[#FF875A]'
                                : 'border-white/[0.12] text-white hover:border-[#FF5516]'
                            }`}
                          >
                            {isLive ? 'Active' : 'Apply'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {sweepResults.length > 10 && (
              <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-xs">
                <span className="font-mono text-[11px] text-[#8E93A2] tabular-nums">
                  Showing {visibleCandidates.length} of {sweepResults.length} ranked configurations
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllCandidates((v) => !v)}
                  className="font-mono text-[11px] font-medium text-cyan-300 hover:text-cyan-200"
                >
                  {showAllCandidates ? 'Show Top 10' : `Show All (${sweepResults.length})`}
                </button>
              </div>
            )}
          </section>

          {/* Production Rust / WGSL / Lean 4 Codegen Exporter */}
          <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-white">
                  Production Artifact Codegen
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Synced to live envelope: Lean 4 specs, Rust +simd128 bindings, and Dawn WGSL kernels.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-lg bg-white/[0.04] p-1 sm:inline-flex sm:shrink-0 sm:items-center sm:gap-0.5">
                {(['rust', 'lean', 'wgsl', 'bundle'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setArtifactTab(t)}
                    className={`min-h-[34px] rounded-md px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap transition-colors ${
                      artifactTab === t
                        ? 'bg-[#FF5516] text-white'
                        : 'text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {t === 'lean'
                      ? 'Lean 4'
                      : t === 'rust'
                      ? 'Rust Spec'
                      : t === 'wgsl'
                      ? 'WGSL'
                      : 'Rust/Wasm Bundle'}
                  </button>
                ))}
              </div>
            </div>

            {artifactTab === 'bundle' && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {rustBundle.map((file, idx) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setBundleFileIdx(idx)}
                    className={`min-h-[32px] rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                      bundleFileIdx === idx
                        ? 'border-[#FF5516]/60 bg-[#FF5516]/15 text-white'
                        : 'border-white/[0.08] bg-[#111319] text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {file.path.split('/').pop()}
                  </button>
                ))}
              </div>
            )}

            <pre className="mt-3 max-h-[240px] overflow-auto rounded-lg border border-white/[0.06] bg-[#111319] p-3.5 font-mono text-[11px] leading-relaxed text-[#D4D4DC]">
              {activeArtifactText}
            </pre>

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {artifactTab === 'bundle' && (
                <button
                  type="button"
                  onClick={() => {
                    downloadBlob(
                      'workbench-qpu-rust-bundle.json',
                      JSON.stringify({ envelope, weightsQ15, files: rustBundle }, null, 2),
                      'application/json',
                    );
                    appendLog(`Exported full ${rustBundle.length}-file Rust/WGSL workspace bundle.`);
                  }}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 whitespace-nowrap transition-colors hover:bg-cyan-500/20"
                >
                  <FileArchive className="h-3.5 w-3.5" />
                  <span>Full Bundle ({rustBundle.length} files)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(activeArtifactText).catch(() => {});
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1400);
                }}
                className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 text-xs text-white whitespace-nowrap transition-colors hover:border-white/30"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(activeArtifactFilename, activeArtifactText, 'text/plain')}
                className="flex min-h-[38px] max-w-full items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-medium text-[#050505] transition-colors hover:bg-[#E4E4EA]"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Download {activeArtifactFilename}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
