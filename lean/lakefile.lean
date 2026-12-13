import Lake
open Lake DSL

package workbench_q15 where
  leanOptions := #[
    ⟨`autoImplicit, false⟩,
    ⟨`relaxedAutoImplicit, false⟩
  ]

@[default_target]
lean_lib Library where
  roots := #[
    `Library.Core.Q15Bounds,
    `Library.NonVacuityAudit,
    `Library.EmpiricalQuarantine,
    `Library.VerifiedCandidates,
    `Library.ConsumerAudit,
    `Library.Conformance
  ]
