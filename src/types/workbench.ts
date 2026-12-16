export type NavTab =
  | 'chat'
  | 'research'
  | 'qpus'
  | 'mesh'
  | 'neural'
  | 'overview'
  | 'viewport'
  | 'compiler'
  | 'audit'
  | 'releases'
  | 'kernels'
  | 'account';

export interface UserWorkspacePrefs {
  defaultIncludeTelemetry: boolean;
  defaultViewMode3D: boolean;
  autoPlaySimulation: boolean;
  compactMetrics: boolean;
}

export type ComputeBackendKind = 'webgpu' | 'cpu';

export type TileStatus = 'nominal' | 'divergent' | 'resync' | 'anchored' | 'rolled_back';

export type CouplingRegime = 'local' | 'balanced' | 'chaotic';

export type ModalityKind = 'superconducting_50q' | 'trapped_ion_32q' | 'neutral_atom_64q';

export type EpistemicMode = 'numerical_scan' | 'formally_proved';

export interface GateEnvelope {
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  maxActiveExactSlots: number;
  batchWindowTicks: number;
  envelopeHash: string;
  maxSqErrQ15?: number;
  minMarginQ15?: number;
  clampAlphaQ15?: number;
  subEpsDriftCapQ15?: number;
  seedId?: number;
  windowNonce?: number;
}

export interface TileFrame4D {
  tileId: number;
  coord: [number, number, number, number]; // x, y, z, tSlab
  channelStart: number;
  channelLen: number;
  actualQ15: number;
  predQ15: number;
  clampedDeltaQ15: number;
  residualBits3: number; // 0 if silent, 1..7 encoded 3-bit residual slot
  spatialErrQ15: number;
  temporalDriftQ15: number;
  ticksSinceAnchor: number;
  activeBranchId: number;
  anchorSourceQubit: number | null;
  status: TileStatus;
  /** What the model missed at prediction time (actual - pred before correction), set after a step. */
  missQ15?: number;
}

export interface SpeculativeBranchState {
  branchId: number;
  syndromePattern: string;
  probabilityQ15: number;
  predictedSavingsPct: number;
  committed: boolean;
  rolledBack: boolean;
}

export interface StepBatchReport {
  tick: number;
  /** Lanes that advanced on the 3-bit wire this tick (rollback lanes resync exactly instead). */
  wireTransitions?: WireTransition[];
  backend: ComputeBackendKind;
  parityVerified: boolean;
  gpuDigestHex: string;
  cpuDigestHex: string;
  executionUs: number;
  cpuLatencyUs: number;
  gpuLatencyUs: number;
  gpuMeasured: boolean;
  baselineExecutionUs: number;
  totalTiles: number;
  totalChannels: number;
  divergentTileIds: number[];
  resyncTileIds: number[];
  anchoredTileIds: number[];
  rollbackCount: number;
  silentWirePct: number;
  qpuCallsSaved: number;
  savingsPct: number;
  readbackBytes: number;
  baselineBytes: number;
  rmseQ15: number;
  lInfErrQ15: number;
  traceHash: string;
  branches: SpeculativeBranchState[];
}

export interface SealedWindowHeader {
  windowId: number;
  tickStart: number;
  tickEnd: number;
  batchSizeW: number;
  totalQpuCallsSaved: number;
  prevWindowHash: string;
  windowHash: string;
  envelopeHash: string;
  queueDepth: number;
  backpressureActive: boolean;
  tampered: boolean;
  byzantineInjected: boolean;
  verificationValid: boolean;
  /**
   * Groth16 receipt for this window's 3-bit wire (zk/circuits/zepto_window.circom).
   * proving: sent to the prover. verified: the proof checked and the receiver's own commitments
   * matched. rejected: the proof, the commitments or the witness failed. skipped: not sampled
   * (the prover was busy). unavailable: no prover reachable. Only `verified` windows are final.
   */
  snarkStatus: 'proving' | 'verified' | 'rejected' | 'skipped' | 'unavailable';
  /** Measured proving time on the server; 0 until a proof exists. */
  proofLatencyMs: number;
  /** 3-bit lanes covered by the receipt (non-rollback lanes of the sealing tick, at most 64). */
  snarkLanes?: number;
  /** Why the window is not verified, when it is not. */
  snarkNote?: string;
}

