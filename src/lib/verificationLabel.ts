/**
 * One honest name for how a Lean result was checked.
 *
 * `lean4_kernel`: the real Lean 4 kernel compiled it (needs `lake` on the server and
 * WORKBENCH_ENABLE_NATIVE_LEAN=1). `hybrid_ast_verifier`: a structural check of the source (no
 * `sorry`, allowed axioms only, Q15 bounds in range) that does not run Lean. Production on Cloud
 * Run has no Lean toolchain, so most results there are AST-checked; the UI must not call those
 * "Lean verified".
 */
export type LeanCompilerMode = 'lean4_kernel' | 'hybrid_ast_verifier' | string | undefined;

export interface VerificationLabel {
  /** Short badge text. */
  short: string;
  /** One sentence for tooltips and detail rows. */
  detail: string;
  kernelChecked: boolean;
}

export function verificationLabel(mode: LeanCompilerMode): VerificationLabel {
  if (mode === 'lean4_kernel') {
    return {
      short: 'Lean-kernel checked',
      detail: 'Compiled by the Lean 4 kernel: no sorry, only standard axioms.',
      kernelChecked: true,
    };
  }
  return {
    short: 'AST-checked',
    detail: 'Checked structurally (no sorry, allowed axioms, Q15 bounds) without running Lean. Not a Lean kernel proof.',
    kernelChecked: false,
  };
}
