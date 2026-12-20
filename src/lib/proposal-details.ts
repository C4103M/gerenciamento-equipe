import type { Difficulty, ProposalStatus } from "@prisma/client";
import type { TopicItem } from "@/types";

export function visibleProposalDetails(proposal: {
  hideDetailsUntilSolved: boolean;
  hideTopicsUntilSolved?: boolean;
  status: ProposalStatus;
  suggestedDifficulty: Difficulty | null;
  topics: TopicItem[];
}) {
  if (proposal.hideDetailsUntilSolved && proposal.status !== "FEITO") {
    return { suggestedDifficulty: null, topics: [] };
  }
  return {
    suggestedDifficulty: proposal.suggestedDifficulty,
    topics: proposal.hideTopicsUntilSolved && proposal.status !== "FEITO" ? [] : proposal.topics,
  };
}

export function visibleLogDifficulty<T>(log: {
  solved: boolean;
  hideDifficultyUntilSolved: boolean;
  perceivedDifficulty: T;
}): T | null {
  return log.hideDifficultyUntilSolved && !log.solved ? null : log.perceivedDifficulty;
}

export function visibleLogTopics<T>(log: {
  solved: boolean;
  hideTopicsUntilSolved: boolean;
  topics: T[];
}): T[] {
  return log.hideTopicsUntilSolved && !log.solved ? [] : log.topics;
}
