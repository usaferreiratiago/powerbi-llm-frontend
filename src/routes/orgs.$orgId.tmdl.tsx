// src/routes/orgs.$orgId.tmdl.tsx
import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/tmdl')({
  component: TmdlRouteComponent,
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

  const raw =
    envBase ||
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

const LIMITS = {
  name: 200,
  rawContent: 250_000,
  enrichmentStatus: 120,
  instructions: 4000,
  method: 120,
  toolName: 120,
  workspaceId: 120,
  jsonPayload: 20000,
} as const

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options })

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type AiProvider = 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'DEEPSEEK'
type Role = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'

type CreatedGlossaryTermSummary = {
  id: string
  term: string
  definition: string
  synonyms: string[]
}

type TmdlDocument = {
  id: string
  organizationId: string
  semanticModelId: string | null
  name: string
  tableName: string | null
  rawContent: string
  enrichedContent: string | null
  status: string
  createdAt: string
  updatedAt: string
  createdGlossaryTermsCount?: number
  createdGlossaryTerms?: CreatedGlossaryTermSummary[]
}

type GlossaryTerm = {
  id: string
  organizationId?: string
  term: string
  definition: string
  synonyms: string[]
}

type MemberRecord = {
  id: string
  userId: string
  role: Role
  user?: {
    id?: string
    email?: string
  }
}

type CurrentUser = {
  id?: string
  sub?: string
  email?: string
  userId?: string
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

const ROLE_RANK: Record<Role, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
  OWNER: 4,
}

const SAMPLE_TMDL = `table Product
\tlineageTag: 1ed64474-25aa-466b-9ede-68352ee31535

\tcolumn Product_cod
\t\tdataType: string
\t\tlineageTag: d6373dc1-e8e2-4586-b235-316816de138c
\t\tsummarizeBy: none
\t\tsourceColumn: Product_cod

\tcolumn Prodcut_ytd_cod
\t\tdataType: string
\t\tlineageTag: 2ea6e2a0-2311-4706-bc2f-6499a46ba740
\t\tsummarizeBy: none
\t\tsourceColumn: Prodcut_ytd_cod`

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

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* -------------------------------------------------------------------------- */
/* TMDL Page                                                                  */
/* -------------------------------------------------------------------------- */

function TmdlRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <TmdlPage />
    </LanguageCookieProvider>
  )
}

function TmdlPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [documents, setDocuments] = useState<TmdlDocument[]>([])
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'enriched' | 'raw'>('enriched')

  const [glossaryTerms, setGlossaryTerms] = useState<GlossaryTerm[]>([])
  const [lastSyncedTerms, setLastSyncedTerms] = useState<
    CreatedGlossaryTermSummary[]
  >([])

  // Upload / store raw TMDL form
  const [name, setName] = useState('')
  const [rawContent, setRawContent] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Enrichment controls
  const [providerOverride, setProviderOverride] = useState<string>('')
  const [useAi, setUseAi] = useState(true)
  const [syncToGlossary, setSyncToGlossary] = useState(true)
  const [enrichmentStatus, setEnrichmentStatus] = useState(
    'Enriched - AI + Glossary',
  )
  const [instructions, setInstructions] = useState('')
  const [enriching, setEnriching] = useState(false)
  const [enrichError, setEnrichError] = useState<string | null>(null)

  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [statusToast, setToast] = useState<string | null>(null)

  const requestId = useRef(0)

  const canEdit =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.EDITOR
  const canDelete =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN

  const loadData = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)

    try {
      const [docsOutcome, glossaryOutcome, membersOutcome, meOutcome] =
        await Promise.allSettled([
          request<TmdlDocument[]>(
            `/organizations/${encodeURIComponent(orgId)}/tmdl`,
          ),
          request<GlossaryTerm[]>(
            `/organizations/${encodeURIComponent(orgId)}/glossary`,
          ),
          request<
            | MemberRecord[]
            | {
                data?: MemberRecord[]
                items?: MemberRecord[]
                members?: MemberRecord[]
              }
          >(`/organizations/${encodeURIComponent(orgId)}/members`),
          request<CurrentUser | { user?: CurrentUser }>('/auth/me'),
        ])

      if (currentRequest !== requestId.current) {
        return
      }

      if (docsOutcome.status === 'rejected') {
        throw docsOutcome.reason
      }

      const docs = Array.isArray(docsOutcome.value) ? docsOutcome.value : []
      setDocuments(docs)
      setSelectedDocId((prev) => {
        if (prev && docs.some((d) => d.id === prev)) {
          return prev
        }
        return docs[0]?.id ?? null
      })

      if (
        glossaryOutcome.status === 'fulfilled' &&
        Array.isArray(glossaryOutcome.value)
      ) {
        setGlossaryTerms(glossaryOutcome.value)
      }

      if (membersOutcome.status === 'fulfilled' && membersOutcome.value) {
        const rawMembers = Array.isArray(membersOutcome.value)
          ? membersOutcome.value
          : Array.isArray(membersOutcome.value.data)
            ? membersOutcome.value.data
            : Array.isArray(membersOutcome.value.items)
              ? membersOutcome.value.items
              : Array.isArray(membersOutcome.value.members)
                ? membersOutcome.value.members
                : []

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

        const matched = rawMembers.find((member) => {
          const memberId = member.user?.id ?? member.userId
          const memberEmail = member.user?.email?.toLowerCase()
          if (meId && memberId && memberId === meId) {
            return true
          }
          if (meEmail && memberEmail && memberEmail === meEmail) {
            return true
          }
          return false
        })

        const resolved = normalizeRole(matched?.role)
        setRole(resolved)
        setRoleResolved(resolved !== null)
      }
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
              'You do not have permission to view TMDL documents for this organization.',
            ),
          )
        } else if (error.status === 404) {
          setLoadError(t('Organization was not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(
          t('An unexpected error occurred while loading TMDL documents.'),
        )
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, t])

  useEffect(() => {
    void loadData()
    return () => {
      requestId.current += 1
    }
  }, [loadData])

  useEffect(() => {
    if (!statusToast) {
      return
    }
    const timeout = window.setTimeout(() => {
      setToast(null)
    }, 4000)
    return () => {
      window.clearTimeout(timeout)
    }
  }, [statusToast])

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) ?? null,
    [documents, selectedDocId],
  )

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }
    if (!name.trim()) {
      setName(file.name.slice(0, LIMITS.name))
    }
    void file.text().then((text) => {
      setRawContent(text.slice(0, LIMITS.rawContent))
      setCreateError(null)
    })
  }

  const handleStoreRaw = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (creating || !canEdit) {
      return
    }

    const trimmedName = name.trim()
    const trimmedRaw = rawContent.trim()

    if (!trimmedName) {
      setCreateError(t('Document name is required.'))
      return
    }
    if (trimmedName.length > LIMITS.name) {
      setCreateError(
        t('Document name must be at most {{max}} characters.', {
          max: LIMITS.name,
        }),
      )
      return
    }
    if (!trimmedRaw) {
      setCreateError(t('Original TMDL content is required.'))
      return
    }
    if (trimmedRaw.length > LIMITS.rawContent) {
      setCreateError(
        t('TMDL content must be at most {{max}} characters.', {
          max: LIMITS.rawContent,
        }),
      )
      return
    }

    setCreating(true)
    setCreateError(null)

    try {
      const created = await request<TmdlDocument>(
        `/organizations/${encodeURIComponent(orgId)}/tmdl`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: trimmedName,
            rawContent: trimmedRaw,
          }),
        },
      )

      setDocuments((prev) => [created, ...prev])
      setSelectedDocId(created.id)
      setActiveTab('raw')
      setName('')
      setRawContent('')
      setToast(
        t('Stored original TMDL "{{name}}".', { name: created.name }),
      )
    } catch (error) {
      if (isApiError(error)) {
        setCreateError(error.message)
      } else {
        setCreateError(
          t('An unexpected error occurred while storing TMDL.'),
        )
      }
    } finally {
      setCreating(false)
    }
  }

  const handleEnrich = async () => {
    if (!selectedDoc || enriching || !canEdit) {
      return
    }

    setEnriching(true)
    setEnrichError(null)
    setLastSyncedTerms([])

    try {
      const updated = await request<TmdlDocument>(
        `/organizations/${encodeURIComponent(orgId)}/tmdl/${encodeURIComponent(selectedDoc.id)}/enrich`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...(providerOverride
              ? { provider: providerOverride as AiProvider }
              : {}),
            useAi,
            syncToGlossary: useAi ? syncToGlossary : false,
            enrichmentStatus:
              enrichmentStatus.trim() || t('Enriched - AI + Glossary'),
            ...(instructions.trim()
              ? { instructions: instructions.trim() }
              : {}),
          }),
        },
      )

      setDocuments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      )

      const newlyCreated = Array.isArray(updated.createdGlossaryTerms)
        ? updated.createdGlossaryTerms
        : []

      if (newlyCreated.length > 0) {
        setLastSyncedTerms(newlyCreated)
        setGlossaryTerms((prev) => {
          const existingIds = new Set(prev.map((item) => item.id))
          const additions: GlossaryTerm[] = newlyCreated
            .filter((item) => !existingIds.has(item.id))
            .map((item) => ({
              id: item.id,
              organizationId: orgId,
              term: item.term,
              definition: item.definition,
              synonyms: item.synonyms,
            }))
          return [...prev, ...additions]
        })
      }

      setActiveTab('enriched')
      setToast(
        newlyCreated.length > 0
          ? t(
              'Enriched "{{name}}" and added {{count}} new term(s) to Glossary.',
              { name: updated.name, count: newlyCreated.length },
            )
          : t('Enriched "{{name}}" with AI & Glossary.', {
              name: updated.name,
            }),
      )
    } catch (error) {
      if (isApiError(error)) {
        setEnrichError(error.message)
      } else {
        setEnrichError(
          t('An unexpected error occurred during TMDL enrichment.'),
        )
      }
    } finally {
      setEnriching(false)
    }
  }

  const handleDelete = async (doc: TmdlDocument) => {
    if (!canDelete) {
      return
    }

    try {
      await request<void>(
        `/organizations/${encodeURIComponent(orgId)}/tmdl/${encodeURIComponent(doc.id)}`,
        { method: 'DELETE' },
      )

      setDocuments((prev) => {
        const remaining = prev.filter((item) => item.id !== doc.id)
        if (selectedDocId === doc.id) {
          setSelectedDocId(remaining[0]?.id ?? null)
          setLastSyncedTerms([])
        }
        return remaining
      })
      setToast(t('Deleted "{{name}}".', { name: doc.name }))
    } catch (error) {
      if (isApiError(error)) {
        setEnrichError(error.message)
      }
    }
  }

  const handleCopy = async (content: string, label: string) => {
    try {
      await navigator.clipboard.writeText(content)
      setToast(
        t('Copied {{label}} TMDL to clipboard.', { label: t(label) }),
      )
    } catch {
      setToast(t('Unable to copy to clipboard.'))
    }
  }

  const handleDownload = (doc: TmdlDocument, kind: 'raw' | 'enriched') => {
    const text = kind === 'enriched' ? doc.enrichedContent : doc.rawContent
    if (!text) {
      return
    }
    const baseName = doc.name.replace(/\.tmdl$/i, '')
    const fileName =
      kind === 'enriched' ? `enriched_${baseName}.tmdl` : `${baseName}.tmdl`

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.click()
    URL.revokeObjectURL(url)
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700'

  const previewContent =
    activeTab === 'enriched'
      ? (selectedDoc?.enrichedContent ?? null)
      : (selectedDoc?.rawContent ?? null)

  const activeLang = i18n.language || 'en'

  return (
    <main
      data-lang={activeLang}
      data-api-base={API_BASE_URL}
      className="mx-auto max-w-6xl p-6"
    >
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            {t('Power BI TMDL Storage & Enrichment')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Store original unannotated Power BI TMDL definitions, enrich them using your organization glossary and AI, and automatically register newly discovered terms into the Glossary database.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-md border border-neutral-200 px-3 py-1.5 text-xs dark:border-neutral-800">
            {t('Glossary Terms Loaded')}:{' '}
            <span className="font-semibold">{glossaryTerms.length}</span>
          </div>
        </div>
      </header>

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading TMDL documents...')}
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
            onClick={() => void loadData()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading && !loadError && (
        <div className="space-y-6">
          {/* Store Original Unannotated TMDL */}
          <form
            onSubmit={handleStoreRaw}
            className="space-y-4 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">
                  {t('Store Original Raw TMDL (Power BI Export)')}
                </h2>
                <p className="text-xs text-neutral-500">
                  {t(
                    'Saved unmodified as the source of truth before applying glossary and AI annotations.',
                  )}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={!canEdit || creating}
                  onClick={() => {
                    setName('Product.tmdl')
                    setRawContent(SAMPLE_TMDL)
                  }}
                  className="text-xs text-blue-600 hover:underline disabled:opacity-50 dark:text-blue-400"
                >
                  {t('Load sample TMDL')}
                </button>
                <label className="cursor-pointer rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900">
                  <span>{t('Import .tmdl file')}</span>
                  <input
                    type="file"
                    accept=".tmdl,.txt"
                    disabled={!canEdit || creating}
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('Document Name *')}
                </span>
                <input
                  value={name}
                  maxLength={LIMITS.name}
                  disabled={!canEdit || creating}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t('e.g. Product.tmdl')}
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('Original Raw TMDL Content *')}
                </span>
                <textarea
                  rows={6}
                  value={rawContent}
                  maxLength={LIMITS.rawContent}
                  disabled={!canEdit || creating}
                  onChange={(event) => setRawContent(event.target.value)}
                  placeholder={t(
                    'Paste unannotated Power BI TMDL table/measure/column definition...',
                  )}
                  className={`${fieldClass} font-mono text-xs`}
                />
              </label>
            </div>
            {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
            {createError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {createError}
              </p>
            )}

            {canEdit && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  {creating ? t('Storing...') : t('Store original TMDL')}
                </button>
              </div>
            )}
          </form>

          {/* Documents + Enrich & Inspector */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Document List */}
            <section className="space-y-2 lg:col-span-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                {t('Stored TMDL Documents ({{count}})', {
                  count: documents.length,
                })}
              </h2>

              {documents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-800">
                  {t('No TMDL documents stored yet.')}
                </div>
              ) : (
                <ul className="space-y-2">
                  {documents.map((doc) => {
                    const isSelected = doc.id === selectedDoc?.id
                    return (
                      <li
                        key={doc.id}
                        className={`rounded-lg border p-3 transition ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/30'
                            : 'border-neutral-200 hover:border-neutral-300 dark:border-neutral-800 dark:hover:border-neutral-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDocId(doc.id)
                              setLastSyncedTerms([])
                            }}
                            className="text-left"
                          >
                            <p className="text-sm font-semibold">{doc.name}</p>
                            {doc.tableName && (
                              <p className="font-mono text-xs text-neutral-500">
                                {t('table {{tableName}}', {
                                  tableName: doc.tableName,
                                })}
                              </p>
                            )}
                          </button>

                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              doc.status === 'ENRICHED'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                            }`}
                          >
                            {t(doc.status)}
                          </span>
                        </div>

                        {canDelete && (
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleDelete(doc)}
                              className="text-xs text-red-600 hover:underline dark:text-red-400"
                            >
                              {t('Delete')}
                            </button>
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            {/* Enricher & Original vs Enriched Viewer */}
            <section className="space-y-4 lg:col-span-8">
              {!selectedDoc ? (
                <div className="rounded-lg border border-neutral-200 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800">
                  {t(
                    'Select a TMDL document to enrich or inspect its raw and enriched versions.',
                  )}
                </div>
              ) : (
                <>
                  <div className="space-y-4 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold">
                          {t('Enrich: {{name}}', { name: selectedDoc.name })}
                        </h2>
                        <p className="text-xs text-neutral-500">
                          {t(
                            'Merges glossary terms, definitions, and synonyms with AI annotations and persists new terms into the Glossary.',
                          )}
                        </p>
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          disabled={enriching}
                          onClick={() => void handleEnrich()}
                          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                        >
                          {enriching ? t('Enriching...') : t('Enrich TMDL')}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block text-xs">
                        <span className="mb-1 block font-medium">
                          {t('AI Provider Override')}
                        </span>
                        <select
                          value={providerOverride}
                          disabled={!canEdit || enriching}
                          onChange={(event) =>
                            setProviderOverride(event.target.value)
                          }
                          className={fieldClass}
                        >
                          <option value="">{t('Active Org Default')}</option>
                          <option value="CLAUDE">
                            {t('Claude (Anthropic)')}
                          </option>
                          <option value="GEMINI">
                            {t('Gemini (Google)')}
                          </option>
                          <option value="OPENAI">{t('OpenAI')}</option>
                          <option value="DEEPSEEK">{t('DeepSeek')}</option>
                        </select>
                      </label>

                      <label className="block text-xs">
                        <span className="mb-1 block font-medium">
                          {t('Enrichment Status Label')}
                        </span>
                        <input
                          value={enrichmentStatus}
                          maxLength={LIMITS.enrichmentStatus}
                          disabled={!canEdit || enriching}
                          onChange={(event) =>
                            setEnrichmentStatus(event.target.value)
                          }
                          className={fieldClass}
                        />
                      </label>

                      <div className="flex flex-wrap items-center gap-6 pt-1 sm:col-span-2">
                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={useAi}
                            disabled={!canEdit || enriching}
                            onChange={(event) => setUseAi(event.target.checked)}
                            className="h-4 w-4 rounded border-neutral-300"
                          />
                          <span>{t('Include AI model annotations')}</span>
                        </label>

                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={useAi && syncToGlossary}
                            disabled={!canEdit || enriching || !useAi}
                            onChange={(event) =>
                              setSyncToGlossary(event.target.checked)
                            }
                            className="h-4 w-4 rounded border-neutral-300"
                          />
                          <span>{t('Save new AI terms to Glossary')}</span>
                        </label>
                      </div>

                      <label className="block text-xs sm:col-span-2">
                        <span className="mb-1 block font-medium">
                          {t('Optional Enrichment Instructions')}
                        </span>
                        <input
                          value={instructions}
                          maxLength={LIMITS.instructions}
                          disabled={!canEdit || enriching}
                          onChange={(event) =>
                            setInstructions(event.target.value)
                          }
                          placeholder={t(
                            'e.g. Mark internal keys as restricted and keep descriptions concise.',
                          )}
                          className={fieldClass}
                        />
                      </label>
                    </div>

                    {lastSyncedTerms.length > 0 && (
                      <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <p className="font-medium">
                          {t(
                            'Added {{count}} new term(s) to the organization Glossary:',
                            { count: lastSyncedTerms.length },
                          )}
                        </p>
                        <ul className="mt-1 list-inside list-disc space-y-0.5">
                          {lastSyncedTerms.map((item) => (
                            <li key={item.id}>
                              <span className="font-mono font-semibold">
                                {item.term}
                              </span>
                              : {item.definition}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {enrichError && (
                      <p
                        role="alert"
                        className="text-sm text-red-600 dark:text-red-400"
                      >
                        {enrichError}
                      </p>
                    )}
                  </div>

                  {/* Original vs Enriched Content Tabs */}
                  <div className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-neutral-800">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab('raw')}
                          className={`rounded-md px-4 py-2 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            activeTab === 'raw'
                              ? 'rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'
                              : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700'
                          }`}
                        >
                          {t('Original Raw TMDL')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('enriched')}
                          className={`rounded-md px-4 py-2 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            activeTab === 'enriched'
                              ? 'rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'
                              : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700'
                          }`}
                        >
                          {t('Enriched TMDL')}
                        </button>
                      </div>
                      {previewContent && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(previewContent, activeTab)
                            }
                            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
                          >
                            {t('Copy')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDownload(selectedDoc, activeTab)
                            }
                            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
                          >
                            {t('Download .tmdl')}
                          </button>
                        </div>
                      )}
                    </div>

                    {previewContent ? (
                      <pre className="max-h-115 overflow-auto rounded-md bg-neutral-50 p-4 font-mono text-xs leading-relaxed dark:bg-neutral-900/70">
                        {previewContent}
                      </pre>
                    ) : (
                      <p className="py-8 text-center text-sm text-neutral-500">
                        {t(
                          'This TMDL document has not been enriched yet. Click Enrich TMDL above to generate annotations from your glossary and AI provider.',
                        )}
                      </p>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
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
