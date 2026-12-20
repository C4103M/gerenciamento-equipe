"use server";

import { requireTeamMember } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function revealProblemDetailsAction(kind: "log" | "proposal", id: string) {
  const user = await requireTeamMember();
  if (kind === "log") {
    const log = await prisma.problemLog.findFirst({
      where: { id, teamId: user.teamId },
      select: {
        solved: true, hideTopicsUntilSolved: true, hideDifficultyUntilSolved: true,
        perceivedDifficulty: true, externalRating: true,
        topics: { select: { id: true, name: true, slug: true, color: true } },
      },
    });
    if (!log) return { error: "Questão não encontrada." };
    return {
      topics: !log.solved && log.hideTopicsUntilSolved ? log.topics : [],
      difficulty: !log.solved && log.hideDifficultyUntilSolved ? log.perceivedDifficulty : null,
      externalRating: !log.solved && log.hideDifficultyUntilSolved ? log.externalRating : null,
    };
  }
  if (kind !== "proposal") return { error: "Proposta inválida." };
  const proposal = await prisma.proposedProblem.findFirst({
    where: { id, teamId: user.teamId },
    select: {
      status: true, hideTopicsUntilSolved: true, hideDetailsUntilSolved: true,
      suggestedDifficulty: true,
      topics: { select: { id: true, name: true, slug: true, color: true } },
    },
  });
  if (!proposal) return { error: "Proposta não encontrada." };
  const pending = proposal.status !== "FEITO";
  return {
    topics: pending && (proposal.hideTopicsUntilSolved || proposal.hideDetailsUntilSolved) ? proposal.topics : [],
    difficulty: pending && proposal.hideDetailsUntilSolved ? proposal.suggestedDifficulty : null,
    externalRating: null,
  };
}
