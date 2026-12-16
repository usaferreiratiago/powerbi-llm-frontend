import { createFileRoute } from '@tanstack/react-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

export interface MeasuresImprovedAiRecord {
  id: string;
  organizationId: string;
  semanticModelId: string;
  sourceMeasureId: string | null;
  name: string;
  expression: string;
  description: string | null;
  businessDefinition: string | null;
  synonyms: string[] | unknown;
  approved: boolean;
  improvementComparison: string | null;
  improvementPercentage: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface DaxRuleFinding {
  ruleId: string;
  title: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  performanceImpactPoints: number;
  detail: string;
}

export interface DaxAnalysisResult {
  measureName: string;
  originalExpression: string;
  improvedExpression: string;
  improvementPercentage: number;
  improvementComparison: string;
  improvementsSummaryDescription: string;
  findings: DaxRuleFinding[];
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpManifestResponse {
  name: string;
  version: string;
  protocolVersion: string;
  capabilities: { tools: Record<string, unknown> };
  tools: McpToolDefinition[];
}

export interface OptimizeMeasuresResponse {
  organizationId: string;
  semanticModelId?: string;
  processedCount: number;
  items?: Array<{
    sourceMeasureId: string;
    improvedRecordId: string;
    name: string;
    originalExpression?: string;
    expression?: string;
    improvementPercentage: number;
    description: string | null;
    improvementComparison: string | null;
    findings: DaxRuleFinding[];
  }>;
}

interface SemanticModelOption {
  id: string;
  name: string;
}

interface MeasureOption {
  id: string;
  name: string;
  semanticModelId: string;
  expression: string;
}

/* -------------------------------------------------------------------------- */
/* API & Auth Helpers                                                         */
/* -------------------------------------------------------------------------- */

const API_BASE_URL = (
  import.meta.env.VITE_API_URL ??
  import.meta.env.VITE_BACKEND_URL ??
  ''
).replace(/\/+$/, '');

function resolveAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  const keys = [
    'accessToken',
    'access_token',
    'token',
    'authToken',
    'jwt',
  ];
  for (const key of keys) {
    const localVal = window.localStorage.getItem(key);
    if (localVal) return localVal;
    const sessionVal = window.sessionStorage.getItem(key);
    if (sessionVal) return sessionVal;
  }
  return null;
}

function buildAuthHeaders(extra?: HeadersInit): Record<string, string> {
  const token = resolveAuthToken();
  const headers: Record<string, string> = {
    ...(extra as Record<string, string> | undefined),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function apiRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers = buildAuthHeaders({
    'Content-Type': 'application/json',
    ...init?.headers,
  });

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: init?.credentials ?? 'include',
  });

  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    try {
      const payload = await response.json();
      if (typeof payload?.message === 'string') {
        errorMessage = payload.message;
      } else if (Array.isArray(payload?.message)) {
        errorMessage = payload.message.join(', ');
      }
    } catch {
      const text = await response.text().catch(() => '');
      if (text) errorMessage = text;
    }
    throw new Error(errorMessage);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function normalizeSynonyms(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(String).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map(String).filter(Boolean);
        }
      } catch {
        // Fallback to comma-separated parsing
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function severityBadgeStyle(
  severity: DaxRuleFinding['severity'],
): React.CSSProperties {
  if (severity === 'HIGH') {
    return {
      backgroundColor: '#fef2f2',
      color: '#b91c1c',
      border: '1px solid #fecaca',
    };
  }
  if (severity === 'MEDIUM') {
    return {
      backgroundColor: '#fffbeb',
      color: '#b45309',
      border: '1px solid #fde68a',
    };
  }
  return {
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    border: '1px solid #bfdbfe',
  };
}

/* -------------------------------------------------------------------------- */
/* Route Definition                                                           */
/* -------------------------------------------------------------------------- */

export const Route = createFileRoute('/orgs/$orgId/measuresimprovedai')({
  component: MeasuresImprovedAiPage,
});

/* -------------------------------------------------------------------------- */
/* Main Component                                                             */
/* -------------------------------------------------------------------------- */

export function MeasuresImprovedAiPage() {
  const { orgId } = Route.useParams();

  // Records & filtering state
  const [records, setRecords] = useState<MeasuresImprovedAiRecord[]>([]);
  const [semanticModels, setSemanticModels] = useState<SemanticModelOption[]>([]);
  const [sourceMeasures, setSourceMeasures] = useState<MeasureOption[]>([]);
  const [selectedModelFilter, setSelectedModelFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyApproved, setOnlyApproved] = useState<boolean>(false);

  // Loading & feedback state
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isOptimizing, setIsOptimizing] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isExportingTmdl, setIsExportingTmdl] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // MCP state
  const [mcpManifest, setMcpManifest] = useState<McpManifestResponse | null>(
    null,
  );
  const [optimizeModelId, setOptimizeModelId] = useState<string>('');
  const [selectedMeasureIds, setSelectedMeasureIds] = useState<string[]>([]);
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(true);
  const [lastBatchResult, setLastBatchResult] =
    useState<OptimizeMeasuresResponse | null>(null);

  // Live DAX Analyzer state (via MCP tools/call -> analyze_dax_measure)
  const [analyzerName, setAnalyzerName] = useState<string>('Gross Margin %');
  const [analyzerExpression, setAnalyzerExpression] = useState<string>(
    'Sales[GrossProfit] / Sales[TotalRevenue]',
  );
  const [analysisResult, setAnalysisResult] = useState<DaxAnalysisResult | null>(
    null,
  );

  // Create / Edit drawer/modal form state
  const [editingRecord, setEditingRecord] =
    useState<MeasuresImprovedAiRecord | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  const [formName, setFormName] = useState<string>('');
  const [formSemanticModelId, setFormSemanticModelId] = useState<string>('');
  const [formSourceMeasureId, setFormSourceMeasureId] = useState<string>('');
  const [formExpression, setFormExpression] = useState<string>('');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formBusinessDefinition, setFormBusinessDefinition] =
    useState<string>('');
  const [formSynonyms, setFormSynonyms] = useState<string>('');
  const [formImprovementComparison, setFormImprovementComparison] =
    useState<string>('');
  const [formImprovementPercentage, setFormImprovementPercentage] =
    useState<number>(0);
  const [formApproved, setFormApproved] = useState<boolean>(false);

  // Comparison inspection modal/panel
  const [inspectedRecord, setInspectedRecord] =
    useState<MeasuresImprovedAiRecord | null>(null);

  const loadContextOptions = useCallback(async () => {
    try {
      const modelsRes = await apiRequest<
        SemanticModelOption[] | { items?: SemanticModelOption[] }
      >(
        `/api/v1/semantic-models?organizationId=${encodeURIComponent(orgId)}`,
      ).catch(() => []);
      const modelsList = Array.isArray(modelsRes)
        ? modelsRes
        : Array.isArray(modelsRes?.items)
          ? modelsRes.items
          : [];
      setSemanticModels(modelsList);

      const measuresRes = await apiRequest<
        MeasureOption[] | { items?: MeasureOption[] }
      >(`/api/v1/measures?organizationId=${encodeURIComponent(orgId)}`).catch(
        () => [],
      );
      const measuresList = Array.isArray(measuresRes)
        ? measuresRes
        : Array.isArray(measuresRes?.items)
          ? measuresRes.items
          : [];
      setSourceMeasures(measuresList);
    } catch {
      // Optional context endpoints may vary; CRUD & MCP remain independent
    }
  }, [orgId]);

  const loadMcpManifest = useCallback(async () => {
    try {
      const manifest = await apiRequest<McpManifestResponse>(
        '/api/v1/measures-improved-ai/mcp/manifest',
      );
      setMcpManifest(manifest);
    } catch {
      // Non-blocking manifest fetch
    }
  }, []);

  const loadImprovedMeasures = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({ organizationId: orgId });
      if (selectedModelFilter) {
        params.set('semanticModelId', selectedModelFilter);
      }
      const data = await apiRequest<MeasuresImprovedAiRecord[]>(
        `/api/v1/measures-improved-ai?${params.toString()}`,
      );
      setRecords(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load improved measures.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [orgId, selectedModelFilter]);

  useEffect(() => {
    void loadImprovedMeasures();
    void loadContextOptions();
    void loadMcpManifest();
  }, [loadImprovedMeasures, loadContextOptions, loadMcpManifest]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (onlyApproved && !rec.approved) return false;
      if (!q) return true;
      const syns = normalizeSynonyms(rec.synonyms).join(' ').toLowerCase();
      return (
        rec.name.toLowerCase().includes(q) ||
        rec.expression.toLowerCase().includes(q) ||
        (rec.description ?? '').toLowerCase().includes(q) ||
        (rec.businessDefinition ?? '').toLowerCase().includes(q) ||
        syns.includes(q)
      );
    });
  }, [records, searchQuery, onlyApproved]);

  const modelNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of semanticModels) {
      map.set(m.id, m.name);
    }
    return map;
  }, [semanticModels]);

  const availableMeasuresForOptimize = useMemo(() => {
    if (!optimizeModelId) return sourceMeasures;
    return sourceMeasures.filter((m) => m.semanticModelId === optimizeModelId);
  }, [sourceMeasures, optimizeModelId]);

  const toggleMeasureSelection = (id: string) => {
    setSelectedMeasureIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  /* ------------------------------------------------------------------------ */
  /* MCP & TMDL Export Actions                                                */
  /* ------------------------------------------------------------------------ */

  const handleRunDaxAnalyzer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!analyzerExpression.trim()) {
      setErrorMsg('Please provide a DAX expression to analyze.');
      return;
    }
    setIsAnalyzing(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const rpcResponse = await apiRequest<{
        result?: {
          content?: Array<{ type?: string; text?: string }>;
        };
        error?: { message?: string };
      }>('/api/v1/measures-improved-ai/mcp/rpc', {
        method: 'POST',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: {
            name: 'analyze_dax_measure',
            arguments: {
              name: analyzerName.trim() || 'Measure',
              expression: analyzerExpression,
            },
          },
        }),
      });

      if (rpcResponse.error?.message) {
        throw new Error(rpcResponse.error.message);
      }

      const rawText = rpcResponse.result?.content?.[0]?.text;
      if (!rawText) {
        throw new Error('MCP tool returned an empty response.');
      }

      const parsed = JSON.parse(rawText) as DaxAnalysisResult;
      setAnalysisResult(parsed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to analyze DAX measure.',
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApplyAnalysisToForm = () => {
    if (!analysisResult) return;
    setEditingRecord(null);
    setFormName(analysisResult.measureName);
    setFormSemanticModelId(
      selectedModelFilter || optimizeModelId || semanticModels[0]?.id || '',
    );
    setFormSourceMeasureId('');
    setFormExpression(analysisResult.improvedExpression);
    setFormDescription(analysisResult.improvementsSummaryDescription);
    setFormBusinessDefinition('');
    setFormSynonyms('');
    setFormImprovementComparison(analysisResult.improvementComparison);
    setFormImprovementPercentage(analysisResult.improvementPercentage);
    setFormApproved(false);
    setIsEditorOpen(true);
  };

  const handleOptimizeMeasuresWithMcp = async () => {
    setIsOptimizing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setLastBatchResult(null);

    try {
      const payload: {
        organizationId: string;
        semanticModelId?: string;
        measureIds?: string[];
        overwriteExisting: boolean;
      } = {
        organizationId: orgId,
        overwriteExisting,
      };
      if (optimizeModelId) {
        payload.semanticModelId = optimizeModelId;
      }
      if (selectedMeasureIds.length > 0) {
        payload.measureIds = selectedMeasureIds;
      }

      const result = await apiRequest<OptimizeMeasuresResponse>(
        '/api/v1/measures-improved-ai/mcp/optimize-measures',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );

      setLastBatchResult(result);
      setSuccessMsg(
        `MCP DAX optimizer iterated through ${result.processedCount} measure expression(s) one by one and saved the AI-improved DAX expressions into MeasuresImprovedAi.`,
      );
      await loadImprovedMeasures();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to optimize measures via MCP.',
      );
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleExportMeasureTmdl = async () => {
    setIsExportingTmdl(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const params = new URLSearchParams({ organizationId: orgId });
      if (selectedModelFilter) {
        params.set('semanticModelId', selectedModelFilter);
      }
      if (onlyApproved) {
        params.set('approvedOnly', 'true');
      }

      const response = await fetch(
        `${API_BASE_URL}/api/v1/measures-improved-ai/export/tmdl?${params.toString()}`,
        {
          method: 'GET',
          headers: buildAuthHeaders(),
          credentials: 'include',
        },
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(
          text || `Failed to export _measure.tmdl (status ${response.status}).`,
        );
      }

      const tmdlContent = await response.text();
      const blob = new Blob([tmdlContent], {
        type: 'text/plain;charset=utf-8',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = '_measure.tmdl';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      setSuccessMsg(
        'Exported complete _measure.tmdl containing all AI-improved DAX expressions.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to export _measure.tmdl.',
      );
    } finally {
      setIsExportingTmdl(false);
    }
  };

  /* ------------------------------------------------------------------------ */
  /* CRUD Actions                                                             */
  /* ------------------------------------------------------------------------ */

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormName('');
    setFormSemanticModelId(selectedModelFilter || semanticModels[0]?.id || '');
    setFormSourceMeasureId('');
    setFormExpression('');
    setFormDescription('');
    setFormBusinessDefinition('');
    setFormSynonyms('');
    setFormImprovementComparison('');
    setFormImprovementPercentage(0);
    setFormApproved(false);
    setIsEditorOpen(true);
  };

  const openEditModal = (record: MeasuresImprovedAiRecord) => {
    setEditingRecord(record);
    setFormName(record.name);
    setFormSemanticModelId(record.semanticModelId);
    setFormSourceMeasureId(record.sourceMeasureId ?? '');
    setFormExpression(record.expression);
    setFormDescription(record.description ?? '');
    setFormBusinessDefinition(record.businessDefinition ?? '');
    setFormSynonyms(normalizeSynonyms(record.synonyms).join(', '));
    setFormImprovementComparison(record.improvementComparison ?? '');
    setFormImprovementPercentage(record.improvementPercentage ?? 0);
    setFormApproved(Boolean(record.approved));
    setIsEditorOpen(true);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formExpression.trim()) {
      setErrorMsg('Measure name and DAX expression are required.');
      return;
    }
    if (!editingRecord && !formSemanticModelId.trim()) {
      setErrorMsg('Semantic Model ID is required when creating a record.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsedSynonyms = formSynonyms
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingRecord) {
        await apiRequest<MeasuresImprovedAiRecord>(
          `/api/v1/measures-improved-ai/${encodeURIComponent(editingRecord.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: formName.trim(),
              expression: formExpression,
              description: formDescription.trim() || null,
              businessDefinition: formBusinessDefinition.trim() || null,
              synonyms: parsedSynonyms,
              improvementComparison: formImprovementComparison || null,
              improvementPercentage: Number(formImprovementPercentage) || 0,
              approved: formApproved,
            }),
          },
        );
        setSuccessMsg(`Updated "${formName.trim()}".`);
      } else {
        await apiRequest<MeasuresImprovedAiRecord>(
          '/api/v1/measures-improved-ai',
          {
            method: 'POST',
            body: JSON.stringify({
              organizationId: orgId,
              semanticModelId: formSemanticModelId.trim(),
              sourceMeasureId: formSourceMeasureId.trim() || null,
              name: formName.trim(),
              expression: formExpression,
              description: formDescription.trim() || null,
              businessDefinition: formBusinessDefinition.trim() || null,
              synonyms: parsedSynonyms,
              improvementComparison: formImprovementComparison || null,
              improvementPercentage: Number(formImprovementPercentage) || 0,
              approved: formApproved,
            }),
          },
        );
        setSuccessMsg(`Created "${formName.trim()}".`);
      }

      setIsEditorOpen(false);
      setEditingRecord(null);
      await loadImprovedMeasures();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save improved measure.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleApproved = async (record: MeasuresImprovedAiRecord) => {
    setErrorMsg(null);
    try {
      await apiRequest<MeasuresImprovedAiRecord>(
        `/api/v1/measures-improved-ai/${encodeURIComponent(record.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ approved: !record.approved }),
        },
      );
      setRecords((prev) =>
        prev.map((item) =>
          item.id === record.id ? { ...item, approved: !item.approved } : item,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to update approval status.',
      );
    }
  };

  const handleDeleteRecord = async (record: MeasuresImprovedAiRecord) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Delete improved measure "${record.name}"?`)
    ) {
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiRequest<void>(
        `/api/v1/measures-improved-ai/${encodeURIComponent(record.id)}`,
        { method: 'DELETE' },
      );
      if (inspectedRecord?.id === record.id) {
        setInspectedRecord(null);
      }
      setSuccessMsg(`Deleted "${record.name}".`);
      await loadImprovedMeasures();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to delete record.',
      );
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  const averageImprovement = useMemo(() => {
    if (filteredRecords.length === 0) return 0;
    const total = filteredRecords.reduce(
      (acc, r) => acc + (Number(r.improvementPercentage) || 0),
      0,
    );
    return Math.round((total / filteredRecords.length) * 10) / 10;
  }, [filteredRecords]);

  const approvedCount = useMemo(
    () => filteredRecords.filter((r) => r.approved).length,
    [filteredRecords],
  );

  return (
    <div style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>
            DAX Measures Improved by AI & MCP
          </h1>
          <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '14px' }}>
            Organization ID: <code>{orgId}</code>
            {mcpManifest
              ? ` • MCP Server: ${mcpManifest.name} v${mcpManifest.version} (${mcpManifest.tools.length} tools)`
              : ''}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void handleExportMeasureTmdl()}
            disabled={isExportingTmdl}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #0f766e',
              backgroundColor: '#f0fdfa',
              color: '#0f766e',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            {isExportingTmdl
              ? 'Exporting _measure.tmdl...'
              : 'Export _measure.tmdl'}
          </button>
          <button
            type="button"
            onClick={() => void loadImprovedMeasures()}
            disabled={isLoading}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            {isLoading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#0f172a',
              color: '#ffffff',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            + New Improved Measure
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            marginBottom: '16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#f0fdf4',
            border: '1px solid #bbf7d0',
            color: '#166534',
            marginBottom: '16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Summary KPI Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#ffffff',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Improved Measures
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>
            {filteredRecords.length}
          </div>
        </div>
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#ffffff',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Average Improvement Gain
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>
            +{averageImprovement}%
          </div>
        </div>
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#ffffff',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Approved Measures
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>
            {approvedCount} / {filteredRecords.length}
          </div>
        </div>
      </div>

      {/* MCP Batch Optimizer & Live DAX Analyzer Panels */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        {/* Batch Optimizer Card */}
        <section
          style={{
            padding: '18px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
          }}
        >
          <h2 style={{ margin: '0 0 6px', fontSize: '17px', fontWeight: 600 }}>
            MCP Batch Measure Optimizer
          </h2>
          <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#475569' }}>
            Iterates through every Measure record expression one by one,
            applies AI & DAX best-practice improvements, and automatically
            writes all improved DAX expressions into MeasuresImprovedAi.
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto',
              gap: '10px',
              alignItems: 'center',
              marginBottom: '12px',
            }}
          >
            <div>
              <label
                htmlFor="mcp-model-select"
                style={{
                  display: 'block',
                  fontSize: '12px',
                  fontWeight: 600,
                  marginBottom: '4px',
                }}
              >
                Semantic Model Scope (optional)
              </label>
              <select
                id="mcp-model-select"
                value={optimizeModelId}
                onChange={(e) => {
                  setOptimizeModelId(e.target.value);
                  setSelectedMeasureIds([]);
                }}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                }}
              >
                <option value="">All Semantic Models in Organization</option>
                {semanticModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '13px',
                marginTop: '18px',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
              />
              Overwrite existing
            </label>
          </div>

          {availableMeasuresForOptimize.length > 0 && (
            <div style={{ marginBottom: '12px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  marginBottom: '6px',
                }}
              >
                Select Specific Measures (leave empty to process all):
              </div>
              <div
                style={{
                  maxHeight: '110px',
                  overflowY: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: '6px',
                  padding: '8px',
                  backgroundColor: '#ffffff',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                {availableMeasuresForOptimize.map((m) => {
                  const checked = selectedMeasureIds.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        fontSize: '12px',
                        padding: '3px 8px',
                        borderRadius: '4px',
                        backgroundColor: checked ? '#e0f2fe' : '#f1f5f9',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMeasureSelection(m.id)}
                      />
                      {m.name}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleOptimizeMeasuresWithMcp()}
            disabled={isOptimizing}
            style={{
              padding: '9px 16px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isOptimizing
              ? 'Optimizing Measures One by One...'
              : 'Run MCP Measure Optimization'}
          </button>

          {lastBatchResult &&
            Array.isArray(lastBatchResult.items) &&
            lastBatchResult.items.length > 0 && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  maxHeight: '180px',
                  overflowY: 'auto',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '6px',
                  }}
                >
                  Processed Measures ({lastBatchResult.processedCount}):
                </div>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '18px',
                    fontSize: '12px',
                    color: '#334155',
                  }}
                >
                  {lastBatchResult.items.map((item, idx) => (
                    <li
                      key={`${item.sourceMeasureId}-${idx}`}
                      style={{ marginBottom: '4px' }}
                    >
                      <strong>#{idx + 1} {item.name}</strong> (+
                      {item.improvementPercentage}%)
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </section>

        {/* Live DAX Analyzer Card */}
        <section
          style={{
            padding: '18px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
          }}
        >
          <h2 style={{ margin: '0 0 6px', fontSize: '17px', fontWeight: 600 }}>
            MCP DAX Expression Analyzer
          </h2>
          <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#475569' }}>
            Calls <code>analyze_dax_measure</code> via MCP JSON-RPC to inspect
            anti-patterns, estimate improvement gain, and preview refactored
            DAX.
          </p>

          <form onSubmit={(e) => void handleRunDaxAnalyzer(e)}>
            <div style={{ marginBottom: '10px' }}>
              <label
                htmlFor="dax-analyzer-name"
                style={{
                  display: 'block',
                  fontSize: '12px',
                  fontWeight: 600,
                  marginBottom: '4px',
                }}
              >
                Measure Name
              </label>
              <input
                id="dax-analyzer-name"
                type="text"
                value={analyzerName}
                onChange={(e) => setAnalyzerName(e.target.value)}
                placeholder="e.g., Gross Margin %"
                style={{
                  width: '100%',
                  padding: '7px 10px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ marginBottom: '10px' }}>
              <label
                htmlFor="dax-analyzer-expr"
                style={{
                  display: 'block',
                  fontSize: '12px',
                  fontWeight: 600,
                  marginBottom: '4px',
                }}
              >
                DAX Expression
              </label>
              <textarea
                id="dax-analyzer-expr"
                rows={3}
                value={analyzerExpression}
                onChange={(e) => setAnalyzerExpression(e.target.value)}
                placeholder="Enter DAX measure expression..."
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontFamily: 'monospace',
                  fontSize: '12px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={isAnalyzing}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isAnalyzing ? 'Analyzing...' : 'Analyze DAX'}
              </button>

              {analysisResult && (
                <button
                  type="button"
                  onClick={handleApplyAnalysisToForm}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    border: '1px solid #2563eb',
                    backgroundColor: '#ffffff',
                    color: '#2563eb',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Save as Improved Measure (+{analysisResult.improvementPercentage}%)
                </button>
              )}
            </div>
          </form>

          {analysisResult && (
            <div
              style={{
                marginTop: '14px',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '8px',
                }}
              >
                <strong style={{ fontSize: '13px' }}>
                  Recommended DAX (+{analysisResult.improvementPercentage}% gain)
                </strong>
              </div>
              <pre
                style={{
                  margin: '0 0 10px',
                  padding: '10px',
                  borderRadius: '6px',
                  backgroundColor: '#0f172a',
                  color: '#f8fafc',
                  fontSize: '12px',
                  overflowX: 'auto',
                }}
              >
                {analysisResult.improvedExpression}
              </pre>

              {analysisResult.findings?.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  {analysisResult.findings.map((finding, idx) => (
                    <div
                      key={`${finding.ruleId}-${idx}`}
                      style={{
                        fontSize: '12px',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        backgroundColor: '#f8fafc',
                      }}
                    >
                      <span
                        style={{
                          ...severityBadgeStyle(finding.severity),
                          padding: '1px 6px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          marginRight: '6px',
                        }}
                      >
                        {finding.severity}
                      </span>
                      <strong>{finding.title}</strong> (+
                      {finding.performanceImpactPoints}%): {finding.detail}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Filter & Search Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
          marginBottom: '16px',
          padding: '12px 14px',
          borderRadius: '8px',
          border: '1px solid #e2e8f0',
          backgroundColor: '#ffffff',
        }}
      >
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by measure name, DAX expression, description, or synonym..."
          style={{
            flex: '1 1 280px',
            padding: '8px 12px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
          }}
        />

        <select
          value={selectedModelFilter}
          onChange={(e) => setSelectedModelFilter(e.target.value)}
          aria-label="Filter by Semantic Model"
          style={{
            padding: '8px 12px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
          }}
        >
          <option value="">All Semantic Models</option>
          {semanticModels.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '13px',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={onlyApproved}
            onChange={(e) => setOnlyApproved(e.target.checked)}
          />
          Approved only
        </label>
      </div>

      {/* Improved Measures Table */}
      <div
        style={{
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
          backgroundColor: '#ffffff',
          overflowX: 'auto',
        }}
      >
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '13px',
          }}
        >
          <thead>
            <tr
              style={{
                backgroundColor: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
                textAlign: 'left',
              }}
            >
              <th style={{ padding: '12px 14px' }}>Measure Name</th>
              <th style={{ padding: '12px 14px' }}>Semantic Model</th>
              <th style={{ padding: '12px 14px' }}>Improved DAX Expression</th>
              <th style={{ padding: '12px 14px' }}>Gain</th>
              <th style={{ padding: '12px 14px' }}>Approved</th>
              <th style={{ padding: '12px 14px', textAlign: 'right' }}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredRecords.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  style={{
                    padding: '28px',
                    textAlign: 'center',
                    color: '#64748b',
                  }}
                >
                  {isLoading
                    ? 'Loading improved DAX measures...'
                    : 'No improved DAX measures found for the current filter.'}
                </td>
              </tr>
            ) : (
              filteredRecords.map((record) => {
                const syns = normalizeSynonyms(record.synonyms);
                return (
                  <tr
                    key={record.id}
                    style={{ borderBottom: '1px solid #f1f5f9' }}
                  >
                    <td style={{ padding: '12px 14px', verticalAlign: 'top' }}>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>
                        {record.name}
                      </div>
                      {record.businessDefinition && (
                        <div
                          style={{
                            fontSize: '12px',
                            color: '#475569',
                            marginTop: '2px',
                          }}
                        >
                          {record.businessDefinition}
                        </div>
                      )}
                      {record.description && (
                        <div
                          style={{
                            fontSize: '11px',
                            color: '#64748b',
                            marginTop: '4px',
                            maxWidth: '340px',
                          }}
                        >
                          {record.description}
                        </div>
                      )}
                      {syns.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '4px',
                            marginTop: '6px',
                          }}
                        >
                          {syns.map((s) => (
                            <span
                              key={s}
                              style={{
                                fontSize: '11px',
                                padding: '1px 6px',
                                borderRadius: '999px',
                                backgroundColor: '#f1f5f9',
                                color: '#334155',
                              }}
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td
                      style={{
                        padding: '12px 14px',
                        verticalAlign: 'top',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {modelNameById.get(record.semanticModelId) ??
                        record.semanticModelId}
                    </td>

                    <td style={{ padding: '12px 14px', verticalAlign: 'top' }}>
                      <pre
                        style={{
                          margin: 0,
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: '#0f172a',
                          color: '#e2e8f0',
                          fontSize: '11px',
                          maxWidth: '420px',
                          overflowX: 'auto',
                        }}
                      >
                        {record.expression}
                      </pre>
                    </td>

                    <td
                      style={{
                        padding: '12px 14px',
                        verticalAlign: 'top',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '999px',
                          backgroundColor: '#ecfdf5',
                          color: '#047857',
                          fontWeight: 700,
                          fontSize: '12px',
                        }}
                      >
                        +{record.improvementPercentage ?? 0}%
                      </span>
                    </td>

                    <td
                      style={{
                        padding: '12px 14px',
                        verticalAlign: 'top',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleApproved(record)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          border: '1px solid',
                          borderColor: record.approved ? '#86efac' : '#cbd5e1',
                          backgroundColor: record.approved
                            ? '#f0fdf4'
                            : '#f8fafc',
                          color: record.approved ? '#15803d' : '#475569',
                          fontWeight: 600,
                          fontSize: '12px',
                          cursor: 'pointer',
                        }}
                      >
                        {record.approved ? 'Approved' : 'Pending'}
                      </button>
                    </td>
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
                    <td
                      style={{
                        padding: '12px 14px',
                        verticalAlign: 'top',
                        textAlign: 'right',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <div
                        style={{
                          display: 'inline-flex',
                          gap: '6px',
                        }}
                      >
                        {record.improvementComparison && (
                          <button
                            type="button"
                            onClick={() => setInspectedRecord(record)}
                            style={{
                              padding: '5px 9px',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              backgroundColor: '#ffffff',
                              cursor: 'pointer',
                              fontSize: '12px',
                            }}
                          >
                            Diff
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(record)}
                          style={{
                            padding: '5px 9px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            cursor: 'pointer',
                            fontSize: '12px',
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecord(record)}
                          style={{
                            padding: '5px 9px',
                            borderRadius: '6px',
                            border: '1px solid #fecaca',
                            backgroundColor: '#fef2f2',
                            color: '#b91c1c',
                            cursor: 'pointer',
                            fontSize: '12px',
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Comparison Modal */}
      {inspectedRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="DAX Improvement Comparison"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 50,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '760px',
              maxHeight: '85vh',
              overflowY: 'auto',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              padding: '22px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '12px',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                DAX Comparison — {inspectedRecord.name} (+
                {inspectedRecord.improvementPercentage}%)
              </h3>
              <button
                type="button"
                onClick={() => setInspectedRecord(null)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  fontSize: '18px',
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            <pre
              style={{
                margin: 0,
                padding: '14px',
                borderRadius: '8px',
                backgroundColor: '#0f172a',
                color: '#f8fafc',
                fontSize: '12px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {inspectedRecord.improvementComparison}
            </pre>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {isEditorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            editingRecord
              ? 'Edit Improved Measure'
              : 'Create Improved Measure'
          }
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 50,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '680px',
              maxHeight: '90vh',
              overflowY: 'auto',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                {editingRecord
                  ? `Edit "${editingRecord.name}"`
                  : 'Create Improved DAX Measure'}
              </h3>
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  fontSize: '18px',
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveRecord(e)}>
              <div style={{ marginBottom: '12px' }}>
                <label
                  htmlFor="form-measure-name"
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 600,
                    marginBottom: '4px',
                  }}
                >
                  Measure Name *
                </label>
                <input
                  id="form-measure-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {!editingRecord && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '12px',
                    marginBottom: '12px',
                  }}
                >
                  <div>
                    <label
                      htmlFor="form-semantic-model-id"
                      style={{
                        display: 'block',
                        fontSize: '12px',
                        fontWeight: 600,
                        marginBottom: '4px',
                      }}
                    >
                      Semantic Model *
                    </label>
                    {semanticModels.length > 0 ? (
                      <select
                        id="form-semantic-model-id"
                        value={formSemanticModelId}
                        onChange={(e) => setFormSemanticModelId(e.target.value)}
                        required
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                        }}
                      >
                        <option value="">Select a semantic model...</option>
                        {semanticModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="form-semantic-model-id"
                        type="text"
                        required
                        value={formSemanticModelId}
                        onChange={(e) => setFormSemanticModelId(e.target.value)}
                        placeholder="Semantic Model UUID"
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          boxSizing: 'border-box',
                        }}
                      />
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="form-source-measure-id"
                      style={{
                        display: 'block',
                        fontSize: '12px',
                        fontWeight: 600,
                        marginBottom: '4px',
                      }}
                    >
                      Source Measure ID (optional)
                    </label>
                    <input
                      id="form-source-measure-id"
                      type="text"
                      value={formSourceMeasureId}
                      onChange={(e) => setFormSourceMeasureId(e.target.value)}
                      placeholder="Optional source measure UUID"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>
              )}

              <div style={{ marginBottom: '12px' }}>
                <label
                  htmlFor="form-dax-expression"
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 600,
                    marginBottom: '4px',
                  }}
                >
                  Improved DAX Expression *
                </label>
                <textarea
                  id="form-dax-expression"
                  rows={5}
                  required
                  value={formExpression}
                  onChange={(e) => setFormExpression(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontFamily: 'monospace',
                    fontSize: '12px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label
                  htmlFor="form-business-def"
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 600,
                    marginBottom: '4px',
                  }}
                >
                  Business Definition
                </label>
                <input
                  id="form-business-def"
                  type="text"
                  value={formBusinessDefinition}
                  onChange={(e) => setFormBusinessDefinition(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label
                  htmlFor="form-description"
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 600,
                    marginBottom: '4px',
                  }}
                >
                  Optimization Notes / Description
                </label>
                <textarea
                  id="form-description"
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 1fr',
                  gap: '12px',
                  marginBottom: '12px',
                }}
              >
                <div>
                  <label
                    htmlFor="form-synonyms"
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 600,
                      marginBottom: '4px',
                    }}
                  >
                    Synonyms (comma-separated)
                  </label>
                  <input
                    id="form-synonyms"
                    type="text"
                    value={formSynonyms}
                    onChange={(e) => setFormSynonyms(e.target.value)}
                    placeholder="GM %, Profit Margin"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="form-gain"
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 600,
                      marginBottom: '4px',
                    }}
                  >
                    Improvement Gain (%)
                  </label>
                  <input
                    id="form-gain"
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={formImprovementPercentage}
                    onChange={(e) =>
                      setFormImprovementPercentage(Number(e.target.value))
                    }
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label
                  htmlFor="form-comparison"
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 600,
                    marginBottom: '4px',
                  }}
                >
                  Before / After Comparison Text
                </label>
                <textarea
                  id="form-comparison"
                  rows={4}
                  value={formImprovementComparison}
                  onChange={(e) => setFormImprovementComparison(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontFamily: 'monospace',
                    fontSize: '12px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ marginBottom: '18px' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={formApproved}
                    onChange={(e) => setFormApproved(e.target.checked)}
                  />
                  Mark measure as approved
                </label>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '10px',
                }}
              >
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#0f172a',
                    color: '#ffffff',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {isSaving
                    ? 'Saving...'
                    : editingRecord
                      ? 'Save Changes'
                      : 'Create Measure'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
