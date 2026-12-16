import type { CouplingRegime, ModalityKind } from '../types/workbench.ts';
import { provedMaxResyncTicks } from './q15.ts';

export type QuantumMasteryDomainId =
  | 'chemistry_molecular'
  | 'pharma_biophysics'
  | 'materials_cleantech'
  | 'condensed_matter'
  | 'combinatorial_opt'
  | 'financial_engineering'
  | 'quantum_ml'
  | 'math_pde_crypto'
  | 'open_systems_mitigation'
  | 'ftqc_2050_horizon';

export type QuantumMasteryEra = 'near_term_hybrid' | 'ftqc_2050';
export type QuantumMasteryRoadmapStatus = 'active_roadmap' | 'research_horizon';

export type QasmArchetype =
  | 'vqe_uccsd'
  | 'pes_gradient'
  | 'qaoa_maxcut'
  | 'xy_ring_mixer'
  | 'adiabatic_anneal'
  | 'qpe_eigen'
  | 'qft_shor'
  | 'grover_amp_est'
  | 'trotter_hubbard'
  | 'topological_braid'
  | 'lindblad_open'
  | 'shadow_zne_pec'
  | 'qml_kernel'
  | 'hhl_pde'
  | 'ftqc_lattice_surgery';

export interface QuantumMasteryDomainMeta {
  id: QuantumMasteryDomainId;
  index: number;
  label: string;
  shortLabel: string;
  era: QuantumMasteryEra;
  tagline: string;
  defaultModality: ModalityKind;
  defaultRegime: CouplingRegime;
}

export interface QuantumMasteryCapability {
  id: string;
  number: number; // 1..100
  domainId: QuantumMasteryDomainId;
  era: QuantumMasteryEra;
  roadmapStatus: QuantumMasteryRoadmapStatus;
  noLiveCodePathReason?: string;
  title: string;
  summary: string;
  algorithm: string;
  formulation: string;
  resourceScaling: string;
  modality: ModalityKind;
  hardwareLabel: string;
  tileCount: number;
  regime: CouplingRegime;
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  qasmArchetype: QasmArchetype;
  defaultQubits: number;
  keywords: string[];
}

export interface ResearchLongHorizonTarget {
  id: string;
  catalogCapabilityNumber?: number;
  title: string;
  domain: string;
  reason: string;
}

export const RESEARCH_ONLY_CAPABILITY_NUMBERS = new Set<number>([5, 22]);

export const RESEARCH_LONG_HORIZON_TARGETS: ResearchLongHorizonTarget[] = [
  {
    id: 'research_nio_dmet',
    catalogCapabilityNumber: 22,
    title: 'Strongly Correlated Transition Metal Oxide (NiO)',
    domain: 'Materials / DMET Impurity Solver',
    reason: 'No live DMET/3d-orbital integral solver code path in WorkBenchQ; moved from active roadmap to Research.',
  },
  {
    id: 'research_water_splitting_psii',
    catalogCapabilityNumber: 5,
    title: 'Photosystem II Water-Splitting Catalysis (Mn4CaO5)',
    domain: 'Chemistry / Multi-Reference Active Space',
    reason: 'No live 64-112 orbital multi-reference integral or Kok-cycle solver path; moved from active roadmap to Research.',
  },
  {
    id: 'research_syk_holographic',
    title: 'Sachdev-Ye-Kitaev (SYK) Non-Fermi Liquid & Scrambling',
    domain: 'Quantum Gravity / Strongly Coupled Fermions',
    reason: 'No live O(N^4) Majorana random-coupling simulator code path; tracked as Research only.',
  },
];

export const QUANTUM_MASTERY_DOMAINS: QuantumMasteryDomainMeta[] = [
  {
    id: 'chemistry_molecular',
    index: 1,
    label: 'Quantum Chemistry & Molecular Engineering',
    shortLabel: 'Chemistry',
    era: 'near_term_hybrid',
    tagline: 'Near-term & hybrid electronic structure, catalysis, gradients, and vibronic spectroscopy.',
    defaultModality: 'trapped_ion_32q',
    defaultRegime: 'balanced',
  },
  {
    id: 'pharma_biophysics',
    index: 2,
    label: 'Pharmaceuticals, Drug Discovery & Biophysics',
    shortLabel: 'Pharma & Bio',
    era: 'near_term_hybrid',
    tagline: 'Peptide binding, lattice folding, alchemical free energies, and non-adiabatic dynamics.',
    defaultModality: 'trapped_ion_32q',
    defaultRegime: 'balanced',
  },
  {
    id: 'materials_cleantech',
    index: 3,
    label: 'Advanced Materials, Energy & CleanTech',
    shortLabel: 'Materials',
    era: 'near_term_hybrid',
    tagline: 'Battery electrolytes, MOF carbon capture, cuprates, spin defects, and band structures.',
    defaultModality: 'neutral_atom_64q',
    defaultRegime: 'balanced',
  },
  {
    id: 'condensed_matter',
    index: 4,
    label: 'Condensed Matter Physics & Exotic Phases',
    shortLabel: 'Condensed Matter',
    era: 'near_term_hybrid',
    tagline: 'FQH states, anyon braiding, discrete time crystals, MBL, scars, QITE, and lattice gauge fields.',
    defaultModality: 'neutral_atom_64q',
    defaultRegime: 'chaotic',
  },
  {
    id: 'combinatorial_opt',
    index: 5,
    label: 'Combinatorial Optimization & Operations Research',
    shortLabel: 'Optimization',
    era: 'near_term_hybrid',
    tagline: 'Max-Cut, XY-mixer constraints, fleet routing, HUBO, MIS, 3-SAT, and Pareto QAOA.',
    defaultModality: 'superconducting_50q',
    defaultRegime: 'local',
  },
  {
    id: 'financial_engineering',
    index: 6,
    label: 'Financial Engineering & Quantitative Economics',
    shortLabel: 'Finance',
    era: 'near_term_hybrid',
    tagline: 'Amplitude-estimated derivatives, dynamic portfolios, contagion graphs, and tail risk.',
    defaultModality: 'trapped_ion_32q',
    defaultRegime: 'balanced',
  },
  {
    id: 'quantum_ml',
    index: 7,
    label: 'Quantum Machine Learning (QML) & AI Primitives',
    shortLabel: 'Quantum ML',
    era: 'near_term_hybrid',
    tagline: 'Projected quantum kernels, QGANs, hybrid DFT-VQE potentials, TDA, and AI transpilation.',
    defaultModality: 'superconducting_50q',
    defaultRegime: 'balanced',
  },
  {
    id: 'math_pde_crypto',
    index: 8,
    label: 'Mathematics, Differential Equations & Cryptography',
    shortLabel: 'Math & Crypto',
    era: 'near_term_hybrid',
    tagline: 'Shor factoring, discrete logs, Grover, HHL, CFD/PDEs, QPE, QFT, and Gibbs CETS.',
    defaultModality: 'trapped_ion_32q',
    defaultRegime: 'local',
  },
  {
    id: 'open_systems_mitigation',
    index: 9,
    label: 'Quantum Open Systems, Noise Control & Error Mitigation',
    shortLabel: 'Open Systems & QEM',
    era: 'near_term_hybrid',
    tagline: 'Fermi-Hubbard dynamics, Lindblad channels, classical shadows, ZNE, PEC, and DD/twirling.',
    defaultModality: 'superconducting_50q',
    defaultRegime: 'local',
  },
  {
    id: 'ftqc_2050_horizon',
    index: 10,
    label: '25-Year Mature FTQC Horizon (~2050 Era)',
    shortLabel: '2050 FTQC',
    era: 'ftqc_2050',
    tagline: 'Utility-scale chemistry, RSA-2048, exact enzymes, 3D turbulence CFD, PetaQuOps, and QCD.',
    defaultModality: 'superconducting_50q',
    defaultRegime: 'local',
  },
];

interface RawCapSeed {
  number: number;
  domainId: QuantumMasteryDomainId;
  title: string;
  summary: string;
  algorithm: string;
  formulation: string;
  resourceScaling: string;
  modality: ModalityKind;
  tileCount: number;
  regime: CouplingRegime;
  epsQ15: number;
  qasmArchetype: QasmArchetype;
  defaultQubits: number;
  keywords: string[];
}

const MODALITY_HARDWARE_LABELS: Record<ModalityKind, string> = {
  superconducting_50q: 'Superconducting 50Q Heavy-Hex Mesh',
  trapped_ion_32q: 'Trapped-Ion 32Q All-to-All QCCD',
  neutral_atom_64q: 'Neutral-Atom 64Q Reconfigurable Array',
};

