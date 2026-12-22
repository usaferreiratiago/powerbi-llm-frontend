// src/routes/orgs.$orgId.index.tsx
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ArrowRight, BookOpen, Boxes, CheckCircle2, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import { EmptyState, ErrorBox, PageHeader, StatusBadge } from "@/components/app/bits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import i18n from "@/i18n";
import { api, qk, type ModelStatus } from "@/lib/api";

export const Route = createFileRoute("/orgs/$orgId/")({
  component: OverviewRouteComponent,
});

const PRODUCTION_API_BASE_URL = "https://powerbi-llm.vercel.app/api/v1";

function resolveProductionApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim();

  const raw =
    envBase ||
    (import.meta.env.PROD
      ? PRODUCTION_API_BASE_URL
      : "http://localhost:3000/api/v1");
  const trimmed = raw.replace(/\/+$/, "");

  if (/\/api\/v\d+$/i.test(trimmed)) {
    return trimmed;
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

function OverviewRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(`${t("Language set to")} ${t(option.label)}`);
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
    queryKey: qk.models(orgId, 1),
    queryFn: () => api.models(orgId, 1, 100),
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
  const byStatus = items.reduce<Record<string, number>>(
    (acc, model) => ({ ...acc, [model.status]: (acc[model.status] ?? 0) + 1 }),
    {},
  );

  const stats = [
    { label: "Semantic models", value: models.data?.total, icon: Boxes },
    {
      label: "Approved models",
      value: models.data ? (byStatus["Approved"] ?? 0) : undefined,
      icon: CheckCircle2,
    },
    { label: "Glossary terms", value: glossary.data?.length, icon: BookOpen },
    { label: "Members", value: members.data?.length, icon: Users },
  ];

  const activeLang = i18n.language || "en";
  const primaryError =
    models.error ?? org.error ?? glossary.error ?? members.error;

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
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {s.value}
                </div>
              )}
              <div className="mt-1 text-sm text-muted-foreground">{t(s.label)}</div>
            </CardContent>
          </Card>
        ))}
      </div>
      {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      <div className="mt-8 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t("Recent models")}</CardTitle>
            <Link
              to="/orgs/$orgId/models"
              params={{ orgId }}
              className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              {t("All")} <ArrowRight className="size-3" />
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
                      params={{ orgId, modelId: m.id }}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 hover:bg-muted/50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{m.name}</span>
                        <span className="text-xs text-muted-foreground">
                          v{m.version} · {t("updated")}{" "}
                          {formatDistanceToNow(new Date(m.updatedAt), {
                            addSuffix: true,
                          })}
                        </span>
                      </span>
                      <StatusBadge status={m.status} />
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
            {PIPELINE_STATUSES.map((s) => {
              const n = byStatus[s] ?? 0;
              const pct = items.length ? (n / items.length) * 100 : 0;
              return (
                <div key={s}>
                  <div className="mb-1 flex justify-between text-sm">
                    <StatusBadge status={s} />
                    <span className="font-mono">{n}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${pct}%` }}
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
