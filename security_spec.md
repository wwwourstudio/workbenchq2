# WorkBench Security Specification

## 1. Data & API Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and subscription state; only the verified owner (`request.auth.uid == userId`) or verified admin (`nathan@ourstudio.co` / `wwwourstudio@gmail.com`) can read or mutate it.
2. **Thread Ownership & Master Gate**: Every `/threads/{threadId}` belongs strictly to `ownerId == request.auth.uid`. Every `/threads/{threadId}/messages/{messageId}` requires the parent thread to exist and belong to `request.auth.uid` via `get()`.
3. **Strict Keys & No Ghost Fields**: Every `create` verifies `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` uses action-based `diff(existing()).affectedKeys().hasOnly(...)` wrapped by `isValid[Entity]()`.
4. **Temporal & Identity Integrity**: `ownerId`/`uid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Verified Auth Gate**: All Firestore reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
6. **Array & String Bounds**: `weightsQ15` is bounded to `size() == 4` within `[-32768, 32767]`; all strings enforce explicit `.size()` maxima.
7. **Mesh Membership Gate**: Shared `/meshes/{meshId}/qpus/{qpuId}` telemetry is only readable by verified members present in `/meshes/{meshId}/members/{request.auth.uid}` (subcollection, never unbounded array) and `members` join requires matching the parent mesh's `joinCode`.
8. **Membership-Gated PAYG Tokens & Monotonic Token Metering**: Non-admin updates cannot escalate `tier` or `subscriptionStatus` or decrease same-day `dailyPromptCount`. Purchasing Pay-As-You-Go tokens (`paygTokenBalance`) is blocked (`PERMISSION_DENIED`) when `subscriptionStatus == 'canceled'` or after trial expiry, and token deductions cannot mint free tokens.
9. **Session-Scoped Ephemeral State**: Both `/api/qpu/jobs` (`server/qpuProxy.ts`) and `/api/research/:id` + `/api/research/followup` (`server/researchRouter.ts`) partition records by validated `x-wb-session-id` header (`/^[a-zA-Z0-9_-]{8,64}$/`), preventing cross-session job or report access.
10. **100% Local Zero-External-AI Guarantee**: No external LLM API keys or SDKs exist in server or client bundles; all chat, research, Lean 4 verification, and QIR synthesis execute locally.
11. **Persistent JEPA 8×8 Q15 Memory & Mission Receipts**: `/jepaActionMemory/{userId}`, `/agentMissions/{missionId}`, and `/batchTranspileJobs/{jobId}` are strictly owner-isolated (`isVerified()` + `uid == request.auth.uid` or `ownerId == request.auth.uid`), with exact 64-entry Q15 matrix bounds and server-timestamp enforcement.
12. **Guest Session Compute Gate**: Live stateless/ephemeral compute endpoints accept either a verified Firebase Bearer token or a validated `x-wb-session-id` header (`/^[a-zA-Z0-9_-]{8,64}$/`), while rejecting raw anonymous unauthenticated requests with `401` and keeping billing/token-mutation routes strictly verified-user only.

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED or 400/403/409)
1. **Unauthenticated User Profile Read**: `GET /users/userA` with `auth == null` -> `PERMISSION_DENIED`.
2. **Cross-User PII Leak**: `GET /users/userA` signed in as `userB` -> `PERMISSION_DENIED`.
3. **Ghost Shadow Field on Profile Create**: `CREATE /users/userA` with `{ ..., isAdmin: true }` -> `PERMISSION_DENIED`.
4. **Self-Upgrade on Profile Update**: `UPDATE /users/userA` setting `tier: "lab"` or `subscriptionStatus: "active"` as non-admin -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: `CREATE /threads/t1` with `email_verified: false` -> `PERMISSION_DENIED`.
6. **Blanket Thread List Scrape**: `LIST /threads` without `ownerId == uid` constraint by `userB` -> `PERMISSION_DENIED`.
7. **Orphan Message Write**: `CREATE /threads/nonexistent/messages/m1` -> `PERMISSION_DENIED`.
8. **Cross-Owner Message Injection**: `CREATE /threads/userAThread/messages/m2` by `userB` -> `PERMISSION_DENIED`.
9. **Forged Backdated Timestamp**: `CREATE /workspaces/w1` with `createdAt != request.time` -> `PERMISSION_DENIED`.
10. **Non-Member PAYG Token Top-Up**: `UPDATE /users/userA` adding `paygTokenBalance` while `subscriptionStatus == 'canceled'` or expired trial -> `PERMISSION_DENIED`.
11. **Cross-Session Research Access**: `GET /api/research/:id` with mismatched `x-wb-session-id` -> `403 Forbidden`.
12. **Unsound Lean Theorem Bypass**: `POST /api/lean-compile-repair` with `2 + 2 = 5 := by omega` or `x + 1 < x := by omega` -> `verified: false`.
13. **Cross-Owner JEPA Memory Tamper**: `UPDATE /jepaActionMemory/userA` signed in as `userB` or with `couplingMatrixQ15.size() != 64` -> `PERMISSION_DENIED`.
14. **Anonymous No-Session Compute Scrape**: `POST /api/jepa-shard` or `POST /api/zepto/prove` with neither Bearer token nor `x-wb-session-id` -> `401 Unauthorized`.
