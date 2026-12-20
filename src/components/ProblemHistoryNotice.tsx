"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getProblemHistoryAction, type MemberProblemHistory } from "@/actions/problem-history";
import { parseCodeforcesRef } from "@/lib/codeforces";
import { parseLeetCodeRef } from "@/lib/leetcode";
import type { ProposalStatus } from "@prisma/client";

const proposalLabels: Record<ProposalStatus, string> = {
  PENDENTE: "Proposta pendente",
  VISUALIZADO: "Proposta visualizada",
  TENTOU: "Proposta com tentativa",
  FEITO: "Proposta concluída",
  DESCARTADO: "Proposta descartada",
};

export function ProblemHistoryNotice({
  url,
  memberIds,
  excludeLogId,
}: {
  url: string;
  memberIds?: string[];
  excludeLogId?: string;
}) {
  const raw = url.trim();
  const reference = parseCodeforcesRef(raw)?.canonicalUrl ?? parseLeetCodeRef(raw)?.canonicalUrl ??
    (/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(raw) ? raw : "");
  const membersKey = memberIds === undefined ? "self" : [...new Set(memberIds)].sort().join(",");
  const key = JSON.stringify([reference, membersKey, excludeLogId ?? null]);
  const [result, setResult] = useState<{ key: string; items?: MemberProblemHistory[]; error?: boolean } | null>(null);
  const enabled = Boolean(reference && membersKey);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const ids = membersKey === "self" ? undefined : membersKey.split(",");
      void getProblemHistoryAction(reference, ids, excludeLogId)
        .then((items) => { if (!cancelled) setResult({ key, items }); })
        .catch(() => { if (!cancelled) setResult({ key, error: true }); });
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [enabled, reference, membersKey, excludeLogId, key]);

  if (!enabled) return null;
  const current = result?.key === key ? result : null;
  const matches = current?.items?.filter((member) => member.log || member.proposal) ?? [];
  if (!matches.length) return null;
  return (
    <section aria-live="polite" className="space-y-2 rounded-xl border border-zinc-700 bg-zinc-950/60 p-3">
      <h3 className="text-sm font-medium text-zinc-200">{excludeLogId ? "Outros registros na equipe" : "Histórico na equipe"}</h3>
      {matches.map((member) => (
        <div key={member.memberId} className="space-y-1 text-xs">
          <p className="font-medium text-zinc-200">{member.memberName}</p>
          {member.log ? (
            <p className={member.log.solved ? "text-emerald-300" : "text-amber-300"}>
              {member.log.solved ? "Já resolveu" : "Já cadastrou, ainda não resolveu"}
              {member.log.needsReview ? " · Em revisão" : ""} · {member.log.attemptCount} {member.log.attemptCount === 1 ? "tentativa" : "tentativas"}{" · "}
              <Link href={`/questoes/${member.log.id}`} target="_blank" className="underline">Ver registro</Link>
            </p>
          ) : null}
          {member.proposal && (!member.log || member.proposal.status !== "FEITO") ? (
            <p className="text-indigo-300">
              {proposalLabels[member.proposal.status]}{" · "}
              <Link href={`/questoes/${member.proposal.id}`} target="_blank" className="underline">Ver proposta</Link>
            </p>
          ) : null}
        </div>
      ))}
    </section>
  );
}
