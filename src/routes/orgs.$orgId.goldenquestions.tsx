// src/routes/orgs.$orgId.goldenquestions.tsx
import { createFileRoute } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { toast as sonnerToast } from "sonner";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import i18n from "@/i18n";
import { session, type Role } from "@/lib/api";

export const Route = createFileRoute("/orgs/$orgId/goldenquestions")({
  component: GoldenQuestionsRouteComponent,
});

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL = "https://powerbi-llm.vercel.app/api/v1";

function resolveApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim() ||
    session.getApiUrl()?.trim();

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

const API_BASE_URL = resolveApiBaseUrl();

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type GoldenQuestionPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

type GoldenQuestionRecord = {
  id: string;
  organizationId: string;
  semanticModelId: string | null;
  category: string;
  question: string;
  expectedAnswerHint: string | null;
  targetTables: string[];
  targetMeasures: string[];
  tags: string[];
  priority: GoldenQuestionPriority;
  lastAiAnswer: string | null;
  lastAiProvider: string | null;
  lastAiEvaluatedAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type QuestionFormState = {
  category: string;
  question: string;
  expectedAnswerHint: string;
  targetTables: string;
  targetMeasures: string;
  tags: string;
  priority: GoldenQuestionPriority;
  semanticModelId: string;
  isActive: boolean;
};

/* -------------------------------------------------------------------------- */
/* Constants & Helpers                                                        */
/* -------------------------------------------------------------------------- */

const PRIORITIES: GoldenQuestionPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
];

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50];

const EMPTY_FORM: QuestionFormState = {
  category: "KPIs & Metrics",
  question: "",
  expectedAnswerHint: "",
  targetTables: "",
  targetMeasures: "",
  tags: "",
  priority: "MEDIUM",
  semanticModelId: "",
  isActive: true,
};

const SAMPLE_CSV_TEMPLATE = `category,question,expected_answer_hint,target_tables,target_measures,tags,priority
KPIs & Metrics,What is the year-over-year net revenue growth rate?,Compare current fiscal year net revenue against prior fiscal year,FactSales,NetRevenue,"kpi,revenue,yoy",HIGH
Operations & Trends,Which product categories have the highest return rate?,Rank categories by return ratio over total orders,FactOrders|DimProduct,ReturnRate,"operations,returns,quality",MEDIUM`;

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options });