/** One lane of the 3-bit wire on one tick: what the sender predicted, saw, and sent. */
export interface WireTransition {
  tileId: number;
  pred: number;
  actual: number;
  code: number;
}

export interface FederatedNodeState {
  id: 'edge' | 'qpu_anchor' | 'auditor';
  label: string;
  role: string;
  kemEpoch: number;
  lastSyncedTick: number;
  acceptedWindows: number;
  rejectedPackets: number;
  wireBytesTotal: number;
  status: 'synchronized' | 'tamper_rejected' | 'byzantine_dropped';
}

export interface SweepCandidate {
  rank: number;
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  savedCalls: number;
  baselineCalls: number;
  savingsPct: number;
  meanAbsErrQ15: number;
}

export interface CliRunSpec {
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  tileCount: number;
  ticksPerPrompt: number;
  inputSource: string;
  assumeYes: boolean;
}

export type LeanTheoremCategory = 'q15_bounds' | 'closed_loop' | 'analysis';

export interface LeanTheoremSpec {
  id: string;
  module: string;
  name: string;
  title: string;
  category: LeanTheoremCategory;
  plainSummary: string;
  tacticClass: 'kernel_omega' | 'induction_nlinarith' | 'real_analysis';
  statement: string;
  axioms: string[];
  code: string;
}

export interface VerifiedRewriteTemplate {
  id: number;
  name: string;
  maxDepth: number;
  minFidelityQ15: number;
  swapReductionPct: number;
  leanTheorem: string;
}

export interface QubitNode {
  qubitId: number;
  x: number;
  y: number;
  t1Us: number;
  t2Us: number;
  gateErr2Q: number;
  readoutErr: number;
  healthScoreQ15: number;
  role: 'anchor' | 'recycled' | 'idle' | 'noisy';
}

export interface CouplerEdge {
  from: number;
  to: number;
  fidelity: number;
  active: boolean;
}

export interface QuantumCircuitPreset {
  id: string;
  name: string;
  category: 'QAOA' | 'VQE' | 'Entanglement' | 'Oracle' | 'QEC';
  numQubits: number;
  gateCount: number;
  errorThresholdPct: number;
  description: string;
  qasm: string;
}

export interface QubitBlochState {
  qubitId: number;
  x: number;
  y: number;
  z: number;
  thetaRad: number;
  phiRad: number;
  prob0: number;
  prob1: number;
  alphaMag: number;
  betaMag: number;
  purity: number;
  blochRadius: number;
}

export interface BlochTraceStep {
  stepIndex: number;
  gateLabel: string;
  targetQubits: number[];
  qubitStates: QubitBlochState[];
}

export interface QuantumSolverResult {
  presetId: string;
  numQubits: number;
  gateCount: number;
  depth: number;
  shots: number;
  expectationZ: number;
  expectationZZ?: number;
  expectationQ15: number;
  topBitstrings: Array<{ bitstring: string; probability: number; shotCount: number }>;
  qubitStates: QubitBlochState[];
  anchorTileIds: number[];
  parseWarnings: string[];
}

export interface MonteCarloRow {
  threshold: number;
  isLiveEnvelope: boolean;
  dispatchRatePct: number;
  criticalFnRatePct: number;
  burstMissRatePct: number;
}

export interface MonteCarloAuditResult {
  trials: number;
  seed: number;
  generation: number;
  durationMs: number;
  weightsQ15: number[];
  rows: MonteCarloRow[];
  counterexampleCount: number;
  rmseGated: number;
  rmseBaseline: number;
  heavyTailDistribution?: string;
  heavyTailCount?: number;
  i32OverflowCount?: number;
  ibpSoundnessViolations?: number;
  p99ResidualQ15?: number;
  p999ResidualQ15?: number;
  maxAbsDotQ15?: number;
  auditDigestHex?: string;
}

export interface AbBenchmarkComparison {
  regime: CouplingRegime;
  baselineTimeUs: number;
  workbenchTimeUs: number;
  speedupFactor: number;
  baselineReadbackBytes: number;
  workbenchReadbackBytes: number;
  readbackReductionPct: number;
  baselineQpuCalls: number;
  workbenchQpuCalls: number;
  qpuSavedPct: number;
  baselineRmseQ15: number;
  workbenchRmseQ15: number;
  errorReductionPct: number;
}

export type SubscriptionTier = 'free' | 'pro' | 'lab';
export type BillingCycle = 'monthly' | 'annual';

