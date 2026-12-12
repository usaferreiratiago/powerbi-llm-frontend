import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2, RefreshCw, Save, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, qk, type FabricConfigInput } from "@/lib/api";

interface FabricSettingsPanelProps {
  orgId: string;
}

interface FormState {
  pbiTenantId: string;
  pbiClientId: string;
  pbiClientSecret: string;
  pbiWorkspaceId: string;
  pbiDatasetId: string;
  entraTenantId: string;
  entraClientId: string;
  entraClientSecret: string;
  entraRedirectUri: string;
  mcpEndpoint: string;
  isActive: boolean;
}

const EMPTY_FORM: FormState = {
  pbiTenantId: "",
  pbiClientId: "",
  pbiClientSecret: "",
  pbiWorkspaceId: "",
  pbiDatasetId: "",
  entraTenantId: "",
  entraClientId: "",
  entraClientSecret: "",
  entraRedirectUri: "",
  mcpEndpoint: "https://api.fabric.microsoft.com/v1/mcp/powerbi",
  isActive: true,
};

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function FabricSettingsPanel({ orgId }: FabricSettingsPanelProps) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const configQuery = useQuery({
    queryKey: qk.fabricConfig(orgId),
    queryFn: () => api.fabricConfig(orgId),
    enabled: Boolean(orgId),
    staleTime: 10_000,
  });

  const statusQuery = useQuery({
    queryKey: qk.fabricStatus(orgId, true),
    queryFn: () => api.fabricStatus(orgId, true),
    enabled: Boolean(orgId),
    staleTime: 10_000,
  });

  useEffect(() => {
    if (!configQuery.data) return;
    setForm({
      pbiTenantId: configQuery.data.pbiTenantId ?? "",
      pbiClientId: configQuery.data.pbiClientId ?? "",
      pbiClientSecret: "",
      pbiWorkspaceId: configQuery.data.pbiWorkspaceId ?? "",
      pbiDatasetId: configQuery.data.pbiDatasetId ?? "",
      entraTenantId: configQuery.data.entraTenantId ?? "",
      entraClientId: configQuery.data.entraClientId ?? "",
      entraClientSecret: "",
      entraRedirectUri: configQuery.data.entraRedirectUri ?? "",
      mcpEndpoint:
        configQuery.data.mcpEndpoint ||
        "https://api.fabric.microsoft.com/v1/mcp/powerbi",
      isActive: configQuery.data.isActive,
    });
  }, [configQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (payload: FabricConfigInput) =>
      api.updateFabricConfig(orgId, payload),
    onSuccess: async () => {
      toast.success("Power BI & Fabric tenant configuration saved to database.");
      setForm((prev) => ({
        ...prev,
        pbiClientSecret: "",
        entraClientSecret: "",
      }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.fabricConfig(orgId) }),
        queryClient.invalidateQueries({ queryKey: ["org", orgId, "fabric", "status"] }),
      ]);
    },
    onError: (err) => toast.error(errMessage(err)),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const payload: FabricConfigInput = {
      pbiTenantId: form.pbiTenantId.trim(),
      pbiClientId: form.pbiClientId.trim(),
      pbiWorkspaceId: form.pbiWorkspaceId.trim(),
      pbiDatasetId: form.pbiDatasetId.trim(),
      entraTenantId: form.entraTenantId.trim(),
      entraClientId: form.entraClientId.trim(),
      entraRedirectUri: form.entraRedirectUri.trim(),
      mcpEndpoint: form.mcpEndpoint.trim(),
      isActive: form.isActive,
    };

    if (form.pbiClientSecret.trim()) {
      payload.pbiClientSecret = form.pbiClientSecret.trim();
    }
    if (form.entraClientSecret.trim()) {
      payload.entraClientSecret = form.entraClientSecret.trim();
    }

    saveMutation.mutate(payload);
  };

  if (configQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading tenant Power BI configuration...
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="size-4 text-primary" />
            <h2 className="text-lg font-semibold">
              Power BI &amp; Fabric Multi-Tenant Settings
            </h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Credentials and workspace/dataset IDs are stored per organization in the database and encrypted at rest.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border px-3 py-1 font-mono text-xs">
            Source: {configQuery.data?.source ?? "environment"}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void configQuery.refetch();
              void statusQuery.refetch();
            }}
            disabled={configQuery.isFetching || statusQuery.isFetching}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${
                configQuery.isFetching || statusQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            Refresh status
          </Button>
        </div>
      </div>
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      {statusQuery.data && (
        <div className="grid gap-3 rounded-lg border bg-muted/30 p-4 text-xs sm:grid-cols-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
            <div>
              <p className="text-muted-foreground">Active Source</p>
              <p className="font-mono font-medium">{statusQuery.data.configSource}</p>
            </div>
          </div>
          <div>
            <p className="text-muted-foreground">Workspace / Dataset</p>
            <p className="truncate font-mono font-medium">
              {statusQuery.data.pbiWorkspaceId || "—"} / {statusQuery.data.pbiDatasetId || "—"}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Semantic Models in Org</p>
            <p className="font-mono font-medium">{statusQuery.data.semanticModelCount}</p>
          </div>
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pbiTenantId">Power BI Tenant ID</Label>
            <Input
              id="pbiTenantId"
              value={form.pbiTenantId}
              onChange={(e) => setForm({ ...form, pbiTenantId: e.target.value })}
              placeholder="00000000-0000-0000-0000-000000000000"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pbiClientId">Power BI Client (App) ID</Label>
            <Input
              id="pbiClientId"
              value={form.pbiClientId}
              onChange={(e) => setForm({ ...form, pbiClientId: e.target.value })}
              placeholder="Client ID"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pbiClientSecret">
              Power BI Client Secret{" "}
              {configQuery.data?.pbiClientSecretHint && (
                <span className="font-mono text-xs text-muted-foreground">
                  (saved: {configQuery.data.pbiClientSecretHint})
                </span>
              )}
            </Label>
            <Input
              id="pbiClientSecret"
              type="password"
              value={form.pbiClientSecret}
              onChange={(e) => setForm({ ...form, pbiClientSecret: e.target.value })}
              placeholder="Leave blank to keep existing secret"
              autoComplete="new-password"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pbiWorkspaceId">Power BI Workspace ID</Label>
            <Input
              id="pbiWorkspaceId"
              value={form.pbiWorkspaceId}
              onChange={(e) => setForm({ ...form, pbiWorkspaceId: e.target.value })}
              placeholder="Workspace GUID"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pbiDatasetId">Power BI Semantic Model / Dataset ID</Label>
            <Input
              id="pbiDatasetId"
              value={form.pbiDatasetId}
              onChange={(e) => setForm({ ...form, pbiDatasetId: e.target.value })}
              placeholder="Dataset GUID"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mcpEndpoint">Fabric Power BI MCP Endpoint</Label>
            <Input
              id="mcpEndpoint"
              value={form.mcpEndpoint}
              onChange={(e) => setForm({ ...form, mcpEndpoint: e.target.value })}
              placeholder="https://api.fabric.microsoft.com/v1/mcp/powerbi"
            />
          </div>
        </div>

        <div className="border-t pt-4">
          <h3 className="mb-3 text-sm font-semibold">
            Microsoft Entra ID Override (Optional per Tenant)
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="entraTenantId">Entra Tenant ID</Label>
              <Input
                id="entraTenantId"
                value={form.entraTenantId}
                onChange={(e) => setForm({ ...form, entraTenantId: e.target.value })}
                placeholder="organizations or Tenant GUID"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="entraClientId">Entra Client ID</Label>
              <Input
                id="entraClientId"
                value={form.entraClientId}
                onChange={(e) => setForm({ ...form, entraClientId: e.target.value })}
                placeholder="Entra App Client ID"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="entraClientSecret">
                Entra Client Secret{" "}
                {configQuery.data?.entraClientSecretHint && (
                  <span className="font-mono text-xs text-muted-foreground">
                    (saved: {configQuery.data.entraClientSecretHint})
                  </span>
                )}
              </Label>
              <Input
                id="entraClientSecret"
                type="password"
                value={form.entraClientSecret}
                onChange={(e) => setForm({ ...form, entraClientSecret: e.target.value })}
                placeholder="Leave blank to keep existing secret"
                autoComplete="new-password"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="entraRedirectUri">Entra Redirect URI</Label>
              <Input
                id="entraRedirectUri"
                value={form.entraRedirectUri}
                onChange={(e) => setForm({ ...form, entraRedirectUri: e.target.value })}
                placeholder="http://localhost:53100/auth/microsoft/callback"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t pt-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="size-4 rounded border"
            />
            Integration active for this organization
          </label>

          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Save className="mr-2 size-4" />
            )}
            Save tenant configuration
          </Button>
        </div>
      </form>
    </div>
  );
}