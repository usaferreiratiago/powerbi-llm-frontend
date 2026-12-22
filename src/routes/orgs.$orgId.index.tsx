
// src/routes/orgs.$orgId.index.tsx

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  CheckCircle2,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import {
  EmptyState,
  ErrorBox,
  PageHeader,
} from "@/components/app/bits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import i18n from "@/i18n";
import { api, qk, session, type ModelStatus } from "@/lib/api";

export const Route = createFileRoute("/orgs/$orgId/")({
  component: OverviewRouteComponent,
});

const PRODUCTION_API_BASE_URL =
  "https://powerbi-llm.vercel.app/api/v1";

const MAX_PAGE_LIMIT = 100;

function resolveProductionApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim();

  const sessionUrl = session.getApiUrl()?.trim();

  const raw =
    envBase ||
    sessionUrl ||
    (import.meta.env.PROD
      ? PRODUCTION_API_BASE_URL
      : "http://localhost:3000/api/v1");

  const trimmed = raw.replace(/\/+$/, "");

  if (/\/api\/v\d+$/i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.endsWith("/api")) {
    return `${trimmed}/v1`;
  }

  return `${trimmed}/api/v1`;
}

export const API_BASE_URL = resolveProductionApiBaseUrl();

const PIPELINE_STATUSES: ModelStatus[] = [
  "Draft",
  "Enriched",
  "Approved",
  "Archived",
];

type NormalizedModelItem = {
  id: string;
  name: string;
  version: string | number;
  status: ModelStatus;
  updatedAt: string;
};

