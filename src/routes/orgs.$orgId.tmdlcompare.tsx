// src/routes/orgs.$orgId.tmdlcompare.tsx
import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'
import { api, session, type GlossaryTerm, type Role } from '@/lib/api'

export const Route = createFileRoute('/orgs/$orgId/tmdlcompare')({
  component: TmdlCompareRouteComponent,
})

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL = 'https://powerbi-llm.vercel.app/api/v1'

function resolveApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim()

  const sessionUrl = session.getApiUrl()?.trim()
  const raw =
    envBase ||
    sessionUrl ||
    (import.meta.env.PROD
      ? PRODUCTION_API_BASE_URL
      : 'http://localhost:3000/api/v1')

  const trimmed = raw.replace(/\/+$/, '')

  if (/\/api\/v\d+$/i.test(trimmed)) {
    return trimmed
  }
  if (trimmed.endsWith('/api')) {
    return `${trimmed}/v1`
  }
  return `${trimmed}/api/v1`
}

const API_BASE_URL = resolveApiBaseUrl()

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type TmdlDocumentInput = {
  fileName: string
  content: string
}

type GlossaryTermInput = {
  id?: string
  term: string
  definition: string
  synonyms?: string[]
}

type TmdlObjectKind =
  | 'model'
  | 'table'
  | 'column'
  | 'measure'
  | 'hierarchy'
  | 'partition'
  | 'relationship'
  | 'role'
  | 'other'

type GlossaryAlignmentItem = {
  termId: string | null
  term: string
  matchedAliases: string[]
  presentInOriginal: boolean
  presentInEnriched: boolean
  newlyCoveredByEnrichment: boolean
  definitionSnippet: string
}

type TmdlObjectImprovement = {
  key: string
  kind: TmdlObjectKind
  name: string
  parentTable?: string
  status: 'added' | 'improved' | 'removed' | 'unchanged'
  originalDescription: string | null
  enrichedDescription: string | null
  descriptionImproved: boolean
  expressionChanged: boolean
  addedAnnotations: Record<string, string>
  updatedAnnotations: Record<string, string>
  addedProperties: Record<string, string>
  updatedProperties: Record<string, string>
  matchedGlossaryTerms: string[]
  highlights: string[]
}

type TmdlFileComparison = {
  fileName: string
  matchedOriginalFileName: string | null
  status: 'added' | 'removed' | 'compared'
  summary: {
    totalObjects: number
    addedObjects: number
    improvedObjects: number
    removedObjects: number
    unchangedObjects: number
    objectsWithNewDescription: number
    objectsWithExpandedDescription: number
    glossaryTermsMatched: number
    glossaryTermsNewlyCovered: number
  }
  objects: TmdlObjectImprovement[]
  glossaryAlignments: GlossaryAlignmentItem[]
  unifiedDiff: string
  improvementsSummary: string[]
}

type TmdlCompareResponse = {
  comparedAt: string
  organizationId: string | null
  semanticModelId: string | null
  totals: {
    filesCompared: number
    objectsEvaluated: number
    objectsAdded: number
    objectsImproved: number
    objectsRemoved: number
    objectsUnchanged: number
    descriptionsAddedOrImproved: number
    glossaryTermsEvaluated: number
    glossaryTermsMatched: number
    glossaryTermsNewlyCovered: number
  }
  overallHighlights: string[]
  glossarySummary: GlossaryAlignmentItem[]
  files: TmdlFileComparison[]
}

type TmdlDocRecord = {
  id: string
  name: string
  tableName?: string | null
  rawContent?: string | null
  enrichedContent?: string | null
  status?: string | null
}

/* -------------------------------------------------------------------------- */
/* Sample TMDL & Glossary Defaults                                            */
/* -------------------------------------------------------------------------- */

const SAMPLE_ORIGINAL_TMDL = `table FactOrders
\tcolumn OrderAmount
\t\tdataType: double
\tmeasure OrderSum = SUM(FactOrders[OrderAmount])
\t\tformatString: #,0.00`

const SAMPLE_ENRICHED_TMDL = `table FactOrders
\tdescription: "Fact table containing completed customer sales transactions and net revenue."
\tannotation GovernanceTier = "Certified"
\tcolumn OrderAmount
\t\tdataType: double
\t\tdescription: "Gross transaction amount in reporting currency before discounts."
\tmeasure OrderSum = SUM(FactOrders[OrderAmount])
\t\tdescription: "Total recognized Net Revenue across active orders."
\t\tformatString: #,0.00
\t\tannotation GlossaryTerm = "Net Revenue"`

const SAMPLE_GLOSSARY_TEXT = `Net Revenue | Total revenue after returns, allowances, and discounts. | Net Sales, Total Revenue
Customer Churn | Percentage of customers lost over a given period. | Churn Rate`

