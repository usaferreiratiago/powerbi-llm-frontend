// src/routes/orgs.$orgId.measures.tsx
import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/measures')({
  component: MeasuresRouteComponent,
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
  name: 200,
  description: 2000,
  businessDefinition: 2000,
  synonyms: 50,
  targetTable: 200,
  minPageSize: 1,
  maxPageSize: 500,
} as const

const PAGE_SIZE_PRESETS = [10, 20, 50, 100] as const
const DEFAULT_PAGE_SIZE = 20

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options })

/* -------------------------------------------------------------------------- */
/* API types                                                                  */
/* -------------------------------------------------------------------------- */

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

type SemanticModelSummary = {
  id: string
  name: string
  description?: string | null
  sourceType?: string
  status?: string
  version?: number
}

type Measure = {
  id: string
  organizationId: string
  semanticModelId: string
  name: string
  expression: string
  description?: string | null
  businessDefinition?: string | null
  synonyms: string[]
  approved: boolean
  createdAt: string
  updatedAt: string
}

type ImportedMeasureSummary = {
  id: string
  name: string
  action: 'created' | 'updated' | 'skipped'
}

type ImportTmdlResult = {
  tableName: string
  totalParsed: number
  createdCount: number
  updatedCount: number
  skippedCount: number
  items: ImportedMeasureSummary[]
}

type Role = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'

type CurrentUser = {
  id?: string
  sub?: string
  email?: string
  userId?: string
}

type MemberRecord = {
  role?: string
  userId?: string
  email?: string
  user?: {
    id?: string
    email?: string
  }
}

type FormState = {
  name: string
  expression: string
  description: string
  businessDefinition: string
  synonyms: string
}

const EMPTY_FORM: FormState = {
  name: '',
  expression: '',
  description: '',
  businessDefinition: '',
  synonyms: '',
}

const ROLE_RANK: Record<Role, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
  OWNER: 4,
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
    // Ignore storage read errors in restricted environments.
  }

  try {
    storages.push(window.sessionStorage)
  } catch {
    // Ignore storage read errors in restricted environments.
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
/* HTTP client                                                                */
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

  let body: unknown = null

  if (contentType.includes('application/json')) {
    body = await response.json().catch(() => null)
  } else {
    body = await response.text().catch(() => null)
  }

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

/* -------------------------------------------------------------------------- */
/* Utilities                                                                  */
/* -------------------------------------------------------------------------- */

function parseSynonyms(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,\n]/)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  )
}

function normalizeSynonyms(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter((item): item is string => typeof item === 'string')
}

function normalizeMeasure(raw: Measure): Measure {
  return {
    ...raw,
    synonyms: normalizeSynonyms(raw.synonyms),
    approved: Boolean(raw.approved),
  }
}

function sortByName(first: Measure, second: Measure): number {
  return first.name.localeCompare(second.name, undefined, {
    sensitivity: 'base',
  })
}

function normalizeRole(value: unknown): Role | null {
  if (typeof value !== 'string') {
    return null
  }

  const upper = value.toUpperCase()

  if (
    upper === 'OWNER' ||
    upper === 'ADMIN' ||
    upper === 'EDITOR' ||
    upper === 'VIEWER'
  ) {
    return upper
  }

  return null
}

function extractList<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) {
    return payload as T[]
  }

  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>
    if (Array.isArray(record.data)) return record.data as T[]
    if (Array.isArray(record.items)) return record.items as T[]
    if (Array.isArray(record.members)) return record.members as T[]
    if (Array.isArray(record.models)) return record.models as T[]
  }

  return []
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

function sanitizePageSize(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return DEFAULT_PAGE_SIZE
  }
  const integer = Math.floor(numeric)
  if (integer < LIMITS.minPageSize) {
    return LIMITS.minPageSize
  }
  if (integer > LIMITS.maxPageSize) {
    return LIMITS.maxPageSize
  }
  return integer
}

function getPageNumbers(
  currentPage: number,
  totalPages: number,
): (number | 'ellipsis')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }

  const pages: (number | 'ellipsis')[] = [1]
  const start = Math.max(2, currentPage - 1)
  const end = Math.min(totalPages - 1, currentPage + 1)

  if (start > 2) {
    pages.push('ellipsis')
  }

  for (let page = start; page <= end; page += 1) {
    pages.push(page)
  }

  if (end < totalPages - 1) {
    pages.push('ellipsis')
  }

  pages.push(totalPages)
  return pages
}

