"use server";

import type { Difficulty, Prisma, ProposalStatus } from "@prisma/client";
import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { requireTeamMember } from "@/lib/auth";
import { CACHE_TAGS } from "@/lib/cache";
import { parseCodeforcesRef } from "@/lib/codeforces";
import { parseLeetCodeRef } from "@/lib/leetcode";
import { NotificationService } from "@/lib/notifications";
import { detectPlatform } from "@/lib/platform";
import { prisma } from "@/lib/prisma";
import {
  buildComparableUrlVariants,
  normalizeComparableUrl,
  resolveCanonicalExternalId,
  syncMatchingProposalsForLog,
} from "@/lib/proposal-sync";
import {
  backfillCodeforcesSolutionUrl,
  resolveSubmittedSolution,
} from "@/lib/solutions";
import { sanitizeHttpUrl } from "@/lib/url";
import type { SolutionAttachMode } from "@/types";

const MAX_TITLE_LENGTH = 300;
const MAX_MESSAGE_LENGTH = 5000;
const MAX_NOTES_LENGTH = 10000;

export interface ProposeProblemInput {
  assigneeIds: string[];
  title: string;
  url: string;
  topicIds: string[];
  suggestedDifficulty?: Difficulty | null;
  hideDetailsUntilSolved?: boolean;
  hideTopicsUntilSolved?: boolean;
  message?: string;
}


export async function proposeProblemAction(
  input: ProposeProblemInput
): Promise<{ error?: string; count?: number }> {
  const proposer = await requireTeamMember();

  const assigneeIds = Array.from(new Set(input.assigneeIds)).filter(Boolean);
  const title = input.title.trim();
  const cfRef = parseCodeforcesRef(input.url);
  const lcRef = !cfRef ? parseLeetCodeRef(input.url) : null;
  const url = cfRef
    ? cfRef.canonicalUrl
    : lcRef
      ? lcRef.canonicalUrl
      : sanitizeHttpUrl(input.url);
  const externalId = cfRef?.externalId ?? lcRef?.externalId ?? null;
  const topicIds = Array.from(new Set(input.topicIds)).filter(Boolean);
  const message = input.message?.trim() || null;

  if (assigneeIds.length === 0) {
    return { error: "Selecione pelo menos 1 membro da equipe para propor." };
  }
  if (title.length < 2 || title.length > MAX_TITLE_LENGTH) {
    return {
      error: `O título da questão deve ter entre 2 e ${MAX_TITLE_LENGTH} caracteres.`,
    };
  }
  if (!url) {
    return {
      error: "Informe um link válido (http:// ou https://) para a questão.",
    };
  }
  if (message && message.length > MAX_MESSAGE_LENGTH) {
    return {
      error: `A mensagem não pode exceder ${MAX_MESSAGE_LENGTH} caracteres.`,
    };
  }

  const assignees = await prisma.user.findMany({
    where: {
      id: { in: assigneeIds },
      teamId: proposer.teamId,
    },
    select: { id: true, email: true, name: true },
  });

  if (assignees.length === 0) {
    return { error: "Membro destinatário não encontrado nesta equipe." };
  }

  const platform = detectPlatform(url);

  const createdProposals = await Promise.all(
    assignees.map((assignee) =>
      prisma.proposedProblem.create({
        data: {
          teamId: proposer.teamId,
          proposerId: proposer.id,
          assigneeId: assignee.id,
          title,
          url,
          platform,
          externalId,
          suggestedDifficulty: input.suggestedDifficulty || null,
          hideDetailsUntilSolved: Boolean(input.hideDetailsUntilSolved),
          hideTopicsUntilSolved: Boolean(input.hideTopicsUntilSolved),
          message,
          status: "PENDENTE",
          topics: {
            connect: topicIds.map((id) => ({ id })),
          },
        },
        select: { id: true, assigneeId: true },
      })
    )
  );

  const assigneeById = new Map(assignees.map((a) => [a.id, a]));
  const notificationsToSend = createdProposals
    .filter((proposal) => proposal.assigneeId !== proposer.id)
    .map((proposal) => {
      const assignee = assigneeById.get(proposal.assigneeId)!;
      return {
        assigneeId: assignee.id,
        assigneeEmail: assignee.email,
        proposerName: proposer.name,
        problemTitle: title,
        proposedProblemId: proposal.id,
      };
    });

  if (notificationsToSend.length > 0) {
    await NotificationService.notifyProblemProposedBatch(notificationsToSend);
  }

  updateTag(CACHE_TAGS.teamStats(proposer.teamId));
  for (const assignee of assignees) {
    updateTag(CACHE_TAGS.userNav(assignee.id));
  }
  revalidatePath("/");
  revalidatePath("/propostos");
  revalidatePath("/notificacoes");

  return { count: assignees.length };
}

