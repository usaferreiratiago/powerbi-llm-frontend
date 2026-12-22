// src/routes/orgs.$orgId.reportviewer.tsx
import { createFileRoute } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { toast as sonnerToast } from "sonner";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import i18n from "@/i18n";
import { session, type Role } from "@/lib/api";

export const Route = createFileRoute("/orgs/$orgId/reportviewer")({
  component: ReportViewerRouteComponent,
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

type RenderedVisualItem = {
  name: string;
  title: string;
  subtitle: string | null;
  visualType: string;
  howCreated: string | null;
  visibility: "visible" | "hidden";
  position: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    tabOrder: number;
  };
  normalizedBounds: {
    leftPct: number;
    topPct: number;
    widthPct: number;
    heightPct: number;
  };
  measures: { table: string; field: string; role: string }[];
  categories: { table: string; field: string; role: string }[];
};

type RenderedPageView = {
  name: string;
  displayName: string;
  width: number;
  height: number;
  displayOption: "FitToPage" | "FitToWidth" | "ActualSize";
  visualCount: number;
  visibleVisualCount: number;
  visuals: RenderedVisualItem[];
};

type RenderedReportLayoutResponse = {
  viewedAt: string;
  reportName: string;
  artifactType: "dashboard" | "report";
  organizationId: string | null;
  semanticModelId: string | null;
  aiUsed: boolean;
  summary: string;
  activePageName: string;
  activeBookmarkName: string | null;
  availablePages: { name: string; displayName: string; visualCount: number }[];
  availableBookmarks: {
    name: string;
    displayName: string;
    activeSection: string;
  }[];
  semanticBindings: {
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
  activePage: RenderedPageView;
  pages: RenderedPageView[];
};

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options });

/* -------------------------------------------------------------------------- */
/* Default Layout JSON (product-report-layout.json structure)                 */
/* -------------------------------------------------------------------------- */

