// src/routes/orgs.$orgId.audit.tsx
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
import { toast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/audit')({
  component: AuditRouteComponent,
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
  filterField: 120,
  pageSizeOptions: [10, 25, 50, 100] as const,
} as const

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

type AuditLogEntry = {
  id: string
  organizationId: string
  actorId?: string | null
  action: string
  entity: string
  entityId?: string | null
  metadata?: unknown
  createdAt: string
}

type PaginatedAuditLogsResponse = {
  items: AuditLogEntry[]
  total: number
  page: number
  limit: number
  totalPages: number
}

type FilterFormState = {
  action: string
  entity: string
  entityId: string
  actorId: string
  from: string
  to: string
}

const EMPTY_FILTERS: FilterFormState = {
  action: '',
  entity: '',
  entityId: '',
  actorId: '',
  from: '',
  to: '',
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

function toIsoTimestamp(value: string, endOfDay = false): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) {
    return undefined
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'
    const parsed = new Date(`${trimmed}${suffix}`)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
  }

  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }

  return date.toLocaleString(i18n.resolvedLanguage || undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  })
}

function formatMetadata(metadata: unknown): string {
  if (metadata === null || metadata === undefined) {
    return ''
  }

  if (typeof metadata === 'string') {
    return metadata
  }

  try {
    return JSON.stringify(metadata, null, 2)
  } catch {
    return String(metadata)
  }
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* -------------------------------------------------------------------------- */
/* Audit page                                                                 */
/* -------------------------------------------------------------------------- */

function AuditRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <AuditPage />
    </LanguageCookieProvider>
  )
}

function AuditPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [draftFilters, setDraftFilters] =
    useState<FilterFormState>(EMPTY_FILTERS)
  const [appliedFilters, setAppliedFilters] =
    useState<FilterFormState>(EMPTY_FILTERS)

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState<number>(25)

  const [data, setData] = useState<PaginatedAuditLogsResponse>({
    items: [],
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 1,
  })

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})

  const requestId = useRef(0)

  const loadLogs = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)

    const params = new URLSearchParams()
    params.set('page', String(page))
    params.set('limit', String(limit))

    if (appliedFilters.action.trim()) {
      params.set('action', appliedFilters.action.trim())
    }
    if (appliedFilters.entity.trim()) {
      params.set('entity', appliedFilters.entity.trim())
    }
    if (appliedFilters.entityId.trim()) {
      params.set('entityId', appliedFilters.entityId.trim())
    }
    if (appliedFilters.actorId.trim()) {
      params.set('actorId', appliedFilters.actorId.trim())
    }

    const fromIso = toIsoTimestamp(appliedFilters.from, false)
    if (fromIso) {
      params.set('from', fromIso)
    }

    const toIso = toIsoTimestamp(appliedFilters.to, true)
    if (toIso) {
      params.set('to', toIso)
    }

    try {
      const response = await request<PaginatedAuditLogsResponse>(
        `/organizations/${encodeURIComponent(orgId)}/audit-logs?${params.toString()}`,
      )

      if (currentRequest !== requestId.current) {
        return
      }

      setData({
        items: Array.isArray(response.items) ? response.items : [],
        total: typeof response.total === 'number' ? response.total : 0,
        page: typeof response.page === 'number' ? response.page : page,
        limit: typeof response.limit === 'number' ? response.limit : limit,
        totalPages:
          typeof response.totalPages === 'number' && response.totalPages > 0
            ? response.totalPages
            : 1,
      })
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
              'Administrator access is required to view audit logs for this organization.',
            ),
          )
        } else if (error.status === 404) {
          setLoadError(t('Organization audit logs were not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(
          t('An unexpected error occurred while loading audit logs.'),
        )
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, page, limit, appliedFilters, t])

  useEffect(() => {
    void loadLogs()

    return () => {
      requestId.current += 1
    }
  }, [loadLogs])

  const hasActiveFilters = useMemo(
    () =>
      Object.values(appliedFilters).some((value) => value.trim().length > 0),
    [appliedFilters],
  )

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPage(1)
    setAppliedFilters({ ...draftFilters })
  }

  const handleResetFilters = () => {
    setDraftFilters(EMPTY_FILTERS)
    setAppliedFilters(EMPTY_FILTERS)
    setPage(1)
  }

  const toggleMetadata = (id: string) => {
    setExpandedIds((previous) => ({
      ...previous,
      [id]: !previous[id],
    }))
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-6xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('Audit Logs')}</h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Review organization-scoped governance events across semantic models, measures, members, and Microsoft Fabric MCP operations.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="rounded-md border border-neutral-300 px-3.5 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {loading ? t('Refreshing...') : t('Refresh logs')}
          </button>
        </div>
      </header>

      {/* Filters */}
      <section
        aria-label={t('Filter audit logs')}
        className="mb-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <form
          onSubmit={handleApplyFilters}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('Action')}</span>
            <input
              value={draftFilters.action}
              onChange={(event) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  action: event.target.value,
                }))
              }
              maxLength={LIMITS.filterField}
              placeholder={t('e.g. member.add, measure.approve')}
              className={fieldClass}
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('Entity')}</span>
            <input
              value={draftFilters.entity}
              onChange={(event) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  entity: event.target.value,
                }))
              }
              maxLength={LIMITS.filterField}
              placeholder={t('e.g. membership, measure, semantic_model')}
              className={fieldClass}
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('Entity ID')}</span>
            <input
              value={draftFilters.entityId}
              onChange={(event) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  entityId: event.target.value,
                }))
              }
              maxLength={LIMITS.filterField}
              placeholder={t('Target record UUID')}
              className={`${fieldClass} font-mono`}
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('Actor ID')}</span>
            <input
              value={draftFilters.actorId}
              onChange={(event) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  actorId: event.target.value,
                }))
              }
              maxLength={LIMITS.filterField}
              placeholder={t('User UUID who performed action')}
              className={`${fieldClass} font-mono`}
            />
          </label>
          {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('From Date')}</span>
            <input
              type="date"
              value={draftFilters.from}
              onChange={(event) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  from: event.target.value,
                }))
              }
              className={fieldClass}
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('To Date')}</span>
            <input
              type="date"
              value={draftFilters.to}
              onChange={(event) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  to: event.target.value,
                }))
              }
              className={fieldClass}
            />
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2 lg:col-span-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-md border border-neutral-300 px-3.5 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('Reset filters')}
              </button>
            )}

            <button
              type="submit"
              disabled={loading}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('Apply filters')}
            </button>
          </div>
        </form>
      </section>

      {/* Summary & page size */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-500">
        <span>
          {loading
            ? t('Loading audit events...')
            : t('{{count}} total events', { count: data.total })}
        </span>

        <label className="flex items-center gap-2">
          <span>{t('Rows per page:')}</span>
          <select
            aria-label={t('Rows per page')}
            value={limit}
            onChange={(event) => {
              setLimit(Number(event.target.value))
              setPage(1)
            }}
            className="rounded-md border border-neutral-300 bg-transparent px-2.5 py-1 text-sm text-neutral-900 dark:border-neutral-700 dark:text-neutral-100"
          >
            {LIMITS.pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && data.items.length === 0 && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading audit logs...')}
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
            onClick={() => void loadLogs()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading && !loadError && data.items.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">{t('No audit log entries found')}</p>
          <p className="mt-1 text-sm text-neutral-500">
            {hasActiveFilters
              ? t('Try adjusting or clearing your active filters.')
              : t(
                  'Governance actions in this organization will appear here as they occur.',
                )}
          </p>
        </div>
      )}

      {!loadError && data.items.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {data.items.map((entry) => {
            const hasMetadata =
              entry.metadata !== null &&
              entry.metadata !== undefined &&
              formatMetadata(entry.metadata).trim().length > 0
            const isExpanded = Boolean(expandedIds[entry.id])

            return (
              <li key={entry.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-medium text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                        {entry.action}
                      </span>

                      <span className="rounded-md bg-neutral-100 px-2.5 py-0.5 font-mono text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                        {entry.entity}
                      </span>

                      {entry.entityId && (
                        <span className="break-all font-mono text-xs text-neutral-500">
                          #{entry.entityId}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                      <span>
                        <strong>{t('Timestamp')}:</strong>{' '}
                        {formatTimestamp(entry.createdAt)}
                      </span>
                      {entry.actorId && (
                        <span className="break-all font-mono">
                          <strong>{t('Actor')}:</strong> {entry.actorId}
                        </span>
                      )}
                    </div>
                  </div>

                  {hasMetadata && (
                    <button
                      type="button"
                      onClick={() => toggleMetadata(entry.id)}
                      className="rounded-md border border-neutral-300 px-3 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      {isExpanded ? t('Hide metadata') : t('View metadata')}
                    </button>
                  )}
                </div>

                {hasMetadata && isExpanded && (
                  <pre className="mt-3 max-h-64 overflow-auto rounded-md bg-neutral-950 p-3 font-mono text-xs text-neutral-100">
                    {formatMetadata(entry.metadata)}
                  </pre>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* Pagination */}
      {!loadError && data.total > 0 && (
        <nav
          aria-label={t('Audit logs pagination')}
          className="mt-6 flex flex-wrap items-center justify-between gap-4 text-sm"
        >
          <span className="text-neutral-500">
            {t('Page {{page}} of {{totalPages}}', {
              page: data.page,
              totalPages: data.totalPages,
            })}
          </span>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={loading || data.page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              className="rounded-md border border-neutral-300 px-3.5 py-1.5 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {t('Previous')}
            </button>

            <button
              type="button"
              disabled={loading || data.page >= data.totalPages}
              onClick={() =>
                setPage((prev) => Math.min(data.totalPages, prev + 1))
              }
              className="rounded-md border border-neutral-300 px-3.5 py-1.5 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {t('Next')}
            </button>
          </div>
        </nav>
      )}
    </main>
  )
}
