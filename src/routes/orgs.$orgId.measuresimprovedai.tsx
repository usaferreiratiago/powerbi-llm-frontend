// src/routes/orgs.$orgId.measuresimprovedai.tsx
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

export const Route = createFileRoute('/orgs/$orgId/measuresimprovedai')({
  component: MeasuresImprovedAiRouteComponent,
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
  return `${trimmed}/api/v1`
}

const API_BASE_URL = resolveApiBaseUrl()

const LIMITS = {
  name: 200,
  description: 4000,
  businessDefinition: 2000,
  synonyms: 50,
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

type MeasureSummary = {
  id: string
  organizationId?: string
  semanticModelId?: string
  name: string
  expression: string
}

type MeasuresImprovedAiRecord = {
  id: string
  organizationId: string
  semanticModelId: string
  sourceMeasureId: string | null
  name: string
  expression: string
  description?: string | null
  businessDefinition?: string | null
  synonyms: string[]
  approved: boolean
  improvementComparison?: string | null
  improvementPercentage: number
  createdAt?: string
  updatedAt?: string
}

type DaxRuleFinding = {
  ruleId: string
  title: string
  severity: 'HIGH' | 'MEDIUM' | 'LOW'
  performanceImpactPoints: number
  detail: string
}

type DaxAnalysisResult = {
  measureName: string
  originalExpression: string
  improvedExpression: string
  improvementPercentage: number
  improvementComparison: string
  improvementsSummaryDescription: string
  findings: DaxRuleFinding[]
}

type McpToolDefinition = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

type McpManifestResponse = {
  name: string
  version: string
  protocolVersion: string
  capabilities: { tools: Record<string, unknown> }
  tools: McpToolDefinition[]
}

type OptimizeMeasuresBatchItem = {
  sourceMeasureId: string
  improvedRecordId: string
  name: string
  originalExpression?: string
  expression?: string
  improvementPercentage: number
  description: string | null
  improvementComparison: string | null
  findings: DaxRuleFinding[]
}

type OptimizeMeasuresBatchResult = {
  organizationId: string
  semanticModelId?: string
  processedCount: number
  items: OptimizeMeasuresBatchItem[]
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
  semanticModelId: string
  sourceMeasureId: string
  expression: string
  businessDefinition: string
  description: string
  synonyms: string
  improvementComparison: string
  improvementPercentage: string
  approved: boolean
}

const EMPTY_FORM: FormState = {
  name: '',
  semanticModelId: '',
  sourceMeasureId: '',
  expression: '',
  businessDefinition: '',
  description: '',
  synonyms: '',
  improvementComparison: '',
  improvementPercentage: '0',
  approved: false,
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
/* HTTP client & Route Discovery                                              */
/* -------------------------------------------------------------------------- */

const discoveredRouteCache = new Map<string, string>()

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

async function buildHeaders(initHeaders?: HeadersInit): Promise<Headers> {
  const token = getToken()
  const headers = new Headers(initHeaders)

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  return headers
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await buildHeaders(init.headers)

  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const hasAuth = headers.has('Authorization')
  const url = `${API_BASE_URL}${path}`

  let response: Response

  try {
    response = await fetch(url, {
      ...init,
      headers,
      credentials: hasAuth ? 'omit' : 'include',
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

async function requestFirstAvailable<T>(
  cacheKey: string,
  candidatePaths: string[],
  init: RequestInit = {},
): Promise<T> {
  const cached = discoveredRouteCache.get(cacheKey)
  const ordered = cached
    ? [cached, ...candidatePaths.filter((p) => p !== cached)]
    : candidatePaths

  let lastError: unknown = null

  for (let i = 0; i < ordered.length; i += 1) {
    const candidate = ordered[i]
    try {
      const data = await request<T>(candidate, init)
      discoveredRouteCache.set(cacheKey, candidate)
      return data
    } catch (err) {
      lastError = err
      if (isApiError(err) && err.status === 404 && i < ordered.length - 1) {
        continue
      }
      throw err
    }
  }

  throw lastError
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
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' ? item.trim() : String(item ?? '').trim(),
      )
      .filter(Boolean)
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) {
      return []
    }
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          return parsed
            .map((item) => String(item ?? '').trim())
            .filter(Boolean)
        }
      } catch {
        // Fallback to comma-separated parsing.
      }
    }
    return parseSynonyms(trimmed)
  }

  return []
}

function normalizeRecord(raw: MeasuresImprovedAiRecord): MeasuresImprovedAiRecord {
  const numericGain = Number(raw.improvementPercentage)
  return {
    ...raw,
    synonyms: normalizeSynonyms(raw.synonyms),
    approved: Boolean(raw.approved),
    improvementPercentage: Number.isFinite(numericGain) ? numericGain : 0,
  }
}

function sortByName(
  first: MeasuresImprovedAiRecord,
  second: MeasuresImprovedAiRecord,
): number {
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
    if (Array.isArray(record.measures)) return record.measures as T[]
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

function severityClasses(severity: DaxRuleFinding['severity']): string {
  if (severity === 'HIGH') {
    return 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
  }
  if (severity === 'MEDIUM') {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
  }
  return 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
}

function buildImprovedListCandidates(orgId: string, modelId: string): string[] {
  const params = new URLSearchParams({ organizationId: orgId })
  if (modelId) {
    params.set('semanticModelId', modelId)
  }
  const qs = params.toString()
  const encOrg = encodeURIComponent(orgId)
  const encModel = modelId ? encodeURIComponent(modelId) : ''

  const paths = [`/measures-improved-ai?${qs}`]
  if (encModel) {
    paths.push(
      `/organizations/${encOrg}/semantic-models/${encModel}/measures-improved-ai`,
    )
  }
  paths.push(`/organizations/${encOrg}/measures-improved-ai?${qs}`)
  return paths
}

function buildSourceMeasuresCandidates(orgId: string, modelId: string): string[] {
  const params = new URLSearchParams({ organizationId: orgId })
  if (modelId) {
    params.set('semanticModelId', modelId)
  }
  const qs = params.toString()
  const encOrg = encodeURIComponent(orgId)
  const encModel = modelId ? encodeURIComponent(modelId) : ''

  const paths: string[] = []
  if (encModel) {
    paths.push(
      `/organizations/${encOrg}/semantic-models/${encModel}/measures`,
    )
  }
  paths.push(`/measures?${qs}`)
  paths.push(`/organizations/${encOrg}/measures?${qs}`)
  return paths
}

/* -------------------------------------------------------------------------- */
/* Measures Improved AI page                                                  */
/* -------------------------------------------------------------------------- */

function MeasuresImprovedAiRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <MeasuresImprovedAiPage />
    </LanguageCookieProvider>
  )
}

function MeasuresImprovedAiPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [models, setModels] = useState<SemanticModelSummary[]>([])
  const [selectedModelId, setSelectedModelId] = useState('')
  const [modelsLoading, setModelsLoading] = useState(true)

  const [sourceMeasures, setSourceMeasures] = useState<MeasureSummary[]>([])
  const [selectedMeasureIds, setSelectedMeasureIds] = useState<string[]>([])
  const [overwriteExisting, setOverwriteExisting] = useState(true)

  const [records, setRecords] = useState<MeasuresImprovedAiRecord[]>([])
  const [endpointNotFound, setEndpointNotFound] = useState(false)
  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)
  const [mcpManifest, setMcpManifest] = useState<McpManifestResponse | null>(
    null,
  )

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

  const [editing, setEditing] = useState<MeasuresImprovedAiRecord | 'new' | null>(
    null,
  )
  const [initialEditorDraft, setInitialEditorDraft] =
    useState<Partial<FormState> | null>(null)
  const [optimizing, setOptimizing] = useState(false)
  const [exportingTmdl, setExportingTmdl] = useState(false)
  const [analyzerOpen, setAnalyzerOpen] = useState(false)
  const [inspectingDiff, setInspectingDiff] =
    useState<MeasuresImprovedAiRecord | null>(null)
  const [deleting, setDeleting] = useState<MeasuresImprovedAiRecord | null>(
    null,
  )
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
  /* Load semantic models, MCP manifest, and user role                        */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    let active = true
    setModelsLoading(true)

    void (async () => {
      const [modelsOutcome, meOutcome, membersOutcome, manifestOutcome] =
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
          requestFirstAvailable<McpManifestResponse>('mcp-manifest', [
            '/measures-improved-ai/mcp/manifest',
            `/organizations/${encodeURIComponent(orgId)}/measures-improved-ai/mcp/manifest`,
          ]),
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

      if (manifestOutcome.status === 'fulfilled' && manifestOutcome.value) {
        setMcpManifest(manifestOutcome.value)
      }

      setModelsLoading(false)
    })()

    return () => {
      active = false
    }
  }, [orgId])

  /* ------------------------------------------------------------------------ */
  /* Load source measures for optional per-measure selection                  */
  /* ------------------------------------------------------------------------ */

  const loadSourceMeasures = useCallback(async () => {
    const modelId = selectedModelId.trim()
    try {
      const payload = await requestFirstAvailable<
        MeasureSummary[] | { data?: MeasureSummary[]; items?: MeasureSummary[] }
      >(
        `source-measures:${orgId}:${modelId}`,
        buildSourceMeasuresCandidates(orgId, modelId),
      )
      setSourceMeasures(extractList<MeasureSummary>(payload))
    } catch {
      setSourceMeasures([])
    }
  }, [orgId, selectedModelId])

  useEffect(() => {
    void loadSourceMeasures()
  }, [loadSourceMeasures])

  /* ------------------------------------------------------------------------ */
  /* Load AI-improved measures                                                */
  /* ------------------------------------------------------------------------ */

  const loadImprovedMeasures = useCallback(async () => {
    const modelId = selectedModelId.trim()
    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)
    setEndpointNotFound(false)

    try {
      const payload = await requestFirstAvailable<
        | MeasuresImprovedAiRecord[]
        | { data?: MeasuresImprovedAiRecord[]; items?: MeasuresImprovedAiRecord[] }
      >(
        `improved-list:${orgId}:${modelId}`,
        buildImprovedListCandidates(orgId, modelId),
      )

      if (currentRequest !== requestId.current) {
        return
      }

      const list = extractList<MeasuresImprovedAiRecord>(payload).map(
        normalizeRecord,
      )
      setRecords([...list].sort(sortByName))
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
              'You do not have permission to view AI-improved measures for this organization.',
            ),
          )
        } else if (error.status === 404) {
          setRecords([])
          setEndpointNotFound(true)
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(
          t('An unexpected error occurred while loading AI-improved measures.'),
        )
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, selectedModelId, t])

  useEffect(() => {
    void loadImprovedMeasures()

    return () => {
      requestId.current += 1
    }
  }, [loadImprovedMeasures])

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

    return records.filter((item) => {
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
  }, [records, search, approvalFilter])

  const effectivePageSize = sanitizePageSize(pageSize)
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize))
  const currentPage = Math.min(page, totalPages)

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages)
    }
  }, [page, totalPages])

  const paginatedRecords = useMemo(() => {
    const startIndex = (currentPage - 1) * effectivePageSize
    return filtered.slice(startIndex, startIndex + effectivePageSize)
  }, [filtered, currentPage, effectivePageSize])

  const rangeStart =
    filtered.length === 0 ? 0 : (currentPage - 1) * effectivePageSize + 1
  const rangeEnd = Math.min(filtered.length, currentPage * effectivePageSize)

  const upsertLocal = useCallback((saved: MeasuresImprovedAiRecord) => {
    const normalized = normalizeRecord(saved)
    setRecords((previous) =>
      [...previous.filter((item) => item.id !== normalized.id), normalized].sort(
        sortByName,
      ),
    )
  }, [])

  /* ------------------------------------------------------------------------ */
  /* MCP Optimization, TMDL Export & Approval Actions                         */
  /* ------------------------------------------------------------------------ */

  const handleOptimizeMeasures = async () => {
    if (optimizing) {
      return
    }

    setOptimizing(true)

    try {
      const modelId = selectedModelId.trim()
      const payload: {
        organizationId: string
        semanticModelId?: string
        measureIds?: string[]
        overwriteExisting: boolean
      } = {
        organizationId: orgId,
        overwriteExisting,
      }

      if (modelId) {
        payload.semanticModelId = modelId
      }

      if (selectedMeasureIds.length > 0) {
        payload.measureIds = selectedMeasureIds
      }

      const candidates = ['/measures-improved-ai/mcp/optimize-measures']
      if (modelId) {
        candidates.push(
          `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures-improved-ai/mcp/optimize-measures`,
        )
      }
      candidates.push(
        `/organizations/${encodeURIComponent(orgId)}/measures-improved-ai/mcp/optimize-measures`,
      )

      const result = await requestFirstAvailable<OptimizeMeasuresBatchResult>(
        `optimize-measures:${orgId}:${modelId}`,
        candidates,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      )

      await loadImprovedMeasures()
      setToast(
        t(
          'AI & MCP iterated through {{count}} measure expression(s) and updated MeasuresImprovedAi.',
          { count: result.processedCount ?? 0 },
        ),
      )
    } catch (error) {
      setToast(
        isApiError(error)
          ? error.message
          : t('Failed to optimize measures with AI & MCP.'),
      )
    } finally {
      setOptimizing(false)
    }
  }

  const handleExportMeasureTmdl = async () => {
    if (exportingTmdl) {
      return
    }

    setExportingTmdl(true)

    try {
      const modelId = selectedModelId.trim()
      const params = new URLSearchParams({ organizationId: orgId })
      if (modelId) {
        params.set('semanticModelId', modelId)
      }
      if (approvalFilter === 'approved') {
        params.set('approvedOnly', 'true')
      }
      const qs = params.toString()

      const candidates = [`/measures-improved-ai/export/tmdl?${qs}`]
      if (modelId) {
        candidates.push(
          `/organizations/${encodeURIComponent(orgId)}/semantic-models/${encodeURIComponent(modelId)}/measures-improved-ai/export/tmdl`,
        )
      }
      candidates.push(
        `/organizations/${encodeURIComponent(orgId)}/measures-improved-ai/export/tmdl?${qs}`,
      )

      const tmdlText = await requestFirstAvailable<string>(
        `export-tmdl:${orgId}:${modelId}`,
        candidates,
        {
          headers: { Accept: 'text/plain, */*' },
        },
      )

      const blob = new Blob([tmdlText], { type: 'text/plain;charset=utf-8' })
      const url = window.URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = '_measure.tmdl'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.URL.revokeObjectURL(url)

      setToast(
        t('Exported {{file}} with all AI-improved DAX expressions.', {
          file: '_measure.tmdl',
        }),
      )
    } catch (error) {
      setToast(
        isApiError(error)
          ? error.message
          : t('Failed to export {{file}}.', { file: '_measure.tmdl' }),
      )
    } finally {
      setExportingTmdl(false)
    }
  }

  const handleToggleApproval = async (record: MeasuresImprovedAiRecord) => {
    if (togglingApprovalId) {
      return
    }

    setTogglingApprovalId(record.id)

    try {
      const encId = encodeURIComponent(record.id)
      const encOrg = encodeURIComponent(orgId)
      const encModel = encodeURIComponent(record.semanticModelId)

      const updated = await requestFirstAvailable<MeasuresImprovedAiRecord>(
        `patch-record:${orgId}:${record.semanticModelId}`,
        [
          `/measures-improved-ai/${encId}`,
          `/organizations/${encOrg}/semantic-models/${encModel}/measures-improved-ai/${encId}`,
          `/organizations/${encOrg}/measures-improved-ai/${encId}`,
        ],
        {
          method: 'PATCH',
          body: JSON.stringify({ approved: !record.approved }),
        },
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
          <h1 className="text-2xl font-semibold">
            {t('AI-Improved DAX Measures')}
          </h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Iterate through Measure expressions one by one with AI & MCP best practices, automatically persist improved DAX expressions in MeasuresImprovedAi, and export a complete {{file}} file.',
              { file: '_measure.tmdl' },
            )}
            {mcpManifest
              ? ` · ${mcpManifest.name} v${mcpManifest.version}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportMeasureTmdl()}
            disabled={exportingTmdl}
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {exportingTmdl
              ? t('Exporting...')
              : t('Export {{file}}', { file: '_measure.tmdl' })}
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setAnalyzerOpen(true)}
                className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('Analyze DAX')}
              </button>

              <button
                type="button"
                onClick={() => void handleOptimizeMeasures()}
                disabled={optimizing}
                className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {optimizing ? t('Optimizing...') : t('Optimize with AI')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setInitialEditorDraft(null)
                  setEditing('new')
                }}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('+ New measure')}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Semantic model selector & batch options */}
      <section
        aria-label={t('Semantic model selection')}
        className="mb-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="block w-full max-w-md text-sm">
            <span className="mb-1 block font-medium">
              {t('Semantic Model')}
            </span>

            {models.length > 0 ? (
              <select
                value={selectedModelId}
                onChange={(event) => {
                  setSelectedModelId(event.target.value)
                  setSelectedMeasureIds([])
                }}
                disabled={modelsLoading}
                className={fieldClass}
              >
                <option value="">{t('All semantic models')}</option>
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
                onChange={(event) => {
                  setSelectedModelId(event.target.value)
                  setSelectedMeasureIds([])
                }}
                placeholder={
                  modelsLoading
                    ? t('Loading semantic models...')
                    : t('Enter semantic model UUID (optional)')
                }
                className={`${fieldClass} font-mono`}
              />
            )}
          </label>

          {canEdit && (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(event) => setOverwriteExisting(event.target.checked)}
                disabled={optimizing}
                className="h-4 w-4 rounded border-neutral-300 dark:border-neutral-700"
              />
              <span>{t('Overwrite existing improved expressions')}</span>
            </label>
          )}
        </div>

        {canEdit && sourceMeasures.length > 0 && (
          <div className="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
              <span>
                {t(
                  'Source measures to process one by one (leave unselected to process all):',
                )}
              </span>
              {selectedMeasureIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedMeasureIds([])}
                  className="underline hover:text-neutral-800 dark:hover:text-neutral-200"
                >
                  {t('Clear selection ({{count}})', {
                    count: selectedMeasureIds.length,
                  })}
                </button>
              )}
            </div>
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {sourceMeasures.map((m) => {
                const checked = selectedMeasureIds.includes(m.id)
                return (
                  <label
                    key={m.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-neutral-200 px-2.5 py-1 text-xs hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedMeasureIds((prev) =>
                          prev.includes(m.id)
                            ? prev.filter((id) => id !== m.id)
                            : [...prev, m.id],
                        )
                      }
                      disabled={optimizing}
                      className="h-3.5 w-3.5 rounded border-neutral-300 dark:border-neutral-700"
                    />
                    <span>{m.name}</span>
                  </label>
                )
              })}
            </div>
          </div>
        )}
      </section>

      {/* Search, approval filter & numeric per-page */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t(
              'Search measures, DAX expressions, definitions or synonyms...',
            )}
            aria-label={t('Search improved measures')}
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
              <label htmlFor="improved-measures-per-page" className="font-medium">
                {t('Per page:')}
              </label>
              <input
                id="improved-measures-per-page"
                type="number"
                inputMode="numeric"
                min={LIMITS.minPageSize}
                max={LIMITS.maxPageSize}
                step={1}
                aria-label={t('Improved measures per page')}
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
                    total: records.length,
                    label: records.length === 1 ? t('measure') : t('measures'),
                  })
                : t('{{start}}–{{end}} of {{filtered}} ({{total}} total)', {
                    start: rangeStart,
                    end: rangeEnd,
                    filtered: filtered.length,
                    total: records.length,
                  })}
            </span>
          </div>
        )}
      </div>

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading AI-improved measures...')}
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
            onClick={() => void loadImprovedMeasures()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}
      {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      {!loading && !loadError && records.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">
            {endpointNotFound
              ? t('MeasuresImprovedAi endpoint returned 404')
              : t('No AI-improved measures yet')}
          </p>

          <p className="mx-auto mt-1 max-w-xl text-sm text-neutral-500">
            {endpointNotFound
              ? t(
                  'The backend returned 404 for /measures-improved-ai (and nested organization routes). Verify that the MeasuresImprovedAi controller/module is registered on {{baseUrl}}, or create/optimize measures once the endpoint is active.',
                  { baseUrl: API_BASE_URL },
                )
              : t(
                  'Run AI optimization to iterate through Measure expressions one by one, analyze a single DAX formula, or create a measure manually.',
                )}
          </p>

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => void loadImprovedMeasures()}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {t('Retry')}
            </button>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => void handleOptimizeMeasures()}
                  disabled={optimizing}
                  className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  {optimizing ? t('Optimizing...') : t('Optimize with AI')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInitialEditorDraft(null)
                    setEditing('new')
                  }}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('+ New measure')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {!loading && !loadError && records.length > 0 && filtered.length === 0 && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('No measures match your current filter.')}
        </p>
      )}

      {!loading && !loadError && paginatedRecords.length > 0 && (
        <>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {paginatedRecords.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-4 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-medium">{item.name}</h2>

                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      +{item.improvementPercentage ?? 0}%
                    </span>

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

                <div className="flex shrink-0 flex-wrap gap-2">
                  {item.improvementComparison && (
                    <button
                      type="button"
                      onClick={() => setInspectingDiff(item)}
                      className="rounded-md border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      {t('Diff')}
                    </button>
                  )}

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
                      onClick={() => {
                        setInitialEditorDraft(null)
                        setEditing(item)
                      }}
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

      {editing && (
        <ImprovedMeasureDialog
          orgId={orgId}
          defaultModelId={selectedModelId || models[0]?.id || ''}
          models={models}
          record={editing === 'new' ? null : editing}
          draft={editing === 'new' ? initialEditorDraft : null}
          onClose={() => {
            setEditing(null)
            setInitialEditorDraft(null)
          }}
          onSaved={(saved, created) => {
            upsertLocal(saved)
            setEditing(null)
            setInitialEditorDraft(null)
            setToast(
              created
                ? t('"{{name}}" created successfully.', { name: saved.name })
                : t('"{{name}}" updated successfully.', { name: saved.name }),
            )
          }}
        />
      )}

      {analyzerOpen && (
        <DaxAnalyzerDialog
          orgId={orgId}
          defaultModelId={selectedModelId || models[0]?.id || ''}
          onClose={() => setAnalyzerOpen(false)}
          onUseInNewMeasure={(draft) => {
            setAnalyzerOpen(false)
            setInitialEditorDraft(draft)
            setEditing('new')
          }}
        />
      )}

      {inspectingDiff && (
        <Modal
          title={t('DAX Comparison — {{name}} (+{{gain}}%)', {
            name: inspectingDiff.name,
            gain: inspectingDiff.improvementPercentage ?? 0,
          })}
          onClose={() => setInspectingDiff(null)}
        >
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-neutral-100 p-3 font-mono text-xs text-neutral-800 dark:bg-neutral-900 dark:text-neutral-200">
            {inspectingDiff.improvementComparison}
          </pre>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => setInspectingDiff(null)}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {t('Close')}
            </button>
          </div>
        </Modal>
      )}

      {deleting && (
        <DeleteImprovedMeasureDialog
          orgId={orgId}
          record={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setRecords((previous) =>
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
/* MCP DAX Analyzer dialog                                                    */
/* -------------------------------------------------------------------------- */

function DaxAnalyzerDialog({
  orgId,
  defaultModelId,
  onClose,
  onUseInNewMeasure,
}: {
  orgId: string
  defaultModelId: string
  onClose: () => void
  onUseInNewMeasure: (draft: Partial<FormState>) => void
}) {
  const { t } = useTranslation()

  const [name, setName] = useState('Gross Margin %')
  const [expression, setExpression] = useState(
    'Sales[GrossProfit] / Sales[TotalRevenue]',
  )
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<DaxAnalysisResult | null>(null)

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (analyzing) {
      return
    }

    if (!expression.trim()) {
      setError(t('Expression is required.'))
      return
    }

    setAnalyzing(true)
    setError(null)

    try {
      const rpc = await requestFirstAvailable<{
        result?: {
          content?: Array<{ type?: string; text?: string }>
        }
        error?: { message?: string }
      }>(
        `mcp-rpc:${orgId}`,
        [
          '/measures-improved-ai/mcp/rpc',
          `/organizations/${encodeURIComponent(orgId)}/measures-improved-ai/mcp/rpc`,
        ],
        {
          method: 'POST',
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: Date.now(),
            method: 'tools/call',
            params: {
              name: 'analyze_dax_measure',
              arguments: {
                name: name.trim() || 'Measure',
                expression,
              },
            },
          }),
        },
      )

      if (rpc.error?.message) {
        throw new Error(rpc.error.message)
      }

      const rawText = rpc.result?.content?.[0]?.text
      if (!rawText) {
        throw new Error(t('MCP tool returned an empty response.'))
      }

      const parsed = JSON.parse(rawText) as DaxAnalysisResult
      setResult(parsed)
    } catch (err) {
      setError(
        isApiError(err)
          ? err.message
          : err instanceof Error
            ? err.message
            : t('Failed to analyze DAX measure.'),
      )
    } finally {
      setAnalyzing(false)
    }
  }

  return (
    <Modal
      title={t('Analyze DAX with MCP')}
      onClose={onClose}
      disabled={analyzing}
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Name')}</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={LIMITS.name}
            placeholder={t('e.g. Gross Margin %')}
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Expression (DAX)')}
          </span>
          <textarea
            value={expression}
            onChange={(event) => setExpression(event.target.value)}
            rows={4}
            required
            className={`${fieldClass} font-mono`}
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        {result && (
          <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
            <div className="flex items-center justify-between text-xs font-medium">
              <span>{t('Recommended DAX')}</span>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                +{result.improvementPercentage}%
              </span>
            </div>

            <pre className="overflow-x-auto rounded-md bg-neutral-100 p-2.5 font-mono text-xs text-neutral-800 dark:bg-neutral-900 dark:text-neutral-200">
              {result.improvedExpression}
            </pre>

            {result.findings?.length > 0 && (
              <div className="space-y-1.5">
                {result.findings.map((finding, idx) => (
                  <div
                    key={`${finding.ruleId}-${idx}`}
                    className="rounded border border-neutral-200 p-2 text-xs dark:border-neutral-800"
                  >
                    <span
                      className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold ${severityClasses(
                        finding.severity,
                      )}`}
                    >
                      {finding.severity}
                    </span>
                    <strong>{finding.title}</strong> (+
                    {finding.performanceImpactPoints}%): {finding.detail}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={analyzing}
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {t('Cancel')}
          </button>

          {result && (
            <button
              type="button"
              onClick={() =>
                onUseInNewMeasure({
                  name: result.measureName,
                  semanticModelId: defaultModelId,
                  expression: result.improvedExpression,
                  description: result.improvementsSummaryDescription,
                  improvementComparison: result.improvementComparison,
                  improvementPercentage: String(result.improvementPercentage),
                })
              }
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {t('Use improved DAX')}
            </button>
          )}

          <button
            type="submit"
            disabled={analyzing}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {analyzing ? t('Analyzing...') : t('Analyze DAX')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* Create and edit dialog                                                     */
/* -------------------------------------------------------------------------- */

function ImprovedMeasureDialog({
  orgId,
  defaultModelId,
  models,
  record,
  draft,
  onClose,
  onSaved,
}: {
  orgId: string
  defaultModelId: string
  models: SemanticModelSummary[]
  record: MeasuresImprovedAiRecord | null
  draft: Partial<FormState> | null
  onClose: () => void
  onSaved: (saved: MeasuresImprovedAiRecord, created: boolean) => void
}) {
  const { t } = useTranslation()

  const [form, setForm] = useState<FormState>(() => {
    if (record) {
      return {
        name: record.name,
        semanticModelId: record.semanticModelId,
        sourceMeasureId: record.sourceMeasureId ?? '',
        expression: record.expression,
        businessDefinition: record.businessDefinition ?? '',
        description: record.description ?? '',
        synonyms: record.synonyms.join(', '),
        improvementComparison: record.improvementComparison ?? '',
        improvementPercentage: String(record.improvementPercentage ?? 0),
        approved: Boolean(record.approved),
      }
    }

    return {
      ...EMPTY_FORM,
      semanticModelId: draft?.semanticModelId ?? defaultModelId,
      name: draft?.name ?? '',
      sourceMeasureId: draft?.sourceMeasureId ?? '',
      expression: draft?.expression ?? '',
      businessDefinition: draft?.businessDefinition ?? '',
      description: draft?.description ?? '',
      synonyms: draft?.synonyms ?? '',
      improvementComparison: draft?.improvementComparison ?? '',
      improvementPercentage: draft?.improvementPercentage ?? '0',
      approved: draft?.approved ?? false,
    }
  })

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
    const semanticModelId = form.semanticModelId.trim()
    const sourceMeasureId = form.sourceMeasureId.trim()
    const expression = form.expression.trim()
    const businessDefinition = form.businessDefinition.trim()
    const description = form.description.trim()
    const improvementComparison = form.improvementComparison.trim()
    const parsedGain = Number(form.improvementPercentage)
    const improvementPercentage = Number.isFinite(parsedGain)
      ? Math.min(100, Math.max(0, parsedGain))
      : 0

    if (!name) {
      setError(t('Measure name is required.'))
      return
    }

    if (!record && !semanticModelId) {
      setError(t('Semantic model ID is required.'))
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
      const encOrg = encodeURIComponent(orgId)
      const encModel = encodeURIComponent(semanticModelId)

      const saved = record
        ? await requestFirstAvailable<MeasuresImprovedAiRecord>(
            `patch-record:${orgId}:${record.semanticModelId}`,
            [
              `/measures-improved-ai/${encodeURIComponent(record.id)}`,
              `/organizations/${encOrg}/semantic-models/${encodeURIComponent(record.semanticModelId)}/measures-improved-ai/${encodeURIComponent(record.id)}`,
              `/organizations/${encOrg}/measures-improved-ai/${encodeURIComponent(record.id)}`,
            ],
            {
              method: 'PATCH',
              body: JSON.stringify({
                name,
                expression,
                businessDefinition: businessDefinition || null,
                description: description || null,
                synonyms,
                improvementComparison: improvementComparison || null,
                improvementPercentage,
                approved: form.approved,
              }),
            },
          )
        : await requestFirstAvailable<MeasuresImprovedAiRecord>(
            `create-record:${orgId}:${semanticModelId}`,
            [
              '/measures-improved-ai',
              `/organizations/${encOrg}/semantic-models/${encModel}/measures-improved-ai`,
              `/organizations/${encOrg}/measures-improved-ai`,
            ],
            {
              method: 'POST',
              body: JSON.stringify({
                organizationId: orgId,
                semanticModelId,
                sourceMeasureId: sourceMeasureId || undefined,
                name,
                expression,
                businessDefinition: businessDefinition || undefined,
                description: description || undefined,
                synonyms,
                improvementComparison: improvementComparison || undefined,
                improvementPercentage,
                approved: form.approved,
              }),
            },
          )

      if (!isMounted.current) {
        return
      }

      onSaved(saved, !record)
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
      title={record ? t('Edit improved measure') : t('New improved measure')}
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

        {!record && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Semantic Model')}
              </span>
              {models.length > 0 ? (
                <select
                  value={form.semanticModelId}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      semanticModelId: event.target.value,
                    }))
                  }
                  required
                  className={fieldClass}
                >
                  <option value="">{t('Select a semantic model')}</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form.semanticModelId}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      semanticModelId: event.target.value,
                    }))
                  }
                  placeholder={t('Semantic model UUID')}
                  required
                  className={`${fieldClass} font-mono`}
                />
              )}
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Source Measure ID (optional)')}
              </span>
              <input
                value={form.sourceMeasureId}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    sourceMeasureId: event.target.value,
                  }))
                }
                placeholder={t('Source measure UUID')}
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>
        )}

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Expression (DAX)')}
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
            placeholder={t(
              'e.g. DIVIDE(SUM(Sales[NetAmount]), SUM(Sales[Qty]), 0)',
            )}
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
            rows={2}
            placeholder={t(
              'Explain how business users and AI should interpret this metric',
            )}
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Technical Description & AI Notes')}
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
            placeholder={t('Optimization summary or notes on filters and grain')}
            className={fieldClass}
          />
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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

          <label className="block text-sm">
            <span className="mb-1 block font-medium">
              {t('Improvement Gain (%)')}
            </span>
            <input
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={form.improvementPercentage}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  improvementPercentage: event.target.value,
                }))
              }
              className={`${fieldClass} font-mono`}
            />
          </label>
        </div>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Improvement Comparison (Before / After)')}
          </span>
          <textarea
            value={form.improvementComparison}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                improvementComparison: event.target.value,
              }))
            }
            rows={3}
            className={`${fieldClass} font-mono text-xs`}
          />
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.approved}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                approved: event.target.checked,
              }))
            }
            disabled={saving}
            className="h-4 w-4 rounded border-neutral-300 dark:border-neutral-700"
          />
          <span>{t('Approved')}</span>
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
              : record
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

function DeleteImprovedMeasureDialog({
  orgId,
  record,
  onClose,
  onDeleted,
}: {
  orgId: string
  record: MeasuresImprovedAiRecord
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
      const encId = encodeURIComponent(record.id)
      const encOrg = encodeURIComponent(orgId)
      const encModel = encodeURIComponent(record.semanticModelId)

      await requestFirstAvailable<void>(
        `delete-record:${orgId}:${record.semanticModelId}`,
        [
          `/measures-improved-ai/${encId}`,
          `/organizations/${encOrg}/semantic-models/${encModel}/measures-improved-ai/${encId}`,
          `/organizations/${encOrg}/measures-improved-ai/${encId}`,
        ],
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
          'Delete {{name}}? This removes the AI-improved measure and cannot be undone.',
          { name: record.name },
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