const RAW_CAPABILITIES: RawCapSeed[] = [
  // =========================================================================
  // DOMAIN 1: Quantum Chemistry & Molecular Engineering (1-10)
  // =========================================================================
  {
    number: 1,
    domainId: 'chemistry_molecular',
    title: 'Simulating Molecular Energies & Wavefunctions',
    summary:
      'Computing ground-state electronic energies and correlated wavefunctions via the Variational Quantum Eigensolver (VQE) and Unitary Coupled Cluster (UCCSD) ansätze.',
    algorithm: 'VQE / UCCSD & ADAPT-VQE',
    formulation: 'H_elec = Σ h_pq a†_p a_q + ½ Σ g_pqrs a†_p a†_q a_r a_s (Jordan-Wigner / Bravyi-Kitaev)',
    resourceScaling: '8–24 active spin-orbitals (NISQ VQE) · O(N^4) Pauli terms grouped into O(N^2) commuting cliques',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 4,
    keywords: ['vqe', 'uccsd', 'molecular energy', 'wavefunction', 'ground state', 'electronic structure', 'jordan wigner', 'ansatz'],
  },
  {
    number: 2,
    domainId: 'chemistry_molecular',
    title: 'Predicting Potential Energy Surfaces (PES)',
    summary:
      'Calculating analytical nuclear force gradients via parameter-shift and Hellmann-Feynman estimators to construct potential energy surfaces for molecular dynamics (MD) simulations.',
    algorithm: 'Analytical VQE Nuclear Gradients + MD Coupling',
    formulation: 'F_I = -∇_I ⟨ψ(θ*)|H(R)|ψ(θ*)⟩ = -⟨∂H/∂R_I⟩ - Σ (∂E/∂θ_k)(∂θ_k/∂R_I)',
    resourceScaling: '2·N_params parameter-shift evaluations per geometry step · <1.6 mHa chemical accuracy target',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['pes', 'potential energy surface', 'nuclear force', 'gradient', 'molecular dynamics', 'hellmann feynman'],
  },
  {
    number: 3,
    domainId: 'chemistry_molecular',
    title: 'Evaluating Reaction Activation Barriers',
    summary:
      'Computing chemical transition states, saddle-point geometries, and reaction energy barriers such as pericyclic cycloadditions in the Diels-Alder reaction.',
    algorithm: 'Active-Space VQE + Nudged Elastic Band (NEB) Transition Search',
    formulation: 'ΔE‡ = E_TS(R‡) - E_reactants(R_0) across multi-reference frontier π/π* orbitals',
    resourceScaling: '12–28 active spin-orbitals · 10^5–10^6 shots with ZNE to resolve ±1 kcal/mol barrier heights',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['activation barrier', 'transition state', 'diels alder', 'reaction barrier', 'saddle point', 'catalysis', 'pericyclic'],
  },
  {
    number: 4,
    domainId: 'chemistry_molecular',
    title: 'Elucidating Nitrogen Fixation Catalysts',
    summary:
      'Modeling the strongly correlated FeMo-cofactor active site of the nitrogenase enzyme to enable ambient-pressure industrial ammonia synthesis replacing the Haber-Bosch process.',
    algorithm: 'Double-Factorized QPE / Active-Space VQE (FeMo-co)',
    formulation: 'Fe_7MoS_9C active space (54e, 54o → 108 spin-orbitals) with tensor hypercontraction (THC)',
    resourceScaling: '108–152 logical qubits (FTQC THC-QPE ~10^10 Toffolis) · 4Q–12Q embedded DMET fragments today',
    modality: 'trapped_ion_32q',
    tileCount: 160,
    regime: 'balanced',
    epsQ15: 64,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 5,
    keywords: ['nitrogen fixation', 'nitrogenase', 'femoco', 'haber bosch', 'ammonia', 'catalyst', 'fe7mos9c'],
  },
  {
    number: 5,
    domainId: 'chemistry_molecular',
    title: 'Simulating Photosystem II Catalysis',
    summary:
      'Resolving the oxygen-evolving Mn4CaO5 manganese-cluster Kok cycle mechanism in Photosystem II to guide artificial photosynthesis and solar water-splitting catalysts.',
    algorithm: 'Spin-Adapted Active-Space QPE & Broken-Symmetry VQE',
    formulation: 'Mn_4CaO_5 S_0→S_4 spin-coupled exchange Hamiltonian + O-O bond formation manifold',
    resourceScaling: '64–112 active spin-orbitals · strong open-shell d-orbital correlation requiring multi-reference states',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'balanced',
    epsQ15: 64,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 5,
    keywords: ['photosystem ii', 'psii', 'manganese cluster', 'artificial photosynthesis', 'oxygen evolving', 'water splitting', 'mn4cao5'],
  },
  {
    number: 6,
    domainId: 'chemistry_molecular',
    title: 'Modeling Bio-Inorganic Metalloenzymes',
    summary:
      'Simulating strongly correlated iron-sulfur clusters in [FeFe] hydrogenases and Rieske dioxygenases to decode redox potentials and proton-coupled electron transfer.',
    algorithm: 'Quantum Embedding (DMET / QDET) + Multi-Reference VQE',
    formulation: 'H_cluster = H_FeS(d-shell) + H_bath(ligand) + V_hyb with Heisenberg double-exchange coupling',
    resourceScaling: '16–48 embedded spin-orbitals per [2Fe-2S]/[4Fe-4S] center · all-to-all qubit connectivity preferred',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 4,
    keywords: ['metalloenzyme', 'iron sulfur', 'fefe hydrogenase', 'rieske', 'dioxygenase', 'bioinorganic', 'redox'],
  },
  {
    number: 7,
    domainId: 'chemistry_molecular',
    title: 'Computing Molecular Response Properties',
    summary:
      'Evaluating molecular static polarizabilities, permanent dipole moments, and linear response tensors via Quantum Phase Estimation and quantum linear-response gradients.',
    algorithm: 'Quantum Linear Response (qLR) + Phase Estimation Derivatives',
    formulation: 'α_ij = -∂²E(F)/∂F_i∂F_j |_{F=0} via electric-field perturbed Hamiltonian H(F) = H_0 - μ·F',
    resourceScaling: 'O(N_orb^2) dipole Pauli measurements · finite-field & analytical response variance O(1/ε)',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['response properties', 'polarizability', 'dipole moment', 'linear response', 'electric field', 'spectroscopy'],
  },
  {
    number: 8,
    domainId: 'chemistry_molecular',
    title: 'Automating Geometry Optimization',
    summary:
      'Computing molecular analytical gradients and second-derivative Hessian matrices to converge equilibrium chemical geometries and vibrational normal modes.',
    algorithm: 'Quantum Newton-Raphson / BFGS with Parameter-Shift Hessians',
    formulation: 'R_{k+1} = R_k - [H_nuc(R_k)]^{-1} g_nuc(R_k) with coupled-perturbed orbital response',
    resourceScaling: 'O(3N_atom) gradient evaluations + O(9N_atom^2) Hessian curvature blocks per convergence cycle',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['geometry optimization', 'hessian', 'equilibrium geometry', 'bfgs', 'molecular gradient', 'normal modes'],
  },
  {
    number: 9,
    domainId: 'chemistry_molecular',
    title: 'Modeling Polaritonic & Solvent Chemistry',
    summary:
      'Simulating implicit continuum solvent environments (PCM/COSMO) and strong light-matter cavity QED interactions in polaritonic chemistry.',
    algorithm: 'Pauli-Fierz QED-VQE + Self-Consistent Reaction Field (SCRF)',
    formulation: 'H_PF = H_elec + ω_c a†a - √(ω_c/2)(λ·μ)(a†+a) + ½(λ·μ)² + V_solvent(ρ)',
    resourceScaling: 'N_elec fermionic qubits + 2–4 bosonic photon-mode qubits (binary/unary Fock encoding)',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 5,
    keywords: ['polaritonic', 'solvent', 'cavity qed', 'pauli fierz', 'light matter', 'pcm', 'implicit solvent'],
  },
  {
    number: 10,
    domainId: 'chemistry_molecular',
    title: 'Calculating Molecular Vibronic Spectra',
    summary:
      'Simulating Franck-Condon vibronic absorption and emission energy spectra for complex polyatomic molecules using Gaussian Boson Sampling and photonic microprocessors.',
    algorithm: 'Doktorov Boson Sampling / Vibronic Franck-Condon Mapper',
    formulation: 'U_Dok = D(δ) S(Σ) R(U_D) mapping Duschinsky mode mixing onto squeezed photonic interferometers',
    resourceScaling: 'M vibrational modes mapped to M optical modes (photonic GBS) or 2–3 qubits/mode digital encoding',
    modality: 'neutral_atom_64q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qft_shor',
    defaultQubits: 5,
    keywords: ['vibronic spectra', 'franck condon', 'duschinsky', 'photonic', 'boson sampling', 'absorption spectrum'],
  },

  // =========================================================================
  // DOMAIN 2: Pharmaceuticals, Drug Discovery & Biophysics (11-20)
  // =========================================================================
  {
    number: 11,
    domainId: 'pharma_biophysics',
    title: 'Amyloid-Beta Binding Analysis',
    summary:
      'Modeling the binding structures, π-stacking conformations, and interaction energies of amyloid-beta (Aβ42) peptides involved in Alzheimer’s disease therapeutics.',
    algorithm: 'Fragment Molecular Orbital (FMO) + Symmetry-Adapted Perturbation VQE',
    formulation: 'E_bind = E_complex(Aβ-ligand) - E_Aβ - E_ligand + ΔE_dispersion + ΔE_solvation',
    resourceScaling: '16–32 fragment spin-orbitals per binding pocket · sub-kcal/mol interaction energy resolution',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 4,
    keywords: ['amyloid beta', 'alzheimer', 'peptide binding', 'neurodegenerative', 'ligand', 'pharma'],
  },
  {
    number: 12,
    domainId: 'pharma_biophysics',
    title: 'Target Binding Site Identification',
    summary:
      'Predicting druggable allosteric and active binding pockets and ranking candidate molecular docking configurations via quantum subgraph and interaction scoring.',
    algorithm: 'Quantum Maximum Weighted Clique Docking + QAOA Pocket Scoring',
    formulation: 'min_x -Σ w_i x_i + λ Σ_{(i,j)∈clash} x_i x_j over pharmacophore-pocket correspondence graphs',
    resourceScaling: '24–64 pharmacophore-pair binary variables mapped directly to QAOA/MIS registers',
    modality: 'neutral_atom_64q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 5,
    keywords: ['binding site', 'molecular docking', 'drug target', 'pharmacophore', 'pocket', 'allosteric'],
  },
  {
    number: 13,
    domainId: 'pharma_biophysics',
    title: 'Protein Lattice Folding Optimization',
    summary:
      'Solving the hydrophobic-polar (HP) and Miyazawa-Jernigan lattice models of protein folding using adiabatic quantum optimization and tetrahedral turn encodings.',
    algorithm: 'Adiabatic Quantum Optimization / CVaR-VQE Turn-Encoded Folding',
    formulation: 'H_fold = H_back(overlap penalty) + H_chiral + Σ_{i<j} ε_{ij} contact(i,j)',
    resourceScaling: 'O(N log N) qubits for tetrahedral lattice turn encoding of N-residue peptide chains',
    modality: 'neutral_atom_64q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'adiabatic_anneal',
    defaultQubits: 5,
    keywords: ['protein folding', 'hp lattice', 'hydrophobic polar', 'adiabatic', 'peptide', 'miyazawa jernigan'],
  },
  {
    number: 14,
    domainId: 'pharma_biophysics',
    title: 'Sampling Rare Conformational Transitions',
    summary:
      'Modeling thermal fluctuations, barrier crossings, and rare conformational state transitions in metastable biopolymers and ion channels.',
    algorithm: 'Quantum-Enhanced Markov Chain Monte Carlo (QeMCMC) + QITE',
    formulation: 'P(s→s\') = min(1, exp(-β(E(s\')-E(s)))) with quantum unitary proposal U_prop = exp(-i H_mix t)',
    resourceScaling: 'Quadratic spectral-gap speedup O(1/√δ) over classical Metropolis-Hastings in rugged funnels',
    modality: 'neutral_atom_64q',
    tileCount: 128,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 5,
    keywords: ['conformational transition', 'rare events', 'biopolymer', 'metastable', 'qemcmc', 'thermal fluctuation'],
  },
  {
    number: 15,
    domainId: 'pharma_biophysics',
    title: 'Alchemical Free Energy Calculations',
    summary:
      'Predicting relative binding free energies (ΔΔG) across congeneric candidate drug series in pharmaceutical lead-optimization pipelines.',
    algorithm: 'QM/MM Thermodynamic Integration + Quantum Free-Energy Perturbation',
    formulation: 'ΔΔG_bind = ∫_0^1 ⟨∂H(λ)/∂λ⟩_{λ,bound} dλ - ∫_0^1 ⟨∂H(λ)/∂λ⟩_{λ,free} dλ',
    resourceScaling: '8–16 λ-windows × 12–24 active pocket qubits · 0.5 kcal/mol medicinal chemistry accuracy',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['alchemical', 'free energy', 'ddg', 'lead optimization', 'drug series', 'fep', 'binding affinity'],
  },
  {
    number: 16,
    domainId: 'pharma_biophysics',
    title: 'Simulating Molecular Dissociation Curves',
    summary:
      'Computing accurate covalent bond-dissociation potential curves across stretched geometries for diatomic and polyatomic molecules (H₂, LiH, H₂O, N₂).',
    algorithm: 'k-UpCCGSD / ADAPT-VQE Multi-Reference Stretched-Bond Solver',
    formulation: 'E(R) = min_θ ⟨0|U†(θ) H(R) U(θ)|0⟩ capturing static correlation at R → ∞',
    resourceScaling: '4Q (H₂) · 6–12Q (LiH) · 10–14Q (H₂O) · 12–16Q (N₂ triple-bond dissociation)',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 4,
    keywords: ['dissociation curve', 'bond breaking', 'h2', 'lih', 'h2o', 'n2', 'diatomic', 'polyatomic'],
  },
  {
    number: 17,
    domainId: 'pharma_biophysics',
    title: 'Evaluating Charged Molecular Species',
    summary:
      'Calculating electronic ground states, proton affinities, and electron-detachment energies for base, ligand, and catalyst ions such as OH⁻, H₃⁺, HF, and BH₃.',
    algorithm: 'Particle-Number & Spin-Conserving VQE (Exact N_α, N_β Sector)',
    formulation: 'H_ion projected onto fixed (N_e ± q, S_z) Fock subspace with Givens particle-conserving gates',
    resourceScaling: '6–14 tapered qubits via Z₂ parity symmetry reduction · zero spin-contamination error',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 4,
    keywords: ['charged species', 'ion', 'oh-', 'h3+', 'hf', 'bh3', 'proton affinity', 'ligand ion'],
  },
  {
    number: 18,
    domainId: 'pharma_biophysics',
    title: 'Preparing Determinantal Initial States',
    summary:
      'Constructing high-overlap many-body initial wavefunctions from linear combinations of Slater determinants and real-space Gaussian wavepackets for QPE and dynamics.',
    algorithm: 'Givens-Rotation Slater Prep & Sum-of-Slaters (LCU) State Preparation',
    formulation: '|ψ_0⟩ = Σ_{k=1}^L c_k |Φ_k^{Slater}⟩ with overlap |⟨ψ_0|E_0⟩|² ≥ γ² for QPE success',
    resourceScaling: 'O(N·η) Givens rotations for single determinant · O(L·N) Toffolis for L-determinant CI state',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'local',
    epsQ15: 80,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 5,
    keywords: ['slater determinant', 'initial state', 'gaussian wavepacket', 'state preparation', 'givens', 'many body wavefunction'],
  },
  {
    number: 19,
    domainId: 'pharma_biophysics',
    title: 'Exact Non-Adiabatic Dynamics',
    summary:
      'Simulating coupled nuclear-electron quantum dynamics directly across conical intersections without relying on the Born-Oppenheimer approximation.',
    algorithm: 'First-Quantized Real-Space Split-Operator Trotterization',
    formulation: 'i ∂_t |Ψ(r,R)⟩ = (T_nuc + T_elec + V_ee + V_en + V_nn) |Ψ(r,R)⟩ via QFT kinetic steps',
    resourceScaling: 'O((N_e + N_n) log G) grid qubits · QFT kinetic-potential alternation for femtosecond photochemistry',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'chaotic',
    epsQ15: 64,
    qasmArchetype: 'qft_shor',
    defaultQubits: 5,
    keywords: ['non adiabatic', 'born oppenheimer', 'conical intersection', 'photochemistry', 'nuclear electron', 'wavepacket'],
  },
  {
    number: 20,
    domainId: 'pharma_biophysics',
    title: 'Large-Scale Therapeutic Chemistry',
    summary:
      'Performing embedded electronic structure calculations on multi-electron vaccine antigens, covalent inhibitors, and macrocyclic therapeutic compounds.',
    algorithm: 'Sample-Based Quantum Diagonalization (SQD) + QM/MM Embedding',
    formulation: 'H_sub = P_S H P_S diagonalized in configuration-recovered subspace sampled from QPU',
    resourceScaling: '32–77 active qubits via SQD recovery · scales beyond classical FCI limits in drug active sites',
    modality: 'superconducting_50q',
    tileCount: 160,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 6,
    keywords: ['therapeutic chemistry', 'vaccine', 'sqd', 'covalent inhibitor', 'multi electron', 'drug discovery'],
  },

  // =========================================================================
  // DOMAIN 3: Advanced Materials, Energy & CleanTech (21-30)
  // =========================================================================
  {
    number: 21,
    domainId: 'materials_cleantech',
    title: 'Corrosion-Resistant Material Design',
    summary:
      'Modeling metallic surface oxidation, oxygen adsorption, and passivation-layer thermodynamics to design anti-corrosive industrial coatings and resilient alloys.',
    algorithm: 'Periodic Slab Embedding + Active-Space VQE Surface Adsorption',
    formulation: 'E_ads = E(slab + O_2/OH) - E(slab) - E(adsorbate) with metallic d-band correlation',
    resourceScaling: '16–36 embedded surface-site qubits · DFT slab bath + quantum active oxidation center',
    modality: 'neutral_atom_64q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 4,
    keywords: ['corrosion', 'surface oxidation', 'alloy', 'coating', 'passivation', 'adsorption'],
  },
  {
    number: 22,
    domainId: 'materials_cleantech',
    title: 'Strongly Correlated Oxide Simulation',
    summary:
      'Resolving Mott-Hubbard insulating gaps and antiferromagnetic superexchange in strongly correlated transition metal oxides such as NiO via DMET.',
    algorithm: 'Density Matrix Embedding Theory (DMET) + Quantum Impurity Solver',
    formulation: 'H_imp = H_Ni(3d) + H_O(2p) + U Σ n_{i↑}n_{i↓} + Σ V_bath matched self-consistently to lattice 1-RDM',
    resourceScaling: '8–20 impurity + bath qubits per NiO unit cell · captures Mott physics where DFT fails',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 5,
    keywords: ['correlated oxide', 'nio', 'dmet', 'mott insulator', 'transition metal oxide', 'impurity solver'],
  },
  {
    number: 23,
    domainId: 'materials_cleantech',
    title: '2D Material Equation of State',
    summary:
      'Computing structural lattice constants, bulk moduli, and pressure-volume equations of state for layered 2D materials such as hexagonal boron nitride (h-BN).',
    algorithm: 'k-Point Periodic VQE + Birch-Murnaghan EOS Fitting',
    formulation: 'E(V) = E_0 + (9V_0 B_0 / 16) [ ((V_0/V)^{2/3}-1)^3 B_0\' + ((V_0/V)^{2/3}-1)^2 (6 - 4(V_0/V)^{2/3}) ]',
    resourceScaling: '12–24 crystal-orbital qubits per Γ/k-point slice · van der Waals interlayer binding accuracy',
    modality: 'neutral_atom_64q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['2d material', 'equation of state', 'h-bn', 'boron nitride', 'bulk modulus', 'layered crystal'],
  },
  {
    number: 24,
    domainId: 'materials_cleantech',
    title: 'Periodic Solid-State Modeling',
    summary:
      'Simulating spin-polarized 1D hydrogen chains and periodic crystalline lattices extrapolated cleanly to the thermodynamic limit.',
    algorithm: 'Translational-Symmetry Periodic VQE / Bloch-Basis QPE',
    formulation: 'H(k) = Σ_{k,pq} h_pq(k) c†_{pk} c_{qk} + ½ Σ V_{pqrs}(k_1..k_4) δ_{Δk,G}',
    resourceScaling: '10–32 Bloch-orbital qubits with finite-size twist-averaged boundary conditions (TABC)',
    modality: 'neutral_atom_64q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 5,
    keywords: ['periodic', 'solid state', '1d hydrogen chain', 'crystalline lattice', 'thermodynamic limit', 'bloch'],
  },
  {
    number: 25,
    domainId: 'materials_cleantech',
    title: 'Lithium-Ion Battery Electrolyte Design',
    summary:
      'Simulating reductive electrolyte degradation, SEI formation, and Li⁺ solvation/ion transport to maximize battery energy density, safety, and fast-charging longevity.',
    algorithm: 'Active-Space QPE / VQE on Li-Carbonate & Cathode Redox Clusters',
    formulation: 'E_redox(Li^+/Li) + ΔG‡(EC/DMC ring opening) across transition-metal cathode interfaces',
    resourceScaling: '24–64 active spin-orbitals (Li₂CO₃ / LiPF₆ / NMC clusters) · 10–30 mV voltage precision',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 5,
    keywords: ['battery', 'lithium ion', 'electrolyte', 'sei', 'cathode', 'ion transport', 'energy storage'],
  },
  {
    number: 26,
    domainId: 'materials_cleantech',
    title: 'Carbon Capture Optimization',
    summary:
      'Modeling CO₂ chemisorption and physisorption mechanisms on open-metal sites in metal-organic frameworks (MOFs) for energy-efficient Direct Air Capture (DAC).',
    algorithm: 'QM/MM Cluster Embedding + Spin-State VQE for MOF Open-Metal Sites',
    formulation: 'ΔH_ads(CO_2 @ M-MOF-74) = E(MOF·CO_2) - E(MOF) - E(CO_2) resolving M²⁺ spin-crossover',
    resourceScaling: '16–40 active metal-linker qubits · targets selective CO₂/H₂O separation at 400 ppm',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'vqe_uccsd',
    defaultQubits: 4,
    keywords: ['carbon capture', 'co2', 'mof', 'metal organic framework', 'direct air capture', 'dac', 'adsorption'],
  },
  {
    number: 27,
    domainId: 'materials_cleantech',
    title: 'Semiconductor Spin Defect Simulation',
    summary:
      'Characterizing optically addressable solid-state spin defects (NV⁻ in diamond, divacancies in SiC) for nanoscale quantum magnetometry and repeater nodes.',
    algorithm: 'Quantum Defect Embedding Theory (QDET) + Excited-State qEOM',
    formulation: 'H_eff = Σ t_ij c†_i c_j + ½ Σ W_ijkl c†_i c†_j c_l c_k (screened Coulomb W from GW)',
    resourceScaling: '6–16 localized defect-orbital qubits · resolves zero-phonon lines (ZPL) & intersystem crossing',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 4,
    keywords: ['spin defect', 'nv center', 'diamond', 'sic', 'quantum sensor', 'qdet', 'semiconductor'],
  },
  {
    number: 28,
    domainId: 'materials_cleantech',
    title: 'Lattice Magnetic Ordering',
    summary:
      'Simulating frustrated quantum spin chains, Néel vs spin-liquid alignment, and zero-temperature magnetic phase transitions on 2D Kagome and triangular lattices.',
    algorithm: 'Variational Hamiltonian Ansatz (HVA) + Adiabatic Spin-Lattice Ramp',
    formulation: 'H_XXZ = Σ_{⟨i,j⟩} [ J_xy (X_i X_j + Y_i Y_j) + J_z Z_i Z_j ] + h Σ Z_i',
    resourceScaling: '16–64 physical qubits mapped 1:1 to neutral-atom / superconducting 2D spin grids',
    modality: 'neutral_atom_64q',
    tileCount: 160,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['magnetic ordering', 'spin chain', 'heisenberg', 'kagome', 'antiferromagnet', 'phase transition', 'spin liquid'],
  },
  {
    number: 29,
    domainId: 'materials_cleantech',
    title: 'High-Temperature Superconductivity Modeling',
    summary:
      'Simulating strongly correlated electron transport, stripe order, and d-wave pairing dynamics in doped 2D Fermi-Hubbard planar cuprate magnets.',
    algorithm: '2D Doped Fermi-Hubbard Trotter + Quantum Subspace Expansion',
    formulation: 'H = -t Σ_{⟨i,j⟩,σ} (c†_{iσ}c_{jσ} + h.c.) + U Σ_i n_{i↑}n_{i↓} - μ Σ_i n_i',
    resourceScaling: '32–200 qubits (2 qubits/site) · probes pseudogap & d-wave pairing susceptibility',
    modality: 'neutral_atom_64q',
    tileCount: 192,
    regime: 'chaotic',
    epsQ15: 64,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['superconductivity', 'cuprate', 'd wave', 'fermi hubbard', 'high tc', 'pairing', 'stripe'],
  },
  {
    number: 30,
    domainId: 'materials_cleantech',
    title: 'Electronic Band Structure Calculation',
    summary:
      'Computing quasiparticle band gaps, valence/conduction dispersion relations, and optical excitations via quantum Equation-of-Motion (qEOM) algorithms.',
    algorithm: 'Quantum Equation of Motion (qEOM) / Quantum Subspace Expansion',
    formulation: 'M v_n = ω_n Q v_n where M_{αβ} = ⟨[O†_α, [H, O_β]]⟩ across Brillouin-zone k-paths',
    resourceScaling: '12–28 crystal-orbital qubits · captures excitonic and correlated band-gap renormalizations',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 4,
    keywords: ['band structure', 'band gap', 'dispersion', 'qeom', 'equation of motion', 'brillouin zone', 'quasiparticle'],
  },

  // =========================================================================
  // DOMAIN 4: Condensed Matter Physics & Exotic Phases (31-40)
  // =========================================================================
  {
    number: 31,
    domainId: 'condensed_matter',
    title: 'Fractional Quantum Hall (FQH) Physics',
    summary:
      'Digitally simulating Laughlin and Moore-Read Fractional Quantum Hall states, fractional charge excitations, and chiral topological order on lattice Harper-Hofstadter models.',
    algorithm: 'Harper-Hofstadter Floquet-Trotter + Laughlin State Preparation',
    formulation: 'H_HH = -J Σ (e^{iφ_{ij}} c†_i c_j + h.c.) + U Σ n_i n_j at magnetic flux α = p/q',
    resourceScaling: '16–64 qubits on 2D plaquette lattice · measures fractional Hall conductance σ_xy = ν e²/h',
    modality: 'neutral_atom_64q',
    tileCount: 160,
    regime: 'chaotic',
    epsQ15: 80,
    qasmArchetype: 'topological_braid',
    defaultQubits: 5,
    keywords: ['fractional quantum hall', 'fqh', 'laughlin', 'hofstadter', 'topological order', 'chiral'],
  },
  {
    number: 32,
    domainId: 'condensed_matter',
    title: 'Topological Invariant Measurement',
    summary:
      'Directly measuring Chern numbers, topological edge modes, Berry curvature, and symmetry-protected topological (SPT) string order invariants.',
    algorithm: 'Many-Body Swap/Shadow Interferometry & Twist-Angle Chern Protocol',
    formulation: 'C = (1/2π) ∬_{BZ} F_{xy}(k) d²k and string order O_SPT = ⟨Z_i (∏ X_k) Z_j⟩',
    resourceScaling: '8–32 qubits with randomized Pauli shadows · robust against symmetry-preserving noise',
    modality: 'neutral_atom_64q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'topological_braid',
    defaultQubits: 5,
    keywords: ['topological invariant', 'chern number', 'edge state', 'spt', 'berry curvature', 'string order'],
  },
  {
    number: 33,
    domainId: 'condensed_matter',
    title: 'Anyon Control & Braiding',
    summary:
      'Creating, fusing, and braiding non-Abelian Fibonacci and D₄ topological-order anyons via adaptive measurement-assisted circuits for fault-tolerant topological memory.',
    algorithm: 'Adaptive Measurement-Prepared D₄ / String-Net Anyon Braiding',
    formulation: 'Fusion rules τ × τ = 1 + τ (Fibonacci) · non-Abelian braid matrices R^{ab}_c & F-moves',
    resourceScaling: '24–64 physical qubits + mid-circuit feedforward · verifies non-Abelian monodromy statistics',
    modality: 'trapped_ion_32q',
    tileCount: 160,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'topological_braid',
    defaultQubits: 5,
    keywords: ['anyon', 'braiding', 'non abelian', 'fibonacci', 'd4', 'topological memory', 'string net'],
  },
  {
    number: 34,
    domainId: 'condensed_matter',
    title: 'Time Crystal Simulation',
    summary:
      'Realizing non-equilibrium discrete time-crystalline (DTC) phases exhibiting subharmonic period-doubled magnetization under periodic Floquet driving fields.',
    algorithm: 'Floquet Kicked-Ising Circuit + MBL Disorder Stabilization',
    formulation: 'U_F = exp(-i ∑ J_ij Z_i Z_j) exp(-i ∑ h_i Z_i) exp(-i (π/2 - ε) ∑ X_i)',
    resourceScaling: '20–64 qubits across 50–100 Floquet cycles · tracks persistent ⟨Z_i(t)Z_i(0)⟩ ~ (-1)^t',
    modality: 'superconducting_50q',
    tileCount: 160,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['time crystal', 'dtc', 'floquet', 'subharmonic', 'period doubling', 'non equilibrium'],
  },
  {
    number: 35,
    domainId: 'condensed_matter',
    title: 'Many-Body Localization (MBL)',
    summary:
      'Probing ergodicity breaking, logarithmic entanglement growth, and thermalization suppression in strongly disordered interacting quantum spin chains.',
    algorithm: 'Disordered Heisenberg Trotter Evolution + Imbalance Readout',
    formulation: 'H_MBL = Σ J (S_i·S_{i+1}) + Σ h_i Z_i with random disorder h_i ∈ [-W, W]',
    resourceScaling: '16–50 qubits · measures Néel imbalance I(t) and l-bit localization length ξ(W)',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 5,
    keywords: ['many body localization', 'mbl', 'ergodicity breaking', 'disorder', 'thermalization', 'spin chain'],
  },
  {
    number: 36,
    domainId: 'condensed_matter',
    title: 'Quantum Many-Body Scars',
    summary:
      'Observing non-thermalizing quantum many-body scar states, weak ergodicity breaking, and persistent fidelity revivals in Rydberg-blockade PXP spin chains.',
    algorithm: 'Rydberg-Blockade PXP Quench Dynamics + Fidelity Revival Witness',
    formulation: 'H_PXP = Ω Σ P_{i-1} X_i P_{i+1} with P_i = (1 - Z_i)/2 enforcing nearest-neighbor blockade',
    resourceScaling: '12–64 neutral-atom qubits · tracks |⟨Z_2|e^{-iHt}|Z_2⟩|² periodic revivals',
    modality: 'neutral_atom_64q',
    tileCount: 144,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 5,
    keywords: ['many body scars', 'pxp', 'rydberg', 'prethermalization', 'revival', 'non thermalizing'],
  },
  {
    number: 37,
    domainId: 'condensed_matter',
    title: 'Monitored Circuit Phase Transitions',
    summary:
      'Investigating measurement-induced entanglement phase transitions (MIPT) between volume-law and area-law phases in hybrid unitary-projective quantum circuits.',
    algorithm: 'Random Brick-Wall Unitary + Mid-Circuit Projective Measurement Rate p',
    formulation: 'S_A(p) transitions from O(|A|) volume-law (p < p_c) to O(|∂A|) area-law (p > p_c)',
    resourceScaling: '12–40 qubits with mid-circuit reset & purification probe ancilla to avoid post-selection overhead',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'lindblad_open',
    defaultQubits: 5,
    keywords: ['monitored circuit', 'mipt', 'measurement induced', 'entanglement transition', 'volume law', 'area law'],
  },
  {
    number: 38,
    domainId: 'condensed_matter',
    title: 'Neutron Scattering Emulation',
    summary:
      'Computing momentum- and frequency-resolved dynamical structure factors S(q, ω) to emulate inelastic neutron scattering spectra of quantum magnets.',
    algorithm: 'Hadamard-Test Real-Time Correlator + Spectral Fourier Transform',
    formulation: 'S^{αβ}(q, ω) = (1/2πN) ∫ dt e^{iωt} Σ_{j,l} e^{-iq·(r_j-r_l)} ⟨S^α_j(t) S^β_l(0)⟩',
    resourceScaling: '16–50 qubits + 1 interferometric ancilla · directly benchmarks experimental neutron beamlines',
    modality: 'neutral_atom_64q',
    tileCount: 144,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 5,
    keywords: ['neutron scattering', 'dynamical structure factor', 'spinon', 'magnon', 'correlator', 'inelastic'],
  },
  {
    number: 39,
    domainId: 'condensed_matter',
    title: 'Quantum Imaginary-Time Evolution (QITE)',
    summary:
      'Preparing ground and low-lying thermal states of non-integrable spin Hamiltonians via local unitary-approximated QITE and Variational QITE (VarQITE).',
    algorithm: 'QITE / VarQITE McLachlan Variational Principle',
    formulation: '|ψ(τ+Δτ)⟩ = e^{-Δτ H}|ψ(τ)⟩ / ||·|| ≈ e^{-iΔτ A[τ]}|ψ(τ)⟩ solved via local Pauli tomography',
    resourceScaling: 'Correlation domain D scales with correlation length ξ · avoids barren plateaus of blind VQE',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 5,
    keywords: ['qite', 'vqite', 'imaginary time', 'mclachlan', 'non integrable', 'ground state'],
  },
  {
    number: 40,
    domainId: 'condensed_matter',
    title: 'Lattice Gauge Theory Simulation',
    summary:
      'Simulating real-time string breaking, loop-string hadron dynamics, and non-Abelian U(1)/SU(2) gauge fields on discrete spatial lattices.',
    algorithm: 'Kogut-Susskind Lattice Gauge Trotterization + Gauss-Law Protection',
    formulation: 'H_KS = (g²/2) Σ E²_l - (1/2g²) Σ (U_□ + U†_□) + m Σ (-1)^x ψ†_x ψ_x + (1/2a) Σ (ψ†_x U_l ψ_{x+1} + h.c.)',
    resourceScaling: '16–64 matter + gauge-link qubits · dynamical decoupling enforces local Gauss-law constraints',
    modality: 'neutral_atom_64q',
    tileCount: 160,
    regime: 'chaotic',
    epsQ15: 64,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['lattice gauge', 'kogut susskind', 'string breaking', 'hadron', 'non abelian', 'su2', 'schwinger'],
  },

  // =========================================================================
  // DOMAIN 5: Combinatorial Optimization & Operations Research (41-50)
  // =========================================================================
  {
    number: 41,
    domainId: 'combinatorial_opt',
    title: 'Maximum Cut (Max-Cut) Graph Partitioning',
    summary:
      'Solving large-scale non-planar Max-Cut graph partitioning problems (>150 nodes via tiled QAOA & SWAP-network routing) for VLSI layout and network clustering.',
    algorithm: 'Multi-Angle QAOA (ma-QAOA) + Recursive QAOA (RQAOA)',
    formulation: 'max_{z∈{±1}^n} ½ Σ_{(i,j)∈E} w_{ij}(1 - z_i z_j) via alternating U_C(γ) and U_B(β)',
    resourceScaling: 'p = 3–11 layers · Q15 residual gating cuts iterative classical optimizer shot overhead by >60%',
    modality: 'superconducting_50q',
    tileCount: 160,
    regime: 'local',
    epsQ15: 128,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 6,
    keywords: ['max cut', 'maxcut', 'qaoa', 'graph partitioning', 'non planar', 'combinatorial'],
  },
  {
    number: 42,
    domainId: 'combinatorial_opt',
    title: 'Constrained Resource Allocation',
    summary:
      'Enforcing exact K-of-N cardinality and budget feasibility constraints natively inside the quantum Hilbert subspace using XY ring mixers without fragile penalty terms.',
    algorithm: 'Quantum Alternating Operator Ansatz with XY-Ring Mixer + Dicke Initial State',
    formulation: 'H_M^{XY} = ½ Σ (X_i X_{i+1} + Y_i Y_{i+1}) commutes strictly with total Hamming weight Σ Z_i',
    resourceScaling: 'Preserves 100% feasible subspace |D^N_K⟩ · eliminates quadratic Lagrange penalty distortion',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 112,
    qasmArchetype: 'xy_ring_mixer',
    defaultQubits: 5,
    keywords: ['resource allocation', 'xy mixer', 'k of n', 'cardinality', 'dicke state', 'constrained optimization'],
  },
  {
    number: 43,
    domainId: 'combinatorial_opt',
    title: 'Vehicle Delivery & Routing Optimization',
    summary:
      'Optimizing discrete fleet vehicle routing (CVRP), time-window delivery scheduling, and urban traffic flow to minimize fuel burn and total route distance.',
    algorithm: 'Hybrid Column-Generation + Subspace QAOA Vehicle Routing',
    formulation: 'min Σ c_{ij} x_{ijk} s.t. degree, capacity, and subtour-elimination constraints',
    resourceScaling: 'Subproblem decomposition into 16–50 qubit route clusters · integrates live traffic matrices',
    modality: 'superconducting_50q',
    tileCount: 144,
    regime: 'local',
    epsQ15: 128,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 6,
    keywords: ['vehicle routing', 'vrp', 'delivery', 'fleet', 'logistics', 'traffic flow', 'fuel'],
  },
  {
    number: 44,
    domainId: 'combinatorial_opt',
    title: 'Higher-Order Binary Optimization (HUBO)',
    summary:
      'Solving multi-variable non-linear k-local binary objectives (k ≥ 3) directly via multi-qubit Pauli-Z phase gadgets without auxiliary quadratization qubits.',
    algorithm: 'Direct k-Body Phase-Gadget QAOA (No Slack Quadratization)',
    formulation: 'C(z) = Σ c_i z_i + Σ J_{ij} z_i z_j + Σ K_{ijk} z_i z_j z_k + Σ L_{ijkl} z_i z_j z_k z_l',
    resourceScaling: 'CNOT-ladder Z-gadgets synthesize k-body interactions in 2(k-1) CX gates with zero ancillas',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 112,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 5,
    keywords: ['hubo', 'higher order', 'pubo', 'k local', 'binary optimization', 'non linear'],
  },
  {
    number: 45,
    domainId: 'combinatorial_opt',
    title: 'Maximum Independent Set (MIS)',
    summary:
      'Finding maximum independent sets on unit-disk and general graphs using neutral-atom Rydberg blockade encoding, quantum relaxation, and sample-based diagonalization.',
    algorithm: 'Rydberg Unit-Disk MIS + Quantum Relaxation Rounding',
    formulation: 'H_MIS = (Ω/2) Σ X_i - Δ Σ n_i + Σ_{i<j} (C_6 / |r_i - r_j|^6) n_i n_j',
    resourceScaling: '64–289 atoms natively encode unit-disk MIS constraints via physical blockade radius R_b',
    modality: 'neutral_atom_64q',
    tileCount: 160,
    regime: 'local',
    epsQ15: 112,
    qasmArchetype: 'adiabatic_anneal',
    defaultQubits: 6,
    keywords: ['maximum independent set', 'mis', 'unit disk', 'rydberg', 'graph', 'independent set'],
  },
  {
    number: 46,
    domainId: 'combinatorial_opt',
    title: 'Industrial Factory Scheduling',
    summary:
      'Solving multi-machine, multi-task job-shop scheduling (JSSP) and workforce manpower placement with precedence and makespan minimization.',
    algorithm: 'Time-Indexed QAOA + Classical Benders Decomposition',
    formulation: 'min C_max s.t. machine non-overlap, job precedence, and shift-capacity constraints',
    resourceScaling: '24–60 logical binary slot variables per factory cell · warm-started from CP-SAT bounds',
    modality: 'superconducting_50q',
    tileCount: 144,
    regime: 'local',
    epsQ15: 128,
    qasmArchetype: 'xy_ring_mixer',
    defaultQubits: 5,
    keywords: ['factory scheduling', 'job shop', 'jssp', 'manpower', 'manufacturing', 'makespan'],
  },
  {
    number: 47,
    domainId: 'combinatorial_opt',
    title: 'Boolean Satisfiability (3-SAT)',
    summary:
      'Solving hard random 3-SAT and Exact Cover instances near the clause-to-variable phase transition via digitized adiabatic state evolution and counterdiabatic driving.',
    algorithm: 'Digitized Counterdiabatic Adiabatic Quantum Optimization (DC-QAOA)',
    formulation: 'H_3SAT = Σ_m (1 - l_{m1})(1 - l_{m2})(1 - l_{m3}) + H_CD(s) gauge-potential suppression',
    resourceScaling: 'Counterdiabatic Y/YZ terms suppress diabatic Landau-Zener transitions near minimum spectral gap',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'adiabatic_anneal',
    defaultQubits: 5,
    keywords: ['3 sat', 'sat', 'boolean satisfiability', 'exact cover', 'adiabatic', 'clause'],
  },
  {
    number: 48,
    domainId: 'combinatorial_opt',
    title: 'Multi-Objective Pareto Optimization',
    summary:
      'Mapping non-convex multi-objective Pareto fronts across conflicting cost, latency, and risk objectives via Multi-Objective QAOA (MOO-QAOA) parameter sweeps.',
    algorithm: 'MOO-QAOA Scalarized & Chebyshev Hypervolume Sweep',
    formulation: 'H_C(w) = Σ_{k=1}^M w_k C_k(z) swept over simplex weights w ∈ Δ^{M-1} with warm parameter transfer',
    resourceScaling: 'Smooth parameter interpolation cuts optimization evaluations by 5× across the Pareto frontier',
    modality: 'superconducting_50q',
    tileCount: 144,
    regime: 'local',
    epsQ15: 128,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 5,
    keywords: ['pareto', 'multi objective', 'moo qaoa', 'non convex', 'tradeoff', 'hypervolume'],
  },
  {
    number: 49,
    domainId: 'combinatorial_opt',
    title: 'Supply Chain Warm-Started QAOA',
    summary:
      'Initializing QAOA initial states and custom mixers directly from classical SDP / LP relaxed solutions to accelerate large-scale supply chain network optimization.',
    algorithm: 'Warm-Start QAOA (WS-QAOA) from Goemans-Williamson / LP Relaxation',
    formulation: '|ψ_0⟩ = ⊗_i R_y(2 arcsin(√c*_i))|0⟩ with tailored mixer preserving fixed-point optimality',
    resourceScaling: 'Guarantees solution quality ≥ classical relaxation floor even at shallow depth p = 1–3',
    modality: 'superconducting_50q',
    tileCount: 144,
    regime: 'local',
    epsQ15: 128,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 6,
    keywords: ['supply chain', 'warm start', 'ws qaoa', 'relaxation', 'inventory', 'network'],
  },
  {
    number: 50,
    domainId: 'combinatorial_opt',
    title: 'Spin Glass Benchmark Solvers',
    summary:
      'Solving dense all-to-all Sherrington-Kirkpatrick (SK) spin glass benchmarks using LHZ Parity Twine architectures with strictly local planar 4-body plaquettes.',
    algorithm: 'Parity Architecture (LHZ / Parity Twine) QAOA',
    formulation: 'H_SK = Σ_{i<j} J_{ij} Z_i Z_j mapped to physical parity qubits K_k with C_p = Z_1 Z_2 Z_3 Z_4 constraints',
    resourceScaling: 'Eliminates O(N) SWAP routing depth on planar superconducting grids via constant-depth plaquettes',
    modality: 'superconducting_50q',
    tileCount: 160,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 6,
    keywords: ['spin glass', 'sherrington kirkpatrick', 'parity twine', 'lhz', 'ising', 'benchmark'],
  },

  // =========================================================================
  // DOMAIN 6: Financial Engineering & Quantitative Economics (51-60)
  // =========================================================================
  {
    number: 51,
    domainId: 'financial_engineering',
    title: 'Dynamic Portfolio Optimization',
    summary:
      'Optimizing multi-period asset allocation balancing expected return, covariance risk, transaction costs, and sector concentration limits under real-world constraints.',
    algorithm: 'Markowitz Mean-Variance QAOA / CVaR-VQE with Transaction Penalties',
    formulation: 'min_w q w^T Σ w - μ^T w + λ_tc ||w - w_{t-1}||_1 s.t. Σ w_i = B',
    resourceScaling: '16–64 asset-lot qubits · CVaR tail aggregation focuses shots on low-energy optimal allocations',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'xy_ring_mixer',
    defaultQubits: 5,
    keywords: ['portfolio optimization', 'markowitz', 'asset allocation', 'sharpe', 'covariance', 'finance'],
  },
  {
    number: 52,
    domainId: 'financial_engineering',
    title: 'Financial Option & Derivative Valuation',
    summary:
      'Accelerating Monte Carlo pricing of European, Asian, barrier, and autocallable derivatives with quadratic convergence via Iterative Quantum Amplitude Estimation (IQAE).',
    algorithm: 'Iterative Quantum Amplitude Estimation (IQAE) + Payoff Oracle',
    formulation: 'E[f(S_T)] = e^{-rT} ∫ max(S_T - K, 0) p(S_T) dS_T loaded via qGAN/log-normal state prep',
    resourceScaling: 'O(1/ε) oracle queries vs O(1/ε²) classical Monte Carlo (quadratic speedup in precision ε)',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'grover_amp_est',
    defaultQubits: 5,
    keywords: ['option pricing', 'derivative', 'monte carlo', 'qae', 'amplitude estimation', 'black scholes', 'payoff'],
  },
  {
    number: 53,
    domainId: 'financial_engineering',
    title: 'Credit Risk Classification',
    summary:
      'Extracting predictive non-linear financial features for corporate default and credit scoring via digitized counterdiabatic spin-glass evolution.',
    algorithm: 'Counterdiabatic Spin-Glass Reservoir + Quantum Risk Classifier',
    formulation: 'z_feat = ⟨ψ(x; τ)|O_k|ψ(x; τ)⟩ under data-encoded H(x) + counterdiabatic H_CD',
    resourceScaling: '12–32 feature qubits · improves AUC-ROC on imbalanced default regimes with compact feature maps',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 5,
    keywords: ['credit risk', 'default', 'credit scoring', 'counterdiabatic', 'classification', 'financial risk'],
  },
  {
    number: 54,
    domainId: 'financial_engineering',
    title: 'Trading Strategy Back-Testing',
    summary:
      'Optimizing time-dependent multi-step portfolio rebalancing trajectories and execution schedules via domain-specific variational quantum eigensolvers.',
    algorithm: 'Multi-Period Dynamic Rebalancing VQE with Market-Impact Cost',
    formulation: 'max Σ_{t=1}^T (r_t^T w_t - γ w_t^T Σ_t w_t - c_imp ||Δw_t||²)',
    resourceScaling: 'T × N_asset encoded registers · time-coupled ZZ terms penalize excessive turnover slippage',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 112,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 6,
    keywords: ['trading strategy', 'backtesting', 'rebalancing', 'slippage', 'execution', 'vqe'],
  },
  {
    number: 55,
    domainId: 'financial_engineering',
    title: 'Stochastic Volatility Modeling',
    summary:
      'Modeling multi-asset stochastic volatility surfaces (Heston/SABR), Value-at-Risk (VaR), and Conditional VaR tail-risk exposure via quantum amplitude estimation.',
    algorithm: 'Quantum Monte Carlo for Heston SDE + Bisection VaR/CVaR QAE',
    formulation: 'dS_t = μ S_t dt + √v_t S_t dW^S_t,  dv_t = κ(θ - v_t)dt + ξ √v_t dW^v_t',
    resourceScaling: 'Quadratic O(1/ε) speedup for 99.5% extreme tail-loss quantiles and regulatory stress tests',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'grover_amp_est',
    defaultQubits: 5,
    keywords: ['stochastic volatility', 'heston', 'sabr', 'var', 'cvar', 'tail risk', 'value at risk', 'volatility surface'],
  },
  {
    number: 56,
    domainId: 'financial_engineering',
    title: 'Subspace-Preserving Asset Selection',
    summary:
      'Restricting discrete portfolio optimization strictly to legally compliant asset combinations (sector caps, cardinality K) without fragile quadratic penalty coefficients.',
    algorithm: 'Dicke-Initialized XY-Mixer & Parity-Preserving QAOA',
    formulation: 'U_M(β) preserves Σ_{i∈S_g} n_i = K_g across every regulatory asset bucket simultaneously',
    resourceScaling: '100% shot validity · eliminates infeasible sample waste on noisy near-term QPUs',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'local',
    epsQ15: 96,
    qasmArchetype: 'xy_ring_mixer',
    defaultQubits: 5,
    keywords: ['subspace preserving', 'asset selection', 'legal combinations', 'xy mixer', 'cardinality', 'compliance'],
  },
  {
    number: 57,
    domainId: 'financial_engineering',
    title: 'Financial Network Contagion Analysis',
    summary:
      'Modeling systemic interbank default cascades and clearing-network failure propagation via projected quantum graph classifiers and Ising cascade Hamiltonians.',
    algorithm: 'Quantum Graph Kernel + Interbank Clearing-Network Ising Solver',
    formulation: 'v_i(t+1) = v_i(t) - Σ_j L_{ij} 1_{default(j)} evaluated across stress-shock ensembles',
    resourceScaling: '20–64 institution nodes · identifies hidden nonlinear cascade tipping points faster than MC',
    modality: 'neutral_atom_64q',
    tileCount: 144,
    regime: 'chaotic',
    epsQ15: 96,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 5,
    keywords: ['financial contagion', 'systemic risk', 'bank default', 'clearing network', 'graph classifier'],
  },
  {
    number: 58,
    domainId: 'financial_engineering',
    title: 'Multi-Asset Risk Rebalancing',
    summary:
      'Dynamically adjusting cross-sector equity, fixed-income, and commodity allocations via quantum-enhanced ensemble regime classifiers.',
    algorithm: 'Quantum Regime-Switching Ensemble Classifier + Risk-Parity Optimizer',
    formulation: 'min Σ_i (w_i (Σw)_i - σ²_p / N)² conditioned on quantum-classified macro regime state',
    resourceScaling: '12–32 regime-feature qubits · adapts covariance shrinkage cleanly during volatility spikes',
    modality: 'superconducting_50q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 112,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 5,
    keywords: ['risk rebalancing', 'multi asset', 'risk parity', 'ensemble', 'macro regime', 'cross sector'],
  },
  {
    number: 59,
    domainId: 'financial_engineering',
    title: 'Real Options Valuation',
    summary:
      'Valuing strategic flexibility, staging, and abandonment options for long-term capital investments in renewable energy, grid storage, and industrial infrastructure.',
    algorithm: 'Quantum Least-Squares Monte Carlo (QLSMC) for American/Real Options',
    formulation: 'V_t = max(Exercise_t, E[e^{-rΔt} V_{t+1} | F_t]) across multi-factor commodity & carbon paths',
    resourceScaling: 'Multi-factor path pricing via amplitude estimation · captures irreversible capex optionality',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'grover_amp_est',
    defaultQubits: 5,
    keywords: ['real options', 'capital investment', 'energy infrastructure', 'american option', 'capex', 'valuation'],
  },
  {
    number: 60,
    domainId: 'financial_engineering',
    title: 'High-Dimensional Portfolio Selection',
    summary:
      'Solving discrete cardinality-constrained, integer-lot portfolio benchmarks at scale where classical branch-and-bound MIP solvers stall exponentially.',
    algorithm: 'Sample-Based Quantum Optimization + Benders / Cutting-Plane Hybrid',
    formulation: 'min x^T Q x - r^T x  s.t.  ||x||_0 ≤ K,  l_i z_i ≤ x_i ≤ u_i z_i,  z_i ∈ {0,1}',
    resourceScaling: 'Decomposes 100–500 asset universes into dense correlation blocks solved on 32–64Q registers',
    modality: 'superconducting_50q',
    tileCount: 160,
    regime: 'local',
    epsQ15: 112,
    qasmArchetype: 'xy_ring_mixer',
    defaultQubits: 6,
    keywords: ['high dimensional portfolio', 'branch and bound', 'cardinality constrained', 'integer lot', 'mip'],
  },

  // =========================================================================
  // DOMAIN 7: Quantum Machine Learning (QML) & AI Primitives (61-70)
  // =========================================================================
  {
    number: 61,
    domainId: 'quantum_ml',
    title: 'Quantum Feature Extraction',
    summary:
      'Embedding low-dimensional tabular and scientific datasets into exponentially large entangled quantum feature Hilbert spaces via IQP and data-reuploading circuits.',
    algorithm: 'Data-Reuploading ZZ-Feature Map / IQP Quantum Encoder',
    formulation: '|φ(x)⟩ = U_Φ(x) H^{⊗n} |0⟩^{⊗n} with U_Φ(x) = exp(i Σ φ_S(x) ∏_{i∈S} Z_i)',
    resourceScaling: '8–24 qubits · Fourier frequency spectrum scales exponentially with reuploading layers',
    modality: 'superconducting_50q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 112,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 4,
    keywords: ['quantum feature', 'feature extraction', 'iqp', 'data reuploading', 'tabular', 'hilbert space'],
  },
  {
    number: 62,
    domainId: 'quantum_ml',
    title: 'Projected Quantum Kernel Classification',
    summary:
      'Building noise-resilient non-linear classifiers using projected quantum state kernels (1-RDM & 2-RDM projections) that avoid exponential kernel concentration.',
    algorithm: 'Projected Quantum Kernel (PQK) + Support Vector Machine',
    formulation: 'K_PQK(x, x\') = exp(-γ Σ_k ||ρ_k(x) - ρ_k(x\')||_F²) from local reduced density matrices',
    resourceScaling: 'O(N) local shadow tomography measurements per sample · avoids vanishing inner-product collapse',
    modality: 'superconducting_50q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 5,
    keywords: ['projected quantum kernel', 'pqk', 'kernel classification', 'svm', 'reduced density matrix', 'non linear'],
  },
  {
    number: 63,
    domainId: 'quantum_ml',
    title: 'Compact Ensemble Learning',
    summary:
      'Training expressive quantum-boosted classification models that match or outperform deep Random Forests while using far fewer base learners and parameters.',
    algorithm: 'QBoost / Quantum-Enhanced AdaBoost Weak-Learner Selection',
    formulation: 'min_{w∈{0,1}^M} Σ_i ( (1/M) Σ_m w_m h_m(x_i) - y_i )² + λ ||w||_0',
    resourceScaling: '16–64 candidate weak learners encoded directly as QUBO/QAOA variables for sparse ensembles',
    modality: 'superconducting_50q',
    tileCount: 112,
    regime: 'local',
    epsQ15: 112,
    qasmArchetype: 'qaoa_maxcut',
    defaultQubits: 5,
    keywords: ['compact ensemble', 'qboost', 'random forest', 'weak learner', 'boosting', 'classification'],
  },
  {
    number: 64,
    domainId: 'quantum_ml',
    title: 'Satellite & Defense Image Recognition',
    summary:
      'Classifying synthetic-aperture radar (SAR), multispectral satellite imagery, and visual anomalies using hybrid Quantum Convolutional Neural Networks (QCNNs).',
    algorithm: 'Translation-Invariant QCNN (Convolutional + Pooling Ansatz)',
    formulation: 'Alternating local 2Q SU(4) conv layers and controlled-unitary pooling reducing N → log N qubits',
    resourceScaling: 'O(log N) circuit depth · provably barren-plateau-free for multispectral edge anomaly detection',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 6,
    keywords: ['satellite', 'defense', 'image recognition', 'qcnn', 'radar', 'sar', 'anomaly detection'],
  },
  {
    number: 65,
    domainId: 'quantum_ml',
    title: 'Generative Data Modeling (QGANs)',
    summary:
      'Synthesizing high-dimensional continuous and discrete financial, molecular, and physical probability distributions using Quantum Generative Adversarial Networks and QCBM.',
    algorithm: 'Quantum Circuit Born Machine (QCBM) / Hybrid QGAN (MMD Loss)',
    formulation: 'p_θ(x) = |⟨x|U(θ)|0⟩|² trained via Maximum Mean Discrepancy or Wasserstein critic',
    resourceScaling: '8–24 qubits · naturally captures multimodal correlations and heavy-tailed joint distributions',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 5,
    keywords: ['qgan', 'qcbm', 'generative', 'born machine', 'synthetic data', 'distribution'],
  },
  {
    number: 66,
    domainId: 'quantum_ml',
    title: 'Hybrid Machine Learning Potentials',
    summary:
      'Combining DFT pre-trained equivariant neural interatomic potentials with delta-learned VQE / QPE refined forces for chemical-accuracy large-scale MD.',
    algorithm: 'Δ-ML Equivariant GNN + Active-Learning VQE Force Oracle',
    formulation: 'E_hybrid(R) = E_DFT-NN(R) + ΔE_quantum(R; θ_VQE) trained on strongly correlated configurations',
    resourceScaling: 'Calls QPU only on high-uncertainty active-learning frames · 1000× MD acceleration',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'pes_gradient',
    defaultQubits: 4,
    keywords: ['machine learning potential', 'mlip', 'delta learning', 'dft', 'vqe force', 'interatomic potential'],
  },
  {
    number: 67,
    domainId: 'quantum_ml',
    title: 'Quantum Topological Data Analysis (TDA)',
    summary:
      'Computing high-dimensional Betti numbers, persistent homology, and multi-scale clustering topology on massive point clouds via combinatorial Laplacian QPE.',
    algorithm: 'LGZ Quantum Persistent Homology & Combinatorial Laplacian QPE',
    formulation: 'β_k = dim ker(Δ_k) where Δ_k = ∂†_k ∂_k + ∂_{k+1} ∂†_{k+1} on k-simplex clique complex',
    resourceScaling: 'Exponential memory compression on high-order simplices · O(N) qubits for N-vertex complex',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'balanced',
    epsQ15: 64,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 5,
    keywords: ['topological data analysis', 'tda', 'betti numbers', 'persistent homology', 'laplacian', 'clustering'],
  },
  {
    number: 68,
    domainId: 'quantum_ml',
    title: 'Counterdiabatic Feature Engineering',
    summary:
      'Preprocessing complex non-linear datasets into linearly separable quantum representations using short-time digitized counterdiabatic spin-glass dynamics.',
    algorithm: 'Digitized Counterdiabatic Quantum Feature Map (DC-QFM)',
    formulation: 'U_CD(x) = exp(-i Δt [H_ising(x) + α_1 A_λ^{(1)}(x)]) capturing higher-order feature interactions',
    resourceScaling: 'Shallow 2–4 layer entangling depth · strong inductive bias without deep barren plateaus',
    modality: 'superconducting_50q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'qml_kernel',
    defaultQubits: 5,
    keywords: ['counterdiabatic', 'feature engineering', 'spin glass dynamics', 'preprocessing', 'qml'],
  },
  {
    number: 69,
    domainId: 'quantum_ml',
    title: 'Quantum-Optimized Ensemble Voting',
    summary:
      'Refining multi-model decision boundaries by selecting optimal diverse classical classifier subsets and voting weights via QUBO/QAOA diversity maximization.',
    algorithm: 'Diversity-Regularized QAOA Ensemble Pruning',
    formulation: 'min_w Σ_i w_i err(h_i) + λ Σ_{i<j} w_i w_j corr(h_i, h_j) s.t. Σ w_i = K',
    resourceScaling: 'Solves NP-hard accuracy-vs-diversity trade-off across 20–64 candidate ML pipelines',
    modality: 'superconducting_50q',
    tileCount: 112,
    regime: 'local',
    epsQ15: 112,
    qasmArchetype: 'xy_ring_mixer',
    defaultQubits: 5,
    keywords: ['ensemble voting', 'classifier subset', 'diversity', 'pruning', 'decision boundary', 'voting'],
  },
  {
    number: 70,
    domainId: 'quantum_ml',
    title: 'AI-Driven Dynamic Circuit Transpilation',
    summary:
      'Deploying learned RL/JEPA transpiler passes and ZYZ Euler fusion to minimize 2-qubit SWAP counts, gate depth, and cross-talk on target QPU coupling topologies.',
    algorithm: 'JEPA-Guided QIR Layout Routing + ZYZ Virtual-Z Commutation Passes',
    formulation: 'min_{π,G\'} [ w_2Q·N_CX(G\') + w_lat·T_crit(G\') + w_err·Σ ε_e ] under target coupling graph G_hw',
    resourceScaling: '15–42% 2Q gate & latency reduction with Lean 4 verified equivalence rewrite templates',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 80,
    qasmArchetype: 'shadow_zne_pec',
    defaultQubits: 5,
    keywords: ['transpilation', 'circuit optimization', 'routing', 'swap reduction', 'compiler', 'qir', 'zyz'],
  },

  // =========================================================================
  // DOMAIN 8: Mathematics, Differential Equations & Cryptography (71-80)
  // =========================================================================
  {
    number: 71,
    domainId: 'math_pde_crypto',
    title: 'RSA Integer Factorization',
    summary:
      'Factoring large semiprime integers N = p·q in polynomial time via Shor’s modular exponentiation and Quantum Fourier Transform period-finding algorithm.',
    algorithm: 'Shor’s Algorithm (Modular Exponentiation + Semi-Classical QFT)',
    formulation: 'Find order r of a^x mod N via QPE on U_a|y⟩ = |a·y mod N⟩ → gcd(a^{r/2} ± 1, N)',
    resourceScaling: '2n + 1 logical qubits (Beauregard) · O(n² log n) Toffoli gates (2048-bit → ~20M physical qubits)',
    modality: 'trapped_ion_32q',
    tileCount: 160,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'qft_shor',
    defaultQubits: 5,
    keywords: ['rsa', 'shor', 'factorization', 'integer factoring', 'period finding', 'semiprime', 'cryptography'],
  },
  {
    number: 72,
    domainId: 'math_pde_crypto',
    title: 'Discrete Logarithm Cryptanalysis',
    summary:
      'Solving discrete logarithm problems over finite fields and elliptic-curve groups (ECDLP) to audit Public Key Infrastructure (PKI) post-quantum migration risk.',
    algorithm: 'Shor Hidden-Subgroup Period Finding over Z_p* & Elliptic Curves',
    formulation: 'Given g, h = g^s mod p (or Q = s·P on E(F_p)), recover secret scalar s via 2D QFT',
    resourceScaling: '9n + 2 log n logical qubits for n-bit elliptic curve (256-bit ECC ≈ 2,330 logical qubits)',
    modality: 'trapped_ion_32q',
    tileCount: 160,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'qft_shor',
    defaultQubits: 5,
    keywords: ['discrete logarithm', 'ecc', 'ecdlp', 'pki', 'post quantum', 'cryptanalysis', 'elliptic curve'],
  },
  {
    number: 73,
    domainId: 'math_pde_crypto',
    title: 'Unstructured Database Search',
    summary:
      'Searching unsorted spaces of size N = 2^n with provable quadratic speedup O(√N) using Grover amplitude amplification and phase-inversion oracles.',
    algorithm: 'Grover’s Amplitude Amplification & Fixed-Point Quantum Search',
    formulation: 'G = (2|s⟩⟨s| - I) O_f iterated k = ⌊(π/4)√(N/M)⌋ times to maximize target probability',
    resourceScaling: 'O(√N) oracle evaluations vs O(N) classical · underpins AES-128/256 symmetric key-security analysis',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'local',
    epsQ15: 80,
    qasmArchetype: 'grover_amp_est',
    defaultQubits: 5,
    keywords: ['grover', 'unstructured search', 'database search', 'oracle', 'amplitude amplification', 'aes'],
  },
  {
    number: 74,
    domainId: 'math_pde_crypto',
    title: 'Multi-Physics PDE Solving',
    summary:
      'Solving linear and weakly non-linear partial differential equations for coupled heat transport, electrostatics, and diffusion via variational and QSVT solvers.',
    algorithm: 'Quantum Singular Value Transformation (QSVT) / Variational PDE Solver',
    formulation: 'L u(x,t) = f(x,t) discretized on 2^n grid points via finite-difference sparse block-encoding',
    resourceScaling: 'n = log₂(N_grid) qubits · O(κ log(1/ε)) query complexity for condition number κ',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 80,
    qasmArchetype: 'hhl_pde',
    defaultQubits: 5,
    keywords: ['pde', 'partial differential equation', 'heat transport', 'diffusion', 'qsvt', 'finite difference'],
  },
  {
    number: 75,
    domainId: 'math_pde_crypto',
    title: 'Computational Fluid Dynamics (CFD)',
    summary:
      'Simulating inviscid Euler, boundary-layer Navier-Stokes, and lattice-Boltzmann fluid dynamics via Carleman linearization and quantum linear solvers.',
    algorithm: 'Carleman Linearization + Quantum Lattice-Boltzmann / HHL Flow Solver',
    formulation: '∂_t u + (u·∇)u = -∇p/ρ + ν∇²u lifted into truncated linear Carleman ODE hierarchy',
    resourceScaling: 'Logarithmic grid-qubit scaling for moderate Reynolds number Re · targets drag & aero-acoustics',
    modality: 'trapped_ion_32q',
    tileCount: 144,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'hhl_pde',
    defaultQubits: 5,
    keywords: ['cfd', 'computational fluid dynamics', 'navier stokes', 'boundary layer', 'carleman', 'fluid'],
  },
  {
    number: 76,
    domainId: 'math_pde_crypto',
    title: 'Linear Systems Inversion (HHL Algorithm)',
    summary:
      'Solving sparse, well-conditioned linear systems Ax = b to extract scalar observables ⟨x|M|x⟩ with polylogarithmic scaling in matrix dimension N.',
    algorithm: 'Harrow-Hassidim-Lloyd (HHL) & QSVT Matrix Inversion',
    formulation: '|b⟩ = Σ β_j |u_j⟩ → QPE(e^{iAt}) → controlled R_y(C/λ_j) → uncompute → |x⟩ ∝ A^{-1}|b⟩',
    resourceScaling: 'O(log(N) s² κ² / ε) (HHL) improved to O(log(N) s κ log(1/ε)) via QSVT polynomial inversion',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'hhl_pde',
    defaultQubits: 5,
    keywords: ['hhl', 'linear systems', 'matrix inversion', 'ax=b', 'sparse matrix', 'condition number'],
  },
  {
    number: 77,
    domainId: 'math_pde_crypto',
    title: 'Radar & Antenna Radiation Optimization',
    summary:
      'Solving Maxwell and Helmholtz wave propagation equations alongside phased-array element placement to optimize radar cross-section and antenna beam patterns.',
    algorithm: 'Quantum Helmholtz Solver + QAOA Phased-Array Aperture Synthesis',
    formulation: '(∇² + k²) E(r) = -iωμ J(r) coupled with sidelobe-suppression array factor optimization',
    resourceScaling: 'Log-grid wave encoding + discrete phase-shifter QAOA · suppresses grating lobes & RCS',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 96,
    qasmArchetype: 'hhl_pde',
    defaultQubits: 5,
    keywords: ['radar', 'antenna', 'helmholtz', 'maxwell', 'wave propagation', 'phased array', 'radiation'],
  },
  {
    number: 78,
    domainId: 'math_pde_crypto',
    title: 'Quantum Phase Estimation (QPE)',
    summary:
      'Estimating eigenphases φ of unitary operators U|u⟩ = e^{2πiφ}|u⟩ to provable Heisenberg-limited precision ε using canonical and iterative QPE.',
    algorithm: 'Canonical QFT-QPE & Kitaev Iterative QPE (Single-Ancilla)',
    formulation: 'Controlled-U^{2^k} phase kickback followed by inverse QFT† yielding m-bit binary phase φ',
    resourceScaling: 'Heisenberg scaling O(1/ε) coherent depth vs O(1/ε²) statistical sampling limit',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 5,
    keywords: ['qpe', 'quantum phase estimation', 'eigenvalue', 'heisenberg limit', 'phase kickback', 'kitaev'],
  },
  {
    number: 79,
    domainId: 'math_pde_crypto',
    title: 'Quantum Fourier Transform (QFT)',
    summary:
      'Executing exact and approximate Quantum Fourier Transforms over multi-qubit registers as the core spectral primitive for period-finding, arithmetic, and phase estimation.',
    algorithm: 'Approximate QFT (AQFT) with Controlled-R_k Phase Truncation',
    formulation: 'QFT|x⟩ = (1/√2^n) Σ_{y=0}^{2^n-1} exp(2πi x·y / 2^n) |y⟩',
    resourceScaling: 'O(n²) exact gates reduced to O(n log(n/ε)) via phase-angle truncation without accuracy loss',
    modality: 'trapped_ion_32q',
    tileCount: 96,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'qft_shor',
    defaultQubits: 5,
    keywords: ['qft', 'quantum fourier transform', 'aqft', 'spectral', 'period finding', 'fourier'],
  },
  {
    number: 80,
    domainId: 'math_pde_crypto',
    title: 'Thermal State Preparation (CETS)',
    summary:
      'Constructing coherent encodings of canonical thermal Gibbs states ρ_β = e^{-βH}/Z at arbitrary inverse temperatures β using CETS and quantum Metropolis sampling.',
    algorithm: 'Coherent Encoding of Thermal States (CETS) / Thermofield Double (TFD)',
    formulation: '|TFD(β)⟩ = Z(β)^{-1/2} Σ_n e^{-β E_n / 2} |E_n⟩_A ⊗ |E_n*⟩_B via QSVT polynomial filter',
    resourceScaling: '2N system+ancilla qubits · enables finite-temperature thermodynamics and partition functions',
    modality: 'trapped_ion_32q',
    tileCount: 128,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'qpe_eigen',
    defaultQubits: 6,
    keywords: ['thermal state', 'gibbs state', 'cets', 'thermofield double', 'partition function', 'finite temperature'],
  },

  // =========================================================================
  // DOMAIN 9: Quantum Open Systems, Noise Control & Error Mitigation (81-90)
  // =========================================================================
  {
    number: 81,
    domainId: 'open_systems_mitigation',
    title: 'Fermi-Hubbard Lattice Dynamics',
    summary:
      'Simulating real-time spin-charge separation, doublon propagation, and out-of-equilibrium correlation spreading in 1D and 2D Fermi-Hubbard chains.',
    algorithm: 'Fermionic SWAP-Network Trotterization + Symmetry Verification',
    formulation: 'U(t) = [exp(-iΔt H_hop) exp(-iΔt H_int)]^{t/Δt} with particle-number post-selection',
    resourceScaling: '16–64 qubits · linear-depth fermionic SWAP networks map 2D hopping onto planar couplers',
    modality: 'superconducting_50q',
    tileCount: 160,
    regime: 'chaotic',
    epsQ15: 80,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['fermi hubbard', 'spin charge separation', 'doublon', 'trotter', 'lattice dynamics', 'fermionic swap'],
  },
  {
    number: 82,
    domainId: 'open_systems_mitigation',
    title: 'Lindblad Open System Simulation',
    summary:
      'Simulating dissipative open quantum system dynamics under Markovian Gorini-Kossakowski-Sudarshan-Lindblad (GKSL) master equations via Stinespring dilation.',
    algorithm: 'Stinespring Ancilla Reset Dilation + Sz.-Nagy Unitary Block-Encoding',
    formulation: 'dρ/dt = -i[H, ρ] + Σ_k γ_k (L_k ρ L†_k - ½{L†_k L_k, ρ})',
    resourceScaling: 'N system qubits + m bath ancillas with mid-circuit reset · tracks steady-state convergence',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'lindblad_open',
    defaultQubits: 5,
    keywords: ['lindblad', 'open system', 'master equation', 'dissipation', 'stinespring', 'gksl'],
  },
  {
    number: 83,
    domainId: 'open_systems_mitigation',
    title: 'Non-Unitary Channel Emulation',
    summary:
      'Emulating arbitrary CPTP Kraus channels including generalized amplitude damping, depolarizing, and pure dephasing channels on digital quantum processors.',
    algorithm: 'Kraus-Operator Stinespring Circuit & Randomized Channel Twirling',
    formulation: 'E(ρ) = Σ_k K_k ρ K†_k with Σ_k K†_k K_k = I engineered via controlled-Ry bath couplings',
    resourceScaling: '1–2 ancilla qubits per single-qubit Kraus channel · verifies exact T1/T2 decay envelopes',
    modality: 'superconducting_50q',
    tileCount: 96,
    regime: 'local',
    epsQ15: 80,
    qasmArchetype: 'lindblad_open',
    defaultQubits: 4,
    keywords: ['non unitary', 'kraus', 'amplitude damping', 'depolarizing', 'dephasing', 'cptp channel'],
  },
  {
    number: 84,
    domainId: 'open_systems_mitigation',
    title: 'Non-Markovian Memory Simulation',
    summary:
      'Modeling structured bath backflow and non-Markovian quantum memory effects where environment correlations persist across multiple interaction steps.',
    algorithm: 'Pseudomode / Collisional Bath-Memory Unitary Circuit',
    formulation: 'dρ/dt = ∫_0^t K(t - τ) ρ(τ) dτ realized via coherent bath-to-bath SWAP memory links',
    resourceScaling: 'Tracks Breuer-Laine-Piilo (BLP) trace-distance revivals quantifying information backflow',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'chaotic',
    epsQ15: 80,
    qasmArchetype: 'lindblad_open',
    defaultQubits: 5,
    keywords: ['non markovian', 'memory effects', 'backflow', 'structured bath', 'pseudomode', 'trace distance'],
  },
  {
    number: 85,
    domainId: 'open_systems_mitigation',
    title: 'Quantum Channel Capacity Revival',
    summary:
      'Simulating collisional open-system models to engineer and measure coherent information and quantum channel capacity revival in noisy communication links.',
    algorithm: 'Collisional Repeated-Interaction Circuit + Coherent Information Estimator',
    formulation: 'Q(E_t) = max_ρ [ S(E_t(ρ)) - S((E_t ⊗ I)(|Φ_ρ⟩⟨Φ_ρ|)) ] across correlated collision steps',
    resourceScaling: 'System + reference + colliding-env qubits · identifies optimal bath-decoupling intervals',
    modality: 'trapped_ion_32q',
    tileCount: 112,
    regime: 'balanced',
    epsQ15: 80,
    qasmArchetype: 'lindblad_open',
    defaultQubits: 5,
    keywords: ['channel capacity', 'collisional model', 'coherent information', 'revival', 'quantum communication'],
  },
  {
    number: 86,
    domainId: 'open_systems_mitigation',
    title: 'Thermodynamic Work Extraction',
    summary:
      'Quantifying ergotropy, quantum battery charging power, and extractable thermodynamic work from non-equilibrium open environments and entangled reservoirs.',
    algorithm: 'Two-Point Measurement (TPM) & Quantum Ergotropy Circuit Protocol',
    formulation: 'W_erg(ρ) = Tr(ρ H) - min_U Tr(U ρ U† H) bounded by non-equilibrium free energy ΔF',
    resourceScaling: 'Tests Jarzynski equality ⟨e^{-βW}⟩ = e^{-βΔF} and collective entanglement charging speedup',
    modality: 'superconducting_50q',
    tileCount: 96,
    regime: 'balanced',
    epsQ15: 96,
    qasmArchetype: 'lindblad_open',
    defaultQubits: 5,
    keywords: ['thermodynamic work', 'ergotropy', 'quantum battery', 'jarzynski', 'non equilibrium', 'work extraction'],
  },
  {
    number: 87,
    domainId: 'open_systems_mitigation',
    title: 'Shadow Tomography & Classical Shadows',
    summary:
      'Predicting exponentially many local and non-local observables, entanglement Rényi entropies, and state fidelities from compact randomized Pauli/Clifford shadows.',
    algorithm: 'Randomized Pauli / Clifford Classical Shadows (Huang-Kueng-Preskill)',
    formulation: 'ρ̂ = (1/M) Σ_m M^{-1}(U†_m |b̂_m⟩⟨b̂_m| U_m) predicting L observables in O(log(L) 3^k / ε²) shots',
    resourceScaling: 'Logarithmic shot complexity in observable count L · cuts VQE Hamiltonian measurement cost 10–100×',
    modality: 'superconducting_50q',
    tileCount: 112,
    regime: 'local',
    epsQ15: 80,
    qasmArchetype: 'shadow_zne_pec',
    defaultQubits: 5,
    keywords: ['shadow tomography', 'classical shadows', 'randomized measurement', 'renyi entropy', 'clifford', 'observables'],
  },
  {
    number: 88,
    domainId: 'open_systems_mitigation',
    title: 'Zero-Noise Extrapolation (ZNE)',
    summary:
      'Amplifying hardware circuit noise deterministically via unitary gate folding (G → G G† G) and extrapolating expectation values cleanly to the zero-noise limit.',
    algorithm: 'Unitary Gate Folding + Richardson / Exponential Zero-Noise Extrapolation',
    formulation: '⟨O⟩_{λ→0} = Σ_k γ_k ⟨O⟩(c_k λ) evaluated at noise scale factors c ∈ {1, 3, 5}',
    resourceScaling: '3–5× shot overhead · suppresses expectation bias by 5–15× on current superconducting & ion QPUs',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'shadow_zne_pec',
    defaultQubits: 5,
    keywords: ['zne', 'zero noise extrapolation', 'gate folding', 'richardson', 'error mitigation', 'expectation'],
  },
  {
    number: 89,
    domainId: 'open_systems_mitigation',
    title: 'Probabilistic Error Cancellation (PEC)',
    summary:
      'Representing ideal quantum gates as quasiprobability linear combinations of noisy physical operations to recover provably unbiased expectation statistics.',
    algorithm: 'Sparse Pauli-Lindblad Noise Learning + Quasiprobability PEC Sampling',
    formulation: 'U_ideal = Σ_i η_i O_i  (η_i ∈ ℝ, γ = Σ|η_i| ≥ 1) yielding unbiased ⟨O⟩ via sign-weighted Monte Carlo',
    resourceScaling: 'Sampling overhead scales as γ^{2D} · combines with Q15 drift gating to bound variance growth',
    modality: 'superconducting_50q',
    tileCount: 144,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'shadow_zne_pec',
    defaultQubits: 5,
    keywords: ['pec', 'probabilistic error cancellation', 'quasiprobability', 'unbiased', 'pauli lindblad', 'mitigation'],
  },
  {
    number: 90,
    domainId: 'open_systems_mitigation',
    title: 'Dynamical Decoupling & Pauli Twirling',
    summary:
      'Inserting XY4/CPMG idle echo sequences and randomized Pauli frame twirling around 2-qubit gates to suppress low-frequency dephasing and convert coherent calibration drift into stochastic Pauli noise.',
    algorithm: 'XY4 / Uhrig Dynamical Decoupling + Randomized Compiling (Pauli Twirling)',
    formulation: 'U_twirl = (P_1 ⊗ P_2) CX (P\'_1 ⊗ P\'_2) averaged over the 16-element Pauli group',
    resourceScaling: 'Zero extra qubits · extends effective T2 coherence 3–8× and eliminates quadratic coherent error accumulation',
    modality: 'superconducting_50q',
    tileCount: 128,
    regime: 'local',
    epsQ15: 64,
    qasmArchetype: 'shadow_zne_pec',
    defaultQubits: 5,
    keywords: ['dynamical decoupling', 'pauli twirling', 'xy4', 'cpmg', 'randomized compiling', 'coherent error', 'idle'],
  },

  // =========================================================================
  // DOMAIN 10: What a Quantum Computer Could Do in 25 Years (~2050 FTQC Era) (91-100)
  // =========================================================================
  {
    number: 91,
    domainId: 'ftqc_2050_horizon',
    title: 'Routine Utility-Scale Computational Chemistry',
    summary:
      'Operating routine, high-throughput fault-tolerant ab initio quantum chemistry pipelines delivering exact chemical-accuracy energetics across thousands of candidate molecules daily.',
    algorithm: 'Batch-Pipelined Double-Factorized Qubitization + Surface-Code Magic-State Factories',
    formulation: 'Automated active-space-free electronic structure at <0.1 kcal/mol with 10^{-12} logical error rates',
    resourceScaling: '2050 FTQC: 2,000–5,000 logical qubits · 10^9–10^{11} Toffolis/molecule in minutes of wall-clock time',
    modality: 'superconducting_50q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 48,
    qasmArchetype: 'ftqc_lattice_surgery',
    defaultQubits: 6,
    keywords: ['2050', 'ftqc', 'utility scale', 'ab initio', 'computational chemistry', 'high throughput'],
  },
  {
    number: 92,
    domainId: 'ftqc_2050_horizon',
    title: 'Full RSA-2048 & ECC Decryption',
    summary:
      'Executing ~10^13 TeraQuOps of fault-tolerant modular arithmetic across millions of physical qubits (or QLDPC equivalents) to factor RSA-2048 and break classical ECC within hours.',
    algorithm: 'Gidney-Ekerå Windowed Shor Architecture + Distilled CCZ Magic-State Factories',
    formulation: '2048-bit discrete-log / factoring via ~2.7B Toffolis at logical error p_L < 10^{-15} (d = 27–31)',
    resourceScaling: '2050 FTQC: ~4,096–6,200 logical qubits · ~10^6–2×10^7 physical qubits · ~8 hours runtime',
    modality: 'superconducting_50q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 32,
    qasmArchetype: 'qft_shor',
    defaultQubits: 6,
    keywords: ['rsa 2048', 'rsa-2048', 'ecc decryption', 'teraquops', '2050', 'gidney', 'millions of qubits'],
  },
  {
    number: 93,
    domainId: 'ftqc_2050_horizon',
    title: 'Exact Enzyme & Catalyst Engineering',
    summary:
      'Designing room-temperature industrial catalysts, synthetic photosynthesis clusters, and artificial nitrogenase enzymes from first principles without active-space approximations.',
    algorithm: 'Full-Valence First-Quantized Qubitization + Explicit Solvent Dynamics',
    formulation: 'Exact coupled electronic-nuclear ground & transition states across >500 correlated orbitals',
    resourceScaling: '2050 FTQC: 8,000–15,000 logical qubits · 10^{12}–10^{14} T-gates per reaction-coordinate sweep',
    modality: 'trapped_ion_32q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 32,
    qasmArchetype: 'ftqc_lattice_surgery',
    defaultQubits: 6,
    keywords: ['exact enzyme', 'catalyst engineering', 'artificial nitrogenase', 'no active space', 'room temperature catalyst'],
  },
  {
    number: 94,
    domainId: 'ftqc_2050_horizon',
    title: 'Full 3D Incompressible Turbulence CFD',
    summary:
      'Resolving full 3D high-Reynolds-number incompressible Navier-Stokes turbulence for aerospace aerodynamics and planetary climate modeling at 10^{20}–10^{24} fault-tolerant cycles.',
    algorithm: 'Fault-Tolerant Quantum Vortex / Carleman-QSVT 3D Spectral Navier-Stokes',
    formulation: 'Direct Numerical Simulation (DNS) across Kolmogorov microscales η ~ Re^{-3/4} in 3D space',
    resourceScaling: '2050 FTQC: 10,000–50,000 logical qubits · 10^{20}–10^{24} logical cycles for full aircraft/climate DNS',
    modality: 'superconducting_50q',
    tileCount: 256,
    regime: 'balanced',
    epsQ15: 32,
    qasmArchetype: 'hhl_pde',
    defaultQubits: 6,
    keywords: ['3d turbulence', 'incompressible', 'aerospace', 'climate model', 'cfd', 'kolmogorov', 'dns'],
  },
  {
    number: 95,
    domainId: 'ftqc_2050_horizon',
    title: 'Distributed Quantum Supercomputing Networks',
    summary:
      'Interconnecting modular multi-QPU cryostats and trapped-ion chambers via coherent microwave and photonic Bell-pair entanglement channels into unified logical fabrics.',
    algorithm: 'Distributed Lattice Surgery + Entanglement-Swapped Teleported CNOTs',
    formulation: 'Non-local logical CX via distilled Bell pairs |Φ^+⟩_{AB} with rate R_Bell > 10^5 Hz',
    resourceScaling: '2050 FTQC: 100–1,000 linked modular QPU blades with cross-module error below surface-code threshold',
    modality: 'neutral_atom_64q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 48,
    qasmArchetype: 'ftqc_lattice_surgery',
    defaultQubits: 6,
    keywords: ['distributed quantum', 'supercomputing network', 'multi qpu', 'photonic interconnect', 'microwave link', 'modular'],
  },
  {
    number: 96,
    domainId: 'ftqc_2050_horizon',
    title: 'PetaQuOp-Scale Fault-Tolerant Computation',
    summary:
      'Sustaining quadrillions (10^{15}) of error-corrected logical operations across 20,000+ logical qubits backed by high-rate QLDPC codes and real-time hardware decoders.',
    algorithm: 'Bivariate-Bicycle QLDPC Memory + Surface-Code Compute Routing (PetaQuOp)',
    formulation: 'Logical error rate p_L < 10^{-18} sustained across >20,000 logical qubits with <1 µs decoder latency',
    resourceScaling: '2050 FTQC: 20,000+ logical qubits · 10^{15}+ PetaQuOps per uninterrupted scientific campaign',
    modality: 'superconducting_50q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 32,
    qasmArchetype: 'ftqc_lattice_surgery',
    defaultQubits: 6,
    keywords: ['petaquop', 'quadrillion', '20000 logical qubits', 'qldpc', 'fault tolerant', 'error corrected'],
  },
  {
    number: 97,
    domainId: 'ftqc_2050_horizon',
    title: 'Predictive Solid-State Energy Materials Discovery',
    summary:
      'Discovering ambient-pressure room-temperature superconductors, ultra-dense solid-state electrolytes, and multi-junction photovoltaics directly from first-principles quantum mechanics.',
    algorithm: 'First-Principles Periodic Qubitization + Phonon-Electron Coupling QPE',
    formulation: 'Ab initio Eliashberg / Hubbard-Holstein T_c prediction across 3D crystal supercells',
    resourceScaling: '2050 FTQC: 5,000–25,000 logical qubits · eliminates empirical trial-and-error materials discovery',
    modality: 'neutral_atom_64q',
    tileCount: 256,
    regime: 'balanced',
    epsQ15: 48,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['room temperature superconductor', 'solid state electrolyte', 'photovoltaic', 'materials discovery', 'first principles'],
  },
  {
    number: 98,
    domainId: 'ftqc_2050_horizon',
    title: 'Simulating Quantum Chromodynamics (QCD)',
    summary:
      'Executing real-time 3+1D non-Abelian SU(3) lattice gauge simulations of quark-gluon plasma, heavy-ion collisions, and nuclear equation-of-state dynamics free of the sign problem.',
    algorithm: '3+1D SU(3) Kogut-Susskind Lattice QCD + Block-Encoded Product Formulas',
    formulation: 'H_QCD = H_color-electric + H_magnetic(plaquette) + H_quark(Wilson/staggered) on L^3 spatial grid',
    resourceScaling: '2050 FTQC: 10,000–100,000 logical qubits · resolves real-time hadronization & neutron-star cores',
    modality: 'neutral_atom_64q',
    tileCount: 256,
    regime: 'chaotic',
    epsQ15: 32,
    qasmArchetype: 'trotter_hubbard',
    defaultQubits: 6,
    keywords: ['qcd', 'quantum chromodynamics', 'su3', 'quark gluon plasma', 'nuclear dynamics', 'sign problem'],
  },
  {
    number: 99,
    domainId: 'ftqc_2050_horizon',
    title: 'Real-Time Quantum-HPC Co-Processing',
    summary:
      'Tightly coupling exascale classical supercomputers with fault-tolerant QPUs to dynamically offload strongly correlated tensor, chemistry, and linear-algebra subroutines in real time.',
    algorithm: 'Low-Latency RDMA / QIR-MPI Co-Processor Dispatch + Dynamic Active-Space Offload',
    formulation: 'Hybrid execution DAG partitioning classical O(N^3) sweeps and FTQPU O(poly log N) correlated kernels',
    resourceScaling: '2050 FTQC: Sub-millisecond classical↔QPU frame exchange with verified Q15 closed-loop control',
    modality: 'superconducting_50q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 48,
    qasmArchetype: 'ftqc_lattice_surgery',
    defaultQubits: 6,
    keywords: ['hpc', 'co processing', 'supercomputer', 'exascale', 'hybrid', 'offload', 'ftqpu'],
  },
  {
    number: 100,
    domainId: 'ftqc_2050_horizon',
    title: 'Global Quantum Internet Communication',
    summary:
      'Deploying entanglement-distilling quantum repeater backbones for provably unhackable global Quantum Key Distribution (QKD) and cryptographic cloud-based blind quantum computing.',
    algorithm: 'Quantum Repeater Entanglement Distillation + Universal Blind Quantum Computation (UBQC)',
    formulation: 'Remote state preparation |+_{θ_i}⟩ + measurement-based brickwork graph hides client data & algorithm',
    resourceScaling: '2050 FTQC: Continental satellite + fiber repeater mesh achieving global fault-tolerant Bell distribution',
    modality: 'trapped_ion_32q',
    tileCount: 256,
    regime: 'local',
    epsQ15: 48,
    qasmArchetype: 'ftqc_lattice_surgery',
    defaultQubits: 6,
    keywords: ['quantum internet', 'qkd', 'quantum repeater', 'blind quantum computing', 'ubqc', 'unhackable'],
  },
];

