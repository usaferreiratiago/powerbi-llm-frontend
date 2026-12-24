
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  ShieldOff,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import {
  ConfirmDelete,
  EmptyState,
  ErrorBox,
  Synonyms,
} from "@/components/app/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

import i18n from "@/i18n";
import {
  api,
  can,
  qk,
  splitSynonyms,
  type Measure,
  type MeasureInput,
  type ModelStatus,
} from "@/lib/api";
import { useOrgRole } from "@/lib/use-org";

export const Route = createFileRoute("/orgs/$orgId/models/$modelId")({
  component: ModelDetailRouteComponent,
});

/* -------------------------------------------------------------------------- */
/* Production API Base Resolution                                             */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL = "https://powerbi-llm.vercel.app/api/v1";

function resolveApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim();

  const raw =
    envBase ||
    (import.meta.env.PROD
      ? PRODUCTION_API_BASE_URL
      : "http://localhost:3000/api/v1");

  const trimmed = raw.replace(/\/+$/, "");

  if (/\/api\/v\d+$/i.test(trimmed)) {
    return trimmed;
  }

  if (/\/api$/i.test(trimmed)) {
    return `${trimmed}/v1`;
  }

  return `${trimmed}/api/v1`;
}

export const API_BASE_URL = resolveApiBaseUrl();

/* -------------------------------------------------------------------------- */
/* Model Status Translation                                                   */
/* -------------------------------------------------------------------------- */

const STATUS_TRANSLATION_KEYS: Record<ModelStatus, string> = {
  Draft: "pipeline.draft",
  Enriched: "pipeline.enriched",
  Approved: "pipeline.approved",
  Archived: "pipeline.archived",
};

const STATUS_STYLES: Record<ModelStatus, string> = {
  Draft: "border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-300",
  Enriched: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-300",
  Approved: "border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-300",
  Archived: "border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-300",
};

function normalizeModelStatus(raw: unknown): ModelStatus {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  switch (normalized) {
    case "approved":
    case "published":
    case "verified":
      return "Approved";

    case "enriched":
    case "reviewed":
    case "in_review":
    case "inreview":
      return "Enriched";

    case "archived":
    case "deprecated":
    case "inactive":
      return "Archived";

    case "draft":
    default:
      return "Draft";
  }
}

function TranslatedStatusBadge({ status }: { status: unknown }) {
  const { t } = useTranslation();
  const normalizedStatus = normalizeModelStatus(status);

  return (
    <Badge
      variant="outline"
      className={STATUS_STYLES[normalizedStatus]}
    >
      {t(STATUS_TRANSLATION_KEYS[normalizedStatus], {
        defaultValue: normalizedStatus,
      })}
    </Badge>
  );
}

/* -------------------------------------------------------------------------- */
/* Pagination & Search Helpers                                                */
/* -------------------------------------------------------------------------- */

const DEFAULT_PAGE_SIZE = 10;
const MIN_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 500;
const PAGE_SIZE_PRESETS = [10, 20, 50, 100] as const;

function sanitizePageSize(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(num)) return DEFAULT_PAGE_SIZE;

  const int = Math.floor(num);

  if (int < MIN_PAGE_SIZE) return MIN_PAGE_SIZE;
  if (int > MAX_PAGE_SIZE) return MAX_PAGE_SIZE;

  return int;
}

function getPageNumbers(
  currentPage: number,
  totalPages: number,
): (number | "ellipsis")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: (number | "ellipsis")[] = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) pages.push("ellipsis");

  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }

  if (end < totalPages - 1) pages.push("ellipsis");

  pages.push(totalPages);

  return pages;
}

function matchesQuery(value: unknown, query: string): boolean {
  if (!query) return true;
  if (value == null) return false;

  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value).toLowerCase().includes(query);
  }

  if (Array.isArray(value)) {
    return value.some((item) => matchesQuery(item, query));
  }

  if (typeof value === "object") {
    return Object.values(value).some((v) => matchesQuery(v, query));
  }

  return false;
}

/* -------------------------------------------------------------------------- */
/* Route Component                                                            */
/* -------------------------------------------------------------------------- */

function ModelDetailRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(`${t("Language set to")} ${t(option.label)}`);
      }}
    >
      <ModelDetail />
    </LanguageCookieProvider>
  );
}

/* -------------------------------------------------------------------------- */
/* Model Detail                                                               */
/* -------------------------------------------------------------------------- */