export async function markProposalViewedAction(
  proposalId: string
): Promise<{ error?: string }> {
  const user = await requireTeamMember();

  const proposal = await prisma.proposedProblem.findUnique({
    where: { id: proposalId },
    include: {
      proposer: { select: { id: true, email: true, name: true } },
    },
  });

  if (!proposal || proposal.teamId !== user.teamId) {
    return { error: "Proposta não encontrada." };
  }
  if (proposal.assigneeId !== user.id) {
    return { error: "Apenas o destinatário pode marcar como visualizado." };
  }
  if (proposal.proposerId === user.id || proposal.status !== "PENDENTE") {
    return {};
  }

  await prisma.proposedProblem.update({
    where: { id: proposalId },
    data: {
      status: "VISUALIZADO",
      viewedAt: new Date(),
    },
  });

  await NotificationService.notifyProposalStatusUpdated({
    proposerId: proposal.proposer.id,
    proposerEmail: proposal.proposer.email,
    assigneeName: user.name,
    problemTitle: proposal.title,
    status: "VISUALIZADO",
    proposedProblemId: proposal.id,
  });

  updateTag(CACHE_TAGS.teamStats(user.teamId));
  updateTag(CACHE_TAGS.userNav(user.id));
  updateTag(CACHE_TAGS.userNav(proposal.proposer.id));
  revalidatePath("/propostos");
  revalidatePath("/notificacoes");
  return {};
}

