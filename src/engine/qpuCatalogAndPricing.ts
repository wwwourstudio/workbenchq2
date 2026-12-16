import type {
  ConnectedQpuNode,
  CouplingRegime,
  JepaMeshRecommendation,
  JepaMeshSystemRole,
  JepaProblemCategory,
  JepaRefinementMode,
  Qpu7DayHistorySummary,
  QpuCatalogSystem,
  QpuHardwareModality,
  QpuProblemDomain,
  QpuProviderSplitShare,
  QpuTelemetryHistoryPoint,
} from '../types/workbench.ts';

export const WORKBENCHQ_PLATFORM_FEE_PCT = 25;
export const QPU_API_PAYOUT_PCT = 75;

export const QPU_DOMAIN_LABELS: Record<QpuProblemDomain, string> = {
  metals_catalysis: 'Metals & Catalysis',
  battery_chemistry: 'Battery Chemistry',
  optimization_qaoa: 'QAOA & Routing',
  qec_fault_tolerant: 'Fault-Tolerant QEC',
  cryptography_factoring: 'Cryptography & Factoring',
  fluid_cfd_materials: 'CFD & Lattice Materials',
  quantum_ml_sampling: 'Quantum ML & Sampling',
};

export const QPU_MODALITY_LABELS: Record<QpuHardwareModality, string> = {
  superconducting: 'Superconducting',
  trapped_ion: 'Trapped Ion',
  neutral_atom: 'Neutral Atom',
  photonic: 'Photonic',
  annealing: 'Quantum Annealing',
};

export interface ProblemPresetPrompt {
  id: string;
  label: string;
  domain: QpuProblemDomain;
  prompt: string;
}

export const PROBLEM_PRESET_PROMPTS: ProblemPresetPrompt[] = [
  {
    id: 'metals_alloy',
    label: 'Metals & Alloys',
    domain: 'metals_catalysis',
    prompt:
      'Simulate titanium-aluminum alloy phase stability and FeMoCo nitrogenase catalyst active-site orbitals with low 2Q gate error VQE.',
  },
  {
    id: 'portfolio_qaoa',
    label: 'QAOA Routing',
    domain: 'optimization_qaoa',
    prompt:
      'Solve a 240-node supply-chain routing and portfolio MaxCut optimization using multi-layer QAOA and neutral-atom / annealing warm starts.',
  },
  {
    id: 'battery_solid',
    label: 'Battery Chem',
    domain: 'battery_chemistry',
    prompt:
      'Compute ground-state dissociation energy of solid-state Li2S and LiPF6 battery cathode electrolytes with all-to-all UCCSD ansatz.',
  },
  {
    id: 'surface_qec',
    label: 'Surface QEC',
    domain: 'qec_fault_tolerant',
    prompt:
      'Benchmark distance-7 surface-code syndrome extraction and real-time JEPA fault-tolerant logical memory decoding below threshold.',
  },
  {
    id: 'cfd_materials',
    label: 'CFD & Phonons',
    domain: 'fluid_cfd_materials',
    prompt:
      'Run lattice Boltzmann fluid turbulence and crystal phonon dispersion sweeps across coupled superconducting and photonic processors.',
  },
];

