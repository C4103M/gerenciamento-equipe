import assert from "node:assert/strict";
import test from "node:test";
import { additionalDefaultTopics } from "../src/lib/additional-default-topics";
import { CF_TAG_TO_TOPIC_SLUGS, mapCfTagsToTopicIds } from "../src/lib/codeforces";
import { LC_TAG_TO_TOPIC_SLUGS, mapLcTagsToTopicIds } from "../src/lib/leetcode";

test("catálogo adicional tem nomes e slugs únicos e válidos", () => {
  assert.equal(new Set(additionalDefaultTopics.map((t) => t.slug)).size, additionalDefaultTopics.length);
  assert.equal(new Set(additionalDefaultTopics.map((t) => t.name)).size, additionalDefaultTopics.length);
  for (const topic of additionalDefaultTopics) {
    assert.match(topic.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(topic.isDefault, true);
  }
});

test("as plataformas reconhecem técnicas específicas e ignoram design", () => {
  const topics = additionalDefaultTopics.map((t) => ({ ...t, id: t.slug }));
  assert.deepEqual(mapCfTagsToTopicIds(["flows"], topics), ["fluxo-em-redes"]);
  assert.deepEqual(mapLcTagsToTopicIds(["sliding-window"], topics), ["janela-deslizante"]);
  assert.equal(LC_TAG_TO_TOPIC_SLUGS.design, undefined);
  assert.ok(CF_TAG_TO_TOPIC_SLUGS["2-sat"].includes("2-sat"));
});