export type TokenActionKey =
  | 'chat_low'
  | 'chat_medium'
  | 'chat_high'
  | 'research_launch'
  | 'research_followup'
  | 'qpu_dispatch'
  | 'mesh_sync'
  | 'mesh_fault_op'
  | 'stress_audit'
  | 'auto_distill'
  | 'codegen_export';

export interface PaygTokenPack {
  id: 'pack_50k' | 'pack_250k' | 'pack_1m';
  label: string;
  tokens: number;
  priceUsd: number;
  ratePer1kUsd: string;
}

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  tier: SubscriptionTier;
  billingCycle: BillingCycle;
  subscriptionStatus: 'active' | 'trialing' | 'canceled';
  dailyPromptCount: number;
  usageDate: string;
  tokenBalance: number;
  paygTokenBalance: number;
  tokensUsed: number;
  trialEndsAtMs?: number;
}

export type ChatModelId =
  | 'workbench-jepa-q15-fast'
  | 'workbench-jepa-q15-balanced'
  | 'workbench-jepa-q15-deep'
  /** A small language model running on the user's device (WebGPU), with the JEPA engine as verifier. */
  | 'workbench-local-llm';

export interface ChatThreadDoc {
  id: string;
  ownerId: string;
  title: string;
  modelId: ChatModelId;
  messageCount: number;
  updatedAtMs: number;
}

export interface ChatMessageDoc {
  id: string;
  threadId: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  modelId: string;
  createdAtMs: number;
  /** Answer written by the small on-device model, grounded in `content` (the engine answer). */
  localModelAnswer?: string;
  localModelId?: string;
}

export type ChatAxiomTodoStatus = 'pending' | 'creating' | 'verified' | 'flagged' | 'repaired';

export interface ChatAxiomTodoItem {
  id: string;
  title: string;
  leanSymbol: string;
  status: ChatAxiomTodoStatus;
  detail: string;
}

export interface ChatAxiomAttackPrompt {
  id: string;
  kind: 'find_assumptions' | 'find_neural_issues' | 'attack_all';
  label: string;
  prompt: string;
}

export interface ChatAxiomVerificationReport {
  phase: 'building' | 'complete';
  verdict: 'perfect_pass' | 'pass_with_assumptions' | 'needs_repair';
  verdictLabel: string;
  theoremName: string;
  statementSha256: string;
  compilerMode: 'lean4_kernel' | 'hybrid_ast_verifier';
  axioms: string[];
  sorrys: string[];
  sorrysRepairedCount: number;
  assumptions: string[];
  neuralNetIssues: string[];
  todos: ChatAxiomTodoItem[];
  leanSource: string;
  witnessSource: string;
  repairIterations: number;
  attackPrompts: ChatAxiomAttackPrompt[];
  attackedAndResolved: boolean;
}

export interface QuantumWorkspaceDoc {
  id: string;
  ownerId: string;
  name: string;
  presetId: string;
  qasmSource: string;
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  batchWindowTicks: number;
  weightsQ15: number[];
  updatedAtMs: number;
}

export type QpuProviderId =
  | 'google_quantum'
  | 'ibm'
  | 'quantinuum'
  | 'ionq'
  | 'quera'
  | 'rigetti'
  | 'iqm'
  | 'pasqal'
  | 'xanadu'
  | 'dwave'
  | 'aws_braket'
  | 'local_wgpu';
export type WgpuTransportMode = 'browser_webgpu' | 'native_wgpu_daemon';

export interface WgpuAdapterDiagnostics {
  supported: boolean;
  backend: ComputeBackendKind;
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  maxStorageBufferBindingSize: number;
  maxComputeWorkgroupSizeX: number;
  maxComputeInvocationsPerWorkgroup: number;
  probeDispatchUs: number;
  parityVerified: boolean;
  gpuDigestHex: string;
  cpuDigestHex: string;
  /** Lanes in the probe's challenge window, and how many of them were divergent (digested). */
  probeLanes?: number;
  probeDivergentLanes?: number;
  note: string;
}

export interface QpuConnectionProfile {
  connected: boolean;
  providerId: QpuProviderId;
  providerName: string;
  backendId: string;
  modality: ModalityKind;
  transportMode: WgpuTransportMode;
  endpointUrl: string;
  hasToken: boolean;
  wgpuVerified: boolean;
  lastHandshakeAt: string | null;
  lastWindowHash: string | null;
  measuredGpuUs: number;
}

