"use client";

import type { Difficulty } from "@prisma/client";
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Filter,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Send,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  getProblemSolutionCodeAction,
  resolveReviewProblemAction,
} from "@/actions/problems";
import {
  DifficultyBadge,
  MemberAvatar,
  PlatformBadge,
  TopicBadge,
} from "@/components/Badges";
import { SolutionFieldsInput } from "@/components/SolutionFieldsInput";
import { RevealProblemDetails } from "@/components/RevealProblemDetails";
import { SolutionLinks } from "@/components/SolutionViewerModal";
import { parseCodeforcesRef } from "@/lib/codeforces";
import { DIFFICULTY_META } from "@/lib/platform";
import { cn, formatRelativeDate } from "@/lib/utils";
import type {
  MemberSummary,
  ProblemLogItem,
  SolutionAttachMode,
  TopicItem,
} from "@/types";

export interface ReviewProblemItem extends ProblemLogItem {
  fromProposalProposerName?: string | null;
}

export type ReviewScope = "mine" | "team";

export interface RevisaoClientProps {
  currentUserId: string;
  problems: ReviewProblemItem[];
  filteredCount: number;
  myTotalCount: number;
  teamTotalCount: number;
  currentPage: number;
  pageSize: number;
  topics: TopicItem[];
  members: MemberSummary[];
  initialScope: ReviewScope;
  initialMemberId: string;
  initialTopicId: string;
  initialSearch: string;
}

const DIFFICULTY_OPTIONS: Difficulty[] = [
  "FACIL",
  "MEDIO",
  "DIFICIL",
  "MUITO_DIFICIL",
];

function buildRevisaoUrl(params: {
  scope: ReviewScope;
  member: string;
  topic: string;
  q: string;
  page: number;
}): string {
  const sp = new URLSearchParams();
  if (params.scope !== "mine") sp.set("scope", params.scope);
  if (params.scope === "team" && params.member !== "all") {
    sp.set("member", params.member);
  }
  if (params.topic !== "all") sp.set("topic", params.topic);
  if (params.q) sp.set("q", params.q);
  if (params.page > 1) sp.set("page", String(params.page));

  const query = sp.toString();
  return query ? `/revisao?${query}` : "/revisao";
}

