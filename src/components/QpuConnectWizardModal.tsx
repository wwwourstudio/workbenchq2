import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Globe,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import {
  ConnectedQpuNode,
  GateEnvelope,
  ModalityKind,
  NavTab,
  QpuConnectionProfile,
  QpuProviderId,
  QuantumSolverResult,
  WgpuAdapterDiagnostics,
  WgpuTransportMode,
} from '../types/workbench';
import { ENVELOPE_PRESETS } from '../engine/leanSpecs';
import { QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import { spotAllInPer1kCents, systemIdForBackend, totalAvailable } from '../engine/qpuMarket';
import { useQpuMarket } from '../store/qpuMarketStore';
import {
  computeThermalCompensationEffect,
  DEFAULT_IBM_THERMAL_COMPENSATION,
  IbmCalibrationPanel,
  type IbmThermalCompensation,
} from './IbmCalibrationPanel';
import { QpuVendorLogo } from './QpuVendorBrand';
import { buildApiHeaders } from '../lib/authHeaders';

interface QpuConnectWizardModalProps {
  open: boolean;
  onClose: () => void;
  diagnostics: WgpuAdapterDiagnostics | null;
  onProbeWgpu: () => Promise<WgpuAdapterDiagnostics>;
  envelope: GateEnvelope;
  onUpdateEnvelope: (patch: Partial<GateEnvelope>) => void;
  tileCount: number;
  solverResult: QuantumSolverResult;
  modality: ModalityKind;
  onChangeModality: (m: ModalityKind) => void;
  connection: QpuConnectionProfile;
  connectedCount: number;
  fleetNodes?: ConnectedQpuNode[];
  onNavigateTab?: (tab: NavTab) => void;
  onCompleteHandshake: (next: {
    providerId: QpuProviderId;
    providerName: string;
    backendId: string;
    modality: ModalityKind;
    transportMode: WgpuTransportMode;
    endpointUrl: string;
    hasToken: boolean;
    qubitCapacity: number;
    t1Us?: number;
    gateErr2Q?: number;
  }) => Promise<QpuConnectionProfile>;
  onDisconnect: () => void;
}

type ProviderCategory = 'all' | 'superconducting' | 'trapped_ion' | 'atom_photonic' | 'gateway_local';

interface QpuNodePreset {
  backendId: string;
  label: string;
  architecture: string;
  qubitCapacity: number;
  calibrationNote: string;
  nativeGates: string;
  t1Us: number;
  gateErr2Q: number;
  endpointUrl?: string;
}

interface ProviderOption {
  id: QpuProviderId;
  name: string;
  hardwareLabel: string;
  defaultBackendId: string;
  modality: ModalityKind;
  category: Exclude<ProviderCategory, 'all'>;
  qubitCapacity: number;
  endpointUrl: string;
  calibrationNote: string;
  nodeProfiles?: QpuNodePreset[];
}

const PROVIDER_OPTIONS: ProviderOption[] = [
  {
    id: 'google_quantum',
    name: 'Google Quantum AI',
    hardwareLabel: 'Willow 105Q · Willow 72Q · Sycamore 70Q/53Q',
    defaultBackendId: 'google_willow_105q',
    modality: 'superconducting_50q',
    category: 'superconducting',
    qubitCapacity: 105,
    endpointUrl: 'https://quantumai.google/',
    calibrationNote: 'T1 ~68–98µs · 2Q err 0.26–0.62%',
    nodeProfiles: [
      {
        backendId: 'google_willow_105q',
        label: 'Willow · 105Q Flagship',
        architecture: '105Q 2D Surface-Code (d=7)',
        qubitCapacity: 105,
        calibrationNote: 'T1 ~98µs · 2Q 0.28% · 1.1µs cycle',
        nativeGates: 'CZ, iSWAP-like, PhasedXZ',
        t1Us: 98,
        gateErr2Q: 0.0028,
      },
      {
        backendId: 'google_willow_72q',
        label: 'Willow · 72Q QEC d=5',
        architecture: '72Q Real-Time Surface-Code',
        qubitCapacity: 72,
        calibrationNote: 'T1 ~89µs · 2Q 0.26%',
        nativeGates: 'CZ, iSWAP-like, PhasedXZ',
        t1Us: 89,
        gateErr2Q: 0.0026,
      },
      {
        backendId: 'google_sycamore_70q',
        label: 'Sycamore · 70Q Gen-2',
        architecture: '70Q Tunable Coupler Grid',
        qubitCapacity: 70,
        calibrationNote: 'T1 ~26µs · 2Q 0.48%',
        nativeGates: 'Sycamore, SQRT_ISWAP, PhasedXZ',
        t1Us: 26,
        gateErr2Q: 0.0048,
      },
      {
        backendId: 'google_sycamore_53q',
        label: 'Sycamore · 53Q Weber/Rainbow',
        architecture: '53Q 2D Transmon Grid',
        qubitCapacity: 53,
        calibrationNote: 'T1 ~20µs · 2Q 0.62%',
        nativeGates: 'Sycamore, SQRT_ISWAP, PhasedXZ',
        t1Us: 20,
        gateErr2Q: 0.0062,
      },
      {
        backendId: 'google_bristlecone_72q',
        label: 'Bristlecone · 72Q Research',
        architecture: '72Q 9×8 Square Lattice',
        qubitCapacity: 72,
        calibrationNote: 'T1 ~18µs · 2Q 0.85%',
        nativeGates: 'CZ, PhasedXZ',
        t1Us: 18,
        gateErr2Q: 0.0085,
      },
    ],
  },
  {
    id: 'ibm',
    name: 'IBM Quantum',
    hardwareLabel: 'Heron r2 · Heron r1 · Eagle r3',
    defaultBackendId: 'ibm_torino',
    modality: 'superconducting_50q',
    category: 'superconducting',
    qubitCapacity: 133,
    endpointUrl: 'https://quantum.ibm.com/',
    calibrationNote: 'T1 ~175–228µs · 2Q err 0.25–0.74%',
    nodeProfiles: [
      {
        backendId: 'ibm_torino',
        label: 'Heron r1 · Torino',
        architecture: '133Q Heavy-Hex',
        qubitCapacity: 133,
        calibrationNote: 'T1 ~185µs · 2Q 0.38%',
        nativeGates: 'CZ, RX, RZ, SX, X',
        t1Us: 185,
        gateErr2Q: 0.0038,
      },
      {
        backendId: 'ibm_fez',
        label: 'Heron r2 · Fez',
        architecture: '156Q Heavy-Hex',
        qubitCapacity: 156,
        calibrationNote: 'T1 ~175µs · 2Q 0.28%',
        nativeGates: 'CZ, RX, RZ, RZZ, SX',
        t1Us: 175,
        gateErr2Q: 0.0028,
      },
      {
        backendId: 'ibm_marrakesh',
        label: 'Heron r2 · Marrakesh',
        architecture: '156Q Low-Error',
        qubitCapacity: 156,
        calibrationNote: 'T1 ~195µs · 2Q 0.25%',
        nativeGates: 'CZ, RX, RZ, RZZ, SX',
        t1Us: 195,
        gateErr2Q: 0.0025,
      },
      {
        backendId: 'ibm_brisbane',
        label: 'Eagle r3 · Brisbane',
        architecture: '127Q Fixed Coupler',
        qubitCapacity: 127,
        calibrationNote: 'T1 ~228µs · 2Q 0.74%',
        nativeGates: 'ECR, RZ, SX, X',
        t1Us: 228,
        gateErr2Q: 0.0074,
      },
    ],
  },
  {
    id: 'quantinuum',
    name: 'Quantinuum',
    hardwareLabel: 'System Model H2-1 All-to-All',
    defaultBackendId: 'quantinuum_h2_1',
    modality: 'trapped_ion_32q',
    category: 'trapped_ion',
    qubitCapacity: 56,
    endpointUrl: 'https://www.quantinuum.com/',
    calibrationNote: 'T1 ~2000µs · 2Q err 0.14%',
  },
  {
    id: 'ionq',
    name: 'IonQ Cloud',
    hardwareLabel: 'Forte / Aria Full Connectivity',
    defaultBackendId: 'ionq.qpu.forte-1',
    modality: 'trapped_ion_32q',
    category: 'trapped_ion',
    qubitCapacity: 36,
    endpointUrl: 'https://api.ionq.co/v0.3/jobs',
    calibrationNote: 'T1 ~1200µs · 2Q err 0.21%',
  },
  {
    id: 'quera',
    name: 'QuEra Computing',
    hardwareLabel: 'Aquila Neutral Atom Array',
    defaultBackendId: 'quera.aquila',
    modality: 'neutral_atom_64q',
    category: 'atom_photonic',
    qubitCapacity: 256,
    endpointUrl: 'https://api.quera.com/v1/tasks',
    calibrationNote: 'T1 ~420µs · Analog Rydberg',
  },
  {
    id: 'rigetti',
    name: 'Rigetti QCS',
    hardwareLabel: 'Ankaa-3 · Cepheus-1 · Novera',
    defaultBackendId: 'ankaa-3',
    modality: 'superconducting_50q',
    category: 'superconducting',
    qubitCapacity: 84,
    endpointUrl: 'https://qcs.rigetti.com/',
    calibrationNote: 'T1 ~32–45µs · 2Q err 0.50–0.60%',
    nodeProfiles: [
      {
        backendId: 'ankaa-3',
        label: 'Ankaa-3',
        architecture: 'Square-Lattice Tunable',
        qubitCapacity: 84,
        calibrationNote: 'T1 ~32µs · 2Q 0.55%',
        nativeGates: 'RX, RZ, ISWAP, CZ',
        t1Us: 32,
        gateErr2Q: 0.0055,
      },
      {
        backendId: 'cepheus-1-36q',
        label: 'Cepheus-1-36Q',
        architecture: '4×9Q Multi-Chip',
        qubitCapacity: 36,
        calibrationNote: 'T1 ~45µs · 2Q 0.50%',
        nativeGates: 'RX, RZ, ISWAP, XY',
        t1Us: 45,
        gateErr2Q: 0.005,
      },
      {
        backendId: 'ankaa-9q-3',
        label: 'Ankaa-9Q / Novera',
        architecture: '3×3 On-Prem Node',
        qubitCapacity: 9,
        calibrationNote: 'T1 ~38µs · 2Q 0.60%',
        nativeGates: 'RX, RZ, ISWAP, Quil-T',
        t1Us: 38,
        gateErr2Q: 0.006,
      },
      {
        backendId: 'rigetti_qcs_qvm_20q',
        label: 'QCS Quil-QVM',
        architecture: 'Calibrated Virtual',
        qubitCapacity: 20,
        calibrationNote: 'Ankaa-3 Noise Profile',
        nativeGates: 'Quil 2.0 / pyQuil',
        t1Us: 32,
        gateErr2Q: 0.0055,
      },
    ],
  },
  {
    id: 'iqm',
    name: 'IQM Resonance',
    hardwareLabel: 'Emerald 54Q Square-Lattice',
    defaultBackendId: 'iqm_emerald_54q',
    modality: 'superconducting_50q',
    category: 'superconducting',
    qubitCapacity: 54,
    endpointUrl: 'https://resonance.meetiqm.com/',
    calibrationNote: 'T1 ~75µs · 2Q err 0.41%',
  },
  {
    id: 'pasqal',
    name: 'Pasqal Cloud',
    hardwareLabel: 'Fresnel 100Q Optical Tweezers',
    defaultBackendId: 'pasqal_fresnel_100q',
    modality: 'neutral_atom_64q',
    category: 'atom_photonic',
    qubitCapacity: 100,
    endpointUrl: 'https://www.pasqal.com/',
    calibrationNote: 'T1 ~480µs · 2D Neutral Atom',
  },
  {
    id: 'xanadu',
    name: 'Xanadu Cloud',
    hardwareLabel: 'Borealis 216-Mode Photonic',
    defaultBackendId: 'xanadu_borealis_216q',
    modality: 'neutral_atom_64q',
    category: 'atom_photonic',
    qubitCapacity: 216,
    endpointUrl: 'https://www.xanadu.ai/',
    calibrationNote: 'Room-Temp Photonic',
  },
  {
    id: 'dwave',
    name: 'D-Wave Leap',
    hardwareLabel: 'Advantage2 QUBO / Annealing',
    defaultBackendId: 'dwave_advantage2_4400q',
    modality: 'superconducting_50q',
    category: 'gateway_local',
    qubitCapacity: 4400,
    endpointUrl: 'https://cloud.dwavesys.com/',
    calibrationNote: 'Zephyr 20-Way Solver',
  },
  {
    id: 'aws_braket',
    name: 'Amazon Braket',
    hardwareLabel: 'Managed Multi-QPU Router',
    defaultBackendId: 'braket_iqm_garnet',
    modality: 'superconducting_50q',
    category: 'gateway_local',
    qubitCapacity: 20,
    endpointUrl: 'https://aws.amazon.com/braket/',
    calibrationNote: 'IQM · IonQ · QuEra · Rigetti',
  },
  {
    id: 'local_wgpu',
    name: 'Custom / Local Rig',
    hardwareLabel: 'Local wgpu-rs Cryostat Bridge',
    defaultBackendId: 'local_qpu_0',
    modality: 'superconducting_50q',
    category: 'gateway_local',
    qubitCapacity: 50,
    endpointUrl: 'http://127.0.0.1:8765/qasm',
    calibrationNote: 'Direct Loopback Daemon',
  },
];

const PROVIDER_CATEGORIES: Array<{ id: ProviderCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'superconducting', label: 'Superconducting' },
  { id: 'trapped_ion', label: 'Ion Trap' },
  { id: 'atom_photonic', label: 'Atom & Photonic' },
  { id: 'gateway_local', label: 'Local & Gateway' },
];

