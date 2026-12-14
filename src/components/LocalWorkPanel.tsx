import React, { useRef, useState } from 'react';
import { CloudOff, Download, HardDrive, Upload } from 'lucide-react';
import {
  deleteChatThread as deleteCloudThread,
  deleteQuantumWorkspace as deleteCloudWorkspace,
  deleteResearchReport as deleteCloudReport,
  deleteVerifiedQuantumRun as deleteCloudRun,
  deleteWikiPaper as deleteCloudPaper,
  listLegacyCloudThreads,
  loadQuantumWorkspaces as loadCloudWorkspaces,
  loadResearchReports as loadCloudReports,
  loadThreadMessages as loadCloudMessages,
  loadVerifiedQuantumRuns as loadCloudRuns,
  loadWikiPapers as loadCloudPapers,
} from '../services/firestoreService';
import { exportLocalWork, importLocalWork, importRecords } from '../services/localWorkStore';

/**
 * Where the user's raw work lives: on this device. Backup and restore move it between devices
 * without a server; signed-in accounts can bring copies left in the cloud by older versions home
 * and delete them there.
 */
export const LocalWorkPanel: React.FC<{ ownerId: string; signedIn: boolean }> = ({ ownerId, signedIn }) => {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const download = async () => {
    const blob = new Blob([await exportLocalWork(ownerId)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbenchq-local-work-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const moveFromCloud = async () => {
    setBusy(true);
    setNote(null);
    try {
      let moved = 0;
      const threads = await listLegacyCloudThreads(ownerId);
      for (const t of threads) {
        const msgs = await loadCloudMessages(ownerId, t.id);
        await importRecords('threads', ownerId, [t]);
        await importRecords('messages', ownerId, msgs);
        await deleteCloudThread(ownerId, t.id);
        moved++;
      }
      const groups: Array<[Parameters<typeof importRecords>[0], () => Promise<Array<{ id: string }>>, (id: string) => Promise<void>]> = [
        ['workspaces', () => loadCloudWorkspaces(ownerId), deleteCloudWorkspace],
        ['reports', () => loadCloudReports(ownerId), deleteCloudReport],
        ['runs', () => loadCloudRuns(ownerId), deleteCloudRun],
        ['papers', () => loadCloudPapers(ownerId), deleteCloudPaper],
      ];
      for (const [kind, load, del] of groups) {
        const rows = await load();
        await importRecords(kind, ownerId, rows);
        for (const r of rows) await del(r.id);
        moved += rows.length;
      }
      setNote(moved ? `Moved ${moved} item${moved === 1 ? '' : 's'} to this device and deleted the cloud copies.` : 'Nothing of yours was left in the cloud.');
    } catch (e) {
      setNote(e instanceof Error ? `Stopped: ${e.message}. Anything already moved is on this device.` : 'Could not finish the move.');
    } finally {
      setBusy(false);
    }
  };

  const btn =
    'inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#15171D] px-3 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/25 hover:text-white disabled:opacity-50';

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#15171D]/80 p-5" aria-labelledby="local-work-title">
      <div className="flex items-start gap-3">
        <HardDrive className="mt-0.5 h-4 w-4 text-[#A3A8B6]" />
        <div className="min-w-0 flex-1">
          <h2 id="local-work-title" className="text-sm font-semibold text-white">
            Your work stays on this device
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#9499A8]">
            Chats, research reports, Lean wiki papers, saved circuits and verified runs are stored in this browser, not on our servers.
            Only verified kernels and their SNARK receipts are shared, and only when you claim them. Use a backup to move your work to
            another device.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => void download()}>
              <Download className="h-3.5 w-3.5" /> Back up to a file
            </button>
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Restore from a file
            </button>
            {signedIn && (
              <button type="button" className={btn} disabled={busy} onClick={() => void moveFromCloud()}>
                <CloudOff className="h-3.5 w-3.5" /> {busy ? 'Moving…' : 'Move my old cloud copies here'}
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const n = await importLocalWork(ownerId, await f.text());
                  setNote(`Restored ${n} item${n === 1 ? '' : 's'}. Reload to see them everywhere.`);
                } catch (err) {
                  setNote(err instanceof Error ? err.message : 'Could not read that file.');
                }
              }}
            />
          </div>
          {note && (
            <p role="status" className="mt-2 text-[12px] text-[#A3A8B6]">
              {note}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

export default LocalWorkPanel;