export async function updateProposalStatusAction(
  proposalId: string,
  params: {
    status: ProposalStatus;
    perceivedDifficulty?: Difficulty | null;
    notes?: string;
    attemptCount?: number;
    solutionMode?: SolutionAttachMode;
    solutionUrl?: string | null;
    solutionCode?: string | null;
    allowAutoSolutionLink?: boolean;
  }
): Promise<{ error?: string }> {
  const user = await requireTeamMember();

  const trimmedNotes = params.notes?.trim();
  if (trimmedNotes && trimmedNotes.length > MAX_NOTES_LENGTH) {
    return {
      error: `As observações não podem exceder ${MAX_NOTES_LENGTH} caracteres.`,
    };
  }

  const proposal = await prisma.proposedProblem.findUnique({
    where: { id: proposalId },
    include: {
      topics: { select: { id: true } },
      proposer: { select: { id: true, email: true, name: true } },
    },
  });

  if (!proposal || proposal.teamId !== user.teamId) {
    return { error: "Proposta não encontrada." };
  }
  if (proposal.assigneeId !== user.id) {
    return {
      error: "Apenas o membro que recebeu a questão pode alterar o status.",
    };
  }

  const nextStatus = params.status;
  const resolvedSolution =
    nextStatus === "FEITO" || nextStatus === "TENTOU"
      ? await resolveSubmittedSolution({
          solved: nextStatus === "FEITO",
          problemUrl: proposal.url,
          userCfHandle: user.cfHandle,
          solutionMode: nextStatus === "FEITO" ? params.solutionMode : "code",
          solutionUrl: nextStatus === "FEITO" ? params.solutionUrl : null,
          solutionCode: params.solutionCode,
          allowAutoResolve:
            nextStatus === "FEITO" ? params.allowAutoSolutionLink : false,
          deferAutoResolve: nextStatus === "FEITO",
        })
      : null;

  if (resolvedSolution?.error) {
    return { error: resolvedSolution.error };
  }

  const difficulty = proposal.hideDetailsUntilSolved
    ? (nextStatus === "FEITO" ? params.perceivedDifficulty ?? proposal.suggestedDifficulty : proposal.suggestedDifficulty)
    : params.perceivedDifficulty !== undefined ? params.perceivedDifficulty : proposal.suggestedDifficulty;
  const topicIds = proposal.topics.map((t) => ({ id: t.id }));
  const hideTopicsUntilSolved = proposal.hideTopicsUntilSolved || proposal.hideDetailsUntilSolved;
  const parsedAttemptCount =
    typeof params.attemptCount === "number" &&
    Number.isFinite(params.attemptCount) &&
    params.attemptCount >= 1
      ? Math.floor(params.attemptCount)
      : null;

  let resultingLogId = proposal.resultingLogId;

  if (nextStatus === "TENTOU" || nextStatus === "FEITO") {
    const solved = nextStatus === "FEITO";
    const needsReview = !solved;
    const canonicalExternalId = resolveCanonicalExternalId(
      proposal.externalId,
      proposal.url
    );

    type ExistingLogForProposal = {
      id: string;
      url: string;
      externalId: string | null;
      solved: boolean;
      reviewedAt: Date | null;
      attemptCount: number;
      solutionUrl: string | null;
      hasSolutionCode: boolean;
    };

    let existingLog: ExistingLogForProposal | null = null;

    if (resultingLogId) {
      existingLog = await prisma.problemLog.findUnique({
        where: { id: resultingLogId },
        select: {
          id: true,
          url: true,
          externalId: true,
          solved: true,
          reviewedAt: true,
          attemptCount: true,
          solutionUrl: true,
          hasSolutionCode: true,
        },
      });
      if (!existingLog) {
        resultingLogId = null;
      }
    }

    if (!resultingLogId) {
      const urlVariants = buildComparableUrlVariants(proposal.url);
      const orConditions: Prisma.ProblemLogWhereInput[] = [];
      if (canonicalExternalId) {
        orConditions.push({ externalId: canonicalExternalId });
        orConditions.push({ platform: proposal.platform, externalId: null });
      }
      if (urlVariants.length > 0) {
        orConditions.push({ url: { in: urlVariants } });
      }

      if (orConditions.length > 0) {
        const candidateLogs = await prisma.problemLog.findMany({
          where: {
            teamId: proposal.teamId,
            userId: user.id,
            OR: orConditions,
          },
          select: {
            id: true,
            url: true,
            externalId: true,
            solved: true,
            reviewedAt: true,
            attemptCount: true,
            solutionUrl: true,
            hasSolutionCode: true,
          },
          orderBy: [{ solved: "desc" }, { updatedAt: "desc" }],
        });

        const proposalComparableUrl = normalizeComparableUrl(proposal.url);
        const matchedLogs = candidateLogs.filter(
          (log) =>
            (canonicalExternalId &&
              resolveCanonicalExternalId(log.externalId, log.url) ===
                canonicalExternalId) ||
            normalizeComparableUrl(log.url) === proposalComparableUrl
        );

        existingLog = solved
          ? (matchedLogs[0] ?? null)
          : (matchedLogs.find((log) => !log.solved) ?? null);

        if (existingLog) {
          resultingLogId = existingLog.id;
        }
      }
    }

    if (resultingLogId && existingLog) {
      const hasNewSolution = Boolean(
        resolvedSolution?.solutionUrl || resolvedSolution?.solutionCode
      );
      const preserveExistingSolution = solved
        ? existingLog.solved && !hasNewSolution
        : !existingLog.solved &&
          existingLog.hasSolutionCode &&
          !resolvedSolution?.solutionCode;

      const nextAttemptCount =
        solved && existingLog.solved
          ? parsedAttemptCount
            ? Math.max(existingLog.attemptCount, parsedAttemptCount)
            : existingLog.attemptCount
          : (parsedAttemptCount ?? { increment: 1 });

      await prisma.problemLog.update({
        where: { id: resultingLogId },
        data: {
          externalId: existingLog.externalId ?? canonicalExternalId,
          perceivedDifficulty: difficulty,
          ...(hideTopicsUntilSolved ? { hideTopicsUntilSolved: true, topics: { connect: topicIds } } : {}),
          ...(proposal.hideDetailsUntilSolved ? { hideDifficultyUntilSolved: true } : {}),
          solved,
          needsReview,
          reviewedAt: solved
            ? existingLog.solved
              ? (existingLog.reviewedAt ?? new Date())
              : new Date()
            : null,
          attemptCount: nextAttemptCount,
          notes: trimmedNotes || undefined,
          ...(preserveExistingSolution
            ? {}
            : solved && resolvedSolution
              ? {
                  solutionUrl: resolvedSolution.solutionUrl,
                  ...(resolvedSolution.updateSolutionCode
                    ? {
                        solutionCode: resolvedSolution.solutionCode,
                        hasSolutionCode: Boolean(resolvedSolution.solutionCode),
                      }
                    : {}),
                }
              : {
                  solutionUrl: null,
                  solutionCode: resolvedSolution?.solutionCode ?? null,
                  hasSolutionCode: Boolean(resolvedSolution?.solutionCode),
                }),
        },
      });
    } else {
      const log = await prisma.problemLog.create({
        data: {
          teamId: proposal.teamId,
          userId: user.id,
          title: proposal.title,
          url: proposal.url,
          platform: proposal.platform,
          externalId: canonicalExternalId,
          perceivedDifficulty: difficulty,
          hideTopicsUntilSolved,
          hideDifficultyUntilSolved: proposal.hideDetailsUntilSolved,
          solved,
          needsReview,
          attemptCount: parsedAttemptCount ?? 1,
          notes:
            trimmedNotes ||
            (proposal.proposerId === user.id
              ? "Questão salva para fazer depois."
              : `Questão proposta por ${proposal.proposer.name}.`),
          solutionUrl: solved ? (resolvedSolution?.solutionUrl ?? null) : null,
          solutionCode: resolvedSolution?.solutionCode ?? null,
          hasSolutionCode: Boolean(resolvedSolution?.solutionCode),
          topics: {
            connect: topicIds,
          },
        },
        select: { id: true },
      });
      resultingLogId = log.id;
    }
  }

  await prisma.proposedProblem.update({
    where: { id: proposalId },
    data: {
      status: nextStatus,
      resultingLogId,
      viewedAt: proposal.viewedAt ?? new Date(),
    },
  });

  if (proposal.status !== nextStatus && proposal.proposer.id !== user.id) {
    await NotificationService.notifyProposalStatusUpdated({
      proposerId: proposal.proposer.id,
      proposerEmail: proposal.proposer.email,
      assigneeName: user.name,
      problemTitle: proposal.title,
      status: nextStatus,
      proposedProblemId: proposal.id,
    });
  }

  if ((nextStatus === "FEITO" || nextStatus === "TENTOU") && resultingLogId) {
    await syncMatchingProposalsForLog({
      teamId: proposal.teamId,
      userId: user.id,
      userName: user.name,
      logId: resultingLogId,
      url: proposal.url,
      externalId: resolveCanonicalExternalId(proposal.externalId, proposal.url),
      solved: nextStatus === "FEITO",
    });
  }

  updateTag(CACHE_TAGS.teamStats(user.teamId));
  updateTag(CACHE_TAGS.userNav(user.id));
  updateTag(CACHE_TAGS.userNav(proposal.proposer.id));
  revalidatePath("/");
  revalidatePath("/questoes");
  revalidatePath("/questoes/[id]", "page");
  revalidatePath("/revisao");
  revalidatePath("/propostos");
  revalidatePath("/notificacoes");
  revalidatePath("/membros");

  const deferredCf = resolvedSolution?.deferredCfAutoResolve;
  if (deferredCf && resultingLogId) {
    const targetLogId = resultingLogId;
    after(async () => {
      await backfillCodeforcesSolutionUrl(targetLogId, deferredCf);
    });
  }

  return {};
}

export async function deleteProposalAction(
  proposalId: string
): Promise<{ error?: string }> {
  const user = await requireTeamMember();

  const proposal = await prisma.proposedProblem.findUnique({
    where: { id: proposalId },
    select: { proposerId: true, assigneeId: true, teamId: true },
  });

  if (!proposal || proposal.teamId !== user.teamId) {
    return { error: "Proposta não encontrada." };
  }
  if (proposal.proposerId !== user.id) {
    return { error: "Apenas quem propôs a questão pode removê-la." };
  }

  await prisma.proposedProblem.delete({ where: { id: proposalId } });

  updateTag(CACHE_TAGS.teamStats(user.teamId));
  updateTag(CACHE_TAGS.userNav(proposal.assigneeId));
  revalidatePath("/");
  revalidatePath("/propostos");
  revalidatePath("/notificacoes");
  return {};
}
