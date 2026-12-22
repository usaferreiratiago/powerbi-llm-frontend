// src/routes/orgs.$orgId.report.tsx
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast as sonnerToast } from "sonner";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import i18n from "@/i18n";
import { session, type Role } from "@/lib/api";

export const Route = createFileRoute("/orgs/$orgId/report")({
  component: ReportBuilderRouteComponent,
});

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL = "https://powerbi-llm.vercel.app/api/v1";

function resolveApiBaseUrl(): string {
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

const API_BASE_URL = resolveApiBaseUrl();

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type TmdlSourceInput = {
  fileName: string;
  content: string;
};

type FabricPosition = {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  tabOrder?: number;
};

type FabricVisualContainer = {
  $schema: string;
  name: string;
  position: FabricPosition;
  visual: {
    visualType:
      | "card"
      | "kpi"
      | "lineChart"
      | "clusteredColumnChart"
      | "clusteredBarChart"
      | "tableEx";
    title?: string;
    subtitle?: string;
    queryBindings: {
      measures: {
        table: string;
        field: string;
        role: "value" | "kpiValue" | "column";
      }[];
      categories: {
        table: string;
        field: string;
        role: "category" | "axis" | "row";
      }[];
    };
    objects?: Record<string, unknown>;
  };
  howCreated?: string;
};

type FabricPageDefinition = {
  $schema: string;
  name: string;
  displayName: string;
  width: number;
  height: number;
  displayOption: "FitToPage" | "FitToWidth" | "ActualSize";
  visualContainers: FabricVisualContainer[];
};

type FabricBookmarkDefinition = {
  $schema: string;
  name: string;
  displayName: string;
  explorationState: {
    activeSection: string;
    sections: Record<
      string,
      {
        visualContainers: Record<
          string,
          {
            singleVisual?: {
              display?: { mode: "visible" | "hidden" };
            };
          }
        >;
      }
    >;
  };
};

type FabricPagesMetadata = {
  $schema: string;
  pageOrder: string[];
  activePageName: string;
  defaultDisplayOption?: "FitToPage" | "FitToWidth" | "ActualSize";
};

type FabricDefinitionProperties = {
  $schema: string;
  version: string;
  reportName: string;
  artifactType: "dashboard" | "report";
  semanticModel: {
    $schema: string;
    semanticModelId: string | null;
    tablesReferenced: string[];
    measuresReferenced: string[];
    columnsReferenced: string[];
  };
  generatedByAi: boolean;
};

type GeneratedReportLayoutResponse = {
  generatedAt: string;
  artifactType: "dashboard" | "report";
  reportName: string;
  organizationId: string | null;
  semanticModelId: string | null;
  aiUsed: boolean;
  summary: string;
  extractedMetadata: {
    tables: string[];
    measures: {
      name: string;
      table: string;
      expression: string | null;
      description: string | null;
    }[];
    columns: {
      name: string;
      table: string;
      dataType: string | null;
      description: string | null;
    }[];
  };
  definitionProperties: FabricDefinitionProperties;
  pagesMetadata: FabricPagesMetadata;
  pages: FabricPageDefinition[];
  bookmarks: FabricBookmarkDefinition[];
};

type TmdlDocRecord = {
  id: string;
  name: string;
  tableName?: string | null;
  rawContent?: string | null;
  enrichedContent?: string | null;
  status?: string | null;
};

/* -------------------------------------------------------------------------- */
/* Defaults & Helpers                                                         */
/* -------------------------------------------------------------------------- */

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options });

const SAMPLE_TMDL = `table FactOrders
\tdescription: "Completed customer orders and revenue fact table."
\tcolumn OrderDate
\t\tdataType: dateTime
\tcolumn Region
\t\tdataType: string
\tmeasure TotalRevenue = SUM(FactOrders[OrderAmount])
\t\tdescription: "Total revenue across orders."
\tmeasure OrderCount = COUNT(FactOrders[OrderId])
\t\tdescription: "Total count of orders."`;

