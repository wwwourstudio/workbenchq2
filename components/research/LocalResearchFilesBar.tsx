import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Loader2, X } from 'lucide-react';
import {
  addLocalFiles,
  listLocalFiles,
  onLocalFilesChanged,
  removeLocalFile,
  type LocalIndexedFile,
} from '../../services/localFileIndex.ts';

/** Compact bar: the user's own files that Deep Research searches on this device. */
export const LocalResearchFilesBar: React.FC = () => {
  const [files, setFiles] = useState<LocalIndexedFile[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const load = () => void listLocalFiles().then(setFiles).catch(() => setFiles([]));
    load();
    return onLocalFilesChanged(load);
  }, []);

  const onPick = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    try {
      const r = await addLocalFiles(list);
      setNote(
        [
          r.added.length ? `Indexed ${r.added.length} file${r.added.length === 1 ? '' : 's'}` : '',
          r.skipped.length ? `skipped ${r.skipped.length} (${r.skipped[0].reason})` : '',
        ]
          .filter(Boolean)
          .join(', '),
      );
      setOpen(true);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="mt-2.5 rounded-lg border border-white/[0.07] bg-[#0D0F14]/60 px-2.5 py-1.5 text-[11.5px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 text-[#9BA1B0] hover:text-white"
          aria-expanded={open}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>
            Your files: {files.length} indexed on this device
            {files.length > 0 ? ', searched with every report' : ''}
          </span>
        </button>
        <div className="flex items-center gap-2">
          {note && <span className="font-mono text-[10px] text-[#8C919F]">{note}</span>}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="flex items-center gap-1 rounded-md border border-white/[0.09] px-2 py-0.5 text-[#C9CDD6] hover:border-white/[0.2] hover:text-white disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3 w-3 animate-spin" />}
            Add files
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            accept=".txt,.md,.markdown,.tex,.bib,.lean,.py,.ts,.tsx,.js,.jsx,.rs,.go,.java,.c,.cc,.cpp,.h,.hpp,.json,.yaml,.yml,.toml,.csv,.tsv,.qasm,.ipynb,.html,.htm,.xml,.rst,.org"
            onChange={(e) => void onPick(e.target.files)}
            aria-label="Add files for Deep Research"
          />
        </div>
      </div>
      {open && (
        <div className="mt-1.5 space-y-1 border-t border-white/[0.06] pt-1.5">
          <div className="font-mono text-[10px] text-[#8C919F]">
            Files stay in this browser. Matching excerpts are added to the report here and are never uploaded.
          </div>
          {files.length === 0 ? (
            <div className="text-[#8C919F]">No files yet. Add notes, papers (as .tex or .md), code or Lean files.</div>
          ) : (
            files.map((f) => (
              <div key={f.id} className="flex items-center justify-between gap-2 text-[#C9CDD6]">
                <span className="truncate">{f.name}</span>
                <span className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-[#8C919F]">
                  {f.chunkCount} parts
                  <button
                    type="button"
                    onClick={() => void removeLocalFile(f.id)}
                    className="text-[#8C919F] hover:text-white"
                    aria-label={`Remove ${f.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
