import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Mail,
  Network,
  Send,
  X,
} from 'lucide-react';
import {
  QPU_CATALOG_SYSTEMS,
  QPU_MODALITY_LABELS,
} from '../engine/qpuCatalogAndPricing';
import {
  scoreCatalogForCircuit,
  type CircuitResourceProfile,
} from '../engine/quantumComputeInsights';
import type { QpuCatalogSystem, QpuHardwareModality } from '../types/workbench';

interface ListYourQpuModalProps {
  open: boolean;
  onClose: () => void;
  activeCircuitProfile: CircuitResourceProfile;
  activeCircuitLabel: string;
  shots: number;
  onPreviewInMesh?: (previewSystem: QpuCatalogSystem) => void;
  onShowToast?: (msg: string) => void;
}

interface InquirySubmissionReceipt {
  receiptId: string;
  submittedAtIso: string;
  contactEmailTarget: string;
  mailtoUrl: string;
  briefText: string;
  serverRecorded: boolean;
}

const CONTACT_EMAIL = 'wwwourstudio@gmail.com';

export const ListYourQpuModal: React.FC<ListYourQpuModalProps> = ({
  open,
  onClose,
  activeCircuitProfile,
  activeCircuitLabel,
  shots,
  onPreviewInMesh,
  onShowToast,
}) => {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [processorName, setProcessorName] = useState('');
  const [modality, setModality] = useState<QpuHardwareModality>('superconducting');
  const [availability, setAvailability] = useState<'available_now' | 'private_beta' | 'upcoming'>('available_now');
  const [physicalQubits, setPhysicalQubits] = useState('128');
  const [twoQubitErrorPct, setTwoQubitErrorPct] = useState('0.24');
  const [t1Us, setT1Us] = useState('180');
  const [nativeGates, setNativeGates] = useState('CZ, sqrt(iSWAP), PhasedXZ');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<InquirySubmissionReceipt | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  const parsedQubits = Math.max(2, Math.min(10_000_000, Math.round(Number(physicalQubits) || 64)));
  const parsedTwoQErr = Math.max(0.005, Math.min(15, Number(twoQubitErrorPct) || 0.35));
  const parsedT1 = Math.max(1, Math.min(10_000_000, Number(t1Us) || 120));

  const previewSystem = useMemo<QpuCatalogSystem>(() => {
    const cleanSlug = (processorName || 'custom_qpu')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'custom_qpu';
    const estShotUsd = Number(
      Math.max(0.001, Math.min(0.08, 0.004 + (1 / Math.max(0.05, parsedTwoQErr)) * 0.0018)).toFixed(4),
    );
    const perTaskUsd = 0.3;
    const per1kShotsUsd = Number((perTaskUsd + estShotUsd * 1000).toFixed(2));
    const logicalEst = Math.max(1, Math.round(parsedQubits / Math.max(8, parsedTwoQErr * 45)));
    return {
      id: `sandbox_${cleanSlug}`,
      name: processorName.trim() || 'Candidate QPU',
      vendorName: companyName.trim() || 'Partner Hardware Lab',
      providerId: 'local_wgpu',
      backendId: `sandbox_${cleanSlug}`,
      hardwareModality: modality,
      meshModality:
        modality === 'trapped_ion'
          ? 'trapped_ion_32q'
          : modality === 'neutral_atom' || modality === 'photonic'
            ? 'neutral_atom_64q'
            : 'superconducting_50q',
      availability: availability === 'upcoming' ? 'upcoming' : 'available_now',
      releaseWindow: availability === 'upcoming' ? 'Roadmap' : availability === 'private_beta' ? 'Private Beta' : 'Live API',
      physicalQubits: parsedQubits,
      logicalQubitsEstimate: logicalEst,
      twoQubitErrorPct: parsedTwoQErr,
      t1Us: parsedT1,
      t2Us: Math.max(1, Math.round(parsedT1 * 0.72)),
      gateTimeLabel: modality === 'trapped_ion' ? '250 us' : modality === 'neutral_atom' ? '1.2 us' : '32 ns',
      connectivity: modality === 'trapped_ion' ? 'All-to-all' : modality === 'neutral_atom' ? 'Reconfigurable 2D array' : '2D planar lattice',
      nativeGates: nativeGates.trim() || 'CZ, RX, RY, RZ',
      architecture: `${QPU_MODALITY_LABELS[modality]} (${companyName.trim() || 'Candidate'})`,
      summary: notes.trim() || 'Partner hardware candidate previewed live inside WorkBenchQ Hilbert-space JEPA sandbox.',
      bestDomains: ['qec_fault_tolerant', 'battery_chemistry', 'optimization_qaoa'],
      endpointUrl: websiteUrl.trim() || 'sandbox://local-hilbert-mesh',
      pricing: {
        perTaskUsd,
        perShotUsd: estShotUsd,
        per1kShotsUsd,
        tokensPer1kShots: Math.max(400, Math.round(per1kShotsUsd * 250)),
        billingUnitNote: 'Estimated partner API rate',
      },
      apiSettlementCompany: companyName.trim() || 'Partner Hardware Lab',
    };
  }, [availability, companyName, modality, nativeGates, notes, parsedQubits, parsedT1, parsedTwoQErr, processorName, websiteUrl]);

  const liveBenchmark = useMemo(() => {
    const scored = scoreCatalogForCircuit(
      activeCircuitProfile,
      shots,
      [previewSystem, ...QPU_CATALOG_SYSTEMS],
    );
    const selfScore = scored.find((s) => s.systemId === previewSystem.id);
    const ranked = [...scored].sort((a, b) => {
      if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
      return b.goodShotsPerUsd - a.goodShotsPerUsd;
    });
    const paretoRank = ranked.findIndex((s) => s.systemId === previewSystem.id) + 1;
    // Q15 Hilbert-space JEPA stability score (higher is quieter in Q15 phase-space)
    const errPenalty = Math.min(48, parsedTwoQErr * 32);
    const coherenceBonus = Math.min(18, Math.log10(parsedT1 + 1) * 7.2);
    const scaleBonus = Math.min(10, Math.log10(parsedQubits + 1) * 3.6);
    const hilbertStabilityPct = Math.max(
      25,
      Math.min(99.6, Number((74 - errPenalty + coherenceBonus + scaleBonus).toFixed(1))),
    );
    const successPct = selfScore?.feasible
      ? Number((selfScore.successProbability * 100).toFixed(1))
      : 0;
    const summaryText = `Circuit ${activeCircuitLabel} (${activeCircuitProfile.numQubits}Q): ${
      selfScore?.feasible ? `${successPct}% fit` : 'below qubit floor'
    } · Pareto #${paretoRank}/${scored.length} · Hilbert Q15 Stability ${hilbertStabilityPct}%`;

    return {
      feasible: Boolean(selfScore?.feasible),
      successPct,
      paretoRank,
      totalCatalog: scored.length,
      hilbertStabilityPct,
      estCostUsd: selfScore?.costPerRunUsd ?? previewSystem.pricing.per1kShotsUsd,
      summaryText,
    };
  }, [activeCircuitLabel, activeCircuitProfile, parsedQubits, parsedT1, parsedTwoQErr, previewSystem, shots]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const buildLocalReceipt = (serverRecorded: boolean): InquirySubmissionReceipt => {
    const receiptId = `qpu_local_${Date.now().toString(36)}`;
    const submittedAtIso = new Date().toISOString();
    const subject = `WorkBenchQ Hardware Onboarding: ${companyName.trim()} — ${processorName.trim()}`;
    const briefText = [
      `WorkBenchQ QPU Listing Request (Receipt: ${receiptId})`,
      `Submitted: ${submittedAtIso}`,
      '',
      `Company / Lab: ${companyName.trim()}`,
      `Contact: ${contactName.trim()} <${contactEmail.trim()}>`,
      `Website / API Docs: ${websiteUrl.trim() || 'N/A'}`,
      '',
      `Processor: ${processorName.trim()}`,
      `Modality: ${modality}`,
      `Availability: ${availability}`,
      `Physical Qubits: ${parsedQubits}`,
      `2Q Gate Error: ${parsedTwoQErr}%`,
      `T1 Coherence: ${parsedT1} us`,
      `Native Gates: ${nativeGates.trim() || 'N/A'}`,
      '',
      `Live JEPA & Pareto Preview: ${liveBenchmark.summaryText}`,
      '',
      `Integration Notes:`,
      notes.trim() || 'None provided.',
    ].join('\n');
    return {
      receiptId,
      submittedAtIso,
      contactEmailTarget: CONTACT_EMAIL,
      mailtoUrl: `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(briefText)}`,
      briefText,
      serverRecorded,
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (companyName.trim().length < 2) {
      setErrorMsg('Please enter your company or research lab name.');
      return;
    }
    if (contactName.trim().length < 2) {
      setErrorMsg('Please enter a primary contact name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setErrorMsg('Please enter a valid work email address.');
      return;
    }
    if (processorName.trim().length < 2) {
      setErrorMsg('Please enter the processor name.');
      return;
    }
    if (websiteUrl.trim() && !/^https?:\/\//i.test(websiteUrl.trim())) {
      setErrorMsg('Website / API docs URL must begin with https:// or http://.');
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch('/api/qpu/provider-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: companyName.trim(),
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          websiteUrl: websiteUrl.trim(),
          processorName: processorName.trim(),
          modality,
          availability,
          physicalQubits: parsedQubits,
          twoQubitErrorPct: parsedTwoQErr,
          t1Us: parsedT1,
          nativeGates: nativeGates.trim(),
          notes: notes.trim(),
          liveBenchmarkSummary: liveBenchmark.summaryText,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        ok?: boolean;
        receiptId?: string;
        submittedAtIso?: string;
        contactEmailTarget?: string;
        mailtoUrl?: string;
        briefText?: string;
      };
      if (!resp.ok || !data.ok || !data.receiptId || !data.mailtoUrl || !data.briefText) {
        if (resp.status === 400 && data.error) {
          setErrorMsg(data.error);
          return;
        }
        // Fallback to local receipt + mailto if server endpoint unavailable
        const localRec = buildLocalReceipt(false);
        setReceipt(localRec);
        onShowToast?.('Prepared pre-filled onboarding email brief.');
        return;
      }

      setReceipt({
        receiptId: data.receiptId,
        submittedAtIso: data.submittedAtIso ?? new Date().toISOString(),
        contactEmailTarget: data.contactEmailTarget ?? CONTACT_EMAIL,
        mailtoUrl: data.mailtoUrl,
        briefText: data.briefText,
        serverRecorded: true,
      });
      onShowToast?.(`Hardware listing request ${data.receiptId} recorded.`);
    } catch {
      const localRec = buildLocalReceipt(false);
      setReceipt(localRec);
      onShowToast?.('Prepared pre-filled onboarding email brief.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyBrief = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.briefText);
      setCopiedBrief(true);
      onShowToast?.('Copied hardware onboarding brief to clipboard.');
      window.setTimeout(() => setCopiedBrief(false), 2000);
    } catch {
      onShowToast?.('Unable to copy automatically — open the pre-filled email link instead.');
    }
  };

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="list-qpu-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="wb-lightbox-surface flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border text-[#E4E6EC]">
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Header */}
        <div className="relative z-10 flex items-start justify-between gap-4 border-b border-white/[0.08] bg-[#0D1018]/50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#FF7A3D]">
              <Cpu className="h-3.5 w-3.5 shrink-0" />
              <span>Partner Hardware Onboarding</span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span className="text-[#8B91A2]">75% Direct API Payout</span>
            </div>
            <h2
              id="list-qpu-modal-title"
              className="mt-1 font-display text-lg font-semibold tracking-tight text-white"
            >
              List Your Quantum Computer on WorkBenchQ
            </h2>
            <p className="mt-0.5 text-xs text-[#9BA1B0]">
              Submit processor specs for live JEPA Hilbert-space benchmarking and direct email onboarding to{' '}
              <span className="font-mono text-[#DCE2EE]">{CONTACT_EMAIL}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close List Your QPU form"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] text-[#9BA1B0] transition-colors hover:border-white/25 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live JEPA & Pareto Preview Strip */}
        <div className="relative z-10 grid grid-cols-2 gap-3 border-b border-white/[0.08] bg-[#0D1018]/45 px-5 py-3 font-mono text-[11px] tabular-nums sm:grid-cols-4">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#787F92]">
              Circuit Fit ({activeCircuitProfile.numQubits}Q)
            </div>
            <div className={`mt-0.5 text-sm font-semibold ${liveBenchmark.feasible ? 'text-emerald-300' : 'text-amber-300'}`}>
              {liveBenchmark.feasible ? `${liveBenchmark.successPct.toFixed(1)}%` : `Needs ${activeCircuitProfile.numQubits}Q+`}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#787F92]">Pareto Rank</div>
            <div className="mt-0.5 text-sm font-semibold text-white">
              #{liveBenchmark.paretoRank} <span className="text-xs font-normal text-[#787F92]">/ {liveBenchmark.totalCatalog}</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#787F92]">Hilbert Q15 Stability</div>
            <div className="mt-0.5 text-sm font-semibold text-[#FF7A3D]">
              {liveBenchmark.hilbertStabilityPct.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#787F92]">Est. Run ({shots} shots)</div>
            <div className="mt-0.5 text-sm font-semibold text-white">
              ${liveBenchmark.estCostUsd.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {receipt ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
                    <Check className="h-4 w-4 text-emerald-400" />
                    <span>
                      {receipt.serverRecorded
                        ? 'Onboarding Request Recorded'
                        : 'Onboarding Brief Ready to Email'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-emerald-300 tabular-nums">
                    {receipt.receiptId}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[#C8D0E0]">
                  Your hardware specs and live JEPA Hilbert-space benchmark are packaged below. Launch your email client to send directly to{' '}
                  <span className="font-mono text-white">{receipt.contactEmailTarget}</span>, or preview this QPU immediately inside the local mesh sandbox.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <a
                    href={receipt.mailtoUrl}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#FF4D00] px-4 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f]"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0" />
                    <span>Open Pre-Filled Email</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyBrief()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.04] px-3.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-white/30 hover:bg-white/[0.08]"
                  >
                    {copiedBrief ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedBrief ? 'Copied Brief' : 'Copy Email Brief'}</span>
                  </button>

                  {onPreviewInMesh && (
                    <button
                      type="button"
                      onClick={() => {
                        onPreviewInMesh(previewSystem);
                        onClose();
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3.5 text-xs font-medium text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/20"
                    >
                      <Network className="h-3.5 w-3.5 shrink-0" />
                      <span>Preview in Local Mesh Sandbox</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#0D0F14] p-3.5">
                <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#787F92]">
                  <span>Email Payload Preview</span>
                  <span>To: {receipt.contactEmailTarget}</span>
                </div>
                <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#C8D0E0]">
                  {receipt.briefText}
                </pre>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  className="text-xs font-medium text-[#9BA1B0] transition-colors hover:text-white"
                >
                  Submit another processor
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-8 items-center rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 text-xs font-medium text-white hover:border-white/25"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {errorMsg && (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#A8AEBC]">Company / Research Lab *</span>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. Google Quantum AI, Atom Computing"
                    className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#A8AEBC]">Primary Contact Name *</span>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Full name"
                    className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#A8AEBC]">Work Email *</span>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="hardware-partners@company.com"
                    className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#A8AEBC]">Website / API Docs URL</span>
                  <input
                    type="url"
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://docs.yourqpu.com/api"
                    className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                  />
                </label>
              </div>

              <div className="border-t border-white/[0.07] pt-3">
                <div className="mb-2.5 font-mono text-[10px] uppercase tracking-wider text-[#787F92]">
                  Processor Specifications (scored live above)
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">Processor Name *</span>
                    <input
                      type="text"
                      required
                      value={processorName}
                      onChange={(e) => setProcessorName(e.target.value)}
                      placeholder="e.g. Willow-X 160Q"
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">Availability</span>
                    <select
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value as 'available_now' | 'private_beta' | 'upcoming')}
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-2.5 text-xs text-white focus:border-[#FF4D00]/60 focus:outline-none"
                    >
                      <option value="available_now">Live Cloud API</option>
                      <option value="private_beta">Private Beta</option>
                      <option value="upcoming">Roadmap / Upcoming</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">Modality</span>
                    <select
                      value={modality}
                      onChange={(e) => setModality(e.target.value as QpuHardwareModality)}
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-2.5 text-xs text-white focus:border-[#FF4D00]/60 focus:outline-none"
                    >
                      <option value="superconducting">Superconducting</option>
                      <option value="trapped_ion">Ion Trap</option>
                      <option value="neutral_atom">Neutral Atom</option>
                      <option value="photonic">Photonic</option>
                      <option value="annealing">Annealing</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">Physical Qubits</span>
                    <input
                      type="number"
                      min={2}
                      max={10000000}
                      value={physicalQubits}
                      onChange={(e) => setPhysicalQubits(e.target.value)}
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 font-mono text-xs text-white tabular-nums focus:border-[#FF4D00]/60 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">2Q Gate Error (%)</span>
                    <input
                      type="number"
                      step="0.01"
                      min={0.005}
                      max={15}
                      value={twoQubitErrorPct}
                      onChange={(e) => setTwoQubitErrorPct(e.target.value)}
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 font-mono text-xs text-white tabular-nums focus:border-[#FF4D00]/60 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">T1 Coherence (µs)</span>
                    <input
                      type="number"
                      step="1"
                      min={1}
                      max={10000000}
                      value={t1Us}
                      onChange={(e) => setT1Us(e.target.value)}
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 font-mono text-xs text-white tabular-nums focus:border-[#FF4D00]/60 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-[#A8AEBC]">Native Gates & Dialects</span>
                    <input
                      type="text"
                      value={nativeGates}
                      onChange={(e) => setNativeGates(e.target.value)}
                      placeholder="OpenQASM 3, Cirq, QIR · CZ, PhasedXZ"
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="mt-3 block space-y-1">
                  <span className="text-[11px] font-medium text-[#A8AEBC]">API & Integration Notes</span>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="REST/gRPC endpoint auth, shot pricing, QEC surface-code readout, or sandbox access details…"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#090B11] px-3 py-2 text-xs text-white placeholder:text-[#666D7E] focus:border-[#FF4D00]/60 focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                {onPreviewInMesh ? (
                  <button
                    type="button"
                    onClick={() => {
                      onPreviewInMesh(previewSystem);
                      onClose();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#DCE2EE] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                  >
                    <Network className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Preview in Local Mesh</span>
                  </button>
                ) : (
                  <span className="font-mono text-[10.5px] text-[#787F92]">
                    Direct email target: {CONTACT_EMAIL}
                  </span>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-9 items-center rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#9BA1B0] hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#FF4D00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_22px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" />
                    <span>{submitting ? 'Submitting…' : 'Submit & Prepare Email'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