export const QUANTUM_MASTERY_CAPABILITIES: QuantumMasteryCapability[] = RAW_CAPABILITIES.map(
  (seed) => {
    const domain = QUANTUM_MASTERY_DOMAINS.find((d) => d.id === seed.domainId);
    const id = `cap_${String(seed.number).padStart(3, '0')}`;
    const era: QuantumMasteryEra = domain?.era ?? 'near_term_hybrid';
    const isUnreachableResearch =
      era === 'ftqc_2050' || RESEARCH_ONLY_CAPABILITY_NUMBERS.has(seed.number);
    const roadmapStatus: QuantumMasteryRoadmapStatus = isUnreachableResearch
      ? 'research_horizon'
      : 'active_roadmap';
    const noLiveCodePathReason = RESEARCH_ONLY_CAPABILITY_NUMBERS.has(seed.number)
      ? 'Moved to Research: no live domain solver code path for full active-space embedding.'
      : era === 'ftqc_2050'
        ? '2050 FTQC horizon target: tracked in Research rather than active near-term roadmap.'
        : undefined;
    const maxDeltaQ15 = seed.epsQ15 * 4;
    const maxResyncTicks = provedMaxResyncTicks(seed.epsQ15, 16384);
    return {
      ...seed,
      id,
      era,
      roadmapStatus,
      noLiveCodePathReason,
      hardwareLabel: MODALITY_HARDWARE_LABELS[seed.modality],
      maxDeltaQ15,
      maxResyncTicks,
    };
  },
);

