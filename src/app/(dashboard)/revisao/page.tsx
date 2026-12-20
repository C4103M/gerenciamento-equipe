import type { Prisma } from "@prisma/client";
import {
  RevisaoClient,
  type ReviewProblemItem,
} from "@/components/RevisaoClient";
import { requireTeamMember } from "@/lib/auth";
import { getCachedTeamMembers, getCachedTopics } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import { visibleLogDifficulty, visibleLogTopics } from "@/lib/proposal-details";

const PAGE_SIZE = 20;

export default async function RevisaoPage({
  searchParams,
}: {
  searchParams: Promise<{
    scope?: string;
    member?: string;
    topic?: string;
    q?: string;
    page?: string;
  }>;
}) {
  const [resolvedParams, currentUser] = await Promise.all([
    searchParams,
    requireTeamMember(),
  ]);

  const scope: "mine" | "team" =
    resolvedParams.scope === "team" ? "team" : "mine";
  const requestedMember = resolvedParams.member?.trim() || "all";
  const topic = resolvedParams.topic?.trim() || "all";
  const q = resolvedParams.q?.trim() ?? "";

  const parsedPage = Number.parseInt(resolvedParams.page ?? "1", 10);
  const requestedPage =
    Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  function buildReviewWhere(memberId: string): Prisma.ProblemLogWhereInput {
    const andConditions: Prisma.ProblemLogWhereInput[] = [
      { needsReview: true, teamId: currentUser.teamId },
    ];

    if (scope === "mine") {
      andConditions.push({ userId: currentUser.id });
    } else if (memberId !== "all") {
      andConditions.push({ userId: memberId });
    }
    if (topic !== "all") {
      andConditions.push({ topics: { some: { id: topic } }, OR: [{ hideTopicsUntilSolved: false }, { solved: true }] });
    }
    if (q) {
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { url: { contains: q, mode: "insensitive" } },
          { notes: { contains: q, mode: "insensitive" } },
          { user: { name: { contains: q, mode: "insensitive" } } },
          { OR: [{ hideTopicsUntilSolved: false }, { solved: true }], topics: { some: { name: { contains: q, mode: "insensitive" } } } },
          {
            fromProposals: {
              some: { proposer: { name: { contains: q, mode: "insensitive" } } },
            },
          },
        ],
      });
    }

    return andConditions.length === 1
      ? andConditions[0]
      : { AND: andConditions };
  }

  const initialMemberQuery = scope === "team" ? requestedMember : "all";
  const initialWhere = buildReviewWhere(initialMemberQuery);

  const reviewSelect = {
    id: true,
    userId: true,
    title: true,
    url: true,
    platform: true,
    perceivedDifficulty: true,
    hideTopicsUntilSolved: true,
    hideDifficultyUntilSolved: true,
    solved: true,
    notes: true,
    solutionUrl: true,
    hasSolutionCode: true,
    needsReview: true,
    reviewedAt: true,
    attemptCount: true,
    createdAt: true,
    updatedAt: true,
    user: {
      select: {
        id: true,
        name: true,
        email: true,
        cfHandle: true,
        lcHandle: true,
        avatarColor: true,
      },
    },
    topics: {
      select: {
        id: true,
        name: true,
        slug: true,
        color: true,
      },
      orderBy: { name: "asc" as const },
    },
    fromProposals: {
      select: {
        proposerId: true,
        proposer: {
          select: { name: true },
        },
      },
    },
  } as const;

  const noExtraFilters = topic === "all" && q.length === 0;
  const skipMyCount = scope === "mine" && noExtraFilters;
  const skipTeamCount =
    scope === "team" && initialMemberQuery === "all" && noExtraFilters;

  const [
    fetchedLogsRaw,
    fetchedFilteredCount,
    myTotalCountRaw,
    teamTotalCountRaw,
    topics,
    teamMembers,
  ] = await Promise.all([
    prisma.problemLog.findMany({
      where: initialWhere,
      relationLoadStrategy: "join",
      select: reviewSelect,
      orderBy: { createdAt: "asc" },
      take: PAGE_SIZE,
      skip: (requestedPage - 1) * PAGE_SIZE,
    }),
    prisma.problemLog.count({ where: initialWhere }),
    skipMyCount
      ? Promise.resolve(null)
      : prisma.problemLog.count({
          where: {
            needsReview: true,
            teamId: currentUser.teamId,
            userId: currentUser.id,
          },
        }),
    skipTeamCount
      ? Promise.resolve(null)
      : prisma.problemLog.count({
          where: {
            needsReview: true,
            teamId: currentUser.teamId,
          },
        }),
    getCachedTopics(),
    getCachedTeamMembers(currentUser.teamId),
  ]);

  const myTotalCount = myTotalCountRaw ?? fetchedFilteredCount;
  const teamTotalCount = teamTotalCountRaw ?? fetchedFilteredCount;

  const validMemberId =
    scope === "team" &&
    requestedMember !== "all" &&
    teamMembers.some((m) => m.id === requestedMember)
      ? requestedMember
      : "all";

  const hasInvalidMemberParam =
    scope === "team" && requestedMember !== "all" && validMemberId === "all";

  const effectiveWhere = hasInvalidMemberParam
    ? buildReviewWhere("all")
    : initialWhere;

  const [initialLogsRaw, filteredCount] = hasInvalidMemberParam
    ? await Promise.all([
        prisma.problemLog.findMany({
          where: effectiveWhere,
          relationLoadStrategy: "join",
          select: reviewSelect,
          orderBy: { createdAt: "asc" },
          take: PAGE_SIZE,
          skip: (requestedPage - 1) * PAGE_SIZE,
        }),
        prisma.problemLog.count({ where: effectiveWhere }),
      ])
    : [fetchedLogsRaw, fetchedFilteredCount];

  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const currentPage = Math.min(requestedPage, totalPages);

  const reviewLogsRaw =
    requestedPage > totalPages && filteredCount > 0
      ? await prisma.problemLog.findMany({
          where: effectiveWhere,
          relationLoadStrategy: "join",
          select: reviewSelect,
          orderBy: { createdAt: "asc" },
          take: PAGE_SIZE,
          skip: (currentPage - 1) * PAGE_SIZE,
        })
      : initialLogsRaw;

  const problems: ReviewProblemItem[] = reviewLogsRaw.map((log) => {
    const externalProposal = log.fromProposals.find(
      (p) => p.proposerId !== log.userId
    );
    return {
      id: log.id,
      userId: log.userId,
      title: log.title,
      url: log.url,
      platform: log.platform,
      perceivedDifficulty: visibleLogDifficulty(log),
      hideDifficultyUntilSolved: log.hideDifficultyUntilSolved,
      hideTopicsUntilSolved: log.hideTopicsUntilSolved,
      solved: log.solved,
      notes: log.notes,
      solutionUrl: log.solutionUrl,
      hasSolutionCode: log.hasSolutionCode,
      needsReview: log.needsReview,
      reviewedAt: log.reviewedAt ? log.reviewedAt.toISOString() : null,
      attemptCount: log.attemptCount,
      createdAt: log.createdAt.toISOString(),
      updatedAt: log.updatedAt.toISOString(),
      user: log.user,
      topics: visibleLogTopics(log),
      fromProposalProposerName: externalProposal?.proposer.name ?? null,
    };
  });

  return (
    <RevisaoClient
      currentUserId={currentUser.id}
      problems={problems}
      filteredCount={filteredCount}
      myTotalCount={myTotalCount}
      teamTotalCount={teamTotalCount}
      currentPage={currentPage}
      pageSize={PAGE_SIZE}
      topics={topics}
      members={teamMembers}
      initialScope={scope}
      initialMemberId={validMemberId}
      initialTopicId={topic}
      initialSearch={q}
    />
  );
}
