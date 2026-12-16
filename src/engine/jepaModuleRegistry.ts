import type {
  BackendApiDomainId,
  JepaAnyModuleId,
  ModulePolicy,
  StudioModuleId,
} from '../types/workbench';

export interface StudioModuleDefinition {
  id: StudioModuleId;
  label: string;
  displayName: string;
  shortLabel: string;
  description: string;
  commitBudgetMs: number;
  usesWebGpu: boolean;
  initialWeightsQ15: number[];
  defaultPolicy: ModulePolicy;
}

const BASE_POLICY: ModulePolicy = {
  density: 'comfortable',
  motionMode: 'normal',
  collapseSecondaryPanels: false,
  tickThrottleMs: 120,
  renderWindowSize: 48,
  streamFlushMs: 32,
  prewarmWebGpu: true,
  strictSanitizer: true,
  maxPayloadChars: 16_000,
};

export function clonePolicy(policy: ModulePolicy): ModulePolicy {
  return { ...policy };
}

export const STUDIO_MODULE_IDS: StudioModuleId[] = [
  'chat',
  'research',
  'qpus',
  'mesh',
  'neural',
  'overview',
  'viewport',
  'compiler',
  'sweeps',
  'audit',
  'releases',
  'kernels',
  'account',
];

const STUDIO_MODULE_SET = new Set<string>(STUDIO_MODULE_IDS);

export function isStudioModuleId(value: string): value is StudioModuleId {
  return STUDIO_MODULE_SET.has(value);
}

export const BACKEND_API_DOMAIN_IDS: BackendApiDomainId[] = [
  'api_chat',
  'api_research',
  'api_lean',
  'api_qpu',
  'api_jepa_shard',
  'api_zepto',
  'api_math',
  'api_market',
  'api_payments',
  'api_auth_integrations',
  'api_lattice_compiler',
];

