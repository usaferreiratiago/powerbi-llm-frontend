// src/routes/orgs.$orgId.models.index.tsx
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import { EmptyState, ErrorBox, PageHeader, StatusBadge } from "@/components/app/bits";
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
import { api, can, qk, type SourceType } from "@/lib/api";
import { useOrgRole } from "@/lib/use-org";

export const Route = createFileRoute("/orgs/$orgId/models/")({
  validateSearch: (s: Record<string, unknown>): { page?: number } => {
    const p = Number(s["page"]);
    return p > 1 ? { page: Math.floor(p) } : {};
  },
  component: ModelsRouteComponent,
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

function ModelsRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(`${t("Language set to")} ${t(option.label)}`);
      }}
    >
      <Models />
    </LanguageCookieProvider>
  );
}
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
function Models() {
  const { t } = useTranslation();
  const { orgId } = Route.useParams();
  const { page = 1 } = Route.useSearch();
  const role = useOrgRole(orgId);
  const q = useQuery({
    queryKey: qk.models(orgId, page),
    queryFn: () => api.models(orgId, page, LIMIT),
    staleTime: 30_000,
    retry: 1,
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / LIMIT)) : 1;
  const activeLang = i18n.language || "en";

  return (
    <div data-lang={activeLang} data-api-base={API_BASE_URL}>
      <PageHeader
        title={t("Semantic models")}
        description={t("Power BI and warehouse models whose measures you govern.")}
        actions={can(role, "EDITOR") && <NewModel orgId={orgId} />}
      />
      {q.error && <ErrorBox error={q.error} />}
      {q.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      )}
      {q.data && q.data.items.length === 0 && (
        <EmptyState
          title={t("No semantic models")}
          text={t("Add a model, then define and approve its measures.")}
          action={can(role, "EDITOR") && <NewModel orgId={orgId} />}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.data?.items.map((m) => (
          <Link
            key={m.id}
            to="/orgs/$orgId/models/$modelId"
            params={{ orgId, modelId: m.id }}
            className="group flex flex-col rounded-lg border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {t(SOURCE_LABEL[m.sourceType])} · v{m.version}
              </span>
              <StatusBadge status={m.status} />
            </div>
            <h3 className="text-lg font-semibold group-hover:underline">{m.name}</h3>
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
              {m.description || t("No description")}
            </p>
          </Link>
        ))}
      </div>
      {pages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-3 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} asChild={page > 1}>
            {page > 1 ? (
              <Link to="." search={{ page: page - 1 }}>
                {t("Previous")}
              </Link>
            ) : (
              <span>{t("Previous")}</span>
            )}
          </Button>
          <span className="text-muted-foreground">
            {t("Page")} {page} {t("of")} {pages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= pages} asChild={page < pages}>
            {page < pages ? (
              <Link to="." search={{ page: page + 1 }}>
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

function NewModel({ orgId }: { orgId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<SourceType>("POWER_BI");
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: (b: Parameters<typeof api.createModel>[1]) => api.createModel(orgId, b),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.modelsAll(orgId) });
      toast.success(t("Model created"));
      setOpen(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    const description = String(f.get("description") ?? "").trim();
    if (!name) return;
    create.mutate({
      name,
      sourceType: source,
      ...(description ? { description } : {}),
    });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          {t("New model")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("New semantic model")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="m-name">{t("Name")}</Label>
            <Input id="m-name" name="name" required minLength={2} maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label>{t("Source")}</Label>
            <Select value={source} onValueChange={(v) => setSource(v as SourceType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SOURCE_LABEL) as SourceType[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(SOURCE_LABEL[s])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-desc">{t("Description")}</Label>
            <Textarea id="m-desc" name="description" maxLength={2000} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {t("Create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