export type FleetNodeStatus = 'synced' | 'calibrating' | 'degraded' | 'offline';

export type MeshBitFlipMode = 'fault_injection' | 'logical_x_flip';
export type PauliBasis = 'X' | 'Z' | 'Y';
export type MeshDecoderMode = 'jepa' | 'mwpm';

export interface ConnectedQpuNode {
  id: string;
  ownerId: string;
  operatorName: string;
  providerId: QpuProviderId;
  providerName: string;
  backendId: string;
  modality: ModalityKind;
  transportMode: WgpuTransportMode;
  endpointUrl: string;
  qubitCapacity: number;
  status: FleetNodeStatus;
  wgpuVerified: boolean;
  measuredGpuUs: number;
  t1Us: number;
  gateErr2Q: number;
  shotsAllocated: number;
  shotsSavedByWgpu: number;
  lastWindowHash: string;
  lastHeartbeatMs: number;
  logicalParity?: 0 | 1;
  faultInjectedCount?: number;
  lastFlipMode?: 'fault_injection' | 'logical_x_flip' | 'sync_all';
}

export interface QuantumMeshDoc {
  id: string;
  ownerId: string;
  name: string;
  joinCode: string;
  activePresetId: string;
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  windowHash: string;
  logicalParityMask?: number;
  updatedAtMs: number;
}

export interface QuantumMeshOpDoc {
  id: string;
  meshId: string;
  actorUid: string;
  actorName: string;
  opType: 'sync_all' | 'fault_injection' | 'logical_x_flip' | 'logical_all_x' | 'fault_burst' | 'qec_recover';
  targetNodeId: string;
  targetLabel: string;
  detail: string;
  resultingParityMask: number;
  createdAtMs: number;
}

export interface MeshMemberDoc {
  uid: string;
  meshId: string;
  displayName: string;
  role: 'owner' | 'operator';
}

export interface QpuDispatchLogEntry {
  id: string;
  timestamp: string;
  backendId: string;
  providerName: string;
  circuitName: string;
  shotsSent: number;
  shotsSaved: number;
  gpuFilterUs: number;
  windowHash: string;
  status: 'dispatched' | 'cached_on_wgpu' | 'rerouted';
  /** Shots paid from your QPU market holdings (the rest were billed as platform tokens). */
  fundedShots?: number;
}

export type ResearchAgentModel =
  | 'deep-research-preview-04-2026'
  | 'deep-research-max-preview-04-2026';

export type ResearchToolScope = 'all' | 'web_only' | 'code_only';

export interface ResearchThoughtStep {
  id: string;
  text: string;
}

export interface ResearchSearchStep {
  id: string;
  queries: string[];
}

export interface ResearchCitationSource {
  title: string;
  url: string;
  snippet?: string;
}

export interface ResearchCodeStep {
  id: string;
  language?: string;
  code?: string;
  output?: string;
}

export interface ResearchImageArtifact {
  id: string;
  mimeType: string;
  data?: string;
  uri?: string;
}

export interface ResearchInteractionSnapshot {
  interactionId: string;
  status: string;
  agent: ResearchAgentModel;
  collaborativePlanning: boolean;
  reportMarkdown: string;
  thoughts: ResearchThoughtStep[];
  searchSteps: ResearchSearchStep[];
  visitedUrls: string[];
  citations: ResearchCitationSource[];
  codeSteps: ResearchCodeStep[];
  images: ResearchImageArtifact[];
  error?: string;
}

export interface ResearchFollowupTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  interactionId?: string;
  error?: boolean;
}

export type CircuitGateKind =
  | 'H'
  | 'X'
  | 'Y'
  | 'Z'
  | 'S'
  | 'Sdg'
  | 'T'
  | 'Tdg'
  | 'SX'
  | 'SXdg'
  | 'Rx'
  | 'Ry'
  | 'Rz'
  | 'P'
  | 'U1'
  | 'U'
  | 'U3'
  | 'CX'
  | 'CZ'
  | 'SWAP'
  | 'CP'
  | 'Rxx'
  | 'Ryy'
  | 'Rzz'
  | 'CCX'
  | 'CSWAP';

export interface CircuitGateOp {
  id: string;
  gate: CircuitGateKind;
  col: number;
  qubit: number;
  targetQubit?: number;
  secondTargetQubit?: number;
  angleRad?: number;
  params?: number[];
}