const STEPS = [
  { id: 1, title: 'GPU Check' },
  { id: 2, title: 'Select QPU' },
  { id: 3, title: 'Sync Limits' },
  { id: 4, title: 'Verify & Link' },
] as const;

export const QpuConnectWizardModal: React.FC<QpuConnectWizardModalProps> = ({
  open,
  onClose,
  diagnostics,
  onProbeWgpu,
  envelope,
  onUpdateEnvelope,
  tileCount,
  solverResult,
  onChangeModality,
  connection,
  connectedCount,
  fleetNodes = [],
  onNavigateTab,
  onCompleteHandshake,
  onDisconnect,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [probingWgpu, setProbingWgpu] = useState(false);

  const [providerCategory, setProviderCategory] = useState<ProviderCategory>('all');
  const [providerId, setProviderId] = useState<QpuProviderId>(connection.providerId);
  const [backendId, setBackendId] = useState(connection.backendId);
  const { market: qpuMarket } = useQpuMarket();
  const [transportMode, setTransportMode] = useState<WgpuTransportMode>(connection.transportMode);
  const [endpointUrl, setEndpointUrl] = useState(connection.endpointUrl);
  const [apiToken, setApiToken] = useState('');
  const [customT1Us, setCustomT1Us] = useState<number | null>(null);
  const [customGateErrPct, setCustomGateErrPct] = useState<number | null>(null);
  const [ibmResilienceLevel, setIbmResilienceLevel] = useState<0 | 1 | 2>(1);
  const [ibmDynamicalDecoupling, setIbmDynamicalDecoupling] = useState(true);
  const [ibmThermalComp, setIbmThermalComp] = useState<IbmThermalCompensation>(
    DEFAULT_IBM_THERMAL_COMPENSATION,
  );
  const [showAdvancedCal, setShowAdvancedCal] = useState(false);
  const [showBridgeCode, setShowBridgeCode] = useState(false);

  const [endpointProbe, setEndpointProbe] = useState<{
    checked: boolean;
    reachable: boolean;
    detail: string;
    latencyMs?: number;
    status?: number;
    endpoint?: string;
    label?: string;
  } | null>(null);
  const [probingEndpoint, setProbingEndpoint] = useState(false);
  const [wgpuProbeSettled, setWgpuProbeSettled] = useState(false);
  const [endpointProbeSettled, setEndpointProbeSettled] = useState(false);
  const [handshakeSettled, setHandshakeSettled] = useState(false);

  const [connecting, setConnecting] = useState(false);
  const [handshakeDone, setHandshakeDone] = useState<QpuConnectionProfile | null>(null);
  const [bridgeTab, setBridgeTab] = useState<'rust' | 'python'>('rust');
  const [copiedCode, setCopiedCode] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onProbeWgpuRef = useRef(onProbeWgpu);
  onProbeWgpuRef.current = onProbeWgpu;
  const hasDiagnosticsRef = useRef(Boolean(diagnostics));
  hasDiagnosticsRef.current = Boolean(diagnostics);
  const settleTimersRef = useRef<{ wgpu?: number; endpoint?: number; handshake?: number }>({});

  const triggerWgpuSettle = () => {
    window.clearTimeout(settleTimersRef.current.wgpu);
    setWgpuProbeSettled(true);
    settleTimersRef.current.wgpu = window.setTimeout(() => setWgpuProbeSettled(false), 850);
  };

  const triggerEndpointSettle = () => {
    window.clearTimeout(settleTimersRef.current.endpoint);
    setEndpointProbeSettled(true);
    settleTimersRef.current.endpoint = window.setTimeout(() => setEndpointProbeSettled(false), 850);
  };

  const triggerHandshakeSettle = () => {
    window.clearTimeout(settleTimersRef.current.handshake);
    setHandshakeSettled(true);
    settleTimersRef.current.handshake = window.setTimeout(() => setHandshakeSettled(false), 850);
  };

  useEffect(() => {
    return () => {
      window.clearTimeout(settleTimersRef.current.wgpu);
      window.clearTimeout(settleTimersRef.current.endpoint);
      window.clearTimeout(settleTimersRef.current.handshake);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setHandshakeDone(null);
    setEndpointProbe(null);
    setWgpuProbeSettled(false);
    setEndpointProbeSettled(false);
    setHandshakeSettled(false);
    setShowAdvancedCal(false);
    setShowBridgeCode(false);
    if (!hasDiagnosticsRef.current) {
      setProbingWgpu(true);
      void onProbeWgpuRef.current().finally(() => {
        setProbingWgpu(false);
        triggerWgpuSettle();
      });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const activeProvider = useMemo(
    () => PROVIDER_OPTIONS.find((p) => p.id === providerId) ?? PROVIDER_OPTIONS[0],
    [providerId],
  );

  const activeNodeProfile = useMemo(() => {
    if (!activeProvider.nodeProfiles?.length) return null;
    const normalized = backendId.trim().toLowerCase();
    return (
      activeProvider.nodeProfiles.find((n) => n.backendId.toLowerCase() === normalized) ??
      activeProvider.nodeProfiles[0]
    );
  }, [activeProvider, backendId]);

  const activeQubitCapacity = activeNodeProfile?.qubitCapacity ?? activeProvider.qubitCapacity;
  const effectiveT1Us = customT1Us ?? activeNodeProfile?.t1Us ?? 185;
  const effectiveGateErrPct =
    customGateErrPct ?? Number(((activeNodeProfile?.gateErr2Q ?? 0.0038) * 100).toFixed(2));
  const ibmThermalEffect = useMemo(
    () =>
      activeProvider.id === 'ibm'
        ? computeThermalCompensationEffect(
            effectiveT1Us,
            effectiveGateErrPct,
            ibmThermalComp,
            ibmResilienceLevel,
            ibmDynamicalDecoupling,
          )
        : null,
    [
      activeProvider.id,
      effectiveT1Us,
      effectiveGateErrPct,
      ibmThermalComp,
      ibmResilienceLevel,
      ibmDynamicalDecoupling,
    ],
  );
  const finalT1Us = ibmThermalEffect ? ibmThermalEffect.compensatedT1Us : effectiveT1Us;
  const finalGateErrPct = ibmThermalEffect
    ? ibmThermalEffect.compensatedGateErrPct
    : effectiveGateErrPct;
  const hasCustomCalibration = customT1Us !== null || customGateErrPct !== null;

  const activeCatalogSysId = useMemo(
    () => systemIdForBackend(backendId || activeProvider.defaultBackendId, activeProvider.id),
    [activeProvider.defaultBackendId, activeProvider.id, backendId],
  );
  const activeHeldShots = activeCatalogSysId ? totalAvailable(qpuMarket, activeCatalogSysId) : 0;
  const activeSpotUsdPer1k = useMemo(() => {
    if (!activeCatalogSysId) return null;
    const cat = QPU_SYSTEM_BY_ID[activeCatalogSysId];
    return cat ? spotAllInPer1kCents(cat) / 100 : null;
  }, [activeCatalogSysId]);

  const visibleProviders = useMemo(
    () =>
      providerCategory === 'all'
        ? PROVIDER_OPTIONS
        : PROVIDER_OPTIONS.filter((p) => p.category === providerCategory),
    [providerCategory],
  );

  const handleSelectProvider = (opt: ProviderOption) => {
    const firstNode = opt.nodeProfiles?.[0];
    setProviderId(opt.id);
    setBackendId(firstNode?.backendId ?? opt.defaultBackendId);
    setEndpointUrl(firstNode?.endpointUrl ?? opt.endpointUrl);
    setTransportMode(opt.id === 'local_wgpu' ? 'native_wgpu_daemon' : 'browser_webgpu');
    setCustomT1Us(null);
    setCustomGateErrPct(null);
    setIbmThermalComp(DEFAULT_IBM_THERMAL_COMPENSATION);
    onChangeModality(opt.modality);
    setEndpointProbe(null);
    setEndpointProbeSettled(false);
    setHandshakeDone(null);
  };

  const handleSelectNodeProfile = (node: QpuNodePreset) => {
    setBackendId(node.backendId);
    setCustomT1Us(null);
    setCustomGateErrPct(null);
    setIbmThermalComp(DEFAULT_IBM_THERMAL_COMPENSATION);
    if (node.endpointUrl) {
      setEndpointUrl(node.endpointUrl);
    }
    setEndpointProbe(null);
    setEndpointProbeSettled(false);
    setHandshakeDone(null);
  };

  const handleRunWgpuProbe = async () => {
    setWgpuProbeSettled(false);
    setProbingWgpu(true);
    try {
      await onProbeWgpu();
    } finally {
      setProbingWgpu(false);
      triggerWgpuSettle();
    }
  };

  const handleCheckEndpoint = async () => {
    setEndpointProbeSettled(false);
    setProbingEndpoint(true);
    try {
      if (providerId === 'local_wgpu') {
        const parsed = new URL(endpointUrl.trim());
        const isAllowedProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
        const isLoopbackHost =
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname === '[::1]';
        if (!isAllowedProtocol || !isLoopbackHost) {
          setEndpointProbe({
            checked: true,
            reachable: false,
            detail:
              'Local bridge probe only permits loopback http(s):// addresses (127.0.0.1, localhost, or [::1]).',
            endpoint: endpointUrl.trim(),
            label: activeProvider.name,
          });
          return;
        }
        const t0 = performance.now();
        try {
          const resp = await fetch(parsed.toString(), {
            method: 'GET',
            credentials: 'omit',
            redirect: 'error',
            signal: AbortSignal.timeout(2500),
          });
          const ms = Math.max(1, Math.round(performance.now() - t0));
          setEndpointProbe({
            checked: true,
            reachable: true,
            latencyMs: ms,
            status: resp.status,
            endpoint: parsed.toString(),
            label: activeProvider.name,
            detail: `Local bridge responded HTTP ${resp.status} in ${ms} ms`,
          });
        } catch {
          const ms = Math.max(1, Math.round(performance.now() - t0));
          setEndpointProbe({
            checked: true,
            reachable: false,
            latencyMs: ms,
            status: 0,
            endpoint: parsed.toString(),
            label: activeProvider.name,
            detail:
              'No local daemon listening on this address. Start wgpu-rs bridge in Step 4 or continue in emulation mode.',
          });
        }
      } else {
        const headers = await buildApiHeaders();
        const resp = await fetch('/api/qpu/probe', {
          method: 'POST',
          headers,
          body: JSON.stringify({ providerId }),
        });
        const data = (await resp.json()) as {
          reachable?: boolean;
          status?: number;
          latencyMs?: number;
          label?: string;
          endpoint?: string;
        };
        setEndpointProbe({
          checked: true,
          reachable: Boolean(data.reachable),
          latencyMs: data.latencyMs,
          status: data.status,
          endpoint: data.endpoint ?? endpointUrl,
          label: data.label ?? activeProvider.name,
          detail: data.reachable
            ? `${data.label ?? activeProvider.name} reachable (HTTP ${data.status}, ${data.latencyMs} ms)`
            : `${activeProvider.name} probe timed out — verify network or run via local bridge.`,
        });
      }
    } catch {
      setEndpointProbe({
        checked: true,
        reachable: false,
        endpoint: endpointUrl,
        label: activeProvider.name,
        detail: 'Enter a valid http:// or https:// endpoint URL.',
      });
    } finally {
      setProbingEndpoint(false);
      triggerEndpointSettle();
    }
  };

  const handleFinishHandshake = async () => {
    setHandshakeSettled(false);
    setConnecting(true);
    try {
      const updated = await onCompleteHandshake({
        providerId: activeProvider.id,
        providerName: activeNodeProfile
          ? `${activeProvider.name} (${activeNodeProfile.label})`
          : activeProvider.name,
        backendId: backendId.trim() || activeProvider.defaultBackendId,
        modality: activeProvider.modality,
        transportMode,
        endpointUrl: endpointUrl.trim() || activeProvider.endpointUrl,
        hasToken: apiToken.trim().length > 0,
        qubitCapacity: activeQubitCapacity,
        t1Us: activeNodeProfile || hasCustomCalibration ? finalT1Us : undefined,
        gateErr2Q:
          activeNodeProfile || hasCustomCalibration
            ? Number((finalGateErrPct / 100).toFixed(5))
            : undefined,
      });
      setHandshakeDone(updated);
      triggerHandshakeSettle();
    } finally {
      setConnecting(false);
    }
  };

  const rustBridgeSnippet = useMemo(() => {
    if (activeProvider.id === 'ibm') {
      return `// WorkBenchQ wgpu-rs -> IBM Quantum Runtime (${backendId || 'ibm_torino'}) Sampler V2
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, bytemuck::Pod, bytemuck::Zeroable)]
struct LeapUniforms {
    eps_q15: i32,          // ${envelope.epsQ15}
    max_delta_q15: i32,    // ${envelope.maxDeltaQ15}
    max_resync_ticks: u32, // ${envelope.maxResyncTicks}
    tile_count: u32,       // ${tileCount}
}

pub async fn run_ibm_runtime_bridge(api_token: &str, qasm3: &str) {
    let instance = wgpu::Instance::default();
    let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.unwrap();
    let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor::default(), None).await.unwrap();
    // Target: ${backendId || 'ibm_torino'} (${activeQubitCapacity}Q · T1 ${finalT1Us}us · 2Q ${finalGateErrPct.toFixed(2)}%)
    // Resilience: level=${ibmResilienceLevel}, dd=${ibmDynamicalDecoupling}
    println!("Ready for ${backendId || 'ibm_torino'} ({} bytes)", qasm3.len());
    let _ = (device, queue, api_token);
}`;
    }
    if (activeProvider.id === 'rigetti') {
      return `// WorkBenchQ wgpu-rs -> Rigetti QCS (${backendId || 'ankaa-3'}) Quil 2.0
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, bytemuck::Pod, bytemuck::Zeroable)]
struct LeapUniforms {
    eps_q15: i32,          // ${envelope.epsQ15}
    max_delta_q15: i32,    // ${envelope.maxDeltaQ15}
    max_resync_ticks: u32, // ${envelope.maxResyncTicks}
    tile_count: u32,       // ${tileCount}
}

pub async fn run_rigetti_qcs_bridge(qpu_node: &str, quil_program: &str) {
    let instance = wgpu::Instance::default();
    let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.unwrap();
    let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor::default(), None).await.unwrap();
    println!("QCS bridge ready for {} ({} bytes Quil)", qpu_node, quil_program.len());
    let _ = (device, queue);
}`;
    }
    return `// WorkBenchQ wgpu-rs -> ${activeProvider.name} (${backendId}) Bridge
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, bytemuck::Pod, bytemuck::Zeroable)]
struct LeapUniforms {
    eps_q15: i32,          // ${envelope.epsQ15}
    max_delta_q15: i32,    // ${envelope.maxDeltaQ15}
    max_resync_ticks: u32, // ${envelope.maxResyncTicks}
    tile_count: u32,       // ${tileCount}
}

pub async fn run_wgpu_qpu_bridge(endpoint: &str, token: &str) {
    let instance = wgpu::Instance::default();
    let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.unwrap();
    let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor::default(), None).await.unwrap();
    println!("Bridge ready for ${backendId} on {}", endpoint);
    let _ = (device, queue, token);
}`;
  }, [
    activeProvider.id,
    activeProvider.name,
    activeQubitCapacity,
    backendId,
    envelope,
    finalGateErrPct,
    finalT1Us,
    ibmDynamicalDecoupling,
    ibmResilienceLevel,
    tileCount,
  ]);

  const pythonBridgeSnippet = useMemo(() => {
    if (activeProvider.id === 'ibm') {
      return `# WorkBenchQ WebGPU -> IBM Quantum Runtime (${backendId || 'ibm_torino'})
from qiskit import qasm3
from qiskit_ibm_runtime import QiskitRuntimeService, SamplerV2

WORKBENCH_IBM_CALIBRATION = {
    "backend": "${backendId || 'ibm_torino'}",
    "qubits": ${activeQubitCapacity},
    "t1_us": ${finalT1Us},
    "two_qubit_err_pct": ${finalGateErrPct.toFixed(2)},
    "resilience_level": ${ibmResilienceLevel},
    "dynamical_decoupling": ${ibmDynamicalDecoupling ? 'True' : 'False'},
    "eps_q15": ${envelope.epsQ15},
}

def dispatch_divergent_anchors(qasm3_source: str, divergent_tile_ids: list[int], shots: int = 1024):
    if not divergent_tile_ids:
        return {"dispatched": 0, "qpu_calls_saved": ${tileCount}}
    service = QiskitRuntimeService(channel="ibm_quantum")
    backend = service.backend("${backendId || 'ibm_torino'}")
    sampler = SamplerV2(mode=backend)
    circuit = qasm3.loads(qasm3_source)
    job = sampler.run([circuit], shots=shots)
    return {"job_id": job.job_id(), "backend": backend.name}`;
    }
    return `# WorkBenchQ WebGPU -> ${activeProvider.name} Relay
import httpx

WORKBENCH_ENVELOPE = {
    "provider": "${activeProvider.id}",
    "backend_id": "${backendId}",
    "eps_q15": ${envelope.epsQ15},
    "max_delta_q15": ${envelope.maxDeltaQ15},
    "max_resync_ticks": ${envelope.maxResyncTicks},
}

def dispatch_divergent_anchors(qasm3_source: str, divergent_tile_ids: list[int], api_token: str):
    if not divergent_tile_ids:
        return {"dispatched": 0, "qpu_calls_saved": ${tileCount}}
    headers = {"Authorization": f"Bearer {api_token}"} if api_token else {}
    return httpx.post(
        "${endpointUrl}",
        json={"backend": "${backendId}", "qasm3": qasm3_source, "anchors": divergent_tile_ids},
        headers=headers,
        timeout=5.0,
    ).json()`;
  }, [
    activeProvider.id,
    activeProvider.name,
    activeQubitCapacity,
    backendId,
    endpointUrl,
    envelope,
    finalGateErrPct,
    finalT1Us,
    ibmDynamicalDecoupling,
    ibmResilienceLevel,
    tileCount,
  ]);

  if (!open) return null;

  const estimatedWorkgroups = Math.ceil(tileCount / 64);
  const estimatedDispatchSavingsPct =
    envelope.epsQ15 <= 64 ? 82 : envelope.epsQ15 <= 128 ? 91 : 96;

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:px-4 sm:py-6"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Quantum Computer via WebGPU"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Header */}
        <div className="relative z-10 flex items-start justify-between gap-3 border-b border-white/[0.08] bg-[#0D1018]/45 px-4 py-3.5 sm:items-center sm:px-6 sm:py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-semibold tracking-tight text-white">
                {connectedCount > 0
                  ? `Add QPU to Mesh (${connectedCount} Synced)`
                  : 'Connect Quantum Computer'}
              </h2>
              <span className="font-mono text-[11px] text-cyan-300">WebGPU · WGSL</span>
            </div>
            <p className="mt-0.5 text-xs text-[#8E95A6]">
              {connectedCount > 0
                ? 'Link another processor into your mesh for pooled capacity and automatic shot routing.'
                : 'Verify your local WebGPU compute device, choose a hardware target, and bind your sync limits.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#090B11] text-[#8E95A6] transition-colors hover:border-white/25 hover:text-white"
            aria-label="Close QPU connect dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4-Step Stepper */}
        <div className="border-b border-white/[0.08] bg-[#090B11]/90 px-4 py-2.5 sm:px-6 sm:py-3">
          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const active = step === s.id;
              const completed = step > s.id || (s.id === 4 && Boolean(handshakeDone?.connected));
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className="flex min-h-[36px] sm:min-h-0 items-center justify-center sm:justify-start gap-2 rounded-lg px-1.5 py-1 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#ff4d00]"
                >
                  <span
                    className={`flex h-7 w-7 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                      active
                        ? 'bg-[#ff4d00] text-white shadow-[0_0_14px_rgba(255,77,0,0.45)]'
                        : completed
                          ? 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                          : 'border border-white/[0.12] bg-[#131620] text-[#7D8496]'
                    }`}
                  >
                    {completed && !active ? <Check className="h-3 w-3" /> : s.id}
                  </span>
                  <span
                    className={`hidden sm:inline truncate text-xs font-medium ${
                      active ? 'text-white' : completed ? 'text-[#D6DAE6]' : 'text-[#6E7587]'
                    }`}
                  >
                    {s.title}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 text-center font-mono text-[11px] text-[#D6DAE6] sm:hidden">
            Step {step} of {STEPS.length}: {STEPS.find((s) => s.id === step)?.title}
          </div>
        </div>

        {/* Active Synced Mesh Strip (when fleet nodes exist) */}
        {fleetNodes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0B0E15] px-4 py-2 text-[11px] sm:px-6">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-mono text-[#7C8293]">Active mesh:</span>
              {fleetNodes.slice(0, 4).map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => {
                    const matched = PROVIDER_OPTIONS.find((p) => p.id === node.providerId);
                    if (matched) handleSelectProvider(matched);
                    setBackendId(node.backendId);
                    setStep(2);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#131722] px-2 py-0.5 font-mono text-[10.5px] text-[#E4E6EE] transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                >
                  <QpuVendorLogo providerId={node.providerId} size="xs" />
                  <span className="truncate max-w-[120px]">{node.backendId}</span>
                  <span className="text-[#7C8293]">{node.qubitCapacity}Q</span>
                </button>
              ))}
              {fleetNodes.length > 4 && (
                <span className="font-mono text-[10.5px] text-[#7C8293]">+{fleetNodes.length - 4} more</span>
              )}
            </div>
            <span className="font-mono text-emerald-300 tabular-nums">
              {fleetNodes.reduce((acc, n) => acc + n.qubitCapacity, 0).toLocaleString('en-US')}Q total
            </span>
          </div>
        )}

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Local WebGPU Compute Device
                  </h3>
                  <p className="mt-0.5 text-xs text-[#8E95A6]">
                    Pre-filters divergent circuit tiles locally via WGSL before routing shots to quantum hardware.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={probingWgpu}
                  onClick={() => void handleRunWgpuProbe()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#090B11] px-3 text-xs font-medium text-white transition-colors hover:border-[#ff4d00]/50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-[#ff6e30] ${probingWgpu ? 'animate-spin' : ''}`} />
                  <span>{probingWgpu ? 'Checking GPU…' : 'Re-check GPU'}</span>
                </button>
              </div>

              {diagnostics ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      className={`wb-telemetry-card rounded-xl border border-white/[0.09] bg-[#090B11] p-4 ${
                        probingWgpu
                          ? 'wb-telemetry-card--pinging'
                          : wgpuProbeSettled
                            ? 'wb-telemetry-card--settled'
                            : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#7E8496]">
                        <span>Compute Adapter</span>
                        {probingWgpu && <span className="font-mono text-[10.5px] text-[#ff6e30]">Checking…</span>}
                      </div>
                      <div
                        className={`mt-1 font-display text-sm font-semibold ${
                          diagnostics.supported ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {diagnostics.supported ? 'Hardware WebGPU Ready' : 'Deterministic CPU Mode'}
                      </div>
                      <div className="mt-2.5 space-y-1 font-mono text-[11px] text-[#A8AEBC]">
                        <div>Vendor: {diagnostics.vendor}</div>
                        <div>Architecture: {diagnostics.architecture}</div>
                        <div className="truncate">Device: {diagnostics.device}</div>
                      </div>
                    </div>

                    <div
                      className={`wb-telemetry-card rounded-xl border border-white/[0.09] bg-[#090B11] p-4 ${
                        probingWgpu
                          ? 'wb-telemetry-card--pinging'
                          : wgpuProbeSettled
                            ? 'wb-telemetry-card--settled'
                            : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#7E8496]">
                        <span>Kernel Timing &amp; Parity</span>
                        {probingWgpu && <span className="font-mono text-[10.5px] text-[#ff6e30]">Verifying…</span>}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                        {diagnostics.probeDispatchUs.toFixed(2)} µs dispatch ·{' '}
                        <span
                          className={
                            !diagnostics.parityVerified
                              ? 'text-rose-300'
                              : /^0+$/.test(diagnostics.gpuDigestHex)
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }
                        >
                          {!diagnostics.parityVerified
                            ? 'Mismatch'
                            : /^0+$/.test(diagnostics.gpuDigestHex)
                              ? 'Empty window'
                              : 'Bit-Exact Match'}
                        </span>
                      </div>
                      <div className="mt-2.5 space-y-1 font-mono text-[11px] text-[#A8AEBC] tabular-nums">
                        <div>
                          Memory Buffer:{' '}
                          {diagnostics.maxStorageBufferBindingSize > 0
                            ? `${Math.round(diagnostics.maxStorageBufferBindingSize / (1024 * 1024))} MB`
                            : 'Host Memory'}
                        </div>
                        <div>
                          Workgroup Size:{' '}
                          {diagnostics.maxComputeWorkgroupSizeX > 0 ? diagnostics.maxComputeWorkgroupSizeX : 64}
                        </div>
                        {typeof diagnostics.probeLanes === 'number' && (
                          <div>
                            Active Lanes: {diagnostics.probeDivergentLanes ?? 0} of {diagnostics.probeLanes}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.07] bg-[#090B11]/70 px-3.5 py-2.5 text-xs text-[#9BA1B0]">
                    {diagnostics.note}
                    {!diagnostics.supported &&
                      ' — You can link any QPU in CPU parity mode or export the Rust daemon in Step 4.'}
                  </div>
                </div>
              ) : (
                <div className="wb-telemetry-card wb-telemetry-card--pinging rounded-xl border border-white/[0.09] bg-[#090B11] p-6 text-center text-xs text-[#8E95A6]">
                  Inspecting WebGPU compute device limits…
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Choose QPU Provider &amp; Bridge Mode
                </h3>
                <p className="mt-0.5 text-xs text-[#8E95A6]">
                  Select hardware to link with your circuit pipeline and mesh allocations.
                </p>
              </div>

              {/* Clean Modality Filter Tabs */}
              <div
                role="tablist"
                aria-label="Filter QPU providers by modality"
                className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-white/[0.08]"
              >
                {PROVIDER_CATEGORIES.map((cat) => {
                  const active = providerCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setProviderCategory(cat.id)}
                      className={`relative shrink-0 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                        active ? 'text-white font-semibold' : 'text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      {cat.label}
                      {active && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#ff4d00]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Provider Cards with Vendor Logos, Spot Rate & Held Shots */}
              <div className="grid max-h-[260px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {visibleProviders.map((opt) => {
                  const selected = providerId === opt.id;
                  const optBackend = selected && activeNodeProfile ? activeNodeProfile.backendId : opt.defaultBackendId;
                  const sid = systemIdForBackend(optBackend, opt.id);
                  const catSys = sid ? QPU_SYSTEM_BY_ID[sid] : undefined;
                  const spotPer1k = catSys ? spotAllInPer1kCents(catSys) / 100 : null;
                  const held = sid ? totalAvailable(qpuMarket, sid) : 0;

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectProvider(opt)}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#ff4d00]/65 bg-gradient-to-br from-[#231410] via-[#151722] to-[#0E1119] shadow-[0_8px_22px_-12px_rgba(255,77,0,0.45)]'
                          : 'border-white/[0.08] bg-[#090B11] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <QpuVendorLogo providerId={opt.id} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-white">{opt.name}</div>
                            <div className="truncate font-mono text-[10px] text-[#8E95A6]">{optBackend}</div>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">
                          {selected ? activeQubitCapacity : opt.qubitCapacity}Q
                        </span>
                      </div>

                      <div className="mt-2 truncate text-[11px] text-[#B8BECB]">{opt.hardwareLabel}</div>

                      <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-[#7C8293]">
                        <span className="truncate">{opt.calibrationNote}</span>
                        {held > 0 ? (
                          <span className="shrink-0 text-emerald-300">{held.toLocaleString()} held</span>
                        ) : spotPer1k !== null ? (
                          <span className="shrink-0 text-[#9BA1B0]">${spotPer1k.toFixed(2)}/1k</span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Hardware Node Selector (IBM / Rigetti) */}
              {activeProvider.nodeProfiles && activeProvider.nodeProfiles.length > 0 && (
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#090B11] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {activeProvider.name} Processors
                    </span>
                    <span className="font-mono text-[10.5px] text-[#8E95A6]">
                      Native ISA: {activeNodeProfile?.nativeGates ?? 'OpenQASM 3.0'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {activeProvider.nodeProfiles.map((node) => {
                      const isNodeSelected =
                        (backendId.trim().toLowerCase() || activeProvider.defaultBackendId) ===
                        node.backendId.toLowerCase();
                      return (
                        <button
                          key={node.backendId}
                          type="button"
                          onClick={() => handleSelectNodeProfile(node)}
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            isNodeSelected
                              ? 'border-[#ff4d00]/60 bg-[#ff4d00]/12'
                              : 'border-white/[0.08] bg-[#121622] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-[11.5px] font-semibold text-white">
                              {node.label}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[#ff6e30] tabular-nums">
                              {node.qubitCapacity}Q
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[10.5px] text-[#8E95A6]">
                            {node.calibrationNote}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Collapsible Thermal & Calibration Tuning */}
                  <div className="border-t border-white/[0.06] pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedCal((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#D6DAE6] hover:text-white"
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 text-[#ff6e30] transition-transform ${
                            showAdvancedCal ? 'rotate-180' : ''
                          }`}
                        />
                        <span>Calibration &amp; Error Mitigation</span>
                        <span className="font-mono text-[10.5px] text-[#7C8293] tabular-nums">
                          · T1 {finalT1Us}µs · 2Q {finalGateErrPct.toFixed(2)}%
                        </span>
                      </button>

                      {hasCustomCalibration && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomT1Us(null);
                            setCustomGateErrPct(null);
                          }}
                          className="font-mono text-[10.5px] text-[#ff6e30] hover:text-white"
                        >
                          Reset defaults
                        </button>
                      )}
                    </div>

                    {showAdvancedCal && (
                      <div className="mt-3 space-y-2.5">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div className="rounded-lg border border-white/[0.07] bg-[#121622] px-3 py-2">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#9BA1B0]">Median T1 Coherence</span>
                              <span className="font-mono font-semibold text-white tabular-nums">
                                {effectiveT1Us} µs
                              </span>
                            </div>
                            <input
                              type="range"
                              min={20}
                              max={400}
                              step={5}
                              value={Math.min(400, Math.max(20, effectiveT1Us))}
                              onChange={(e) => setCustomT1Us(Number(e.target.value))}
                              className="mt-1.5 w-full accent-[#ff4d00]"
                            />
                          </div>

                          <div className="rounded-lg border border-white/[0.07] bg-[#121622] px-3 py-2">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#9BA1B0]">2Q Gate Error</span>
                              <span className="font-mono font-semibold text-white tabular-nums">
                                {effectiveGateErrPct.toFixed(2)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.1}
                              max={1.5}
                              step={0.02}
                              value={Math.min(1.5, Math.max(0.1, effectiveGateErrPct))}
                              onChange={(e) => setCustomGateErrPct(Number(e.target.value))}
                              className="mt-1.5 w-full accent-[#ff4d00]"
                            />
                          </div>
                        </div>

                        {activeProvider.id === 'ibm' && (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#121622] px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="mr-1 text-[11px] text-[#9BA1B0]">Qiskit Resilience</span>
                                {([0, 1, 2] as const).map((lvl) => (
                                  <button
                                    key={lvl}
                                    type="button"
                                    onClick={() => setIbmResilienceLevel(lvl)}
                                    className={`rounded-md px-2 py-1 font-mono text-[10.5px] transition-colors ${
                                      ibmResilienceLevel === lvl
                                        ? 'bg-[#ff4d00] text-white'
                                        : 'border border-white/[0.08] bg-[#090B11] text-[#9BA1B0] hover:text-white'
                                    }`}
                                  >
                                    {lvl === 0 ? 'L0 Raw' : lvl === 1 ? 'L1 TREX' : 'L2 ZNE'}
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => setIbmDynamicalDecoupling((v) => !v)}
                                className={`rounded-md border px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                                  ibmDynamicalDecoupling
                                    ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-300'
                                    : 'border-white/[0.08] bg-[#090B11] text-[#8E95A6] hover:text-white'
                                }`}
                              >
                                XY4 Decoupling {ibmDynamicalDecoupling ? 'On' : 'Off'}
                              </button>
                            </div>

                            <IbmCalibrationPanel
                              backendId={backendId || activeProvider.defaultBackendId}
                              baseT1Us={effectiveT1Us}
                              baseGateErrPct={effectiveGateErrPct}
                              resilienceLevel={ibmResilienceLevel}
                              dynamicalDecoupling={ibmDynamicalDecoupling}
                              compensation={ibmThermalComp}
                              onChangeCompensation={(patch) =>
                                setIbmThermalComp((prev) => ({ ...prev, ...patch }))
                              }
                              onResetCompensation={() =>
                                setIbmThermalComp(DEFAULT_IBM_THERMAL_COMPENSATION)
                              }
                            />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Connection & Endpoint Parameters */}
              <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-white/[0.08] bg-[#090B11] p-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#9BA1B0]">
                    Backend ID
                  </label>
                  <input
                    type="text"
                    value={backendId}
                    onChange={(e) => setBackendId(e.target.value)}
                    placeholder="e.g. ibm_torino"
                    className="mt-1.5 h-9 w-full rounded-lg border border-white/[0.1] bg-[#121622] px-3 font-mono text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#9BA1B0]">
                    Transport Bridge
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTransportMode('browser_webgpu')}
                      className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                        transportMode === 'browser_webgpu'
                          ? 'border-[#ff4d00]/60 bg-[#ff4d00]/14 text-white'
                          : 'border-white/[0.08] bg-[#121622] text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>Browser GPU</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTransportMode('native_wgpu_daemon')}
                      className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                        transportMode === 'native_wgpu_daemon'
                          ? 'border-[#ff4d00]/60 bg-[#ff4d00]/14 text-white'
                          : 'border-white/[0.08] bg-[#121622] text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      <span>Native Daemon</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#9BA1B0]">
                    Gateway Endpoint
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="text"
                      value={endpointUrl}
                      readOnly={providerId !== 'local_wgpu'}
                      onChange={(e) => setEndpointUrl(e.target.value)}
                      className={`h-9 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#121622] px-3 font-mono text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none ${
                        providerId !== 'local_wgpu' ? 'opacity-80' : ''
                      }`}
                    />
                    <button
                      type="button"
                      disabled={probingEndpoint}
                      onClick={() => void handleCheckEndpoint()}
                      className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#151925] px-3 text-xs font-medium text-white transition-colors hover:border-[#ff4d00]/60 disabled:opacity-60"
                    >
                      <Activity className={`h-3.5 w-3.5 ${probingEndpoint ? 'text-[#ff6e30]' : ''}`} />
                      <span>{probingEndpoint ? 'Pinging…' : 'Ping QPU'}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#9BA1B0]">
                    API Token (Optional · Session RAM Only)
                  </label>
                  <input
                    type="password"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder="Leave blank for calibrated emulation"
                    className="mt-1.5 h-9 w-full rounded-lg border border-white/[0.1] bg-[#121622] px-3 font-mono text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
                  />
                </div>
              </div>

              {(probingEndpoint || endpointProbe) && (
                <div
                  className={`wb-telemetry-card rounded-xl border px-4 py-3 text-xs ${
                    probingEndpoint
                      ? 'wb-telemetry-card--pinging border-[#ff4d00]/50 bg-[#1B1312] text-white'
                      : endpointProbe?.reachable
                        ? `border-emerald-400/40 bg-emerald-950/20 text-emerald-200 ${
                            endpointProbeSettled ? 'wb-telemetry-card--settled' : ''
                          }`
                        : `border-amber-400/40 bg-amber-950/20 text-amber-200 ${
                            endpointProbeSettled
                              ? 'wb-telemetry-card--settled wb-telemetry-card--settled-warn'
                              : ''
                          }`
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium">
                      {probingEndpoint ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#ff6e30]" />
                      ) : endpointProbe?.reachable ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 text-amber-300" />
                      )}
                      <span>
                        {probingEndpoint
                          ? `Pinging ${activeProvider.name}`
                          : endpointProbe?.detail}
                      </span>
                    </div>
                    {!probingEndpoint && typeof endpointProbe?.latencyMs === 'number' && (
                      <span className="font-mono text-[11px] text-white tabular-nums">
                        {endpointProbe.latencyMs} ms
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Configure Q15 Sync Limits for {activeProvider.name}
                </h3>
                <p className="mt-0.5 text-xs text-[#8E95A6]">
                  Only divergent circuit tiles trigger QPU dispatch; stable tiles stay cached locally on your GPU.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['tight', 'balanced', 'throughput'] as const).map((key) => {
                  const preset = ENVELOPE_PRESETS[key];
                  const active = envelope.epsQ15 === preset.epsQ15;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        onUpdateEnvelope({
                          epsQ15: preset.epsQ15,
                          maxDeltaQ15: preset.maxDeltaQ15,
                          maxResyncTicks: preset.maxResyncTicks,
                        })
                      }
                      className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#ff4d00]/65 bg-[#ff4d00] text-white shadow-[0_6px_18px_-8px_rgba(255,77,0,0.65)]'
                          : 'border-white/[0.1] bg-[#090B11] text-[#D6DAE6] hover:border-white/25'
                      }`}
                    >
                      {preset.label} · {preset.epsQ15} Q15
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-white/[0.08] bg-[#090B11] p-4 sm:grid-cols-3">
                <div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9BA1B0]">Drift Threshold</span>
                    <span className="font-mono font-semibold text-[#ff6e30] tabular-nums">
                      {envelope.epsQ15} Q15
                    </span>
                  </div>
                  <input
                    type="range"
                    min={32}
                    max={512}
                    step={32}
                    value={envelope.epsQ15}
                    onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                    className="mt-2.5 w-full accent-[#ff4d00]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9BA1B0]">Max Step Clamp</span>
                    <span className="font-mono font-semibold text-[#ff6e30] tabular-nums">
                      {envelope.maxDeltaQ15}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1024}
                    max={8192}
                    step={512}
                    value={envelope.maxDeltaQ15}
                    onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                    className="mt-2.5 w-full accent-[#ff4d00]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9BA1B0]">Resync Interval</span>
                    <span className="font-mono font-semibold text-[#ff6e30] tabular-nums">
                      {envelope.maxResyncTicks} ticks
                    </span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={64}
                    step={8}
                    value={envelope.maxResyncTicks}
                    onChange={(e) => onUpdateEnvelope({ maxResyncTicks: Number(e.target.value) })}
                    className="mt-2.5 w-full accent-[#ff4d00]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 font-mono text-xs tabular-nums sm:grid-cols-3">
                <div className="rounded-xl border border-white/[0.08] bg-[#090B11] p-3.5">
                  <div className="text-[11px] text-[#7E8496]">GPU Compute Grid</div>
                  <div className="mt-1 font-semibold text-white">
                    {estimatedWorkgroups} workgroups × 64 threads
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8E95A6]">{tileCount} 4D lattice tiles</div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#090B11] p-3.5">
                  <div className="text-[11px] text-[#7E8496]">Active Circuit</div>
                  <div className="mt-1 truncate font-semibold text-white">
                    {solverResult.presetId} ({solverResult.numQubits}Q)
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8E95A6]">
                    {solverResult.anchorTileIds.length} anchor tiles bound
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#090B11] p-3.5">
                  <div className="text-[11px] text-[#7E8496]">Estimated QPU Savings</div>
                  <div className="mt-1 font-semibold text-emerald-300">
                    ~{estimatedDispatchSavingsPct}% shots saved
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8E95A6]">
                    Envelope verified
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              {/* Clean Summary & Handshake Launch Card */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.09] bg-[#090B11] p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <QpuVendorLogo providerId={activeProvider.id} size="md" />
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-base font-semibold text-white">
                      {activeProvider.name} · {backendId || activeProvider.defaultBackendId}
                    </h3>
                    <div className="mt-0.5 font-mono text-[11px] text-[#8E95A6] tabular-nums">
                      {activeQubitCapacity}Q · T1 {finalT1Us}µs · 2Q {finalGateErrPct.toFixed(2)}%
                      {activeHeldShots > 0
                        ? ` · ${activeHeldShots.toLocaleString()} held shots`
                        : activeSpotUsdPer1k !== null
                          ? ` · $${activeSpotUsdPer1k.toFixed(2)}/1k`
                          : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {connectedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onDisconnect();
                        setHandshakeDone(null);
                      }}
                      className="rounded-lg border border-white/[0.12] bg-[#131722] px-3 py-2 text-xs font-medium text-[#D6DAE6] transition-colors hover:border-rose-400/50 hover:text-rose-200"
                    >
                      Disconnect Mesh
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleFinishHandshake()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#ff4d00] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-6px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-50"
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    <span>
                      {connecting
                        ? 'Connecting…'
                        : connectedCount > 0
                          ? 'Verify & Add to Mesh'
                          : 'Verify & Connect QPU'}
                    </span>
                  </button>
                </div>
              </div>

              {(connecting || (handshakeDone && handshakeDone.connected)) && (
                <div
                  className={`wb-telemetry-card rounded-xl border p-4 ${
                    connecting
                      ? 'wb-telemetry-card--pinging border-[#ff4d00]/55 bg-[#1B1312]'
                      : `border-emerald-400/45 bg-emerald-950/25 ${
                          handshakeSettled ? 'wb-telemetry-card--settled' : ''
                        }`
                  }`}
                >
                  {connecting ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-white">
                        <RefreshCw className="h-4 w-4 animate-spin text-[#ff6e30]" />
                        <span>
                          Verifying {activeProvider.name} ({backendId || activeProvider.defaultBackendId})…
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#ff6e30]">Syncing Q15</span>
                    </div>
                  ) : (
                    handshakeDone && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>
                              Connected {handshakeDone.providerName} ({handshakeDone.backendId})
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-[#D6DAE6] tabular-nums">
                            {handshakeDone.measuredGpuUs.toFixed(2)} µs dispatch ·{' '}
                            {handshakeDone.wgpuVerified ? 'WebGPU verified' : 'CPU parity'}
                          </span>
                        </div>

                        {/* Live Post-Connect Workspace Shortcuts */}
                        {onNavigateTab && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-3">
                            <span className="text-[11px] text-[#9BA1B0]">Launch workspace:</span>
                            {(
                              [
                                { id: 'compiler', label: 'Compiler & QIR' },
                                { id: 'mesh', label: 'Mesh Scale' },
                                { id: 'viewport', label: '4D Lattice' },
                                { id: 'qpus', label: 'Hardware Marketplace' },
                              ] as const
                            ).map((dest) => (
                              <button
                                key={dest.id}
                                type="button"
                                onClick={() => {
                                  onNavigateTab(dest.id);
                                  onClose();
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.12] bg-[#090B11] px-2.5 text-[11px] font-medium text-white transition-colors hover:border-[#ff4d00]/60"
                              >
                                <span>{dest.label}</span>
                                <ArrowRight className="h-3 w-3 text-[#ff6e30]" />
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )
                  )}
                </div>
              )}

              {/* Collapsible Local Hardware Bridge Snippet */}
              <div className="rounded-xl border border-white/[0.08] bg-[#090B11]">
                <button
                  type="button"
                  onClick={() => setShowBridgeCode((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
                >
                  <div className="flex items-center gap-2">
                    <Server className="h-3.5 w-3.5 text-[#ff6e30]" />
                    <span className="text-xs font-medium text-white">
                      Optional: Export Local Rust / Python Bridge Code
                    </span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-[#8E95A6] transition-transform ${
                      showBridgeCode ? 'rotate-180 text-white' : ''
                    }`}
                  />
                </button>

                {showBridgeCode && (
                  <div className="border-t border-white/[0.08]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setBridgeTab('rust')}
                          className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                            bridgeTab === 'rust'
                              ? 'bg-[#ff4d00] text-white'
                              : 'text-[#8E95A6] hover:text-white'
                          }`}
                        >
                          Rust wgpu-rs
                        </button>
                        <button
                          type="button"
                          onClick={() => setBridgeTab('python')}
                          className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                            bridgeTab === 'python'
                              ? 'bg-[#ff4d00] text-white'
                              : 'text-[#8E95A6] hover:text-white'
                          }`}
                        >
                          Python Relay
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const txt = bridgeTab === 'rust' ? rustBridgeSnippet : pythonBridgeSnippet;
                          navigator.clipboard?.writeText(txt).catch(() => {});
                          setCopiedCode(true);
                          setTimeout(() => setCopiedCode(false), 1500);
                        }}
                        className="flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#131722] px-2.5 py-1 font-mono text-[11px] text-[#D6DAE6] hover:text-white"
                      >
                        {copiedCode ? (
                          <Check className="h-3 w-3 text-emerald-300" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="max-h-52 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#D6DAE6]">
                      <code>{bridgeTab === 'rust' ? rustBridgeSnippet : pythonBridgeSnippet}</code>
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.08] bg-[#090B11] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-[#8E95A6]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#ff6e30]" />
            <span className="truncate">
              {activeProvider.name} · {backendId || activeProvider.defaultBackendId} · {activeQubitCapacity}Q
              <span className={activeHeldShots > 0 ? ' text-emerald-300' : ' text-[#6E7587]'}>
                {' · '}
                {activeHeldShots > 0
                  ? `${activeHeldShots.toLocaleString()} held shots`
                  : 'token billing fallback'}
              </span>
            </span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131722] px-3.5 py-2 text-xs font-medium text-[#D6DAE6] transition-colors hover:border-white/25 hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s))}
                className="flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-6px_rgba(255,77,0,0.6)] transition-colors hover:bg-[#ff621f]"
              >
                <span>Next Step</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : !handshakeDone?.connected ? (
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleFinishHandshake()}
                className="flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-6px_rgba(255,77,0,0.6)] transition-colors hover:bg-[#ff621f] disabled:opacity-50"
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>
                  {connecting
                    ? 'Connecting…'
                    : connectedCount > 0
                      ? 'Verify & Add to Mesh'
                      : 'Verify & Connect QPU'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] sm:min-h-0 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/30 hover:text-white"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default QpuConnectWizardModal;
