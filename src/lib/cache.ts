import { Prisma, type UserRole } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import type {
  MemberSummary,
  NotificationItem,
  TeamSummary,
  TopicItem,
} from "@/types";

export const CACHE_TAGS = {
  topics: "topics",
  teamMembers: (teamId: string) => `team-members:${teamId}`,
  teamStats: (teamId: string) => `team-stats:${teamId}`,
  userNav: (userId: string) => `user-nav:${userId}`,
  userProfile: (userId: string) => `user-profile:${userId}`,
} as const;

export interface UserNavData {
  unreadNotifications: number;
  recentNotifications: NotificationItem[];
  myReviewCount: number;
  myPendingProposalsCount: number;
}

/** Cached global topic list, invalidated when topics are created. */
export const getCachedTopics = unstable_cache(
  async (): Promise<TopicItem[]> => {
    return prisma.topic.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        color: true,
      },
      orderBy: { name: "asc" },
    });
  },
  ["global-topics"],
  {
    tags: [CACHE_TAGS.topics],
    revalidate: 300,
  }
);

/** Cached team member list with JSON-serialized sync timestamps. */
export async function getCachedTeamMembers(
  teamId: string
): Promise<MemberSummary[]> {
  return unstable_cache(
    async (): Promise<MemberSummary[]> => {
      const membersRaw = await prisma.user.findMany({
        where: { teamId },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          cfHandle: true,
          lcHandle: true,
          cfLastSyncedAt: true,
          lcLastSyncedAt: true,
          avatarColor: true,
          role: true,
          teamId: true,
        },
      });

      return membersRaw.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        cfHandle: m.cfHandle,
        lcHandle: m.lcHandle,
        cfLastSyncedAt: m.cfLastSyncedAt ? m.cfLastSyncedAt.toISOString() : null,
        lcLastSyncedAt: m.lcLastSyncedAt ? m.lcLastSyncedAt.toISOString() : null,
        avatarColor: m.avatarColor,
        role: m.role,
        teamId: m.teamId,
      }));
    },
    ["team-members", teamId],
    {
      tags: [CACHE_TAGS.teamMembers(teamId)],
      revalidate: 60,
    }
  )();
}

/** Cached navbar notification and counter summary for the authenticated user. */
export async function getCachedUserNavData(
  userId: string,
  teamId: string | null
): Promise<UserNavData> {
  const tags = [
    CACHE_TAGS.userNav(userId),
    ...(teamId ? [CACHE_TAGS.teamStats(teamId)] : []),
  ];

  return unstable_cache(
    async (): Promise<UserNavData> => {
      const [
        unreadNotifications,
        recentNotificationsRaw,
        myReviewCount,
        myPendingProposalsCount,
      ] = await Promise.all([
        prisma.notification.count({
          where: { userId, read: false },
        }),
        prisma.notification.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: {
            id: true,
            userId: true,
            type: true,
            title: true,
            body: true,
            link: true,
            read: true,
            emailSent: true,
            proposedProblemId: true,
            createdAt: true,
          },
        }),
        teamId
          ? prisma.problemLog.count({
              where: {
                userId,
                teamId,
                needsReview: true,
              },
            })
          : Promise.resolve(0),
        teamId
          ? prisma.proposedProblem.count({
              where: {
                assigneeId: userId,
                teamId,
                status: { in: ["PENDENTE", "VISUALIZADO"] },
              },
            })
          : Promise.resolve(0),
      ]);

      return {
        unreadNotifications,
        recentNotifications: recentNotificationsRaw.map((n) => ({
          id: n.id,
          userId: n.userId,
          type: n.type,
          title: n.title,
          body: n.body,
          link: n.link,
          read: n.read,
          emailSent: n.emailSent,
          proposedProblemId: n.proposedProblemId,
          createdAt: n.createdAt.toISOString(),
        })),
        myReviewCount,
        myPendingProposalsCount,
      };
    },
    ["user-nav", userId, teamId ?? "no-team"],
    {
      tags,
      revalidate: 30,
    }
  )();
}

export interface TeamMemberProblemStat {
  userId: string;
  totalLogs: number;
  solvedCount: number;
  reviewCount: number;
  totalAttempts: number;
}

export interface TeamMemberTopicStat {
  userId: string;
  topicId: string;
  totalCount: number;
  solvedCount: number;
}

export interface TeamProblemStatsResult {
  memberStats: TeamMemberProblemStat[];
  topicStats: TeamMemberTopicStat[];
}