export const QUANTUM_MASTERY_DOMAIN_MAP: Record<
  QuantumMasteryDomainId,
  QuantumMasteryDomainMeta
> = QUANTUM_MASTERY_DOMAINS.reduce(
  (acc, domain) => {
    acc[domain.id] = domain;
    return acc;
  },
  {} as Record<QuantumMasteryDomainId, QuantumMasteryDomainMeta>,
);

export function getCapabilityById(id: string): QuantumMasteryCapability | undefined {
  return QUANTUM_MASTERY_CAPABILITIES.find((c) => c.id === id);
}

export function getCapabilityMeshConfig(cap: QuantumMasteryCapability): {
  modality: ModalityKind;
  tileCount: number;
  regime: CouplingRegime;
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  hardwareLabel: string;
} {
  return {
    modality: cap.modality,
    tileCount: cap.tileCount,
    regime: cap.regime,
    epsQ15: cap.epsQ15,
    maxDeltaQ15: cap.maxDeltaQ15,
    maxResyncTicks: cap.maxResyncTicks,
    hardwareLabel: cap.hardwareLabel,
  };
}

/**
 * Generates an executable, QIR-compatible OpenQASM 3.0 circuit tailored to the
 * capability's archetype and numbered phase signature so it runs cleanly in the
 * exact statevector solver and QIR pass pipeline.
 */