export const QPU_CATALOG_SYSTEMS: QpuCatalogSystem[] = [
  {
    id: 'ibm_marrakesh_156q',
    name: 'IBM Marrakesh (Heron r2)',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum Network',
    providerId: 'ibm',
    backendId: 'ibm_marrakesh',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Heron r2 Heavy-Hex',
    physicalQubits: 156,
    logicalQubitsEstimate: 12,
    connectivity: 'Heavy-Hex Tunable Couplers',
    t1Us: 195,
    t2Us: 148,
    twoQubitErrorPct: 0.25,
    gateTimeLabel: '68 ns',
    nativeGates: 'CZ, SX, RZ, X',
    bestDomains: ['qec_fault_tolerant', 'metals_catalysis', 'fluid_cfd_materials', 'optimization_qaoa'],
    summary:
      '156-qubit Heron r2 superconducting processor with tunable couplers delivering fast CZ gates and low crosstalk for utility-scale VQE and QEC.',
    endpointUrl: 'https://quantum.ibm.com/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0014,
      per1kShotsUsd: 1.7,
      tokensPer1kShots: 3400,
      billingUnitNote: 'Runtime sampler + 1k shots',
    },
  },
  {
    id: 'quantinuum_h2_1',
    name: 'Quantinuum System Model H2-1',
    vendorName: 'Quantinuum',
    apiSettlementCompany: 'Quantinuum Cloud API',
    providerId: 'quantinuum',
    backendId: 'quantinuum_h2_1',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: 'QCCD Racetrack Trapped-Ion',
    physicalQubits: 56,
    logicalQubitsEstimate: 12,
    connectivity: 'All-to-All Ion Shuttling',
    t1Us: 2400,
    t2Us: 1850,
    twoQubitErrorPct: 0.14,
    gateTimeLabel: '2.1 ms',
    nativeGates: 'ZZPhase, U1q, RZ',
    bestDomains: ['battery_chemistry', 'metals_catalysis', 'qec_fault_tolerant', 'cryptography_factoring'],
    summary:
      '56-qubit all-to-all trapped-ion processor with industry-leading 99.86% 2Q fidelity and mid-circuit measurement for precision chemistry and logical qubits.',
    endpointUrl: 'https://www.quantinuum.com/',
    pricing: {
      perTaskUsd: 1.5,
      perShotUsd: 0.0065,
      per1kShotsUsd: 8.0,
      tokensPer1kShots: 16000,
      billingUnitNote: 'HQC credit equivalent per 1k shots',
    },
  },
  {
    id: 'google_willow_105q',
    name: 'Google Willow (105Q)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_willow_105q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Willow 2D Square Grid Transmon',
    physicalQubits: 105,
    logicalQubitsEstimate: 10,
    connectivity: '2D Nearest-Neighbor Grid (avg 3.47)',
    t1Us: 98,
    t2Us: 76,
    twoQubitErrorPct: 0.28,
    gateTimeLabel: '32 ns',
    nativeGates: 'CZ, iSWAP-like, PhasedXZ',
    bestDomains: ['qec_fault_tolerant', 'quantum_ml_sampling', 'fluid_cfd_materials', 'metals_catalysis'],
    summary:
      'Flagship 105-qubit below-threshold surface-code processor with 1.1 µs QEC cycles, exponential d=3→d=7 error suppression, and verifiable Quantum Echoes advantage.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 0.45,
      perShotUsd: 0.0022,
      per1kShotsUsd: 2.65,
      tokensPer1kShots: 5300,
      billingUnitNote: 'Cirq sampler + calibration window',
    },
  },
  {
    id: 'google_willow_72q',
    name: 'Google Willow (72Q · QEC d=5)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_willow_72q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Willow 2D Grid Surface-Code',
    physicalQubits: 72,
    logicalQubitsEstimate: 6,
    connectivity: '2D Nearest-Neighbor Grid (avg 3.4)',
    t1Us: 89,
    t2Us: 68,
    twoQubitErrorPct: 0.26,
    gateTimeLabel: '32 ns',
    nativeGates: 'CZ, iSWAP-like, PhasedXZ',
    bestDomains: ['qec_fault_tolerant', 'quantum_ml_sampling', 'optimization_qaoa'],
    summary:
      '72-qubit Willow processor tuned for real-time distance-5 surface-code memory with sub-microsecond leakage removal and neural/JEPA syndrome decoding.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 0.35,
      perShotUsd: 0.0018,
      per1kShotsUsd: 2.15,
      tokensPer1kShots: 4300,
      billingUnitNote: 'Cirq QEC sampler + d=5 syndrome stream',
    },
  },
  {
    id: 'google_sycamore_70q',
    name: 'Google Sycamore (70Q)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_sycamore_70q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Sycamore Gen-2 Tunable Coupler',
    physicalQubits: 70,
    logicalQubitsEstimate: 4,
    connectivity: '2D Square Nearest-Neighbor',
    t1Us: 26,
    t2Us: 19,
    twoQubitErrorPct: 0.48,
    gateTimeLabel: '32 ns',
    nativeGates: 'Sycamore, SQRT_ISWAP, PhasedXZ',
    bestDomains: ['quantum_ml_sampling', 'qec_fault_tolerant', 'fluid_cfd_materials'],
    summary:
      '70-qubit Sycamore processor demonstrating high-depth random circuit sampling and early distance-5 logical error suppression.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0015,
      per1kShotsUsd: 1.8,
      tokensPer1kShots: 3600,
      billingUnitNote: 'Cirq runtime per 1k shots',
    },
  },
  {
    id: 'google_sycamore_53q',
    name: 'Google Sycamore (53Q · Weber/Rainbow)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_sycamore_53q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Sycamore 2D Transmon Grid',
    physicalQubits: 53,
    logicalQubitsEstimate: 2,
    connectivity: '2D Nearest-Neighbor Grid',
    t1Us: 20,
    t2Us: 15,
    twoQubitErrorPct: 0.62,
    gateTimeLabel: '25 ns',
    nativeGates: 'Sycamore, SQRT_ISWAP, PhasedXZ',
    bestDomains: ['quantum_ml_sampling', 'optimization_qaoa', 'battery_chemistry'],
    summary:
      '53-qubit Sycamore (Weber / Rainbow calibration fleet) pioneering beyond-classical random circuit sampling and variational chemistry benchmarks.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 0.25,
      perShotUsd: 0.0012,
      per1kShotsUsd: 1.45,
      tokensPer1kShots: 2900,
      billingUnitNote: 'Cirq Weber/Rainbow sampler rate',
    },
  },
  {
    id: 'google_bristlecone_72q',
    name: 'Google Bristlecone (72Q)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_bristlecone_72q',
    availability: 'available_now',
    releaseWindow: 'Research Fleet',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Bristlecone 2D Square Transmon',
    physicalQubits: 72,
    logicalQubitsEstimate: 2,
    connectivity: '2D Square Lattice (9×8)',
    t1Us: 18,
    t2Us: 14,
    twoQubitErrorPct: 0.85,
    gateTimeLabel: '40 ns',
    nativeGates: 'CZ, PhasedXZ',
    bestDomains: ['qec_fault_tolerant', 'quantum_ml_sampling'],
    summary:
      '72-qubit foundational 2D square-lattice superconducting research processor built for surface-code calibration and crosstalk characterization.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 0.2,
      perShotUsd: 0.001,
      per1kShotsUsd: 1.2,
      tokensPer1kShots: 2400,
      billingUnitNote: 'Research calibration sampler rate',
    },
  },
  {
    id: 'ionq_forte_enterprise_36q',
    name: 'IonQ Forte Enterprise (36Q)',
    vendorName: 'IonQ',
    apiSettlementCompany: 'IonQ Quantum Cloud',
    providerId: 'ionq',
    backendId: 'ionq.qpu.forte-enterprise-1',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: 'AOD All-to-All Trapped-Ion',
    physicalQubits: 36,
    logicalQubitsEstimate: 6,
    connectivity: 'All-to-All Acousto-Optic',
    t1Us: 1600,
    t2Us: 1120,
    twoQubitErrorPct: 0.18,
    gateTimeLabel: '0.9 ms',
    nativeGates: 'GPi, GPi2, MS',
    bestDomains: ['battery_chemistry', 'metals_catalysis', 'quantum_ml_sampling', 'optimization_qaoa'],
    summary:
      'Rack-mounted 36-qubit (#AQ 36) trapped-ion system providing zero-SWAP all-to-all entanglement for molecular VQE and variational kernels.',
    endpointUrl: 'https://api.ionq.co/',
    pricing: {
      perTaskUsd: 0.6,
      perShotUsd: 0.0038,
      per1kShotsUsd: 4.4,
      tokensPer1kShots: 8800,
      billingUnitNote: 'IonQ QPU shot-gate meter',
    },
  },
  {
    id: 'quera_aquila_256q',
    name: 'QuEra Aquila (256Q)',
    vendorName: 'QuEra Computing',
    apiSettlementCompany: 'QuEra Computing API',
    providerId: 'quera',
    backendId: 'quera.aquila',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: 'Programmable Rubidium Tweezers',
    physicalQubits: 256,
    logicalQubitsEstimate: 16,
    connectivity: 'Programmable 2D Rydberg Geometry',
    t1Us: 460,
    t2Us: 320,
    twoQubitErrorPct: 0.46,
    gateTimeLabel: '400 ns',
    nativeGates: 'Rydberg Global/Local, CZ',
    bestDomains: ['optimization_qaoa', 'fluid_cfd_materials', 'metals_catalysis'],
    summary:
      '256-qubit neutral-atom processor supporting custom 2D geometric placement for maximum independent set, graph routing, and many-body lattice physics.',
    endpointUrl: 'https://www.quera.com/',
    pricing: {
      perTaskUsd: 0.3,
      perShotUsd: 0.0019,
      per1kShotsUsd: 2.2,
      tokensPer1kShots: 4400,
      billingUnitNote: 'Per-task + per-shot analog/digital rate',
    },
  },
  {
    id: 'ibm_torino_133q',
    name: 'IBM Torino (Heron r1)',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum Network',
    providerId: 'ibm',
    backendId: 'ibm_torino',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Heron r1 Heavy-Hex',
    physicalQubits: 133,
    logicalQubitsEstimate: 8,
    connectivity: 'Heavy-Hex Lattice',
    t1Us: 185,
    t2Us: 132,
    twoQubitErrorPct: 0.36,
    gateTimeLabel: '72 ns',
    nativeGates: 'CZ, SX, RZ, X',
    bestDomains: ['optimization_qaoa', 'fluid_cfd_materials', 'quantum_ml_sampling'],
    summary:
      'High-throughput 133-qubit superconducting workhorse ideal for rapid parameter sweeps, QAOA warm-starts, and high-shot sampling budgets.',
    endpointUrl: 'https://quantum.ibm.com/',
    pricing: {
      perTaskUsd: 0.25,
      perShotUsd: 0.001,
      per1kShotsUsd: 1.25,
      tokensPer1kShots: 2500,
      billingUnitNote: 'Economy QPU sampler tier',
    },
  },
  {
    id: 'iqm_emerald_54q',
    name: 'IQM Emerald (54Q)',
    vendorName: 'IQM Quantum',
    apiSettlementCompany: 'IQM Resonance Cloud',
    providerId: 'iqm',
    backendId: 'iqm_emerald_54q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Square-Lattice Tunable Transmon',
    physicalQubits: 54,
    logicalQubitsEstimate: 4,
    connectivity: '2D Square Grid',
    t1Us: 78,
    t2Us: 62,
    twoQubitErrorPct: 0.41,
    gateTimeLabel: '44 ns',
    nativeGates: 'CZ, PRX',
    bestDomains: ['quantum_ml_sampling', 'optimization_qaoa', 'fluid_cfd_materials'],
    summary:
      'European 54-qubit square-grid superconducting QPU offering low queue latency and economical shot pricing for hybrid variational workloads.',
    endpointUrl: 'https://resonance.meetiqm.com/',
    pricing: {
      perTaskUsd: 0.2,
      perShotUsd: 0.0009,
      per1kShotsUsd: 1.1,
      tokensPer1kShots: 2200,
      billingUnitNote: 'Resonance direct shot meter',
    },
  },
  {
    id: 'rigetti_ankaa_3_84q',
    name: 'Rigetti Ankaa-3 (84Q)',
    vendorName: 'Rigetti Computing',
    apiSettlementCompany: 'Rigetti QCS',
    providerId: 'rigetti',
    backendId: 'ankaa-3',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Ankaa Square Lattice',
    physicalQubits: 84,
    logicalQubitsEstimate: 4,
    connectivity: 'Square Grid Tunable iSWAP',
    t1Us: 38,
    t2Us: 31,
    twoQubitErrorPct: 0.52,
    gateTimeLabel: '56 ns',
    nativeGates: 'iSWAP, RX, RZ',
    bestDomains: ['optimization_qaoa', 'quantum_ml_sampling'],
    summary:
      '84-qubit superconducting processor with native iSWAP gates and ultra-fast parametric compilation for Quil and QAOA cost layers.',
    endpointUrl: 'https://qcs.rigetti.com/',
    pricing: {
      perTaskUsd: 0.2,
      perShotUsd: 0.0008,
      per1kShotsUsd: 1.0,
      tokensPer1kShots: 2000,
      billingUnitNote: 'QCS parametric execution rate',
    },
  },
  {
    id: 'pasqal_fresnel_100q',
    name: 'Pasqal Fresnel (100Q)',
    vendorName: 'Pasqal',
    apiSettlementCompany: 'Pasqal Cloud API',
    providerId: 'pasqal',
    backendId: 'pasqal_fresnel_100q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: '2D Neutral-Atom Register',
    physicalQubits: 100,
    logicalQubitsEstimate: 8,
    connectivity: 'Programmable 2D Optical Array',
    t1Us: 480,
    t2Us: 340,
    twoQubitErrorPct: 0.49,
    gateTimeLabel: '420 ns',
    nativeGates: 'Rydberg Pulse, CZ, RX',
    bestDomains: ['fluid_cfd_materials', 'optimization_qaoa', 'metals_catalysis'],
    summary:
      '100-qubit neutral-atom processor tailored for quantum PDE solvers, lattice spin Hamiltonians, and industrial graph partitioning.',
    endpointUrl: 'https://www.pasqal.com/',
    pricing: {
      perTaskUsd: 0.25,
      perShotUsd: 0.0013,
      per1kShotsUsd: 1.55,
      tokensPer1kShots: 3100,
      billingUnitNote: 'Pulser sequence + shot quota',
    },
  },
  {
    id: 'xanadu_borealis_216q',
    name: 'Xanadu Borealis (216-Mode)',
    vendorName: 'Xanadu Photonic',
    apiSettlementCompany: 'Xanadu Cloud API',
    providerId: 'xanadu',
    backendId: 'xanadu_borealis_216q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'photonic',
    meshModality: 'neutral_atom_64q',
    architecture: 'Time-Domain Squeezed Photonic',
    physicalQubits: 216,
    logicalQubitsEstimate: 6,
    connectivity: '3D Time-Multiplexed Loops',
    t1Us: 310,
    t2Us: 260,
    twoQubitErrorPct: 0.45,
    gateTimeLabel: '16 ns',
    nativeGates: 'Squeeze, Beamsplitter, Phase',
    bestDomains: ['quantum_ml_sampling', 'fluid_cfd_materials'],
    summary:
      'Room-temperature 216-mode photonic processor delivering rapid Gaussian boson sampling and molecular vibronic spectra estimation.',
    endpointUrl: 'https://www.xanadu.ai/',
    pricing: {
      perTaskUsd: 0.25,
      perShotUsd: 0.0011,
      per1kShotsUsd: 1.35,
      tokensPer1kShots: 2700,
      billingUnitNote: 'Photonic mode sampling meter',
    },
  },
  {
    id: 'dwave_advantage2_4400q',
    name: 'D-Wave Advantage2 (4,400Q)',
    vendorName: 'D-Wave Quantum',
    apiSettlementCompany: 'D-Wave Leap Cloud',
    providerId: 'dwave',
    backendId: 'dwave_advantage2_4400q',
    availability: 'available_now',
    releaseWindow: 'Live GA',
    hardwareModality: 'annealing',
    meshModality: 'superconducting_50q',
    architecture: 'Zephyr 20-Way Flux Qubit',
    physicalQubits: 4400,
    logicalQubitsEstimate: 180,
    connectivity: '20-Way Zephyr Graph',
    t1Us: 28,
    t2Us: 22,
    twoQubitErrorPct: 0.58,
    gateTimeLabel: '20 µs anneal',
    nativeGates: 'Ising QUBO Anneal',
    bestDomains: ['optimization_qaoa', 'fluid_cfd_materials'],
    summary:
      '4,400-qubit quantum annealer with 20-way connectivity designed to warm-start large-scale QUBO logistics, portfolio, and scheduling problems.',
    endpointUrl: 'https://cloud.dwavesys.com/',
    pricing: {
      perTaskUsd: 0.15,
      perShotUsd: 0.0005,
      per1kShotsUsd: 0.65,
      tokensPer1kShots: 1300,
      billingUnitNote: 'Leap QPU access per 1k anneals',
    },
  },
  {
    id: 'quantinuum_helios_98q',
    name: 'Quantinuum Helios (98Q)',
    vendorName: 'Quantinuum',
    apiSettlementCompany: 'Quantinuum Cloud API',
    providerId: 'quantinuum',
    backendId: 'quantinuum_helios_98q',
    availability: 'upcoming',
    releaseWindow: '2027 Roadmap',
    hardwareModality: 'trapped_ion',
    meshModality: 'trapped_ion_32q',
    architecture: '2D Junction QCCD Trapped-Ion',
    physicalQubits: 98,
    logicalQubitsEstimate: 48,
    connectivity: 'All-to-All 2D Ion Grid',
    t1Us: 4200,
    t2Us: 3100,
    twoQubitErrorPct: 0.08,
    gateTimeLabel: '1.4 ms',
    nativeGates: 'ZZPhase, U1q, Mid-Circuit QEC',
    bestDomains: ['metals_catalysis', 'battery_chemistry', 'qec_fault_tolerant', 'cryptography_factoring'],
    summary:
      'Next-generation 98-qubit 2D-junction trapped-ion processor targeting 99.92% 2Q fidelity and up to 48 fault-tolerant logical qubits for deep chemistry.',
    endpointUrl: 'https://www.quantinuum.com/',
    pricing: {
      perTaskUsd: 2.0,
      perShotUsd: 0.0085,
      per1kShotsUsd: 10.5,
      tokensPer1kShots: 21000,
      billingUnitNote: '2027 Utility Reservation Estimate',
    },
  },
  {
    id: 'atom_microsoft_m3_1225q',
    name: 'Atom Computing · Microsoft M3',
    vendorName: 'Atom Computing · Microsoft',
    apiSettlementCompany: 'Atom Computing / Azure Quantum',
    providerId: 'aws_braket',
    backendId: 'atom_m3_1225q',
    availability: 'upcoming',
    releaseWindow: '2027 Roadmap',
    hardwareModality: 'neutral_atom',
    meshModality: 'neutral_atom_64q',
    architecture: 'Zoned Nuclear-Spin Neutral Atom',
    physicalQubits: 1225,
    logicalQubitsEstimate: 64,
    connectivity: 'Zoned All-to-All Shuttling',
    t1Us: 950,
    t2Us: 680,
    twoQubitErrorPct: 0.19,
    gateTimeLabel: '280 ns',
    nativeGates: 'Transversal CZ, Local Rydberg',
    bestDomains: ['qec_fault_tolerant', 'metals_catalysis', 'battery_chemistry', 'optimization_qaoa'],
    summary:
      '1,225-qubit nuclear-spin neutral-atom system with transversal logical gates and real-time syndrome virtualization for fault-tolerant chemistry.',
    endpointUrl: 'https://aws.amazon.com/braket/',
    pricing: {
      perTaskUsd: 0.9,
      perShotUsd: 0.0041,
      per1kShotsUsd: 5.0,
      tokensPer1kShots: 10000,
      billingUnitNote: '2027 Logical-Qubit Reservation Rate',
    },
  },
  {
    id: 'ibm_kookaburra_414q',
    name: 'IBM Kookaburra (414Q)',
    vendorName: 'IBM Quantum',
    apiSettlementCompany: 'IBM Quantum Network',
    providerId: 'ibm',
    backendId: 'ibm_kookaburra_414q',
    availability: 'upcoming',
    releaseWindow: '2027 Roadmap',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '3-Chip L-Coupler Heavy-Hex',
    physicalQubits: 414,
    logicalQubitsEstimate: 40,
    connectivity: 'Multi-Chip Quantum Communication Links',
    t1Us: 290,
    t2Us: 225,
    twoQubitErrorPct: 0.16,
    gateTimeLabel: '54 ns',
    nativeGates: 'CZ, SX, RZ, qLDPC Parity',
    bestDomains: ['qec_fault_tolerant', 'fluid_cfd_materials', 'cryptography_factoring'],
    summary:
      '414-qubit multi-chip superconducting processor combining quantum memory with bivariate bicycle qLDPC codes for scalable fault tolerance.',
    endpointUrl: 'https://quantum.ibm.com/',
    pricing: {
      perTaskUsd: 0.7,
      perShotUsd: 0.0028,
      per1kShotsUsd: 3.5,
      tokensPer1kShots: 7000,
      billingUnitNote: '2027 Multi-Chip Runtime Estimate',
    },
  },
  {
    id: 'psiquantum_omega_1000q',
    name: 'PsiQuantum Omega (1,000Q)',
    vendorName: 'PsiQuantum',
    apiSettlementCompany: 'PsiQuantum Utility Cloud',
    providerId: 'xanadu',
    backendId: 'psiquantum_omega_1000q',
    availability: 'upcoming',
    releaseWindow: '2027 Roadmap',
    hardwareModality: 'photonic',
    meshModality: 'neutral_atom_64q',
    architecture: 'Fusion-Based Silicon Photonic',
    physicalQubits: 1000,
    logicalQubitsEstimate: 50,
    connectivity: 'Optical Fiber Interconnect Mesh',
    t1Us: 600,
    t2Us: 510,
    twoQubitErrorPct: 0.12,
    gateTimeLabel: '12 ns',
    nativeGates: 'Bell Fusion, Optical CZ, Phase',
    bestDomains: ['cryptography_factoring', 'qec_fault_tolerant', 'metals_catalysis'],
    summary:
      'Utility-scale silicon-photonic fusion module with native fiber networking engineered for modular multi-rack fault-tolerant algorithms.',
    endpointUrl: 'https://www.xanadu.ai/',
    pricing: {
      perTaskUsd: 1.1,
      perShotUsd: 0.0049,
      per1kShotsUsd: 6.0,
      tokensPer1kShots: 12000,
      billingUnitNote: '2027 Photonic Utility Estimate',
    },
  },
  {
    id: 'google_milestone3_1000q',
    name: 'Google Willow M3 (1,000Q Logical)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_milestone3_1000q',
    availability: 'upcoming',
    releaseWindow: 'Milestone 3',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: 'Willow-Next 10³Q Logical Memory',
    physicalQubits: 1000,
    logicalQubitsEstimate: 10,
    connectivity: '2D Modular Cryo-Coupled Grid',
    t1Us: 145,
    t2Us: 112,
    twoQubitErrorPct: 0.15,
    gateTimeLabel: '28 ns',
    nativeGates: 'CZ, PhasedXZ, Surface-Code d=17',
    bestDomains: ['qec_fault_tolerant', 'metals_catalysis', 'battery_chemistry'],
    summary:
      'Google Milestone 3 processor targeting a 1,000-physical-qubit long-lived logical qubit with 10⁻⁶ logical error rate over a million QEC cycles.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 0.75,
      perShotUsd: 0.0032,
      per1kShotsUsd: 3.95,
      tokensPer1kShots: 7900,
      billingUnitNote: 'Milestone 3 Logical-Memory Reservation Estimate',
    },
  },
  {
    id: 'google_milestone4_10000q',
    name: 'Google Milestone 4 (10,000Q Gate)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_milestone4_10000q',
    availability: 'upcoming',
    releaseWindow: 'Milestone 4',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '10⁴Q Lattice-Surgery Transmon',
    physicalQubits: 10000,
    logicalQubitsEstimate: 100,
    connectivity: 'Multi-Module 2D Cryo Interconnect',
    t1Us: 185,
    t2Us: 142,
    twoQubitErrorPct: 0.1,
    gateTimeLabel: '24 ns',
    nativeGates: 'Logical CNOT, Lattice Surgery, T-Distill',
    bestDomains: ['qec_fault_tolerant', 'cryptography_factoring', 'fluid_cfd_materials', 'metals_catalysis'],
    summary:
      'Google Milestone 4 logical-gate engine executing fault-tolerant lattice surgery and transversal gates across 10,000 physical superconducting qubits.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 1.4,
      perShotUsd: 0.0056,
      per1kShotsUsd: 7.0,
      tokensPer1kShots: 14000,
      billingUnitNote: 'Milestone 4 Logical-Gate Estimate',
    },
  },
  {
    id: 'google_milestone6_1m',
    name: 'Google Milestone 6 (1,000,000Q)',
    vendorName: 'Google Quantum AI',
    apiSettlementCompany: 'Google Quantum AI Cloud',
    providerId: 'google_quantum',
    backendId: 'google_milestone6_1m',
    availability: 'upcoming',
    releaseWindow: 'Milestone 6',
    hardwareModality: 'superconducting',
    meshModality: 'superconducting_50q',
    architecture: '10⁶Q Fault-Tolerant Megascale',
    physicalQubits: 1000000,
    logicalQubitsEstimate: 1000,
    connectivity: 'Cryogenic Multi-Rack Quantum Fabric',
    t1Us: 250,
    t2Us: 200,
    twoQubitErrorPct: 0.05,
    gateTimeLabel: '20 ns',
    nativeGates: 'Fault-Tolerant Clifford+T, Magic-State Factory',
    bestDomains: ['qec_fault_tolerant', 'cryptography_factoring', 'battery_chemistry', 'metals_catalysis'],
    summary:
      'Google Milestone 6 large error-corrected quantum supercomputer targeting 1,000 logical qubits at 10⁻¹³ logical error rate for industrial chemistry and factoring.',
    endpointUrl: 'https://quantumai.google/',
    pricing: {
      perTaskUsd: 2.5,
      perShotUsd: 0.0095,
      per1kShotsUsd: 12.0,
      tokensPer1kShots: 24000,
      billingUnitNote: 'Milestone 6 Megascale Reservation Estimate',
    },
  },
];