export type DialectKind = 'openqasm3' | 'cirq' | 'quil' | 'qir' | 'native';

export interface TranspiledProgram {
  dialect: DialectKind;
  title: string;
  code: string;
  logicalGates: number;
  nativeGates: number;
  estimatedSwaps: number;
  estimatedSwapSavingsPct: number;
  hoarePreExpectation: number;
  hoarePostExpectation: number;
  hoareMonotonic: boolean;
  warnings: string[];
}

export interface PulseWaveformSample {
  ns: number;
  iAmp: number;
  qAmp: number;
  envelopeAbs: number;
}

export interface DensityMatrixSummary {
  subsystemQubits: [number, number];
  rhoRe: number[][];
  rhoIm: number[][];
  purity: number;
  vonNeumannEntropyBits: number;
  concurrence: number;
}

export interface DispatchRiskAssessment {
  riskScore: number; // 0..1 from unified 305-weight 9->16->8->1 Q15 MLP
  level: 'low' | 'elevated' | 'high';
  recommendedAction: 'dispatch_all' | 'tighten_eps' | 'stage_batch' | 'hold_calibration';
  reasons: string[];
  features: number[];
  riskQ15?: number;
  ibpBoxQ15?: [number, number];
  epistemicMode?: EpistemicMode;
}

export interface DispatchJournalEntry {
  seq: number;
  timestamp: string;
  kind: 'qpu_submit' | 'gate_envelope' | 'freivalds_audit' | 'mesh_sync' | 'lean_audit';
  summary: string;
  payloadDigest: string;
  prevHash: string;
  entryHash: string;
}

export interface FreivaldsResult {
  matrixDim: number;
  rounds: number;
  backend: ComputeBackendKind;
  passed: boolean;
  gpuTimeMs: number;
  cpuVerifyMs: number;
  falseAcceptBoundExp: number; // -64
  digestHex: string;
  tamperTestInjected: boolean;
}

export interface IntervalQ15 {
  lo: number;
  hi: number;
  exact: number;
  valid: boolean;
}

export interface GramDetReport {
  gramDet: number;
  wedgeNormSq: number;
  cauchySchwarzValid: boolean;
  orthogonalityMargin: number;
}

export interface ConnectedChainResult {
  valid: boolean;
  gaps: Array<{ index: number; prevEnd: number; nextStart: number }>;
  totalSpan: [number, number];
}

export interface ZeroFluxReport {
  totalEnergyIn: number;
  totalDissipation: number;
  netFluxResidual: number;
  conservationValid: boolean;
}

export interface ReggeCurvatureReport {
  totalAction: number;
  meanRicciScalar: number;
  maxCurvatureCurvedLink: number;
  zenoHorizonBoundNs: number;
  zenoAdmissible: boolean;
  strutRicciValues: Array<{ tileA: number; tileB: number; kind: 'regular' | 'wormhole'; ricci: number }>;
  /** Share of tiles predicted within the envelope (Surprise Spacetime). */
  flatnessPct?: number;
  linkCount?: number;
  meanSurpriseQ15?: number;
  hotspots?: Array<{ tileId: number; coord: [number, number, number, number]; surprise: number; depth: number }>;
}

export interface ErEprAuditResult {
  sampledPairs: number;
  failedPairs: number;
  integrityPct: number;
  passed: boolean;
  worstResidualQ15: number;
}

export interface QpuJobRecord {
  jobId: string;
  providerId: QpuProviderId;
  backendId: string;
  dialect: DialectKind;
  shots: number;
  status: 'queued' | 'calibrating' | 'running' | 'completed' | 'failed';
  submittedAt: string;
  estimatedQueueSec: number;
  executionMode: 'dry_run_calibrated' | 'live_proxy_forwarded';
  riskScore: number;
  journalHash: string;
  expectationZ?: number;
  topBitstring?: string;
}

export interface SavedResearchReport {
  id: string;
  ownerId: string;
  title: string;
  prompt: string;
  agent: ResearchAgentModel;
  interactionId: string;
  reportMarkdown: string;
  citations: ResearchCitationSource[];
  updatedAtMs: number;
}

