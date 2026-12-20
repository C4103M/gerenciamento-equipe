"use server";

import type { Platform, Prisma, ProposalStatus } from "@prisma/client";
import { requireTeamMember } from "@/lib/auth";
import { parseCodeforcesRef } from "@/lib/codeforces";
import { parseLeetCodeRef } from "@/lib/leetcode";
import { buildComparableUrlVariants, normalizeComparableUrl, resolveCanonicalExternalId } from "@/lib/proposal-sync";
import { prisma } from "@/lib/prisma";
import { sanitizeHttpUrl } from "@/lib/url";

export interface MemberProblemHistory {
  memberId: string;
  memberName: string;
  log: { id: string; solved: boolean; needsReview: boolean; attemptCount: number } | null;
  proposal: { id: string; status: ProposalStatus } | null;
}

export async function getProblemHistoryAction(
  rawUrl: string,
  memberIds?: string[],
  excludeLogId?: string
): Promise<MemberProblemHistory[]> {
  const user = await requireTeamMember();
  const cf = parseCodeforcesRef(rawUrl);
  const lc = cf ? null : parseLeetCodeRef(rawUrl);
  const url = cf?.canonicalUrl ?? lc?.canonicalUrl ?? sanitizeHttpUrl(rawUrl);
  if (!url) return [];

  const externalId = cf?.externalId ?? lc?.externalId ?? null;
  const comparableUrl = normalizeComparableUrl(url);
  const variants = buildComparableUrlVariants(url);
  const conditions: Array<{ externalId: string } | { url: { in: string[] } } | { externalId: null; platform: Platform; url: { contains: string } }> = [
    { url: { in: variants } },
  ];
  if (externalId) conditions.push({ externalId });
  if (cf) conditions.push({ externalId: null, platform: "CODEFORCES", url: { contains: `/${cf.contestId}/` } });
  if (lc) conditions.push({ externalId: null, platform: "LEETCODE", url: { contains: `/${lc.titleSlug}` } });

  const members = await prisma.user.findMany({
    where: { teamId: user.teamId, id: { in: memberIds ? [...new Set(memberIds)].slice(0, 500) : [user.id] } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (!members.length) return [];
  const ids = members.map((member) => member.id);
  const [logs, proposals] = await Promise.all([
    prisma.problemLog.findMany({
      where: { teamId: user.teamId, userId: { in: ids }, ...(excludeLogId ? { id: { not: excludeLogId } } : {}), OR: conditions satisfies Prisma.ProblemLogWhereInput[] },
      select: { id: true, userId: true, url: true, externalId: true, solved: true, needsReview: true, attemptCount: true },
      orderBy: [{ solved: "desc" }, { updatedAt: "desc" }],
    }),
    prisma.proposedProblem.findMany({
      where: { teamId: user.teamId, assigneeId: { in: ids }, OR: conditions satisfies Prisma.ProposedProblemWhereInput[] },
      select: { id: true, assigneeId: true, url: true, externalId: true, status: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const matches = (item: { url: string; externalId: string | null }) =>
    (externalId !== null && resolveCanonicalExternalId(item.externalId, item.url) === externalId) ||
    normalizeComparableUrl(item.url) === comparableUrl;

  return members.map((member) => {
    const log = logs.find((item) => item.userId === member.id && matches(item));
    const proposal = proposals.find((item) => item.assigneeId === member.id && matches(item));
    return {
      memberId: member.id,
      memberName: member.name,
      log: log ? { id: log.id, solved: log.solved, needsReview: log.needsReview, attemptCount: log.attemptCount } : null,
      proposal: proposal ? { id: proposal.id, status: proposal.status } : null,
    };
  });
}