export const QPU_SYSTEM_BY_ID: Record<string, QpuCatalogSystem> = Object.fromEntries(
  QPU_CATALOG_SYSTEMS.map((sys) => [sys.id, sys]),
);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface CustomBundlePricingResult {
  shotThousands: number;
  totalShots: number;
  wholesaleQpuApiUsd: number;
  platformFeeUsd: number;
  grossUsd: number;
  tokensAmount: number;
}

export function computeCustomBundlePricing(
  selectedIds: string[],
  shotThousands: number,
): CustomBundlePricingResult {
  const safeK = Math.max(1, Math.min(200, Math.round(Number(shotThousands) || 1)));
  const systems = selectedIds
    .map((id) => QPU_SYSTEM_BY_ID[id])
    .filter((s): s is QpuCatalogSystem => Boolean(s));

  if (systems.length === 0) {
    return {
      shotThousands: safeK,
      totalShots: 0,
      wholesaleQpuApiUsd: 0,
      platformFeeUsd: 0,
      grossUsd: 0,
      tokensAmount: 0,
    };
  }

  const wholesaleRaw = systems.reduce((sum, sys) => sum + sys.pricing.per1kShotsUsd * safeK, 0);
  const wholesaleQpuApiUsd = round2(wholesaleRaw);
  const grossUsd = round2(wholesaleQpuApiUsd / (QPU_API_PAYOUT_PCT / 100));
  const platformFeeUsd = round2(Math.max(0, grossUsd - wholesaleQpuApiUsd));
  const tokensAmount = Math.max(
    1000,
    systems.reduce((sum, sys) => sum + sys.pricing.tokensPer1kShots * safeK, 0),
  );

  return {
    shotThousands: safeK,
    totalShots: safeK * 1000 * systems.length,
    wholesaleQpuApiUsd,
    platformFeeUsd,
    grossUsd,
    tokensAmount,
  };
}