function parseGlossaryText(raw: string): GlossaryTermInput[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [termPart, defPart, synPart] = line
        .split('|')
        .map((s) => s?.trim() ?? '')
      const term = termPart || `Term ${index + 1}`
      const definition = defPart || `Business definition for ${term}.`
      const synonyms = synPart
        ? synPart
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : []
      return {
        id: `glossary-${index + 1}`,
        term,
        definition,
        synonyms,
      }
    })
}

function formatGlossaryTerms(terms: GlossaryTerm[]): string {
  return terms
    .map((term) => {
      const syns = Array.isArray(term.synonyms) ? term.synonyms.join(', ') : ''
      return syns
        ? `${term.term} | ${term.definition} | ${syns}`
        : `${term.term} | ${term.definition}`
    })
    .join('\n')
}

async function callCompareEndpoint(payload: {
  organizationId: string
  semanticModelId?: string
  originalFiles: TmdlDocumentInput[]
  enrichedFiles: TmdlDocumentInput[]
  glossaryTerms: GlossaryTermInput[]
  includeUnchanged: boolean
}): Promise<TmdlCompareResponse> {
  const token = session.getToken()
  const res = await fetch(`${API_BASE_URL}/tmdl-compare`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: token ? 'omit' : 'include',
    cache: 'no-store',
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    let message =
      res.statusText ||
      i18n.t('Request failed ({{status}})', {
        defaultValue: 'Request failed ({{status}})',
        status: res.status,
      })
    try {
      const errBody = (await res.json()) as { message?: string | string[] }
      if (errBody.message) {
        message = Array.isArray(errBody.message)
          ? errBody.message.join(', ')
          : errBody.message
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(message)
  }

  return (await res.json()) as TmdlCompareResponse
}

/* -------------------------------------------------------------------------- */
/* Page Component                                                             */
/* -------------------------------------------------------------------------- */

function TmdlCompareRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <TmdlComparePage />
    </LanguageCookieProvider>
  )
}