export function buildCapabilityQasm(
  cap: QuantumMasteryCapability,
  requestedQubits?: number | null,
): string {
  const n = Math.max(4, Math.min(8, Math.round(requestedQubits ?? cap.defaultQubits)));
  const phaseA = (0.28 + ((cap.number * 17) % 19) * 0.045).toFixed(4);
  const phaseB = (0.41 + ((cap.number * 23) % 17) * 0.052).toFixed(4);
  const phaseC = (0.19 + ((cap.number * 13) % 21) * 0.039).toFixed(4);

  const lines: string[] = [
    `// #${String(cap.number).padStart(2, '0')} ${cap.title} (${cap.algorithm})`,
    'OPENQASM 3.0;',
    'include "stdgates.inc";',
    `qubit[${n}] q;`,
    `bit[${n}] c;`,
  ];

  switch (cap.qasmArchetype) {
    case 'vqe_uccsd': {
      const half = Math.max(1, Math.floor(n / 2));
      lines.push(Array.from({ length: half }, (_, i) => `x q[${i}];`).join(' '));
      lines.push(
        Array.from({ length: n }, (_, i) =>
          `ry(${i % 2 === 0 ? phaseA : `-${phaseB}`}) q[${i}];`,
        ).join(' '),
      );
      for (let i = 0; i < n - 1; i += 1) {
        lines.push(`cx q[${i}], q[${i + 1}];`);
      }
      lines.push(`rz(${phaseC}) q[${n - 1}];`);
      for (let i = n - 2; i >= 0; i -= 1) {
        lines.push(`cx q[${i}], q[${i + 1}];`);
      }
      lines.push(
        Array.from({ length: n }, (_, i) => `rz(${phaseA}) q[${i}];`).join(' '),
      );
      break;
    }

    case 'pes_gradient': {
      lines.push('x q[0]; x q[1];');
      lines.push(
        Array.from({ length: n }, (_, i) => `ry(${phaseA}) q[${i}];`).join(' '),
      );
      for (let i = 0; i < n - 1; i += 1) {
        lines.push(`cx q[${i}], q[${i + 1}]; rz(${phaseB}) q[${i + 1}]; cx q[${i}], q[${i + 1}];`);
      }
      // Parameter-shift probe rotation (+pi/2 shift reference on active bond qubit)
      lines.push(`ry(1.5708) q[0]; rz(${phaseC}) q[1];`);
      break;
    }

    case 'qaoa_maxcut': {
      lines.push(Array.from({ length: n }, (_, i) => `h q[${i}];`).join(' '));
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        lines.push(`cx q[${i}], q[${next}]; rz(${phaseA}) q[${next}]; cx q[${i}], q[${next}];`);
      }
      lines.push(`cx q[0], q[${Math.floor(n / 2)}]; rz(${phaseC}) q[${Math.floor(n / 2)}]; cx q[0], q[${Math.floor(n / 2)}];`);
      lines.push(Array.from({ length: n }, (_, i) => `rx(${phaseB}) q[${i}];`).join(' '));
      break;
    }

    case 'xy_ring_mixer': {
      // K-of-N feasible Dicke-like Hamming-weight-2 initialization + XY ring mixer
      lines.push('x q[0]; x q[2];');
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        lines.push(`ry(${phaseA}) q[${i}]; cx q[${i}], q[${next}]; rz(${phaseB}) q[${next}]; cx q[${i}], q[${next}];`);
      }
      lines.push(Array.from({ length: n }, (_, i) => `rz(${phaseC}) q[${i}];`).join(' '));
      break;
    }

    case 'adiabatic_anneal': {
      lines.push(Array.from({ length: n }, (_, i) => `h q[${i}];`).join(' '));
      // 2 digitized adiabatic / counterdiabatic Trotter steps
      for (let step = 1; step <= 2; step += 1) {
        const s = (step * 0.45).toFixed(4);
        const cd = (0.22 * step).toFixed(4);
        for (let i = 0; i < n - 1; i += 1) {
          lines.push(`cx q[${i}], q[${i + 1}]; rz(${s}) q[${i + 1}]; cx q[${i}], q[${i + 1}];`);
        }
        lines.push(
          Array.from({ length: n }, (_, i) => `ry(${cd}) q[${i}]; rx(${phaseB}) q[${i}];`).join(' '),
        );
      }
      break;
    }

    case 'qpe_eigen': {
      // Phase register q[0..n-2], eigenstate register q[n-1]
      const target = n - 1;
      lines.push(`x q[${target}];`);
      lines.push(Array.from({ length: target }, (_, i) => `h q[${i}];`).join(' '));
      for (let i = 0; i < target; i += 1) {
        const angle = ((1 << i) * Number(phaseA)).toFixed(4);
        lines.push(`cx q[${i}], q[${target}]; rz(${angle}) q[${target}]; cx q[${i}], q[${target}];`);
      }
      // Inverse QFT on phase register
      for (let i = target - 1; i >= 0; i -= 1) {
        lines.push(`h q[${i}];`);
        if (i > 0) {
          lines.push(`cx q[${i}], q[${i - 1}]; rz(-0.7854) q[${i - 1}]; cx q[${i}], q[${i - 1}];`);
        }
      }
      break;
    }

    case 'qft_shor': {
      lines.push(`x q[0]; h q[1];`);
      for (let i = 0; i < n; i += 1) {
        lines.push(`h q[${i}];`);
        for (let j = i + 1; j < Math.min(n, i + 3); j += 1) {
          const theta = (Math.PI / (1 << (j - i))).toFixed(4);
          lines.push(`cx q[${j}], q[${i}]; rz(${theta}) q[${i}]; cx q[${j}], q[${i}];`);
        }
      }
      lines.push(`rz(${phaseC}) q[${n - 1}];`);
      break;
    }

    case 'grover_amp_est': {
      const hAll = Array.from({ length: n }, (_, i) => `h q[${i}];`).join(' ');
      const xAll = Array.from({ length: n }, (_, i) => `x q[${i}];`).join(' ');
      lines.push(hAll);
      lines.push(`ry(${phaseA}) q[0]; ry(${phaseB}) q[${n - 1}];`);
      for (let i = 0; i < n - 1; i += 2) {
        lines.push(`cz q[${i}], q[${i + 1}];`);
      }
      if (n % 2 === 1) lines.push(`cz q[${n - 2}], q[${n - 1}];`);
      lines.push(hAll, xAll, `cz q[0], q[${n - 1}];`, xAll, hAll);
      break;
    }

    case 'trotter_hubbard': {
      // Alternating staggered occupation + Heisenberg/Hubbard hopping & interaction layers
      lines.push(
        Array.from({ length: n }, (_, i) => (i % 2 === 0 ? `x q[${i}];` : `h q[${i}];`)).join(' '),
      );
      for (let layer = 0; layer < 2; layer += 1) {
        const start = layer % 2;
        for (let i = start; i < n - 1; i += 2) {
          lines.push(`cx q[${i}], q[${i + 1}]; rz(${phaseA}) q[${i + 1}]; rx(${phaseB}) q[${i}]; cx q[${i}], q[${i + 1}];`);
        }
      }
      lines.push(Array.from({ length: n }, (_, i) => `rz(${phaseC}) q[${i}];`).join(' '));
      break;
    }

    case 'topological_braid': {
      // Plaquette stabilizer preparation + non-Abelian braid-move sequence
      lines.push('h q[0]; h q[2];');
      lines.push('cx q[0], q[1]; cx q[2], q[3]; cx q[1], q[2];');
      if (n >= 5) lines.push('cx q[3], q[4];');
      lines.push(`rz(${phaseA}) q[1]; ry(${phaseB}) q[2]; cz q[0], q[3];`);
      lines.push(`cx q[2], q[1]; rz(${phaseC}) q[1]; cx q[2], q[1];`);
      break;
    }

    case 'lindblad_open': {
      // System qubits q[0..n-2] coupled to bath ancilla q[n-1] via Stinespring damping channel
      const bath = n - 1;
      lines.push(Array.from({ length: bath }, (_, i) => `h q[${i}]; rz(${phaseA}) q[${i}];`).join(' '));
      for (let i = 0; i < bath; i += 1) {
        lines.push(`cx q[${i}], q[${bath}]; ry(${phaseB}) q[${bath}]; cx q[${bath}], q[${i}];`);
      }
      lines.push(`rz(${phaseC}) q[0];`);
      break;
    }

    case 'shadow_zne_pec': {
      // Core entangler + Pauli-twirled ZNE fold (G G† G) + XY4 echo + randomized shadow basis
      lines.push('h q[0];');
      for (let i = 0; i < n - 1; i += 1) {
        lines.push(`cx q[${i}], q[${i + 1}];`);
      }
      // Unitary gate fold & XY4 echo on primary coupler
      lines.push(`cx q[0], q[1]; x q[0]; y q[1]; cx q[0], q[1]; x q[0]; y q[1];`);
      lines.push(
        Array.from({ length: n }, (_, i) =>
          i % 3 === 0 ? `h q[${i}];` : i % 3 === 1 ? `rx(${phaseA}) q[${i}];` : `ry(${phaseB}) q[${i}];`,
        ).join(' '),
      );
      break;
    }

    case 'qml_kernel': {
      // Data-reuploading ZZ quantum feature map + projected readout rotations
      lines.push(Array.from({ length: n }, (_, i) => `h q[${i}]; rz(${phaseA}) q[${i}];`).join(' '));
      for (let i = 0; i < n - 1; i += 1) {
        lines.push(`cx q[${i}], q[${i + 1}]; rz(${phaseB}) q[${i + 1}]; cx q[${i}], q[${i + 1}];`);
      }
      lines.push(Array.from({ length: n }, (_, i) => `ry(${phaseC}) q[${i}];`).join(' '));
      lines.push(`cx q[0], q[${n - 1}]; rz(${phaseA}) q[${n - 1}]; cx q[0], q[${n - 1}];`);
      break;
    }

    case 'hhl_pde': {
      // Clock/QPE qubits q[0..1], system grid q[2..n-2], inversion ancilla q[n-1]
      const anc = n - 1;
      lines.push(`h q[0]; h q[1]; ry(${phaseA}) q[2];`);
      lines.push(`cx q[0], q[2]; rz(${phaseB}) q[2]; cx q[0], q[2];`);
      if (n >= 5) lines.push(`cx q[1], q[3]; rz(${phaseC}) q[3]; cx q[1], q[3];`);
      // Controlled reciprocal eigenvalue rotation onto ancilla
      lines.push(`cx q[0], q[${anc}]; ry(${phaseA}) q[${anc}]; cx q[1], q[${anc}]; ry(${phaseB}) q[${anc}];`);
      lines.push('h q[0]; h q[1];');
      break;
    }

    case 'ftqc_lattice_surgery':
    default: {
      // Surface-code / QLDPC logical patch parity check + lattice-surgery XX merge
      const dataN = Math.max(3, Math.floor(n / 2));
      const ancN = n - dataN;
      lines.push(Array.from({ length: ancN }, (_, i) => `h q[${dataN + i}];`).join(' '));
      for (let a = 0; a < ancN; a += 1) {
        const ancIdx = dataN + a;
        const d0 = a % dataN;
        const d1 = (a + 1) % dataN;
        lines.push(`cx q[${ancIdx}], q[${d0}]; cx q[${ancIdx}], q[${d1}];`);
      }
      lines.push(`rz(${phaseA}) q[0]; ry(${phaseB}) q[1];`);
      lines.push(Array.from({ length: ancN }, (_, i) => `h q[${dataN + i}];`).join(' '));
      break;
    }
  }

  lines.push('c = measure q;');
  return lines.join('\n');
}