export const STUDIO_MODULE_REGISTRY: Record<StudioModuleId, StudioModuleDefinition> = {
  chat: {
    id: 'chat',
    label: 'WorkBenchQ Chat Studio',
    displayName: 'WorkBenchQ Chat Studio',
    shortLabel: 'Chat',
    description: 'Local formal verification chat composer and thread manager',
    commitBudgetMs: 16,
    usesWebGpu: false,
    initialWeightsQ15: [2048, -1024, 1536, 768, -512, 1280, 640, -256],
    defaultPolicy: { ...BASE_POLICY },
  },
  research: {
    id: 'research',
    label: 'Deep Research Engine',
    displayName: 'Deep Research Engine',
    shortLabel: 'Research',
    description: 'BM25 + Lean AST synthesis pipeline',
    commitBudgetMs: 18,
    usesWebGpu: false,
    initialWeightsQ15: [1792, 1024, -768, 1280, 512, -384, 896, 256],
    defaultPolicy: { ...BASE_POLICY },
  },
  qpus: {
    id: 'qpus',
    label: 'Quantum Hardware & Market',
    displayName: 'Quantum Hardware & Market',
    shortLabel: 'Hardware',
    description: 'Google Willow, Sycamore, IBM, Quantinuum, IonQ, QuEra fleet, Pareto frontier & vendor onboarding',
    commitBudgetMs: 18,
    usesWebGpu: false,
    initialWeightsQ15: [2240, 1152, -768, 1408, 704, -384, 960, 320],
    defaultPolicy: { ...BASE_POLICY },
  },
  mesh: {
    id: 'mesh',
    label: 'Multi-QPU Mesh & Matchmaker',
    displayName: 'Multi-QPU Mesh & Matchmaker',
    shortLabel: 'Mesh',
    description: 'Cross-QPU syndrome orchestrator and 10k-qubit stitcher',
    commitBudgetMs: 22,
    usesWebGpu: true,
    initialWeightsQ15: [2560, 1280, -1024, 1536, 896, -512, 1024, 384],
    defaultPolicy: { ...BASE_POLICY, renderWindowSize: 64 },
  },
  neural: {
    id: 'neural',
    label: 'Q15 JEPA Neural Engine',
    displayName: 'Q15 JEPA Neural Engine',
    shortLabel: 'Neural',
    description: 'Fixed-point latent world model and shard flywheel',
    commitBudgetMs: 20,
    usesWebGpu: true,
    initialWeightsQ15: [2304, -1280, 1792, 1024, -640, 1408, 768, -320],
    defaultPolicy: { ...BASE_POLICY },
  },
  overview: {
    id: 'overview',
    label: 'Knowledge Studio & Wiki',
    displayName: 'Knowledge Studio & Wiki',
    shortLabel: 'Knowledge',
    description: 'Lean 4 verified knowledge articles and empirical telemetry',
    commitBudgetMs: 18,
    usesWebGpu: false,
    initialWeightsQ15: [1664, 896, -640, 1152, 512, -256, 768, 384],
    defaultPolicy: { ...BASE_POLICY },
  },
  viewport: {
    id: 'viewport',
    label: '3D Regge & WebGPU Viewport',
    displayName: '3D Regge & WebGPU Viewport',
    shortLabel: 'Viewport',
    description: 'Three.js instanced Regge spacetime lattice and 10k surface-code heat map',
    commitBudgetMs: 24,
    usesWebGpu: true,
    initialWeightsQ15: [2816, 1536, -1152, 1664, 1024, -640, 1152, 512],
    defaultPolicy: { ...BASE_POLICY, renderWindowSize: 72, tickThrottleMs: 90 },
  },
  compiler: {
    id: 'compiler',
    label: 'OpenQASM 3.0 & QIR Compiler',
    displayName: 'OpenQASM 3.0 & QIR Compiler',
    shortLabel: 'Compiler',
    description: 'Deterministic QIR loop unrolling and statevector executor',
    commitBudgetMs: 18,
    usesWebGpu: true,
    initialWeightsQ15: [2176, -896, 1408, 960, -448, 1216, 640, -192],
    defaultPolicy: { ...BASE_POLICY },
  },
  sweeps: {
    id: 'sweeps',
    label: 'Sweeps & CLI Studio',
    displayName: 'Sweeps & CLI Studio',
    shortLabel: 'Sweeps',
    description: 'Parameter grid search and Rust/WGSL exporter',
    commitBudgetMs: 18,
    usesWebGpu: true,
    initialWeightsQ15: [1920, 768, -512, 1088, 640, -320, 832, 256],
    defaultPolicy: { ...BASE_POLICY },
  },
  audit: {
    id: 'audit',
    label: 'Lean 4 Audit & 200k Stress',
    displayName: 'Lean 4 Audit & 200k Stress',
    shortLabel: 'Audit',
    description: 'IBP interval certification and 64-round Freivalds parity suite',
    commitBudgetMs: 20,
    usesWebGpu: true,
    initialWeightsQ15: [2432, -1152, 1664, 896, -512, 1344, 704, -256],
    defaultPolicy: { ...BASE_POLICY },
  },
  releases: {
    id: 'releases',
    label: 'JEPA Releases & Backups',
    displayName: 'JEPA Releases & Backups',
    shortLabel: 'Releases',
    description: 'Content-addressed workspace policy changelist and point-in-time vault',
    commitBudgetMs: 16,
    usesWebGpu: false,
    initialWeightsQ15: [1536, 640, -384, 896, 384, -192, 640, 128],
    defaultPolicy: { ...BASE_POLICY },
  },
  kernels: {
    id: 'kernels',
    label: 'Kernels of Truth & Arena',
    displayName: 'Kernels of Truth & Arena',
    shortLabel: 'Kernels',
    description: 'Verified frontier quantum breakthroughs, bounties, and kernel discovery leaderboard',
    commitBudgetMs: 18,
    usesWebGpu: false,
    initialWeightsQ15: [1856, -768, 1280, 896, -384, 1024, 576, -192],
    defaultPolicy: { ...BASE_POLICY },
  },
  account: {
    id: 'account',
    label: 'Account & System Settings',
    displayName: 'Account & System Settings',
    shortLabel: 'Account',
    description: 'Linked hardware, WebGPU preferences, and membership tokens',
    commitBudgetMs: 16,
    usesWebGpu: false,
    initialWeightsQ15: [1408, 512, -256, 768, 320, -128, 512, 128],
    defaultPolicy: { ...BASE_POLICY },
  },
};