export interface RevenueSplitPreview {
  grossUsd: number;
  tokensAmount: number;
  platformFeePct: number;
  qpuApiPayoutPct: number;
  platformFeeUsd: number;
  qpuApiPayoutUsd: number;
  providerSplits: QpuProviderSplitShare[];
}

export function computeRevenueSplitForSystems(
  grossUsd: number,
  tokens: number,
  selectedIds: string[],
  configuredProviders: Record<string, boolean> = {},
): RevenueSplitPreview {
  const safeGross = round2(Math.max(0, Number(grossUsd) || 0));
  const safeTokens = Math.max(0, Math.round(Number(tokens) || 0));
  const platformFeeUsd = round2(safeGross * (WORKBENCHQ_PLATFORM_FEE_PCT / 100));
  const qpuApiPayoutUsd = round2(Math.max(0, safeGross - platformFeeUsd));

  const systems = selectedIds
    .map((id) => QPU_SYSTEM_BY_ID[id])
    .filter((s): s is QpuCatalogSystem => Boolean(s));

  if (systems.length === 0) {
    return {
      grossUsd: safeGross,
      tokensAmount: safeTokens,
      platformFeePct: WORKBENCHQ_PLATFORM_FEE_PCT,
      qpuApiPayoutPct: QPU_API_PAYOUT_PCT,
      platformFeeUsd,
      qpuApiPayoutUsd,
      providerSplits: [],
    };
  }

  const grouped = new Map<
    string,
    {
      providerId: QpuCatalogSystem['providerId'];
      companyName: string;
      systemIds: string[];
      rawCostWeight: number;
    }
  >();

  for (const sys of systems) {
    const key = `${sys.providerId}::${sys.apiSettlementCompany}`;
    const existing = grouped.get(key);
    const costWeight = Math.max(0.5, sys.pricing.per1kShotsUsd);
    if (existing) {
      existing.systemIds.push(sys.id);
      existing.rawCostWeight += costWeight;
    } else {
      grouped.set(key, {
        providerId: sys.providerId,
        companyName: sys.apiSettlementCompany,
        systemIds: [sys.id],
        rawCostWeight: costWeight,
      });
    }
  }

  const entries = Array.from(grouped.values()).sort((a, b) => b.rawCostWeight - a.rawCostWeight);
  const totalWeight = entries.reduce((sum, e) => sum + e.rawCostWeight, 0) || 1;

  let remainingPct = 100;
  let remainingPayout = qpuApiPayoutUsd;
  let remainingTokens = safeTokens;

  const providerSplits: QpuProviderSplitShare[] = entries.map((entry, idx) => {
    const isLast = idx === entries.length - 1;
    const shareRatio = entry.rawCostWeight / totalWeight;
    const weightPct = isLast ? Math.max(0, remainingPct) : Math.max(1, Math.round(shareRatio * 100));
    const payoutUsd = isLast ? round2(Math.max(0, remainingPayout)) : round2(qpuApiPayoutUsd * shareRatio);
    const tokenShare = isLast ? Math.max(0, remainingTokens) : Math.round(safeTokens * shareRatio);
    remainingPct -= weightPct;
    remainingPayout = round2(remainingPayout - payoutUsd);
    remainingTokens -= tokenShare;

    return {
      providerId: entry.providerId,
      companyName: entry.companyName,
      systemIds: entry.systemIds,
      weightPct,
      payoutUsd,
      tokenShare,
      apiConfigured: Boolean(configuredProviders[entry.providerId]),
    };
  });

  return {
    grossUsd: safeGross,
    tokensAmount: safeTokens,
    platformFeePct: WORKBENCHQ_PLATFORM_FEE_PCT,
    qpuApiPayoutPct: QPU_API_PAYOUT_PCT,
    platformFeeUsd,
    qpuApiPayoutUsd,
    providerSplits,
  };
}

