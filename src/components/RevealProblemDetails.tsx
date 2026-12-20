"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, useTransition } from "react";
import type { Difficulty } from "@prisma/client";
import { revealProblemDetailsAction } from "@/actions/reveal-details";
import { DifficultyBadge, TopicBadge } from "@/components/Badges";
import type { TopicItem } from "@/types";

export function RevealProblemDetails({ kind, id }: { kind: "log" | "proposal"; id: string }) {
  const [details, setDetails] = useState<{ topics: TopicItem[]; difficulty: Difficulty | null; externalRating: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggle() {
    if (details) {
      setDetails(null);
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await revealProblemDetailsAction(kind, id);
        if (result.error) setError(result.error);
        else if (result.topics) setDetails({ topics: result.topics, difficulty: result.difficulty ?? null, externalRating: result.externalRating ?? null });
      } catch {
        setError("Não foi possível revelar os detalhes.");
      }
    });
  }

  return (
    <div className="relative z-20 flex flex-wrap items-center gap-2">
      <button type="button" onClick={toggle} disabled={isPending} aria-expanded={Boolean(details)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-indigo-300 hover:border-indigo-500/50 disabled:opacity-50">
        {details ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        {isPending ? "Revelando..." : details ? "Ocultar detalhes" : "Revelar detalhes"}
      </button>
      {details?.topics.map((topic) => <TopicBadge key={topic.id} topic={topic} />)}
      {details ? <DifficultyBadge difficulty={details.difficulty} /> : null}
      {details?.externalRating ? <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-xs text-sky-300">CF {details.externalRating}</span> : null}
      {details && !details.topics.length && !details.difficulty && !details.externalRating ? <span className="text-xs text-zinc-400">Nenhum detalhe oculto disponível.</span> : null}
      {error ? <span role="alert" className="text-xs text-rose-300">{error}</span> : null}
    </div>
  );
}