export const BACKEND_DOMAIN_LABELS: Record<BackendApiDomainId, { label: string; route: string }> = {
  api_chat: { label: 'Chat Inference API', route: '/api/chat' },
  api_research: { label: 'Deep Research API', route: '/api/research' },
  api_lean: { label: 'Lean 4 Compiler & Repair', route: '/api/lean-compile-repair' },
  api_qpu: { label: 'QPU Proxy Gateway', route: '/api/qpu/*' },
  api_jepa_shard: { label: 'JEPA Q15 Shard Seal', route: '/api/jepa-shard' },
  api_zepto: { label: 'Zepto Groth16 & Kernels API', route: '/api/zepto/*, /api/kernels/*' },
  api_math: { label: 'OpenAI Math Lean Corpus API', route: '/api/openai-math/*' },
  api_market: { label: 'QPU Spot Market API', route: '/api/qpu/market/*' },
  api_payments: { label: 'Payments & Billing API', route: '/api/payments/*' },
  api_auth_integrations: { label: 'Auth, Passkey & GitHub API', route: '/api/me, /api/passkey/*, /api/github/*' },
  api_lattice_compiler: { label: '4D Lattice Stitch & Batch QIR API', route: '/api/lattice/*, /api/compiler/*' },
};

export const MODULE_DISPLAY_NAMES: Record<JepaAnyModuleId, string> = {
  chat: STUDIO_MODULE_REGISTRY.chat.displayName,
  research: STUDIO_MODULE_REGISTRY.research.displayName,
  qpus: STUDIO_MODULE_REGISTRY.qpus.displayName,
  mesh: STUDIO_MODULE_REGISTRY.mesh.displayName,
  neural: STUDIO_MODULE_REGISTRY.neural.displayName,
  overview: STUDIO_MODULE_REGISTRY.overview.displayName,
  viewport: STUDIO_MODULE_REGISTRY.viewport.displayName,
  compiler: STUDIO_MODULE_REGISTRY.compiler.displayName,
  sweeps: STUDIO_MODULE_REGISTRY.sweeps.displayName,
  audit: STUDIO_MODULE_REGISTRY.audit.displayName,
  releases: STUDIO_MODULE_REGISTRY.releases.displayName,
  kernels: STUDIO_MODULE_REGISTRY.kernels.displayName,
  account: STUDIO_MODULE_REGISTRY.account.displayName,
  api_chat: BACKEND_DOMAIN_LABELS.api_chat.label,
  api_research: BACKEND_DOMAIN_LABELS.api_research.label,
  api_lean: BACKEND_DOMAIN_LABELS.api_lean.label,
  api_qpu: BACKEND_DOMAIN_LABELS.api_qpu.label,
  api_jepa_shard: BACKEND_DOMAIN_LABELS.api_jepa_shard.label,
  api_zepto: BACKEND_DOMAIN_LABELS.api_zepto.label,
  api_math: BACKEND_DOMAIN_LABELS.api_math.label,
  api_market: BACKEND_DOMAIN_LABELS.api_market.label,
  api_payments: BACKEND_DOMAIN_LABELS.api_payments.label,
  api_auth_integrations: BACKEND_DOMAIN_LABELS.api_auth_integrations.label,
  api_lattice_compiler: BACKEND_DOMAIN_LABELS.api_lattice_compiler.label,
};