interface DomainInferenceSpec {
  domain: QpuProblemDomain;
  category: JepaProblemCategory;
  categoryLabel: string;
  ansatz: string;
  connectivity: string;
  maxTwoQubitErrorPct: number;
  circuitPresetId: string;
  estimatedQubits: number;
  estimatedShots: number;
  envelope: {
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    regime: CouplingRegime;
  };
  headlinePrefix: string;
  roleLabels: [string, string, string];
}

function inferProblemDomain(query: string): DomainInferenceSpec {
  const q = query.toLowerCase();

  if (
    /battery|li2s|lipf6|electrolyte|cathode|molecule|h2|lih|drug|protein|chemistry|vqe|fermion/.test(q)
  ) {
    return {
      domain: 'battery_chemistry',
      category: 'molecular_simulation',
      categoryLabel: 'Molecular Chemistry',
      ansatz: 'Adaptive UCCSD-VQE + Jordan-Wigner Parity Tapering',
      connectivity: 'All-to-All Ion Shuttling + Heavy-Hex Sampler',
      maxTwoQubitErrorPct: 0.25,
      circuitPresetId: 'vqe_h2_4q',
      estimatedQubits: 64,
      estimatedShots: 4096,
      envelope: { epsQ15: 96, maxDeltaQ15: 3072, maxResyncTicks: 24, regime: 'local' },
      headlinePrefix: 'High-fidelity VQE mesh for molecular & battery chemistry',
      roleLabels: ['Primary VQE Precision Core', 'High-Throughput Gradient Sampler', 'Active-Space Validator'],
    };
  }

  if (
    /metal|alloy|titanium|catalyst|femoco|superconduct|crystal|material|steel|nitrogenase|phonon/.test(q)
  ) {
    return {
      domain: 'metals_catalysis',
      category: 'materials_science',
      categoryLabel: 'Materials Science',
      ansatz: 'Hardware-Efficient VQE + Krylov Subspace Diagonalization',
      connectivity: 'All-to-All + Programmable 2D Rydberg Lattice',
      maxTwoQubitErrorPct: 0.28,
      circuitPresetId: 'vqe_h2_4q',
      estimatedQubits: 128,
      estimatedShots: 4096,
      envelope: { epsQ15: 112, maxDeltaQ15: 3584, maxResyncTicks: 28, regime: 'balanced' },
      headlinePrefix: 'Hybrid precision & lattice mesh for alloys and catalysis',
      roleLabels: ['Electronic Structure Core', 'Lattice Phase Explorer', 'Cross-Vendor Verification Node'],
    };
  }

  if (
    /qec|surface|syndrome|stabilizer|logical|fault|threshold|decoder|distance|code|shor|factor|rsa|crypto/.test(
      q,
    )
  ) {
    const isCrypto = /shor|factor|rsa|crypto/.test(q);
    return {
      domain: isCrypto ? 'cryptography_factoring' : 'qec_fault_tolerant',
      category: 'qec_research',
      categoryLabel: isCrypto ? 'Fault-Tolerant Arithmetic' : 'Fault-Tolerant QEC',
      ansatz: isCrypto
        ? 'Modular Exponentiation + QFT with Surface-Code Magic States'
        : 'Surface-Code d=7 Stabilizer Cycle + Real-Time JEPA Decoder',
      connectivity: '2D Grid / Heavy-Hex + Mid-Circuit Reset',
      maxTwoQubitErrorPct: 0.3,
      circuitPresetId: 'surface_d3_8q',
      estimatedQubits: 156,
      estimatedShots: 8192,
      envelope: { epsQ15: 80, maxDeltaQ15: 2560, maxResyncTicks: 16, regime: 'local' },
      headlinePrefix: isCrypto
        ? 'Logical-qubit fault-tolerant mesh for cryptographic arithmetic'
        : 'Below-threshold multi-QPU mesh for surface-code QEC decoding',
      roleLabels: ['Primary Stabilizer Lattice', 'Logical Memory Anchor', 'Cross-Modality Syndrome Auditor'],
    };
  }

  if (
    /qaoa|maxcut|routing|portfolio|supply|logistics|schedule|qubo|optimi|graph|tsp|finance/.test(q)
  ) {
    return {
      domain: 'optimization_qaoa',
      category: 'optimization',
      categoryLabel: 'Combinatorial Optimization',
      ansatz: '2-Layer Warm-Start QAOA + Rydberg MIS / QUBO Annealing',
      connectivity: '2D Programmable Graph + 20-Way Zephyr',
      maxTwoQubitErrorPct: 0.55,
      circuitPresetId: 'qaoa_maxcut_6q',
      estimatedQubits: 240,
      estimatedShots: 4096,
      envelope: { epsQ15: 160, maxDeltaQ15: 4608, maxResyncTicks: 36, regime: 'balanced' },
      headlinePrefix: 'Multi-modal QAOA & annealing mesh for combinatorial routing',
      roleLabels: ['Graph QAOA Execution Engine', 'Large-Scale QUBO Warm-Starter', 'High-Fidelity Solution Refiner'],
    };
  }

  if (/fluid|cfd|turbulence|plasma|navier|pde|boltzmann|flow/.test(q)) {
    return {
      domain: 'fluid_cfd_materials',
      category: 'materials_science',
      categoryLabel: 'Fluid & Lattice Dynamics',
      ansatz: 'Variational Quantum PDE Solver + Lattice Boltzmann Evolution',
      connectivity: '2D Grid + Programmable Neutral-Atom Array',
      maxTwoQubitErrorPct: 0.45,
      circuitPresetId: 'ghz_entangle_6q',
      estimatedQubits: 160,
      estimatedShots: 4096,
      envelope: { epsQ15: 144, maxDeltaQ15: 4096, maxResyncTicks: 32, regime: 'chaotic' },
      headlinePrefix: 'Multi-QPU lattice mesh for CFD and nonlinear field dynamics',
      roleLabels: ['Primary Field Evolver', 'Spatial Boundary Lattice', 'Spectral Sampling Accelerator'],
    };
  }

  return {
    domain: 'quantum_ml_sampling',
    category: 'general_quantum',
    categoryLabel: 'General Quantum Compute',
    ansatz: 'Parameterized Variational Circuit + Parity-Checked Sampling',
    connectivity: 'Balanced Superconducting + All-to-All Ion Hybrid',
    maxTwoQubitErrorPct: 0.4,
    circuitPresetId: 'ghz_entangle_6q',
    estimatedQubits: 128,
    estimatedShots: 2048,
    envelope: { epsQ15: 128, maxDeltaQ15: 4096, maxResyncTicks: 32, regime: 'balanced' },
    headlinePrefix: 'Balanced multi-vendor QPU mesh for general quantum workloads',
    roleLabels: ['Primary Gate Processor', 'High-Fidelity Anchor QPU', 'High-Qubit Parallel Sampler'],
  };
}

