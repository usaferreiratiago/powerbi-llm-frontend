// src/routes/orgs.$orgId.fabric.tsx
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
import { FabricSettingsPanel } from '@/components/fabric/FabricSettingsPanel'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/fabric')({
  component: FabricRouteComponent,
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

/**
 * The hosted Microsoft Fabric Power BI MCP endpoint
 * (https://api.fabric.microsoft.com/v1/mcp/powerbi) only accepts delegated
 * Microsoft Entra ID user tokens whose audience is the Fabric API. Tokens
 * minted for https://analysis.windows.net/powerbi/api/.default are rejected
 * with `401 invalid_request`, as are client-credentials (app-only) tokens.
 *
 * Obtain a token via the authorization-code flow with:
 *   scope = https://api.fabric.microsoft.com/.default offline_access
 * Delegated permissions on Fabric API (minimum):
 *   Workspace.Read.All, Dataset.Read.All (add Capacity.Read.All if needed)
 *
 * Keep this in sync with DEFAULT_FABRIC_MCP_SCOPE on the backend.
 */
const FABRIC_MCP_DELEGATED_SCOPE =
  'https://api.fabric.microsoft.com/.default'

const LIMITS = {
  method: 120,
  toolName: 120,
  workspaceId: 120,
  tmdlVersion: 120,
  jsonPayload: 20000,
} as const

/** Debounce window (ms) applied before auto-syncing on token input change. */
const TOKEN_AUTOSYNC_DEBOUNCE_MS = 800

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
  status?: number
  wwwAuthenticate?: string
  details?: unknown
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

type FabricConfigResponse = {
  organizationId?: string
  pbiWorkspaceId?: string | null
  pbiDatasetId?: string | null
  queryTool?: string
  schemaTool?: string
  oauthScope?: string
}

type FabricStatusResponse = {
  organizationId: string
  endpoint: string
  queryTool?: string
  schemaTool?: string
  oauthScope?: string
  configSource?: 'database' | 'environment'
  hasDefaultToken: boolean
  hasServicePrincipal?: boolean
  requiresDelegatedUserToken?: boolean
  hasAccessTokenConfigured?: boolean
  pbiWorkspaceId?: string | null
  pbiDatasetId?: string | null
  semanticModelId?: string | null
  semanticModelCount: number
  probeRequested: boolean
}

type McpToolDefinition = {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

type JsonRpcErrorObject = {
  code: number
  message: string
  data?: unknown
}

type JsonRpcResponse<T = unknown> = {
  jsonrpc: '2.0'
  id: string | number | null
  result?: T
  error?: JsonRpcErrorObject
}

type ToolsListResult = {
  tools?: McpToolDefinition[]
}

type ActiveTab = 'tools' | 'rpc'

/* -------------------------------------------------------------------------- */
/* Authentication                                                             */
/* -------------------------------------------------------------------------- */

const TOKEN_STORAGE_KEYS = [
  'pbi-llm.token',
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

  for (const storage of storages) {
    for (const key of TOKEN_STORAGE_KEYS) {
      try {
        const token = extractToken(storage.getItem(key))
        if (token && isJwtValid(token)) {
          return token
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
        if (token && isJwtValid(token)) {
          return token
        }
      }
    } catch {
      // Ignore storage iteration errors.
    }
  }

  return null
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
      credentials: 'include',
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

function parseJsonObject(
  raw: string,
  fieldLabel: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = raw.trim()

  if (!trimmed) {
    return { ok: true, value: {} }
  }

  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        error: tNonHook('{{fieldLabel}} must be a valid JSON object.', {
          fieldLabel,
        }),
      }
    }
    return { ok: true, value: parsed as Record<string, unknown> }
  } catch {
    return {
      ok: false,
      error: tNonHook('{{fieldLabel}} contains invalid JSON.', {
        fieldLabel,
      }),
    }
  }
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

function formatApiError(error: unknown, fallback: string): string {
  if (isApiError(error)) {
    if (error.status === 401) {
      return tNonHook(
        'Authentication failed. Missing or expired app access token. Please sign in again.',
      )
    }
    if (error.status === 403) {
      return tNonHook(
        'You do not have permission to perform this Fabric action in this organization.',
      )
    }
    if (error.status === 404) {
      return tNonHook('Organization or Fabric endpoint was not found.')
    }
    if (error.status === 500) {
      return tNonHook(
        '{{message}} If saved credentials fail to decrypt after changing encryption/JWT keys, re-save the Fabric configuration panel above.',
        { message: error.message },
      )
    }
    if (error.status === 502 && error.body && typeof error.body === 'object') {
      const body = error.body as ApiErrorResponse
      if (body.status === 401) {
        const authHint = body.wwwAuthenticate
          ? ` (${body.wwwAuthenticate})`
          : ''
        return tNonHook(
          'Microsoft Fabric rejected the bearer token (401 Unauthorized){{authHint}}. The hosted Fabric MCP endpoint only accepts a delegated Microsoft Entra ID user token whose audience is {{scope}}. Paste a fresh delegated token (obtained with that scope via the authorization-code flow, with the delegated Power BI permissions consented) in the "Direct Bearer Access Token" field above. Client-credentials (app-only) tokens and tokens issued for https://analysis.windows.net/powerbi/api/.default are rejected.',
          {
            authHint,
            scope: FABRIC_MCP_DELEGATED_SCOPE,
          },
        )
      }
      if (body.details) {
        const detailsText =
          typeof body.details === 'string'
            ? body.details
            : JSON.stringify(body.details)
        return tNonHook('{{message}} Details: {{details}}', {
          message: error.message,
          details: detailsText,
        })
      }
    }
    if (error.status === 503) {
      // Backend rejects hosted-endpoint requests that have no delegated
      // access token. Surface that verbatim; the message already names the
      // required scope.
      return error.message
    }
    return error.message
  }
  return fallback
}

/* -------------------------------------------------------------------------- */
/* Fabric page                                                                */
/* -------------------------------------------------------------------------- */

function FabricRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <FabricPage />
    </LanguageCookieProvider>
  )
}

function FabricPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [status, setStatus] = useState<FabricStatusResponse | null>(null)
  const [statusLoading, setStatusLoading] = useState(true)
  const [statusError, setStatusError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<ActiveTab>('tools')

  // Tenant defaults loaded from backend config/status for tool execution
  const [defaultWorkspaceId, setDefaultWorkspaceId] = useState('')
  const [defaultDatasetId, setDefaultDatasetId] = useState('')

  // Shared connection overrides (optional)
  const [workspaceId, setWorkspaceId] = useState('')
  const [tmdlVersion, setTmdlVersion] = useState('')
  const [accessTokenOverride, setAccessTokenOverride] = useState('')

  // Debounced copy of the token override. Only this value drives auto-sync,
  // so pasting a token triggers exactly one sync (not one per keystroke).
  const [debouncedAccessToken, setDebouncedAccessToken] = useState('')

  // Discovered MCP tools
  const [tools, setTools] = useState<McpToolDefinition[]>([])
  const [toolsLoading, setToolsLoading] = useState(false)
  const [toolsError, setToolsError] = useState<string | null>(null)
  const [toolFilter, setToolFilter] = useState('')

  // Tool call state
  const [selectedToolName, setSelectedToolName] = useState('ExecuteQuery')
  const [toolArgumentsText, setToolArgumentsText] = useState(
    JSON.stringify(
      {
        daxQuery: 'EVALUATE ROW("MeasureValue", 1)',
      },
      null,
      2,
    ),
  )
  const [executingTool, setExecutingTool] = useState(false)
  const [toolActionError, setToolActionError] = useState<string | null>(null)

  // Raw JSON-RPC state
  const [rpcMethod, setRpcMethod] = useState('initialize')
  const [rpcParamsText, setRpcParamsText] = useState(
    JSON.stringify(
      {
        protocolVersion: '2025-03-26',
        clientInfo: { name: 'powerbi-llm', version: '1.0.0' },
      },
      null,
      2,
    ),
  )
  const [sendingRpc, setSendingRpc] = useState(false)
  const [rpcActionError, setRpcActionError] = useState<string | null>(null)

  // Latest MCP response inspector
  const [lastRpcResponse, setLastRpcResponse] =
    useState<JsonRpcResponse | null>(null)

  const statusRequestId = useRef(0)

  /**
   * Guard so we never auto-sync more than once for the same (orgId, token)
   * combination. Cleared on org switch.
   */
  const lastAutoSyncKeyRef = useRef<string | null>(null)

  const sanitizeTokenInput = (raw: string): string => {
    const trimmed = raw.trim()
    return trimmed.toLowerCase().startsWith('bearer ')
      ? trimmed.slice(7).trim()
      : trimmed
  }

  // Debounce the token override so we don't fire a sync per keystroke.
  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedAccessToken(accessTokenOverride)
    }, TOKEN_AUTOSYNC_DEBOUNCE_MS)
    return () => clearTimeout(handle)
  }, [accessTokenOverride])

  // Only send fields supported by FabricMcpRequestDto / CallFabricToolDto
  const buildMcpContext = useCallback(() => {
    const trimmedWs = workspaceId.trim() || defaultWorkspaceId.trim()
    const cleanToken = sanitizeTokenInput(accessTokenOverride)
    const trimmedTmdl = tmdlVersion.trim()

    return {
      ...(trimmedWs ? { workspaceId: trimmedWs } : {}),
      ...(cleanToken ? { accessToken: cleanToken } : {}),
      ...(trimmedTmdl ? { tmdlVersion: trimmedTmdl } : {}),
    }
  }, [workspaceId, defaultWorkspaceId, accessTokenOverride, tmdlVersion])

  const loadSavedConfig = useCallback(
    async (requestToken: number) => {
      try {
        const cfg = await request<FabricConfigResponse>(
          `/organizations/${encodeURIComponent(orgId)}/fabric/config`,
        )
        if (requestToken !== statusRequestId.current) {
          return
        }
        if (!cfg || typeof cfg !== 'object') {
          return
        }
        if (cfg.pbiWorkspaceId) {
          setDefaultWorkspaceId(cfg.pbiWorkspaceId)
        }
        if (cfg.pbiDatasetId) {
          setDefaultDatasetId(cfg.pbiDatasetId)
        }
        if (cfg.queryTool) {
          setSelectedToolName((current) =>
            current === 'ExecuteQuery' ? cfg.queryTool! : current,
          )
        }
      } catch {
        // Optional config endpoint may not exist yet; keep manual/session form state.
      }
    },
    [orgId],
  )

  const loadStatus = useCallback(
    async (requestToken: number) => {
      setStatusLoading(true)
      setStatusError(null)

      try {
        const data = await request<FabricStatusResponse>(
          `/organizations/${encodeURIComponent(orgId)}/fabric/status?probe=true`,
        )

        if (requestToken !== statusRequestId.current) {
          return
        }

        setStatus(data)
        if (data.pbiWorkspaceId) {
          setDefaultWorkspaceId((prev) => prev || data.pbiWorkspaceId || '')
        }
        const modelId = data.pbiDatasetId || data.semanticModelId
        if (modelId) {
          setDefaultDatasetId((prev) => prev || modelId)
        }
      } catch (error) {
        if (requestToken !== statusRequestId.current) {
          return
        }

        setStatusError(
          formatApiError(
            error,
            t('An unexpected error occurred while loading Fabric status.'),
          ),
        )
      } finally {
        if (requestToken === statusRequestId.current) {
          setStatusLoading(false)
        }
      }
    },
    [orgId, t],
  )

  const syncTools = useCallback(async () => {
    const currentRequest = statusRequestId.current
    setToolsLoading(true)
    setToolsError(null)
    setToolActionError(null)

    try {
      const response = await request<JsonRpcResponse<ToolsListResult>>(
        `/organizations/${encodeURIComponent(orgId)}/fabric/mcp/tools/list`,
        {
          method: 'POST',
          body: JSON.stringify(buildMcpContext()),
        },
      )

      if (currentRequest !== statusRequestId.current) {
        return
      }

      setLastRpcResponse(response)

      if (response.error) {
        setToolsError(
          t('MCP error ({{code}}): {{message}}', {
            code: response.error.code,
            message: response.error.message,
          }),
        )
        return
      }

      const discovered = Array.isArray(response.result?.tools)
        ? response.result.tools
        : []

      setTools(discovered)

      if (discovered.length > 0) {
        setSelectedToolName((current) => current.trim() || discovered[0].name)
      }
    } catch (error) {
      if (currentRequest !== statusRequestId.current) {
        return
      }
      setToolsError(
        formatApiError(
          error,
          t('Failed to list tools from the Fabric Power BI MCP endpoint.'),
        ),
      )
    } finally {
      if (currentRequest === statusRequestId.current) {
        setToolsLoading(false)
      }
    }
  }, [orgId, buildMcpContext, t])

  // Reset tenant-scoped state on org switch.
  useEffect(() => {
    const currentRequest = ++statusRequestId.current
    setStatus(null)
    setStatusError(null)
    setDefaultWorkspaceId('')
    setDefaultDatasetId('')
    setWorkspaceId('')
    setTools([])
    setToolsError(null)
    setToolActionError(null)
    setRpcActionError(null)
    setLastRpcResponse(null)
    setDebouncedAccessToken('')
    lastAutoSyncKeyRef.current = null

    void loadStatus(currentRequest)
    void loadSavedConfig(currentRequest)

    return () => {
      statusRequestId.current += 1
    }
  }, [orgId, loadStatus, loadSavedConfig])

  /**
   * Auto-sync MCP tools when a usable credential path exists:
   *
   *  - The hosted Fabric MCP endpoint NEVER accepts a backend static token,
   *    so `status.hasDefaultToken` is always false there. The user must paste
   *    a delegated user token; once the debounced value lands, we sync
   *    automatically.
   *
   *  - Custom (non-hosted) MCP endpoints may still use backend credentials,
   *    in which case `status.hasDefaultToken === true` and we sync right after
   *    the status probe completes.
   *
   * The `lastAutoSyncKeyRef` guard prevents redundant syncs for the same
   * (orgId, token) combination.
   */
  useEffect(() => {
    if (!status || status.organizationId !== orgId) {
      return
    }

    const cleanToken = sanitizeTokenInput(debouncedAccessToken)
    const hasOverride = Boolean(cleanToken)
    const hasBackendCredentials = Boolean(status.hasDefaultToken)

    if (!hasOverride && !hasBackendCredentials) {
      // Nothing usable to authenticate with yet.
      return
    }

    const syncKey = `${orgId}:${cleanToken}`
    if (lastAutoSyncKeyRef.current === syncKey) {
      return
    }
    lastAutoSyncKeyRef.current = syncKey

    void syncTools()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    debouncedAccessToken,
    status?.organizationId,
    status?.hasDefaultToken,
    orgId,
  ])

  const filteredTools = useMemo(() => {
    const query = toolFilter.trim().toLowerCase()
    if (!query) {
      return tools
    }

    return tools.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        (item.description ?? '').toLowerCase().includes(query),
    )
  }, [tools, toolFilter])

  const handleCallTool = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (executingTool) {
      return
    }

    const name = selectedToolName.trim()
    if (!name) {
      setToolActionError(t('Tool name is required.'))
      return
    }

    if (name.length > LIMITS.toolName) {
      setToolActionError(
        t('Tool name must be at most {{max}} characters.', {
          max: LIMITS.toolName,
        }),
      )
      return
    }

    if (toolArgumentsText.length > LIMITS.jsonPayload) {
      setToolActionError(
        t('Arguments JSON must be at most {{max}} characters.', {
          max: LIMITS.jsonPayload,
        }),
      )
      return
    }

    const parsedArgs = parseJsonObject(toolArgumentsText, t('Arguments'))
    if (!parsedArgs.ok) {
      setToolActionError(parsedArgs.error)
      return
    }

    const effectiveModelId = defaultDatasetId.trim()
    const mergedArgs: Record<string, unknown> = {
      ...(effectiveModelId &&
      !parsedArgs.value.semanticModelId &&
      !parsedArgs.value.datasetId
        ? { semanticModelId: effectiveModelId }
        : {}),
      ...parsedArgs.value,
    }

    setExecutingTool(true)
    setToolActionError(null)

    try {
      const response = await request<JsonRpcResponse>(
        `/organizations/${encodeURIComponent(orgId)}/fabric/mcp/tools/call`,
        {
          method: 'POST',
          body: JSON.stringify({
            toolName: name,
            arguments: mergedArgs,
            ...buildMcpContext(),
          }),
        },
      )

      setLastRpcResponse(response)

      if (response.error) {
        setToolActionError(
          t('MCP error ({{code}}): {{message}}', {
            code: response.error.code,
            message: response.error.message,
          }),
        )
      }
    } catch (error) {
      setToolActionError(
        formatApiError(error, t('Failed to execute Fabric MCP tool.')),
      )
    } finally {
      setExecutingTool(false)
    }
  }

  const handleSendRpc = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (sendingRpc) {
      return
    }

    const method = rpcMethod.trim()
    if (!method) {
      setRpcActionError(t('JSON-RPC method is required.'))
      return
    }

    if (method.length > LIMITS.method) {
      setRpcActionError(
        t('Method must be at most {{max}} characters.', {
          max: LIMITS.method,
        }),
      )
      return
    }

    if (rpcParamsText.length > LIMITS.jsonPayload) {
      setRpcActionError(
        t('Params JSON must be at most {{max}} characters.', {
          max: LIMITS.jsonPayload,
        }),
      )
      return
    }

    const parsedParams = parseJsonObject(rpcParamsText, t('Params'))
    if (!parsedParams.ok) {
      setRpcActionError(parsedParams.error)
      return
    }

    setSendingRpc(true)
    setRpcActionError(null)

    try {
      const response = await request<JsonRpcResponse>(
        `/organizations/${encodeURIComponent(orgId)}/fabric/mcp/rpc`,
        {
          method: 'POST',
          body: JSON.stringify({
            method,
            params: parsedParams.value,
            ...buildMcpContext(),
          }),
        },
      )

      setLastRpcResponse(response)

      if (response.error) {
        setRpcActionError(
          t('MCP error ({{code}}): {{message}}', {
            code: response.error.code,
            message: response.error.message,
          }),
        )
      }
    } catch (error) {
      setRpcActionError(
        formatApiError(
          error,
          t('Failed to send JSON-RPC request to Fabric MCP.'),
        ),
      )
    } finally {
      setSendingRpc(false)
    }
  }

  const hasTokenOverride = Boolean(sanitizeTokenInput(accessTokenOverride))
  const hostedEndpointNeedsToken = Boolean(status?.requiresDelegatedUserToken)
  const hasBackendCredentials = Boolean(status?.hasDefaultToken)

  /**
   * Whether the user has any credential path that can actually succeed.
   * For the hosted endpoint, a workspace-only context is NOT enough — the
   * backend will reject the request with 503.
   */
  const hasAuthContextAvailable =
    hasTokenOverride ||
    hasBackendCredentials ||
    (!hostedEndpointNeedsToken && Boolean(defaultWorkspaceId.trim()))

  const requiresDelegatedTokenWithoutOverride =
    hostedEndpointNeedsToken && !hasTokenOverride

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">
              {t('Microsoft Fabric Power BI MCP')}
            </h1>
            <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
              {t('Org: {{orgId}}', { orgId })}
            </span>
          </div>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              "Manage multi-tenant Microsoft Entra ID and Power BI settings, inspect MCP tools, execute Power BI queries or metadata tools, and send JSON-RPC 2.0 calls against your organization's Fabric Power BI MCP endpoint.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const token = statusRequestId.current
              void loadStatus(token)
              void loadSavedConfig(token)
            }}
            disabled={statusLoading}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {statusLoading ? t('Checking...') : t('Refresh status')}
          </button>

          <button
            type="button"
            onClick={() => void syncTools()}
            disabled={toolsLoading || !hasAuthContextAvailable}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {toolsLoading ? t('Loading tools...') : t('Sync MCP tools')}
          </button>
        </div>
      </header>

      {/* Connection status summary */}
      <section
        aria-label={t('Fabric connection status')}
        className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        {statusLoading && !status && (
          <p className="text-sm text-neutral-500">
            {t('Loading Fabric connection status...')}
          </p>
        )}

        {statusError && (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            <p>{statusError}</p>
          </div>
        )}

        {status && (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                {t('MCP Endpoint')}
              </dt>
              <dd className="mt-1 break-all font-mono text-sm">
                {status.endpoint}
              </dd>
              {(status.queryTool || status.schemaTool) && (
                <dd className="mt-1 font-mono text-xs text-neutral-500">
                  {t('Query: {{queryTool}} · Schema: {{schemaTool}}', {
                    queryTool: status.queryTool ?? 'ExecuteQuery',
                    schemaTool: status.schemaTool ?? 'GetSemanticModelSchema',
                  })}
                </dd>
              )}
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                {t('Auth & Config Source')}
              </dt>
              <dd className="mt-1 text-sm font-medium">
                {hostedEndpointNeedsToken
                  ? hasTokenOverride
                    ? t('Ready (Delegated Token Override · {{source}})', {
                        source: t(status.configSource ?? 'environment'),
                      })
                    : t('Delegated User Token Required')
                  : hasBackendCredentials
                    ? t('Ready ({{authType}} · {{source}})', {
                        authType: status.hasServicePrincipal
                          ? t('OAuth2 Service Principal')
                          : t('Static Token'),
                        source: t(status.configSource ?? 'environment'),
                      })
                    : hasAuthContextAvailable
                      ? t('Ready (Tenant / Session Context)')
                      : t('Not configured (Save tenant settings below)')}
              </dd>
              {hostedEndpointNeedsToken && (
                <>
                  <dd className="mt-1 text-xs text-neutral-500">
                    {t('Required scope:')}{' '}
                    <code className="font-mono">
                      {status.oauthScope ?? FABRIC_MCP_DELEGATED_SCOPE}
                    </code>
                  </dd>
                  {!hasTokenOverride && (
                    <dd className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                      {t(
                        'Paste a delegated user token in the “Direct Bearer Access Token” field below. Client-credentials tokens are rejected by this endpoint.',
                      )}
                    </dd>
                  )}
                </>
              )}
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                {t('Organization Semantic Models')}
              </dt>
              <dd className="mt-1 text-sm font-medium">
                {status.semanticModelCount}
                {status.pbiWorkspaceId
                  ? t(' · WS: {{workspaceId}}', {
                      workspaceId: status.pbiWorkspaceId,
                    })
                  : ''}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Multi-tenant configuration panel */}
      <FabricSettingsPanel key={orgId} orgId={orgId} />

      {/* Optional workspace, TMDL version & bearer token override controls */}
      <section
        aria-label={t('Fabric session overrides')}
        className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-4 md:grid-cols-3 dark:border-neutral-800"
      >
        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Fabric Workspace ID Override (optional)')}
          </span>
          <input
            value={workspaceId}
            onChange={(event) => setWorkspaceId(event.target.value)}
            maxLength={LIMITS.workspaceId}
            placeholder={
              defaultWorkspaceId ||
              status?.pbiWorkspaceId ||
              t('e.g. 00000000-0000-0000-0000-000000000000')
            }
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('TMDL Version (optional)')}
          </span>
          <input
            value={tmdlVersion}
            onChange={(event) => setTmdlVersion(event.target.value)}
            maxLength={LIMITS.tmdlVersion}
            placeholder={t('e.g. original or enriched')}
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            {t('Direct Bearer Access Token (optional override)')}
          </span>
          <input
            type="password"
            value={accessTokenOverride}
            onChange={(event) => setAccessTokenOverride(event.target.value)}
            placeholder={t(
              "Paste Microsoft Entra ID bearer token (without 'Bearer ')",
            )}
            autoComplete="off"
            className={fieldClass}
          />
          <span className="mt-1 block text-xs text-neutral-500">
            {t(
              'The hosted Fabric MCP endpoint only accepts delegated user tokens scoped to',
            )}{' '}
            <code className="font-mono">{FABRIC_MCP_DELEGATED_SCOPE}</code>{' '}
            {t(
              '(authorization-code flow). Client-credentials tokens are rejected.',
            )}
          </span>
        </label>
      </section>
      {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      {/* Mode tabs */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label={t('Fabric MCP modes')}
          className="flex gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tools'}
            onClick={() => setActiveTab('tools')}
            className={`rounded-md px-4 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeTab === 'tools'
                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                : 'border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
            }`}
          >
            {t('MCP Tools & Execution')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'rpc'}
            onClick={() => setActiveTab('rpc')}
            className={`rounded-md px-4 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeTab === 'rpc'
                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                : 'border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
            }`}
          >
            {t('Raw JSON-RPC 2.0')}
          </button>
        </div>

        {activeTab === 'tools' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Available tools list */}
            <section
              aria-label={t('Available MCP tools')}
              className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">
                  {t('Available Tools ({{count}})', {
                    count: filteredTools.length,
                  })}
                </h2>
              </div>

              <input
                type="search"
                value={toolFilter}
                onChange={(event) => setToolFilter(event.target.value)}
                placeholder={t('Filter tools by name or description...')}
                aria-label={t('Filter MCP tools')}
                className={`mb-3 ${fieldClass}`}
              />

              {toolsLoading && (
                <p className="py-6 text-center text-sm text-neutral-500">
                  {t('Fetching tools from Fabric MCP...')}
                </p>
              )}

              {!toolsLoading && toolsError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                >
                  {toolsError}
                </div>
              )}

              {!toolsLoading && !toolsError && filteredTools.length === 0 && (
                <p className="py-6 text-center text-sm text-neutral-500">
                  {requiresDelegatedTokenWithoutOverride
                    ? t(
                        'Paste a valid delegated Microsoft Entra ID user token scoped to {{scope}} above — tools will sync automatically, or click "Sync MCP tools".',
                        { scope: FABRIC_MCP_DELEGATED_SCOPE },
                      )
                    : hasAuthContextAvailable
                      ? t(
                          'No MCP tools loaded yet. Click "Sync MCP tools" or enter a tool name directly on the right.',
                        )
                      : t(
                          'Save tenant Power BI settings above or paste a bearer token to begin.',
                        )}
                </p>
              )}

              {!toolsLoading && !toolsError && filteredTools.length > 0 && (
                <ul className="max-h-96 divide-y divide-neutral-200 overflow-y-auto rounded-md border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                  {filteredTools.map((tool) => {
                    const isSelected = selectedToolName === tool.name
                    return (
                      <li key={tool.name} className="p-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedToolName(tool.name)
                            setToolActionError(null)
                          }}
                          className={`w-full text-left ${
                            isSelected
                              ? 'font-semibold text-blue-600 dark:text-blue-400'
                              : ''
                          }`}
                        >
                          <div className="font-mono text-sm">{tool.name}</div>
                          {tool.description && (
                            <p className="mt-1 text-xs font-normal text-neutral-600 dark:text-neutral-400">
                              {tool.description}
                            </p>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            {/* Tool execution form */}
            <section
              aria-label={t('Execute MCP tool')}
              className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
            >
              <h2 className="mb-4 text-base font-semibold">
                {t('Execute Tool')}
              </h2>

              <form onSubmit={handleCallTool} className="space-y-4">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">
                    {t('Tool Name')}
                  </span>
                  <input
                    value={selectedToolName}
                    onChange={(event) => setSelectedToolName(event.target.value)}
                    maxLength={LIMITS.toolName}
                    placeholder={t(
                      'e.g. ExecuteQuery or GetSemanticModelSchema',
                    )}
                    required
                    className={`${fieldClass} font-mono`}
                  />
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block font-medium">
                    {t('Arguments (JSON object)')}
                  </span>
                  <textarea
                    value={toolArgumentsText}
                    onChange={(event) => setToolArgumentsText(event.target.value)}
                    rows={8}
                    required
                    className={`${fieldClass} font-mono`}
                  />
                </label>

                {toolActionError && (
                  <p
                    role="alert"
                    className="text-sm text-red-600 dark:text-red-400"
                  >
                    {toolActionError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={executingTool || !hasAuthContextAvailable}
                    className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {executingTool ? t('Executing...') : t('Run tool')}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}

        {activeTab === 'rpc' && (
          <section
            aria-label={t('Raw JSON-RPC request')}
            className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
          >
            <h2 className="mb-4 text-base font-semibold">
              {t('JSON-RPC 2.0 Request')}
            </h2>

            <form onSubmit={handleSendRpc} className="space-y-4">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">{t('Method')}</span>
                <input
                  value={rpcMethod}
                  onChange={(event) => setRpcMethod(event.target.value)}
                  maxLength={LIMITS.method}
                  placeholder={t('e.g. initialize, tools/list, tools/call')}
                  required
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Params (JSON object)')}
                </span>
                <textarea
                  value={rpcParamsText}
                  onChange={(event) => setRpcParamsText(event.target.value)}
                  rows={8}
                  className={`${fieldClass} font-mono`}
                />
              </label>

              {rpcActionError && (
                <p
                  role="alert"
                  className="text-sm text-red-600 dark:text-red-400"
                >
                  {rpcActionError}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingRpc || !hasAuthContextAvailable}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {sendingRpc ? t('Sending...') : t('Send JSON-RPC')}
                </button>
              </div>
            </form>
          </section>
        )}
      </div>

      {/* Last JSON-RPC response viewer */}
      <section
        aria-label={t('MCP response output')}
        className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            {t('Latest MCP Response')}
          </h2>

          {lastRpcResponse && (
            <button
              type="button"
              onClick={() => setLastRpcResponse(null)}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {t('Clear')}
            </button>
          )}
        </div>

        {lastRpcResponse ? (
          <pre className="max-h-96 overflow-auto rounded-md bg-neutral-950 p-4 font-mono text-xs text-neutral-100">
            {formatJson(lastRpcResponse)}
          </pre>
        ) : (
          <p className="text-sm text-neutral-500">
            {t('No MCP response received yet.')}
          </p>
        )}
      </section>
    </main>
  )
}
