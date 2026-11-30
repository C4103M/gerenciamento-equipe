import {
  AdminClient,
  type AdminTeamItem,
  type AdminUserItem,
} from "@/components/AdminClient";
import { requireGlobalAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function AdminPage() {
  const admin = await requireGlobalAdmin();

  const [teamsRaw, usersRaw, logsAgg] = await Promise.all([
    prisma.team.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        inviteCode: true,
        description: true,
        maxMembers: true,
        createdAt: true,
        _count: {
          select: {
            proposedProblems: true,
          },
        },
      },
    }),
    prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        teamId: true,
        cfHandle: true,
        lcHandle: true,
        avatarColor: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    }),
    prisma.problemLog.groupBy({
      by: ["teamId", "solved", "needsReview"],
      _count: { _all: true },
    }),
  ]);

  const teamNameById = new Map<string, string>();
  for (const team of teamsRaw) {
    teamNameById.set(team.id, team.name);
  }

  const membersByTeamId = new Map<string, AdminUserItem[]>();
  const users: AdminUserItem[] = usersRaw.map((user) => {
    const teamName = user.teamId ? (teamNameById.get(user.teamId) ?? null) : null;
    const mapped: AdminUserItem = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      teamId: user.teamId,
      teamName,
      cfHandle: user.cfHandle,
      lcHandle: user.lcHandle,
      avatarColor: user.avatarColor,
      emailVerifiedAt: user.emailVerifiedAt
        ? user.emailVerifiedAt.toISOString()
        : null,
      createdAt: user.createdAt.toISOString(),
    };
    if (user.teamId) {
      const list = membersByTeamId.get(user.teamId);
      if (list) {
        list.push(mapped);
      } else {
        membersByTeamId.set(user.teamId, [mapped]);
      }
    }
    return mapped;
  });

  const statsByTeamId = new Map<
    string,
    { totalLogs: number; solvedLogs: number; reviewLogs: number }
  >();
  for (const row of logsAgg) {
    const current = statsByTeamId.get(row.teamId) ?? {
      totalLogs: 0,
      solvedLogs: 0,
      reviewLogs: 0,
    };
    const count = row._count._all;
    current.totalLogs += count;
    if (row.solved) current.solvedLogs += count;
    if (row.needsReview) current.reviewLogs += count;
    statsByTeamId.set(row.teamId, current);
  }

  const teams: AdminTeamItem[] = teamsRaw.map((team) => {
    const teamStats = statsByTeamId.get(team.id) ?? {
      totalLogs: 0,
      solvedLogs: 0,
      reviewLogs: 0,
    };

    return {
      id: team.id,
      name: team.name,
      slug: team.slug,
      inviteCode: team.inviteCode,
      description: team.description,
      maxMembers: team.maxMembers,
      createdAt: team.createdAt.toISOString(),
      members: membersByTeamId.get(team.id) ?? [],
      stats: {
        totalLogs: teamStats.totalLogs,
        solvedLogs: teamStats.solvedLogs,
        reviewLogs: teamStats.reviewLogs,
        proposalsCount: team._count.proposedProblems,
      },
    };
  });

  return (
    <AdminClient
      currentAdminId={admin.id}
      currentAdminTeamId={admin.teamId}
      teams={teams}
      users={users}
    />
  );
}