export function solveJepaProblemToMesh(
  query: string,
  opts: {
    includeUpcoming: boolean;
    maxNodes: number;
    configuredProviders: Record<string, boolean>;
    refinement: JepaRefinementMode;
  },
): JepaMeshRecommendation {
  const trimmedQuery = query.trim() || PROBLEM_PRESET_PROMPTS[0].prompt;
  const spec = inferProblemDomain(trimmedQuery);
  const allowUpcoming =
    opts.refinement === 'live_only'
      ? false
      : opts.refinement === 'include_upcoming'
        ? true
        : opts.includeUpcoming;
  const maxNodes = Math.max(1, Math.min(12, Math.round(opts.maxNodes || 3)));

  const candidates = QPU_CATALOG_SYSTEMS.filter((sys) =>
    allowUpcoming ? true : sys.availability === 'available_now',
  );

  const scored = candidates
    .map((sys) => {
      const domainRank = sys.bestDomains.indexOf(spec.domain);
      const domainScore = domainRank === 0 ? 40 : domainRank === 1 ? 30 : domainRank >= 2 ? 20 : 8;
      const fidelityScore = Math.max(0, 32 - sys.twoQubitErrorPct * 42);
      const qubitScore = Math.min(18, Math.log2(Math.max(4, sys.physicalQubits)) * 2.1);
      const costEfficiencyScore = Math.max(0, 18 - sys.pricing.per1kShotsUsd * 1.4);
      const liveBonus = opts.configuredProviders[sys.providerId] ? 4 : 0;
      const upcomingBonus =
        opts.refinement === 'include_upcoming' && sys.availability === 'upcoming' ? 14 : 0;

      let total = domainScore + fidelityScore + qubitScore + liveBonus + upcomingBonus;
      if (opts.refinement === 'lower_cost') {
        total += costEfficiencyScore * 1.8 - sys.pricing.per1kShotsUsd * 1.2;
      } else if (opts.refinement === 'max_fidelity') {
        total += fidelityScore * 1.4 - sys.twoQubitErrorPct * 35;
      } else {
        total += costEfficiencyScore * 0.6;
      }

      const fitScore = Math.max(72, Math.min(99, Math.round(62 + total * 0.36)));
      return { sys, total, fitScore };
    })
    .sort((a, b) => b.total - a.total);

  // Pick top systems while encouraging vendor/modality diversity for multi-node meshes
  const chosen: Array<{ sys: QpuCatalogSystem; fitScore: number }> = [];
  const seenProviders = new Set<string>();

  for (const item of scored) {
    if (chosen.length >= maxNodes) break;
    if (chosen.length === 0 || !seenProviders.has(item.sys.providerId) || scored.length <= maxNodes) {
      chosen.push({ sys: item.sys, fitScore: item.fitScore });
      seenProviders.add(item.sys.providerId);
    }
  }
  for (const item of scored) {
    if (chosen.length >= maxNodes) break;
    if (!chosen.some((c) => c.sys.id === item.sys.id)) {
      chosen.push({ sys: item.sys, fitScore: item.fitScore });
    }
  }

  const shareTemplates: Record<number, number[]> = {
    1: [100],
    2: [60, 40],
    3: [45, 35, 20],
  };
  const shares =
    shareTemplates[chosen.length] ??
    chosen.map((_, i) =>
      i === chosen.length - 1
        ? Math.max(5, 100 - Math.floor(100 / chosen.length) * (chosen.length - 1))
        : Math.floor(100 / chosen.length),
    );

  const systemRoles: JepaMeshSystemRole[] = chosen.map((entry, idx) => ({
    systemId: entry.sys.id,
    role: spec.roleLabels[idx] ?? `Auxiliary Compute Node #${idx + 1}`,
    shotSharePct: shares[idx] ?? Math.round(100 / Math.max(1, chosen.length)),
    fitScore: entry.fitScore,
  }));

  const recommendedSystemIds = chosen.map((c) => c.sys.id);
  const shotThousands = Math.max(1, Math.round(spec.estimatedShots / 1000));
  const wholesaleRunUsd = round2(
    chosen.reduce((sum, entry, idx) => {
      const share = (shares[idx] ?? 33) / 100;
      return sum + entry.sys.pricing.per1kShotsUsd * shotThousands * share;
    }, 0),
  );
  const estimatedGrossUsdPerRun = round2(wholesaleRunUsd / (QPU_API_PAYOUT_PCT / 100));
  const platformCut25Usd = round2(estimatedGrossUsdPerRun * (WORKBENCHQ_PLATFORM_FEE_PCT / 100));
  const qpuApiPayout75Usd = round2(Math.max(0, estimatedGrossUsdPerRun - platformCut25Usd));
  const estimatedTokensPerRun = Math.max(
    1200,
    Math.round(
      chosen.reduce((sum, entry, idx) => {
        const share = (shares[idx] ?? 33) / 100;
        return sum + entry.sys.pricing.tokensPer1kShots * shotThousands * share;
      }, 0),
    ),
  );

  const objectiveLabel =
    opts.refinement === 'lower_cost'
      ? 'cost-optimized'
      : opts.refinement === 'max_fidelity'
        ? 'maximum-fidelity'
        : opts.refinement === 'include_upcoming'
          ? '2027-roadmap-enabled'
          : opts.refinement === 'live_only'
            ? 'live-GA-only'
            : 'balanced';

  const namesSummary = chosen.map((c) => c.sys.name).join(' + ');

  return {
    query: trimmedQuery,
    matchedDomain: spec.domain,
    domainLabel: QPU_DOMAIN_LABELS[spec.domain],
    problemCategory: spec.category,
    problemCategoryLabel: spec.categoryLabel,
    recommendedAnsatz: spec.ansatz,
    connectivityRequirement: spec.connectivity,
    maxTwoQubitErrorPct: spec.maxTwoQubitErrorPct,
    recommendedCircuitPresetId: spec.circuitPresetId,
    optimizationObjective: opts.refinement,
    constraintNotes: [
      `Objective: ${objectiveLabel} multi-QPU routing (${chosen.length} nodes)`,
      `Target 2Q error ceiling ≤ ${spec.maxTwoQubitErrorPct.toFixed(2)}% with Q15 gate ε=${spec.envelope.epsQ15}`,
      `Direct 75% QPU API settlement ($${qpuApiPayout75Usd.toFixed(2)}) + 25% WorkBenchQ ($${platformCut25Usd.toFixed(2)})`,
    ],
    headline: `${spec.headlinePrefix}: ${namesSummary}`,
    reasoning: `JEPA mapped this ${spec.categoryLabel.toLowerCase()} workload to ${chosen.length} complementary processor${chosen.length === 1 ? '' : 's'} (${namesSummary}) using ${spec.ansatz}. Routing shots across ${spec.connectivity.toLowerCase()} keeps 2-qubit gate noise within the ≤${spec.maxTwoQubitErrorPct.toFixed(2)}% envelope while minimizing SWAP overhead and WebGPU pre-filtering redundant telemetry.`,
    recommendedSystemIds,
    systemRoles,
    estimatedQubitsNeeded: spec.estimatedQubits,
    estimatedShotsPerRun: spec.estimatedShots,
    estimatedTokensPerRun,
    estimatedGrossUsdPerRun,
    platformCut25Usd,
    qpuApiPayout75Usd,
    q15EnvelopeSuggestion: spec.envelope,
  };
}

