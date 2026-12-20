import assert from "node:assert/strict";
import test from "node:test";
import { visibleLogDifficulty, visibleLogTopics, visibleProposalDetails } from "../src/lib/proposal-details";

const details = {
  hideDetailsUntilSolved: true,
  suggestedDifficulty: "DIFICIL" as const,
  topics: [{ id: "1", name: "Grafos", slug: "grafos", color: "#38bdf8" }],
};

test("oculta tópicos e dificuldade até a resolução da proposta", () => {
  for (const status of ["PENDENTE", "VISUALIZADO", "TENTOU", "DESCARTADO"] as const) {
    assert.deepEqual(visibleProposalDetails({ ...details, status }), {
      suggestedDifficulty: null,
      topics: [],
    });
  }
  assert.deepEqual(visibleProposalDetails({ ...details, status: "FEITO" }), {
    suggestedDifficulty: details.suggestedDifficulty,
    topics: details.topics,
  });
});

test("permite propostas sem tópicos ou dificuldade", () => {
  assert.deepEqual(visibleProposalDetails({
    hideDetailsUntilSolved: false,
    status: "PENDENTE",
    suggestedDifficulty: null,
    topics: [],
  }), { suggestedDifficulty: null, topics: [] });
});

test("exibe detalhes imediatamente quando a opção está desativada", () => {
  assert.deepEqual(visibleProposalDetails({
    ...details,
    hideDetailsUntilSolved: false,
    status: "PENDENTE",
  }), { suggestedDifficulty: details.suggestedDifficulty, topics: details.topics });
});

test("oculta somente tópicos quando essa opção é escolhida", () => {
  const proposal = { ...details, hideDetailsUntilSolved: false, hideTopicsUntilSolved: true };
  assert.deepEqual(visibleProposalDetails({ ...proposal, status: "TENTOU" }), {
    suggestedDifficulty: "DIFICIL", topics: [],
  });
  assert.deepEqual(visibleProposalDetails({ ...proposal, status: "FEITO" }).topics, details.topics);
  assert.deepEqual(visibleLogTopics({ ...proposal, solved: false }), []);
  assert.deepEqual(visibleLogTopics({ ...proposal, solved: true }), details.topics);
});

test("oculta a dificuldade do registro até a resolução", () => {
  const log = { solved: false, hideDifficultyUntilSolved: true, perceivedDifficulty: "DIFICIL" };
  assert.equal(visibleLogDifficulty(log), null);
  assert.equal(visibleLogDifficulty({ ...log, solved: true }), "DIFICIL");
});
