import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { FormEvent } from 'react'

export const Route = createFileRoute('/orgs/$orgId/fabric')({
  component: FabricPage,
})

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const API_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) ??
  'http://localhost:3000'
).replace(/\/+$/, '')

const API_PREFIX = '/api/v1'

const LIMITS = {
  method: 120,
  toolName: 120,
  workspaceId: 120,
  datasetId: 120,
  tenantId: 255,
  clientId: 255,
  clientSecret: 512,
  tmdlVersion: 120,
  jsonPayload: 20000,
} as const

/* -------------------------------------------------------------------------- */
/* API types                                                                  */
/* -------------------------------------------------------------------------- */

type ApiErrorResponse = {
  message?: string | string[]
  error?: string
  statusCode?: number
  status?: number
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

type FabricCredentialsForm = {
  entraClientId: string
  entraClientSecret: string
  entraTenantId: string
  pbiTenantId: string
  pbiClientId: string
  pbiClientSecret: string
  pbiWorkspaceId: string
  pbiDatasetId: string
}

type FabricConfigResponse = {
  entraClientId?: string | null
  entraTenantId?: string | null
  hasEntraClientSecret?: boolean
  pbiTenantId?: string | null
  pbiClientId?: string | null
  hasPbiClientSecret?: boolean
  pbiWorkspaceId?: string | null
  pbiDatasetId?: string | null
  queryTool?: string
  schemaTool?: string
}

type FabricStatusResponse = {
  organizationId: string
  endpoint: string
  queryTool?: string
  schemaTool?: string
  configSource?: 'database' | 'environment'
  hasDefaultToken: boolean
  hasServicePrincipal?: boolean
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

const EMPTY_CREDENTIALS: FabricCredentialsForm = {
  entraClientId: '',
  entraClientSecret: '',
  entraTenantId: '',
  pbiTenantId: '',
  pbiClientId: '',
  pbiClientSecret: '',
  pbiWorkspaceId: '',
  pbiDatasetId: '',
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

  const url = `${API_URL}${API_PREFIX}${path}`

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
      'Unable to connect to the server. Check your network connection and API URL.',
    )
  }

  if (response.status === 204) {
    if (!response.ok) {
      throw new ApiError(
        response.status,
        response.statusText || 'Request failed.',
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
      response.statusText || `Request failed with status ${response.status}.`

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
        error: `${fieldLabel} must be a valid JSON object.`,
      }
    }
    return { ok: true, value: parsed as Record<string, unknown> }
  } catch {
    return {
      ok: false,
      error: `${fieldLabel} contains invalid JSON.`,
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
      return 'Authentication failed. Missing or expired app access token. Please sign in again.'
    }
    if (error.status === 403) {
      return 'You do not have permission to perform this Fabric action in this organization.'
    }
    if (error.status === 404) {
      return 'Organization or Fabric endpoint was not found.'
    }
    if (error.status === 502 && error.body && typeof error.body === 'object') {
      const body = error.body as ApiErrorResponse
      if (body.status === 401) {
        return 'Microsoft Fabric rejected the bearer token (401 Unauthorized). Verify that the token is unexpired, has Power BI / Fabric audience and scopes (Dataset.Read.All / Workspace.Read.All), and was not pasted as an expired token.'
      }
      if (body.details) {
        return `${error.message} Details: ${
          typeof body.details === 'string'
            ? body.details
            : JSON.stringify(body.details)
        }`
      }
    }
    return error.message
  }
  return fallback
}

/* -------------------------------------------------------------------------- */
/* Fabric page                                                                */
/* -------------------------------------------------------------------------- */