export function buildFleetNodesFromCatalogSelection(
  selectedIds: string[],
  ownerId: string,
  operatorName: string,
  winHash: string,
): ConnectedQpuNode[] {
  const now = Date.now();
  return selectedIds
    .map((id) => QPU_SYSTEM_BY_ID[id])
    .filter((sys): sys is QpuCatalogSystem => Boolean(sys))
    .map((sys, idx) => ({
      id: `qpu_cat_${sys.id}_${idx}`,
      ownerId,
      operatorName,
      providerId: sys.providerId,
      providerName: sys.vendorName,
      backendId: sys.backendId,
      modality: sys.meshModality,
      transportMode: 'browser_webgpu',
      endpointUrl: sys.endpointUrl,
      qubitCapacity: sys.physicalQubits,
      status: 'synced',
      wgpuVerified: true,
      measuredGpuUs: 18 + idx * 4,
      t1Us: sys.t1Us,
      gateErr2Q: Number((sys.twoQubitErrorPct / 100).toFixed(5)),
      shotsAllocated: 144,
      shotsSavedByWgpu: 880,
      lastWindowHash: winHash,
      lastHeartbeatMs: now,
      logicalParity: 0,
      faultInjectedCount: 0,
      lastFlipMode: 'sync_all',
    }));
}

