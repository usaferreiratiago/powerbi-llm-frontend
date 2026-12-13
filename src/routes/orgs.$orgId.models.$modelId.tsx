import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";
import { ArrowLeft, Check, Copy, Pencil, Plus, ShieldCheck, ShieldOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDelete, EmptyState, ErrorBox, StatusBadge, Synonyms } from "@/components/app/bits";
import { api, can, qk, splitSynonyms, type Measure, type MeasureInput } from "@/lib/api";
import { useOrgRole } from "@/lib/use-org";
import { useTranslation } from "react-i18next";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";

export const Route = createFileRoute("/orgs/$orgId/models/$modelId")({
  component: ModelDetail,
});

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

function getPageNumbers(currentPage: number, totalPages: number): (number | "ellipsis")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | "ellipsis")[] = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < totalPages - 1) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}

function ModelDetail() {
  const { orgId, modelId } = Route.useParams();
  const role = useOrgRole(orgId);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const model = useQuery({ queryKey: qk.model(orgId, modelId), queryFn: () => api.model(orgId, modelId) });
  const measures = useQuery({ queryKey: qk.measures(orgId, modelId), queryFn: () => api.measures(orgId, modelId) });
  const [editing, setEditing] = useState<Measure | "new" | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [pageSizeInput, setPageSizeInput] = useState<string>(String(DEFAULT_PAGE_SIZE));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.model(orgId, modelId) });
    qc.invalidateQueries({ queryKey: qk.measures(orgId, modelId) });
  };
  const onErr = (e: Error) => toast.error(e.message);
  const approveModel = useMutation({
    mutationFn: () => api.approveModel(orgId, modelId),
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: qk.modelsAll(orgId) });
      toast.success("Model approved");
    },
    onError: onErr,
  });
  const deleteModel = useMutation({
    mutationFn: () => api.deleteModel(orgId, modelId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.modelsAll(orgId) });
      navigate({ to: "/orgs/$orgId/models", params: { orgId } });
      toast.success("Model deleted");
    },
    onError: onErr,
  });
  const approval = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => api.setMeasureApproval(orgId, modelId, id, on),
    onSuccess: (_d, v) => {
      refresh();
      toast.success(v.on ? "Measure approved" : "Approval revoked");
    },
    onError: onErr,
  });
  const delMeasure = useMutation({
    mutationFn: (id: string) => api.deleteMeasure(orgId, modelId, id),
    onSuccess: () => {
      refresh();
      toast.success("Measure deleted");
    },
    onError: onErr,
  });

  const list = measures.data ?? [];
  const approved = list.filter((m) => m.approved).length;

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
  const totalPages = Math.max(1, Math.ceil(list.length / effectivePageSize));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedMeasures = useMemo(() => {
    const start = (currentPage - 1) * effectivePageSize;
    return list.slice(start, start + effectivePageSize);
  }, [list, currentPage, effectivePageSize]);

  const rangeStart = list.length === 0 ? 0 : (currentPage - 1) * effectivePageSize + 1;
  const rangeEnd = Math.min(list.length, currentPage * effectivePageSize);

  if (model.error) return <ErrorBox error={model.error} />;

  return (
    <>
      <Link to="/orgs/$orgId/models" params={{ orgId }} className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />Models
      </Link>
      <div className="mb-8 grid gap-4 sm:flex sm:items-start sm:justify-between">
        <div className="min-w-0">
          {model.data ? (
            <>
              <div className="mb-2 flex items-center gap-2">
                <StatusBadge status={model.data.status} />
                <span className="font-mono text-xs text-muted-foreground">v{model.data.version}</span>
              </div>
              <h1 className="text-3xl font-semibold">{model.data.name}</h1>
              <p className="mt-1 text-muted-foreground">{model.data.description || "No description"}</p>
            </>
          ) : (
            <Skeleton className="h-20 w-80" />
          )}
        </div>
        {can(role, "ADMIN") && (
          <div className="flex shrink-0 gap-2">
            {model.data?.status !== "APPROVED" && (
              <Button variant="outline" onClick={() => approveModel.mutate()} disabled={approveModel.isPending}>
                <ShieldCheck />Approve model
              </Button>
            )}
            <ConfirmDelete
              what="this model and all its measures"
              onConfirm={() => deleteModel.mutate()}
              trigger={<Button variant="ghost" className="text-destructive">Delete</Button>}
            />
          </div>
        )}
      </div>

      <Tabs defaultValue="measures">
        <TabsList>
          <TabsTrigger value="measures">
            Measures <span className="ml-1.5 font-mono text-xs text-muted-foreground">{approved}/{list.length}</span>
          </TabsTrigger>
          <TabsTrigger value="llm">LLM context</TabsTrigger>
        </TabsList>

        <TabsContent value="measures" className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Editing a measure revokes its approval. Only approved measures reach the LLM.
            </p>
            {can(role, "EDITOR") && (
              <Button onClick={() => setEditing("new")}>
                <Plus />Add measure
              </Button>
            )}
          </div>

          {list.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card/50 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span>
                Showing <strong>{rangeStart}–{rangeEnd}</strong> of <strong>{list.length}</strong>{" "}
                {list.length === 1 ? "measure" : "measures"}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="model-measures-per-page" className="font-medium">
                  Per page:
                </label>
                <Input
                  id="model-measures-per-page"
                  type="number"
                  inputMode="numeric"
                  min={MIN_PAGE_SIZE}
                  max={MAX_PAGE_SIZE}
                  step={1}
                  aria-label="Measures per page"
                  value={pageSizeInput}
                  onChange={handlePageSizeChange}
                  onBlur={handlePageSizeBlur}
                  className="h-8 w-20 font-mono text-xs"
                />
                <div className="flex items-center gap-1" aria-label="Quick page sizes">
                  {PAGE_SIZE_PRESETS.map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant={effectivePageSize === preset ? "default" : "outline"}
                      onClick={() => applyPageSize(preset)}
                      className="h-7 px-2 text-xs"
                    >
                      {preset}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {measures.error && <ErrorBox error={measures.error} />}
          {measures.isLoading && <Skeleton className="h-40" />}
          {measures.data && list.length === 0 && (
            <EmptyState title="No measures" text="Add DAX or SQL measures with a business definition and synonyms." />
          )}

          <div className="space-y-3">
            {paginatedMeasures.map((m) => (
              <article key={m.id} className="rounded-lg border bg-card p-5">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-lg font-semibold">{m.name}</h3>
                      {m.approved ? (
                        <Badge className="border-0 bg-success text-success-foreground">
                          <Check className="size-3" />Approved
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">Pending review</Badge>
                      )}
                    </div>
                    {m.description && <p className="mt-1 text-sm text-muted-foreground">{m.description}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {can(role, "ADMIN") && (
                      <Button variant="ghost" size="sm" onClick={() => approval.mutate({ id: m.id, on: !m.approved })}>
                        {m.approved ? <><ShieldOff />Revoke</> : <><ShieldCheck />Approve</>}
                      </Button>
                    )}
                    {can(role, "EDITOR") && (
                      <Button variant="ghost" size="icon" aria-label="Edit measure" onClick={() => setEditing(m)}>
                        <Pencil />
                      </Button>
                    )}
                    {can(role, "ADMIN") && (
                      <ConfirmDelete what={`"${m.name}"`} onConfirm={() => delMeasure.mutate(m.id)} />
                    )}
                  </div>
                </div>
                <pre className="mt-4 overflow-x-auto rounded-md bg-sidebar p-4 font-mono text-xs leading-relaxed text-sidebar-accent-foreground">
                  {m.expression}
                </pre>
                <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">Business definition</dt>
                    <dd>{m.businessDefinition || <span className="text-muted-foreground">—</span>}</dd>
                  </div>
                  <div>
                    <dt className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">Synonyms</dt>
                    <dd><Synonyms list={m.synonyms} /></dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>

          {list.length > 0 && (
            <nav
              aria-label="Measures pagination"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"
            >
              <span>
                Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong> ({effectivePageSize} per page)
              </span>

              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage(1)}
                  disabled={currentPage <= 1}
                  aria-label="First page"
                >
                  First
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  aria-label="Previous page"
                >
                  Previous
                </Button>
                {getPageNumbers(currentPage, totalPages).map((entry, idx) =>
                  entry === "ellipsis" ? (
                    <span key={`ellipsis-${idx}`} className="px-2 py-1 text-muted-foreground">
                      …
                    </span>
                  ) : (
                    <Button
                      key={entry}
                      type="button"
                      size="sm"
                      variant={entry === currentPage ? "default" : "outline"}
                      onClick={() => setPage(entry)}
                      aria-current={entry === currentPage ? "page" : undefined}
                    >
                      {entry}
                    </Button>
                  ),
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  aria-label="Next page"
                >
                  Next
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPage(totalPages)}
                  disabled={currentPage >= totalPages}
                  aria-label="Last page"
                >
                  Last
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
    </>
  );
}

function LlmContextPanel({ orgId, modelId }: { orgId: string; modelId: string }) {
  const q = useQuery({ queryKey: qk.llm(orgId, modelId), queryFn: () => api.llmContext(orgId, modelId) });
  const [copied, setCopied] = useState(false);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Skeleton className="h-64" />;
  const json = JSON.stringify(q.data, null, 2);
  const copy = async () => {
    await navigator.clipboard.writeText(json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div>
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="text-sm text-muted-foreground">
          {q.data.measures.length} approved measures and {q.data.glossary.length} glossary terms — the exact payload served to your LLM.
        </p>
        <Button variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy JSON"}
        </Button>
      </div>
      <pre className="max-h-150 overflow-auto rounded-lg bg-sidebar p-5 font-mono text-xs leading-relaxed text-sidebar-accent-foreground">
        {json}
      </pre>
    </div>
  );
}
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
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
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (b: MeasureInput) =>
      measure ? api.updateMeasure(orgId, modelId, measure.id, b) : api.createMeasure(orgId, modelId, b),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.model(orgId, modelId) });
      qc.invalidateQueries({ queryKey: qk.measures(orgId, modelId) });
      toast.success(
        measure
          ? measure.approved
            ? "Saved — approval revoked, needs re-review"
            : "Measure saved"
          : "Measure added",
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
          <DialogTitle>{measure ? "Edit measure" : "Add measure"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ms-name">Name</Label>
            <Input id="ms-name" name="name" required maxLength={200} defaultValue={measure?.name} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ms-expr">Expression (DAX / SQL)</Label>
            <Textarea
              id="ms-expr"
              name="expression"
              required
              rows={5}
              className="font-mono text-xs"
              defaultValue={measure?.expression}
              placeholder="SUM ( Sales[Amount] )"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ms-desc">Description</Label>
            <Input id="ms-desc" name="description" maxLength={2000} defaultValue={measure?.description ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ms-bd">Business definition</Label>
            <Textarea id="ms-bd" name="businessDefinition" maxLength={2000} defaultValue={measure?.businessDefinition ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ms-syn">Synonyms</Label>
            <Input id="ms-syn" name="synonyms" defaultValue={measure?.synonyms.join(", ")} placeholder="revenue, sales, turnover" />
            <p className="text-xs text-muted-foreground">Comma-separated</p>
          </div>
          {measure?.approved && (
            <p className="rounded-md bg-accent p-3 text-sm">Saving changes will revoke this measure's approval.</p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
