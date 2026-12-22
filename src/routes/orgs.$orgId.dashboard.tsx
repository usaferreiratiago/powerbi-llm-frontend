// src/routes/orgs.$orgId.dashboard.tsx
import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/dashboard')({
  component: DashboardRouteComponent,
})

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL = 'https://powerbi-llm.vercel.app/api/v1'

function resolveApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim()

  const raw =
    envBase ||
    (import.meta.env.PROD
      ? PRODUCTION_API_BASE_URL
      : 'http://localhost:3000/api/v1')
  const trimmed = raw.replace(/\/+$/, '')

  if (/\/api\/v\d+$/i.test(trimmed)) {
    return trimmed
  }
  return `${trimmed}/api/v1`
}

const API_BASE_URL = resolveApiBaseUrl()

const LIMITS = {
  title: 120,
  semanticModelId: 120,
  method: 120,
  toolName: 120,
  workspaceId: 120,
  jsonPayload: 20000,
} as const

const DEFAULT_PAGES = [
  'Semantic Model',
  'Prompts & TMDL',
  'Impact & Effectiveness',
  'Accuracy Drill-Down',
] as const

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options })

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type MaturityStage = 'Initial' | 'Developing' | 'Advanced' | 'MCP Ready'

type TmdlObjectMetric = {
  documentId: string
  documentName: string
  documentStatus: string
  tableName: string
  kind: 'table' | 'measure' | 'column'
  name: string
  hasDescription: boolean
  hasSynonyms: boolean
  hasEnrichmentStatus: boolean
  completenessScore: number
}

type DocumentMetricSummary = {
  id: string
  name: string
  tableName: string | null
  status: string
  objectCount: number
  avgCompletenessPct: number
  updatedAt: string
}

type DashboardSummaryResponse = {
  organizationId: string
  generatedAtUtc: string
  filters: {
    semanticModelId: string | null
    status: string
    weights: {
      completeness: number
      manualReview: number
      readiness: number
    }
  }
  counts: {
    documents: number
    enrichedDocuments: number
    rawDocuments: number
    glossaryTerms: number
    totalObjects: number
    tables: number
    measures: number
    columns: number
    objectsWithDescription: number
    objectsWithSynonyms: number
  }
  kpis: {
    completenessPct: number
    manualReviewPct: number
    readinessPct: number
    mcpReadyPct: number
    maturityStage: MaturityStage
  }
  byDocument: DocumentMetricSummary[]
  objects?: TmdlObjectMetric[]
}

type GeneratedPbipBundle = {
  projectName: string
  files: Record<string, string>
  summary: DashboardSummaryResponse
}

type ApiErrorResponse = {
  message?: string | string[]
  error?: string
  statusCode?: number
}

class ApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

/* -------------------------------------------------------------------------- */
/* Authentication                                                             */
/* -------------------------------------------------------------------------- */

const TOKEN_STORAGE_KEYS = [
  'accessToken',
  'access_token',
  'token',
  'authToken',
  'auth_token',
  'jwt',
  'auth',
  'session',
  'user',
] as const

const TOKEN_OBJECT_KEYS = [
  'accessToken',
  'access_token',
  'token',
  'authToken',
  'auth_token',
  'jwt',
] as const

const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

function isJwtValid(token: string): boolean {
  if (!JWT_PATTERN.test(token)) {
    return true
  }

  try {
    const payloadSegment = token.split('.')[1]
    const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      '=',
    )
    const decoded = JSON.parse(atob(padded)) as { exp?: unknown }

    if (typeof decoded.exp === 'number') {
      return decoded.exp * 1000 > Date.now()
    }
  } catch {
    return false
  }

  return true
}

function extractToken(
  value: unknown,
  depth = 0,
  requireJwtFormat = false,
): string | null {
  if (!value || depth > 4) {
    return null
  }

  if (typeof value === 'string') {
    const normalized = value.trim()
    if (!normalized) {
      return null
    }

    if (normalized.startsWith('Bearer ')) {
      const stripped = normalized.slice(7).trim()
      return stripped && (!requireJwtFormat || JWT_PATTERN.test(stripped))
        ? stripped
        : null
    }

    if (
      (normalized.startsWith('{') && normalized.endsWith('}')) ||
      (normalized.startsWith('"') && normalized.endsWith('"'))
    ) {
      try {
        const parsed: unknown = JSON.parse(normalized)
        return extractToken(parsed, depth + 1, requireJwtFormat)
      } catch {
        return !requireJwtFormat || JWT_PATTERN.test(normalized)
          ? normalized
          : null
      }
    }

    if (requireJwtFormat && !JWT_PATTERN.test(normalized)) {
      return null
    }

    return normalized
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const key of TOKEN_OBJECT_KEYS) {
      if (key in record) {
        const found = extractToken(record[key], depth + 1, requireJwtFormat)
        if (found) {
          return found
        }
      }
    }
    for (const nested of Object.values(record)) {
      if (nested && typeof nested === 'object') {
        const found = extractToken(nested, depth + 1, requireJwtFormat)
        if (found) {
          return found
        }
      }
    }
  }

  return null
}