function ModelDetail() {
  const { t } = useTranslation();
  const { orgId, modelId } = Route.useParams();
  const role = useOrgRole(orgId);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const model = useQuery({
    queryKey: qk.model(orgId, modelId),
    queryFn: () => api.model(orgId, modelId),
    staleTime: 30_000,
    retry: 1,
  });

  const measures = useQuery({
    queryKey: qk.measures(orgId, modelId),
    queryFn: () => api.measures(orgId, modelId),
    staleTime: 30_000,
    retry: 1,
  });

  const [editing, setEditing] = useState<Measure | "new" | null>(null);
  const [measureSearch, setMeasureSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [pageSizeInput, setPageSizeInput] = useState<string>(
    String(DEFAULT_PAGE_SIZE),
  );

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.model(orgId, modelId) });
    void qc.invalidateQueries({ queryKey: qk.measures(orgId, modelId) });
  };

  const onErr = (e: Error) => toast.error(e.message);

  const approveModel = useMutation({
    mutationFn: () => api.approveModel(orgId, modelId),
    onSuccess: () => {
      refresh();
      void qc.invalidateQueries({ queryKey: qk.modelsAll(orgId) });
      toast.success(t("Model approved"));
    },
    onError: onErr,
  });

  const deleteModel = useMutation({
    mutationFn: () => api.deleteModel(orgId, modelId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.modelsAll(orgId) });
      void navigate({ to: "/orgs/$orgId/models", params: { orgId } });
      toast.success(t("Model deleted"));
    },
    onError: onErr,
  });

  const approval = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) =>
      api.setMeasureApproval(orgId, modelId, id, on),
    onSuccess: (_d, v) => {
      refresh();
      toast.success(v.on ? t("Measure approved") : t("Approval revoked"));
    },
    onError: onErr,
  });

  const delMeasure = useMutation({
    mutationFn: (id: string) => api.deleteMeasure(orgId, modelId, id),
    onSuccess: () => {
      refresh();
      toast.success(t("Measure deleted"));
    },
    onError: onErr,
  });

  const list = measures.data ?? [];
  const approved = list.filter((m) => m.approved).length;
  const normalizedMeasureSearch = measureSearch.trim().toLowerCase();

  const filteredList = useMemo(() => {
    if (!normalizedMeasureSearch) return list;

    return list.filter(
      (m) =>
        matchesQuery(m.name, normalizedMeasureSearch) ||
        matchesQuery(m.description, normalizedMeasureSearch) ||
        matchesQuery(m.expression, normalizedMeasureSearch) ||
        matchesQuery(m.businessDefinition, normalizedMeasureSearch) ||
        matchesQuery(m.synonyms, normalizedMeasureSearch),
    );
  }, [list, normalizedMeasureSearch]);

  const applyPageSize = (next: number) => {
    const sanitized = sanitizePageSize(next);

    setPageSize(sanitized);
    setPageSizeInput(String(sanitized));
    setPage(1);
  };

  const handlePageSizeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;

    setPageSizeInput(raw);

    if (raw.trim() === "") return;

    const parsed = Number(raw);

    if (Number.isFinite(parsed) && parsed >= MIN_PAGE_SIZE) {
      setPageSize(Math.min(MAX_PAGE_SIZE, Math.floor(parsed)));
      setPage(1);
    }
  };

  const handlePageSizeBlur = () => {
    const trimmed = pageSizeInput.trim();

    if (!trimmed) {
      setPageSizeInput(String(pageSize));
      return;
    }

    const parsed = Number(trimmed);

    if (!Number.isFinite(parsed) || parsed < MIN_PAGE_SIZE) {
      applyPageSize(DEFAULT_PAGE_SIZE);
      return;
    }

    applyPageSize(parsed);
  };

  const effectivePageSize = sanitizePageSize(pageSize);
  const totalPages = Math.max(
    1,
    Math.ceil(filteredList.length / effectivePageSize),
  );
  const currentPage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [normalizedMeasureSearch]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedMeasures = useMemo(() => {
    const start = (currentPage - 1) * effectivePageSize;

    return filteredList.slice(start, start + effectivePageSize);
  }, [filteredList, currentPage, effectivePageSize]);

  const rangeStart =
    filteredList.length === 0
      ? 0
      : (currentPage - 1) * effectivePageSize + 1;

  const rangeEnd = Math.min(
    filteredList.length,
    currentPage * effectivePageSize,
  );

  if (model.error) return <ErrorBox error={model.error} />;

  const activeLang = i18n.language || "en";

  const modelStatus = normalizeModelStatus(model.data?.status);
  const isModelApproved = modelStatus === "Approved";

  return (
    <div data-lang={activeLang} data-api-base={API_BASE_URL}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/orgs/$orgId/models"
          params={{ orgId }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t("Models")}
        </Link>
      </div>

      <div className="mb-8 grid gap-4 sm:flex sm:items-start sm:justify-between">
        <div className="min-w-0">
          {model.data ? (
            <>
              <div className="mb-2 flex items-center gap-2">
                <TranslatedStatusBadge status={model.data.status} />

                <span className="font-mono text-xs text-muted-foreground">
                  v{model.data.version}
                </span>
              </div>

              <h1 className="text-3xl font-semibold">{model.data.name}</h1>

              <p className="mt-1 text-muted-foreground">
                {model.data.description || t("No description")}
              </p>
            </>
          ) : (
            <Skeleton className="h-20 w-80" />
          )}
        </div>

        {can(role, "ADMIN") && (
          <div className="flex shrink-0 gap-2">
            {!isModelApproved && (
              <Button
                variant="outline"
                onClick={() => approveModel.mutate()}
                disabled={approveModel.isPending}
              >
                <ShieldCheck />
                {t("Approve model")}
              </Button>
            )}

            <ConfirmDelete
              what={t("this model and all its measures")}
              onConfirm={() => deleteModel.mutate()}
              trigger={
                <Button variant="ghost" className="text-destructive">
                  {t("Delete")}
                </Button>
              }
            />
          </div>
        )}
      </div>

      <Tabs defaultValue="measures">
        <TabsList>
          <TabsTrigger value="measures">
            {t("Measures")}{" "}
            <span className="ml-1.5 font-mono text-xs text-muted-foreground">
              {approved}/{list.length}
            </span>
          </TabsTrigger>

          <TabsTrigger value="llm">{t("LLM context")}</TabsTrigger>
        </TabsList>

        <TabsContent value="measures" className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {t(
                "Editing a measure revokes its approval. Only approved measures reach the LLM.",
              )}
            </p>

            {can(role, "EDITOR") && (
              <Button onClick={() => setEditing("new")}>
                <Plus />
                {t("Add measure")}
              </Button>
            )}
          </div>

          {list.length > 0 && (
            <div className="mb-4 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

                <Input
                  type="search"
                  value={measureSearch}
                  onChange={(e) => setMeasureSearch(e.target.value)}
                  placeholder={t(
                    "Search measures by name, DAX/SQL expression, definition, description, or synonym...",
                  )}
                  aria-label={t("Search measures")}
                  className="pl-9 pr-9"
                />

                {measureSearch && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setMeasureSearch("")}
                    aria-label={t("Clear measure search")}
                    className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-4" />
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                <span>
                  {t("Showing")}{" "}
                  <strong>
                    {rangeStart}–{rangeEnd}
                  </strong>{" "}
                  {t("of")} <strong>{filteredList.length}</strong>{" "}
                  {filteredList.length === 1
                    ? t("measure")
                    : t("measures")}
                  {normalizedMeasureSearch && (
                    <>
                      {" "}
                      ({t("filtered from")} {list.length})
                    </>
                  )}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="model-measures-per-page"
                    className="font-medium"
                  >
                    {t("Per page:")}
                  </label>

                  <Input
                    id="model-measures-per-page"
                    type="number"
                    inputMode="numeric"
                    min={MIN_PAGE_SIZE}
                    max={MAX_PAGE_SIZE}
                    step={1}
                    aria-label={t("Measures per page")}
                    value={pageSizeInput}
                    onChange={handlePageSizeChange}
                    onBlur={handlePageSizeBlur}
                    className="h-8 w-20 font-mono text-xs"
                  />

                  <div
                    className="flex items-center gap-1"
                    aria-label={t("Quick page sizes")}
                  >
                    {PAGE_SIZE_PRESETS.map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant={
                          effectivePageSize === preset ? "default" : "outline"
                        }
                        onClick={() => applyPageSize(preset)}
                        className="h-7 px-2 text-xs"
                      >
                        {preset}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {measures.error && <ErrorBox error={measures.error} />}

          {measures.isLoading && <Skeleton className="h-40" />}

          {measures.data && list.length === 0 && (
            <EmptyState
              title={t("No measures")}
              text={t(
                "Add DAX or SQL measures with a business definition and synonyms.",
              )}
            />
          )}

          {measures.data && list.length > 0 && filteredList.length === 0 && (
            <EmptyState
              title={t("No matching measures")}
              text={t(
                'No measures matched "{{query}}". Try another search term.',
                { query: measureSearch.trim() },
              )}
            />
          )}

          <div className="space-y-3">
            {paginatedMeasures.map((m) => (
              <article
                key={m.id}
                className="rounded-lg border bg-card p-5"
              >
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-lg font-semibold">
                        {m.name}
                      </h3>

                      {m.approved ? (
                        <Badge className="border-0 bg-success text-success-foreground">
                          <Check className="size-3" />
                          {t("Approved")}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-muted-foreground"
                        >
                          {t("Pending review")}
                        </Badge>
                      )}
                    </div>

                    {m.description && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        {m.description}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 gap-1">
                    {can(role, "ADMIN") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={approval.isPending}
                        onClick={() =>
                          approval.mutate({
                            id: m.id,
                            on: !m.approved,
                          })
                        }
                      >
                        {m.approved ? (
                          <>
                            <ShieldOff />
                            {t("Revoke")}
                          </>
                        ) : (
                          <>
                            <ShieldCheck />
                            {t("Approve")}
                          </>
                        )}
                      </Button>
                    )}

                    {can(role, "EDITOR") && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("Edit measure")}
                        onClick={() => setEditing(m)}
                      >
                        <Pencil />
                      </Button>
                    )}

                    {can(role, "ADMIN") && (
                      <ConfirmDelete
                        what={`"${m.name}"`}
                        onConfirm={() => delMeasure.mutate(m.id)}
                      />
                    )}
                  </div>
                </div>

                <pre className="mt-4 overflow-x-auto rounded-md bg-sidebar p-4 font-mono text-xs leading-relaxed text-sidebar-accent-foreground">
                  {m.expression}
                </pre>

                <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
                      {t("Business definition")}
                    </dt>

                    <dd>
                      {m.businessDefinition || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
                      {t("Synonyms")}
                    </dt>

                    <dd>
                      <Synonyms list={m.synonyms} />
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>

          {filteredList.length > 0 && (
            <nav
              aria-label={t("Measures pagination")}
              className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"
            >
              <span>
                {t("Page")} <strong>{currentPage}</strong> {t("of")}{" "}
                <strong>{totalPages}</strong> ({effectivePageSize}{" "}
                {t("per page")})
              </span>

              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage(1)}
                  disabled={currentPage <= 1}
                  aria-label={t("First page")}
                >
                  {t("First")}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  aria-label={t("Previous page")}
                >
                  {t("Previous")}
                </Button>

                {getPageNumbers(currentPage, totalPages).map(
                  (entry, idx) =>
                    entry === "ellipsis" ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-2 py-1 text-muted-foreground"
                      >
                        …
                      </span>
                    ) : (
                      <Button
                        key={entry}
                        type="button"
                        size="sm"
                        variant={
                          entry === currentPage ? "default" : "outline"
                        }
                        onClick={() => setPage(entry)}
                        aria-current={
                          entry === currentPage ? "page" : undefined
                        }
                      >
                        {entry}
                      </Button>
                    ),
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setPage((p) => Math.min(totalPages, p + 1))
                  }
                  disabled={currentPage >= totalPages}
                  aria-label={t("Next page")}
                >
                  {t("Next")}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage(totalPages)}
                  disabled={currentPage >= totalPages}
                  aria-label={t("Last page")}
                >
                  {t("Last")}
                </Button>
              </div>
            </nav>
          )}
        </TabsContent>

        <TabsContent value="llm" className="mt-6">
          <LlmContextPanel orgId={orgId} modelId={modelId} />
        </TabsContent>
      </Tabs>

      {editing && (
        <MeasureDialog
          orgId={orgId}
          modelId={modelId}
          measure={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* LLM Context Panel                                                          */
/* -------------------------------------------------------------------------- */

function LlmContextPanel({
  orgId,
  modelId,
}: {
  orgId: string;
  modelId: string;
}) {
  const { t } = useTranslation();

  const q = useQuery({
    queryKey: qk.llm(orgId, modelId),
    queryFn: () => api.llmContext(orgId, modelId),
    staleTime: 30_000,
    retry: 1,
  });

  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);

  const normalizedSearch = search.trim().toLowerCase();

  const filteredPayload = useMemo(() => {
    if (!q.data) return null;
    if (!normalizedSearch) return q.data;

    return {
      ...q.data,
      measures: q.data.measures.filter((m) =>
        matchesQuery(m, normalizedSearch),
      ),
      glossary: q.data.glossary.filter((g) =>
        matchesQuery(g, normalizedSearch),
      ),
    };
  }, [q.data, normalizedSearch]);

  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data || !filteredPayload) return <Skeleton className="h-64" />;

  const json = JSON.stringify(filteredPayload, null, 2);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t("Failed to copy JSON to clipboard"));
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t(
            "Search LLM context (measures, expressions, glossary terms, definitions, synonyms)...",
          )}
          aria-label={t("Search LLM context")}
          className="pl-9 pr-9"
        />

        {search && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setSearch("")}
            aria-label={t("Clear LLM context search")}
            className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="text-sm text-muted-foreground">
          {filteredPayload.measures.length}
          {normalizedSearch ? `/${q.data.measures.length}` : ""}{" "}
          {t("approved measures and")} {filteredPayload.glossary.length}
          {normalizedSearch ? `/${q.data.glossary.length}` : ""}{" "}
          {t("glossary terms — the exact payload served to your LLM.")}
        </p>

        <Button variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? t("Copied") : t("Copy JSON")}
        </Button>
      </div>

      <pre className="max-h-150 overflow-auto rounded-lg bg-sidebar p-5 font-mono text-xs leading-relaxed text-sidebar-accent-foreground">
        {json}
      </pre>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Measure Dialog                                                             */
/* -------------------------------------------------------------------------- */

function MeasureDialog({
  orgId,
  modelId,
  measure,
  onClose,
}: {
  orgId: string;
  modelId: string;
  measure: Measure | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const save = useMutation({
    mutationFn: (b: MeasureInput) =>
      measure
        ? api.updateMeasure(orgId, modelId, measure.id, b)
        : api.createMeasure(orgId, modelId, b),

    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.model(orgId, modelId) });
      void qc.invalidateQueries({ queryKey: qk.measures(orgId, modelId) });
      void qc.invalidateQueries({ queryKey: qk.llm(orgId, modelId) });

      toast.success(
        measure
          ? measure.approved
            ? t("Saved — approval revoked, needs re-review")
            : t("Measure saved")
          : t("Measure added"),
      );

      onClose();
    },

    onError: (e) => toast.error(e.message),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "").trim();

    save.mutate({
      name: s("name"),
      expression: s("expression"),
      description: s("description"),
      businessDefinition: s("businessDefinition"),
      synonyms: splitSynonyms(s("synonyms")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {measure ? t("Edit measure") : t("Add measure")}
          </DialogTitle>
        </DialogHeader>
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ms-name">{t("Name")}</Label>
            <Input
              id="ms-name"
              name="name"
              required
              maxLength={200}
              defaultValue={measure?.name}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ms-expr">
              {t("Expression (DAX / SQL)")}
            </Label>
            <Textarea
              id="ms-expr"
              name="expression"
              required
              rows={5}
              className="font-mono text-xs"
              defaultValue={measure?.expression}
              placeholder={t("SUM ( Sales[Amount] )")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ms-desc">{t("Description")}</Label>
            <Input
              id="ms-desc"
              name="description"
              maxLength={2000}
              defaultValue={measure?.description ?? ""}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ms-bd">{t("Business definition")}</Label>
            <Textarea
              id="ms-bd"
              name="businessDefinition"
              maxLength={2000}
              defaultValue={measure?.businessDefinition ?? ""}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ms-syn">{t("Synonyms")}</Label>
            <Input
              id="ms-syn"
              name="synonyms"
              defaultValue={measure?.synonyms.join(", ")}
              placeholder={t("revenue, sales, turnover")}
            />
            <p className="text-xs text-muted-foreground">
              {t("Comma-separated")}
            </p>
          </div>

          {measure?.approved && (
            <p className="rounded-md bg-accent p-3 text-sm">
              {t("Saving changes will revoke this measure's approval.")}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>

            <Button type="submit" disabled={save.isPending}>
              {t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
