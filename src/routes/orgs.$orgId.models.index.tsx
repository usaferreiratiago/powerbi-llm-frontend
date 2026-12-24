
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import {
  EmptyState,
  ErrorBox,
  PageHeader,
} from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

import i18n from "@/i18n";
import {
  api,
  can,
  qk,
  type ModelStatus,
  type SourceType,
} from "@/lib/api";
import { useOrgRole } from "@/lib/use-org";

/* -------------------------------------------------------------------------- */
/* Route                                                                      */
/* -------------------------------------------------------------------------- */

export const Route = createFileRoute("/orgs/$orgId/models/")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { page?: number } => {
    const page = Number(search["page"]);

    return page > 1 ? { page: Math.floor(page) } : {};
  },
  component: ModelsRouteComponent,
});

/* -------------------------------------------------------------------------- */
/* Production API Base Resolution                                             */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL =
  "https://powerbi-llm.vercel.app/api/v1";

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
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const SOURCE_LABEL: Record<SourceType, string> = {
  POWER_BI: "Power BI",
  BIGQUERY: "BigQuery",
  OTHER: "Other",
};

const LIMIT = 12;

const STATUS_TRANSLATION_KEYS: Record<ModelStatus, string> = {
  Draft: "pipeline.draft",
  Enriched: "pipeline.enriched",
  Approved: "pipeline.approved",
  Archived: "pipeline.archived",
};

const STATUS_STYLES: Record<ModelStatus, string> = {
  Draft:
    "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  Enriched:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
  Approved:
    "border-green-200 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300",
  Archived:
    "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-300",
};

/* -------------------------------------------------------------------------- */
/* Status Normalization                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Converts API and database status representations into the frontend
 * ModelStatus values used by translations and styling.
 */
function normalizeModelStatus(raw: unknown): ModelStatus {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  switch (normalized) {
    case "draft":
      return "Draft";

    case "enriched":
    case "reviewed":
    case "in_review":
    case "inreview":
      return "Enriched";

    case "approved":
    case "published":
    case "verified":
      return "Approved";

    case "archived":
    case "deprecated":
    case "inactive":
      return "Archived";

    default:
      return "Draft";
  }
}

/* -------------------------------------------------------------------------- */
/* Translated Status Badge                                                   */
/* -------------------------------------------------------------------------- */

function TranslatedStatusBadge({
  status,
}: {
  status: unknown;
}) {
  const { t } = useTranslation();

  const normalizedStatus = normalizeModelStatus(status);

  const translationKey =
    STATUS_TRANSLATION_KEYS[normalizedStatus];

  const label = t(translationKey, {
    defaultValue: normalizedStatus,
  });

  return (
    <span
      role="status"
      className={[
        "inline-flex shrink-0 items-center justify-center",
        "rounded-full border px-3 py-1",
        "text-xs font-semibold leading-4 whitespace-nowrap",
        STATUS_STYLES[normalizedStatus],
      ].join(" ")}
    >
      {label}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Route Components                                                           */
/* -------------------------------------------------------------------------- */

function ModelsRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(
          `${t("Language set to")} ${t(option.label)}`,
        );
      }}
    >
      <Models />
    </LanguageCookieProvider>
  );
}

/* -------------------------------------------------------------------------- */
/* Models                                                                     */
/* -------------------------------------------------------------------------- */

