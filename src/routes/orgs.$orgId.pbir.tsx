// src/routes/orgs.$orgId.pbir.tsx
import { useEffect, useMemo, useState } from 'react';
import { createFileRoute, Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { toast as sonnerToast } from 'sonner';
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager';
import i18n from '@/i18n';

export const Route = createFileRoute('/orgs/$orgId/pbir')({
  component: OrgsPbirRoute,
});

type PbirSourceMode = 'inline' | 'filesystem';
type ActiveTab = 'overview' | 'pages' | 'semantic' | 'governance' | 'json';

interface TmdlColumnSummary {
  name: string;
  dataType?: string;
  sourceColumn?: string;
  isHidden?: boolean;
  summarizeBy?: string;
  formatString?: string;
  displayFolder?: string;
  description?: string;
}

interface TmdlMeasureSummary {
  name: string;
  expression: string;
  formatString?: string;
  displayFolder?: string;
  description?: string;
  isHidden?: boolean;
}

interface TmdlTableSummary {
  name: string;
  isHidden?: boolean;
  description?: string;
  columns: TmdlColumnSummary[];
  measures: TmdlMeasureSummary[];
}

interface TmdlRelationshipSummary {
  name?: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  crossFilteringBehavior?: string;
  isActive: boolean;
}

interface SemanticModelSummary {
  modelName?: string;
  culture?: string;
  tables: TmdlTableSummary[];
  relationships: TmdlRelationshipSummary[];
  totalTables: number;
  totalColumns: number;
  totalMeasures: number;
  totalRelationships: number;
}

interface VisualBindingSummary {
  role: string;
  entity?: string;
  property?: string;
  fieldType: 'column' | 'measure' | 'aggregation' | 'literal' | 'unknown';
  expression?: string;
  resolvedInModel: boolean;
}

interface LayoutVisualNode {
  id: string;
  name: string;
  visualType: string;
  position: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
  };
  bindings: VisualBindingSummary[];
  referencedTables: string[];
  referencedMeasures: string[];
  isHidden: boolean;
  altText?: string;
}

interface LayoutPageNode {
  id: string;
  name: string;
  displayName: string;
  ordinal: number;
  width: number;
  height: number;
  displayOption?: string;
  isHidden: boolean;
  visuals: LayoutVisualNode[];
}

interface LayoutBookmarkNode {
  id: string;
  name: string;
  displayName?: string;
  activePageName?: string;
}

interface LayoutDiagnostic {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  pageName?: string;
  visualId?: string;
}

interface ReportLayoutJson {
  schemaVersion: '1.0.0';
  generatedAt: string;
  converter: {
    engine: string;
    pbirSchemas: {
      page: string;
      visualContainer: string;
      pagesMetadata: string;
      bookmark: string;
    };
  };
  report: {
    id: string;
    name: string;
    activePageName?: string;
    pageOrder: string[];
    themeName?: string;
    defaultCanvas: {
      width: number;
      height: number;
    };
  };
  pages: LayoutPageNode[];
  bookmarks: LayoutBookmarkNode[];
  semanticModel?: SemanticModelSummary;
  governanceIndex: {
    tableUsage: Record<string, { pageCount: number; visualCount: number; pages: string[] }>;
    measureUsage: Record<string, { pageCount: number; visualCount: number; pages: string[] }>;
    unreferencedMeasures: string[];
  };
  diagnostics?: LayoutDiagnostic[];
}

interface ValidationResponse {
  valid: boolean;
  mode: PbirSourceMode;
  pageCount: number;
  visualCount: number;
  tmdlFileCount: number;
  issues: LayoutDiagnostic[];
}

const PRODUCTION_API_BASE_URL = 'https://powerbi-llm.vercel.app/api/v1';

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options });