function buildPeriodSqlCondition(
  bounds: { start?: Date; end?: Date } | undefined,
  tableAlias?: string
): Prisma.Sql {
  const start = bounds?.start;
  const end = bounds?.end;
  if (!start && !end) {
    return Prisma.empty;
  }

  const reviewedCol = tableAlias
    ? Prisma.raw(`${tableAlias}."reviewedAt"`)
    : Prisma.raw(`"reviewedAt"`);
  const createdCol = tableAlias
    ? Prisma.raw(`${tableAlias}."createdAt"`)
    : Prisma.raw(`"createdAt"`);

  if (start && end) {
    return Prisma.sql`AND ((${reviewedCol} >= ${start} AND ${reviewedCol} <= ${end}) OR (${reviewedCol} IS NULL AND ${createdCol} >= ${start} AND ${createdCol} <= ${end}))`;
  }
  if (start) {
    return Prisma.sql`AND (${reviewedCol} >= ${start} OR (${reviewedCol} IS NULL AND ${createdCol} >= ${start}))`;
  }
  return Prisma.sql`AND (${reviewedCol} <= ${end!} OR (${reviewedCol} IS NULL AND ${createdCol} <= ${end!}))`;
}

export interface CachedUserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  teamId: string | null;
  cfHandle: string | null;
  lcHandle: string | null;
  avatarColor: string;
  createdAt: string;
  team: TeamSummary | null;
}

/** Cached authenticated user profile + team summary, invalidated on user/team updates. */
export async function getCachedUserProfile(
  userId: string,
  sessionTeamId: string | null
): Promise<CachedUserProfile | null> {
  const tags = [
    CACHE_TAGS.userProfile(userId),
    ...(sessionTeamId ? [CACHE_TAGS.teamMembers(sessionTeamId)] : []),
  ];

  return unstable_cache(
    async (): Promise<CachedUserProfile | null> => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          teamId: true,
          cfHandle: true,
          lcHandle: true,
          avatarColor: true,
          createdAt: true,
          team: {
            select: {
              id: true,
              name: true,
              slug: true,
              inviteCode: true,
              description: true,
              maxMembers: true,
            },
          },
        },
      });

      if (!user) return null;

      return {
        ...user,
        createdAt: user.createdAt.toISOString(),
      };
    },
    ["user-profile", userId, sessionTeamId ?? "no-team"],
    {
      tags,
      revalidate: 60,
    }
  )();
}

/** Cached SQL aggregation of per-member and per-topic problem stats for a team. */
export async function getCachedTeamProblemStats(
  teamId: string,
  periodBounds?: { start?: Date; end?: Date }
): Promise<TeamProblemStatsResult> {
  const startIso = periodBounds?.start?.toISOString() ?? "all";
  const endIso = periodBounds?.end?.toISOString() ?? "all";

  return unstable_cache(
    async (): Promise<TeamProblemStatsResult> => {
      const periodSql = buildPeriodSqlCondition(periodBounds);
      const periodSqlAliased = buildPeriodSqlCondition(periodBounds, "p");

      const [memberStats, topicStats] = await Promise.all([
        prisma.$queryRaw<TeamMemberProblemStat[]>(Prisma.sql`
          SELECT
            "userId",
            COUNT(*)::int AS "totalLogs",
            COUNT(*) FILTER (WHERE "solved")::int AS "solvedCount",
            COUNT(*) FILTER (WHERE "needsReview")::int AS "reviewCount",
            COALESCE(SUM("attemptCount"), 0)::int AS "totalAttempts"
          FROM "ProblemLog"
          WHERE "teamId" = ${teamId}
          ${periodSql}
          GROUP BY "userId"
        `),
        prisma.$queryRaw<TeamMemberTopicStat[]>(Prisma.sql`
          SELECT
            p."userId" AS "userId",
            j."B" AS "topicId",
            COUNT(*)::int AS "totalCount",
            COUNT(*) FILTER (WHERE p."solved")::int AS "solvedCount"
          FROM "ProblemLog" p
          INNER JOIN "_ProblemLogTopics" j ON j."A" = p."id"
          WHERE p."teamId" = ${teamId}
          AND (NOT p."hideTopicsUntilSolved" OR p."solved")
          ${periodSqlAliased}
          GROUP BY p."userId", j."B"
        `),
      ]);

      return { memberStats, topicStats };
    },
    ["team-problem-stats", teamId, startIso, endIso],
    {
      tags: [CACHE_TAGS.teamStats(teamId)],
      revalidate: 60,
    }
  )();
}
