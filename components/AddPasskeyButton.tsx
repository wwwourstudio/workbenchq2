import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import {
  completeRegistration,
  describePasskeyError,
  prepareRegistration,
  type PreparedRegistration,
} from '../lib/passkeyClient';

/** Adds a passkey for this device to the signed-in account (e.g. a Google or email account). */
export const AddPasskeyButton: React.FC<{ onMessage: (text: string) => void }> = ({ onMessage }) => {
  const [busy, setBusy] = useState(false);
  // Fetched ahead of the tap: the passkey prompt must start inside the tap itself (Safari).
  const prepared = useRef<Promise<PreparedRegistration> | null>(null);
  const prefetch = () => {
    if (!prepared.current) {
      const p = prepareRegistration(null);
      p.catch(() => {
        if (prepared.current === p) prepared.current = null;
      });
      prepared.current = p;
    }
    return prepared.current;
  };
  useEffect(() => {
    void prefetch().catch(() => {});
  }, []);

  const add = async () => {
    setBusy(true);
    try {
      const options = await prefetch();
      prepared.current = null;
      await completeRegistration(options, null);
      onMessage('Passkey added. Next time, sign in with Face ID, fingerprint or your device PIN.');
    } catch (error) {
      prepared.current = null;
      void prefetch().catch(() => {});
      onMessage(describePasskeyError(error, 'register').message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void add()}
      className="flex items-center gap-1.5 rounded-lg border border-line-strong bg-[#1A0F0A] px-3.5 py-2 text-xs font-medium text-[#E7BBA4] transition-colors hover:border-accent/70 disabled:opacity-50"
    >
      <Fingerprint className="h-3.5 w-3.5" aria-hidden />
      {busy ? 'Waiting for your device…' : 'Add a passkey for this device'}
    </button>
  );
};