/** Server-paginated shared team review list and individual review resolution. */
export function RevisaoClient({
  currentUserId,
  problems,
  filteredCount,
  myTotalCount,
  teamTotalCount,
  currentPage,
  pageSize,
  topics,
  members,
  initialScope,
  initialMemberId,
  initialTopicId,
  initialSearch,
}: RevisaoClientProps) {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();

  const [prevInitialSearch, setPrevInitialSearch] = useState(initialSearch);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  if (initialSearch !== prevInitialSearch) {
    setPrevInitialSearch(initialSearch);
    if (searchQuery === prevInitialSearch) {
      setSearchQuery(initialSearch);
    }
  }

  const debounceTimerRef = useRef<number | null>(null);
  const [resolvingProblem, setResolvingProblem] =
    useState<ReviewProblemItem | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const hasActiveFilters =
    initialTopicId !== "all" ||
    initialSearch.length > 0 ||
    (initialScope === "team" && initialMemberId !== "all");

  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const rangeStart = filteredCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(filteredCount, currentPage * pageSize);

  function updateQuery(patch: {
    scope?: ReviewScope;
    member?: string;
    topic?: string;
    q?: string;
  }) {
    const nextScope = patch.scope ?? initialScope;
    const nextMember =
      nextScope === "mine" ? "all" : (patch.member ?? initialMemberId);
    const url = buildRevisaoUrl({
      scope: nextScope,
      member: nextMember,
      topic: patch.topic ?? initialTopicId,
      q: patch.q ?? initialSearch,
      page: 1,
    });
    startTransition(() => {
      router.replace(url, { scroll: false });
    });
  }

  function handleSearchChange(nextValue: string) {
    setSearchQuery(nextValue);
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      updateQuery({ q: nextValue.trim() });
    }, 300);
  }

  function handleClearFilters() {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setSearchQuery("");
    updateQuery({ member: "all", topic: "all", q: "" });
  }

  function goToPage(nextPage: number) {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === currentPage) return;
    const url = buildRevisaoUrl({
      scope: initialScope,
      member: initialMemberId,
      topic: initialTopicId,
      q: initialSearch,
      page: clamped,
    });
    startTransition(() => {
      router.push(url, { scroll: true });
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-300">
              <RotateCcw className="h-4 w-4" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
              Lista de Revisão
            </h1>
          </div>
          <p className="text-sm text-zinc-400">
            Questões que travaram na primeira tentativa ou foram marcadas para
            praticar novamente. Visível para toda a equipe acompanhar onde cada
            membro está reforçando a base.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs text-zinc-300 sm:self-auto">
          <span className="font-mono font-semibold text-amber-300">
            {myTotalCount}
          </span>
          <span>na sua lista</span>
          <span className="text-zinc-600">·</span>
          <span className="font-mono font-semibold text-zinc-100">
            {teamTotalCount}
          </span>
          <span>na equipe</span>
        </div>
      </div>

      {/* Scope Tabs + Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Scope tabs */}
          <div
            className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1"
            role="tablist"
            aria-label="Escopo da lista de revisão"
          >
            <button
              type="button"
              role="tab"
              aria-selected={initialScope === "mine"}
              onClick={() => updateQuery({ scope: "mine" })}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
                initialScope === "mine"
                  ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              <span>Minha Lista</span>
              <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
                {myTotalCount}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={initialScope === "team"}
              onClick={() => updateQuery({ scope: "team" })}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
                initialScope === "team"
                  ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Toda a Equipe</span>
              <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
                {teamTotalCount}
              </span>
            </button>
          </div>

          {/* Search, Member & Topic Filter */}
          <div
            className={cn(
              "flex flex-1 flex-col gap-2.5 sm:flex-row",
              initialScope === "team" ? "lg:max-w-3xl" : "lg:max-w-xl"
            )}
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Buscar por título, anotação ou membro..."
                aria-label="Buscar questões para revisão"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pr-3 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>

            {initialScope === "team" ? (
              <div className="relative sm:w-48">
                <Users
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                  aria-hidden="true"
                />
                <select
                  value={initialMemberId}
                  onChange={(e) => updateQuery({ member: e.target.value })}
                  aria-label="Filtrar por membro"
                  className="w-full appearance-none rounded-xl border border-zinc-800 bg-zinc-950 py-2 pr-8 pl-9 text-sm text-zinc-100 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                >
                  <option value="all">Todos os membros</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="relative sm:w-52">
              <Filter
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <select
                value={initialTopicId}
                onChange={(e) => updateQuery({ topic: e.target.value })}
                aria-label="Filtrar por tópico"
                className="w-full appearance-none rounded-xl border border-zinc-800 bg-zinc-950 py-2 pr-8 pl-9 text-sm text-zinc-100 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              >
                <option value="all">Todos os tópicos</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.name}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters || searchQuery.trim().length > 0 ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
                Limpar
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Count & Loading Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <span>
          {filteredCount === 0 ? (
            <>
              Exibindo <strong className="font-semibold text-zinc-200">0</strong>{" "}
              itens em revisão
            </>
          ) : (
            <>
              Exibindo{" "}
              <strong className="font-semibold text-zinc-200">
                {rangeStart}–{rangeEnd}
              </strong>{" "}
              de{" "}
              <strong className="font-semibold text-zinc-200">
                {filteredCount}
              </strong>{" "}
              {filteredCount === 1 ? "item" : "itens"}
            </>
          )}
        </span>

        {isNavigating ? (
          <span className="inline-flex items-center gap-1.5 text-indigo-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>Atualizando...</span>
          </span>
        ) : null}
      </div>

      {/* Review Cards */}
      {problems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-14 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-400">
            <CheckCircle2 className="h-6 w-6 text-emerald-400" />
          </div>
          <h2 className="text-base font-semibold text-zinc-100">
            {hasActiveFilters
              ? "Nenhuma questão encontrada com esses filtros"
              : initialScope === "mine"
                ? "Sua lista de revisão está em dia!"
                : "Nenhuma questão pendente de revisão na equipe"}
          </h2>
          <p className="mt-1 max-w-md text-sm text-zinc-400">
            {hasActiveFilters
              ? "Tente limpar a busca ou selecionar outro tópico."
              : initialScope === "mine"
                ? "Questões não resolvidas ou marcadas para revisar aparecerão aqui automaticamente."
                : "Quando algum membro marcar uma questão para revisar ou tentar uma proposta sem resolver, ela aparecerá aqui."}
          </p>
        </div>
      ) : (
        <>
          <div
            className={cn(
              "grid grid-cols-1 gap-4 transition-opacity",
              isNavigating && "opacity-60"
            )}
          >
            {problems.map((item) => {
              const isOwner = item.userId === currentUserId;
              const originBadge = item.fromProposalProposerName
                ? {
                    label: `Veio de proposta de ${item.fromProposalProposerName}`,
                    className:
                      "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
                    icon: Send,
                  }
                : !item.solved
                  ? {
                      label: "Não resolvida na 1ª tentativa",
                      className:
                        "border-amber-500/30 bg-amber-500/10 text-amber-300",
                      icon: AlertTriangle,
                    }
                  : {
                      label: "Marcada p/ revisão",
                      className: "border-sky-500/30 bg-sky-500/10 text-sky-300",
                      icon: BookmarkCheck,
                    };
              const OriginIcon = originBadge.icon;

              return (
                <article
                  key={item.id}
                  className="group relative flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-5 transition-colors hover:border-indigo-500/50 hover:bg-zinc-900/90"
                >
                  <Link
                    href={`/questoes/${item.id}`}
                    prefetch={false}
                    aria-label={`Abrir overview de ${item.title}`}
                    className="absolute inset-0 z-10 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  />

                  <div className="space-y-3">
                    {/* Top metadata row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <PlatformBadge platform={item.platform} />
                        <DifficultyBadge difficulty={item.perceivedDifficulty} />
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
                            originBadge.className
                          )}
                        >
                          <OriginIcon className="h-3 w-3" aria-hidden="true" />
                          <span>{originBadge.label}</span>
                        </span>
                        <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-xs text-zinc-400">
                          {item.attemptCount}{" "}
                          {item.attemptCount === 1 ? "tentativa" : "tentativas"}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        <MemberAvatar member={item.user} size="sm" />
                        <span className="font-medium text-zinc-200">
                          {item.user.name}
                        </span>
                        {isOwner ? (
                          <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                            Você
                          </span>
                        ) : null}
                        <span className="text-zinc-600">·</span>
                        <span>{formatRelativeDate(item.createdAt)}</span>
                      </div>
                    </div>

                    {/* Title + Link */}
                    <div className="flex items-center gap-1.5">
                      <span className="min-w-0 text-base font-semibold text-zinc-100 transition-colors group-hover:text-indigo-300">
                        {item.title}
                      </span>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Abrir enunciado na plataforma"
                        aria-label={`Abrir enunciado de ${item.title}`}
                        className="relative z-20 inline-flex shrink-0 items-center rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-indigo-400"
                      >
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                    </div>

                    {/* Topics */}
                    {item.topics.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {item.topics.map((topic) => (
                          <TopicBadge key={topic.id} topic={topic} />
                        ))}
                      </div>
                    ) : null}

                    {/* Previous notes */}
                    {!item.solved && (item.hideTopicsUntilSolved || item.hideDifficultyUntilSolved) ? (
                      <RevealProblemDetails key={item.id} kind="log" id={item.id} />
                    ) : null}
                    {item.notes ? (
                      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-300">
                        <span className="mr-1.5 font-semibold text-zinc-400">
                          Anotações anteriores:
                        </span>
                        <span className="whitespace-pre-wrap">{item.notes}</span>
                      </div>
                    ) : null}

                    {(item.solved && item.solutionUrl) ||
                    item.hasSolutionCode ? (
                      <div className="relative z-20 w-fit">
                        <SolutionLinks
                          problemLogId={item.id}
                          title={item.title}
                          problemUrl={item.url}
                          platform={item.platform}
                          author={item.user}
                          solved={item.solved}
                          solutionUrl={item.solved ? item.solutionUrl : null}
                          hasSolutionCode={item.hasSolutionCode}
                        />
                      </div>
                    ) : null}
                  </div>

                  {/* Action footer */}
                  {isOwner ? (
                    <div className="relative z-20 flex items-center justify-end border-t border-zinc-800/70 pt-3">
                      <button
                        type="button"
                        onClick={() => setResolvingProblem(item)}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Concluir Revisão (Consegui Fazer!)</span>
                      </button>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 ? (
            <nav
              aria-label="Paginação da lista de revisão"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-4 py-3 text-xs text-zinc-300"
            >
              <span className="text-zinc-400">
                Página{" "}
                <strong className="font-mono font-semibold text-zinc-100">
                  {currentPage}
                </strong>{" "}
                de{" "}
                <strong className="font-mono font-semibold text-zinc-100">
                  {totalPages}
                </strong>
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage <= 1 || isNavigating}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage >= totalPages || isNavigating}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>Próxima</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </nav>
          ) : null}
        </>
      )}

      {/* Resolve Review Modal */}
      {resolvingProblem ? (
        <ResolveReviewModal
          problem={resolvingProblem}
          onClose={() => setResolvingProblem(null)}
          onResolved={() => {
            setResolvingProblem(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ResolveReviewModal({
  problem,
  onClose,
  onResolved,
}: {
  problem: ReviewProblemItem;
  onClose: () => void;
  onResolved: () => void;
}) {
  const [perceivedDifficulty, setPerceivedDifficulty] = useState<Difficulty | null>(
    problem.perceivedDifficulty
  );
  const [attemptCount, setAttemptCount] = useState<number>(
    Math.max(1, problem.attemptCount + 1)
  );
  const [notes, setNotes] = useState(problem.notes ?? "");
  const [solutionUrl, setSolutionUrl] = useState(problem.solutionUrl ?? "");
  const [solutionCode, setSolutionCode] = useState("");
  const [solutionMode, setSolutionMode] = useState<SolutionAttachMode>(() => {
    if (problem.hasSolutionCode) return "code";
    if (problem.solutionUrl) return "link";
    return parseCodeforcesRef(problem.url) ? "link" : "code";
  });
  const [dismissedAutoLink, setDismissedAutoLink] = useState(false);
  const [isLoadingSolutionCode, setIsLoadingSolutionCode] = useState(
    Boolean(problem.hasSolutionCode)
  );
  const [solutionCodeLoaded, setSolutionCodeLoaded] = useState(
    !problem.hasSolutionCode
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onClose]);

  useEffect(() => {
    if (!problem.hasSolutionCode) return;

    let cancelled = false;
    void getProblemSolutionCodeAction(problem.id)
      .then((res) => {
        if (cancelled) return;
        setSolutionCode(res.solutionCode ?? "");
        setSolutionCodeLoaded(true);
        setIsLoadingSolutionCode(false);
      })
      .catch(() => {
        if (cancelled) return;
        setIsLoadingSolutionCode(false);
      });

    return () => {
      cancelled = true;
    };
  }, [problem.id, problem.hasSolutionCode]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const result = await resolveReviewProblemAction(problem.id, {
        perceivedDifficulty,
        notes,
        attemptCount: Math.max(1, Math.floor(attemptCount || 1)),
        solutionMode,
        allowAutoSolutionLink: !dismissedAutoLink,
        solutionUrl: solutionMode === "link" ? solutionUrl || null : null,
        solutionCode:
          solutionMode === "code"
            ? solutionCodeLoaded
              ? solutionCode
              : undefined
            : null,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      onResolved();
    } catch {
      setError("Não foi possível concluir a revisão. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resolve-review-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="min-w-0 pr-3">
            <h2
              id="resolve-review-title"
              className="text-base font-semibold text-zinc-100"
            >
              Concluir Revisão
            </h2>
            <p className="truncate text-xs text-zinc-400">{problem.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {error ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300"
              >
                {error}
              </div>
            ) : null}

            <div className="space-y-2">
              <span className="block text-sm font-medium text-zinc-200">
                Dificuldade final percebida
              </span>
              <div
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                role="radiogroup"
                aria-label="Dificuldade final percebida"
              >
                <button type="button" role="radio" aria-checked={perceivedDifficulty === null}
                  onClick={() => setPerceivedDifficulty(null)}
                  className={cn("rounded-lg border px-3 py-2 text-xs", perceivedDifficulty === null ? "border-indigo-500 text-indigo-300" : "border-zinc-800 text-zinc-400")}>
                  Nenhuma
                </button>
                {DIFFICULTY_OPTIONS.map((diff) => {
                  const meta = DIFFICULTY_META[diff];
                  const active = perceivedDifficulty === diff;
                  return (
                    <button
                      key={diff}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPerceivedDifficulty(diff)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                        active
                          ? cn(meta.className, "ring-1 ring-current/40")
                          : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      )}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="review-attempt-count"
                className="block text-sm font-medium text-zinc-200"
              >
                Número de tentativas
              </label>
              <div className="flex w-40 items-center rounded-lg border border-zinc-800 bg-zinc-950 p-1">
                <button
                  type="button"
                  onClick={() => setAttemptCount((prev) => Math.max(1, prev - 1))}
                  disabled={attemptCount <= 1 || isSubmitting}
                  aria-label="Diminuir número de tentativas"
                  className="inline-flex h-7 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  id="review-attempt-count"
                  type="number"
                  min={1}
                  max={999}
                  value={attemptCount}
                  onChange={(e) => {
                    const val = Number.parseInt(e.target.value, 10);
                    setAttemptCount(Number.isFinite(val) && val >= 1 ? val : 1);
                  }}
                  className="w-full bg-transparent text-center font-mono text-sm font-semibold text-zinc-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setAttemptCount((prev) => Math.min(999, prev + 1))
                  }
                  disabled={isSubmitting}
                  aria-label="Aumentar número de tentativas"
                  className="inline-flex h-7 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="review-lesson-notes"
                className="block text-sm font-medium text-zinc-200"
              >
                O que você aprendeu / observações finais
              </label>
              <textarea
                id="review-lesson-notes"
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Registre o insight principal, erro que evitou ou complexidade final..."
                className="w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>

            <SolutionFieldsInput
              mode={solutionMode}
              onModeChange={setSolutionMode}
              problemUrl={problem.url}
              solutionUrl={solutionUrl}
              onSolutionUrlChange={setSolutionUrl}
              dismissedAutoLink={dismissedAutoLink}
              onDismissAutoLinkChange={setDismissedAutoLink}
              solutionCode={solutionCode}
              onSolutionCodeChange={setSolutionCode}
              disabled={isSubmitting}
              isLoadingCode={isLoadingSolutionCode}
              codeInputId="review-solution-code"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-zinc-800 bg-zinc-900/95 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Concluindo...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Confirmar Resolução</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