function TmdlComparePage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string; role?: Role }

  const [fileName, setFileName] = useState('tables/FactOrders.tmdl')
  const [semanticModelId, setSemanticModelId] = useState('')
  const [originalContent, setOriginalContent] = useState(SAMPLE_ORIGINAL_TMDL)
  const [enrichedContent, setEnrichedContent] = useState(SAMPLE_ENRICHED_TMDL)
  const [glossaryText, setGlossaryText] = useState(SAMPLE_GLOSSARY_TEXT)
  const [includeUnchanged, setIncludeUnchanged] = useState(false)

  const [savedDocs, setSavedDocs] = useState<TmdlDocRecord[]>([])
  const [selectedDocId, setSelectedDocId] = useState('')
  const [loadingOrgData, setLoadingOrgData] = useState(false)

  const [comparing, setComparing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [result, setResult] = useState<TmdlCompareResponse | null>(null)
  const [selectedFileIndex, setSelectedFileIndex] = useState(0)
  const [showUnifiedDiff, setShowUnifiedDiff] = useState(true)

  const loadOrganizationContext = useCallback(async () => {
    setLoadingOrgData(true)
    setErrorMessage(null)
    try {
      const token = session.getToken()
      const [glossaryItems, docsRes] = await Promise.all([
        api.glossary(orgId).catch(() => [] as GlossaryTerm[]),
        fetch(
          `${API_BASE_URL}/organizations/${encodeURIComponent(orgId)}/tmdl`,
          {
            headers: {
              Accept: 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            credentials: token ? 'omit' : 'include',
            cache: 'no-store',
          },
        )
          .then(async (r) =>
            r.ok ? ((await r.json()) as TmdlDocRecord[]) : [],
          )
          .catch(() => [] as TmdlDocRecord[]),
      ])

      if (glossaryItems.length > 0) {
        setGlossaryText(formatGlossaryTerms(glossaryItems))
      }
      setSavedDocs(Array.isArray(docsRes) ? docsRes : [])
    } finally {
      setLoadingOrgData(false)
    }
  }, [orgId])

  useEffect(() => {
    void loadOrganizationContext()
  }, [loadOrganizationContext])

  const handleLoadSavedDocument = (docId: string) => {
    setSelectedDocId(docId)
    const doc = savedDocs.find((d) => d.id === docId)
    if (!doc) return
    setFileName(doc.name || 'table.tmdl')
    if (doc.rawContent) setOriginalContent(doc.rawContent)
    if (doc.enrichedContent) setEnrichedContent(doc.enrichedContent)
  }

  const handleFileUpload = (
    event: ChangeEvent<HTMLInputElement>,
    target: 'original' | 'enriched',
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      setFileName(file.name)
      if (target === 'original') {
        setOriginalContent(text)
      } else {
        setEnrichedContent(text)
      }
    }
    reader.readAsText(file)
  }

  const parsedGlossary = useMemo(
    () => parseGlossaryText(glossaryText),
    [glossaryText],
  )

  const handleCompare = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (comparing) return

    if (!originalContent.trim() && !enrichedContent.trim()) {
      setErrorMessage(
        t('Provide original or enriched TMDL content to compare.'),
      )
      return
    }

    setComparing(true)
    setErrorMessage(null)
    setSelectedFileIndex(0)

    try {
      const normalizedName = fileName.trim() || 'model.tmdl'
      const response = await callCompareEndpoint({
        organizationId: orgId,
        ...(semanticModelId.trim()
          ? { semanticModelId: semanticModelId.trim() }
          : {}),
        originalFiles: originalContent.trim()
          ? [{ fileName: normalizedName, content: originalContent }]
          : [],
        enrichedFiles: enrichedContent.trim()
          ? [{ fileName: normalizedName, content: enrichedContent }]
          : [],
        glossaryTerms: parsedGlossary,
        includeUnchanged,
      })
      setResult(response)
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t('Failed to compare TMDL files.'),
      )
    } finally {
      setComparing(false)
    }
  }

  const activeFile =
    result?.files[selectedFileIndex] ?? result?.files[0] ?? null

  const activeLang = i18n.language || 'en'

  const inputClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'
  const codeAreaClass =
    'h-64 w-full rounded-md border border-neutral-300 bg-neutral-50 p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950'

  return (
    <div data-lang={activeLang} data-api-base={API_BASE_URL} className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('TMDL Enrichment & Glossary Comparison')}
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Compare original TMDL files against AI-enriched TMDL files and organization glossary terms to inspect added descriptions, annotations, and semantic coverage.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOrganizationContext()}
            disabled={loadingOrgData || comparing}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {loadingOrgData
              ? t('Syncing...')
              : t('Sync Glossary & TMDL Docs')}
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

      <form onSubmit={handleCompare} className="space-y-6">
        <section className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-5 sm:grid-cols-3 dark:border-neutral-800">
          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('TMDL File Name')}
            </span>
            <input
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="tables/FactOrders.tmdl"
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('Semantic Model ID (Optional)')}
            </span>
            <input
              value={semanticModelId}
              onChange={(e) => setSemanticModelId(e.target.value)}
              placeholder={t('model-id')}
              className={inputClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('Load Stored TMDL Document')}
            </span>
            <select
              value={selectedDocId}
              onChange={(e) => handleLoadSavedDocument(e.target.value)}
              className={inputClass}
            >
              <option value="">{t('— Custom / Sample —')}</option>
              {savedDocs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name} ({doc.status ?? t('RAW')})
                </option>
              ))}
            </select>
          </label>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="space-y-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{t('Original TMDL')}</h2>
              <label className="cursor-pointer rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
                {t('Upload .tmdl')}
                <input
                  type="file"
                  accept=".tmdl,.txt"
                  onChange={(e) => handleFileUpload(e, 'original')}
                  className="hidden"
                />
              </label>
            </div>
            <textarea
              value={originalContent}
              onChange={(e) => setOriginalContent(e.target.value)}
              spellCheck={false}
              className={codeAreaClass}
            />
          </section>

          <section className="space-y-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                {t('AI-Enriched TMDL')}
              </h2>
              <label className="cursor-pointer rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
                {t('Upload .tmdl')}
                <input
                  type="file"
                  accept=".tmdl,.txt"
                  onChange={(e) => handleFileUpload(e, 'enriched')}
                  className="hidden"
                />
              </label>
            </div>
            <textarea
              value={enrichedContent}
              onChange={(e) => setEnrichedContent(e.target.value)}
              spellCheck={false}
              className={codeAreaClass}
            />
          </section>
        </div>

        <section className="space-y-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">
                {t('Glossary Terms ({{count}})', {
                  count: parsedGlossary.length,
                })}
              </h2>
              <p className="text-xs text-neutral-500">
                {t('One term per line using')}{' '}
                <code className="font-mono">
                  {t('Term | Definition | Synonym 1, Synonym 2')}
                </code>
              </p>
            </div>
          </div>
          <textarea
            value={glossaryText}
            onChange={(e) => setGlossaryText(e.target.value)}
            spellCheck={false}
            className="h-28 w-full rounded-md border border-neutral-300 bg-neutral-50 p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950"
          />
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeUnchanged}
              onChange={(e) => setIncludeUnchanged(e.target.checked)}
            />
            <span>
              {t('Include unchanged TMDL objects in comparison output')}
            </span>
          </label>

          <button
            type="submit"
            disabled={comparing}
            className="rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {comparing ? t('Comparing...') : t('Compare TMDL & Glossary')}
          </button>
        </div>
      </form>

      {result && (
        <section className="space-y-6 border-t border-neutral-200 pt-8 dark:border-neutral-800">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">
                {t('Objects Improved')}
              </p>
              <p className="mt-1 text-2xl font-semibold">
                {result.totals.objectsImproved}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">
                {t('Descriptions Added / Refined')}
              </p>
              <p className="mt-1 text-2xl font-semibold">
                {result.totals.descriptionsAddedOrImproved}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">
                {t('Glossary Terms Matched')}
              </p>
              <p className="mt-1 text-2xl font-semibold">
                {result.totals.glossaryTermsMatched}/
                {result.totals.glossaryTermsEvaluated}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">
                {t('Newly Covered Terms')}
              </p>
              <p className="mt-1 text-2xl font-semibold">
                {result.totals.glossaryTermsNewlyCovered}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              {t('Key Improvements')}
            </h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
              {result.overallHighlights.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          {result.glossarySummary.length > 0 && (
            <div className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
                {t('Glossary Alignment Summary')}
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-800">
                      <th className="py-2 pr-4">{t('Term')}</th>
                      <th className="py-2 pr-4">{t('Original')}</th>
                      <th className="py-2 pr-4">{t('Enriched')}</th>
                      <th className="py-2 pr-4">{t('New Coverage')}</th>
                      <th className="py-2">{t('Matched Aliases')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
                    {result.glossarySummary.map((g) => (
                      <tr key={g.term}>
                        <td className="py-2.5 pr-4 font-medium">{g.term}</td>
                        <td className="py-2.5 pr-4">
                          {g.presentInOriginal ? t('Yes') : t('No')}
                        </td>
                        <td className="py-2.5 pr-4">
                          {g.presentInEnriched ? t('Yes') : t('No')}
                        </td>
                        <td className="py-2.5 pr-4">
                          {g.newlyCoveredByEnrichment ? t('Yes') : t('No')}
                        </td>
                        <td className="py-2.5 text-xs text-neutral-500">
                          {g.matchedAliases.length > 0
                            ? g.matchedAliases.join(', ')
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeFile && (
            <div className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {result.files.map((f, index) => (
                    <button
                      key={f.fileName}
                      type="button"
                      onClick={() => setSelectedFileIndex(index)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                        index === selectedFileIndex
                          ? 'bg-yellow-600 text-white'
                          : 'border border-neutral-300 dark:border-neutral-700'
                      }`}
                    >
                      {f.fileName}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowUnifiedDiff((prev) => !prev)}
                  className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  {showUnifiedDiff
                    ? t('Hide Unified Diff')
                    : t('Show Unified Diff')}
                </button>
              </div>
              {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">
                  {t('Object-Level Improvements ({{count}})', {
                    count: activeFile.objects.length,
                  })}
                </h3>
                {activeFile.objects.length === 0 ? (
                  <p className="text-sm text-neutral-500">
                    {t('No object changes to display with current filter.')}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activeFile.objects.map((obj) => (
                      <article
                        key={obj.key}
                        className="space-y-2 rounded-md border border-neutral-200 p-4 dark:border-neutral-800"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono text-xs uppercase text-neutral-500">
                              {t(obj.kind)}
                            </span>{' '}
                            <span className="font-semibold">{obj.name}</span>
                            {obj.parentTable && (
                              <span className="ml-2 text-xs text-neutral-500">
                                {t('in {{table}}', { table: obj.parentTable })}
                              </span>
                            )}
                          </div>
                          <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium uppercase dark:bg-neutral-800">
                            {t(obj.status)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                          <div className="rounded bg-neutral-50 p-2.5 dark:bg-neutral-900/60">
                            <p className="font-medium text-neutral-500">
                              {t('Original Description')}
                            </p>
                            <p className="mt-1">
                              {obj.originalDescription ?? t('None')}
                            </p>
                          </div>
                          <div className="rounded bg-neutral-50 p-2.5 dark:bg-neutral-900/60">
                            <p className="font-medium text-neutral-500">
                              {t('Enriched Description')}
                            </p>
                            <p className="mt-1">
                              {obj.enrichedDescription ?? t('None')}
                            </p>
                          </div>
                        </div>

                        {obj.highlights.length > 0 && (
                          <ul className="list-disc space-y-1 pl-5 text-xs text-neutral-700 dark:text-neutral-300">
                            {obj.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>

              {showUnifiedDiff && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">{t('Unified Diff')}</h3>
                  <pre className="max-h-96 overflow-auto rounded-md border border-neutral-200 bg-neutral-50 p-3 font-mono text-xs leading-relaxed dark:border-neutral-800 dark:bg-neutral-950">
                    {activeFile.unifiedDiff}
                  </pre>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