const SAMPLE_LAYOUT_JSON = JSON.stringify(
  {
    generatedAt: "2026-12-10T22:40:58.145Z",
    artifactType: "report",
    reportName: "PRODUCT Report",
    organizationId: "01a22d81-58b8-73e8-a8dd-3c8512efd4e4",
    semanticModelId: null,
    aiUsed: false,
    summary:
      "Generated report layout 'PRODUCT Report' with 1 page(s) and 4 visual container(s) from 1 TMDL table(s).",
    extractedMetadata: {
      tables: ["PRODUCT"],
      measures: [
        {
          name: "__superprova Hi ticket",
          table: "PRODUCT",
          expression:
            "CALCULATE(SUMX(SCONTRINI, SCONTRINI[INCASSATO_VAL]))\nisHidden\nchangedProperty = IsHidden",
          description: null,
        },
      ],
      columns: [
        {
          name: "ANNO_COD",
          table: "PRODUCT",
          dataType: "string",
          description: null,
        },
        {
          name: "MESE_COD",
          table: "PRODUCT",
          dataType: "string",
          description: null,
        },
        {
          name: "YEAR_CUST_TYPE_DES",
          table: "PRODUCT",
          dataType: "string",
          description: null,
        },
        {
          name: "CLI_DWH_KEY",
          table: "PRODUCT",
          dataType: "double",
          description: null,
        },
        {
          name: "TIER_YTD_COD",
          table: "PRODUCT",
          dataType: "string",
          description: null,
        },
        {
          name: "Tier Label ",
          table: "PRODUCT",
          dataType: "string",
          description: null,
        },
      ],
    },
    pagesMetadata: {
      $schema:
        "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/pagesMetadata/1.1.0/schema.json",
      pageOrder: ["ReportSection1"],
      activePageName: "ReportSection1",
      defaultDisplayOption: "FitToPage",
    },
    pages: [
      {
        $schema:
          "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/page/2.1.0/schema.json",
        name: "ReportSection1",
        displayName: "Overview",
        width: 1280,
        height: 720,
        displayOption: "FitToPage",
        visualContainers: [
          {
            $schema:
              "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.11.0/schema.json",
            name: "visual_kpi_1",
            position: {
              x: 40,
              y: 32,
              z: 0,
              width: 1144,
              height: 150,
              tabOrder: 1,
            },
            visual: {
              visualType: "card",
              title: "__superprova Hi ticket",
              queryBindings: {
                measures: [
                  {
                    table: "PRODUCT",
                    field: "__superprova Hi ticket",
                    role: "value",
                  },
                ],
                categories: [],
              },
            },
            howCreated: "AI-TMDL-Layout-Generator",
          },
          {
            $schema:
              "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.11.0/schema.json",
            name: "visual_main_chart",
            position: {
              x: 40,
              y: 204,
              z: 1,
              width: 680,
              height: 270,
              tabOrder: 2,
            },
            visual: {
              visualType: "clusteredColumnChart",
              title: "__superprova Hi ticket by YEAR_CUST_TYPE_DES",
              queryBindings: {
                measures: [
                  {
                    table: "PRODUCT",
                    field: "__superprova Hi ticket",
                    role: "value",
                  },
                ],
                categories: [
                  {
                    table: "PRODUCT",
                    field: "YEAR_CUST_TYPE_DES",
                    role: "axis",
                  },
                ],
              },
            },
            howCreated: "AI-TMDL-Layout-Generator",
          },
          {
            $schema:
              "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.11.0/schema.json",
            name: "visual_breakdown_chart",
            position: {
              x: 736,
              y: 204,
              z: 2,
              width: 504,
              height: 270,
              tabOrder: 3,
            },
            visual: {
              visualType: "clusteredBarChart",
              title: "__superprova Hi ticket by TIER_YTD_COD",
              queryBindings: {
                measures: [
                  {
                    table: "PRODUCT",
                    field: "__superprova Hi ticket",
                    role: "value",
                  },
                ],
                categories: [
                  {
                    table: "PRODUCT",
                    field: "TIER_YTD_COD",
                    role: "axis",
                  },
                ],
              },
            },
            howCreated: "AI-TMDL-Layout-Generator",
          },
          {
            $schema:
              "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.11.0/schema.json",
            name: "visual_detail_table",
            position: {
              x: 40,
              y: 492,
              z: 3,
              width: 1200,
              height: 200,
              tabOrder: 4,
            },
            visual: {
              visualType: "tableEx",
              title: "PRODUCT Breakdown",
              queryBindings: {
                measures: [
                  {
                    table: "PRODUCT",
                    field: "__superprova Hi ticket",
                    role: "column",
                  },
                ],
                categories: [
                  {
                    table: "PRODUCT",
                    field: "YEAR_CUST_TYPE_DES",
                    role: "row",
                  },
                  {
                    table: "PRODUCT",
                    field: "TIER_YTD_COD",
                    role: "row",
                  },
                  {
                    table: "PRODUCT",
                    field: "Tier Label ",
                    role: "row",
                  },
                ],
              },
            },
            howCreated: "AI-TMDL-Layout-Generator",
          },
        ],
      },
    ],
    bookmarks: [
      {
        $schema:
          "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/bookmark/2.1.0/schema.json",
        name: "Bookmark_473ce74f",
        displayName: "Report Default View",
        explorationState: {
          activeSection: "ReportSection1",
          sections: {
            ReportSection1: {
              visualContainers: {
                visual_kpi_1: { singleVisual: { display: { mode: "visible" } } },
                visual_main_chart: {
                  singleVisual: { display: { mode: "visible" } },
                },
                visual_breakdown_chart: {
                  singleVisual: { display: { mode: "visible" } },
                },
                visual_detail_table: {
                  singleVisual: { display: { mode: "visible" } },
                },
              },
            },
          },
        },
      },
    ],
  },
  null,
  2,
);

async function renderReportLayoutRequest(payload: {
  layout: Record<string, unknown>;
  pageName?: string;
  bookmarkName?: string;
}): Promise<RenderedReportLayoutResponse> {
  const token = session.getToken();
  const res = await fetch(`${API_BASE_URL}/report-viewer/render`, {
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
      // Ignore non-JSON error body
    }
    throw new Error(message);
  }

  return (await res.json()) as RenderedReportLayoutResponse;
}

/* -------------------------------------------------------------------------- */
/* Visual Preview Renderer                                                    */
/* -------------------------------------------------------------------------- */