export interface VerifiedQuantumRunDoc {
  id: string;
  ownerId: string;
  label: string;
  summary: string;
  qasmSource: string;
  providerId: QpuProviderId;
  backendId: string;
  modality: ModalityKind;
  executionMode: 'simulated_qir' | 'dry_run_calibrated' | 'live_proxy_forwarded';
  numQubits: number;
  gateCount: number;
  optimizedGateCount: number;
  latencyReductionPct: number;
  mitigatedFidelityPct: number;
  expectationZ: number;
  topBitstring: string;
  shots: number;
  guardrailPassed: boolean;
  createdAtMs: number;
}

export interface ChatToolTraceItem {
  id: string;
  tool:
    | 'compile_and_simulate_circuit'
    | 'dispatch_to_qpu'
    | 'inspect_linked_qpus'
    | 'recall_verified_memory'
    | 'knowledge_grounding'
    | 'auto_configure_mesh'
    | 'search_local_knowledge';
  status: 'running' | 'done' | 'error';
  title: string;
  detail: string;
}

export type KnowledgeStudioStage =
  | 'research'
  | 'article'
  | 'compiler'
  | 'army'
  | 'rna'
  | 'chip';

export interface ChatKnowledgeAttachment {
  kind: 'wiki' | 'report';
  id: string;
  title: string;
  domain?: string;
  theoremName?: string;
  statementSha256?: string;
  summary: string;
  citationsCount?: number;
}

export interface ChatResearchCardRef {
  reportId?: string;
  interactionId: string;
  title: string;
  prompt: string;
  status: 'running' | 'completed' | 'failed';
  citationsCount: number;
  summaryExcerpt: string;
  theoremName?: string;
  publishedPaperId?: string;
}

export interface QpuProviderStatus {
  providerId: QpuProviderId;
  label: string;
  configured: boolean;
  defaultBackend: string;
  modality: ModalityKind;
}

export type WikiDomainId =
  | 'q15_core'
  | 'quantum_control'
  | 'dynamical_physics'
  | 'robotics_control'
  | 'materials_lattice';

export type WikiSortMode = 'newest' | 'citations' | 'jepa_impact' | 'repairs';

export interface WikiQaPair {
  id: string;
  question: string;
  answer: string;
  citedTheorem: string;
}

export interface WikiRepairPass {
  pass: number;
  diagnostics: string[];
  appliedFix: string;
  passed: boolean;
}

export interface WikiPaperDoc {
  id: string;
  ownerId: string;
  title: string;
  domain: WikiDomainId;
  abstract: string;
  methodology: string;
  empiricalTelemetry: string;
  summaryPoints: string[];
  theoremName: string;
  leanSource: string;
  witnessSource: string;
  statementSha256: string;
  axiomTier: 'tier1';
  compilerMode: 'lean4_kernel' | 'hybrid_ast_verifier';
  repairIterations: number;
  repairLog: WikiRepairPass[];
  qaPairs: WikiQaPair[];
  jepaTaught: boolean;
  jepaGeneration: number;
  jepaOodBeforeQ15: number;
  jepaOodAfterQ15: number;
  freivaldsPassed: boolean;
  citationsCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface WikiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAtMs: number;
  citedPaperIds?: string[];
  actionNote?: string;
}

// --- Modular Self-Evolving JEPA & Automatic Release / Backup Vault Types ---

export type StudioModuleId =
  | 'chat'
  | 'research'
  | 'qpus'
  | 'mesh'
  | 'neural'
  | 'overview'
  | 'viewport'
  | 'compiler'
  | 'sweeps'
  | 'audit'
  | 'releases'
  | 'kernels'
  | 'account';

export type BackendApiDomainId =
  | 'api_chat'
  | 'api_research'
  | 'api_lean'
  | 'api_qpu'
  | 'api_jepa_shard'
  | 'api_zepto'
  | 'api_math'
  | 'api_market'
  | 'api_payments'
  | 'api_auth_integrations'
  | 'api_lattice_compiler';

export type JepaAnyModuleId = StudioModuleId | BackendApiDomainId;

export type JepaFixCategory = 'ui_ux' | 'bottleneck' | 'vulnerability';

export type ModuleDensityMode = 'comfortable' | 'compact';
export type ModuleMotionMode = 'normal' | 'reduced';

export interface ModulePolicy {
  density: ModuleDensityMode;
  motionMode: ModuleMotionMode;
  collapseSecondaryPanels: boolean;
  tickThrottleMs: number;
  renderWindowSize: number;
  streamFlushMs: number;
  prewarmWebGpu: boolean;
  strictSanitizer: boolean;
  maxPayloadChars: number;
}

