import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Beaker,
  Check,
  Compass,
  Copy,
  Download,
  FlaskConical,
  MessageSquare,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Disclosure,
  EmptyState,
  InlineNotice,
  Panel,
  PanelHeader,
  Segmented,
  SliderField,
  Stat,
  StatRow,
  StatusPill,
} from './neural/NeuralUi';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import { StudioExpandableGuide } from './StudioExpandableGuide';
import {
  assembleConstruct,
  cleanProtein,
  cleanSequence,
  codonAdaptationIndex,
  constructToMarkdown,
  foldRna,
  gcContent,
  loadRnaDesigns,
  molecularWeight,
  naiveReverseTranslate,
  optimizeCodons,
  RNA_ORGANISM_META,
  RNA_ORGANISMS,
  RnaOrganismId,
  saveRnaDesigns,
  SavedRnaDesign,
  scanSirnaCandidates,
  toFasta,
  translate,
  UTR_PRESETS,
} from '../engine/rnaDesignEngine';

export type RnaInputMode = 'protein' | 'rna';

const EXAMPLE_PROTEIN =
  'MFVFLVLLPLVSSQCVNLTTRTQLPPAYTNSFTRGVYYPDKVFRSSVLHSTQDLFLPFFSNVTWFHAIHVSGTNGTKRFDNPVLPFNDGVYFASTEKSNIIRGWIFGTTLDSKTQSLLIVNNATNVVIKVCEFQFCNDPFLGVYYHKNNKSWMESEFRVYSSANNCTFEYVSQPFLMDLEGKQGNFKNLREFVFKNIDGYFKIYSKHTPINLVRDLPQGFSALEPLVDLPIGINITRFQTLLALHRSYLTPGDSSSGWTAGAAAYYVGYLQPRTFLLKYNENGTITDAVDCALDPLSETKCTLKSFTVEKGIYQTSNFRVQPTESIVRFPNITNLCPFGEVFNATRFASVYAWNRKRISNCVADYSVLYNSASFSTFKCYGVSPTKLNDLCFTNVYADSFVIRGDEVRQIAPGQTGKIADYNYKLPDDFTGCVIAWNSNNLDSKVGGNYNYLYRLFRKSNLKPFERDISTEIYQAGSTPCNGVEGFNCYFPLQSYGFQPTNGVGYQPYRVVVLSFELLHAPATVCGPKKST';

const EXAMPLE_RNA =
  'AUGUUCGUGUUCCUGGUGCUGCUGCCUCUGGUGUCCAGCCAGUGUGUGAACCUGACCACCAGAACACAGCUGCCUCCAGCCUACACCAACAGCUUUACCAGAGGCGUGUACUACCCCGACAAGGUGUUCAGAUCCUGA';

function clampInput(raw: string, limit: number): string {
  return raw.length > limit ? raw.slice(0, limit) : raw;
}