/* -------------------------------------------------------------------------- */
/* Measures page                                                              */
/* -------------------------------------------------------------------------- */

function MeasuresRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <MeasuresPage />
    </LanguageCookieProvider>
  )
}

function MeasuresPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [models, setModels] = useState<SemanticModelSummary[]>([])
  const [selectedModelId, setSelectedModelId] = useState('')
  const [modelsLoading, setModelsLoading] = useState(true)

  const [measures, setMeasures] = useState<Measure[]>([])
  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)

  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [approvalFilter, setApprovalFilter] = useState<
    'all' | 'approved' | 'unapproved'
  >('all')

  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)
  const [pageSizeInput, setPageSizeInput] = useState<string>(
    String(DEFAULT_PAGE_SIZE),
  )

  const [editing, setEditing] = useState<Measure | 'new' | null>(null)
  const [importingTmdl, setImportingTmdl] = useState(false)
  const [deleting, setDeleting] = useState<Measure | null>(null)
  const [togglingApprovalId, setTogglingApprovalId] = useState<string | null>(
    null,
  )

  const [toast, setToast] = useState<string | null>(null)

  const requestId = useRef(0)

  const canEdit =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.EDITOR
  const canApprove =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN
  const canDelete =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN

  /* ------------------------------------------------------------------------ */
  /* Load semantic models and user role                                       */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    let active = true
    setModelsLoading(true)

    void (async () => {
      const [modelsOutcome, meOutcome, membersOutcome] =
        await Promise.allSettled([
          request<
            | SemanticModelSummary[]
            | {
                data?: SemanticModelSummary[]
                items?: SemanticModelSummary[]
                models?: SemanticModelSummary[]
              }
          >(`/organizations/${encodeURIComponent(orgId)}/semantic-models`),
          request<CurrentUser | { user?: CurrentUser }>('/auth/me'),
          request<
            | MemberRecord[]
            | {
                data?: MemberRecord[]
                items?: MemberRecord[]
                members?: MemberRecord[]
              }
          >(`/organizations/${encodeURIComponent(orgId)}/members`),
        ])

      if (!active) {
        return
      }

      if (membersOutcome.status === 'fulfilled') {
        const members = extractList<MemberRecord>(membersOutcome.value)
        const rawMe =
          meOutcome.status === 'fulfilled' && meOutcome.value
            ? meOutcome.value
            : null
        const me: CurrentUser | null =
          rawMe && typeof rawMe === 'object' && 'user' in rawMe && rawMe.user
            ? rawMe.user
            : (rawMe as CurrentUser | null)

        const meId = me?.id ?? me?.sub ?? me?.userId
        const meEmail = me?.email?.toLowerCase()

        const matched = members.find((member) => {
          const memberId = member.user?.id ?? member.userId
          const memberEmail = (
            member.user?.email ?? member.email
          )?.toLowerCase()

          if (meId && memberId && memberId === meId) {
            return true
          }
          if (meEmail && memberEmail && memberEmail === meEmail) {
            return true
          }
          return false
        })

        const resolvedRole = normalizeRole(matched?.role)
        setRole(resolvedRole)
        setRoleResolved(resolvedRole !== null)
      }

      if (modelsOutcome.status === 'fulfilled') {
        const list = extractList<SemanticModelSummary>(modelsOutcome.value)
        setModels(list)
        if (list.length > 0) {
          setSelectedModelId((current) => current || list[0].id)
        }
      }

      setModelsLoading(false)
    })()

    return () => {
      active = false
    }
  }, [orgId])

  /* ------------------------------------------------------------------------ */
  /* Load measures for selected semantic model                                */
  /* ------------------------------------------------------------------------ */

  const loadMeasures = useCallback(async () => {
    const modelId = selectedModelId.trim()
    if (!modelId) {
      setMeasures([])
      setLoadError(null)
      setLoading(false)
      return
    }

    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)

    try {
      const payload = await request<
        Measure[] | { data?: Measure[]; items?: Measure[] }
      >(
        `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures`,
      )

      if (currentRequest !== requestId.current) {
        return
      }

      const list = extractList<Measure>(payload).map(normalizeMeasure)
      setMeasures([...list].sort(sortByName))
    } catch (error) {
      if (currentRequest !== requestId.current) {
        return
      }

      if (isApiError(error)) {
        if (error.status === 401) {
          setLoadError(
            t(
              'Authentication failed. Missing or expired access token. Please sign in again.',
            ),
          )
        } else if (error.status === 403) {
          setLoadError(
            t(
              'You do not have permission to view measures for this semantic model.',
            ),
          )
        } else if (error.status === 404) {
          setLoadError(t('Semantic model or measures were not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(t('An unexpected error occurred while loading measures.'))
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, selectedModelId, t])

  useEffect(() => {
    void loadMeasures()

    return () => {
      requestId.current += 1
    }
  }, [loadMeasures])

  /* ------------------------------------------------------------------------ */
  /* Toast                                                                    */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    if (!toast) {
      return
    }

    const timeout = window.setTimeout(() => {
      setToast(null)
    }, 4000)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [toast])

  /* ------------------------------------------------------------------------ */
  /* Filtering and pagination                                                 */
  /* ------------------------------------------------------------------------ */

  const applyPageSize = useCallback((nextValue: number) => {
    const sanitized = sanitizePageSize(nextValue)
    setPageSize(sanitized)
    setPageSizeInput(String(sanitized))
    setPage(1)
  }, [])

  const handlePageSizeInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value
    setPageSizeInput(raw)

    if (raw.trim() === '') {
      return
    }

    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= LIMITS.minPageSize) {
      const clamped = Math.min(LIMITS.maxPageSize, Math.floor(parsed))
      setPageSize(clamped)
      setPage(1)
    }
  }

  const handlePageSizeInputBlur = () => {
    const trimmed = pageSizeInput.trim()
    if (!trimmed) {
      setPageSizeInput(String(pageSize))
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed < LIMITS.minPageSize) {
      applyPageSize(DEFAULT_PAGE_SIZE)
      return
    }
    applyPageSize(parsed)
  }

  useEffect(() => {
    setPage(1)
  }, [selectedModelId, search, approvalFilter])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()

    return measures.filter((item) => {
      if (approvalFilter === 'approved' && !item.approved) {
        return false
      }
      if (approvalFilter === 'unapproved' && item.approved) {
        return false
      }

      if (!query) {
        return true
      }

      return (
        item.name.toLowerCase().includes(query) ||
        item.expression.toLowerCase().includes(query) ||
        (item.description ?? '').toLowerCase().includes(query) ||
        (item.businessDefinition ?? '').toLowerCase().includes(query) ||
        item.synonyms.some((synonym) => synonym.toLowerCase().includes(query))
      )
    })
  }, [measures, search, approvalFilter])

  const effectivePageSize = sanitizePageSize(pageSize)
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize))
  const currentPage = Math.min(page, totalPages)

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages)
    }
  }, [page, totalPages])

  const paginatedMeasures = useMemo(() => {
    const startIndex = (currentPage - 1) * effectivePageSize
    return filtered.slice(startIndex, startIndex + effectivePageSize)
  }, [filtered, currentPage, effectivePageSize])

  const rangeStart =
    filtered.length === 0 ? 0 : (currentPage - 1) * effectivePageSize + 1
  const rangeEnd = Math.min(filtered.length, currentPage * effectivePageSize)

  const upsertLocal = useCallback((saved: Measure) => {
    const normalized = normalizeMeasure(saved)
    setMeasures((previous) =>
      [...previous.filter((item) => item.id !== normalized.id), normalized].sort(
        sortByName,
      ),
    )
  }, [])

  const handleToggleApproval = async (measure: Measure) => {
    if (togglingApprovalId) {
      return
    }

    const action = measure.approved ? 'revoke' : 'approve'
    setTogglingApprovalId(measure.id)

    try {
      const updated = await request<Measure>(
        `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(selectedModelId)}/measures/${encodeURIComponent(measure.id)}/${action}`,
        { method: 'POST' },
      )

      upsertLocal(updated)
      setToast(
        updated.approved
          ? t('"{{name}}" approved.', { name: updated.name })
          : t('"{{name}}" approval revoked.', { name: updated.name }),
      )
    } catch (error) {
      setToast(
        isApiError(error)
          ? error.message
          : t('Failed to update measure approval status.'),
      )
    } finally {
      setTogglingApprovalId(null)
    }
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('Semantic Measures')}</h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Manage DAX or semantic expressions, business definitions, and synonyms for your semantic models. Import measures directly from a {{file}} file or create them individually.',
              { file: '_measure.tmdl' },
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && selectedModelId.trim() && (
            <>
              <button
                type="button"
                onClick={() => setImportingTmdl(true)}
                className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('Import TMDL')}
              </button>

              <button
                type="button"
                onClick={() => setEditing('new')}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('+ New measure')}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Semantic model selector */}
      <section
        aria-label={t('Semantic model selection')}
        className="mb-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <label className="block max-w-md text-sm">
          <span className="mb-1 block font-medium">{t('Semantic Model')}</span>

          {models.length > 0 ? (
            <select
              value={selectedModelId}
              onChange={(event) => setSelectedModelId(event.target.value)}
              disabled={modelsLoading}
              className={fieldClass}
            >
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                  {model.status ? ` (${model.status})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={selectedModelId}
              onChange={(event) => setSelectedModelId(event.target.value)}
              placeholder={
                modelsLoading
                  ? t('Loading semantic models...')
                  : t('Enter semantic model UUID')
              }
              className={`${fieldClass} font-mono`}
            />
          )}
        </label>
      </section>

      {/* Search, approval filter & numeric per-page */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t(
              'Search measures, expressions, definitions or synonyms...',
            )}
            aria-label={t('Search measures')}
            className="w-full max-w-md rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700"
          />

          <div
            className="flex gap-1.5"
            role="group"
            aria-label={t('Approval filter')}
          >
            {(
              [
                ['all', 'All'],
                ['approved', 'Approved'],
                ['unapproved', 'Unapproved'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setApprovalFilter(value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  approvalFilter === value
                    ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                    : 'border border-neutral-300 hover:border-primary hover:bg-primary hover:text-primary-foreground dark:border-neutral-700'
                }`}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>

        {!loading && !loadError && (
          <div className="flex flex-wrap items-center gap-3 text-sm text-neutral-500">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <label htmlFor="measures-per-page" className="font-medium">
                {t('Per page:')}
              </label>
              <input
                id="measures-per-page"
                type="number"
                inputMode="numeric"
                min={LIMITS.minPageSize}
                max={LIMITS.maxPageSize}
                step={1}
                aria-label={t('Measures per page')}
                value={pageSizeInput}
                onChange={handlePageSizeInputChange}
                onBlur={handlePageSizeInputBlur}
                className="w-20 rounded-md border border-neutral-300 bg-transparent px-2 py-1 font-mono text-xs text-neutral-800 focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:text-neutral-200"
              />

              <div
                className="flex items-center gap-1"
                aria-label={t('Quick page sizes')}
              >
                {PAGE_SIZE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPageSize(preset)}
                    className={`rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                      effectivePageSize === preset
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-400 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <span>
              {filtered.length === 0
                ? t('0 of {{total}} {{label}}', {
                    total: measures.length,
                    label: measures.length === 1 ? t('measure') : t('measures'),
                  })
                : t('{{start}}–{{end}} of {{filtered}} ({{total}} total)', {
                    start: rangeStart,
                    end: rangeEnd,
                    filtered: filtered.length,
                    total: measures.length,
                  })}
            </span>
          </div>
        )}
      </div>

      {!selectedModelId.trim() && !modelsLoading && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">{t('No semantic model selected')}</p>
          <p className="mt-1 text-sm text-neutral-500">
            {t(
              'Select or enter a semantic model ID above to view and manage its measures.',
            )}
          </p>
        </div>
      )}

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading measures...')}
        </p>
      )}

      {!loading && loadError && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          <p>{loadError}</p>

          <button
            type="button"
            onClick={() => void loadMeasures()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading &&
        !loadError &&
        selectedModelId.trim() &&
        measures.length === 0 && (
          <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
            <p className="font-medium">{t('No measures yet')}</p>

            <p className="mt-1 text-sm text-neutral-500">
              {t(
                'Import measures from a {{file}} file or add your first semantic measure manually.',
                { file: '_measure.tmdl' },
              )}
            </p>

            {canEdit && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportingTmdl(true)}
                  className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  {t('Import TMDL')}
                </button>

                <button
                  type="button"
                  onClick={() => setEditing('new')}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('+ New measure')}
                </button>
              </div>
            )}
          </div>
        )}

      {!loading &&
        !loadError &&
        measures.length > 0 &&
        filtered.length === 0 && (
          <p className="py-12 text-center text-sm text-neutral-500">
            {t('No measures match your current filter.')}
          </p>
        )}

      {!loading && !loadError && paginatedMeasures.length > 0 && (
        <>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {paginatedMeasures.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-4 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-medium">{item.name}</h2>

                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        item.approved
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {item.approved ? t('Approved') : t('Unapproved')}
                    </span>
                  </div>

                  <pre className="mt-2 overflow-x-auto rounded-md bg-neutral-100 p-2.5 font-mono text-xs text-neutral-800 dark:bg-neutral-900 dark:text-neutral-200">
                    {item.expression}
                  </pre>

                  {item.businessDefinition && (
                    <p className="mt-2 whitespace-pre-line text-sm text-neutral-700 dark:text-neutral-300">
                      {item.businessDefinition}
                    </p>
                  )}

                  {item.description &&
                    item.description !== item.businessDefinition && (
                      <p className="mt-1 whitespace-pre-line text-xs text-neutral-500 dark:text-neutral-400">
                        {item.description}
                      </p>
                    )}

                  {item.synonyms.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.synonyms.map((synonym) => (
                        <span
                          key={synonym}
                          className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                        >
                          {synonym}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {(canEdit || canApprove || canDelete) && (
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {canApprove && (
                      <button
                        type="button"
                        disabled={togglingApprovalId === item.id}
                        onClick={() => void handleToggleApproval(item)}
                        className={`rounded-md border px-3 py-1 text-sm disabled:opacity-50 ${
                          item.approved
                            ? 'border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-900 dark:text-amber-300 dark:hover:bg-amber-950'
                            : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950'
                        }`}
                      >
                        {togglingApprovalId === item.id
                          ? t('Updating...')
                          : item.approved
                            ? t('Revoke')
                            : t('Approve')}
                      </button>
                    )}

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setEditing(item)}
                        className="rounded-md border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {t('Edit')}
                      </button>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleting(item)}
                        className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                      >
                        {t('Delete')}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {/* Pagination controls */}
          <nav
            aria-label={t('Measures pagination')}
            className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <p className="text-xs text-neutral-500">
              {t('Page')} <strong>{currentPage}</strong> {t('of')}{' '}
              <strong>{totalPages}</strong>{' '}
              {t('({{size}} per page · {{count}} {{label}})', {
                size: effectivePageSize,
                count: filtered.length,
                label:
                  filtered.length === 1
                    ? t('matching measure')
                    : t('matching measures'),
              })}
            </p>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(1)}
                disabled={currentPage <= 1}
                aria-label={t('First page')}
                className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('First')}
              </button>

              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                aria-label={t('Previous page')}
                className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('Previous')}
              </button>

              {getPageNumbers(currentPage, totalPages).map((entry, index) =>
                entry === 'ellipsis' ? (
                  <span
                    key={`ellipsis-${index}`}
                    className="px-2 py-1 text-xs text-neutral-400"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    onClick={() => setPage(entry)}
                    aria-current={entry === currentPage ? 'page' : undefined}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      entry === currentPage
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                        : 'border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {entry}
                  </button>
                ),
              )}

              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                aria-label={t('Next page')}
                className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('Next')}
              </button>

              <button
                type="button"
                onClick={() => setPage(totalPages)}
                disabled={currentPage >= totalPages}
                aria-label={t('Last page')}
                className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('Last')}
              </button>
            </div>
          </nav>
        </>
      )}

      {editing && selectedModelId.trim() && (
        <MeasureDialog
          orgId={orgId}
          modelId={selectedModelId}
          measure={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, created) => {
            upsertLocal(saved)
            setEditing(null)
            setToast(
              created
                ? t('"{{name}}" created successfully.', { name: saved.name })
                : t(
                    '"{{name}}" updated (approval reset to unapproved).',
                    { name: saved.name },
                  ),
            )
          }}
        />
      )}

      {importingTmdl && selectedModelId.trim() && (
        <ImportTmdlDialog
          orgId={orgId}
          modelId={selectedModelId}
          onClose={() => setImportingTmdl(false)}
          onImported={(result) => {
            setImportingTmdl(false)
            void loadMeasures()
            setToast(
              t(
                'Imported {{total}} measures from "{{table}}" ({{created}} created, {{updated}} updated, {{skipped}} skipped).',
                {
                  total: result.totalParsed,
                  table: result.tableName,
                  created: result.createdCount,
                  updated: result.updatedCount,
                  skipped: result.skippedCount,
                },
              ),
            )
          }}
        />
      )}

      {deleting && selectedModelId.trim() && (
        <DeleteMeasureDialog
          orgId={orgId}
          modelId={selectedModelId}
          measure={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setMeasures((previous) =>
              previous.filter((item) => item.id !== deleting.id),
            )
            setToast(
              t('"{{name}}" deleted successfully.', { name: deleting.name }),
            )
            setDeleting(null)
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
        >
          {toast}
        </div>
      )}
    </main>
  )
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

function Modal({
  title,
  onClose,
  disabled = false,
  children,
}: {
  title: string
  onClose: () => void
  disabled?: boolean
  children: ReactNode
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !disabled) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, disabled])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !disabled) {
          onClose()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg bg-white p-6 shadow-xl dark:bg-neutral-900"
      >
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>

        {children}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Import TMDL dialog                                                         */
/* -------------------------------------------------------------------------- */

function ImportTmdlDialog({
  orgId,
  modelId,
  onClose,
  onImported,
}: {
  orgId: string
  modelId: string
  onClose: () => void
  onImported: (result: ImportTmdlResult) => void
}) {
  const { t } = useTranslation()

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [tmdlContent, setTmdlContent] = useState('')
  const [targetTable, setTargetTable] = useState('_measure')
  const [overwriteExisting, setOverwriteExisting] = useState(true)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const isMounted = useRef(true)

  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
    }
  }, [])

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    setSelectedFile(file)
    setError(null)
  }

  const handleClearFile = () => {
    setSelectedFile(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (importing) {
      return
    }

    const trimmedContent = tmdlContent.trim()
    const trimmedTable = targetTable.trim() || '_measure'

    if (!selectedFile && !trimmedContent) {
      setError(
        t('Select a .tmdl file or paste TMDL content to import.'),
      )
      return
    }

    if (trimmedTable.length > LIMITS.targetTable) {
      setError(
        t('Target table name must be at most {{max}} characters.', {
          max: LIMITS.targetTable,
        }),
      )
      return
    }

    setImporting(true)
    setError(null)

    try {
      const endpoint = `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures/import-tmdl`

      let result: ImportTmdlResult

      if (selectedFile) {
        const formData = new FormData()
        formData.append('file', selectedFile)
        formData.append('targetTable', trimmedTable)
        formData.append('overwriteExisting', String(overwriteExisting))

        if (trimmedContent) {
          formData.append('tmdlContent', trimmedContent)
        }

        result = await request<ImportTmdlResult>(endpoint, {
          method: 'POST',
          body: formData,
        })
      } else {
        result = await request<ImportTmdlResult>(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            tmdlContent: trimmedContent,
            targetTable: trimmedTable,
            overwriteExisting,
          }),
        })
      }

      if (!isMounted.current) {
        return
      }

      onImported(result)
    } catch (err) {
      if (!isMounted.current) {
        return
      }

      if (isApiError(err)) {
        if (err.status === 401) {
          setError(
            t(
              'Authentication failed. Missing or expired access token. Please sign in again.',
            ),
          )
        } else if (err.status === 403) {
          setError(t('You do not have permission to import measures.'))
        } else {
          setError(err.message)
        }
      } else {
        setError(
          t('An unexpected error occurred while importing TMDL measures.'),
        )
      }

      setImporting(false)
    }
  }

  return (
    <Modal
      title={t('Import measures from TMDL')}
      onClose={onClose}
      disabled={importing}
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('TMDL File ({{file}})', { file: '_measure.tmdl' })}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".tmdl,.txt,text/plain"
              onChange={handleFileChange}
              disabled={importing}
              className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-md file:border file:border-neutral-300 file:bg-transparent file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-neutral-100 dark:text-neutral-300 dark:file:border-neutral-700 dark:hover:file:bg-neutral-800"
            />

            {selectedFile && (
              <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                <span>
                  {t('Selected: {{name}} ({{size}} KB)', {
                    name: selectedFile.name,
                    size: Math.max(1, Math.round(selectedFile.size / 1024)),
                  })}
                </span>
                <button
                  type="button"
                  onClick={handleClearFile}
                  disabled={importing}
                  className="underline hover:text-neutral-900 dark:hover:text-neutral-100"
                >
                  {t('Clear')}
                </button>
              </div>
            )}
          </div>
        </div>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Or Paste Raw TMDL Content')}
          </span>
          <textarea
            value={tmdlContent}
            onChange={(event) => {
              setTmdlContent(event.target.value)
              if (error) setError(null)
            }}
            rows={6}
            disabled={importing}
            placeholder={t(
              'table _measure\n\tmeasure \'Total Sales\' = SUM(Sales[Amount])\n\t\tformatString: "$#,0.00"\n\t\tannotation Description = "Total sales amount"\n\t\tannotation Synonyms = "Revenue, Gross Sales"',
            )}
            className={`${fieldClass} font-mono text-xs`}
          />
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">
              {t('Target Table Name')}
            </span>
            <input
              value={targetTable}
              onChange={(event) => setTargetTable(event.target.value)}
              maxLength={LIMITS.targetTable}
              disabled={importing}
              placeholder="_measure"
              className={`${fieldClass} font-mono`}
            />
          </label>

          <label className="flex cursor-pointer items-center gap-2 pt-6 text-sm">
            <input
              type="checkbox"
              checked={overwriteExisting}
              onChange={(event) => setOverwriteExisting(event.target.checked)}
              disabled={importing}
              className="h-4 w-4 rounded border-neutral-300 dark:border-neutral-700"
            />
            <span>{t('Overwrite existing measures with same name')}</span>
          </label>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {t('Cancel')}
          </button>

          <button
            type="submit"
            disabled={importing}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {importing ? t('Importing...') : t('Import measures')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* Create and edit dialog                                                     */
/* -------------------------------------------------------------------------- */

function MeasureDialog({
  orgId,
  modelId,
  measure,
  onClose,
  onSaved,
}: {
  orgId: string
  modelId: string
  measure: Measure | null
  onClose: () => void
  onSaved: (saved: Measure, created: boolean) => void
}) {
  const { t } = useTranslation()

  const [form, setForm] = useState<FormState>(
    measure
      ? {
          name: measure.name,
          expression: measure.expression,
          description: measure.description ?? '',
          businessDefinition: measure.businessDefinition ?? '',
          synonyms: measure.synonyms.join(', '),
        }
      : EMPTY_FORM,
  )

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const firstField = useRef<HTMLInputElement>(null)
  const isMounted = useRef(true)

  useEffect(() => {
    isMounted.current = true
    firstField.current?.focus()

    return () => {
      isMounted.current = false
    }
  }, [])

  const synonyms = useMemo(
    () => parseSynonyms(form.synonyms),
    [form.synonyms],
  )

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (saving) {
      return
    }

    const name = form.name.trim()
    const expression = form.expression.trim()
    const description = form.description.trim()
    const businessDefinition = form.businessDefinition.trim()

    if (!name) {
      setError(t('Measure name is required.'))
      return
    }

    if (!expression) {
      setError(t('Expression is required.'))
      return
    }

    if (name.length > LIMITS.name) {
      setError(
        t('Measure name must be at most {{max}} characters.', {
          max: LIMITS.name,
        }),
      )
      return
    }

    if (description.length > LIMITS.description) {
      setError(
        t('Description must be at most {{max}} characters.', {
          max: LIMITS.description,
        }),
      )
      return
    }

    if (businessDefinition.length > LIMITS.businessDefinition) {
      setError(
        t('Business definition must be at most {{max}} characters.', {
          max: LIMITS.businessDefinition,
        }),
      )
      return
    }

    if (synonyms.length > LIMITS.synonyms) {
      setError(
        t('A maximum of {{max}} synonyms is allowed.', {
          max: LIMITS.synonyms,
        }),
      )
      return
    }

    setSaving(true)
    setError(null)

    try {
      const payload = {
        name,
        expression,
        description: description || undefined,
        businessDefinition: businessDefinition || undefined,
        synonyms,
      }

      const saved = measure
        ? await request<Measure>(
            `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures/${encodeURIComponent(measure.id)}`,
            {
              method: 'PATCH',
              body: JSON.stringify(payload),
            },
          )
        : await request<Measure>(
            `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures`,
            {
              method: 'POST',
              body: JSON.stringify(payload),
            },
          )

      if (!isMounted.current) {
        return
      }

      onSaved(saved, !measure)
    } catch (err) {
      if (!isMounted.current) {
        return
      }

      if (isApiError(err)) {
        if (err.status === 401) {
          setError(
            t(
              'Authentication failed. Missing or expired access token. Please sign in again.',
            ),
          )
        } else if (err.status === 403) {
          setError(t('You do not have permission to modify measures.'))
        } else if (err.status === 409) {
          setError(
            t('A measure named "{{name}}" already exists in this model.', {
              name,
            }),
          )
        } else {
          setError(err.message)
        }
      } else {
        setError(t('An unexpected error occurred while saving the measure.'))
      }

      setSaving(false)
    }
  }

  return (
    <Modal
      title={measure ? t('Edit measure') : t('New measure')}
      onClose={onClose}
      disabled={saving}
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Name')}</span>
          <input
            ref={firstField}
            value={form.name}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, name: event.target.value }))
            }
            maxLength={LIMITS.name}
            placeholder={t('e.g. Total Net Sales')}
            required
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Expression (DAX / SQL)')}
          </span>
          <textarea
            value={form.expression}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                expression: event.target.value,
              }))
            }
            rows={4}
            placeholder={t('e.g. SUM(Sales[NetAmount])')}
            required
            className={`${fieldClass} font-mono`}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Business Definition')}
          </span>
          <textarea
            value={form.businessDefinition}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                businessDefinition: event.target.value,
              }))
            }
            maxLength={LIMITS.businessDefinition}
            rows={3}
            placeholder={t(
              'Explain how business users and AI should interpret this metric',
            )}
            className={fieldClass}
          />
        </label>
        {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Technical Description')}
          </span>
          <textarea
            value={form.description}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                description: event.target.value,
              }))
            }
            maxLength={LIMITS.description}
            rows={2}
            placeholder={t('Optional notes on filters, grain, or edge cases')}
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Synonyms')}</span>
          <input
            value={form.synonyms}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                synonyms: event.target.value,
              }))
            }
            placeholder={t('Comma-separated, e.g. net revenue, top-line sales')}
            className={fieldClass}
          />

          {synonyms.length > 0 && (
            <span
              className={`mt-1 block text-xs ${
                synonyms.length > LIMITS.synonyms
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-neutral-500'
              }`}
            >
              {t('{{count}}/{{max}} {{label}}', {
                count: synonyms.length,
                max: LIMITS.synonyms,
                label: synonyms.length === 1 ? t('synonym') : t('synonyms'),
              })}
            </span>
          )}
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {t('Cancel')}
          </button>

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {saving
              ? t('Saving...')
              : measure
                ? t('Save changes')
                : t('Add measure')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* Delete dialog                                                              */
/* -------------------------------------------------------------------------- */

function DeleteMeasureDialog({
  orgId,
  modelId,
  measure,
  onClose,
  onDeleted,
}: {
  orgId: string
  modelId: string
  measure: Measure
  onClose: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isMounted = useRef(true)

  useEffect(() => {
    isMounted.current = true

    return () => {
      isMounted.current = false
    }
  }, [])

  const confirm = async () => {
    if (busy) {
      return
    }

    setBusy(true)
    setError(null)

    try {
      await request<void>(
        `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures/${encodeURIComponent(measure.id)}`,
        { method: 'DELETE' },
      )

      if (!isMounted.current) {
        return
      }

      onDeleted()
    } catch (err) {
      if (!isMounted.current) {
        return
      }

      if (isApiError(err)) {
        if (err.status === 401) {
          setError(
            t(
              'Authentication failed. Missing or expired access token. Please sign in again.',
            ),
          )
        } else if (err.status === 403) {
          setError(t('Only administrators can delete measures.'))
        } else {
          setError(err.message)
        }
      } else {
        setError(
          t('An unexpected error occurred while deleting the measure.'),
        )
      }

      setBusy(false)
    }
  }

  return (
    <Modal title={t('Delete measure')} onClose={onClose} disabled={busy}>
      <p className="text-sm">
        {t(
          'Delete {{name}}? This removes the measure definition and cannot be undone.',
          { name: measure.name },
        )}
      </p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
        >
          {t('Cancel')}
        </button>

        <button
          type="button"
          onClick={() => void confirm()}
          disabled={busy}
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {busy ? t('Deleting...') : t('Delete')}
        </button>
      </div>
    </Modal>
  )
}
