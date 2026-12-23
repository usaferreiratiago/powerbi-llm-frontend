// src/routes/orgs.$orgId.ai.tsx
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

export const Route = createFileRoute('/orgs/$orgId/ai')({
  component: AiSettingsRouteComponent,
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
  model: 160,
  apiKey: 500,
  baseUrl: 512,
  systemPrompt: 8000,
  prompt: 32000,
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

type AiModelOption = {
  id: string
  label: string
  recommended?: boolean
}

type ProviderCatalogItem = {
  provider: AiProvider
  name: string
  defaultModel: string
  defaultBaseUrl?: string
  models: AiModelOption[]
}

type AiProviderConfig = {
  id: string | null
  organizationId: string
  provider: AiProvider
  providerName: string
  model: string
  availableModels: AiModelOption[]
  hasApiKey: boolean
  hasSavedApiKey: boolean
  maskedApiKey: string | null
  usingEnvFallback?: boolean
  baseUrl?: string | null
  systemPrompt: string | null
  temperature: number
  maxTokens: number
  isActive: boolean
  createdAt: string | null
  updatedAt: string | null
}

type GenerateAiResponse = {
  organizationId?: string
  provider: AiProvider
  model: string
  output: string
}

type MemberRecord = {
  id?: string
  userId?: string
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

type ConfigFormState = {
  model: string
  apiKey: string
  baseUrl: string
  systemPrompt: string
  temperature: string
  maxTokens: string
  isActive: boolean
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

const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite'

const FALLBACK_CATALOG: Record<AiProvider, ProviderCatalogItem> = {
  CLAUDE: {
    provider: 'CLAUDE',
    name: 'Claude (Anthropic)',
    defaultModel: 'claude-sonnet-4-5',
    defaultBaseUrl: 'https://api.anthropic.com/v1/messages',
    models: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', recommended: true },
      { id: 'claude-opus-4-5', label: 'Claude Opus 4.5' },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
    ],
  },
  GEMINI: {
    provider: 'GEMINI',
    name: 'Gemini (Google)',
    defaultModel: GEMINI_DEFAULT_MODEL,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: [
      {
        id: GEMINI_DEFAULT_MODEL,
        label: 'Gemini 3.5 Flash-Lite',
        recommended: true,
      },
      { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
      { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' },
    ],
  },
  OPENAI: {
    provider: 'OPENAI',
    name: 'OpenAI',
    defaultModel: 'gpt-4.1',
    defaultBaseUrl: 'https://api.openai.com/v1/chat/completions',
    models: [
      { id: 'gpt-4.1', label: 'GPT-4.1', recommended: true },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
      { id: 'o3-mini', label: 'o3-mini' },
    ],
  },
  DEEPSEEK: {
    provider: 'DEEPSEEK',
    name: 'DeepSeek',
    defaultModel: 'deepseek-chat',
    defaultBaseUrl: 'https://api.deepseek.com/chat/completions',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat (V3)', recommended: true },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)' },
    ],
  },
}

const PROVIDER_ORDER: AiProvider[] = ['CLAUDE', 'GEMINI', 'OPENAI', 'DEEPSEEK']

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

function normalizeGeminiModel(rawModel: string): string {
  const trimmed = rawModel.trim().replace(/^models\//i, '')
  if (!trimmed || trimmed.toLowerCase() === 'gemini-2.5-flash') {
    return GEMINI_DEFAULT_MODEL
  }
  return trimmed
}

function normalizeProviderModels(
  provider: AiProvider,
  models: AiModelOption[] | undefined,
): AiModelOption[] {
  const fallback = FALLBACK_CATALOG[provider].models
  if (!Array.isArray(models) || models.length === 0) {
    return fallback
  }
  if (provider !== 'GEMINI') {
    return models
  }

  const normalized = models.map((item) => {
    const id = normalizeGeminiModel(item.id)
    const label =
      item.id === 'gemini-2.5-flash' || id === GEMINI_DEFAULT_MODEL
        ? 'Gemini 3.5 Flash-Lite'
        : item.label
    return { ...item, id, label }
  })

  const deduped = new Map<string, AiModelOption>()
  for (const item of normalized) {
    if (!deduped.has(item.id)) {
      deduped.set(item.id, item)
    }
  }
  return Array.from(deduped.values())
}

function buildDefaultConfig(
  orgId: string,
  provider: AiProvider,
  catalogItem?: ProviderCatalogItem,
): AiProviderConfig {
  const fallback = catalogItem ?? FALLBACK_CATALOG[provider]
  const availableModels = normalizeProviderModels(provider, fallback.models)
  const defaultModel =
    provider === 'GEMINI'
      ? normalizeGeminiModel(fallback.defaultModel)
      : fallback.defaultModel

  return {
    id: null,
    organizationId: orgId,
    provider,
    providerName: fallback.name,
    model: defaultModel,
    availableModels,
    hasApiKey: false,
    hasSavedApiKey: false,
    maskedApiKey: null,
    baseUrl: null,
    systemPrompt: null,
    temperature: 0.2,
    maxTokens: 2048,
    isActive: false,
    createdAt: null,
    updatedAt: null,
  }
}

function configToForm(cfg: AiProviderConfig): ConfigFormState {
  const model =
    cfg.provider === 'GEMINI' ? normalizeGeminiModel(cfg.model) : cfg.model

  return {
    model,
    apiKey: '',
    baseUrl: cfg.baseUrl ?? '',
    systemPrompt: cfg.systemPrompt ?? '',
    temperature: String(cfg.temperature ?? 0.2),
    maxTokens: String(cfg.maxTokens ?? 2048),
    isActive: cfg.isActive,
  }
}

/* -------------------------------------------------------------------------- */
/* AI Settings Page                                                           */
/* -------------------------------------------------------------------------- */

function AiSettingsRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <AiSettingsPage />
    </LanguageCookieProvider>
  )
}

function AiSettingsPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [configs, setConfigs] = useState<AiProviderConfig[]>([])
  const [selectedProvider, setSelectedProvider] = useState<AiProvider>('CLAUDE')
  const [customModelMode, setCustomModelMode] = useState(false)
  const [form, setForm] = useState<ConfigFormState>({
    model: FALLBACK_CATALOG.CLAUDE.defaultModel,
    apiKey: '',
    baseUrl: '',
    systemPrompt: '',
    temperature: '0.2',
    maxTokens: '2048',
    isActive: true,
  })

  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  // Prompt playground state
  const [prompt, setPrompt] = useState('')
  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState<string | null>(null)
  const [genResult, setGenResult] = useState<GenerateAiResponse | null>(null)

  const requestId = useRef(0)
  const hasInitializedSelection = useRef(false)
  const selectedProviderRef = useRef<AiProvider>(selectedProvider)
  selectedProviderRef.current = selectedProvider

  const canManage =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN
  const canGenerate =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.EDITOR

  const syncFormForProvider = useCallback(
    (provider: AiProvider, list: AiProviderConfig[]) => {
      const found =
        list.find((item) => item.provider === provider) ??
        buildDefaultConfig(orgId, provider)
      const knownIds = new Set(found.availableModels.map((m) => m.id))
      const normalizedModel =
        provider === 'GEMINI'
          ? normalizeGeminiModel(found.model)
          : found.model
      selectedProviderRef.current = provider
      setSelectedProvider(provider)
      setCustomModelMode(!knownIds.has(normalizedModel))
      setForm(configToForm({ ...found, model: normalizedModel }))
      setFormError(null)
    },
    [orgId],
  )

  const loadAiState = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)
    setGenResult(null)
    setGenError(null)

    try {
      const [providersOutcome, configsOutcome, membersOutcome, meOutcome] =
        await Promise.allSettled([
          request<ProviderCatalogItem[]>(
            `/organizations/${encodeURIComponent(orgId)}/ai/providers`,
          ),
          request<AiProviderConfig[]>(
            `/organizations/${encodeURIComponent(orgId)}/ai/configs`,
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

      if (configsOutcome.status === 'rejected') {
        throw configsOutcome.reason
      }

      const catalogMap = new Map<AiProvider, ProviderCatalogItem>()
      for (const p of PROVIDER_ORDER) {
        catalogMap.set(p, FALLBACK_CATALOG[p])
      }
      if (
        providersOutcome.status === 'fulfilled' &&
        Array.isArray(providersOutcome.value)
      ) {
        for (const item of providersOutcome.value) {
          catalogMap.set(item.provider, {
            ...item,
            defaultModel:
              item.provider === 'GEMINI'
                ? normalizeGeminiModel(item.defaultModel)
                : item.defaultModel,
            models: normalizeProviderModels(item.provider, item.models),
          })
        }
      }

      const serverConfigs = Array.isArray(configsOutcome.value)
        ? configsOutcome.value
        : []
      const byProvider = new Map(serverConfigs.map((c) => [c.provider, c]))

      const merged = PROVIDER_ORDER.map((provider) => {
        const cat = catalogMap.get(provider)
        const existing = byProvider.get(provider)
        if (existing) {
          const normalizedModel =
            provider === 'GEMINI'
              ? normalizeGeminiModel(existing.model)
              : existing.model
          return {
            ...existing,
            model: normalizedModel,
            organizationId: existing.organizationId || orgId,
            providerName: existing.providerName || cat?.name || provider,
            availableModels: normalizeProviderModels(
              provider,
              existing.availableModels?.length > 0
                ? existing.availableModels
                : cat?.models,
            ),
          }
        }
        return buildDefaultConfig(orgId, provider, cat)
      })

      setConfigs(merged)

      const active = merged.find((c) => c.isActive)
      const targetProvider = !hasInitializedSelection.current
        ? (active?.provider ?? selectedProviderRef.current)
        : selectedProviderRef.current
      hasInitializedSelection.current = true
      syncFormForProvider(targetProvider, merged)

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
              'You do not have permission to view AI settings for this organization.',
            ),
          )
        } else if (error.status === 404) {
          setLoadError(t('Organization was not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(
          t('An unexpected error occurred while loading AI settings.'),
        )
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, syncFormForProvider, t])

  useEffect(() => {
    hasInitializedSelection.current = false
    void loadAiState()
    return () => {
      requestId.current += 1
    }
  }, [orgId, loadAiState])

  useEffect(() => {
    if (!toastMessage) {
      return
    }
    const timeout = window.setTimeout(() => {
      setToastMessage(null)
    }, 3500)
    return () => {
      window.clearTimeout(timeout)
    }
  }, [toastMessage])

  const activeConfig = useMemo(
    () => configs.find((c) => c.provider === selectedProvider),
    [configs, selectedProvider],
  )

  const currentActiveProvider = useMemo(
    () => configs.find((c) => c.isActive) ?? null,
    [configs],
  )

  const availableModels = useMemo(
    () =>
      activeConfig?.availableModels?.length
        ? normalizeProviderModels(selectedProvider, activeConfig.availableModels)
        : FALLBACK_CATALOG[selectedProvider].models,
    [activeConfig, selectedProvider],
  )

  const handleSaveConfig = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || !canManage) {
      return
    }

    const rawModel = form.model.trim()
    const trimmedModel =
      selectedProvider === 'GEMINI'
        ? normalizeGeminiModel(rawModel)
        : rawModel
    const trimmedKey = form.apiKey.trim()
    const trimmedBaseUrl = form.baseUrl.trim()
    const trimmedSystemPrompt = form.systemPrompt.trim()
    const parsedTemp = Number(form.temperature)
    const parsedMaxTokens = Number(form.maxTokens)

    if (!trimmedModel) {
      setFormError(t('Please select or enter a model.'))
      return
    }
    if (trimmedModel.length > LIMITS.model) {
      setFormError(
        t('Model name must be at most {{max}} characters.', {
          max: LIMITS.model,
        }),
      )
      return
    }
    if (trimmedKey.length > LIMITS.apiKey) {
      setFormError(
        t('API key must be at most {{max}} characters.', {
          max: LIMITS.apiKey,
        }),
      )
      return
    }
    if (trimmedBaseUrl.length > LIMITS.baseUrl) {
      setFormError(
        t('Base URL must be at most {{max}} characters.', {
          max: LIMITS.baseUrl,
        }),
      )
      return
    }
    if (trimmedSystemPrompt.length > LIMITS.systemPrompt) {
      setFormError(
        t('System prompt must be at most {{max}} characters.', {
          max: LIMITS.systemPrompt,
        }),
      )
      return
    }
    if (Number.isNaN(parsedTemp) || parsedTemp < 0 || parsedTemp > 2) {
      setFormError(t('Temperature must be a number between 0 and 2.'))
      return
    }
    if (
      !Number.isInteger(parsedMaxTokens) ||
      parsedMaxTokens < 1 ||
      parsedMaxTokens > 128000
    ) {
      setFormError(
        t('Max tokens must be an integer between 1 and 128000.'),
      )
      return
    }

    setSaving(true)
    setFormError(null)

    try {
      const saved = await request<AiProviderConfig>(
        `/organizations/${encodeURIComponent(orgId)}/ai/config`,
        {
          method: 'PUT',
          body: JSON.stringify({
            provider: selectedProvider,
            model: trimmedModel,
            ...(trimmedKey ? { apiKey: trimmedKey } : {}),
            baseUrl: trimmedBaseUrl || null,
            systemPrompt: trimmedSystemPrompt || null,
            temperature: parsedTemp,
            maxTokens: parsedMaxTokens,
            isActive: form.isActive,
          }),
        },
      )

      const normalizedSaved: AiProviderConfig = {
        ...saved,
        model:
          saved.provider === 'GEMINI'
            ? normalizeGeminiModel(saved.model)
            : saved.model,
        organizationId: saved.organizationId || orgId,
      }

      const updatedList = configs.map((item) => {
        if (item.provider === normalizedSaved.provider) {
          return normalizedSaved
        }
        if (normalizedSaved.isActive) {
          return { ...item, isActive: false }
        }
        return item
      })

      setConfigs(updatedList)
      setForm(configToForm(normalizedSaved))
      setToastMessage(
        t('{{provider}} configuration saved.', {
          provider: normalizedSaved.providerName,
        }),
      )
    } catch (error) {
      if (isApiError(error)) {
        if (error.status === 401) {
          setFormError(
            t(
              'Authentication failed. Missing or expired access token. Please sign in again.',
            ),
          )
        } else if (error.status === 403) {
          setFormError(
            t(
              'Administrator access is required to save AI provider settings.',
            ),
          )
        } else {
          setFormError(error.message)
        }
      } else {
        setFormError(
          t('An unexpected error occurred while saving AI configuration.'),
        )
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteConfig = async () => {
    if (deleting || !canManage || !activeConfig?.id) {
      return
    }

    setDeleting(true)
    setFormError(null)

    try {
      await request<void>(
        `/organizations/${encodeURIComponent(orgId)}/ai/configs/${encodeURIComponent(selectedProvider)}`,
        { method: 'DELETE' },
      )
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      const resetItem = buildDefaultConfig(orgId, selectedProvider)
      const updatedList = configs.map((item) =>
        item.provider === selectedProvider ? resetItem : item,
      )
      setConfigs(updatedList)
      syncFormForProvider(selectedProvider, updatedList)
      setToastMessage(
        t('{{provider}} configuration removed.', {
          provider: resetItem.providerName,
        }),
      )
    } catch (error) {
      if (isApiError(error)) {
        setFormError(error.message)
      } else {
        setFormError(t('Unable to remove AI provider configuration.'))
      }
    } finally {
      setDeleting(false)
    }
  }

  const handleGenerate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (generating || !canGenerate) {
      return
    }

    const trimmedPrompt = prompt.trim()
    if (!trimmedPrompt) {
      setGenError(t('Please enter a prompt to test.'))
      return
    }
    if (trimmedPrompt.length > LIMITS.prompt) {
      setGenError(
        t('Prompt must be at most {{max}} characters.', {
          max: LIMITS.prompt,
        }),
      )
      return
    }

    setGenerating(true)
    setGenError(null)
    setGenResult(null)

    try {
      const trimmedBaseUrl = form.baseUrl.trim()
      const rawModel = form.model.trim()
      const resolvedModel = rawModel
        ? selectedProvider === 'GEMINI'
          ? normalizeGeminiModel(rawModel)
          : rawModel
        : undefined

      const response = await request<GenerateAiResponse>(
        `/organizations/${encodeURIComponent(orgId)}/ai/generate`,
        {
          method: 'POST',
          body: JSON.stringify({
            provider: selectedProvider,
            model: resolvedModel,
            ...(trimmedBaseUrl ? { baseUrl: trimmedBaseUrl } : {}),
            prompt: trimmedPrompt,
          }),
        },
      )

      setGenResult({
        ...response,
        model:
          response.provider === 'GEMINI'
            ? normalizeGeminiModel(response.model)
            : response.model,
        organizationId: response.organizationId || orgId,
      })
    } catch (error) {
      if (isApiError(error)) {
        setGenError(error.message)
      } else {
        setGenError(
          t('An unexpected error occurred during AI generation.'),
        )
      }
    } finally {
      setGenerating(false)
    }
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">
              {t('AI Providers & Models')}
            </h1>
            <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
              {t('Org')}: {orgId}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Configure Claude, Gemini, OpenAI, and DeepSeek models and organization-scoped encrypted API keys without editing .env.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {currentActiveProvider && (
            <div className="rounded-md border border-neutral-200 px-3 py-1.5 text-xs dark:border-neutral-800">
              {t('Active')}:{' '}
              <span className="font-semibold">
                {currentActiveProvider.providerName}
              </span>{' '}
              <span className="font-mono text-neutral-500">
                ({currentActiveProvider.model})
              </span>
            </div>
          )}
        </div>
      </header>

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading AI provider configurations...')}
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
            onClick={() => void loadAiState()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading && !loadError && (
        <div className="space-y-6">
          <section
            aria-label={t('Select AI provider')}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            {configs.map((cfg) => {
              const isSelected = cfg.provider === selectedProvider
              return (
                <button
                  key={cfg.provider}
                  type="button"
                  onClick={() => syncFormForProvider(cfg.provider, configs)}
                  className={`flex flex-col justify-between rounded-lg border p-4 text-left transition ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-neutral-200 hover:border-neutral-300 dark:border-neutral-800 dark:hover:border-neutral-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">
                        {cfg.providerName}
                      </span>
                      {cfg.isActive && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          {t('Active')}
                        </span>
                      )}
                    </div>

                    <p className="mt-1 truncate font-mono text-xs text-neutral-600 dark:text-neutral-400">
                      {cfg.model}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span
                      className={
                        cfg.hasSavedApiKey
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : cfg.hasApiKey
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-neutral-500'
                      }
                    >
                      {cfg.hasSavedApiKey
                        ? t('Key saved ({{masked}})', {
                            masked: cfg.maskedApiKey ?? '••••',
                          })
                        : cfg.hasApiKey
                          ? t('Using .env fallback')
                          : t('No API key saved')}
                    </span>
                  </div>
                </button>
              )
            })}
          </section>

          {!canManage && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t(
                'Administrator or owner access is required to modify AI provider models and API keys for this organization.',
              )}
            </div>
          )}

          <form
            onSubmit={handleSaveConfig}
            className="space-y-5 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-neutral-800">
              <div>
                <h2 className="text-base font-semibold">
                  {t('{{provider}} Configuration', {
                    provider: activeConfig?.providerName ?? selectedProvider,
                  })}
                </h2>
                <p className="text-xs text-neutral-500">
                  {t(
                    'API keys are encrypted at rest per organization. Leave API key blank to keep the existing saved key.',
                  )}
                </p>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  disabled={!canManage || saving}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      isActive: event.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-neutral-300"
                />
                <span>{t('Set as active organization default')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">{t('Provider')}</span>
                <select
                  value={selectedProvider}
                  disabled={saving || generating}
                  onChange={(event) =>
                    syncFormForProvider(
                      event.target.value as AiProvider,
                      configs,
                    )
                  }
                  className={fieldClass}
                >
                  {PROVIDER_ORDER.map((provider) => (
                    <option key={provider} value={provider}>
                      {FALLBACK_CATALOG[provider].name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="ai-model-select"
                    className="text-sm font-medium"
                  >
                    {t('Model *')}
                  </label>
                  <button
                    type="button"
                    disabled={!canManage || saving}
                    onClick={() => {
                      const nextCustom = !customModelMode
                      setCustomModelMode(nextCustom)
                      if (!nextCustom && availableModels[0]) {
                        setForm((prev) => ({
                          ...prev,
                          model: availableModels[0].id,
                        }))
                      }
                    }}
                    className="text-xs text-blue-600 hover:underline disabled:opacity-50 dark:text-blue-400"
                  >
                    {customModelMode
                      ? t('Choose from preset models')
                      : t('Enter custom model ID')}
                  </button>
                </div>

                {customModelMode ? (
                  <input
                    id="ai-model-select"
                    value={form.model}
                    maxLength={LIMITS.model}
                    disabled={!canManage || saving}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, model: event.target.value }))
                    }
                    placeholder={t(
                      'e.g. claude-sonnet-4-5, gemini-3.5-flash-lite, gpt-4.1',
                    )}
                    className={fieldClass}
                  />
                ) : (
                  <select
                    id="ai-model-select"
                    value={form.model}
                    disabled={!canManage || saving}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, model: event.target.value }))
                    }
                    className={fieldClass}
                  >
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.id})
                        {m.recommended ? ` — ${t('Recommended')}` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 flex items-center justify-between font-medium">
                  <span>{t('API Key')}</span>
                  {activeConfig?.hasSavedApiKey && (
                    <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                      {t('Saved')}: {activeConfig.maskedApiKey ?? '••••'}
                    </span>
                  )}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={form.apiKey}
                  maxLength={LIMITS.apiKey}
                  disabled={!canManage || saving}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, apiKey: event.target.value }))
                  }
                  placeholder={
                    activeConfig?.hasSavedApiKey
                      ? t('Enter a new key to replace saved key')
                      : t('Paste {{provider}} API key', {
                          provider:
                            activeConfig?.providerName ?? selectedProvider,
                        })
                  }
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('Custom Endpoint / Base URL (Optional)')}
                </span>
                <input
                  type="url"
                  value={form.baseUrl}
                  maxLength={LIMITS.baseUrl}
                  disabled={!canManage || saving}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, baseUrl: event.target.value }))
                  }
                  placeholder={
                    FALLBACK_CATALOG[selectedProvider].defaultBaseUrl ||
                    t('Optional endpoint URL override')
                  }
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Temperature (0 – 2)')}
                </span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  value={form.temperature}
                  disabled={!canManage || saving}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      temperature: event.target.value,
                    }))
                  }
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">{t('Max Tokens')}</span>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="128000"
                  value={form.maxTokens}
                  disabled={!canManage || saving}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      maxTokens: event.target.value,
                    }))
                  }
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('Default System Prompt (Optional)')}
                </span>
                <textarea
                  rows={3}
                  value={form.systemPrompt}
                  maxLength={LIMITS.systemPrompt}
                  disabled={!canManage || saving}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      systemPrompt: event.target.value,
                    }))
                  }
                  placeholder={t(
                    'Optional instructions applied to requests for this provider.',
                  )}
                  className={fieldClass}
                />
              </label>
            </div>

            {formError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {formError}
              </p>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div>
                  {activeConfig?.id && (
                    <button
                      type="button"
                      disabled={saving || deleting}
                      onClick={() => void handleDeleteConfig()}
                      className="rounded-md border border-red-300 px-3.5 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                    >
                      {deleting
                        ? t('Removing...')
                        : t('Remove configuration')}
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={saving || deleting}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {saving ? t('Saving...') : t('Save AI configuration')}
                </button>
              </div>
            )}
          </form>

          <form
            onSubmit={handleGenerate}
            className="space-y-4 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
          >
            <div>
              <h2 className="text-base font-semibold">
                {t('Test Prompt Generation')}
              </h2>
              <p className="text-xs text-neutral-500">
                {t(
                  'Sends a test prompt for organization {{orgId}} using {{provider}} and model {{model}}.',
                  {
                    orgId,
                    provider: activeConfig?.providerName ?? selectedProvider,
                    model: form.model.trim() || activeConfig?.model || '',
                  },
                )}
              </p>
            </div>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">{t('Prompt')}</span>
              <textarea
                rows={3}
                value={prompt}
                maxLength={LIMITS.prompt}
                disabled={!canGenerate || generating}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={t(
                  'Ask a question or test DAX / SQL / semantic model generation...',
                )}
                className={fieldClass}
              />
            </label>

            {genError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {genError}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!canGenerate || generating}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {generating ? t('Generating...') : t('Run test prompt')}
              </button>
            </div>

            {genResult && (
              <div className="rounded-md border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/60">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                  <span>
                    {t('Response from {{provider}} ({{model}})', {
                      provider: genResult.provider,
                      model: genResult.model,
                    })}
                  </span>
                  {genResult.organizationId && (
                    <span className="font-mono">
                      {t('Org')}: {genResult.organizationId}
                    </span>
                  )}
                </div>
                <pre className="whitespace-pre-wrap wrap-break-word font-sans text-sm">
                  {genResult.output}
                </pre>
              </div>
            )}
          </form>
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-6 right-6 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
        >
          {toastMessage}
        </div>
      )}
    </main>
  )
}