function authHeaders(json = true): Record<string, string> {
  const token = session.getToken();
  return {
    Accept: "application/json",
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseApiError(res: Response): Promise<string> {
  let message =
    res.statusText ||
    tNonHook("Request failed ({{status}})", { status: res.status });
  try {
    const body = (await res.json()) as { message?: string | string[] };
    if (body.message) {
      message = Array.isArray(body.message)
        ? body.message.join(", ")
        : body.message;
    }
  } catch {
    // Ignore non-JSON error body
  }
  return message;
}

function splitCommaList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/* -------------------------------------------------------------------------- */
/* Page Component                                                             */
/* -------------------------------------------------------------------------- */

function GoldenQuestionsRouteComponent() {
  const { t } = useTranslation();

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t("Language set to")} ${t(option.label)}`);
      }}
    >
      <GoldenQuestionsPage />
    </LanguageCookieProvider>
  );
}

function GoldenQuestionsPage() {
  const { t } = useTranslation();

  useEffect(() => {
    document.title = t("Golden Questions — Ledger");
  }, [t]);

  const { orgId } = Route.useParams() as { orgId: string; role?: Role };
  const endpointBase = `${API_BASE_URL}/organizations/${encodeURIComponent(orgId)}/golden-questions`;

  const [questions, setQuestions] = useState<GoldenQuestionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters & Pagination
  const [searchFilter, setSearchFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  // Create / Edit Form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<QuestionFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // CSV Import Drawer
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV_TEMPLATE);
  const [importingCsv, setImportingCsv] = useState(false);

  // AI Evaluation State
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [useAiEvaluation, setUseAiEvaluation] = useState(true);
  const [additionalContext, setAdditionalContext] = useState("");

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch(endpointBase, {
        headers: authHeaders(false),
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res));
      }
      const data = (await res.json()) as GoldenQuestionRecord[];
      setQuestions(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t("Failed to load golden questions."),
      );
    } finally {
      setLoading(false);
    }
  }, [endpointBase, t]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  const categories = useMemo(() => {
    const set = new Set<string>([
      "KPIs & Metrics",
      "Customer Analytics",
      "Governance & TMDL",
      "Operations & Trends",
    ]);
    for (const q of questions) {
      if (q.category) set.add(q.category);
    }
    return Array.from(set);
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    const term = searchFilter.trim().toLowerCase();
    return questions.filter((q) => {
      if (categoryFilter !== "ALL" && q.category !== categoryFilter) {
        return false;
      }
      if (priorityFilter !== "ALL" && q.priority !== priorityFilter) {
        return false;
      }
      if (!term) return true;
      return [
        q.question,
        q.category,
        q.expectedAnswerHint ?? "",
        q.targetTables.join(" "),
        q.targetMeasures.join(" "),
        q.tags.join(" "),
      ]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [questions, searchFilter, categoryFilter, priorityFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchFilter, categoryFilter, priorityFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage !== safePage) {
      setCurrentPage(safePage);
    }
  }, [currentPage, safePage]);

  const paginatedQuestions = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredQuestions.slice(startIdx, startIdx + pageSize);
  }, [filteredQuestions, safePage, pageSize]);

  const goToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(clamped);
  };

  const resetForm = () => {
    setEditingId(null);
    setFormState(EMPTY_FORM);
  };

  const handleEditClick = (item: GoldenQuestionRecord) => {
    setEditingId(item.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    setFormState({
      category: item.category,
      question: item.question,
      expectedAnswerHint: item.expectedAnswerHint ?? "",
      targetTables: item.targetTables.join(", "),
      targetMeasures: item.targetMeasures.join(", "),
      tags: item.tags.join(", "),
      priority: item.priority,
      semanticModelId: item.semanticModelId ?? "",
      isActive: item.isActive,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSaveSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const trimmedQuestion = formState.question.trim();
    if (!trimmedQuestion) {
      setErrorMessage(t("Golden question text is required."));
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    const payload = {
      category: formState.category.trim() || "General",
      question: trimmedQuestion,
      expectedAnswerHint: formState.expectedAnswerHint.trim() || null,
      targetTables: splitCommaList(formState.targetTables),
      targetMeasures: splitCommaList(formState.targetMeasures),
      tags: splitCommaList(formState.tags),
      priority: formState.priority,
      semanticModelId: formState.semanticModelId.trim() || null,
      isActive: formState.isActive,
    };

    try {
      const url = editingId ? `${endpointBase}/${editingId}` : endpointBase;
      const method = editingId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: authHeaders(true),
        credentials: "include",
        cache: "no-store",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(await parseApiError(res));
      }

      const saved = (await res.json()) as GoldenQuestionRecord;
      if (editingId) {
        setQuestions((prev) =>
          prev.map((item) => (item.id === saved.id ? saved : item)),
        );
        setSuccessMessage(t("Golden question updated."));
      } else {
        setQuestions((prev) => {
          const next = [...prev, saved];
          const nextTotalPages = Math.max(1, Math.ceil(next.length / pageSize));
          setCurrentPage(nextTotalPages);
          return next;
        });
        setSuccessMessage(t("Golden question added."));
      }
      resetForm();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t("Failed to save golden question."),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: GoldenQuestionRecord) => {
    const confirmed = window.confirm(
      t('Delete golden question "{{question}}"?', { question: item.question }),
    );
    if (!confirmed) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`${endpointBase}/${item.id}`, {
        method: "DELETE",
        headers: authHeaders(false),
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res));
      }
      setQuestions((prev) => prev.filter((q) => q.id !== item.id));
      if (editingId === item.id) {
        resetForm();
      }
      setSuccessMessage(t("Golden question deleted."));
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t("Failed to delete golden question."),
      );
    }
  };

  const handleEvaluateWithAi = async (item: GoldenQuestionRecord) => {
    if (evaluatingId) return;
    setEvaluatingId(item.id);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`${endpointBase}/${item.id}/evaluate`, {
        method: "POST",
        headers: authHeaders(true),
        credentials: "include",
        cache: "no-store",
        body: JSON.stringify({
          useAi: useAiEvaluation,
          ...(additionalContext.trim()
            ? { additionalContext: additionalContext.trim() }
            : {}),
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res));
      }
      const updated = (await res.json()) as GoldenQuestionRecord;
      setQuestions((prev) =>
        prev.map((q) => (q.id === updated.id ? updated : q)),
      );
      setSuccessMessage(
        t('Evaluated "{{question}}" using {{provider}}.', {
          question: item.question,
          provider: updated.lastAiProvider ?? t("AI"),
        }),
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t("Failed to evaluate golden question."),
      );
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleCsvFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      setCsvText(text);
    };
    reader.readAsText(file);
  };

  const handleCsvImportSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (importingCsv || !csvText.trim()) return;

    setImportingCsv(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`${endpointBase}/import-csv`, {
        method: "POST",
        headers: authHeaders(true),
        credentials: "include",
        cache: "no-store",
        body: JSON.stringify({ csvContent: csvText }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res));
      }
      const data = (await res.json()) as {
        importedCount: number;
        items: GoldenQuestionRecord[];
      };
      await loadQuestions();
      setSuccessMessage(
        t("Imported {{count}} golden question(s) from CSV.", {
          count: data.importedCount,
        }),
      );
      setShowCsvImport(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("Failed to import CSV."),
      );
    } finally {
      setImportingCsv(false);
    }
  };

  const inputClass =
    "w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700";

  const startItemNumber =
    filteredQuestions.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItemNumber = Math.min(
    safePage * pageSize,
    filteredQuestions.length,
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("Golden Questions & AI Semantic Benchmark")}
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              "Manage canonical business questions pre-loaded from your baseline CSV, add or refine semantic hints, and validate answers with AI against your TMDL model and glossary.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCsvImport((prev) => !prev)}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {showCsvImport ? t("Close CSV Importer") : t("Import CSV")}
          </button>
          <button
            type="button"
            onClick={() => void loadQuestions()}
            disabled={loading}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {loading ? t("Refreshing...") : t("Refresh")}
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

      {successMessage && (
        <div
          role="status"
          className="rounded-md border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {successMessage}
        </div>
      )}

      {showCsvImport && (
        <form
          onSubmit={handleCsvImportSubmit}
          className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">
                {t("Bulk Import / Upsert Golden Questions via CSV")}
              </h2>
              <p className="text-xs text-neutral-500">
                {t("Columns:")}{" "}
                <code className="font-mono">
                  category,question,expected_answer_hint,target_tables,target_measures,tags,priority
                </code>
              </p>
            </div>

            <label className="cursor-pointer rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
              {t("Upload .csv File")}
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileUpload}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={5}
            spellCheck={false}
            className="w-full rounded-md border border-neutral-300 bg-neutral-50 p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCsvImport(false)}
              className="rounded-md border border-neutral-300 px-4 py-2 text-xs font-medium dark:border-neutral-700"
            >
              {t("Cancel")}
            </button>
            <button
              type="submit"
              disabled={importingCsv}
              className="rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {importingCsv ? t("Importing...") : t("Import CSV Rows")}
            </button>
          </div>
        </form>
      )}

      {/* Create / Edit Golden Question Form */}
      <form
        onSubmit={handleSaveSubmit}
        className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {editingId ? t("Edit Golden Question") : t("Add Golden Question")}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              {t("Cancel Edit")}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t("Category")}</span>
            <input
              list="golden-question-categories"
              value={formState.category}
              onChange={(e) =>
                setFormState((s) => ({ ...s, category: e.target.value }))
              }
              placeholder={t("KPIs & Metrics")}
              className={inputClass}
            />
            <datalist id="golden-question-categories">
              {categories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t("Priority")}</span>
            <select
              value={formState.priority}
              onChange={(e) =>
                setFormState((s) => ({
                  ...s,
                  priority: e.target.value as GoldenQuestionPriority,
                }))
              }
              className={inputClass}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(p)}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Semantic Model ID (Optional)")}
            </span>
            <input
              value={formState.semanticModelId}
              onChange={(e) =>
                setFormState((s) => ({
                  ...s,
                  semanticModelId: e.target.value,
                }))
              }
              placeholder={t("model-id")}
              className={inputClass}
            />
          </label>
        </div>

        <label className="block text-xs">
          <span className="mb-1 block font-medium">{t("Question")}</span>
          <input
            value={formState.question}
            onChange={(e) =>
              setFormState((s) => ({ ...s, question: e.target.value }))
            }
            placeholder={t(
              "e.g., What is the total Net Revenue for the current fiscal year?",
            )}
            className={inputClass}
          />
        </label>

        <label className="block text-xs">
          <span className="mb-1 block font-medium">
            {t("Expected Answer / Calculation Hint")}
          </span>
          <textarea
            value={formState.expectedAnswerHint}
            onChange={(e) =>
              setFormState((s) => ({
                ...s,
                expectedAnswerHint: e.target.value,
              }))
            }
            rows={2}
            placeholder={t(
              "Describe expected DAX logic, filters, or business rules...",
            )}
            className={inputClass}
          />
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Target Tables (comma-separated)")}
            </span>
            <input
              value={formState.targetTables}
              onChange={(e) =>
                setFormState((s) => ({ ...s, targetTables: e.target.value }))
              }
              placeholder={t("FactSales, DimCustomer")}
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Target Measures (comma-separated)")}
            </span>
            <input
              value={formState.targetMeasures}
              onChange={(e) =>
                setFormState((s) => ({ ...s, targetMeasures: e.target.value }))
              }
              placeholder={t("NetRevenue, GrossMargin")}
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t("Tags (comma-separated)")}
            </span>
            <input
              value={formState.tags}
              onChange={(e) =>
                setFormState((s) => ({ ...s, tags: e.target.value }))
              }
              placeholder={t("kpi, revenue, fiscal-year")}
              className={inputClass}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={formState.isActive}
              onChange={(e) =>
                setFormState((s) => ({ ...s, isActive: e.target.checked }))
              }
            />
            <span>{t("Active in AI evaluation suite")}</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-primary px-5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving
              ? t("Saving...")
              : editingId
                ? t("Update Question")
                : t("Create Question")}
          </button>
        </div>
      </form>

      {/* AI Evaluation Settings & Filters */}
      <section className="space-y-4">
        <div className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-4 dark:border-neutral-800">
          <label className="block text-xs sm:col-span-2">
            <span className="mb-1 block font-medium">
              {t("Search Questions")}
            </span>
            <input
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder={t("Filter by question, measure, table, or tag...")}
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t("Category")}</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={inputClass}
            >
              <option value="ALL">{t("All Categories")}</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t("Priority")}</span>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className={inputClass}
            >
              <option value="ALL">{t("All Priorities")}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(p)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-neutral-200 px-4 py-3 text-xs dark:border-neutral-800">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={useAiEvaluation}
              onChange={(e) => setUseAiEvaluation(e.target.checked)}
            />
            <span>
              {t(
                "Use configured LLM provider when evaluating (with semantic heuristic fallback)",
              )}
            </span>
          </label>

          <input
            value={additionalContext}
            onChange={(e) => setAdditionalContext(e.target.value)}
            placeholder={t("Optional extra context for AI evaluation...")}
            className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-xs sm:w-80 dark:border-neutral-700"
          />
        </div>

        {/* Top Page Navigation Bar */}
        {!loading && filteredQuestions.length > 0 && (
          <nav
            aria-label={t("Golden questions pagination")}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 px-4 py-2.5 text-xs dark:border-neutral-800"
          >
            <div className="flex flex-wrap items-center gap-3 text-neutral-600 dark:text-neutral-400">
              <span>
                {t("Showing")}{" "}
                <strong className="text-neutral-900 dark:text-neutral-100">
                  {startItemNumber}–{endItemNumber}
                </strong>{" "}
                {t("of")}{" "}
                <strong className="text-neutral-900 dark:text-neutral-100">
                  {filteredQuestions.length}
                </strong>{" "}
                {t("question(s)")}
              </span>

              <label className="flex items-center gap-1.5">
                <span>{t("Per page:")}</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => goToPage(safePage - 1)}
                disabled={safePage <= 1}
                className="rounded-md border border-neutral-300 px-2.5 py-1 font-medium hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t("Previous")}
              </button>

              {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                (pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => goToPage(pageNum)}
                    aria-current={pageNum === safePage ? "page" : undefined}
                    className={`rounded-md px-2.5 py-1 font-medium ${
                      pageNum === safePage
                        ? "bg-yellow-600 text-white"
                        : "border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    }`}
                  >
                    {pageNum}
                  </button>
                ),
              )}

              <button
                type="button"
                onClick={() => goToPage(safePage + 1)}
                disabled={safePage >= totalPages}
                className="rounded-md border border-neutral-300 px-2.5 py-1 font-medium hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t("Next")}
              </button>
            </div>
          </nav>
        )}

        {loading ? (
          <p className="text-sm text-neutral-500">
            {t("Loading golden questions...")}
          </p>
        ) : filteredQuestions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
            {t("No golden questions match the current filters.")}
          </div>
        ) : (
          <div className="space-y-4">
            {paginatedQuestions.map((item) => {
              const isEvaluating = evaluatingId === item.id;
              return (
                <article
                  key={item.id}
                  className="space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium dark:bg-neutral-800">
                          {item.category}
                        </span>
                        <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs font-semibold dark:bg-neutral-800">
                          {t(item.priority)}
                        </span>
                        {!item.isActive && (
                          <span className="rounded border border-amber-400 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400">
                            {t("Inactive")}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-semibold">
                        {item.question}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleEvaluateWithAi(item)}
                        disabled={isEvaluating}
                        className="rounded-md bg-yellow-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-yellow-500 disabled:opacity-50"
                      >
                        {isEvaluating
                          ? t("Evaluating...")
                          : t("Evaluate with AI")}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditClick(item)}
                        className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {t("Edit")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                      >
                        {t("Delete")}
                      </button>
                    </div>
                  </div>

                  {item.expectedAnswerHint && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      <strong className="font-medium text-neutral-800 dark:text-neutral-200">
                        {t("Expected Guidance:")}
                      </strong>{" "}
                      {item.expectedAnswerHint}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-500">
                    <span>
                      <strong>{t("Tables:")}</strong>{" "}
                      {item.targetTables.length > 0
                        ? item.targetTables.join(", ")
                        : t("Any")}
                    </span>
                    <span>
                      <strong>{t("Measures:")}</strong>{" "}
                      {item.targetMeasures.length > 0
                        ? item.targetMeasures.join(", ")
                        : t("Any")}
                    </span>
                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-neutral-200 px-1.5 py-0.5 font-mono text-[11px] dark:border-neutral-800"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {item.lastAiAnswer && (
                    <div className="space-y-1.5 rounded-md border border-neutral-200 bg-neutral-50 p-3.5 text-xs dark:border-neutral-800 dark:bg-neutral-900/60">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                        <span className="font-semibold uppercase tracking-wide">
                          {t("AI Evaluation ({{provider}})", {
                            provider: item.lastAiProvider ?? t("AI"),
                          })}
                        </span>
                        {item.lastAiEvaluatedAt && (
                          <span>
                            {new Date(item.lastAiEvaluatedAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-neutral-800 dark:text-neutral-200">
                        {item.lastAiAnswer}
                      </pre>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Bottom Page Navigation Bar */}
        {!loading && totalPages > 1 && (
          <nav
            aria-label={t("Golden questions bottom pagination")}
            className="flex items-center justify-between rounded-lg border border-neutral-200 px-4 py-2.5 text-xs dark:border-neutral-800"
          >
            <span className="text-neutral-500">
              {t("Page")} <strong>{safePage}</strong> {t("of")}{" "}
              <strong>{totalPages}</strong>
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => goToPage(safePage - 1)}
                disabled={safePage <= 1}
                className="rounded-md border border-neutral-300 px-2.5 py-1 font-medium hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t("Previous")}
              </button>
              <button
                type="button"
                onClick={() => goToPage(safePage + 1)}
                disabled={safePage >= totalPages}
                className="rounded-md border border-neutral-300 px-2.5 py-1 font-medium hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t("Next")}
              </button>
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}