const DEFAULT_PROMPT =
  "Create an executive dashboard tracking TotalRevenue and OrderCount over OrderDate and by Region.";

async function generateReportLayoutRequest(payload: {
  prompt: string;
  artifactType: "dashboard" | "report";
  organizationId: string;
  semanticModelId?: string;
  reportName?: string;
  tmdlFiles: TmdlSourceInput[];
  useAi: boolean;
  includeBookmarks: boolean;
}): Promise<GeneratedReportLayoutResponse> {
  const token = session.getToken();
  const res = await fetch(`${API_BASE_URL}/reports/generate`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: token ? "omit" : "include",
    cache: "no-store",
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let message =
      res.statusText ||
      tNonHook("Request failed ({{status}})", { status: res.status });
    try {
      const errBody = (await res.json()) as { message?: string | string[] };
      if (errBody.message) {
        message = Array.isArray(errBody.message)
          ? errBody.message.join(", ")
          : errBody.message;
      }
    } catch {
      // Ignore non-JSON error payload
    }
    throw new Error(message);
  }

  return (await res.json()) as GeneratedReportLayoutResponse;
}

/* -------------------------------------------------------------------------- */
/* Page Component                                                             */
/* -------------------------------------------------------------------------- */

function ReportBuilderRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t("Language set to")} ${t(option.label)}`);
      }}
    >
      <ReportBuilderPage />
    </LanguageCookieProvider>
  );
}

function ReportBuilderPage() {
  const { t } = useTranslation();
  const { orgId } = Route.useParams() as { orgId: string; role?: Role };

  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [artifactType, setArtifactType] = useState<"dashboard" | "report">(
    "dashboard",
  );
  const [reportName, setReportName] = useState("");
  const [semanticModelId, setSemanticModelId] = useState("");
  const [fileName, setFileName] = useState("tables/FactOrders.tmdl");
  const [tmdlContent, setTmdlContent] = useState(SAMPLE_TMDL);
  const [useAi, setUseAi] = useState(true);
  const [includeBookmarks, setIncludeBookmarks] = useState(true);

  const [savedDocs, setSavedDocs] = useState<TmdlDocRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState("");
  const [loadingDocs, setLoadingDocs] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [layoutResult, setLayoutResult] =
    useState<GeneratedReportLayoutResponse | null>(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [showRawJson, setShowRawJson] = useState(false);

  const loadTmdlDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const token = session.getToken();
      const res = await fetch(
        `${API_BASE_URL}/organizations/${encodeURIComponent(orgId)}/tmdl`,
        {
          headers: {
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: token ? "omit" : "include",
          cache: "no-store",
        },
      );
      if (res.ok) {
        const data = (await res.json()) as TmdlDocRecord[];
        setSavedDocs(Array.isArray(data) ? data : []);
      }
    } catch {
      // Keep current list on transient error
    } finally {
      setLoadingDocs(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadTmdlDocuments();
  }, [loadTmdlDocuments]);

  const handleSelectSavedDoc = (docId: string) => {
    setSelectedDocId(docId);
    const doc = savedDocs.find((d) => d.id === docId);
    if (!doc) return;
    setFileName(doc.name || "table.tmdl");
    const preferredContent = doc.enrichedContent || doc.rawContent || "";
    if (preferredContent) {
      setTmdlContent(preferredContent);
    }
  };

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      setFileName(file.name);
      setTmdlContent(text);
    };
    reader.readAsText(file);
  };

  const handleGenerate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (generating) return;

    if (!prompt.trim()) {
      setErrorMessage(
        t("Enter a prompt describing the dashboard or report."),
      );
      return;
    }

    setGenerating(true);
    setErrorMessage(null);
    setActivePageIndex(0);

    try {
      const normalizedFileName = fileName.trim() || "model.tmdl";
      const response = await generateReportLayoutRequest({
        prompt: prompt.trim(),
        artifactType,
        organizationId: orgId,
        ...(reportName.trim() ? { reportName: reportName.trim() } : {}),
        ...(semanticModelId.trim()
          ? { semanticModelId: semanticModelId.trim() }
          : {}),
        tmdlFiles: tmdlContent.trim()
          ? [{ fileName: normalizedFileName, content: tmdlContent }]
          : [],
        useAi,
        includeBookmarks,
      });
      setLayoutResult(response);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t("Failed to generate report layout."),
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadJson = () => {
    if (!layoutResult) return;
    const blob = new Blob([JSON.stringify(layoutResult, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const slug = layoutResult.reportName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    link.href = url;
    link.download = `${slug || "fabric-report"}-layout.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const activePage =
    layoutResult?.pages[activePageIndex] ?? layoutResult?.pages[0] ?? null;

  const activeLang = i18n.language || "en";

  const inputClass =
    "w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700";
  const codeAreaClass =
    "h-56 w-full rounded-md border border-neutral-300 bg-neutral-50 p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950";

  return (
    <div data-lang={activeLang} data-api-base={API_BASE_URL} className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("AI Fabric Report & Dashboard Layout Generator")}
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              "Generate Microsoft Fabric report pages, visual containers, bookmarks, and definition metadata automatically from TMDL models and natural-language prompts.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTmdlDocuments()}
            disabled={loadingDocs || generating}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {loadingDocs ? t("Refreshing...") : t("Refresh TMDL Docs")}
          </button>
        </div>
      </header>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleGenerate} className="space-y-6">
        <section className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-5 sm:grid-cols-4 dark:border-neutral-800">
          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t("Artifact Type")}</span>
            <select
              value={artifactType}
              onChange={(e) =>
                setArtifactType(e.target.value as "dashboard" | "report")
              }
              className={inputClass}
            >
              <option value="dashboard">{t("Dashboard")}</option>
              <option value="report">{t("Report")}</option>
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Report / Dashboard Name")}
            </span>
            <input
              value={reportName}
              onChange={(e) => setReportName(e.target.value)}
              placeholder={t("Auto-derived if blank")}
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Semantic Model ID (Optional)")}
            </span>
            <input
              value={semanticModelId}
              onChange={(e) => setSemanticModelId(e.target.value)}
              placeholder={t("model-id")}
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Stored TMDL Document")}
            </span>
            <select
              value={selectedDocId}
              onChange={(e) => handleSelectSavedDoc(e.target.value)}
              className={inputClass}
            >
              <option value="">{t("— Sample / Custom —")}</option>
              {savedDocs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name} ({doc.status ?? t("RAW")})
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="space-y-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <label className="block text-xs">
            <span className="mb-1 block text-sm font-semibold">
              {t("Dashboard or Report Prompt")}
            </span>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              className={inputClass}
              placeholder={t(
                "Describe the KPIs, charts, dimensions, and layout goals...",
              )}
            />
          </label>
        </section>

        <section className="space-y-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold">
                {t("TMDL Definition Source")}
              </h2>
              <input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                aria-label={t("TMDL file name")}
                className="rounded border border-neutral-300 bg-transparent px-2 py-1 font-mono text-xs dark:border-neutral-700"
              />
            </div>

            <label className="cursor-pointer rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
              {t("Upload .tmdl")}
              <input
                type="file"
                accept=".tmdl,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
          <textarea
            value={tmdlContent}
            onChange={(e) => setTmdlContent(e.target.value)}
            spellCheck={false}
            className={codeAreaClass}
          />
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
              />
              <span>{t("Use AI layout planner (with heuristic fallback)")}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={includeBookmarks}
                onChange={(e) => setIncludeBookmarks(e.target.checked)}
              />
              <span>{t("Generate Fabric bookmarks")}</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={generating}
            className="rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {generating
              ? t("Generating Layout...")
              : t("Generate Fabric Layout")}
          </button>
        </div>
      </form>

      {layoutResult && (
        <section className="space-y-6 border-t border-neutral-200 pt-8 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold">
                  {layoutResult.reportName}
                </h2>
                <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs uppercase dark:bg-neutral-800">
                  {layoutResult.artifactType}
                </span>
                <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs dark:bg-neutral-800">
                  {layoutResult.aiUsed
                    ? t("AI Plan")
                    : t("TMDL Heuristic")}
                </span>
              </div>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                {layoutResult.summary}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRawJson((prev) => !prev)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {showRawJson
                  ? t("Show Visual Inspector")
                  : t("Show JSON Definition")}
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t("Export JSON")}
              </button>
            </div>
          </div>
          {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">{t("Tables Parsed")}</p>
              <p className="mt-1 text-2xl font-semibold">
                {layoutResult.extractedMetadata.tables.length}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">{t("Measures Parsed")}</p>
              <p className="mt-1 text-2xl font-semibold">
                {layoutResult.extractedMetadata.measures.length}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">{t("Pages Generated")}</p>
              <p className="mt-1 text-2xl font-semibold">
                {layoutResult.pages.length}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">{t("Bookmarks")}</p>
              <p className="mt-1 text-2xl font-semibold">
                {layoutResult.bookmarks.length}
              </p>
            </div>
          </div>

          {showRawJson ? (
            <pre className="max-h-144 overflow-auto rounded-lg border border-neutral-200 bg-neutral-50 p-4 font-mono text-xs leading-relaxed dark:border-neutral-800 dark:bg-neutral-950">
              {JSON.stringify(layoutResult, null, 2)}
            </pre>
          ) : (
            <div className="space-y-6">
              {activePage && (
                <div className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {layoutResult.pages.map((page, idx) => (
                        <button
                          key={page.name}
                          type="button"
                          onClick={() => setActivePageIndex(idx)}
                          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                            idx === activePageIndex
                              ? "bg-yellow-600 text-white"
                              : "border border-neutral-300 dark:border-neutral-700"
                          }`}
                        >
                          {page.displayName} ({page.name})
                        </button>
                      ))}
                    </div>

                    <span className="font-mono text-xs text-neutral-500">
                      {activePage.width}x{activePage.height} ·{" "}
                      {activePage.displayOption}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {activePage.visualContainers.map((vc) => (
                      <article
                        key={vc.name}
                        className="space-y-2 rounded-md border border-neutral-200 p-4 dark:border-neutral-800"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold">
                            {vc.visual.title || vc.name}
                          </h3>
                          <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs dark:bg-neutral-800">
                            {vc.visual.visualType}
                          </span>
                        </div>

                        {vc.visual.subtitle && (
                          <p className="text-xs text-neutral-500">
                            {vc.visual.subtitle}
                          </p>
                        )}

                        <p className="font-mono text-[11px] text-neutral-500">
                          {t("pos")}: ({vc.position.x}, {vc.position.y}, z=
                          {vc.position.z}) · {vc.position.width}x
                          {vc.position.height}
                        </p>

                        <div className="space-y-1 text-xs">
                          {vc.visual.queryBindings.measures.length > 0 && (
                            <p>
                              <span className="font-medium">
                                {t("Measures")}:
                              </span>{" "}
                              {vc.visual.queryBindings.measures
                                .map((m) => `${m.table}[${m.field}]`)
                                .join(", ")}
                            </p>
                          )}
                          {vc.visual.queryBindings.categories.length > 0 && (
                            <p>
                              <span className="font-medium">
                                {t("Categories")}:
                              </span>{" "}
                              {vc.visual.queryBindings.categories
                                .map((c) => `${c.table}[${c.field}]`)
                                .join(", ")}
                            </p>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {layoutResult.bookmarks.length > 0 && (
                <div className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                    {t("Fabric Bookmarks")}
                  </h3>
                  <ul className="mt-3 space-y-2 text-sm">
                    {layoutResult.bookmarks.map((bm) => (
                      <li
                        key={bm.name}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-3 py-2 dark:border-neutral-900"
                      >
                        <span className="font-medium">{bm.displayName}</span>
                        <span className="font-mono text-xs text-neutral-500">
                          {bm.name} · {t("section")}:{" "}
                          {bm.explorationState.activeSection}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