/** Arc diagram of the predicted fold: backbone on the x-axis, one arc per base pair. */
const FoldArcDiagram: React.FC<{
  length: number;
  pairs: Array<[number, number]>;
  cdsStart: number;
  cdsEnd: number;
}> = ({ length, pairs, cdsStart, cdsEnd }) => {
  const W = 1000;
  const H = 150;
  const baseY = H - 18;
  if (length === 0) return null;
  const x = (i: number) => (i / Math.max(1, length - 1)) * (W - 16) + 8;
  const maxSpan = pairs.reduce((m, [i, j]) => Math.max(m, j - i), 1);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={H}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Predicted secondary structure: ${pairs.length} base pairs across ${length} nucleotides`}
    >
      {cdsEnd > cdsStart && (
        <rect
          x={x(Math.min(cdsStart, length - 1))}
          y={baseY - 4}
          width={Math.max(1, x(Math.min(cdsEnd, length - 1)) - x(Math.min(cdsStart, length - 1)))}
          height={8}
          fill="rgba(168,131,111,0.28)"
        />
      )}
      <line x1={8} y1={baseY} x2={W - 8} y2={baseY} stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
      {pairs.map(([i, j]) => {
        const x1 = x(i);
        const x2 = x(j);
        const span = j - i;
        const h = Math.max(6, (span / maxSpan) * (baseY - 12));
        const opacity = 0.2 + 0.55 * (span / maxSpan);
        return (
          <path
            key={`${i}_${j}`}
            d={`M ${x1} ${baseY} Q ${(x1 + x2) / 2} ${baseY - h * 1.6} ${x2} ${baseY}`}
            fill="none"
            stroke={`rgba(200,205,216,${opacity.toFixed(2)})`}
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
};

export interface KnowledgeRnaLabViewProps {
  onShowToast: (msg: string) => void;
  /** Hand the design to Deep Research as a prefilled question. */
  onResearchConstruct: (prompt: string) => void;
  /** Formalize the design report into a Tier-1 Verified Wiki entry. */
  onCertifyConstruct: (name: string, markdown: string) => Promise<void>;
  /** Attach the design to the shared Studio Chat thread. */
  onDiscussConstruct: (name: string, markdown: string) => void;
  certifying: boolean;
  /**
   * Set when another part of the studio hands a target to the lab. An empty
   * protein keeps whatever sequence is already open and only renames the design.
   */
  incomingDesign?: { name: string; protein: string; organism: RnaOrganismId; seq: number } | null;
}

export const KnowledgeRnaLabView: React.FC<KnowledgeRnaLabViewProps> = ({
  onShowToast,
  onResearchConstruct,
  onCertifyConstruct,
  onDiscussConstruct,
  certifying,
  incomingDesign,
}) => {
  const [designName, setDesignName] = useState('Untitled RNA construct');
  const [inputMode, setInputMode] = useState<RnaInputMode>('protein');
  const [proteinInput, setProteinInput] = useState(EXAMPLE_PROTEIN.slice(0, 180));
  const [rnaInput, setRnaInput] = useState(EXAMPLE_RNA);
  const [organism, setOrganism] = useState<RnaOrganismId>('human');

  const [avoidRepeats, setAvoidRepeats] = useState(true);
  const [balanceGc, setBalanceGc] = useState(true);
  const [targetGc, setTargetGc] = useState(0.55);
  const [avoidSitesRaw, setAvoidSitesRaw] = useState('GAAUUC, GGAUCC');
  const [optimized, setOptimized] = useState<string | null>(null);

  const [utrPresetId, setUtrPresetId] = useState('hbb');
  const [addKozak, setAddKozak] = useState(true);
  const [polyATail, setPolyATail] = useState(100);

  const [designs, setDesigns] = useState<SavedRnaDesign[]>(() => loadRnaDesigns());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    saveRnaDesigns(designs);
  }, [designs]);

  // The Agent Army can push a target into the lab; adopt it when the seq changes.
  useEffect(() => {
    if (!incomingDesign) return;
    setDesignName(incomingDesign.name);
    if (incomingDesign.protein) {
      setInputMode('protein');
      setProteinInput(incomingDesign.protein);
    }
    setOrganism(incomingDesign.organism);
    setOptimized(null);
  }, [incomingDesign?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const protein = useMemo(() => {
    if (inputMode === 'protein') return cleanProtein(proteinInput).protein;
    return translate(cleanSequence(rnaInput).rna, false).replace(/\*$/, '');
  }, [inputMode, proteinInput, rnaInput]);

  const baselineRna = useMemo(() => {
    if (inputMode === 'rna') return cleanSequence(rnaInput).rna;
    // Unweighted reverse translation, so the "before" column is an honest
    // baseline rather than one that already uses this organism's best codons.
    return naiveReverseTranslate(protein);
  }, [inputMode, rnaInput, protein]);

  const avoidSites = useMemo(
    () => avoidSitesRaw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean),
    [avoidSitesRaw],
  );

  const optimization = useMemo(() => {
    if (!optimized) return null;
    return optimizeCodons(
      protein,
      { organism, avoidRepeats, balanceGc, targetGc, avoidSites },
      baselineRna,
    );
  }, [optimized, protein, organism, avoidRepeats, balanceGc, targetGc, avoidSites, baselineRna]);

  const cds = useMemo(() => {
    const body = optimization ? optimization.rna : baselineRna;
    if (!body) return '';
    const withStart = body.startsWith('AUG') ? body : `AUG${body}`;
    return /U(AA|AG|GA)$/.test(withStart) ? withStart : `${withStart}UGA`;
  }, [optimization, baselineRna]);

  const utrPreset = UTR_PRESETS.find((p) => p.id === utrPresetId) ?? UTR_PRESETS[0];

  const construct = useMemo(
    () =>
      assembleConstruct({
        fiveUtr: utrPreset.five,
        cds,
        threeUtr: utrPreset.three,
        polyATail,
        addKozak,
        organism,
      }),
    [utrPreset, cds, polyATail, addKozak, organism],
  );

  const fold = useMemo(() => foldRna(construct.full), [construct.full]);
  const sirna = useMemo(() => (cds.length >= 40 ? scanSirnaCandidates(cds, 6) : []), [cds]);
  const cai = useMemo(() => codonAdaptationIndex(cds, organism), [cds, organism]);

  const markdown = useMemo(
    () =>
      constructToMarkdown({
        name: designName.trim() || 'Untitled RNA construct',
        organism,
        construct,
        fold,
        optimization,
        utrPresetLabel: utrPreset.label,
      }),
    [designName, organism, construct, fold, optimization, utrPreset.label],
  );

  const copy = useCallback(
    (key: string, value: string, label: string) => {
      navigator.clipboard?.writeText(value).catch(() => {});
      setCopiedKey(key);
      onShowToast(`Copied ${label}`);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    },
    [onShowToast],
  );

  const download = (filename: string, body: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([body], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast(`Exported ${filename}`);
  };

  const handleSaveDesign = () => {
    const entry: SavedRnaDesign = {
      id: `rna_${Date.now().toString(36)}`,
      name: designName.trim() || 'Untitled RNA construct',
      organism,
      cds,
      fiveUtrPresetId: utrPresetId,
      polyATail,
      addKozak,
      checksum: construct.checksum,
      lengthNt: construct.lengthNt,
      gc: construct.gc,
      updatedAtMs: Date.now(),
    };
    setDesigns((prev) => [entry, ...prev.filter((d) => d.checksum !== entry.checksum)].slice(0, 40));
    onShowToast(`Saved "${entry.name}" to the local design vault`);
  };

  const riskCount = construct.warnings.filter((w) => w.level !== 'info').length;
  const proteinTooShort = protein.length < 8;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <QuantumHeroHeader
        accent="emerald"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {RNA_ORGANISM_META[organism].shortLabel} Codon Table
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#D6DAE6]">
              {construct.lengthNt} nt · CAI {cai.toFixed(3)} · GC {(gcContent(cds) * 100).toFixed(1)}%
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className={riskCount === 0 ? 'font-mono text-emerald-400' : 'font-mono text-amber-300'}>
              {riskCount === 0 ? 'All checks clear' : `${riskCount} design flag${riskCount === 1 ? '' : 's'}`}
            </span>
          </>
        }
        title="Synthetic RNA Lab"
        subtitle="Design mRNA constructs from protein or nucleotide sequences, inspect secondary folding, and certify verified specs into the Wiki."
        actions={
          <>
            <button
              type="button"
              onClick={handleSaveDesign}
              disabled={proteinTooShort}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#0D0F16]/85 px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:text-white disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Save Design</span>
            </button>
            <button
              type="button"
              disabled={proteinTooShort}
              onClick={() => {
                setOptimized(`opt_${Date.now()}`);
                onShowToast('Codon-optimized against the selected organism');
              }}
              className="wb-orange-cta inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{optimization ? 'Re-optimize Codons' : 'Optimize Codons'}</span>
            </button>
          </>
        }
        footer={
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                ariaLabel="Input type"
                value={inputMode}
                onChange={(v) => setInputMode(v)}
                options={[
                  { value: 'protein' as RnaInputMode, label: 'Protein' },
                  { value: 'rna' as RnaInputMode, label: 'RNA / DNA' },
                ]}
              />
              <select
                value={organism}
                onChange={(e) => setOrganism(e.target.value as RnaOrganismId)}
                aria-label="Target organism for codon usage"
                className="h-[32px] rounded-lg border border-white/[0.1] bg-[#0D0F14]/90 px-2.5 text-xs text-[#D6DAE6] focus:border-[#ff4d00]/60 focus:outline-none"
              >
                {RNA_ORGANISMS.map((o) => (
                  <option key={o} value={o}>
                    {RNA_ORGANISM_META[o].label}
                  </option>
                ))}
              </select>
            </div>
            <span className="hidden font-mono text-[11px] tabular-nums text-[#8E95A6] sm:inline">
              {designs.length} saved · {(molecularWeight(construct.full) / 1000).toFixed(1)} kDa
            </span>
          </>
        }
      />

      <StudioExpandableGuide
        storageKey="wb_guide_ks_rna_v1"
        title="How to use Synthetic RNA Lab"
        subtitle="4-step mRNA engineering, folding & Wiki certification"
        icon={<FlaskConical className="h-3.5 w-3.5" />}
        steps={[
          {
            step: '01',
            title: 'Load Sequence',
            summary: 'Paste a protein or RNA/DNA string — or load the spike example.',
            accentClass: 'text-[#ff6e30]',
            onClick: () => {
              if (inputMode === 'protein') setProteinInput(EXAMPLE_PROTEIN.slice(0, 180));
              else setRnaInput(EXAMPLE_RNA);
              setOptimized(null);
            },
          },
          {
            step: '02',
            title: 'Optimize Codons',
            summary: 'Match organism CAI, balance GC content, and strip restriction motifs.',
            accentClass: 'text-amber-300',
            onClick: () => {
              if (!proteinTooShort) {
                setOptimized(`opt_${Date.now()}`);
                onShowToast('Codon-optimized against the selected organism');
              }
            },
          },
          {
            step: '03',
            title: 'Deep Research',
            summary: 'Launch a grounded literature review seeded with this construct.',
            accentClass: 'text-emerald-400',
            onClick: () =>
              onResearchConstruct(
                `Evaluate translational efficiency, immunogenicity, and secondary-structure stability of mRNA construct "${designName}" (${construct.lengthNt} nt, CAI ${cai.toFixed(3)}, GC ${(gcContent(cds) * 100).toFixed(1)}%) for ${RNA_ORGANISM_META[organism].label}.`,
              ),
          },
          {
            step: '04',
            title: 'Certify to Wiki',
            summary: 'Seal the construct specification through the Tier-1 Lean verification gate.',
            accentClass: 'text-[#C4CCE0]',
            onClick: () => {
              if (!certifying && !proteinTooShort) {
                void onCertifyConstruct(designName.trim() || 'Untitled RNA construct', markdown);
              }
            },
          },
        ]}
      />

      <Panel>
        <div className="space-y-5">
          {/* ---------------- Step 1: the sequence ---------------- */}
          <section>
            <PanelHeader
              step={1}
              title="Start from a sequence"
              description="Paste a protein to reverse-translate, or an RNA/DNA sequence to work on directly. FASTA headers and numbering are stripped."
            />
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  ariaLabel="Input type"
                  value={inputMode}
                  onChange={(v) => setInputMode(v)}
                  options={[
                    { value: 'protein' as RnaInputMode, label: 'Protein' },
                    { value: 'rna' as RnaInputMode, label: 'RNA / DNA' },
                  ]}
                />
                <label className="flex items-center gap-2 text-[11.5px] text-[#9499A8]">
                  <span>Target organism</span>
                  <select
                    value={organism}
                    onChange={(e) => setOrganism(e.target.value as RnaOrganismId)}
                    aria-label="Target organism for codon usage"
                    className="h-[30px] rounded-lg border border-white/[0.1] bg-[#111319] px-2 text-[11.5px] text-[#D6DAE6] focus:border-accent/60 focus:outline-none"
                  >
                    {RNA_ORGANISMS.map((o) => (
                      <option key={o} value={o}>
                        {RNA_ORGANISM_META[o].label}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  size="sm"
                  onClick={() => {
                    if (inputMode === 'protein') setProteinInput(EXAMPLE_PROTEIN.slice(0, 180));
                    else setRnaInput(EXAMPLE_RNA);
                    setOptimized(null);
                  }}
                >
                  Load example
                </Button>
              </div>

              <label className="block space-y-1">
                <span className="font-mono text-[10.5px] text-[#8E94A4]">Design name</span>
                <input
                  type="text"
                  value={designName}
                  onChange={(e) => setDesignName(e.target.value.slice(0, 120))}
                  className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 text-xs text-white focus:border-accent/60 focus:outline-none"
                />
              </label>

              {inputMode === 'protein' ? (
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[#8E94A4]">
                    Protein sequence · one-letter codes
                  </span>
                  <textarea
                    rows={5}
                    spellCheck={false}
                    value={proteinInput}
                    onChange={(e) => {
                      setProteinInput(clampInput(e.target.value, 6000));
                      setOptimized(null);
                    }}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed tracking-wide text-[#E2E5F0] focus:border-accent/60 focus:outline-none"
                  />
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[#8E94A4]">
                    RNA or DNA sequence · T is transcribed to U
                  </span>
                  <textarea
                    rows={5}
                    spellCheck={false}
                    value={rnaInput}
                    onChange={(e) => {
                      setRnaInput(clampInput(e.target.value, 18000));
                      setOptimized(null);
                    }}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed tracking-wide text-[#E2E5F0] focus:border-accent/60 focus:outline-none"
                  />
                </label>
              )}

              {proteinTooShort ? (
                <InlineNotice tone="warning">
                  Enter at least 8 residues (or ~24 nt) before optimizing — shorter inputs will not produce a
                  meaningful fold.
                </InlineNotice>
              ) : (
                <StatRow cols={4}>
                  <Stat label="Protein" value={`${protein.length} aa`} hint={AMINO_SUMMARY(protein)} />
                  <Stat label="Coding sequence" value={`${cds.length} nt`} hint={`${Math.floor(cds.length / 3)} codons`} />
                  <Stat
                    label="CAI"
                    value={cai.toFixed(3)}
                    hint={`vs ${RNA_ORGANISM_META[organism].shortLabel} usage`}
                    tone={cai >= 0.8 ? 'positive' : cai >= 0.65 ? 'neutral' : 'warning'}
                  />
                  <Stat
                    label="GC"
                    value={`${(gcContent(cds) * 100).toFixed(1)}%`}
                    hint={`${(molecularWeight(construct.full) / 1000).toFixed(1)} kDa transcript`}
                  />
                </StatRow>
              )}
            </div>
          </section>

          {/* ---------------- Step 2: optimize ---------------- */}
          <section className="border-t border-white/[0.07] pt-4">
            <PanelHeader
              step={2}
              title="Optimize the codons"
              description="Swaps each codon for the one this organism actually uses, while keeping the protein identical and steering clear of repeats, GC spikes and motifs you list."
              actions={
                <Button
                  variant="primary"
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                  disabled={proteinTooShort}
                  onClick={() => {
                    setOptimized(`opt_${Date.now()}`);
                    onShowToast('Codon-optimized against the selected organism');
                  }}
                >
                  {optimization ? 'Re-optimize' : 'Optimize codons'}
                </Button>
              }
            />

            {optimization && (
              <div className="mt-3 rounded-lg border border-line-strong bg-tint/60 p-3">
                <StatRow cols={4}>
                  <Stat
                    label="CAI"
                    value={`${(optimization.caiBefore ?? 0).toFixed(2)} → ${optimization.cai.toFixed(2)}`}
                    hint="codon adaptation index"
                    tone={optimization.cai > (optimization.caiBefore ?? 0) ? 'positive' : 'neutral'}
                  />
                  <Stat
                    label="GC"
                    value={`${((optimization.gcBefore ?? 0) * 100).toFixed(0)}% → ${(optimization.gc * 100).toFixed(0)}%`}
                    hint={`target ${Math.round(targetGc * 100)}%`}
                  />
                  <Stat label="Codons changed" value={optimization.changedCodons} hint={`of ${optimization.totalCodons}`} />
                  <Stat label="Rare codons removed" value={optimization.rareCodonsRemoved} hint="usage below 0.3" />
                </StatRow>
                {optimization.notes.length > 0 && (
                  <ul className="mt-3 space-y-1 border-t border-white/[0.07] pt-2.5 text-[11.5px] text-[#9499A8]">
                    {optimization.notes.map((n) => (
                      <li key={n}>· {n}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <Disclosure
              className="mt-3"
              title="Optimization rules"
              summary={`${avoidRepeats ? 'repeats off' : 'repeats allowed'} · GC ${Math.round(targetGc * 100)}% · ${avoidSites.length} motif(s)`}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-3">
                  <label className="flex items-start gap-2.5 text-[12.5px] text-[#D6DAE4]">
                    <input
                      type="checkbox"
                      checked={avoidRepeats}
                      onChange={(e) => setAvoidRepeats(e.target.checked)}
                      className="mt-0.5 accent-accent-muted"
                    />
                    <span>
                      Suppress homopolymer runs
                      <span className="block text-[11px] text-[#8E94A4]">
                        Runs of 5+ identical bases cause synthesis slippage.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-[12.5px] text-[#D6DAE4]">
                    <input
                      type="checkbox"
                      checked={balanceGc}
                      onChange={(e) => setBalanceGc(e.target.checked)}
                      className="mt-0.5 accent-accent-muted"
                    />
                    <span>
                      Hold GC near the target
                      <span className="block text-[11px] text-[#8E94A4]">
                        Keeps any 30-nt window within ±22 points of the target.
                      </span>
                    </span>
                  </label>
                </div>
                <div className="space-y-3">
                  <SliderField
                    label="Target GC"
                    ariaLabel="Target GC content"
                    valueLabel={`${Math.round(targetGc * 100)}%`}
                    min={0.3}
                    max={0.7}
                    step={0.01}
                    value={targetGc}
                    onChange={setTargetGc}
                    hint="55–60% suits mammalian expression; lower for bacterial."
                  />
                  <label className="block space-y-1">
                    <span className="font-mono text-[10.5px] text-[#8E94A4]">Motifs to avoid</span>
                    <input
                      type="text"
                      value={avoidSitesRaw}
                      onChange={(e) => setAvoidSitesRaw(e.target.value.slice(0, 240))}
                      placeholder="GAAUUC, GGAUCC"
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 font-mono text-[11.5px] text-white focus:border-accent/60 focus:outline-none"
                    />
                    <span className="block text-[11px] text-[#8E94A4]">
                      Restriction sites or cloning scars, comma separated.
                    </span>
                  </label>
                </div>
              </div>
            </Disclosure>
          </section>

          {/* ---------------- Step 3: assemble ---------------- */}
          <section className="border-t border-white/[0.07] pt-4">
            <PanelHeader
              step={3}
              title="Assemble the construct"
              description="Wraps the coding sequence in untranslated regions and a poly(A) tail, then runs the local design checks."
            />
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1 sm:col-span-2">
                <span className="font-mono text-[10.5px] text-[#8E94A4]">UTR pair</span>
                <select
                  value={utrPresetId}
                  onChange={(e) => setUtrPresetId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs text-white focus:outline-none"
                >
                  {UTR_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span className="block text-[11px] text-[#8E94A4]">{utrPreset.note}</span>
              </label>
              <div className="space-y-2">
                <SliderField
                  label="Poly(A) tail"
                  ariaLabel="Poly-A tail length"
                  valueLabel={`${polyATail} nt`}
                  min={0}
                  max={200}
                  step={10}
                  value={polyATail}
                  onChange={setPolyATail}
                />
                <label className="flex items-center gap-2 text-[12px] text-[#D6DAE4]">
                  <input
                    type="checkbox"
                    checked={addKozak}
                    onChange={(e) => setAddKozak(e.target.checked)}
                    className="accent-accent-muted"
                  />
                  <span>Insert Kozak (GCCACC)</span>
                </label>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              {construct.warnings.map((w) => (
                <InlineNotice
                  key={w.title}
                  tone={w.level === 'risk' ? 'danger' : w.level === 'warn' ? 'warning' : 'neutral'}
                >
                  <span className="font-medium">{w.title}</span>
                  <span className="block text-[11.5px] text-[#9499A8]">{w.detail}</span>
                </InlineNotice>
              ))}
            </div>
          </section>
        </div>
      </Panel>

      {/* ---------------- Fold ---------------- */}
      <Panel>
        <PanelHeader
          icon={<Beaker className="h-4 w-4" />}
          title="Predicted secondary structure"
          description="Each arc is a predicted base pair; the shaded band on the backbone is the coding sequence."
          actions={
            <span className="font-mono text-[11px] text-[#8E94A4] tabular-nums">
              {fold.truncated ? `first ${fold.analyzedLength} nt` : `${fold.analyzedLength} nt`}
            </span>
          }
        />
        <div className="mt-3">
          {fold.analyzedLength === 0 ? (
            <EmptyState compact title="Nothing to fold yet" body="Enter a sequence above." />
          ) : (
            <>
              <FoldArcDiagram
                length={fold.analyzedLength}
                pairs={fold.pairs}
                cdsStart={construct.cdsStart}
                cdsEnd={construct.cdsEnd}
              />
              <StatRow cols={4}>
                <Stat
                  label="Stacking estimate"
                  value={`${fold.estimatedDg} kcal/mol`}
                  hint="lower folds tighter"
                  tone={fold.estimatedDg < -120 ? 'warning' : 'neutral'}
                />
                <Stat label="Paired bases" value={`${(fold.pairedFraction * 100).toFixed(1)}%`} hint="of the folded window" />
                <Stat label="Hairpins" value={fold.hairpins.length} hint="stem-loops resolved" />
                <Stat label="Checksum" value={construct.checksum.slice(0, 8)} hint="deterministic design hash" />
              </StatRow>
            </>
          )}
        </div>

        <Disclosure className="mt-3" title="Hairpins" summary={`${fold.hairpins.length} found`}>
          {fold.hairpins.length === 0 ? (
            <p className="text-[12px] text-[#8E94A4]">No stem-loops resolved in this window.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[11.5px] tabular-nums">
                <thead className="text-[#7E8494]">
                  <tr>
                    <th className="py-1 pr-4 font-normal">#</th>
                    <th className="py-1 pr-4 font-normal">Span</th>
                    <th className="py-1 pr-4 font-normal">Stem</th>
                    <th className="py-1 pr-4 font-normal">Loop</th>
                    <th className="py-1 font-normal">ΔG est.</th>
                  </tr>
                </thead>
                <tbody className="text-[#C8CDD8]">
                  {fold.hairpins.map((h, i) => (
                    <tr key={`${h.start}_${h.end}`} className="border-t border-white/[0.06]">
                      <td className="py-1 pr-4">H{i + 1}</td>
                      <td className="py-1 pr-4">
                        {h.start}–{h.end}
                      </td>
                      <td className="py-1 pr-4">{h.stemLength} bp</td>
                      <td className="py-1 pr-4">{h.loopLength} nt</td>
                      <td className="py-1">{h.dg}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Disclosure>

        <Disclosure title="Dot-bracket notation" summary={`${fold.analyzedLength} nt`}>
          <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-[#C8CDD8]">
            {fold.dotBracket || '—'}
          </pre>
          <p className="mt-2 text-[11.5px] leading-relaxed text-[#8E94A4]">
            Nussinov maximum-pairing fold with nearest-neighbour stacking energies. It is a fast local
            estimate for ranking designs, not a substitute for a full minimum-free-energy fold.
          </p>
        </Disclosure>

        <Disclosure title="Knockdown candidates" summary={`${sirna.length} 19-mers scored`}>
          {sirna.length === 0 ? (
            <p className="text-[12px] text-[#8E94A4]">The coding sequence needs at least 40 nt to scan.</p>
          ) : (
            <div className="space-y-1.5">
              {sirna.map((c) => (
                <div
                  key={c.position}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2"
                >
                  <div className="min-w-0 font-mono text-[11.5px]">
                    <div className="text-[#D6DAE4]">{c.guide}</div>
                    <div className="text-[10.5px] text-[#7E8494]">
                      pos {c.position} · GC {Math.round(c.gc * 100)}%
                      {c.reasons.length > 0 ? ` · ${c.reasons[0]}` : ''}
                    </div>
                  </div>
                  <StatusPill tone={c.score >= 75 ? 'positive' : c.score >= 60 ? 'neutral' : 'warning'}>
                    {c.score}
                  </StatusPill>
                </div>
              ))}
            </div>
          )}
        </Disclosure>
      </Panel>

      {/* ---------------- Hand-off ---------------- */}
      <Panel>
        <PanelHeader
          title="Take it further"
          description="The same design report feeds Deep Research, the Verified Wiki and the shared Studio Chat."
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            icon={<Compass className="h-3.5 w-3.5" />}
            onClick={() =>
              onResearchConstruct(
                `Review this synthetic mRNA construct for ${RNA_ORGANISM_META[organism].label}: "${designName}" (${construct.lengthNt} nt, GC ${(construct.gc * 100).toFixed(1)}%, CAI ${cai.toFixed(2)}, stacking estimate ${fold.estimatedDg} kcal/mol). Cover expression risk, UTR choice, structural liabilities near the start codon, manufacturability, and published benchmarks for comparable designs.`,
              )
            }
          >
            Research this construct
          </Button>
          <Button
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            busy={certifying}
            onClick={() => void onCertifyConstruct(designName.trim() || 'RNA construct', markdown)}
          >
            Certify to Verified Wiki
          </Button>
          <Button
            icon={<MessageSquare className="h-3.5 w-3.5" />}
            onClick={() => onDiscussConstruct(designName.trim() || 'RNA construct', markdown)}
          >
            Discuss in Chat
          </Button>
          <Button icon={<Save className="h-3.5 w-3.5" />} onClick={handleSaveDesign}>
            Save design
          </Button>
          <Button
            icon={copiedKey === 'fasta' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            onClick={() => copy('fasta', toFasta(designName, construct.full), 'FASTA')}
          >
            Copy FASTA
          </Button>
          <Button
            icon={<Download className="h-3.5 w-3.5" />}
            onClick={() =>
              download(
                `${(designName || 'construct').replace(/\s+/g, '_').slice(0, 48)}.md`,
                markdown,
                'text/markdown;charset=utf-8',
              )
            }
          >
            Export report
          </Button>
        </div>

        <Disclosure className="mt-3" title="Assembled sequence" summary={`${construct.lengthNt} nt`}>
          <pre className="max-h-[260px] overflow-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3 font-mono text-[11px] leading-relaxed text-[#C8CDD8]">
            {toFasta(designName || 'construct', construct.full)}
          </pre>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => copy('dna', toFasta(designName, construct.full, true), 'DNA template FASTA')}
            >
              Copy DNA template
            </Button>
            <Button size="sm" onClick={() => copy('cds', cds, 'coding sequence')}>
              Copy CDS only
            </Button>
          </div>
        </Disclosure>

        <Disclosure title="Saved designs" summary={`${designs.length} in local vault`}>
          {designs.length === 0 ? (
            <p className="text-[12px] text-[#8E94A4]">Nothing saved yet. Use “Save design” to keep one here.</p>
          ) : (
            <div className="space-y-1.5">
              {designs.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDesignName(d.name);
                      setInputMode('rna');
                      setRnaInput(d.cds);
                      setOrganism(d.organism);
                      setUtrPresetId(d.fiveUtrPresetId);
                      setPolyATail(d.polyATail);
                      setAddKozak(d.addKozak);
                      setOptimized(null);
                      onShowToast(`Loaded "${d.name}"`);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-[12.5px] font-medium text-[#E8E9EF]">{d.name}</div>
                    <div className="font-mono text-[10.5px] text-[#7E8494] tabular-nums">
                      {RNA_ORGANISM_META[d.organism].shortLabel} · {d.lengthNt} nt · GC{' '}
                      {(d.gc * 100).toFixed(0)}% · {d.checksum.slice(0, 8)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDesigns((prev) => prev.filter((x) => x.id !== d.id))}
                    className="flex h-7 w-7 items-center justify-center rounded text-[#6F7484] hover:bg-white/[0.06] hover:text-rose-400"
                    aria-label={`Delete ${d.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Disclosure>

        <p className="mt-3 border-t border-white/[0.07] pt-3 text-[11.5px] leading-relaxed text-[#8E94A4]">
          Computational design only. Anything taken to the bench needs institutional biosafety review,
          licensed reagents and independent sequence verification.
        </p>
      </Panel>
    </div>
  );
};

function AMINO_SUMMARY(protein: string): string {
  if (!protein) return '—';
  const hydrophobic = protein.split('').filter((c) => 'AVLIMFWYC'.includes(c)).length;
  return `${Math.round((hydrophobic / protein.length) * 100)}% hydrophobic`;
}
