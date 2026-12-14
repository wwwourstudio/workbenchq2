/**
 * Shared kernel submission path. Every producer that wants to open a kernel (the Universe Gym
 * first) goes through here, so validation, source tagging and the privacy rule live in one place:
 * only the proposal's title, statement, Q15 target and tags leave the device, never the run.
 */
import {
  checkKernelProposal,
  proposalSourceTag,
  type KernelCreditMode,
  type KernelProposal,
  type KernelProposalSource,
  type PublicKernel,
} from '../engine/kernelsOfTruth.ts';
import { postKernel } from './kernelsService.ts';

export async function submitKernelProposal(
  source: KernelProposalSource,
  proposal: KernelProposal,
  opts: { credit?: KernelCreditMode; displayName?: string } = {},
): Promise<PublicKernel> {
  const checked = checkKernelProposal({
    ...proposal,
    tags: [proposalSourceTag(source), ...proposal.tags],
  });
  if (!checked.ok) throw new Error(checked.error);
  const { title, statement, target, tags } = checked.proposal;
  return postKernel({
    title,
    statement,
    target,
    tags,
    credit: opts.credit ?? 'anonymous',
    ...(opts.displayName ? { displayName: opts.displayName } : {}),
  });
}
