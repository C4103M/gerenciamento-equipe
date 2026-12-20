import { Prisma, type ProposalStatus } from "@prisma/client";
import {
  type ProposalsStatusCounts,
  type ProposalsTab,
  type ProposalsTabCounts,
  PropostosClient,
} from "@/components/PropostosClient";
import { requireTeamMember } from "@/lib/auth";
import { getCachedTeamMembers, getCachedTopics } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import { visibleProposalDetails } from "@/lib/proposal-details";
import type { MemberSummary, ProposedProblemItem } from "@/types";

const PAGE_SIZE = 20;

const VALID_TABS = new Set<ProposalsTab>([
  "recebidos",
  "salvos",
  "enviados",
  "todos",
]);

const VALID_STATUSES = new Set<ProposalStatus>([
  "PENDENTE",
  "VISUALIZADO",
  "TENTOU",
  "FEITO",
  "DESCARTADO",
]);

const MEMBER_SELECT = {
  id: true,
  name: true,
  email: true,
  cfHandle: true,
  lcHandle: true,
  avatarColor: true,
} as const;

const TOPIC_SELECT = {
  id: true,
  name: true,
  slug: true,
  color: true,
} as const;

const PROPOSAL_SELECT = {
  id: true,
  proposerId: true,
  assigneeId: true,
  title: true,
  url: true,
  platform: true,
  suggestedDifficulty: true,
  hideDetailsUntilSolved: true,
  hideTopicsUntilSolved: true,
  message: true,
  status: true,
  resultingLogId: true,
  viewedAt: true,
  createdAt: true,
  updatedAt: true,
  proposer: { select: MEMBER_SELECT },
  assignee: { select: MEMBER_SELECT },
  topics: { select: TOPIC_SELECT, orderBy: { name: "asc" as const } },
  resultingLog: {
    select: {
      id: true,
      solved: true,
      solutionUrl: true,
      hasSolutionCode: true,
    },
  },
} as const;

interface ProposalAggRow {
  proposerId: string;
  assigneeId: string;
  status: ProposalStatus;
  cnt: number;
}

function serializeProposal(
  p: Prisma.ProposedProblemGetPayload<{ select: typeof PROPOSAL_SELECT }>
): ProposedProblemItem {
  return {
    id: p.id,
    proposerId: p.proposerId,
    assigneeId: p.assigneeId,
    title: p.title,
    url: p.url,
    platform: p.platform,
    ...visibleProposalDetails(p),
    hideDetailsUntilSolved: p.hideDetailsUntilSolved,
    hideTopicsUntilSolved: p.hideTopicsUntilSolved,
    message: p.message,
    status: p.status,
    resultingLogId: p.resultingLogId,
    solutionUrl: p.resultingLog?.solved ? p.resultingLog.solutionUrl : null,
    hasSolutionCode: Boolean(p.resultingLog?.hasSolutionCode),
    viewedAt: p.viewedAt ? p.viewedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    proposer: p.proposer,
    assignee: p.assignee,
  };
}