function FabricPage() {
  const { orgId } = Route.useParams() as { orgId: string }

  const [status, setStatus] = useState<FabricStatusResponse | null>(null)
  const [statusLoading, setStatusLoading] = useState(true)
  const [statusError, setStatusError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<ActiveTab>('tools')

  // Microsoft Entra ID & Power BI credentials
  const [credentials, setCredentials] =
    useState<FabricCredentialsForm>(EMPTY_CREDENTIALS)
  const [savedSecretFlags, setSavedSecretFlags] = useState({
    hasEntraClientSecret: false,
    hasPbiClientSecret: false,
  })
  const [savingConfig, setSavingConfig] = useState(false)
  const [configFeedback, setConfigFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  // Shared connection overrides (optional)
  const [workspaceId, setWorkspaceId] = useState('')
  const [tmdlVersion, setTmdlVersion] = useState('')
  const [accessTokenOverride, setAccessTokenOverride] = useState('')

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

  const updateCredentialField = (
    field: keyof FabricCredentialsForm,
    value: string,
  ) => {
    setCredentials((prev) => ({ ...prev, [field]: value }))
    setConfigFeedback(null)
  }

  const sanitizeTokenInput = (raw: string): string => {
    const trimmed = raw.trim()
    return trimmed.toLowerCase().startsWith('bearer ')
      ? trimmed.slice(7).trim()
      : trimmed
  }

  const hasEnteredCredentials = useMemo(() => {
    return Object.values(credentials).some((val) => val.trim().length > 0)
  }, [credentials])

  // Only send fields supported by FabricMcpRequestDto / CallFabricToolDto
  const buildMcpContext = useCallback(() => {
    const trimmedWs =
      workspaceId.trim() || credentials.pbiWorkspaceId.trim()
    const cleanToken = sanitizeTokenInput(accessTokenOverride)
    const trimmedTmdl = tmdlVersion.trim()

    return {
      ...(trimmedWs ? { workspaceId: trimmedWs } : {}),
      ...(cleanToken ? { accessToken: cleanToken } : {}),
      ...(trimmedTmdl ? { tmdlVersion: trimmedTmdl } : {}),
    }
  }, [workspaceId, credentials.pbiWorkspaceId, accessTokenOverride, tmdlVersion])

  const loadSavedConfig = useCallback(async () => {
    try {
      const cfg = await request<FabricConfigResponse>(
        `/organizations/${encodeURIComponent(orgId)}/fabric/config`,
      )
      if (!cfg || typeof cfg !== 'object') {
        return
      }
      setCredentials((prev) => ({
        entraClientId: cfg.entraClientId ?? prev.entraClientId,
        entraClientSecret: prev.entraClientSecret,
        entraTenantId: cfg.entraTenantId ?? prev.entraTenantId,
        pbiTenantId: cfg.pbiTenantId ?? prev.pbiTenantId,
        pbiClientId: cfg.pbiClientId ?? prev.pbiClientId,
        pbiClientSecret: prev.pbiClientSecret,
        pbiWorkspaceId: cfg.pbiWorkspaceId ?? prev.pbiWorkspaceId,
        pbiDatasetId: cfg.pbiDatasetId ?? prev.pbiDatasetId,
      }))
      setSavedSecretFlags({
        hasEntraClientSecret: Boolean(cfg.hasEntraClientSecret),
        hasPbiClientSecret: Boolean(cfg.hasPbiClientSecret),
      })
      if (cfg.queryTool) {
        setSelectedToolName((current) =>
          current === 'ExecuteQuery' ? cfg.queryTool! : current,
        )
      }
    } catch {
      // Optional config endpoint may not exist yet; keep manual/session form state.
    }
  }, [orgId])

  const loadStatus = useCallback(async () => {
    const currentRequest = ++statusRequestId.current
    setStatusLoading(true)
    setStatusError(null)

    try {
      const data = await request<FabricStatusResponse>(
        `/organizations/${encodeURIComponent(orgId)}/fabric/status?probe=true`,
      )

      if (currentRequest !== statusRequestId.current) {
        return
      }

      setStatus(data)
      if (data.pbiWorkspaceId) {
        setCredentials((prev) => ({
          ...prev,
          pbiWorkspaceId: prev.pbiWorkspaceId || data.pbiWorkspaceId || '',
        }))
      }
      const modelId = data.pbiDatasetId || data.semanticModelId
      if (modelId) {
        setCredentials((prev) => ({
          ...prev,
          pbiDatasetId: prev.pbiDatasetId || modelId,
        }))
      }
    } catch (error) {
      if (currentRequest !== statusRequestId.current) {
        return
      }

      setStatusError(
        formatApiError(
          error,
          'An unexpected error occurred while loading Fabric status.',
        ),
      )
    } finally {
      if (currentRequest === statusRequestId.current) {
        setStatusLoading(false)
      }
    }
  }, [orgId])

  const handleSaveCredentials = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (savingConfig) {
      return
    }

    setSavingConfig(true)
    setConfigFeedback(null)

    try {
      const payload = {
        entraClientId: credentials.entraClientId.trim() || undefined,
        ...(credentials.entraClientSecret.trim()
          ? { entraClientSecret: credentials.entraClientSecret.trim() }
          : {}),
        entraTenantId: credentials.entraTenantId.trim() || undefined,
        pbiTenantId: credentials.pbiTenantId.trim() || undefined,
        pbiClientId: credentials.pbiClientId.trim() || undefined,
        ...(credentials.pbiClientSecret.trim()
          ? { pbiClientSecret: credentials.pbiClientSecret.trim() }
          : {}),
        pbiWorkspaceId: credentials.pbiWorkspaceId.trim() || undefined,
        pbiDatasetId: credentials.pbiDatasetId.trim() || undefined,
      }

      await request<FabricConfigResponse>(
        `/organizations/${encodeURIComponent(orgId)}/fabric/config`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      )

      if (credentials.entraClientSecret.trim()) {
        setSavedSecretFlags((prev) => ({ ...prev, hasEntraClientSecret: true }))
        setCredentials((prev) => ({ ...prev, entraClientSecret: '' }))
      }
      if (credentials.pbiClientSecret.trim()) {
        setSavedSecretFlags((prev) => ({ ...prev, hasPbiClientSecret: true }))
        setCredentials((prev) => ({ ...prev, pbiClientSecret: '' }))
      }

      setConfigFeedback({
        type: 'success',
        message: 'Entra ID and Power BI configuration saved.',
      })
      await loadStatus()
    } catch (error) {
      setConfigFeedback({
        type: 'error',
        message: formatApiError(
          error,
          'Unable to persist configuration to backend.',
        ),
      })
    } finally {
      setSavingConfig(false)
    }
  }

  const syncTools = useCallback(async () => {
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

      setLastRpcResponse(response)

      if (response.error) {
        setToolsError(
          `MCP error (${response.error.code}): ${response.error.message}`,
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
      setToolsError(
        formatApiError(
          error,
          'Failed to list tools from the Fabric Power BI MCP endpoint.',
        ),
      )
    } finally {
      setToolsLoading(false)
    }
  }, [orgId, buildMcpContext])

  // Load connection status and saved credentials once per organization
  useEffect(() => {
    void loadStatus()
    void loadSavedConfig()

    return () => {
      statusRequestId.current += 1
    }
  }, [loadStatus, loadSavedConfig])

  // Only auto-sync tools if the server already has a default token configured
  useEffect(() => {
    if (status?.hasDefaultToken) {
      void syncTools()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.hasDefaultToken])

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
      setToolActionError('Tool name is required.')
      return
    }

    if (name.length > LIMITS.toolName) {
      setToolActionError(
        `Tool name must be at most ${LIMITS.toolName} characters.`,
      )
      return
    }

    if (toolArgumentsText.length > LIMITS.jsonPayload) {
      setToolActionError(
        `Arguments JSON must be at most ${LIMITS.jsonPayload} characters.`,
      )
      return
    }

    const parsedArgs = parseJsonObject(toolArgumentsText, 'Arguments')
    if (!parsedArgs.ok) {
      setToolActionError(parsedArgs.error)
      return
    }

    const effectiveModelId = credentials.pbiDatasetId.trim()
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
          `MCP error (${response.error.code}): ${response.error.message}`,
        )
      }
    } catch (error) {
      setToolActionError(
        formatApiError(error, 'Failed to execute Fabric MCP tool.'),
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
      setRpcActionError('JSON-RPC method is required.')
      return
    }

    if (method.length > LIMITS.method) {
      setRpcActionError(
        `Method must be at most ${LIMITS.method} characters.`,
      )
      return
    }

    if (rpcParamsText.length > LIMITS.jsonPayload) {
      setRpcActionError(
        `Params JSON must be at most ${LIMITS.jsonPayload} characters.`,
      )
      return
    }

    const parsedParams = parseJsonObject(rpcParamsText, 'Params')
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
          `MCP error (${response.error.code}): ${response.error.message}`,
        )
      }
    } catch (error) {
      setRpcActionError(
        formatApiError(error, 'Failed to send JSON-RPC request to Fabric MCP.'),
      )
    } finally {
      setSendingRpc(false)
    }
  }

  const hasAuthContextAvailable =
    Boolean(status?.hasDefaultToken) ||
    Boolean(sanitizeTokenInput(accessTokenOverride)) ||
    hasEnteredCredentials

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-6xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            Microsoft Fabric Power BI MCP
          </h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            Configure Microsoft Entra ID and Power BI credentials, inspect MCP
            tools, execute Power BI queries or metadata tools, and send JSON-RPC
            2.0 calls against your Fabric Power BI MCP endpoint.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={statusLoading}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {statusLoading ? 'Checking...' : 'Refresh status'}
          </button>

          <button
            type="button"
            onClick={() => void syncTools()}
            disabled={toolsLoading || !hasAuthContextAvailable}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {toolsLoading ? 'Loading tools...' : 'Sync MCP tools'}
          </button>
        </div>
      </header>

      {/* Connection status summary */}
      <section
        aria-label="Fabric connection status"
        className="mb-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        {statusLoading && !status && (
          <p className="text-sm text-neutral-500">
            Loading Fabric connection status...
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
                MCP Endpoint
              </dt>
              <dd className="mt-1 break-all font-mono text-sm">
                {status.endpoint}
              </dd>
              {(status.queryTool || status.schemaTool) && (
                <dd className="mt-1 font-mono text-xs text-neutral-500">
                  Query: {status.queryTool ?? 'ExecuteQuery'} · Schema:{' '}
                  {status.schemaTool ?? 'GetSemanticModelSchema'}
                </dd>
              )}
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                Auth &amp; Config Source
              </dt>
              <dd className="mt-1 text-sm font-medium">
                {status.hasDefaultToken
                  ? `Ready (${
                      status.hasServicePrincipal
                        ? 'OAuth2 Service Principal'
                        : 'Static Token'
                    } · ${status.configSource ?? 'environment'})`
                  : hasEnteredCredentials
                    ? 'Ready (Form Credentials)'
                    : 'Not configured (Enter credentials below)'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                Organization Semantic Models
              </dt>
              <dd className="mt-1 text-sm font-medium">
                {status.semanticModelCount}
                {status.pbiWorkspaceId ? ` · WS: ${status.pbiWorkspaceId}` : ''}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Microsoft Entra ID (Login) & Power BI Credentials */}
      <section
        aria-label="Microsoft Entra ID and Power BI configuration"
        className="mb-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">
              Entra ID &amp; Power BI Credentials
            </h2>
            <p className="text-xs text-neutral-500">
              Provide Entra ID login and Power BI service principal / workspace
              / semantic model values.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setCredentials(EMPTY_CREDENTIALS)
              setConfigFeedback(null)
            }}
            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            Clear fields
          </button>
        </div>

        <form onSubmit={handleSaveCredentials} className="space-y-5">
          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Microsoft Entra ID (Login)
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  ENTRA_CLIENT_ID
                </span>
                <input
                  value={credentials.entraClientId}
                  onChange={(e) =>
                    updateCredentialField('entraClientId', e.target.value)
                  }
                  maxLength={LIMITS.clientId}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  ENTRA_CLIENT_SECRET
                </span>
                <input
                  type="password"
                  value={credentials.entraClientSecret}
                  onChange={(e) =>
                    updateCredentialField('entraClientSecret', e.target.value)
                  }
                  maxLength={LIMITS.clientSecret}
                  autoComplete="off"
                  placeholder={
                    savedSecretFlags.hasEntraClientSecret
                      ? 'Saved (enter new value to replace)'
                      : 'Enter Entra client secret'
                  }
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  ENTRA_TENANT_ID
                </span>
                <input
                  value={credentials.entraTenantId}
                  onChange={(e) =>
                    updateCredentialField('entraTenantId', e.target.value)
                  }
                  maxLength={LIMITS.tenantId}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={`${fieldClass} font-mono`}
                />
              </label>
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Power BI
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  PBI_TENANT_ID
                </span>
                <input
                  value={credentials.pbiTenantId}
                  onChange={(e) =>
                    updateCredentialField('pbiTenantId', e.target.value)
                  }
                  maxLength={LIMITS.tenantId}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  PBI_CLIENT_ID
                </span>
                <input
                  value={credentials.pbiClientId}
                  onChange={(e) =>
                    updateCredentialField('pbiClientId', e.target.value)
                  }
                  maxLength={LIMITS.clientId}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  PBI_CLIENT_SECRET
                </span>
                <input
                  type="password"
                  value={credentials.pbiClientSecret}
                  onChange={(e) =>
                    updateCredentialField('pbiClientSecret', e.target.value)
                  }
                  maxLength={LIMITS.clientSecret}
                  autoComplete="off"
                  placeholder={
                    savedSecretFlags.hasPbiClientSecret
                      ? 'Saved (enter new value to replace)'
                      : 'Enter Power BI client secret'
                  }
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  PBI_WORKSPACE_ID
                </span>
                <input
                  value={credentials.pbiWorkspaceId}
                  onChange={(e) =>
                    updateCredentialField('pbiWorkspaceId', e.target.value)
                  }
                  maxLength={LIMITS.workspaceId}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-mono text-xs font-medium">
                  PBI_DATASET_ID
                </span>
                <input
                  value={credentials.pbiDatasetId}
                  onChange={(e) =>
                    updateCredentialField('pbiDatasetId', e.target.value)
                  }
                  maxLength={LIMITS.datasetId}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={`${fieldClass} font-mono`}
                />
              </label>
            </div>
          </div>

          {configFeedback && (
            <p
              role={configFeedback.type === 'error' ? 'alert' : 'status'}
              className={`text-sm ${
                configFeedback.type === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {configFeedback.message}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {savingConfig ? 'Saving...' : 'Save Credentials'}
            </button>
          </div>
        </form>
      </section>

      {/* Optional workspace, TMDL version & bearer token override controls */}
      <section
        aria-label="Fabric session overrides"
        className="mb-6 grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-4 md:grid-cols-3 dark:border-neutral-800"
      >
        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            Fabric Workspace ID Override (optional)
          </span>
          <input
            value={workspaceId}
            onChange={(event) => setWorkspaceId(event.target.value)}
            maxLength={LIMITS.workspaceId}
            placeholder={
              credentials.pbiWorkspaceId ||
              status?.pbiWorkspaceId ||
              'e.g. 00000000-0000-0000-0000-000000000000'
            }
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            TMDL Version (optional)
          </span>
          <input
            value={tmdlVersion}
            onChange={(event) => setTmdlVersion(event.target.value)}
            maxLength={LIMITS.tmdlVersion}
            placeholder="e.g. original or enriched"
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            Direct Bearer Access Token (optional override)
          </span>
          <input
            type="password"
            value={accessTokenOverride}
            onChange={(event) => setAccessTokenOverride(event.target.value)}
            placeholder="Paste Microsoft Entra ID bearer token (without 'Bearer ')"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
      </section>

      {/* Mode tabs */}
      <div
        role="tablist"
        aria-label="Fabric MCP modes"
        className="mb-4 flex gap-2"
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
          MCP Tools &amp; Execution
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
          Raw JSON-RPC 2.0
        </button>
      </div>

      {activeTab === 'tools' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Available tools list */}
          <section
            aria-label="Available MCP tools"
            className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">
                Available Tools ({filteredTools.length})
              </h2>
            </div>

            <input
              type="search"
              value={toolFilter}
              onChange={(event) => setToolFilter(event.target.value)}
              placeholder="Filter tools by name or description..."
              aria-label="Filter MCP tools"
              className={`mb-3 ${fieldClass}`}
            />

            {toolsLoading && (
              <p className="py-6 text-center text-sm text-neutral-500">
                Fetching tools from Fabric MCP...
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
                {hasAuthContextAvailable
                  ? 'No MCP tools loaded yet. Click "Sync MCP tools" or enter a tool name directly on the right.'
                  : 'Enter Entra ID / Power BI credentials or a bearer token above and click "Sync MCP tools".'}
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
            aria-label="Execute MCP tool"
            className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
          >
            <h2 className="mb-4 text-base font-semibold">Execute Tool</h2>

            <form onSubmit={handleCallTool} className="space-y-4">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Tool Name</span>
                <input
                  value={selectedToolName}
                  onChange={(event) => setSelectedToolName(event.target.value)}
                  maxLength={LIMITS.toolName}
                  placeholder="e.g. ExecuteQuery or GetSemanticModelSchema"
                  required
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  Arguments (JSON object)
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
                  {executingTool ? 'Executing...' : 'Run tool'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {activeTab === 'rpc' && (
        <section
          aria-label="Raw JSON-RPC request"
          className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
        >
          <h2 className="mb-4 text-base font-semibold">
            JSON-RPC 2.0 Request
          </h2>

          <form onSubmit={handleSendRpc} className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Method</span>
              <input
                value={rpcMethod}
                onChange={(event) => setRpcMethod(event.target.value)}
                maxLength={LIMITS.method}
                placeholder="e.g. initialize, tools/list, tools/call"
                required
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                Params (JSON object)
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
                {sendingRpc ? 'Sending...' : 'Send JSON-RPC'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Last JSON-RPC response viewer */}
      <section
        aria-label="MCP response output"
        className="mt-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Latest MCP Response</h2>

          {lastRpcResponse && (
            <button
              type="button"
              onClick={() => setLastRpcResponse(null)}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              Clear
            </button>
          )}
        </div>

        {lastRpcResponse ? (
          <pre className="max-h-96 overflow-auto rounded-md bg-neutral-950 p-4 font-mono text-xs text-neutral-100">
            {formatJson(lastRpcResponse)}
          </pre>
        ) : (
          <p className="text-sm text-neutral-500">
            No MCP response received yet.
          </p>
        )}
      </section>
    </main>
  )
}