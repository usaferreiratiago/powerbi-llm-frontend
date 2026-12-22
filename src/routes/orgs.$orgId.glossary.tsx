// src/routes/orgs.$orgId.glossary.tsx
import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/glossary')({
  component: GlossaryRouteComponent,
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
  term: 200,
  definition: 4000,
  synonyms: 50,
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

type GlossaryTerm = {
  id: string
  term: string
  definition: string
  synonyms: string[]
  createdAt: string
  updatedAt: string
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
  term: string
  definition: string
  synonyms: string
}

const EMPTY_FORM: FormState = {
  term: '',
  definition: '',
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
    // Storage may be unavailable in restricted browser environments.
  }

  try {
    storages.push(window.sessionStorage)
  } catch {
    // Storage may be unavailable in restricted browser environments.
  }

  let fallbackExpiredToken: string | null = null

  // 1. Check well-known storage keys first.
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

  // 2. Fallback: scan remaining storage keys for a valid JWT (e.g. app-prefixed keys).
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

function sortByTerm(first: GlossaryTerm, second: GlossaryTerm): number {
  return first.term.localeCompare(second.term, undefined, {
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
  }

  return []
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* -------------------------------------------------------------------------- */
/* Glossary page                                                              */
/* -------------------------------------------------------------------------- */

function GlossaryRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <GlossaryPage />
    </LanguageCookieProvider>
  )
}

function GlossaryPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams()

  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [search, setSearch] = useState('')

  const [editing, setEditing] = useState<GlossaryTerm | 'new' | null>(null)
  const [deleting, setDeleting] = useState<GlossaryTerm | null>(null)

  const [statusToast, setToast] = useState<string | null>(null)

  const requestId = useRef(0)

  const canEdit =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.EDITOR
  const canDelete =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN

  /* ------------------------------------------------------------------------ */
  /* Load organization members and glossary                                   */
  /* ------------------------------------------------------------------------ */

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current

    setLoading(true)
    setLoadError(null)

    const [glossaryOutcome, meOutcome, membersOutcome] =
      await Promise.allSettled([
        request<
          GlossaryTerm[] | { data?: GlossaryTerm[]; items?: GlossaryTerm[] }
        >(`/organizations/${encodeURIComponent(orgId)}/glossary`),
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

    if (currentRequest !== requestId.current) {
      return
    }

    let resolvedRole: Role | null = null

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
        const memberEmail = (member.user?.email ?? member.email)?.toLowerCase()

        if (meId && memberId && memberId === meId) {
          return true
        }
        if (meEmail && memberEmail && memberEmail === meEmail) {
          return true
        }
        return false
      })

      resolvedRole = normalizeRole(matched?.role)
    }

    setRole(resolvedRole)
    setRoleResolved(resolvedRole !== null)

    if (glossaryOutcome.status === 'fulfilled') {
      const list = extractList<GlossaryTerm>(glossaryOutcome.value)
      setTerms([...list].sort(sortByTerm))
    } else {
      const error = glossaryOutcome.reason

      if (isApiError(error)) {
        if (error.status === 401) {
          setLoadError(
            t(
              'Authentication failed. Missing or expired access token. Please sign in again.',
            ),
          )
        } else if (error.status === 403) {
          setLoadError(
            t('You do not have permission to access this organization.'),
          )
        } else if (error.status === 404) {
          setLoadError(t('Organization or glossary was not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(
          t('An unexpected error occurred while loading the glossary.'),
        )
      }
    }

    setLoading(false)
  }, [orgId, t])

  useEffect(() => {
    void load()

    return () => {
      requestId.current += 1
    }
  }, [load])

  /* ------------------------------------------------------------------------ */
  /* Toast                                                                    */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    if (!statusToast) {
      return
    }

    const timeout = window.setTimeout(() => {
      setToast(null)
    }, 3500)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [statusToast])

  /* ------------------------------------------------------------------------ */
  /* Search                                                                   */
  /* ------------------------------------------------------------------------ */

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) {
      return terms
    }

    return terms.filter((item) => {
      return (
        item.term.toLowerCase().includes(query) ||
        item.definition.toLowerCase().includes(query) ||
        item.synonyms.some((synonym) =>
          synonym.toLowerCase().includes(query),
        )
      )
    })
  }, [terms, search])

  /* ------------------------------------------------------------------------ */
  /* Local state updates                                                      */
  /* ------------------------------------------------------------------------ */

  const upsertLocal = useCallback((saved: GlossaryTerm) => {
    setTerms((previous) =>
      [...previous.filter((item) => item.id !== saved.id), saved].sort(
        sortByTerm,
      ),
    )
  }, [])

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  return (
    <main className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('Business Glossary')}</h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Define your company\'s business vocabulary. Terms and synonyms are shared with the AI so that concepts such as "net revenue" or "churn" are interpreted according to your business rules.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('+ New term')}
            </button>
          )}
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('Search terms, definitions or synonyms...')}
          aria-label={t('Search glossary')}
          className="w-full max-w-md rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700"
        />

        {!loading && !loadError && (
          <span className="text-sm text-neutral-500">
            {t('{{filteredCount}} of {{totalCount}} {{termLabel}}', {
              filteredCount: filtered.length,
              totalCount: terms.length,
              termLabel: terms.length === 1 ? t('term') : t('terms'),
            })}
          </span>
        )}
      </div>

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading glossary...')}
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
            onClick={() => void load()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading && !loadError && terms.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">{t('No glossary terms yet')}</p>

          <p className="mt-1 text-sm text-neutral-500">
            {t('Add your first term to teach the AI your business vocabulary.')}
          </p>

          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('+ New term')}
            </button>
          )}
        </div>
      )}

      {!loading && !loadError && terms.length > 0 && filtered.length === 0 && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('No terms match "{{search}}".', { search })}
        </p>
      )}

      {!loading && !loadError && filtered.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {filtered.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-4 p-4"
            >
              <div className="min-w-0">
                <h2 className="font-medium">{item.term}</h2>

                <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-700 dark:text-neutral-300">
                  {item.definition}
                </p>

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

              {(canEdit || canDelete) && (
                <div className="flex shrink-0 gap-2">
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
      )}

      {editing && (
        <TermDialog
          orgId={orgId}
          term={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, created) => {
            upsertLocal(saved)
            setEditing(null)

            setToast(
              created
                ? t('"{{term}}" added successfully.', { term: saved.term })
                : t('"{{term}}" updated successfully.', { term: saved.term }),
            )
          }}
        />
      )}

      {deleting && (
        <DeleteDialog
          orgId={orgId}
          term={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setTerms((previous) =>
              previous.filter((item) => item.id !== deleting.id),
            )

            setToast(
              t('"{{term}}" deleted successfully.', { term: deleting.term }),
            )
            setDeleting(null)
          }}
        />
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
        className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl dark:bg-neutral-900"
      >
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>

        {children}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Create and edit dialog                                                     */
/* -------------------------------------------------------------------------- */

function TermDialog({
  orgId,
  term,
  onClose,
  onSaved,
}: {
  orgId: string
  term: GlossaryTerm | null
  onClose: () => void
  onSaved: (saved: GlossaryTerm, created: boolean) => void
}) {
  const { t } = useTranslation()

  const [form, setForm] = useState<FormState>(
    term
      ? {
          term: term.term,
          definition: term.definition,
          synonyms: term.synonyms.join(', '),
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

    const name = form.term.trim()
    const definition = form.definition.trim()

    if (!name) {
      setError(t('Term is required.'))
      return
    }

    if (!definition) {
      setError(t('Definition is required.'))
      return
    }

    if (name.length > LIMITS.term) {
      setError(
        t('Term must be at most {{max}} characters.', { max: LIMITS.term }),
      )
      return
    }

    if (definition.length > LIMITS.definition) {
      setError(
        t('Definition must be at most {{max}} characters.', {
          max: LIMITS.definition,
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
        term: name,
        definition,
        synonyms,
      }

      const saved = term
        ? await request<GlossaryTerm>(
            `/organizations/${encodeURIComponent(orgId)}/glossary/${encodeURIComponent(term.id)}`,
            {
              method: 'PATCH',
              body: JSON.stringify(payload),
            },
          )
        : await request<GlossaryTerm>(
            `/organizations/${encodeURIComponent(orgId)}/glossary`,
            {
              method: 'POST',
              body: JSON.stringify(payload),
            },
          )

      if (!isMounted.current) {
        return
      }

      onSaved(saved, !term)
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
          setError(t('You do not have permission to modify this glossary.'))
        } else if (err.status === 409) {
          setError(t('A term named "{{name}}" already exists.', { name }))
        } else {
          setError(err.message)
        }
      } else {
        setError(
          t('An unexpected error occurred while saving the glossary term.'),
        )
      }

      setSaving(false)
    }
  }

  return (
    <Modal
      title={term ? t('Edit term') : t('New term')}
      onClose={onClose}
      disabled={saving}
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Term')}</span>

          <input
            ref={firstField}
            value={form.term}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                term: event.target.value,
              }))
            }
            maxLength={LIMITS.term}
            placeholder={t('e.g. Net Revenue')}
            required
            className={fieldClass}
          />
        </label>
        {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Definition')}</span>

          <textarea
            value={form.definition}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                definition: event.target.value,
              }))
            }
            maxLength={LIMITS.definition}
            rows={5}
            placeholder={t('What does this term mean in your business?')}
            required
            className={fieldClass}
          />

          <span className="mt-1 block text-right text-xs text-neutral-500">
            {form.definition.length}/{LIMITS.definition}
          </span>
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
            placeholder={t('Comma-separated, e.g. sales, turnover')}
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
              {t('{{count}}/{{max}} {{synonymLabel}}', {
                count: synonyms.length,
                max: LIMITS.synonyms,
                synonymLabel:
                  synonyms.length === 1 ? t('synonym') : t('synonyms'),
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
            {saving ? t('Saving...') : term ? t('Save changes') : t('Add term')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* Delete dialog                                                              */
/* -------------------------------------------------------------------------- */

function DeleteDialog({
  orgId,
  term,
  onClose,
  onDeleted,
}: {
  orgId: string
  term: GlossaryTerm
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
        `/organizations/${encodeURIComponent(orgId)}/glossary/${encodeURIComponent(term.id)}`,
        {
          method: 'DELETE',
        },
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
          setError(t('Only administrators can delete glossary terms.'))
        } else {
          setError(err.message)
        }
      } else {
        setError(
          t('An unexpected error occurred while deleting the glossary term.'),
        )
      }

      setBusy(false)
    }
  }

  return (
    <Modal title={t('Delete term')} onClose={onClose} disabled={busy}>
      <p className="text-sm">
        {t(
          'Delete {{term}}? The AI will no longer use this definition. This action cannot be undone.',
          {
            term: term.term,
          },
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