export interface ModuleTelemetryMetrics {
  commitsCount: number;
  avgCommitMs: number;
  p95CommitMs: number;
  maxCommitMs: number;
  avgFrameDeltaMs: number;
  droppedFrames: number;
  overflowEvents: number;
  sanitizerBlocks: number;
  errorBoundaryRecoveries: number;
  gpuWarmHitRatePct: number;
  lastSampleAtMs: number;
}

export interface ModuleCanaryState {
  active: boolean;
  startedAtMs: number;
  expiresAtMs: number;
  parameter: keyof ModulePolicy;
  previousValue: string;
  promotedValue: string;
  baselineCommitMs: number;
  baselineOverflow: number;
  baselineDroppedFrames: number;
  releaseId: string | null;
}

export interface ModuleGenomeState {
  moduleId: StudioModuleId;
  generation: number;
  autoEvolveEnabled: boolean;
  status: 'nominal' | 'canary' | 'adapting' | 'contained' | 'paused';
  weightsQ15: number[]; // 8 fixed-point Q15 weights
  oodBeforeQ15: number;
  oodAfterQ15: number;
  freivaldsPassed: boolean;
  ibpVerified: boolean;
  policy: ModulePolicy;
  previousPolicy: ModulePolicy | null;
  canary: ModuleCanaryState | null;
  consecutiveDriftWindows: number;
  cooldownUntilMs: number;
  backoffLevel: number;
  lastEvolvedAtMs: number | null;
  lastFixSummary: string | null;
  metrics: ModuleTelemetryMetrics;
}

export type JepaReleaseTrigger =
  | 'auto_evolution'
  | 'canary_auto_revert'
  | 'manual_backup'
  | 'rollback_restore'
  | 'pre_restore_safety'
  | 'fault_recovery'
  | 'imported_backup';

export type JepaReleaseStatus = 'active' | 'archived' | 'rolled_back' | 'auto_reverted';

export interface JepaReleaseChange {
  moduleId: JepaAnyModuleId;
  category: JepaFixCategory;
  parameter: string;
  beforeValue: string;
  afterValue: string;
  measuredDelta: string;
  reason: string;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
}

export interface FrozenModuleBackupEntry {
  generation: number;
  weightsQ15: number[];
  policy: ModulePolicy;
}

export type FrozenWorkspaceBackupMap = Record<StudioModuleId, FrozenModuleBackupEntry>;