export default async function PropostosPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    id?: string;
    member?: string;
    status?: string;
    page?: string;
  }>;
}) {
  const [params, currentUser] = await Promise.all([
    searchParams,
    requireTeamMember(),
  ]);

  const activeTab: ProposalsTab =
    params.tab && VALID_TABS.has(params.tab as ProposalsTab)
      ? (params.tab as ProposalsTab)
      : "recebidos";

  const statusFilter: "ALL" | ProposalStatus =
    params.status && VALID_STATUSES.has(params.status as ProposalStatus)
      ? (params.status as ProposalStatus)
      : "ALL";

  const requestedMember = params.member?.trim() || "ALL";
  const parsedPage = Number.parseInt(params.page ?? "1", 10);
  const requestedPage =
    Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const teamMembers = await getCachedTeamMembers(currentUser.teamId);

  const initialMemberId =
    activeTab === "todos" &&
    requestedMember !== "ALL" &&
    teamMembers.some((m) => m.id === requestedMember)
      ? requestedMember
      : "ALL";

  const whereConditions: Prisma.ProposedProblemWhereInput[] = [
    { teamId: currentUser.teamId },
  ];

  if (activeTab === "recebidos") {
    whereConditions.push({
      assigneeId: currentUser.id,
      NOT: { proposerId: currentUser.id },
    });
  } else if (activeTab === "salvos") {
    whereConditions.push({
      assigneeId: currentUser.id,
      proposerId: currentUser.id,
    });
  } else if (activeTab === "enviados") {
    whereConditions.push({
      proposerId: currentUser.id,
      NOT: { assigneeId: currentUser.id },
    });
  } else if (initialMemberId !== "ALL") {
    whereConditions.push({ assigneeId: initialMemberId });
  }

  if (statusFilter !== "ALL") {
    whereConditions.push({ status: statusFilter });
  }

  const where: Prisma.ProposedProblemWhereInput =
    whereConditions.length === 1
      ? whereConditions[0]
      : { AND: whereConditions };

  const highlightId = params.id?.trim() || undefined;

  const [initialProposalsRaw, aggRows, topics] = await Promise.all([
    prisma.proposedProblem.findMany({
      where,
      relationLoadStrategy: "join",
      select: PROPOSAL_SELECT,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (requestedPage - 1) * PAGE_SIZE,
    }),
    prisma.$queryRaw<ProposalAggRow[]>(Prisma.sql`
      SELECT "proposerId", "assigneeId", "status"::text AS "status", COUNT(*)::int AS "cnt"
      FROM "ProposedProblem"
      WHERE "teamId" = ${currentUser.teamId}
      GROUP BY "proposerId", "assigneeId", "status"
    `),
    getCachedTopics(),
  ]);

  const tabCounts: ProposalsTabCounts = {
    recebidos: 0,
    salvos: 0,
    enviados: 0,
    todos: 0,
  };
  const recipientCounts: Record<string, number> = {};
  const statusCounts: ProposalsStatusCounts = {
    ALL: 0,
    PENDENTE: 0,
    VISUALIZADO: 0,
    TENTOU: 0,
    FEITO: 0,
    DESCARTADO: 0,
  };

  for (const row of aggRows) {
    const isSelfSaved = row.proposerId === row.assigneeId;
    tabCounts.todos += row.cnt;
    recipientCounts[row.assigneeId] =
      (recipientCounts[row.assigneeId] ?? 0) + row.cnt;

    if (isSelfSaved) {
      if (row.assigneeId === currentUser.id) {
        tabCounts.salvos += row.cnt;
      }
    } else {
      if (row.assigneeId === currentUser.id) {
        tabCounts.recebidos += row.cnt;
      }
      if (row.proposerId === currentUser.id) {
        tabCounts.enviados += row.cnt;
      }
    }

    const matchesTab =
      activeTab === "recebidos"
        ? row.assigneeId === currentUser.id && !isSelfSaved
        : activeTab === "salvos"
          ? row.assigneeId === currentUser.id && isSelfSaved
          : activeTab === "enviados"
            ? row.proposerId === currentUser.id && !isSelfSaved
            : initialMemberId === "ALL" || row.assigneeId === initialMemberId;

    if (matchesTab) {
      statusCounts.ALL += row.cnt;
      statusCounts[row.status] += row.cnt;
    }
  }

  const filteredCount = statusCounts[statusFilter];
  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const currentPage = Math.min(requestedPage, totalPages);

  const proposalsRaw =
    requestedPage > totalPages && filteredCount > 0
      ? await prisma.proposedProblem.findMany({
          where,
          relationLoadStrategy: "join",
          select: PROPOSAL_SELECT,
          orderBy: { createdAt: "desc" },
          take: PAGE_SIZE,
          skip: (currentPage - 1) * PAGE_SIZE,
        })
      : initialProposalsRaw;

  let finalProposalsRaw = proposalsRaw;
  if (highlightId && !proposalsRaw.some((p) => p.id === highlightId)) {
    const highlighted = await prisma.proposedProblem.findFirst({
      where: {
        id: highlightId,
        teamId: currentUser.teamId,
        ...where,
      },
      relationLoadStrategy: "join",
      select: PROPOSAL_SELECT,
    });
    if (highlighted) {
      finalProposalsRaw = [highlighted, ...proposalsRaw];
    }
  }

  const proposals: ProposedProblemItem[] = finalProposalsRaw.map(serializeProposal);

  const teammates: MemberSummary[] = teamMembers
    .filter((m) => m.id !== currentUser.id)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  const currentUserSummary: MemberSummary = {
    id: currentUser.id,
    name: currentUser.name,
    email: currentUser.email,
    cfHandle: currentUser.cfHandle,
    lcHandle: currentUser.lcHandle,
    avatarColor: currentUser.avatarColor,
  };

  return (
    <PropostosClient
      currentUserId={currentUser.id}
      currentUser={currentUserSummary}
      proposals={proposals}
      tabCounts={tabCounts}
      recipientCounts={recipientCounts}
      statusCounts={statusCounts}
      filteredCount={filteredCount}
      currentPage={currentPage}
      pageSize={PAGE_SIZE}
      members={teamMembers}
      teammates={teammates}
      topics={topics}
      initialTab={activeTab}
      initialMemberId={initialMemberId}
      initialStatus={statusFilter}
      highlightId={highlightId}
    />
  );
}
