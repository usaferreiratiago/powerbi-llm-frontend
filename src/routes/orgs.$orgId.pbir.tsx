import React, { useMemo, useState } from 'react';
import { useParams } from '@tanstack/react-router';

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
  const envUrl =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL ??
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_BACKEND_URL;
  return (envUrl && envUrl.trim().length > 0 ? envUrl : 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );
}

export default function OrgsPbirRoute() {
  const params = useParams({ strict: false }) as { orgId?: string };
  const orgId = params?.orgId ?? 'default-org';
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(), []);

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
  const [layout, setLayout] = useState<ReportLayoutJson | null>(null);
  const [validation, setValidation] = useState<ValidationResponse | null>(null);
  const [isConverting, setIsConverting] = useState<boolean>(false);
  const [isValidating, setIsValidating] = useState<boolean>(false);
  const [isLoadingCached, setIsLoadingCached] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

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
        throw new Error('Please enter a PBIR report path (.Report folder or PBIP directory).');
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
        throw new Error('Inline PBIR + TMDL payload is not valid JSON.');
      }
      base.inline = parsedInline;
    }

    return base;
  };

  const handleConvert = async () => {
    setErrorMessage(null);
    setCopyFeedback(null);
    setIsConverting(true);
    try {
      const payload = buildRequestPayload();
      const response = await fetch(`${apiBaseUrl}/pbir/convert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-org-id': orgId,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        const msg = Array.isArray(data?.message)
          ? data.message.join(', ')
          : data?.message ?? `Conversion failed with status ${response.status}`;
        throw new Error(msg);
      }

      const converted = data as ReportLayoutJson;
      setLayout(converted);
      setSelectedPageName(converted.pages[0]?.name ?? '');
      setActiveTab('overview');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsConverting(false);
    }
  };

  const handleValidate = async () => {
    setErrorMessage(null);
    setIsValidating(true);
    try {
      const payload = buildRequestPayload();
      const response = await fetch(`${apiBaseUrl}/pbir/validate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-org-id': orgId,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        const msg = Array.isArray(data?.message)
          ? data.message.join(', ')
          : data?.message ?? `Validation failed with status ${response.status}`;
        throw new Error(msg);
      }

      setValidation(data as ValidationResponse);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsValidating(false);
    }
  };

  const handleLoadLatestLayout = async () => {
    setErrorMessage(null);
    setIsLoadingCached(true);
    try {
      const response = await fetch(`${apiBaseUrl}/pbir/layout`, {
        headers: { 'x-org-id': orgId },
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message ?? `Failed to load cached layout (${response.status})`);
      }
      if (!data?.available || !data?.layout) {
        throw new Error(data?.message ?? 'No cached report-layout.json available on server.');
      }
      const loaded = data.layout as ReportLayoutJson;
      setLayout(loaded);
      setSelectedPageName(loaded.pages[0]?.name ?? '');
      setActiveTab('overview');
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
      setCopyFeedback('Copied report-layout.json to clipboard.');
    } catch {
      setCopyFeedback('Clipboard unavailable; select and copy from the JSON tab.');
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
  };

  const activePage: LayoutPageNode | undefined = useMemo(() => {
    if (!layout || layout.pages.length === 0) return undefined;
    return layout.pages.find((p) => p.name === selectedPageName) ?? layout.pages[0];
  }, [layout, selectedPageName]);

  const totalVisuals = useMemo(
    () => layout?.pages.reduce((sum, p) => sum + p.visuals.length, 0) ?? 0,
    [layout],
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-indigo-400 font-semibold">
              Organization: {orgId} • Power BI PBIR + TMDL
            </div>
            <h1 className="text-2xl font-bold text-white mt-1">
              PBIR + TMDL to <code className="text-indigo-300">report-layout.json</code> Converter
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Parse PBIR report definitions and TMDL semantic models into a unified layout,
              binding, and governance artifact.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadLatestLayout}
              disabled={isLoadingCached}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium border border-slate-700 disabled:opacity-50"
            >
              {isLoadingCached ? 'Loading...' : 'Load Cached Layout'}
            </button>
            <button
              type="button"
              onClick={handleValidate}
              disabled={isValidating}
              className="px-3 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-200 text-sm font-medium border border-amber-500/40 disabled:opacity-50"
            >
              {isValidating ? 'Validating...' : 'Validate Source'}
            </button>
            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow disabled:opacity-50"
            >
              {isConverting ? 'Converting...' : 'Convert to report-layout.json'}
            </button>
          </div>
        </header>

        {/* Feedback Banners */}
        {errorMessage && (
          <div className="rounded-lg bg-rose-950/60 border border-rose-700/70 p-4 text-sm text-rose-200">
            <strong className="font-semibold">Error:</strong> {errorMessage}
          </div>
        )}
        {copyFeedback && (
          <div className="rounded-lg bg-emerald-950/60 border border-emerald-700/70 p-3 text-sm text-emerald-200">
            {copyFeedback}
          </div>
        )}
        {validation && (
          <div className="rounded-lg bg-slate-900 border border-slate-800 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">
                Validation Result:{' '}
                <span className={validation.valid ? 'text-emerald-400' : 'text-rose-400'}>
                  {validation.valid ? 'VALID' : 'INVALID'}
                </span>
              </div>
              <div className="text-xs text-slate-400">
                Pages: {validation.pageCount} • Visuals: {validation.visualCount} • TMDL Files:{' '}
                {validation.tmdlFileCount}
              </div>
            </div>
            {validation.issues.length > 0 && (
              <ul className="space-y-1 text-xs">
                {validation.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${idx}`}
                    className="rounded bg-slate-950 px-3 py-2 border border-slate-800 text-slate-300"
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

        {/* Source Configuration Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Source Configuration</h2>
              <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setMode('inline')}
                  className={`px-3 py-1 rounded-md text-xs font-medium ${
                    mode === 'inline'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Inline Payload
                </button>
                <button
                  type="button"
                  onClick={() => setMode('filesystem')}
                  className={`px-3 py-1 rounded-md text-xs font-medium ${
                    mode === 'filesystem'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Filesystem Path
                </button>
              </div>
            </div>

            {mode === 'filesystem' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    PBIR Report Path (.Report or PBIP directory) *
                  </label>
                  <input
                    type="text"
                    value={reportPath}
                    onChange={(e) => setReportPath(e.target.value)}
                    placeholder="/home/vboxuser/projects/Sales.Report"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Semantic Model / TMDL Path (optional)
                  </label>
                  <input
                    type="text"
                    value={semanticModelPath}
                    onChange={(e) => setSemanticModelPath(e.target.value)}
                    placeholder="/home/vboxuser/projects/Sales.SemanticModel/definition"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-300">
                    Inline PBIR + TMDL JSON
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setInlineJsonText(JSON.stringify(DEFAULT_SAMPLE_INLINE_PAYLOAD, null, 2))
                    }
                    className="text-xs text-indigo-400 hover:text-indigo-300"
                  >
                    Reset Sample
                  </button>
                </div>
                <textarea
                  rows={14}
                  value={inlineJsonText}
                  onChange={(e) => setInlineJsonText(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 font-mono text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Report ID Override
                </label>
                <input
                  type="text"
                  value={reportId}
                  onChange={(e) => setReportId(e.target.value)}
                  placeholder="sales-exec-report"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Report Name Override
                </label>
                <input
                  type="text"
                  value={reportName}
                  onChange={(e) => setReportName(e.target.value)}
                  placeholder="Executive Sales Layout"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSemanticDetails}
                  onChange={(e) => setIncludeSemanticDetails(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-600"
                />
                Include Semantic Details
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-600"
                />
                Include Layout Diagnostics
              </label>
            </div>
          </div>

          {/* Output Viewer */}
          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            {!layout ? (
              <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center p-6 border border-dashed border-slate-800 rounded-lg">
                <div className="text-base font-semibold text-slate-200">
                  No <code className="text-indigo-300">report-layout.json</code> generated yet
                </div>
                <p className="text-sm text-slate-400 max-w-md mt-2">
                  Configure an inline PBIR/TMDL payload or filesystem path on the left and click{' '}
                  <strong className="text-slate-200">Convert to report-layout.json</strong>, or
                  load the latest cached layout from the server.
                </p>
              </div>
            ) : (
              <>
                {/* Top Summary KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase text-slate-400">Pages</div>
                    <div className="text-xl font-bold text-white mt-0.5">{layout.pages.length}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase text-slate-400">Visuals</div>
                    <div className="text-xl font-bold text-white mt-0.5">{totalVisuals}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase text-slate-400">TMDL Measures</div>
                    <div className="text-xl font-bold text-indigo-300 mt-0.5">
                      {layout.semanticModel?.totalMeasures ?? 0}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <div className="text-[11px] uppercase text-slate-400">Diagnostics</div>
                    <div className="text-xl font-bold text-amber-300 mt-0.5">
                      {layout.diagnostics?.length ?? 0}
                    </div>
                  </div>
                </div>

                {/* Action Bar + Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: 'overview', label: 'Overview' },
                        { id: 'pages', label: `Pages (${layout.pages.length})` },
                        {
                          id: 'semantic',
                          label: `Semantic (${layout.semanticModel?.tables.length ?? 0})`,
                        },
                        { id: 'governance', label: 'Governance' },
                        { id: 'json', label: 'Raw JSON' },
                      ] as Array<{ id: ActiveTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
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
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
                    >
                      Copy JSON
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadJson}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                    >
                      Download .json
                    </button>
                  </div>
                </div>

                {/* Tab 1: Overview */}
                {activeTab === 'overview' && (
                  <div className="space-y-4 text-sm">
                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                      <div className="font-semibold text-white">Report Metadata</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300">
                        <div>
                          <span className="text-slate-500">ID:</span> {layout.report.id}
                        </div>
                        <div>
                          <span className="text-slate-500">Name:</span> {layout.report.name}
                        </div>
                        <div>
                          <span className="text-slate-500">Active Page:</span>{' '}
                          {layout.report.activePageName ?? 'N/A'}
                        </div>
                        <div>
                          <span className="text-slate-500">Canvas:</span>{' '}
                          {layout.report.defaultCanvas.width} × {layout.report.defaultCanvas.height}
                        </div>
                        <div>
                          <span className="text-slate-500">Theme:</span>{' '}
                          {layout.report.themeName ?? 'Default'}
                        </div>
                        <div>
                          <span className="text-slate-500">Generated At:</span>{' '}
                          {new Date(layout.generatedAt).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {layout.diagnostics && layout.diagnostics.length > 0 && (
                      <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                        <div className="font-semibold text-amber-300 text-xs uppercase tracking-wider">
                          Diagnostics ({layout.diagnostics.length})
                        </div>
                        <ul className="space-y-1.5 text-xs">
                          {layout.diagnostics.map((d, i) => (
                            <li
                              key={`${d.code}-${i}`}
                              className="rounded bg-slate-900 px-3 py-2 border border-slate-800 text-slate-300"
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

                {/* Tab 2: Pages & Visuals */}
                {activeTab === 'pages' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {layout.pages.map((p) => (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() => setSelectedPageName(p.name)}
                          className={`px-3 py-1.5 rounded-lg text-xs border ${
                            activePage?.name === p.name
                              ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200 font-semibold'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {p.ordinal + 1}. {p.displayName} ({p.visuals.length})
                        </button>
                      ))}
                    </div>

                    {activePage ? (
                      <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>
                            Page Name: <code className="text-slate-200">{activePage.name}</code>
                          </span>
                          <span>
                            Size: {activePage.width} × {activePage.height}
                          </span>
                        </div>

                        {activePage.visuals.length === 0 ? (
                          <div className="text-xs text-slate-500 py-4">
                            No visuals found on this page.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {activePage.visuals.map((v) => (
                              <div
                                key={v.id}
                                className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-2"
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
                                        {b.property ?? 'unknown'} ({b.fieldType})
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}

                {/* Tab 3: Semantic Model */}
                {activeTab === 'semantic' && (
                  <div className="space-y-3">
                    {!layout.semanticModel ? (
                      <div className="text-xs text-slate-400 p-4 rounded-lg bg-slate-950 border border-slate-800">
                        Semantic model details were not included in this conversion.
                      </div>
                    ) : (
                      layout.semanticModel.tables.map((tbl) => (
                        <div
                          key={tbl.name}
                          className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <div className="font-semibold text-white text-sm">{tbl.name}</div>
                            <div className="text-xs text-slate-400">
                              {tbl.columns.length} columns • {tbl.measures.length} measures
                            </div>
                          </div>
                          {tbl.measures.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {tbl.measures.map((m) => (
                                <div
                                  key={m.name}
                                  className="rounded bg-slate-900 border border-slate-800 p-2.5 text-xs"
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

                {/* Tab 4: Governance */}
                {activeTab === 'governance' && (
                  <div className="space-y-3 text-xs">
                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                      <div className="font-semibold text-white text-sm">Table Usage</div>
                      {Object.keys(layout.governanceIndex.tableUsage).length === 0 ? (
                        <div className="text-slate-500">No table references detected.</div>
                      ) : (
                        <div className="space-y-1.5">
                          {Object.entries(layout.governanceIndex.tableUsage).map(([tbl, info]) => (
                            <div
                              key={tbl}
                              className="flex items-center justify-between rounded bg-slate-900 px-3 py-2 border border-slate-800"
                            >
                              <span className="font-mono text-slate-200">{tbl}</span>
                              <span className="text-slate-400">
                                {info.visualCount} visuals across {info.pageCount} page(s)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2">
                      <div className="font-semibold text-amber-300 text-sm">
                        Unreferenced TMDL Measures ({layout.governanceIndex.unreferencedMeasures.length})
                      </div>
                      {layout.governanceIndex.unreferencedMeasures.length === 0 ? (
                        <div className="text-emerald-400">
                          All parsed measures are referenced by at least one visual.
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {layout.governanceIndex.unreferencedMeasures.map((m) => (
                            <span
                              key={m}
                              className="px-2.5 py-1 rounded bg-amber-950/60 border border-amber-700/60 font-mono text-amber-200"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Tab 5: Raw JSON */}
                {activeTab === 'json' && (
                  <pre className="rounded-lg bg-slate-950 border border-slate-800 p-4 font-mono text-xs text-slate-200 overflow-auto max-h-[520px]">
                    {JSON.stringify(layout, null, 2)}
                  </pre>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
