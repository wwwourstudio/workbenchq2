import React, { useEffect, useMemo, useState } from 'react';
import { Check, Code2, Copy, Download, FileArchive, Layers, X } from 'lucide-react';
import type { CircuitGateOp } from '../types/workbench';
import {
  exportGateSequenceToOpenQasm3,
  triggerOpenQasm3Download,
  type OpenQasm3ExportOptions,
} from '../engine/transpiler';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';

interface OpenQasmExportModalProps {
  open: boolean;
  onClose: () => void;
  circuitName: string;
  presetId: string;
  numQubits: number;
  ops: CircuitGateOp[];
  onApplyToEditor?: (qasm: string) => void;
  onDownloadZip?: (options: OpenQasm3ExportOptions, filenameSuffix: string) => void;
}

export const OpenQasmExportModal: React.FC<OpenQasmExportModalProps> = ({
  open,
  onClose,
  circuitName,
  presetId,
  numQubits,
  ops,
  onApplyToEditor,
  onDownloadZip,
}) => {
  const maxOpCol = useMemo(
    () => (ops.length > 0 ? Math.max(...ops.map((o) => o.col)) : 0),
    [ops],
  );

  const [includeStdGates, setIncludeStdGates] = useState(true);
  const [includeMeasurements, setIncludeMeasurements] = useState(true);
  const [insertLayerBarriers, setInsertLayerBarriers] = useState(false);
  const [symbolicPiAngles, setSymbolicPiAngles] = useState(true);
  const [includeMetadataHeader, setIncludeMetadataHeader] = useState(true);
  const [useStepSlice, setUseStepSlice] = useState(false);
  const [startCol, setStartCol] = useState(0);
  const [endCol, setEndCol] = useState(maxOpCol);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [downloadedZip, setDownloadedZip] = useState(false);
  const [synced, setSynced] = useState(false);
  const [queuedBatch, setQueuedBatch] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStartCol(0);
    setEndCol(maxOpCol);
    setUseStepSlice(false);
    setCopied(false);
    setDownloaded(false);
    setDownloadedZip(false);
    setSynced(false);
    setQueuedBatch(false);
  }, [open, maxOpCol]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const effectiveStart = Math.max(0, Math.min(startCol, endCol));
  const effectiveEnd = Math.min(maxOpCol, Math.max(startCol, endCol));

  const exportedQasm = useMemo(
    () =>
      exportGateSequenceToOpenQasm3(numQubits, ops, {
        circuitName,
        includeStdGates,
        includeMeasurements,
        insertLayerBarriers,
        symbolicPiAngles,
        includeMetadataHeader,
        stepRange: useStepSlice ? { startCol: effectiveStart, endCol: effectiveEnd } : null,
      }),
    [
      numQubits,
      ops,
      circuitName,
      includeStdGates,
      includeMeasurements,
      insertLayerBarriers,
      symbolicPiAngles,
      includeMetadataHeader,
      useStepSlice,
      effectiveStart,
      effectiveEnd,
    ],
  );

  const exportedLines = useMemo(() => exportedQasm.split('\n'), [exportedQasm]);
  const exportedByteLength = useMemo(
    () => new TextEncoder().encode(exportedQasm).length,
    [exportedQasm],
  );
  const includedGateCount = useMemo(
    () =>
      useStepSlice
        ? ops.filter((o) => o.col >= effectiveStart && o.col <= effectiveEnd).length
        : ops.length,
    [ops, useStepSlice, effectiveStart, effectiveEnd],
  );

  if (!open) return null;

  const handleCopy = () => {
    navigator.clipboard?.writeText(exportedQasm).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const suffix = useStepSlice ? `_t${effectiveStart}_t${effectiveEnd}` : '';
    triggerOpenQasm3Download(exportedQasm, `${presetId}${suffix}`);
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 1600);
  };

  const handleDownloadZipArchive = () => {
    if (!onDownloadZip) return;
    const suffix = useStepSlice ? `_t${effectiveStart}_t${effectiveEnd}` : '';
    onDownloadZip(
      {
        circuitName,
        includeStdGates,
        includeMeasurements,
        insertLayerBarriers,
        symbolicPiAngles,
        includeMetadataHeader,
        stepRange: useStepSlice ? { startCol: effectiveStart, endCol: effectiveEnd } : null,
      },
      suffix,
    );
    setDownloadedZip(true);
    window.setTimeout(() => setDownloadedZip(false), 1800);
  };

  const handleSyncToEditor = () => {
    if (!onApplyToEditor) return;
    onApplyToEditor(exportedQasm);
    setSynced(true);
    window.setTimeout(() => setSynced(false), 1500);
  };

  const handleQueueBatchQirQuil = () => {
    jepaFunctionBus.enqueueBatchSubcircuits([
      {
        id: `qasm_export_${Date.now()}`,
        label: `${circuitName} (${numQubits}Q)`,
        qasmSource: exportedQasm,
        source: 'custom',
        createdAtMs: Date.now(),
      },
    ]);
    setQueuedBatch(true);
    window.setTimeout(() => setQueuedBatch(false), 1800);
  };

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:px-4 sm:py-6"
      role="dialog"
      aria-modal="true"
      aria-label="Export Circuit to OpenQASM 3.0"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0D1018]/50 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Code2 className="h-4 w-4 shrink-0 text-emphasis" />
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm sm:text-base font-semibold text-white">
                Export OpenQASM 3.0 Gate Sequence
              </h2>
              <p className="mt-0.5 truncate font-mono text-[11px] text-[#8E8E98] tabular-nums">
                {circuitName} · {numQubits} qubits · {includedGateCount} gates · {exportedByteLength} B
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close OpenQASM 3.0 export modal"
            className="flex h-11 w-11 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-[#8E8E98] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="relative z-10 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* Format Options */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                {
                  id: 'stdgates',
                  label: 'Include stdgates.inc',
                  checked: includeStdGates,
                  onChange: setIncludeStdGates,
                },
                {
                  id: 'measurements',
                  label: 'Classical bit[N] & measure',
                  checked: includeMeasurements,
                  onChange: setIncludeMeasurements,
                },
                {
                  id: 'barriers',
                  label: 'Layer timing barriers',
                  checked: insertLayerBarriers,
                  onChange: setInsertLayerBarriers,
                },
                {
                  id: 'symbolicPi',
                  label: 'Symbolic π angles',
                  checked: symbolicPiAngles,
                  onChange: setSymbolicPiAngles,
                },
                {
                  id: 'header',
                  label: 'Circuit metadata header',
                  checked: includeMetadataHeader,
                  onChange: setIncludeMetadataHeader,
                },
                {
                  id: 'slice',
                  label: 'Export time-step slice',
                  checked: useStepSlice,
                  onChange: setUseStepSlice,
                },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#111319] px-3 py-2 text-xs text-[#D4D4DC] transition-colors hover:border-white/20"
              >
                <span className="truncate">{opt.label}</span>
                <input
                  type="checkbox"
                  checked={opt.checked}
                  onChange={(e) => opt.onChange(e.target.checked)}
                  className="h-3.5 w-3.5 shrink-0 accent-accent-muted"
                />
              </label>
            ))}
          </div>

          {/* Optional Step Slice Controls */}
          {useStepSlice && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111319] px-3.5 py-2.5 font-mono text-[11px] tabular-nums">
              <span className="text-[#9CA3AF]">Gate Sequence Time-Step Range</span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-[#D4D4DC]">
                  <span>From</span>
                  <select
                    value={effectiveStart}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setStartCol(next);
                      if (next > endCol) setEndCol(next);
                    }}
                    className="rounded border border-white/[0.12] bg-[#070709] px-2 py-1 text-xs text-white focus:border-accent focus:outline-none"
                  >
                    {Array.from({ length: maxOpCol + 1 }, (_, c) => (
                      <option key={c} value={c}>
                        t{c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-1.5 text-[#D4D4DC]">
                  <span>To</span>
                  <select
                    value={effectiveEnd}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setEndCol(next);
                      if (next < startCol) setStartCol(next);
                    }}
                    className="rounded border border-white/[0.12] bg-[#070709] px-2 py-1 text-xs text-white focus:border-accent focus:outline-none"
                  >
                    {Array.from({ length: maxOpCol + 1 }, (_, c) => (
                      <option key={c} value={c}>
                        t{c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Live OpenQASM 3.0 String Preview */}
          <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#070709]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2 font-mono text-[11px] text-[#8E8E98] tabular-nums">
              <span>OPENQASM 3.0 · {exportedLines.length} lines</span>
              <span>UTF-8 · {presetId}.qasm</span>
            </div>

            <div className="max-h-[300px] overflow-auto p-3 font-mono text-xs leading-relaxed">
              {exportedLines.map((line, idx) => (
                <div key={idx} className="flex gap-3">
                  <span className="w-6 shrink-0 select-none text-right text-[#4E4E5A] tabular-nums">
                    {idx + 1}
                  </span>
                  <span
                    className={
                      line.startsWith('//')
                        ? 'text-[#6B7280]'
                        : line.startsWith('OPENQASM') || line.startsWith('include')
                        ? 'text-cyan-300'
                        : line.startsWith('qubit') || line.startsWith('bit')
                        ? 'text-emphasis'
                        : line.includes('measure') || line.startsWith('barrier')
                        ? 'text-emerald-300'
                        : 'text-[#E4E4EA]'
                    }
                  >
                    {line}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.08] bg-[#0B0D14]/65 px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {onApplyToEditor && (
              <button
                type="button"
                onClick={handleSyncToEditor}
                className="wb-jepa-card wb-jepa-card--interactive min-h-[38px] sm:min-h-0 rounded-lg px-3 py-1.5 text-xs font-medium text-[#D4D4DC] hover:text-white whitespace-nowrap"
              >
                <span className="relative z-10">{synced ? 'Synced to Editor' : 'Sync to Editor'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleQueueBatchQirQuil}
              className="wb-jepa-card wb-jepa-card--interactive inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#FFD0B8] hover:text-white whitespace-nowrap"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {queuedBatch ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Layers className="h-3.5 w-3.5 text-[#FF7A3D]" />}
                <span>{queuedBatch ? 'Queued in Batch' : 'Queue QIR+Quil'}</span>
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onDownloadZip && (
              <button
                type="button"
                onClick={handleDownloadZipArchive}
                className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 whitespace-nowrap transition-colors hover:border-emerald-300/70 hover:bg-emerald-500/20 hover:text-white"
              >
                {downloadedZip ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <FileArchive className="h-3.5 w-3.5 text-emerald-300" />
                )}
                <span>{downloadedZip ? 'Downloaded .zip' : '.zip + Report'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownload}
              className="wb-jepa-card wb-jepa-card--interactive inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {downloaded ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-[#FF7A3D]" />
                )}
                <span>{downloaded ? 'Saved .qasm' : '.qasm'}</span>
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="wb-orange-cta inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy OpenQASM 3.0'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