function VisualCanvasPreview({ visual }: { visual: RenderedVisualItem }) {
  const { t } = useTranslation();
  const type = visual.visualType;
  const primaryMeasure = visual.measures[0]?.field ?? t("Measure");
  const primaryCategory = visual.categories[0]?.field ?? t("Category");

  if (type === "card" || type === "kpi") {
    return (
      <div className="flex h-full flex-col justify-center px-3 py-1">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
          {primaryMeasure}
        </span>
        <span className="mt-1 text-2xl font-bold tracking-tight text-blue-600 dark:text-blue-400">
          1,284.50
        </span>
        {type === "kpi" && (
          <span className="mt-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
            {t("+8.4% vs target")}
          </span>
        )}
      </div>
    );
  }

  if (type === "clusteredColumnChart") {
    const bars = [42, 74, 58, 91, 66, 83];
    return (
      <div className="flex h-full flex-col justify-end gap-1.5 px-3 pb-2 pt-1">
        <div className="flex flex-1 items-end gap-2 border-b border-neutral-200 pb-1 dark:border-neutral-800">
          {bars.map((pct, i) => (
            <div
              key={i}
              style={{ height: `${pct}%` }}
              className="flex-1 rounded-t bg-blue-500/80 transition-all dark:bg-blue-400/80"
            />
          ))}
        </div>
        <span className="truncate font-mono text-[10px] text-neutral-500">
          {t("Axis")}: {primaryCategory} · {t("Value")}: {primaryMeasure}
        </span>
      </div>
    );
  }

  if (type === "clusteredBarChart") {
    const rows = [86, 64, 51, 37];
    return (
      <div className="flex h-full flex-col justify-center gap-2 px-3 py-2">
        {rows.map((pct, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-14 truncate font-mono text-[10px] text-neutral-500">
              {primaryCategory} {i + 1}
            </span>
            <div className="h-2.5 flex-1 rounded bg-neutral-100 dark:bg-neutral-800">
              <div
                style={{ width: `${pct}%` }}
                className="h-full rounded bg-indigo-500/85 dark:bg-indigo-400/85"
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "lineChart") {
    return (
      <div className="flex h-full flex-col justify-between px-3 py-2">
        <svg
          viewBox="0 0 240 80"
          className="h-full w-full overflow-visible stroke-blue-500"
          fill="none"
        >
          <polyline
            strokeWidth="2.5"
            points="0,65 48,48 96,54 144,24 192,32 240,10"
          />
        </svg>
        <span className="truncate font-mono text-[10px] text-neutral-500">
          {t("Trend")}: {primaryMeasure} {t("over")} {primaryCategory}
        </span>
      </div>
    );
  }

  // Default: tableEx / matrix preview
  const fallbackHeaders = [t("Column"), t("Value")];
  const headers = [
    ...visual.categories.map((c) => c.field.trim()),
    ...visual.measures.map((m) => m.field.trim()),
  ];
  const displayHeaders = headers.length > 0 ? headers : fallbackHeaders;

  return (
    <div className="h-full overflow-auto px-3 py-1.5 text-[11px]">
      <table className="w-full text-left font-mono">
        <thead>
          <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
            {displayHeaders.map((h) => (
              <th key={h} className="py-1 pr-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
          {[1, 2].map((row) => (
            <tr key={row}>
              {displayHeaders.map((h, cIdx) => (
                <td
                  key={`${row}-${h}`}
                  className="py-1 pr-3 text-neutral-600 dark:text-neutral-300"
                >
                  {cIdx < visual.categories.length
                    ? `${t("Item")} ${row}`
                    : (row * 412.5).toFixed(2)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Page Component                                                             */
/* -------------------------------------------------------------------------- */

function ReportViewerRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t("Language set to")} ${t(option.label)}`);
      }}
    >
      <ReportViewerPage />
    </LanguageCookieProvider>
  );
}

function ReportViewerPage() {
  const { t } = useTranslation();

  useEffect(() => {
    document.title = t("Report Layout Viewer — Ledger");
  }, [t]);

  Route.useParams() as { orgId: string; role?: Role };

  const [rawJson, setRawJson] = useState(SAMPLE_LAYOUT_JSON);
  const [sourceFileName, setSourceFileName] = useState(
    "product-report-layout.json",
  );
  const [selectedPageName, setSelectedPageName] = useState<string>("");
  const [selectedBookmarkName, setSelectedBookmarkName] = useState<string>("");
  const [selectedVisualName, setSelectedVisualName] = useState<string>("");

  const [rendering, setRendering] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rendered, setRendered] = useState<RenderedReportLayoutResponse | null>(
    null,
  );
  const [showJsonEditor, setShowJsonEditor] = useState(false);

  const executeRender = useCallback(
    async (
      jsonText: string,
      opts?: { pageName?: string; bookmarkName?: string },
    ) => {
      setRendering(true);
      setErrorMessage(null);

      try {
        const parsedLayout = JSON.parse(jsonText) as Record<string, unknown>;
        const response = await renderReportLayoutRequest({
          layout: parsedLayout,
          ...(opts?.pageName ? { pageName: opts.pageName } : {}),
          ...(opts?.bookmarkName ? { bookmarkName: opts.bookmarkName } : {}),
        });
        setRendered(response);
        setSelectedPageName(response.activePageName);
        setSelectedBookmarkName(response.activeBookmarkName ?? "");
        const firstVisual = response.activePage.visuals[0]?.name ?? "";
        setSelectedVisualName((prev) =>
          response.activePage.visuals.some((v) => v.name === prev)
            ? prev
            : firstVisual,
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : tNonHook("Failed to parse or render report layout JSON."),
        );
      } finally {
        setRendering(false);
      }
    },
    [],
  );

  useEffect(() => {
    void executeRender(SAMPLE_LAYOUT_JSON);
  }, [executeRender]);

  const handleJsonUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      setSourceFileName(file.name);
      setRawJson(text);
      void executeRender(text);
    };
    reader.readAsText(file);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void executeRender(rawJson, {
      pageName: selectedPageName || undefined,
      bookmarkName: selectedBookmarkName || undefined,
    });
  };

  const handleSelectPage = (pageName: string) => {
    setSelectedPageName(pageName);
    void executeRender(rawJson, {
      pageName,
      bookmarkName: selectedBookmarkName || undefined,
    });
  };

  const handleSelectBookmark = (bookmarkName: string) => {
    setSelectedBookmarkName(bookmarkName);
    void executeRender(rawJson, {
      pageName: selectedPageName || undefined,
      bookmarkName: bookmarkName || undefined,
    });
  };

  const activeVisual =
    rendered?.activePage.visuals.find((v) => v.name === selectedVisualName) ??
    rendered?.activePage.visuals[0] ??
    null;

  const activeLang = i18n.language || "en";

  return (
    <div data-lang={activeLang} data-api-base={API_BASE_URL} className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("Microsoft Fabric Report Layout Viewer")}
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              "Interactive canvas preview and metadata inspector for generated Fabric report layouts",
            )}{" "}
            (<span className="font-mono">{sourceFileName}</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
            {t("Upload Layout JSON")}
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleJsonUpload}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowJsonEditor((prev) => !prev)}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {showJsonEditor ? t("Hide Layout JSON") : t("Edit Layout JSON")}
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

      {showJsonEditor && (
        <form
          onSubmit={handleFormSubmit}
          className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              {t("Report Layout JSON Source")}
            </h2>
            <button
              type="submit"
              disabled={rendering}
              className="rounded-md bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {rendering ? t("Rendering...") : t("Render Layout")}
            </button>
          </div>
          <textarea
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            spellCheck={false}
            className="h-64 w-full rounded-md border border-neutral-300 bg-neutral-50 p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950"
          />
        </form>
      )}

      {rendered && (
        <div className="space-y-6">
          {/* Header Metadata Bar */}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{rendered.reportName}</h2>
                <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs uppercase dark:bg-neutral-800">
                  {rendered.artifactType}
                </span>
                <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs dark:bg-neutral-800">
                  {rendered.aiUsed
                    ? t("AI Generated")
                    : t("TMDL Heuristic")}
                </span>
              </div>
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                {rendered.summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {rendered.availableBookmarks.length > 0 && (
                <label className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-neutral-500">
                    {t("Bookmark")}:
                  </span>
                  <select
                    value={selectedBookmarkName}
                    onChange={(e) => handleSelectBookmark(e.target.value)}
                    className="rounded-md border border-neutral-300 bg-transparent px-2.5 py-1.5 text-xs dark:border-neutral-700"
                  >
                    <option value="">{t("Default State")}</option>
                    {rendered.availableBookmarks.map((bm) => (
                      <option key={bm.name} value={bm.name}>
                        {bm.displayName}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {rendered.availablePages.map((pg) => (
                  <button
                    key={pg.name}
                    type="button"
                    onClick={() => handleSelectPage(pg.name)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                      pg.name === rendered.activePageName
                        ? "bg-yellow-600 text-white"
                        : "border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    }`}
                  >
                    {pg.displayName} ({pg.visualCount})
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Interactive Report Canvas */}
          <section className="space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
              <span>
                {t("Page")}:{" "}
                <strong className="text-neutral-800 dark:text-neutral-200">
                  {rendered.activePage.displayName}
                </strong>{" "}
                ({rendered.activePage.name})
              </span>
              <span className="font-mono">
                {t("Canvas")}: {rendered.activePage.width}×
                {rendered.activePage.height} · {rendered.activePage.displayOption}{" "}
                · {rendered.activePage.visibleVisualCount}/
                {rendered.activePage.visualCount} {t("visible")}
              </span>
            </div>

            <div className="overflow-x-auto">
              <div
                style={{
                  aspectRatio: `${rendered.activePage.width} / ${rendered.activePage.height}`,
                }}
                className="relative min-h-105 w-full min-w-190 rounded-md border border-neutral-300 bg-neutral-100/70 shadow-inner dark:border-neutral-700 dark:bg-neutral-900/60"
              >
                {rendered.activePage.visuals
                  .filter((v) => v.visibility === "visible")
                  .map((visual) => {
                    const isSelected = activeVisual?.name === visual.name;
                    return (
                      <div
                        key={visual.name}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedVisualName(visual.name)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedVisualName(visual.name);
                          }
                        }}
                        style={{
                          left: `${visual.normalizedBounds.leftPct}%`,
                          top: `${visual.normalizedBounds.topPct}%`,
                          width: `${visual.normalizedBounds.widthPct}%`,
                          height: `${visual.normalizedBounds.heightPct}%`,
                          zIndex: visual.position.z + 1,
                        }}
                        className={`absolute flex flex-col overflow-hidden rounded-md border bg-white shadow-sm transition-all dark:bg-neutral-950 ${
                          isSelected
                            ? "border-blue-500 ring-2 ring-blue-500/30"
                            : "border-neutral-200 hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-neutral-100 px-3 py-1.5 dark:border-neutral-900">
                          <span className="truncate text-xs font-semibold">
                            {visual.title}
                          </span>
                          <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                            {visual.visualType}
                          </span>
                        </div>
                        <div className="min-h-0 flex-1">
                          <VisualCanvasPreview visual={visual} />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </section>
          {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
          {/* Visual & Semantic Model Inspector */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                {t("Selected Visual Container")}
              </h3>
              {activeVisual ? (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold">
                      {activeVisual.title}
                    </span>
                    <span className="font-mono text-neutral-500">
                      {activeVisual.name}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded bg-neutral-50 p-3 font-mono dark:bg-neutral-900/60">
                    <div>
                      {t("Type")}: <strong>{activeVisual.visualType}</strong>
                    </div>
                    <div>
                      {t("Generator")}:{" "}
                      <strong>
                        {activeVisual.howCreated ?? t("Manual")}
                      </strong>
                    </div>
                    <div>
                      {t("Coords")}: ({activeVisual.position.x},{" "}
                      {activeVisual.position.y}, z={activeVisual.position.z})
                    </div>
                    <div>
                      {t("Size")}: {activeVisual.position.width}×
                      {activeVisual.position.height}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1 font-medium text-neutral-500">
                      {t("Measures Bound")}
                    </p>
                    {activeVisual.measures.length > 0 ? (
                      <ul className="space-y-1 font-mono">
                        {activeVisual.measures.map((m, idx) => (
                          <li key={idx}>
                            {m.table}[{m.field}] ({m.role})
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-neutral-500">{t("None")}</p>
                    )}
                  </div>

                  <div>
                    <p className="mb-1 font-medium text-neutral-500">
                      {t("Categories / Columns Bound")}
                    </p>
                    {activeVisual.categories.length > 0 ? (
                      <ul className="space-y-1 font-mono">
                        {activeVisual.categories.map((c, idx) => (
                          <li key={idx}>
                            {c.table}[{c.field}] ({c.role})
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-neutral-500">{t("None")}</p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-neutral-500">
                  {t(
                    "Click any visual container on the canvas to inspect its bindings.",
                  )}
                </p>
              )}
            </section>

            <section className="space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                {t("Semantic Model Metadata")} (
                {rendered.semanticBindings.tables.join(", ") || t("Model")})
              </h3>

              <div className="space-y-3 text-xs">
                <div>
                  <p className="mb-1 font-medium text-neutral-500">
                    {t("Measures")} ({rendered.semanticBindings.measures.length})
                  </p>
                  <ul className="space-y-1.5">
                    {rendered.semanticBindings.measures.map((m) => (
                      <li
                        key={`${m.table}.${m.name}`}
                        className="rounded border border-neutral-100 p-2 dark:border-neutral-900"
                      >
                        <p className="font-mono font-medium">
                          {m.table}[{m.name}]
                        </p>
                        {m.expression && (
                          <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-neutral-500">
                            {m.expression}
                          </pre>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="mb-1 font-medium text-neutral-500">
                    {t("Columns")} ({rendered.semanticBindings.columns.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {rendered.semanticBindings.columns.map((c) => (
                      <span
                        key={`${c.table}.${c.name}`}
                        className="rounded border border-neutral-200 px-2 py-0.5 font-mono text-[11px] dark:border-neutral-800"
                      >
                        {c.name}
                        {c.dataType ? ` : ${c.dataType}` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