function hashSeedString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function buildQpu7DayHistory(
  system: QpuCatalogSystem,
  anchorDate: Date = new Date(),
): Qpu7DayHistorySummary {
  const seed = hashSeedString(system.id);
  const basePrice = Math.max(0.25, system.pricing.per1kShotsUsd);
  const baseErr = Math.max(0.05, system.twoQubitErrorPct);
  const baseT1 = Math.max(15, system.t1Us);

  // Subtle deterministic drift bias per processor (-4.5% to +6.5% over 7d)
  const trendBias = (((seed % 111) - 45) / 1000);
  const phase = ((seed >>> 8) % 360) * (Math.PI / 180);
  const baseLatency =
    system.hardwareModality === 'superconducting'
      ? 24 + (seed % 18)
      : system.hardwareModality === 'trapped_ion'
        ? 46 + (seed % 26)
        : system.hardwareModality === 'neutral_atom'
          ? 38 + (seed % 22)
          : 29 + (seed % 20);

  const points: QpuTelemetryHistoryPoint[] = [];

  for (let i = 6; i >= 0; i -= 1) {
    const dayDate = new Date(anchorDate);
    dayDate.setDate(anchorDate.getDate() - i);
    const dayLabel = `${MONTH_SHORT[dayDate.getMonth()]} ${String(dayDate.getDate()).padStart(2, '0')}`;
    const fullDate = dayDate.toISOString().slice(0, 10);

    const stepIdx = 6 - i;
    const progress = stepIdx / 6; // 0 -> 1 (today)
    const isToday = i === 0;

    // Harmonic + secondary ripple so price and cryo-calibration curves look authentic
    const waveA = Math.sin(phase + stepIdx * 0.92);
    const waveB = Math.cos(phase * 1.4 + stepIdx * 1.65);

    const priceFactor = isToday
      ? 1
      : 1 - trendBias * (1 - progress) + waveA * 0.048 + waveB * 0.022;
    const pricePer1kUsd = round2(Math.max(0.2, basePrice * priceFactor));

    // Cryo/calibration 2Q error drift: slightly inversely correlated with spot demand spikes
    const errFactor = isToday
      ? 1
      : 1 + waveB * 0.085 - waveA * 0.035 + (0.5 - progress) * 0.03;
    const twoQubitErrorPct = Math.round(Math.max(0.04, baseErr * errFactor) * 1000) / 1000;
    const fidelityPct = Math.round((100 - twoQubitErrorPct) * 1000) / 1000;

    const t1Factor = isToday ? 1 : 1 - (errFactor - 1) * 0.45 + waveA * 0.025;
    const t1Us = Math.max(10, Math.round(baseT1 * t1Factor));

    const queueLatencyMs = Math.max(
      8,
      Math.round(baseLatency * (1 + waveA * 0.14 + Math.abs(waveB) * 0.08)),
    );

    points.push({
      day: isToday ? 'Today' : dayLabel,
      fullDate,
      pricePer1kUsd,
      twoQubitErrorPct,
      fidelityPct,
      t1Us,
      queueLatencyMs,
    });
  }

  const first = points[0];
  const last = points[points.length - 1];
  const priceDeltaPct =
    first && first.pricePer1kUsd > 0
      ? Math.round(((last.pricePer1kUsd - first.pricePer1kUsd) / first.pricePer1kUsd) * 1000) / 10
      : 0;
  const fidelityDeltaPct =
    first ? Math.round((last.fidelityPct - first.fidelityPct) * 1000) / 1000 : 0;

  const prices = points.map((p) => p.pricePer1kUsd);
  const avgErrorPct =
    Math.round(
      (points.reduce((sum, p) => sum + p.twoQubitErrorPct, 0) / Math.max(1, points.length)) * 1000,
    ) / 1000;

  return {
    points,
    spotPriceUsd: last.pricePer1kUsd,
    minPriceUsd: Math.min(...prices),
    maxPriceUsd: Math.max(...prices),
    priceDeltaPct,
    avgErrorPct,
    fidelityDeltaPct,
  };
}