function normalizeModelStatus(raw: unknown): ModelStatus {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();

  switch (normalized) {
    case "approved":
    case "published":
    case "verified":
      return "Approved";

    case "enriched":
    case "reviewed":
    case "in_review":
    case "in-review":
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

// Translated status badge.
// Internal status values remain unchanged.
function TranslatedStatusBadge({
  status,
}: {
  status: ModelStatus;
}) {
  const { t } = useTranslation();

  const statusStyles: Record<ModelStatus, string> = {
    Draft: "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
    Enriched:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
    Approved:
      "border-green-200 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300",
    Archived:
      "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-300",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusStyles[status]}`}
    >
      {t(`pipeline.status.${status}`)}
    </span>
  );
}

function extractModelsPage(data: unknown): {
  items: NormalizedModelItem[];
  total: number;
  totalPages: number;
  statusCounts?: Partial<Record<ModelStatus, number>>;
} {
  if (!data || typeof data !== "object") {
    return { items: [], total: 0, totalPages: 1 };
  }

  const record = data as Record<string, unknown>;

  const rawItems = Array.isArray(record.items)
    ? record.items
    : Array.isArray(record.models)
      ? record.models
      : Array.isArray(record.data)
        ? record.data
        : [];

  const items: NormalizedModelItem[] = rawItems
    .filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry && typeof entry === "object"),
    )
    .map((entry) => ({
      id: String(entry.id ?? ""),
      name: String(entry.name ?? "Semantic Model"),
      version:
        typeof entry.version === "string" ||
        typeof entry.version === "number"
          ? entry.version
          : "1.0",
      status: normalizeModelStatus(
        entry.status ??
          entry.state ??
          entry.approvalStatus ??
          entry.stage,
      ),
      updatedAt: String(
        entry.updatedAt ??
          entry.updated_at ??
          entry.createdAt ??
          new Date().toISOString(),
      ),
    }));

  const rawCounts =
    (record.countsByStatus as Record<string, unknown> | undefined) ??
    (record.statusCounts as Record<string, unknown> | undefined) ??
    (record.summary as Record<string, unknown> | undefined);

  let statusCounts:
    | Partial<Record<ModelStatus, number>>
    | undefined;

  if (rawCounts && typeof rawCounts === "object") {
    statusCounts = {};

    for (const [key, value] of Object.entries(rawCounts)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        const status = normalizeModelStatus(key);
        statusCounts[status] = (statusCounts[status] ?? 0) + value;
      }
    }
  }

  const total =
    typeof record.total === "number" &&
    Number.isFinite(record.total)
      ? record.total
      : items.length;

  const limit =
    typeof record.limit === "number" && record.limit > 0
      ? record.limit
      : MAX_PAGE_LIMIT;

  const totalPages =
    typeof record.totalPages === "number" &&
    record.totalPages >= 1
      ? record.totalPages
      : Math.max(1, Math.ceil(total / limit));

  return {
    items,
    total,
    totalPages,
    ...(statusCounts ? { statusCounts } : {}),
  };
}

async function fetchAllOrganizationModels(orgId: string) {
  const firstPageRaw = await api.models(
    orgId,
    1,
    MAX_PAGE_LIMIT,
  );

  const firstPage = extractModelsPage(firstPageRaw);

  const allItems: NormalizedModelItem[] = [
    ...firstPage.items,
  ];

  const seenIds = new Set(
    firstPage.items.map((item) => item.id).filter(Boolean),
  );

  const pagesToFetch = Math.min(firstPage.totalPages, 20);

  for (let page = 2; page <= pagesToFetch; page += 1) {
    const pageRaw = await api.models(
      orgId,
      page,
      MAX_PAGE_LIMIT,
    );

    const parsedPage = extractModelsPage(pageRaw);

    if (parsedPage.items.length === 0) {
      break;
    }

    for (const item of parsedPage.items) {
      if (!item.id || !seenIds.has(item.id)) {
        if (item.id) {
          seenIds.add(item.id);
        }

        allItems.push(item);
      }
    }
  }

  return {
    items: allItems,
    total: Math.max(firstPage.total, allItems.length),
    ...(firstPage.statusCounts
      ? { statusCounts: firstPage.statusCounts }
      : {}),
  };
}

function OverviewRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(
          `${t("Language set to")} ${t(option.label)}`,
        );
      }}
    >
      <Overview />
    </LanguageCookieProvider>
  );
}

function Overview() {
  const { t } = useTranslation();
  const { orgId } = Route.useParams();

  const org = useQuery({
    queryKey: qk.org(orgId),
    queryFn: () => api.org(orgId),
    staleTime: 30_000,
    retry: 1,
  });

  const models = useQuery({
    queryKey: [
      ...qk.models(orgId, 1),
      "overview-all-pages",
    ],
    queryFn: () => fetchAllOrganizationModels(orgId),
    staleTime: 30_000,
    retry: 1,
  });

  const glossary = useQuery({
    queryKey: qk.glossary(orgId),
    queryFn: () => api.glossary(orgId),
    staleTime: 30_000,
    retry: 1,
  });

  const members = useQuery({
    queryKey: qk.members(orgId),
    queryFn: () => api.members(orgId),
    staleTime: 30_000,
    retry: 1,
  });

  const items = models.data?.items ?? [];

  const byStatus = items.reduce<Record<ModelStatus, number>>(
    (acc, model) => {
      acc[model.status] = (acc[model.status] ?? 0) + 1;
      return acc;
    },
    {
      Draft: 0,
      Enriched: 0,
      Approved: 0,
      Archived: 0,
    },
  );

  if (models.data?.statusCounts && items.length === 0) {
    for (const status of PIPELINE_STATUSES) {
      const apiCount = models.data.statusCounts[status];

      if (typeof apiCount === "number") {
        byStatus[status] = apiCount;
      }
    }
  }

  const totalModelsCount = models.data
    ? models.data.total
    : undefined;

  const approvedModelsCount = models.data
    ? byStatus.Approved
    : undefined;

  const stats = [
    {
      label: "Semantic models",
      value: totalModelsCount,
      icon: Boxes,
    },
    {
      label: "Approved models",
      value: approvedModelsCount,
      icon: CheckCircle2,
    },
    {
      label: "Glossary terms",
      value: glossary.data?.length,
      icon: BookOpen,
    },
    {
      label: "Members",
      value: members.data?.length,
      icon: Users,
    },
  ];

  const activeLang = i18n.language || "en";

  const primaryError =
    models.error ??
    org.error ??
    glossary.error ??
    members.error;

  return (
    <div data-lang={activeLang} data-api-base={API_BASE_URL}>
      <PageHeader
        title={org.data?.name ?? t("Overview")}
        description={t("Governance health at a glance.")}
      />

      {primaryError && (
        <div className="mb-6">
          <ErrorBox error={primaryError} />
        </div>
      )}
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardContent className="p-5">
              <s.icon className="mb-4 size-5 text-muted-foreground" />

              {s.value === undefined ? (
                <Skeleton className="h-9 w-12" />
              ) : (
                <div
                  className="text-4xl font-semibold"
                  style={{
                    fontFamily: "var(--font-display)",
                  }}
                >
                  {s.value}
                </div>
              )}

              <div className="mt-1 text-sm text-muted-foreground">
                {t(s.label)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t("Recent models")}</CardTitle>

            <Link
              to="/orgs/$orgId/models"
              params={{ orgId }}
              className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              {t("All")}
              <ArrowRight className="size-3" />
            </Link>
          </CardHeader>

          <CardContent>
            {models.isLoading ? (
              <Skeleton className="h-32" />
            ) : items.length === 0 ? (
              <EmptyState
                title={t("No models yet")}
                text={t(
                  "Register your first Power BI semantic model to start curating measures.",
                )}
              />
            ) : (
              <ul className="divide-y">
                {items.slice(0, 6).map((m) => (
                  <li key={m.id}>
                    <Link
                      to="/orgs/$orgId/models/$modelId"
                      params={{
                        orgId,
                        modelId: m.id,
                      }}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 hover:bg-muted/50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {m.name}
                        </span>

                        <span className="text-xs text-muted-foreground">
                          v{m.version} · {t("updated")}{" "}
                          {formatDistanceToNow(
                            new Date(m.updatedAt),
                            {
                              addSuffix: true,
                            },
                          )}
                        </span>
                      </span>

                      <TranslatedStatusBadge status={m.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("Pipeline")}</CardTitle>
          </CardHeader>

          <CardContent className="space-y-4">
            {PIPELINE_STATUSES.map((status) => {
              const count = byStatus[status] ?? 0;

              const denominator = Math.max(
                items.length,
                totalModelsCount ?? 0,
                0,
              );

              const percentage = denominator
                ? (count / denominator) * 100
                : 0;

              return (
                <div key={status}>
                  <div className="mb-1 flex justify-between text-sm">
                    <TranslatedStatusBadge status={status} />

                    <span className="font-mono">
                      {count}
                    </span>
                  </div>

                  <div className="h-1.5 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${percentage}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