const DEFAULT_SAMPLE_INLINE_PAYLOAD = {
  definitionPbir: {
    version: '4.0',
    datasetReference: {
      byPath: {
        path: '../CommercialModel.SemanticModel',
      },
    },
  },
  reportJson: {
    width: 1280,
    height: 720,
    themeCollection: {
      customTheme: { name: 'ExecutiveClean' },
    },
  },
  pagesMetadata: {
    activePageName: 'OverviewPage',
    pageOrder: ['OverviewPage', 'RegionalPage'],
  },
  pages: {
    OverviewPage: {
      pageJson: {
        name: 'OverviewPage',
        displayName: 'Executive Overview',
        ordinal: 0,
        width: 1280,
        height: 720,
      },
      visuals: {
        kpi_revenue: {
          name: 'kpi_revenue',
          visualName: 'Net Revenue KPI',
          position: { x: 24, y: 24, z: 0, width: 320, height: 150 },
          visual: {
            visualType: 'card',
            query: {
              Values: [
                {
                  Measure: {
                    Expression: { SourceRef: { Entity: 'Sales' } },
                    Property: 'Net Revenue',
                  },
                },
              ],
            },
          },
        },
        chart_by_region: {
          name: 'chart_by_region',
          visualName: 'Revenue by Region',
          position: { x: 368, y: 24, z: 1, width: 880, height: 420 },
          visual: {
            visualType: 'clusteredBarChart',
            query: {
              Category: {
                Column: {
                  Expression: { SourceRef: { Entity: 'Geography' } },
                  Property: 'Region',
                },
              },
              Values: [
                {
                  Measure: {
                    Expression: { SourceRef: { Entity: 'Sales' } },
                    Property: 'Net Revenue',
                  },
                },
              ],
            },
          },
        },
      },
    },
    RegionalPage: {
      pageJson: {
        name: 'RegionalPage',
        displayName: 'Regional Deep Dive',
        ordinal: 1,
        width: 1280,
        height: 720,
      },
      visuals: {},
    },
  },
  tmdlFiles: [
    {
      fileName: 'tables/Sales.tmdl',
      content: [
        'table Sales',
        '\tcolumn NetRevenueValue',
        '\t\tdataType: double',
        '\t\tsourceColumn: net_revenue_value',
        '\tcolumn GeographyKey',
        '\t\tdataType: int64',
        '\t\tsourceColumn: geography_key',
        "\tmeasure 'Net Revenue' = SUM(Sales[NetRevenueValue])",
        '\t\tformatString: $#,0.00',
        "\tmeasure 'Gross Margin %' = DIVIDE(SUM(Sales[NetRevenueValue]) - 500, SUM(Sales[NetRevenueValue]))",
        '\t\tformatString: 0.0%',
      ].join('\n'),
    },
    {
      fileName: 'tables/Geography.tmdl',
      content: [
        'table Geography',
        '\tcolumn GeographyKey',
        '\t\tdataType: int64',
        '\t\tsourceColumn: geography_key',
        '\tcolumn Region',
        '\t\tdataType: string',
        '\t\tsourceColumn: region',
      ].join('\n'),
    },
  ],
};

function resolveApiBaseUrl(): string {
  const env = (
    import.meta as unknown as {
      env?: Record<string, string | boolean | undefined>;
    }
  ).env;
  const raw =
    (typeof env?.VITE_API_BASE_URL === 'string' && env.VITE_API_BASE_URL.trim()) ||
    (typeof env?.VITE_API_URL === 'string' && env.VITE_API_URL.trim()) ||
    (typeof env?.VITE_BACKEND_URL === 'string' && env.VITE_BACKEND_URL.trim()) ||
    (env?.PROD ? PRODUCTION_API_BASE_URL : 'http://localhost:3000/api/v1');

  const trimmed = raw.replace(/\/+$/, '');
  if (/\/api\/v\d+$/i.test(trimmed) || trimmed.endsWith('/v1')) {
    return trimmed;
  }
  if (trimmed.endsWith('/api')) {
    return `${trimmed}/v1`;
  }
  return `${trimmed}/api/v1`;
}

/**
 * Resolves the current JWT. Checks both localStorage and sessionStorage,
 * supports a range of common key names, unwraps JSON-encoded auth payloads,
 * and as a last resort returns any JWT-shaped value found in storage.
 */
function resolveAuthToken(): string | undefined {
  const explicitKeys = [
    'access_token',
    'accessToken',
    'token',
    'auth_token',
    'authToken',
    'id_token',
    'idToken',
    'jwt',
    'bearer_token',
    'powerbi_llm_token',
    'powerbi-llm-token',
  ];
  const jwtRe = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

  const stores: Storage[] = [];
  try {
    if (typeof window !== 'undefined' && window.localStorage) stores.push(window.localStorage);
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) stores.push(window.sessionStorage);
  } catch {
    /* ignore */
  }

  for (const store of stores) {
    for (const key of explicitKeys) {
      try {
        const val = store.getItem(key);
        if (val && val.trim().length > 0) return val.trim();
      } catch {
        /* ignore */
      }
    }
  }

  for (const store of stores) {
    let length = 0;
    try {
      length = store.length;
    } catch {
      continue;
    }
    for (let i = 0; i < length; i++) {
      let key: string | null = null;
      try {
        key = store.key(i);
      } catch {
        continue;
      }
      if (!key) continue;
      let raw: string | null = null;
      try {
        raw = store.getItem(key);
      } catch {
        continue;
      }
      if (!raw) continue;
      const trimmed = raw.trim();

      if (jwtRe.test(trimmed)) return trimmed;

      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>;
          for (const field of [
            'access_token',
            'accessToken',
            'token',
            'id_token',
            'jwt',
          ]) {
            const candidate = parsed[field];
            if (typeof candidate === 'string' && candidate.trim().length > 0) {
              return candidate.trim();
            }
          }
        } catch {
          /* not JSON — ignore */
        }
      }
    }
  }

  return undefined;
}