export interface JepaReleaseSnapshot {
  id: string;
  ownerId: string;
  schemaVersion: 1;
  sequence: number;
  versionLabel: string;
  parentReleaseId: string | null;
  parentSha256: string;
  trigger: JepaReleaseTrigger;
  summary: string;
  integritySha256: string;
  hashVerified: boolean;
  pinned: boolean;
  status: JepaReleaseStatus;
  changeCount: number;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
  changes: JepaReleaseChange[];
  backupSnapshot: FrozenWorkspaceBackupMap;
  snapshotPayloadJson: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface JepaGenomeCloudDoc {
  uid: string;
  schemaVersion: 1;
  autoEvolveEnabled: boolean;
  latestSequence: number;
  latestReleaseId: string;
  totalGenerations: number;
  integritySha256: string;
  genomePayloadJson: string;
  updatedAtMs: number;
}

export interface BackendDomainTelemetry {
  domainId: BackendApiDomainId;
  label: string;
  routePattern: string;
  isStreamingSse: boolean;
  requestCount: number;
  error4xxCount: number;
  rateLimited429Count: number;
  error5xxCount: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  avgTtfbMs: number;
  p95TtfbMs: number;
  generation: number;
  weightsQ15: number[];
  oodScoreQ15: number;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
  status: 'nominal' | 'adapting' | 'guarded';
  tunedCacheTtlMs: number;
  anomalyGuardStrict: boolean;
  immutableSecurityFloor: string;
  lastEvolvedAtMs: number | null;
}

export interface BackendReleaseEntry {
  id: string;
  sequence: number;
  versionLabel: string;
  domainId: BackendApiDomainId;
  category: JepaFixCategory;
  parameter: string;
  beforeValue: string;
  afterValue: string;
  measuredDelta: string;
  reason: string;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
  createdAtMs: number;
}

export interface BackendEvolutionSnapshot {
  serverStartedAtMs: number;
  totalRequestsObserved: number;
  domains: BackendDomainTelemetry[];
  recentChanges: BackendReleaseEntry[];
  evaluatedAtMs: number;
}

// --- Quantum Hardware Catalog, JEPA Mesh Selector & Direct API 25/75 Settlement ---

export type QpuHardwareAvailability = 'available_now' | 'upcoming';

export type QpuHardwareModality =
  | 'superconducting'
  | 'trapped_ion'
  | 'neutral_atom'
  | 'photonic'
  | 'annealing';

export type QpuProblemDomain =
  | 'metals_catalysis'
  | 'battery_chemistry'
  | 'optimization_qaoa'
  | 'qec_fault_tolerant'
  | 'cryptography_factoring'
  | 'fluid_cfd_materials'
  | 'quantum_ml_sampling';

export interface QpuCatalogPricing {
  perTaskUsd: number;
  perShotUsd: number;
  per1kShotsUsd: number;
  tokensPer1kShots: number;
  billingUnitNote: string;
}

export interface QpuCatalogSystem {
  id: string;
  name: string;
  vendorName: string;
  apiSettlementCompany: string;
  providerId: QpuProviderId;
  backendId: string;
  availability: QpuHardwareAvailability;
  releaseWindow: string;
  hardwareModality: QpuHardwareModality;
  meshModality: ModalityKind;
  architecture: string;
  physicalQubits: number;
  logicalQubitsEstimate: number;
  connectivity: string;
  t1Us: number;
  t2Us: number;
  twoQubitErrorPct: number;
  gateTimeLabel: string;
  nativeGates: string;
  bestDomains: QpuProblemDomain[];
  summary: string;
  endpointUrl: string;
  pricing: QpuCatalogPricing;
}

export interface QpuProviderSplitShare {
  providerId: QpuProviderId;
  companyName: string;
  systemIds: string[];
  weightPct: number;
  payoutUsd: number;
  tokenShare: number;
  apiConfigured: boolean;
}

export interface QpuTelemetryHistoryPoint {
  day: string;
  fullDate: string;
  pricePer1kUsd: number;
  twoQubitErrorPct: number;
  fidelityPct: number;
  t1Us: number;
  queueLatencyMs: number;
}

export interface Qpu7DayHistorySummary {
  points: QpuTelemetryHistoryPoint[];
  spotPriceUsd: number;
  minPriceUsd: number;
  maxPriceUsd: number;
  priceDeltaPct: number;
  avgErrorPct: number;
  fidelityDeltaPct: number;
}

export interface TokenPurchaseSettlementReceipt {
  settlementId: string;
  createdAtIso: string;
  kind: 'token_purchase' | 'token_sell' | 'qpu_api_dispatch';
  packId?: string;
  tokensAmount: number;
  grossUsd: number;
  platformFeePct: number;
  qpuApiPayoutPct: number;
  platformFeeUsd: number;
  qpuApiPayoutUsd: number;
  selectedSystemIds: string[];
  problemQuery?: string;
  providerSplits: QpuProviderSplitShare[];
  settlementHash: string;
}

export type JepaProblemCategory =
  | 'materials_science'
  | 'optimization'
  | 'molecular_simulation'
  | 'qec_research'
  | 'general_quantum';

export type JepaRefinementMode =
  | 'balanced'
  | 'lower_cost'
  | 'max_fidelity'
  | 'live_only'
  | 'include_upcoming';

export interface JepaMeshSystemRole {
  systemId: string;
  role: string;
  shotSharePct: number;
  fitScore: number;
}

export interface JepaMeshRecommendation {
  query: string;
  matchedDomain: QpuProblemDomain;
  domainLabel: string;
  problemCategory: JepaProblemCategory;
  problemCategoryLabel: string;
  recommendedAnsatz: string;
  connectivityRequirement: string;
  maxTwoQubitErrorPct: number;
  recommendedCircuitPresetId: string;
  optimizationObjective: JepaRefinementMode;
  constraintNotes: string[];
  headline: string;
  reasoning: string;
  recommendedSystemIds: string[];
  systemRoles: JepaMeshSystemRole[];
  estimatedQubitsNeeded: number;
  estimatedShotsPerRun: number;
  estimatedTokensPerRun: number;
  estimatedGrossUsdPerRun: number;
  platformCut25Usd: number;
  qpuApiPayout75Usd: number;
  q15EnvelopeSuggestion: {
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    regime: CouplingRegime;
  };
}
