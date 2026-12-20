import { updateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { parseCodeforcesRef } from "@/lib/codeforces";
import { parseLeetCodeRef } from "@/lib/leetcode";
import { NotificationService } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { sanitizeHttpUrl } from "@/lib/url";

/**
 * Resolves the canonical external problem identifier (e.g. `cf:1800:E2`, `lc:two-sum`)
 * from a URL when available, falling back to any stored `externalId`.
 */
export function resolveCanonicalExternalId(
  storedExternalId: string | null | undefined,
  url: string
): string | null {
  return (
    parseCodeforcesRef(url)?.externalId ??
    parseLeetCodeRef(url)?.externalId ??
    (storedExternalId?.trim() || null)
  );
}

/**
 * Normalizes a problem URL into a canonical comparable string without trailing slashes.
 */
export function normalizeComparableUrl(rawUrl: string): string {
  const cfRef = parseCodeforcesRef(rawUrl);
  if (cfRef) {
    return cfRef.canonicalUrl.replace(/\/+$/, "");
  }
  const lcRef = parseLeetCodeRef(rawUrl);
  if (lcRef) {
    return lcRef.canonicalUrl.replace(/\/+$/, "");
  }
  return (sanitizeHttpUrl(rawUrl) ?? rawUrl.trim()).replace(/\/+$/, "");
}

/**
 * Builds unique URL variants (with and without trailing slashes) for database matching.
 */
export function buildComparableUrlVariants(rawUrl: string): string[] {
  const candidates = [rawUrl.trim(), sanitizeHttpUrl(rawUrl)].filter(
    (value): value is string => Boolean(value)
  );
  const variants = new Set<string>();
  for (const candidate of candidates) {
    const stripped = candidate.replace(/\/+$/, "");
    variants.add(candidate);
    if (stripped) {
      variants.add(stripped);
      variants.add(`${stripped}/`);
    }
  }
  return Array.from(variants);
}

/**
 * Reconciles open `ProposedProblem` entries assigned to the user with a created or
 * updated `ProblemLog`, updating proposal status/links and notifying proposers.
 */
export async function syncMatchingProposalsForLog(params: {
  teamId: string;
  userId: string;
  userName: string;
  logId: string;
  url: string;
  externalId?: string | null;
  solved: boolean;
  linkedProposalIds?: string[];
}): Promise<{ updatedCount: number; notifiedProposerIds: string[] }> {
  const openProposals = await prisma.proposedProblem.findMany({
    where: {
      teamId: params.teamId,
      assigneeId: params.userId,
      status: { in: ["PENDENTE", "VISUALIZADO", "TENTOU"] },
    },
    select: {
      id: true,
      title: true,
      url: true,
      externalId: true,
      status: true,
      resultingLogId: true,
      viewedAt: true,
      hideDetailsUntilSolved: true,
      hideTopicsUntilSolved: true,
      topics: { select: { id: true } },
      proposer: {
        select: { id: true, email: true, name: true },
      },
    },
  });

  if (openProposals.length === 0) {
    return { updatedCount: 0, notifiedProposerIds: [] };
  }

  const linkedIdSet = new Set(params.linkedProposalIds ?? []);
  const logExternalId = resolveCanonicalExternalId(
    params.externalId,
    params.url
  );
  const logComparableUrl = normalizeComparableUrl(params.url);
  const targetStatus: "FEITO" | "TENTOU" = params.solved ? "FEITO" : "TENTOU";

  const matchedProposals = openProposals.filter((proposal) => {
    if (
      proposal.resultingLogId === params.logId ||
      linkedIdSet.has(proposal.id)
    ) {
      return true;
    }
    if (
      logExternalId &&
      resolveCanonicalExternalId(proposal.externalId, proposal.url) ===
        logExternalId
    ) {
      return true;
    }
    return normalizeComparableUrl(proposal.url) === logComparableUrl;
  });

  const proposalsToCommit = matchedProposals.filter(
    (proposal) =>
      proposal.status !== targetStatus ||
      proposal.resultingLogId !== params.logId
  );

  if (proposalsToCommit.length === 0) {
    return { updatedCount: 0, notifiedProposerIds: [] };
  }

  const now = new Date();
  const idsWithoutViewedAt = proposalsToCommit
    .filter((proposal) => proposal.viewedAt === null)
    .map((proposal) => proposal.id);
  const idsWithViewedAt = proposalsToCommit
    .filter((proposal) => proposal.viewedAt !== null)
    .map((proposal) => proposal.id);

  const updateOps: Array<Promise<unknown>> = [];
  if (idsWithoutViewedAt.length > 0) {
    updateOps.push(
      prisma.proposedProblem.updateMany({
        where: { id: { in: idsWithoutViewedAt } },
        data: {
          status: targetStatus,
          resultingLogId: params.logId,
          viewedAt: now,
        },
      })
    );
  }
  if (idsWithViewedAt.length > 0) {
    updateOps.push(
      prisma.proposedProblem.updateMany({
        where: { id: { in: idsWithViewedAt } },
        data: {
          status: targetStatus,
          resultingLogId: params.logId,
        },
      })
    );
  }
  await Promise.all(updateOps);

  if (params.solved) {
    const topics = Array.from(new Set(matchedProposals
      .filter((proposal) => proposal.hideDetailsUntilSolved || proposal.hideTopicsUntilSolved)
      .flatMap((proposal) => proposal.topics.map((topic) => topic.id))));
    if (topics.length > 0) {
      await prisma.problemLog.update({
        where: { id: params.logId },
        data: { topics: { connect: topics.map((id) => ({ id })) } },
      });
    }
  }

  const statusChangedProposals = proposalsToCommit.filter(
    (proposal) =>
      proposal.status !== targetStatus &&
      proposal.proposer.id !== params.userId
  );

  const notifiedProposerIds = Array.from(
    new Set(statusChangedProposals.map((proposal) => proposal.proposer.id))
  );

  if (statusChangedProposals.length > 0) {
    await NotificationService.notifyProposalStatusUpdatedBatch(
      statusChangedProposals.map((proposal) => ({
        proposerId: proposal.proposer.id,
        proposerEmail: proposal.proposer.email,
        assigneeName: params.userName,
        problemTitle: proposal.title,
        status: targetStatus,
        proposedProblemId: proposal.id,
      }))
    );

    for (const proposerId of notifiedProposerIds) {
      updateTag(CACHE_TAGS.userNav(proposerId));
    }
  }

  return {
    updatedCount: proposalsToCommit.length,
    notifiedProposerIds,
  };
}