function OrgsPbirRoute() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`);
      }}
    >
      <OrgsPbirPage />
    </LanguageCookieProvider>
  );
}

function OrgsPbirPage() {
  const { t } = useTranslation();
  const params = useParams({ strict: false }) as { orgId?: string };
  const orgId = params?.orgId ?? '';
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(), []);
  // PBIR is served under /organizations/:orgId/pbir in the production API.
  const pbirBase = useMemo(
    () => (orgId ? `${apiBaseUrl}/organizations/${encodeURIComponent(orgId)}/pbir` : ''),
    [apiBaseUrl, orgId],
  );

  const [mode, setMode] = useState<PbirSourceMode>('inline');
  const [reportPath, setReportPath] = useState<string>('');
  const [semanticModelPath, setSemanticModelPath] = useState<string>('');
  const [reportId, setReportId] = useState<string>('');
  const [reportName, setReportName] = useState<string>('');
  const [includeSemanticDetails, setIncludeSemanticDetails] = useState<boolean>(true);
  const [includeDiagnostics, setIncludeDiagnostics] = useState<boolean>(true);
  const [inlineJsonText, setInlineJsonText] = useState<string>(() =>
    JSON.stringify(DEFAULT_SAMPLE_INLINE_PAYLOAD, null, 2),
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedPageName, setSelectedPageName] = useState<string>('');
  const [selectedVisualId, setSelectedVisualId] = useState<string>('');
  const [layout, setLayout] = useState<ReportLayoutJson | null>(null);
  const [validation, setValidation] = useState<ValidationResponse | null>(null);
  const [isConverting, setIsConverting] = useState<boolean>(false);
  const [isValidating, setIsValidating] = useState<boolean>(false);
  const [isLoadingCached, setIsLoadingCached] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activePage: LayoutPageNode | undefined = useMemo(() => {
    if (!layout || layout.pages.length === 0) return undefined;
    return layout.pages.find((p) => p.name === selectedPageName) ?? layout.pages[0];
  }, [layout, selectedPageName]);

  useEffect(() => {
    if (!activePage || activePage.visuals.length === 0) {
      setSelectedVisualId('');
      return;
    }
    const exists = activePage.visuals.some((v) => v.id === selectedVisualId);
    if (!exists) {
      setSelectedVisualId(activePage.visuals[0].id);
    }
  }, [activePage, selectedVisualId]);

  const selectedVisual: LayoutVisualNode | undefined = useMemo(() => {
    if (!activePage) return undefined;
    return activePage.visuals.find((v) => v.id === selectedVisualId) ?? activePage.visuals[0];
  }, [activePage, selectedVisualId]);

  const totalVisuals = useMemo(
    () => layout?.pages.reduce((sum, p) => sum + p.visuals.length, 0) ?? 0,
    [layout],
  );

  const buildHeaders = (withJsonBody = true): HeadersInit => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (withJsonBody) {
      headers['Content-Type'] = 'application/json';
    }
    const token = resolveAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  const requireAuth = (): string => {
    const token = resolveAuthToken();
    if (!token) {
      throw new Error(
        tNonHook(
          'No authentication token was found in browser storage. Please sign in again. If you are already signed in, the token is stored under an unexpected key — check your auth provider configuration.',
        ),
      );
    }
    return token;
  };

  const buildRequestPayload = () => {
    const base: Record<string, unknown> = {
      mode,
      includeSemanticDetails,
      includeDiagnostics,
    };

    if (reportId.trim()) base.reportId = reportId.trim();
    if (reportName.trim()) base.reportName = reportName.trim();

    if (mode === 'filesystem') {
      if (!reportPath.trim()) {
        throw new Error(
          tNonHook(
            'Please provide a PBIR report path (.Report folder or PBIP directory).',
          ),
        );
      }
      base.reportPath = reportPath.trim();
      if (semanticModelPath.trim()) {
        base.semanticModelPath = semanticModelPath.trim();
      }
    } else {
      let parsedInline: unknown;
      try {
        parsedInline = JSON.parse(inlineJsonText);
      } catch {
        throw new Error(
          tNonHook('Inline PBIR + TMDL payload must be valid JSON.'),
        );
      }
      base.inline = parsedInline;
    }

    return base;
  };

  const handleConvert = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsConverting(true);
    try {
      if (!pbirBase) throw new Error(t('Missing organization id in route.'));
      const token = requireAuth();
      const payload = buildRequestPayload();
      const response = await fetch(`${pbirBase}/convert`, {
        method: 'POST',
        headers: buildHeaders(true),
        credentials: token ? 'omit' : 'include',
        cache: 'no-store',
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const serverMessage = Array.isArray(data?.message)
          ? data.message.join(', ')
          : data?.message ??
            t('Conversion failed with HTTP status {{status}}', {
              status: response.status,
            });
        if (response.status === 401) {
          throw new Error(
            t(
              'Unauthorized (401). {{message}}. Your session may have expired or the auth token is not being sent — please sign in again.',
              { message: serverMessage },
            ),
          );
        }
        throw new Error(serverMessage);
      }

      const converted = data as ReportLayoutJson;
      setLayout(converted);
      const firstPage = converted.pages[0];
      setSelectedPageName(firstPage?.name ?? '');
      setSelectedVisualId(firstPage?.visuals[0]?.id ?? '');
      setActiveTab('overview');
      setStatusMessage(t('Converted PBIR + TMDL into report-layout.json.'));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsConverting(false);
    }
  };

  const handleValidate = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsValidating(true);
    try {
      if (!pbirBase) throw new Error(t('Missing organization id in route.'));
      const token = requireAuth();
      const payload = buildRequestPayload();
      const response = await fetch(`${pbirBase}/validate`, {
        method: 'POST',
        headers: buildHeaders(true),
        credentials: token ? 'omit' : 'include',
        cache: 'no-store',
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const serverMessage = Array.isArray(data?.message)
          ? data.message.join(', ')
          : data?.message ??
            t('Validation failed with HTTP status {{status}}', {
              status: response.status,
            });
        if (response.status === 401) {
          throw new Error(
            t(
              'Unauthorized (401). {{message}}. Your session may have expired or the auth token is not being sent — please sign in again.',
              { message: serverMessage },
            ),
          );
        }
        throw new Error(serverMessage);
      }

      setValidation(data as ValidationResponse);
      setStatusMessage(t('Source validation completed.'));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsValidating(false);
    }
  };

  const handleLoadLatestLayout = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsLoadingCached(true);
    try {
      if (!pbirBase) throw new Error(t('Missing organization id in route.'));
      const token = requireAuth();
      const response = await fetch(`${pbirBase}/layout`, {
        method: 'GET',
        headers: buildHeaders(false),
        credentials: token ? 'omit' : 'include',
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            t(
              'Unauthorized (401). Your session may have expired or the auth token is not being sent — please sign in again.',
            ),
          );
        }
        throw new Error(
          data?.message ??
            t('Failed to load cached layout ({{status}})', {
              status: response.status,
            }),
        );
      }
      if (!data?.available || !data?.layout) {
        throw new Error(
          data?.message ?? t('No cached report-layout.json is available yet.'),
        );
      }
      const loaded = data.layout as ReportLayoutJson;
      setLayout(loaded);
      const firstPage = loaded.pages[0];
      setSelectedPageName(firstPage?.name ?? '');
      setSelectedVisualId(firstPage?.visuals[0]?.id ?? '');
      setActiveTab('overview');
      setStatusMessage(t('Loaded latest report-layout.json from server cache.'));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingCached(false);
    }
  };

  const handleCopyJson = async () => {
    if (!layout) return;
    const serialized = JSON.stringify(layout, null, 2);
    try {
      await navigator.clipboard.writeText(serialized);
      setStatusMessage(t('Copied report-layout.json to clipboard.'));
    } catch {
      setErrorMessage(
        t('Unable to access clipboard automatically; copy from the JSON tab.'),
      );
    }
  };

  const handleDownloadJson = () => {
    if (!layout) return;
    const serialized = JSON.stringify(layout, null, 2);
    const blob = new Blob([serialized], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${layout.report.id || 'pbir-report'}-report-layout.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setStatusMessage(
      t('Downloaded {{fileName}}.', {
        fileName: `${layout.report.id || 'pbir-report'}-report-layout.json`,
      }),
    );
  };

  const activeLang = i18n.language || 'en';

  return (
    <div
      data-lang={activeLang}
      data-api-base={apiBaseUrl}
      className="min-h-screen bg-white text-slate-600"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Top Workspace Header & Navigation */}
        <div className="bg-white border border-yellow-500 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-slate-700 border border-indigo-500/30 font-medium">
                {t('Organization')}: {orgId || '—'}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-500 font-mono">{apiBaseUrl}</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-yellow-600">
              {t('PBIR + TMDL Layout Converter')}
            </h1>
            <p className="text-sm text-slate-600">
              {t(
                'Transform Power BI PBIR definitions and TMDL semantic models into a structured',
              )}{' '}
              <code className="text-slate-800">report-layout.json</code>{' '}
              {t('with binding resolution and governance insights.')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {orgId && (
              <Link
                to="/orgs/$orgId/dashboard"
                params={{ orgId }}
                className="px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-500 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
              >
                {t('Dashboard')}
              </Link>
            )}
            <button
              type="button"
              onClick={handleLoadLatestLayout}
              disabled={isLoadingCached || !orgId}
              className="px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-500 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
            >
              {isLoadingCached ? t('Loading...') : t('Load Cached Layout')}
            </button>
            <button
              type="button"
              onClick={handleValidate}
              disabled={isValidating || !orgId}
              className="px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-500 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
            >
              {isValidating ? t('Validating...') : t('Validate Source')}
            </button>
            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting || !orgId}
              className="px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-500 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
            >
              {isConverting ? t('Converting...') : t('Convert to report-layout.json')}
            </button>
          </div>
        </div>

        {/* Status & Error Banners */}
        {errorMessage && (
          <div className="rounded-xl bg-rose-950/80 border border-rose-500/70 px-4 py-3 text-sm text-rose-100 flex items-start justify-between gap-3">
            <div>
              <strong className="font-semibold">{t('Error')}:</strong> {errorMessage}
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-xs text-rose-200 hover:text-white underline shrink-0"
            >
              {t('Dismiss')}
            </button>
          </div>
        )}

        {statusMessage && !errorMessage && (
          <div className="rounded-xl bg-emerald-950/50 border border-emerald-700/60 px-4 py-3 text-sm text-emerald-200 flex items-center justify-between gap-3">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-xs text-emerald-300 hover:text-white underline shrink-0"
            >
              {t('Dismiss')}
            </button>
          </div>
        )}

        {/* Validation Summary Panel */}
        {validation && (
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-white">
                {t('Source Validation')}:{' '}
                <span
                  className={`ml-1 px-2 py-0.5 rounded text-xs font-mono ${
                    validation.valid
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                  }`}
                >
                  {validation.valid ? t('VALID') : t('INVALID')}
                </span>
              </div>
              <div className="text-xs text-slate-400">
                {t('Mode')}:{' '}
                <span className="text-slate-200 font-mono">{validation.mode}</span> •{' '}
                {t('Pages')}: <span className="text-slate-200">{validation.pageCount}</span> •{' '}
                {t('Visuals')}: <span className="text-slate-200">{validation.visualCount}</span> •{' '}
                {t('TMDL Files')}:{' '}
                <span className="text-slate-200">{validation.tmdlFileCount}</span>
              </div>
            </div>

            {validation.issues.length > 0 && (
              <ul className="space-y-1.5 text-xs">
                {validation.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${idx}`}
                    className="rounded-lg bg-slate-950 px-3 py-2 border border-slate-800 text-slate-300"
                  >
                    <span className="font-mono uppercase text-amber-300 mr-2">
                      [{issue.severity}] {issue.code}
                    </span>
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Main Workspace Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Source & Conversion Options */}
          <section className="lg:col-span-5 bg-white border border-yellow-500 rounded-xl p-5 space-y-4 h-fit">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
                {t('Source Configuration')}
              </h2>
              <div className="inline-flex rounded-lg bg-white p-1 border border-yellow-500">
                <button
                  type="button"
                  onClick={() => setMode('inline')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    mode === 'inline'
                      ? 'bg-yellow-600 text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t('Inline')}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('filesystem')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    mode === 'filesystem'
                      ? 'bg-yellow-600 text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t('Filesystem')}
                </button>
              </div>
            </div>

            {mode === 'filesystem' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('PBIR Report Path (.Report or PBIP directory) *')}
                  </label>
                  <input
                    type="text"
                    value={reportPath}
                    onChange={(e) => setReportPath(e.target.value)}
                    placeholder={t('projects/Sales.Report')}
                    className="w-full rounded-lg bg-white border border-yellow-500 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-yellow-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('Semantic Model / TMDL Path (optional)')}
                  </label>
                  <input
                    type="text"
                    value={semanticModelPath}
                    onChange={(e) => setSemanticModelPath(e.target.value)}
                    placeholder={t('projects/Sales.SemanticModel/definition')}
                    className="w-full rounded-lg bg-white border border-yellow-500 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-yellow-600"
                  />
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    {t('Inline PBIR + TMDL Payload (JSON)')}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setInlineJsonText(JSON.stringify(DEFAULT_SAMPLE_INLINE_PAYLOAD, null, 2))
                    }
                    className="text-xs text-yellow-700 hover:text-yellow-600"
                  >
                    {t('Reset Sample')}
                  </button>
                </div>
                <textarea
                  rows={15}
                  value={inlineJsonText}
                  onChange={(e) => setInlineJsonText(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-lg bg-white border border-yellow-500 p-3 font-mono text-xs text-slate-900 focus:outline-none focus:border-yellow-600"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Report ID Override')}
                </label>
                <input
                  type="text"
                  value={reportId}
                  onChange={(e) => setReportId(e.target.value)}
                  placeholder={t('Sales-exec-report')}
                  className="w-full rounded-lg bg-white border border-yellow-500 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-yellow-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Report Name Override')}
                </label>
                <input
                  type="text"
                  value={reportName}
                  onChange={(e) => setReportName(e.target.value)}
                  placeholder={t('Executive Sales Layout')}
                  className="w-full rounded-lg bg-white border border-yellow-500 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-yellow-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSemanticDetails}
                  onChange={(e) => setIncludeSemanticDetails(e.target.checked)}
                  className="rounded border-slate-400 bg-white text-yellow-600 focus:ring-yellow-500"
                />
                {t('Include Semantic Model')}
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                  className="rounded border-slate-400 bg-white text-yellow-600 focus:ring-yellow-500"
                />
                {t('Include Diagnostics')}
              </label>
            </div>
          </section>

          {/* Right Column: Converted Layout Inspector */}
          <section className="lg:col-span-7 bg-white border border-yellow-500 rounded-xl p-5 space-y-4">
            {!layout ? (
              <div className="min-h-96 flex flex-col items-center justify-center text-center p-8 border border-dashed border-yellow-500 rounded-xl">
                <div className="text-base font-semibold text-slate-800">
                  {t('Ready to generate')}{' '}
                  <code className="text-slate-900">report-layout.json</code>
                </div>
                <p className="text-sm text-slate-600 max-w-md mt-2">
                  {t('Run')}{' '}
                  <strong className="text-slate-800">
                    {t('Convert to report-layout.json')}
                  </strong>{' '}
                  {t(
                    'using your inline PBIR + TMDL definition or filesystem path, or load the latest layout from cache.',
                  )}
                </p>
              </div>
            ) : (
              <>
                {/* KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      {t('Pages')}
                    </div>
                    <div className="text-xl font-bold text-white mt-0.5">
                      {layout.pages.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      {t('Visuals')}
                    </div>
                    <div className="text-xl font-bold text-white mt-0.5">
                      {totalVisuals}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      {t('TMDL Measures')}
                    </div>
                    <div className="text-xl font-bold text-indigo-300 mt-0.5">
                      {layout.semanticModel?.totalMeasures ?? 0}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      {t('Diagnostics')}
                    </div>
                    <div className="text-xl font-bold text-amber-300 mt-0.5">
                      {layout.diagnostics?.length ?? 0}
                    </div>
                  </div>
                </div>

                {/* View Tabs & Export Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: 'overview', label: t('Overview') },
                        {
                          id: 'pages',
                          label: `${t('Pages')} (${layout.pages.length})`,
                        },
                        {
                          id: 'semantic',
                          label: `${t('Semantic')} (${layout.semanticModel?.tables.length ?? 0})`,
                        },
                        { id: 'governance', label: t('Governance') },
                        { id: 'json', label: t('JSON') },
                      ] as Array<{ id: ActiveTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          activeTab === tab.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 transition-colors"
                    >
                      {t('Copy JSON')}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadJson}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white transition-colors"
                    >
                      {t('Download JSON')}
                    </button>
                  </div>
                </div>

                {/* Overview Tab */}
                {activeTab === 'overview' && (
                  <div className="space-y-4">
                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2.5">
                      <div className="text-sm font-semibold text-white">
                        {t('Report Summary')}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
                        <div>
                          <span className="text-slate-500">{t('Report ID')}:</span>{' '}
                          <span className="font-mono">{layout.report.id}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">{t('Report Name')}:</span>{' '}
                          {layout.report.name}
                        </div>
                        <div>
                          <span className="text-slate-500">{t('Active Page')}:</span>{' '}
                          {layout.report.activePageName ?? t('Default')}
                        </div>
                        <div>
                          <span className="text-slate-500">{t('Default Canvas')}:</span>{' '}
                          {layout.report.defaultCanvas.width} × {layout.report.defaultCanvas.height}
                        </div>
                        <div>
                          <span className="text-slate-500">{t('Theme')}:</span>{' '}
                          {layout.report.themeName ?? t('Standard')}
                        </div>
                        <div>
                          <span className="text-slate-500">{t('Bookmarks')}:</span>{' '}
                          {layout.bookmarks.length}
                        </div>
                      </div>
                    </div>

                    {layout.diagnostics && layout.diagnostics.length > 0 && (
                      <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                          {t('Layout & Binding Diagnostics')} ({layout.diagnostics.length})
                        </div>
                        <ul className="space-y-1.5 text-xs">
                          {layout.diagnostics.map((d, i) => (
                            <li
                              key={`${d.code}-${i}`}
                              className="rounded-lg bg-slate-900 px-3 py-2 border border-slate-800 text-slate-300"
                            >
                              <span className="font-mono text-amber-300 mr-2">[{d.code}]</span>
                              {d.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* Pages & Spatial Preview Tab */}
                {activeTab === 'pages' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {layout.pages.map((p) => (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() => setSelectedPageName(p.name)}
                          className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                            activePage?.name === p.name
                              ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200 font-semibold'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {p.ordinal + 1}. {p.displayName} ({p.visuals.length})
                        </button>
                      ))}
                    </div>

                    {activePage && (
                      <div className="space-y-4">
                        {/* Proportional Canvas Wireframe */}
                        <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2.5">
                          <div className="flex items-center justify-between text-xs text-slate-400">
                            <span>
                              {t('Canvas Wireframe')}:{' '}
                              <strong className="text-slate-200">{activePage.displayName}</strong>
                            </span>
                            <span className="font-mono">
                              {activePage.width} × {activePage.height} {t('px')}
                            </span>
                          </div>

                          <div
                            className="relative w-full bg-slate-900/90 border border-slate-700/80 rounded-lg overflow-hidden"
                            style={{
                              aspectRatio: `${Math.max(activePage.width, 320)} / ${Math.max(
                                activePage.height,
                                180,
                              )}`,
                            }}
                          >
                            {activePage.visuals.map((v) => {
                              const leftPct = Math.max(
                                0,
                                Math.min(100, (v.position.x / Math.max(activePage.width, 1)) * 100),
                              );
                              const topPct = Math.max(
                                0,
                                Math.min(100, (v.position.y / Math.max(activePage.height, 1)) * 100),
                              );
                              const widthPct = Math.max(
                                2,
                                Math.min(
                                  100 - leftPct,
                                  (v.position.width / Math.max(activePage.width, 1)) * 100,
                                ),
                              );
                              const heightPct = Math.max(
                                4,
                                Math.min(
                                  100 - topPct,
                                  (v.position.height / Math.max(activePage.height, 1)) * 100,
                                ),
                              );
                              const isSelected = selectedVisual?.id === v.id;

                              return (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() => setSelectedVisualId(v.id)}
                                  style={{
                                    left: `${leftPct}%`,
                                    top: `${topPct}%`,
                                    width: `${widthPct}%`,
                                    height: `${heightPct}%`,
                                    zIndex: v.position.z + 1,
                                  }}
                                  className={`absolute rounded border text-left p-1.5 transition-colors overflow-hidden ${
                                    isSelected
                                      ? 'bg-indigo-600/35 border-indigo-400 text-white'
                                      : 'bg-slate-800/85 hover:bg-slate-800 border-slate-600 text-slate-200'
                                  }`}
                                >
                                  <div className="text-[10px] font-semibold truncate">{v.name}</div>
                                  <div className="text-[9px] font-mono text-indigo-200 truncate">
                                    {v.visualType}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Visuals List & Bindings */}
                        <div className="space-y-2">
                          {activePage.visuals.length === 0 ? (
                            <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 text-xs text-slate-500">
                              {t('No visuals defined on this page.')}
                            </div>
                          ) : (
                            activePage.visuals.map((v) => (
                              <div
                                key={v.id}
                                onClick={() => setSelectedVisualId(v.id)}
                                className={`rounded-lg bg-slate-950 border p-3 space-y-2 cursor-pointer transition-colors ${
                                  selectedVisual?.id === v.id
                                    ? 'border-indigo-500'
                                    : 'border-slate-800 hover:border-slate-700'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-sm font-medium text-white">
                                    {v.name}{' '}
                                    <span className="ml-2 px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 text-xs font-mono">
                                      {v.visualType}
                                    </span>
                                  </div>
                                  <div className="text-xs font-mono text-slate-400">
                                    ({v.position.x}, {v.position.y}) • {v.position.width}×
                                    {v.position.height} • z:{v.position.z}
                                  </div>
                                </div>

                                {v.bindings.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {v.bindings.map((b, bIdx) => (
                                      <span
                                        key={`${b.role}-${b.property}-${bIdx}`}
                                        className={`px-2 py-0.5 rounded text-xs font-mono border ${
                                          b.resolvedInModel
                                            ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                                            : 'bg-amber-950/60 border-amber-700/60 text-amber-200'
                                        }`}
                                      >
                                        {b.role}: {b.entity ? `${b.entity}.` : ''}
                                        {b.property ?? t('unknown')} ({b.fieldType})
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Semantic Model Tab */}
                {activeTab === 'semantic' && (
                  <div className="space-y-3">
                    {!layout.semanticModel ? (
                      <div className="text-xs text-slate-400 p-4 rounded-lg bg-slate-950 border border-slate-800">
                        {t('Semantic model summary was omitted from the conversion output.')}
                      </div>
                    ) : (
                      layout.semanticModel.tables.map((tbl) => (
                        <div
                          key={tbl.name}
                          className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <div className="font-semibold text-white text-sm">{tbl.name}</div>
                            <div className="text-xs text-slate-400">
                              {tbl.columns.length} {t('columns')} • {tbl.measures.length}{' '}
                              {t('measures')}
                            </div>
                          </div>
                          {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
                          {tbl.columns.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {tbl.columns.map((c) => (
                                <span
                                  key={c.name}
                                  className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-xs font-mono text-slate-300"
                                >
                                  {c.name}
                                  {c.dataType ? `: ${c.dataType}` : ''}
                                </span>
                              ))}
                            </div>
                          )}

                          {tbl.measures.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {tbl.measures.map((m) => (
                                <div
                                  key={m.name}
                                  className="rounded-lg bg-slate-900 border border-slate-800 p-2.5 text-xs"
                                >
                                  <div className="font-mono text-indigo-300 font-semibold">
                                    [{m.name}]
                                    {m.formatString ? (
                                      <span className="ml-2 text-slate-400 font-normal">
                                        ({m.formatString})
                                      </span>
                                    ) : null}
                                  </div>
                                  <pre className="mt-1 text-slate-300 overflow-x-auto whitespace-pre-wrap font-mono">
                                    {m.expression}
                                  </pre>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Governance Tab */}
                {activeTab === 'governance' && (
                  <div className="space-y-3 text-xs">
                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                      <div className="font-semibold text-white text-sm">
                        {t('Table Usage')}
                      </div>
                      {Object.keys(layout.governanceIndex.tableUsage).length === 0 ? (
                        <div className="text-slate-500">
                          {t('No table references detected.')}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {Object.entries(layout.governanceIndex.tableUsage).map(([tbl, info]) => (
                            <div
                              key={tbl}
                              className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2 border border-slate-800"
                            >
                              <span className="font-mono text-slate-200">{tbl}</span>
                              <span className="text-slate-400">
                                {info.visualCount} {t('visuals across')} {info.pageCount}{' '}
                                {t('page(s)')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                      <div className="font-semibold text-amber-300 text-sm">
                        {t('Unreferenced TMDL Measures')} (
                        {layout.governanceIndex.unreferencedMeasures.length})
                      </div>
                      {layout.governanceIndex.unreferencedMeasures.length === 0 ? (
                        <div className="text-emerald-400">
                          {t('All parsed measures are referenced by at least one visual.')}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {layout.governanceIndex.unreferencedMeasures.map((m) => (
                            <span
                              key={m}
                              className="px-2.5 py-1 rounded-lg bg-amber-950/60 border border-amber-700/60 font-mono text-amber-200"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Raw JSON Tab */}
                {activeTab === 'json' && (
                  <pre className="rounded-lg bg-slate-950 border border-slate-800 p-4 font-mono text-xs text-slate-200 overflow-auto whitespace-pre max-h-144">
                    {JSON.stringify(layout, null, 2)}
                  </pre>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