function getToken(): string | null {
  if (typeof window === 'undefined') {
    return null
  }

  const storages: Storage[] = []
  try {
    storages.push(window.localStorage)
  } catch {
    // Ignore storage read errors.
  }
  try {
    storages.push(window.sessionStorage)
  } catch {
    // Ignore storage read errors.
  }

  let fallbackExpiredToken: string | null = null

  for (const storage of storages) {
    for (const key of TOKEN_STORAGE_KEYS) {
      try {
        const token = extractToken(storage.getItem(key))
        if (token) {
          if (isJwtValid(token)) {
            return token
          }
          fallbackExpiredToken ??= token
        }
      } catch {
        // Ignore storage read errors.
      }
    }
  }

  for (const storage of storages) {
    try {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index)
        if (!key) {
          continue
        }
        const token = extractToken(storage.getItem(key), 0, true)
        if (token) {
          if (isJwtValid(token)) {
            return token
          }
          fallbackExpiredToken ??= token
        }
      }
    } catch {
      // Ignore storage iteration errors.
    }
  }

  return fallbackExpiredToken
}

/* -------------------------------------------------------------------------- */
/* HTTP & helpers                                                             */
/* -------------------------------------------------------------------------- */

function getErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') {
    return fallback
  }
  const response = body as ApiErrorResponse
  if (Array.isArray(response.message)) {
    return response.message.join(', ')
  }
  if (typeof response.message === 'string' && response.message.trim()) {
    return response.message
  }
  if (typeof response.error === 'string' && response.error.trim()) {
    return response.error
  }
  return fallback
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers = new Headers(init.headers)

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const url = `${API_BASE_URL}${path}`
  let response: Response

  try {
    response = await fetch(url, {
      ...init,
      headers,
      credentials: token ? 'omit' : 'include',
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(
      0,
      tNonHook(
        'Unable to connect to the server. Check your network connection and API URL.',
      ),
    )
  }

  if (response.status === 204) {
    if (!response.ok) {
      throw new ApiError(
        response.status,
        response.statusText || tNonHook('Request failed.'),
      )
    }
    return undefined as T
  }

  const contentType = response.headers.get('content-type') ?? ''
  const body: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null)

  if (!response.ok) {
    const fallback =
      response.statusText ||
      tNonHook('Request failed with status {{status}}.', {
        status: response.status,
      })
    throw new ApiError(response.status, getErrorMessage(body, fallback), body)
  }

  return body as T
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* -------------------------------------------------------------------------- */
/* Dashboard Page                                                             */
/* -------------------------------------------------------------------------- */

function DashboardRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <DashboardPage />
    </LanguageCookieProvider>
  )
}

function DashboardPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [statusFilter, setStatusFilter] = useState<'all' | 'RAW' | 'ENRICHED'>(
    'all',
  )
  const [semanticModelId, setSemanticModelId] = useState('')
  const [completenessWeight, setCompletenessWeight] = useState(0.35)
  const [manualReviewWeight, setManualReviewWeight] = useState(0.35)
  const [readinessWeight, setReadinessWeight] = useState(0.3)

  const [reportTitle, setReportTitle] = useState('Semantic Model Monitor')
  const [selectedPages, setSelectedPages] = useState<string[]>([
    ...DEFAULT_PAGES,
  ])
  const [customPageInput, setCustomPageInput] = useState('')
  const [kindFilter, setKindFilter] = useState<
    'all' | 'table' | 'measure' | 'column'
  >('all')

  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null)
  const [pbipBundle, setPbipBundle] = useState<GeneratedPbipBundle | null>(
    null,
  )
  const [selectedBundleFile, setSelectedBundleFile] = useState<string | null>(
    null,
  )

  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [statusToast, setStatusToast] = useState<string | null>(null)

  const requestId = useRef(0)

  const fetchSummary = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setErrorMessage(null)

    try {
      const params = new URLSearchParams()
      params.set('status', statusFilter)
      params.set('includeObjects', 'true')
      params.set('completenessWeight', String(completenessWeight))
      params.set('manualReviewWeight', String(manualReviewWeight))
      params.set('readinessWeight', String(readinessWeight))
      if (semanticModelId.trim()) {
        params.set('semanticModelId', semanticModelId.trim())
      }

      const data = await request<DashboardSummaryResponse>(
        `/organizations/${encodeURIComponent(orgId)}/dashboard/summary?${params.toString()}`,
      )

      if (currentRequest !== requestId.current) {
        return
      }
      setSummary(data)
    } catch (error) {
      if (currentRequest !== requestId.current) {
        return
      }
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(
          t('An unexpected error occurred while loading dashboard data.'),
        )
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [
    orgId,
    statusFilter,
    semanticModelId,
    completenessWeight,
    manualReviewWeight,
    readinessWeight,
    t,
  ])

  useEffect(() => {
    void fetchSummary()
    return () => {
      requestId.current += 1
    }
  }, [fetchSummary])

  useEffect(() => {
    if (!statusToast) {
      return
    }
    const timeout = window.setTimeout(() => {
      setStatusToast(null)
    }, 3500)
    return () => {
      window.clearTimeout(timeout)
    }
  }, [statusToast])

  const togglePage = (page: string) => {
    setSelectedPages((prev) =>
      prev.includes(page)
        ? prev.filter((item) => item !== page)
        : [...prev, page],
    )
  }

  const handleAddCustomPage = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = customPageInput.trim()
    if (!trimmed) {
      return
    }
    if (!selectedPages.includes(trimmed)) {
      setSelectedPages((prev) => [...prev, trimmed])
    }
    setCustomPageInput('')
  }

  const handleExportPbip = async () => {
    if (exporting) {
      return
    }
    setExporting(true)
    setErrorMessage(null)

    try {
      const resolvedTitle = reportTitle.trim() || t('Semantic Model Monitor')
      const bundle = await request<GeneratedPbipBundle>(
        `/organizations/${encodeURIComponent(orgId)}/dashboard/export-pbip`,
        {
          method: 'POST',
          body: JSON.stringify({
            format: 'json',
            title: resolvedTitle,
            pages:
              selectedPages.length > 0 ? selectedPages : [...DEFAULT_PAGES],
            ...(semanticModelId.trim()
              ? { semanticModelId: semanticModelId.trim() }
              : {}),
            completenessWeight,
            manualReviewWeight,
            readinessWeight,
          }),
        },
      )

      setPbipBundle(bundle)
      const fileKeys = Object.keys(bundle.files)
      setSelectedBundleFile(fileKeys[0] ?? null)
      setStatusToast(
        t('Generated PBIP bundle "{{projectName}}".', {
          projectName: bundle.projectName,
        }),
      )
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Failed to generate PBIP dashboard bundle.'))
      }
    } finally {
      setExporting(false)
    }
  }

  const handleDownloadZipBundle = async () => {
    if (exporting) {
      return
    }
    setExporting(true)
    setErrorMessage(null)

    try {
      const resolvedTitle = reportTitle.trim() || t('Semantic Model Monitor')
      const token = getToken()
      const headers = new Headers({
        'Content-Type': 'application/json',
        Accept: 'application/zip',
      })
      if (token) {
        headers.set('Authorization', `Bearer ${token}`)
      }

      const response = await fetch(
        `${API_BASE_URL}/organizations/${encodeURIComponent(orgId)}/dashboard/export-pbip`,
        {
          method: 'POST',
          headers,
          credentials: token ? 'omit' : 'include',
          body: JSON.stringify({
            format: 'zip',
            title: resolvedTitle,
            pages:
              selectedPages.length > 0 ? selectedPages : [...DEFAULT_PAGES],
            ...(semanticModelId.trim()
              ? { semanticModelId: semanticModelId.trim() }
              : {}),
            completenessWeight,
            manualReviewWeight,
            readinessWeight,
          }),
        },
      )

      if (!response.ok) {
        throw new ApiError(response.status, t('Failed to download PBIP zip.'))
      }

      const blob = await response.blob()
      const safeName =
        resolvedTitle
          .replace(/[^A-Za-z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'Semantic_Model_Monitor'

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${safeName}.zip`
      link.click()
      URL.revokeObjectURL(url)
      setStatusToast(
        t('Downloaded {{fileName}}', { fileName: `${safeName}.zip` }),
      )
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Failed to download PBIP zip archive.'))
      }
    } finally {
      setExporting(false)
    }
  }

  const handleDownloadJsonBundle = () => {
    if (!pbipBundle) {
      return
    }
    const blob = new Blob([JSON.stringify(pbipBundle, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${pbipBundle.projectName}_pbip_bundle.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const filteredObjects = useMemo(() => {
    const list = summary?.objects ?? []
    if (kindFilter === 'all') {
      return list
    }
    return list.filter((item) => item.kind === kindFilter)
  }, [summary?.objects, kindFilter])

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            {t('Semantic Model Governance Dashboard')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Monitor TMDL metadata completeness, readiness, and MCP readiness score natively from your organization data, customize scoring weights, and generate default Power BI (.pbip) project bundles.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchSummary()}
            disabled={loading}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            {loading ? t('Refreshing...') : t('Refresh Summary')}
          </button>
          <button
            type="button"
            onClick={() => void handleExportPbip()}
            disabled={exporting}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {exporting ? t('Generating PBIP...') : t('Generate Default PBIP')}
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

      {/* Customization & Filters */}
      <section className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
          {t('Dashboard Filters & Scoring Weights')}
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t('TMDL Status')}</span>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'RAW' | 'ENRICHED')
              }
              className={fieldClass}
            >
              <option value="all">{t('All Documents')}</option>
              <option value="ENRICHED">{t('Enriched Only')}</option>
              <option value="RAW">{t('Raw Only')}</option>
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('Semantic Model ID')}
            </span>
            <input
              value={semanticModelId}
              maxLength={LIMITS.semanticModelId}
              onChange={(e) => setSemanticModelId(e.target.value)}
              placeholder={t('Optional filter')}
              className={fieldClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('Completeness Weight ({{weight}})', {
                weight: completenessWeight,
              })}
            </span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={completenessWeight}
              onChange={(e) => setCompletenessWeight(Number(e.target.value))}
              className={fieldClass}
            />
          </label>
          {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('Manual Review Weight ({{weight}})', {
                weight: manualReviewWeight,
              })}
            </span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={manualReviewWeight}
              onChange={(e) => setManualReviewWeight(Number(e.target.value))}
              className={fieldClass}
            />
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-medium">
              {t('Readiness Weight ({{weight}})', { weight: readinessWeight })}
            </span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={readinessWeight}
              onChange={(e) => setReadinessWeight(Number(e.target.value))}
              className={fieldClass}
            />
          </label>
        </div>
      </section>

      {/* KPI Cards */}
      {summary && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-xs text-neutral-500">{t('MCP Ready Score')}</p>
            <p className="mt-1 text-2xl font-semibold">
              {summary.kpis.mcpReadyPct.toFixed(1)}%
            </p>
            <p className="mt-1 text-xs font-medium text-blue-600 dark:text-blue-400">
              {t('Stage')}: {t(summary.kpis.maturityStage)}
            </p>
          </div>

          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-xs text-neutral-500">
              {t('Metadata Completeness')}
            </p>
            <p className="mt-1 text-2xl font-semibold">
              {summary.kpis.completenessPct.toFixed(1)}%
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {t('{{described}} / {{total}} described', {
                described: summary.counts.objectsWithDescription,
                total: summary.counts.totalObjects,
              })}
            </p>
          </div>

          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-xs text-neutral-500">{t('Object Readiness')}</p>
            <p className="mt-1 text-2xl font-semibold">
              {summary.kpis.readinessPct.toFixed(1)}%
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {t('{{count}} with synonyms', {
                count: summary.counts.objectsWithSynonyms,
              })}
            </p>
          </div>

          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-xs text-neutral-500">{t('Semantic Objects')}</p>
            <p className="mt-1 text-2xl font-semibold">
              {summary.counts.totalObjects}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {t('{{tables}}T · {{measures}}M · {{columns}}C', {
                tables: summary.counts.tables,
                measures: summary.counts.measures,
                columns: summary.counts.columns,
              })}
            </p>
          </div>

          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-xs text-neutral-500">
              {t('TMDL Docs & Glossary')}
            </p>
            <p className="mt-1 text-2xl font-semibold">
              {summary.counts.documents}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {t('{{count}} glossary terms', {
                count: summary.counts.glossaryTerms,
              })}
            </p>
          </div>
        </section>
      )}

      {/* Default PBIP Customization */}
      <section className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">
              {t('Default Power BI (.pbip) Dashboard Generator')}
            </h2>
            <p className="text-xs text-neutral-500">
              {t(
                'Customize report title and pages before generating the PBIP project files and governance model.',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadZipBundle()}
              disabled={exporting}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {t('Download PBIP (.zip)')}
            </button>
            {pbipBundle && (
              <button
                type="button"
                onClick={handleDownloadJsonBundle}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
              >
                {t('Download Bundle (.json)')}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="block text-xs">
            <span className="mb-1 block font-medium">{t('Report Title')}</span>
            <input
              value={reportTitle}
              maxLength={LIMITS.title}
              onChange={(e) => setReportTitle(e.target.value)}
              className={fieldClass}
            />
          </label>

          <form onSubmit={handleAddCustomPage} className="flex items-end gap-2">
            <label className="block flex-1 text-xs">
              <span className="mb-1 block font-medium">
                {t('Add Custom Page')}
              </span>
              <input
                value={customPageInput}
                onChange={(e) => setCustomPageInput(e.target.value)}
                placeholder={t('e.g. Glossary Alignment')}
                className={fieldClass}
              />
            </label>
            <button
              type="submit"
              className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
            >
              {t('Add')}
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          {Array.from(new Set([...DEFAULT_PAGES, ...selectedPages])).map(
            (page) => {
              const active = selectedPages.includes(page)
              return (
                <button
                  key={page}
                  type="button"
                  onClick={() => togglePage(page)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'border-yellow-500 bg-yellow-500 text-white'
                      : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900'
                  }`}
                >
                  {t(page)}
                </button>
              )
            },
          )}
        </div>

        {pbipBundle && (
          <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-neutral-500">
                {t('Generated Files ({{count}}):', {
                  count: Object.keys(pbipBundle.files).length,
                })}
              </span>
              {Object.keys(pbipBundle.files).map((filePath) => (
                <button
                  key={filePath}
                  type="button"
                  onClick={() => setSelectedBundleFile(filePath)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] ${
                    selectedBundleFile === filePath
                      ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                      : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                  }`}
                >
                  {filePath}
                </button>
              ))}
            </div>

            {selectedBundleFile && pbipBundle.files[selectedBundleFile] && (
              <pre className="max-h-72 overflow-auto rounded-md bg-neutral-50 p-3 font-mono text-xs dark:bg-neutral-900/70">
                {pbipBundle.files[selectedBundleFile]}
              </pre>
            )}
          </div>
        )}
      </section>

      {/* By Document & Object Breakdown */}
      {summary && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-2 lg:col-span-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              {t('Completeness by TMDL Document')}
            </h2>

            {summary.byDocument.length === 0 ? (
              <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-800">
                {t('No TMDL documents match the active filter.')}
              </p>
            ) : (
              <ul className="space-y-2">
                {summary.byDocument.map((doc) => (
                  <li
                    key={doc.id}
                    className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold">{doc.name}</p>
                      <span className="text-xs font-semibold">
                        {doc.avgCompletenessPct.toFixed(1)}%
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-neutral-500">
                      {t('Status')}: {t(doc.status)} ·{' '}
                      {t('{{count}} objects', { count: doc.objectCount })}
                      {doc.tableName
                        ? ` · ${t('Table')}: ${doc.tableName}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                {t('Semantic Objects ({{count}})', {
                  count: filteredObjects.length,
                })}
              </h2>

              <div className="flex gap-1">
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'table', label: 'Table' },
                    { key: 'measure', label: 'Measure' },
                    { key: 'column', label: 'Column' },
                  ] as const
                ).map((kind) => (
                  <button
                    key={kind.key}
                    type="button"
                    onClick={() => setKindFilter(kind.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      kindFilter === kind.key
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                        : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700'
                    }`}
                  >
                    {t(kind.label)}
                  </button>
                ))}
              </div>
            </div>

            {filteredObjects.length === 0 ? (
              <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-800">
                {t('No parsed TMDL objects available.')}
              </p>
            ) : (
              <div className="max-h-96 overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900/60">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t('Object')}</th>
                      <th className="px-3 py-2 font-medium">{t('Type')}</th>
                      <th className="px-3 py-2 font-medium">{t('Table')}</th>
                      <th className="px-3 py-2 font-medium">
                        {t('Desc / Syn')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('Score')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {filteredObjects.map((obj, idx) => (
                      <tr
                        key={`${obj.documentId}-${obj.kind}-${obj.name}-${idx}`}
                      >
                        <td className="px-3 py-2 font-mono font-medium">
                          {obj.name}
                        </td>
                        <td className="px-3 py-2">
                          {t(
                            obj.kind.charAt(0).toUpperCase() + obj.kind.slice(1),
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-neutral-500">
                          {obj.tableName}
                        </td>
                        <td className="px-3 py-2">
                          {obj.hasDescription ? t('Desc') : '—'} ·{' '}
                          {obj.hasSynonyms ? t('Syn') : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {obj.completenessScore.toFixed(0)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {statusToast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
        >
          {statusToast}
        </div>
      )}
    </main>
  )
}