export function buildCapabilityResearchPrompt(cap: QuantumMasteryCapability): string {
  const domain = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
  const eraLabel = cap.era === 'ftqc_2050' ? '2050 Mature FTQC Era' : 'Near-Term & Hybrid Era';
  return `Conduct a rigorous quantum engineering analysis of Capability #${cap.number}: ${cap.title} (${domain.label} · ${eraLabel}). Evaluate the ${cap.algorithm} formulation (${cap.formulation}), qubit and gate resource scaling (${cap.resourceScaling}), optimal hardware allocation on ${cap.hardwareLabel} (${cap.tileCount} 4D tiles, ${cap.regime} coupling, Q15 eps=${cap.epsQ15}), Lean 4 safety bounds, and executable OpenQASM 3.0 circuit verification.`;
}

export function buildCapabilityChatPrompt(cap: QuantumMasteryCapability): string {
  return `Architect and simulate Capability #${cap.number}: ${cap.title} using ${cap.algorithm}. Auto-configure the 4D Quantum Mesh (${cap.hardwareLabel}, Q15 eps=${cap.epsQ15}), verify the formulation (${cap.formulation}), detail resource scaling (${cap.resourceScaling}), and compile the executable OpenQASM 3.0 circuit through QIR.`;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'that',
  'this',
  'using',
  'via',
  'quantum',
  'model',
  'modeling',
  'simulation',
  'simulating',
  'computing',
  'optimization',
  'algorithm',
  'system',
  'systems',
  'how',
  'what',
  'can',
  'run',
  'build',
  'help',
]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when `needle` occurs in `haystack` as whole words (not inside a longer word). */
function containsWord(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const flat = (t: string) => t.replace(/[-_/]+/g, ' ');
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(flat(needle))}(?=$|[^a-z0-9])`).test(flat(haystack));
}

function tokenizeQuery(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+\-_]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function matchQuantumMasteryCapabilities(
  query: string,
  limit = 3,
): Array<{ capability: QuantumMasteryCapability; score: number }> {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];

  // Explicit capability number match (e.g. "Capability #42" or "cap_042")
  const explicitNum =
    trimmed.match(/\bcap_0*(\d{1,3})\b/)?.[1] ??
    trimmed.match(/capability\s*#?\s*(\d{1,3})\b/)?.[1];
  if (explicitNum) {
    const num = Number(explicitNum);
    const exact = QUANTUM_MASTERY_CAPABILITIES.find((c) => c.number === num);
    if (exact) {
      return [{ capability: exact, score: 100 }];
    }
  }

  const tokens = tokenizeQuery(trimmed);
  if (tokens.length === 0) return [];

  const scored: Array<{ capability: QuantumMasteryCapability; score: number }> = [];

  for (const cap of QUANTUM_MASTERY_CAPABILITIES) {
    const titleLower = cap.title.toLowerCase();
    const summaryLower = cap.summary.toLowerCase();
    const algoLower = cap.algorithm.toLowerCase();
    const formLower = cap.formulation.toLowerCase();
    const domainLower = (QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId]?.label ?? '').toLowerCase();

    let score = 0;
    // Strong evidence: the title or a curated keyword appears as a phrase in the question.
    let strong = false;

    if (containsWord(trimmed, titleLower)) {
      score += 45;
      strong = true;
    }

    for (const kw of cap.keywords) {
      const kwLower = kw.toLowerCase();
      if (containsWord(trimmed, kwLower)) {
        score += kwLower.includes(' ') ? 16 : 11;
        strong = true;
      }
    }

    // Weak evidence: single words shared with the description. Whole words only, so
    // "value" no longer matches "Value-at-Risk" on its own and "once" doesn't match "concentrated".
    const headlineHits = new Set<string>();
    for (const tok of tokens) {
      if (containsWord(titleLower, tok)) {
        score += 6;
        headlineHits.add(tok);
      } else if (containsWord(algoLower, tok)) {
        score += 5;
        headlineHits.add(tok);
      } else if (containsWord(summaryLower, tok)) score += 3;
      else if (containsWord(formLower, tok)) score += 2.5;
      else if (containsWord(domainLower, tok)) score += 1.5;
    }

    // Without a keyword or title hit, at least two distinct headline words must agree.
    if (score >= 8 && (strong || headlineHits.size >= 2)) {
      scored.push({ capability: cap, score: Number(score.toFixed(1)) });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.capability.number - b.capability.number)
    .slice(0, limit);
}
