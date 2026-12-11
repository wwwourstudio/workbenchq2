# WorkBench Architecture & Security Summary

WorkBench runs **strictly 100% local deterministic engines** across Chat, Autonomous Research, Lean 4 Formal Verification, Quantum IR Compilation, Rust/Wasm Q15 Physics, and WebGPU Compute—with zero external AI SDKs (`@google/genai` completely removed) and zero unverified generative fallbacks.

## 1. Local Deterministic Engines & Modular Server Layout

| Module | Role | Key Guarantees |
|---|---|---|
| `server.ts` | Express entrypoint & API router | Sets `trust proxy = 1`, disables `x-powered-by`, enforces `512kb` JSON limits, mounts security headers and rate limiters. |
| `server/security.ts` | Shared HTTP security & sanitization | Applies `nosniff` / `Referrer-Policy` / `Permissions-Policy`, sliding-window per-IP rate limiting, session-ID validation (`/^[a-zA-Z0-9_-]{8,64}$/`), and `http:`/`https:` URL allowlisting. |
| `server/jepaChatEngine.ts` & `server/chatAxiomPipeline.ts` | Local Q15 JEPA & Chat Axiom Pipeline | Executes deterministic Q15 inference, OpenQASM circuit synthesis, Lean 4 theorem verification, and counter-example attack hardening (`POST /api/chat`, `POST /api/lean-attack-assumption`). |
| `server/jepaResearchEngine.ts` & `server/researchRouter.ts` | Local Corpus Research Engine | Runs multi-step Q15 research plans against `localKnowledgeIndex.ts` (`POST /api/research`, `GET /api/research/:id`, `POST /api/research/followup`, `POST /api/wiki-research`), scoped strictly per caller `x-wb-session-id` (`403` cross-session rejection). |
| `server/leanCompilerRepair.ts` | Sound Lean 4 Verifier & CEGIS Repair | Blocks `sorry`, `axiom`, `admit`, arbitrary external imports, and false goals (`2 + 2 = 5`, `x + 1 < x`, invalid Q15 clamping) using AST/semantic evaluation + concrete non-vacuity witnesses (`POST /api/lean-compile-repair`). |
| `server/qpuProxy.ts` | Cloud/Hardware QPU Bridge | Enforces `QPU_PROVIDER_ALLOWLIST` + `redirect: 'error'`, header-injection checks on tokens, and session-scoped job queues (`/api/qpu/*`). |
| `server/jepaShardRouter.ts` & `rust/workbench-qpu/src/lib.rs` | Deterministic Q15 JEPA Shards & Wasm | Validates `i32_v1` `[-32768, 32767]` inputs, enforces SHA-256 `prev_window_hash` chain continuity (`409` on replay/fork), and ships real Rust/Wasm Q15 kernels (`formalMath.ts`). |
| `src/engine/qirCompiler.ts` & `src/engine/quantumSolver.ts` | 16-Qubit QIR Compiler & Statevector | Up to 16 qubits (`65,536` amplitudes) with exact SU(2) ZYZ gate fusion, Virtual-Z commutation across 2Q/3Q gates, `BlochTraceStep` state scrubbing, and LLVM QIR `rot_binary` + `ternary` lowering. |

## 2. Security Safeguards

- **Firestore Rules (`firestore.rules`)**: Requires `request.auth != null && request.auth.token.email_verified == true` for all user-owned collections, enforces immutable `ownerId`/`uid`/`createdAt`, removes `tier` and `subscriptionStatus` from non-admin writable keys, requires monotonic `dailyPromptCount` unless `usageDate` advances, restricts PAYG token top-ups to active/non-expired memberships, and validates `weightsQ15[0..3]` within `[-32768, 32767]`.
- **Safe Markdown & URL Rendering (`MarkdownRenderer.tsx`, `ResearchAssistantView.tsx`, `TopBar.tsx`, `AccountSettingsView.tsx`)**: All reports, chats, citations, and profile images render via React elements with zero raw HTML injection and explicit `http:`/`https:` validation.
- **Loopback Rig Probe Guard (`QpuConnectWizardModal.tsx`)**: Restricts custom local rig probes to `127.0.0.1`, `localhost`, and `[::1]` with `credentials: 'omit'` and `redirect: 'error'`.
- **Error Boundary Sanitization (`ErrorBoundary.tsx`)**: Strips Firebase `authInfo` PII fields before displaying diagnostics.