function Models() {
  const { t } = useTranslation();

  const { orgId } = Route.useParams();
  const { page = 1 } = Route.useSearch();

  const role = useOrgRole(orgId);

  const query = useQuery({
    queryKey: qk.models(orgId, page),
    queryFn: () => api.models(orgId, page, LIMIT),
    staleTime: 30_000,
    retry: 1,
  });

  const pages = query.data
    ? Math.max(1, Math.ceil(query.data.total / LIMIT))
    : 1;

  const activeLang = i18n.language || "en";

  return (
    <div
      data-lang={activeLang}
      data-api-base={API_BASE_URL}
    >
      <PageHeader
        title={t("Semantic models")}
        description={t(
          "Power BI and warehouse models whose measures you govern.",
        )}
        actions={
          can(role, "EDITOR") && <NewModel orgId={orgId} />
        }
      />

      {query.error && (
        <ErrorBox error={query.error} />
      )}

      {query.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <Skeleton
              key={index}
              className="h-40"
            />
          ))}
        </div>
      )}

      {query.data && query.data.items.length === 0 && (
        <EmptyState
          title={t("No semantic models")}
          text={t(
            "Add a model, then define and approve its measures.",
          )}
          action={
            can(role, "EDITOR") && <NewModel orgId={orgId} />
          }
        />
      )}
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {query.data?.items.map((model) => (
          <Link
            key={model.id}
            to="/orgs/$orgId/models/$modelId"
            params={{
              orgId,
              modelId: model.id,
            }}
            className={[
              "group flex min-w-0 flex-col",
              "rounded-lg border bg-card p-5",
              "transition-all hover:-translate-y-0.5",
              "hover:border-primary hover:shadow-md",
            ].join(" ")}
          >
            {/* Card header: source information and status */}
            <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="block wrap-break-word font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t(SOURCE_LABEL[model.sourceType])}
                  {" · "}
                  v{model.version}
                </span>
              </div>

              <TranslatedStatusBadge
                status={model.status}
              />
            </div>

            {/* Model information */}
            <h3 className="text-lg font-semibold group-hover:underline">
              {model.name}
            </h3>

            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
              {model.description || t("No description")}
            </p>
          </Link>
        ))}
      </div>

      {pages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-3 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            asChild={page > 1}
          >
            {page > 1 ? (
              <Link
                to="."
                search={{ page: page - 1 }}
              >
                {t("Previous")}
              </Link>
            ) : (
              <span>{t("Previous")}</span>
            )}
          </Button>

          <span className="text-muted-foreground">
            {t("Page")} {page} {t("of")} {pages}
          </span>

          <Button
            variant="outline"
            size="sm"
            disabled={page >= pages}
            asChild={page < pages}
          >
            {page < pages ? (
              <Link
                to="."
                search={{ page: page + 1 }}
              >
                {t("Next")}
              </Link>
            ) : (
              <span>{t("Next")}</span>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* New Model Dialog                                                           */
/* -------------------------------------------------------------------------- */

function NewModel({
  orgId,
}: {
  orgId: string;
}) {
  const { t } = useTranslation();

  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<SourceType>("POWER_BI");

  const queryClient = useQueryClient();

  const create = useMutation({
    mutationFn: (
      body: Parameters<typeof api.createModel>[1],
    ) => api.createModel(orgId, body),

    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: qk.modelsAll(orgId),
      });

      toast.success(t("Model created"));
      setOpen(false);
    },

    onError: (error) => {
      toast.error(error.message);
    },
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);

    const name = String(
      formData.get("name") ?? "",
    ).trim();

    const description = String(
      formData.get("description") ?? "",
    ).trim();

    if (!name) {
      return;
    }

    create.mutate({
      name,
      sourceType: source,
      ...(description ? { description } : {}),
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus />
          {t("New model")}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("New semantic model")}
          </DialogTitle>
        </DialogHeader>

        <form
          onSubmit={submit}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="m-name">
              {t("Name")}
            </Label>

            <Input
              id="m-name"
              name="name"
              required
              minLength={2}
              maxLength={120}
            />
          </div>

          <div className="space-y-1.5">
            <Label>
              {t("Source")}
            </Label>

            <Select
              value={source}
              onValueChange={(value) =>
                setSource(value as SourceType)
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>

              <SelectContent>
                {(Object.keys(SOURCE_LABEL) as SourceType[]).map(
                  (sourceType) => (
                    <SelectItem
                      key={sourceType}
                      value={sourceType}
                    >
                      {t(SOURCE_LABEL[sourceType])}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="m-desc">
              {t("Description")}
            </Label>

            <Textarea
              id="m-desc"
              name="description"
              maxLength={2000}
            />
          </div>

          <DialogFooter>
            <Button
              type="submit"
              disabled={create.isPending}
            >
              {t("Create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
