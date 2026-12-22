// src/routes/orgs.$orgId.chat.tsx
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

export const Route = createFileRoute('/orgs/$orgId/chat')({
  component: ChatRouteComponent,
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
  question: 4000,
  sessionTitle: 200,
  semanticModelId: 120,
  model: 120,
  method: 120,
  toolName: 120,
  workspaceId: 120,
  jsonPayload: 20000,
} as const

const CHAT_PROVIDERS = ['auto', 'gemini', 'claude', 'openai'] as const
type ChatProvider = (typeof CHAT_PROVIDERS)[number]

const STARTER_QUESTIONS = [
  'Which measures are defined across my TMDL files and what are their DAX expressions?',
  'Which tables or columns are missing business descriptions or synonyms?',
  'Explain the relationships and key columns used in the semantic model.',
  'How do the glossary terms map to the measures in my TMDL documents?',
] as const

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options })

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type TmdlDocumentSummary = {
  id: string
  name: string
  tableName: string | null
  status: 'RAW' | 'ENRICHED' | string
  updatedAt: string
}

type TmdlSourceReference = {
  documentId: string
  documentName: string
  tableName: string | null
  status: string
  relevanceScore: number
  matchedObjects: string[]
}

type ChatSessionSummary = {
  id: string
  organizationId: string
  userId: string | null
  semanticModelId: string | null
  title: string
  isPinned: boolean
  messageCount: number
  createdAt: string
  updatedAt: string
}

type StoredChatMessageView = {
  id: string
  sessionId: string
  organizationId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  providerUsed: string | null
  modelUsed: string | null
  sources: TmdlSourceReference[]
  createdAt: string
}

type ChatSessionDetail = ChatSessionSummary & {
  messages: StoredChatMessageView[]
}

type TmdlChatResponse = {
  sessionId: string | null
  userMessageId: string | null
  assistantMessageId: string | null
  organizationId: string
  question: string
  providerUsed: 'gemini' | 'claude' | 'openai' | 'local-context'
  modelUsed: string
  answer: string
  sources: TmdlSourceReference[]
  generatedAtUtc: string
}

type ConversationTurn = {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestampUtc: string
  providerUsed?: string | null
  modelUsed?: string | null
  sources?: TmdlSourceReference[]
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

function formatRelativeDate(isoDate: string): string {
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return ''
  }
  return parsed.toLocaleString(i18n.resolvedLanguage || undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/* -------------------------------------------------------------------------- */
/* Chat Page                                                                  */
/* -------------------------------------------------------------------------- */

function ChatRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <ChatPage />
    </LanguageCookieProvider>
  )
}

function ChatPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  // AI & TMDL context configuration
  const [provider, setProvider] = useState<ChatProvider>('auto')
  const [modelOverride, setModelOverride] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'RAW' | 'ENRICHED'>(
    'all',
  )
  const [semanticModelId, setSemanticModelId] = useState('')
  const [maxContextDocs, setMaxContextDocs] = useState(8)
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([])

  // Available TMDL documents
  const [documents, setDocuments] = useState<TmdlDocumentSummary[]>([])
  const [loadingDocs, setLoadingDocs] = useState(true)

  // Stored conversation history (sessions)
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([])
  const [loadingSessions, setLoadingSessions] = useState(true)
  const [onlyMySessions, setOnlyMySessions] = useState(false)
  const [sessionSearch, setSessionSearch] = useState('')
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [loadingTranscript, setLoadingTranscript] = useState(false)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [mutatingSessionId, setMutatingSessionId] = useState<string | null>(
    null,
  )

  // Chat state
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<ConversationTurn[]>([])
  const [sending, setSending] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [statusToast, setStatusToast] = useState<string | null>(null)

  const docsRequestId = useRef(0)
  const sessionsRequestId = useRef(0)
  const sessionDetailRequestId = useRef(0)
  const transcriptEndRef = useRef<HTMLDivElement | null>(null)

  const fetchDocuments = useCallback(async () => {
    const currentRequest = ++docsRequestId.current
    setLoadingDocs(true)

    try {
      const data = await request<
        TmdlDocumentSummary[] | { items?: TmdlDocumentSummary[] }
      >(`/organizations/${encodeURIComponent(orgId)}/tmdl`)

      if (currentRequest !== docsRequestId.current) {
        return
      }
      const list = Array.isArray(data) ? data : (data?.items ?? [])
      setDocuments(list)
    } catch {
      if (currentRequest !== docsRequestId.current) {
        return
      }
      setDocuments([])
    } finally {
      if (currentRequest === docsRequestId.current) {
        setLoadingDocs(false)
      }
    }
  }, [orgId])

  const fetchSessions = useCallback(async () => {
    const currentRequest = ++sessionsRequestId.current
    setLoadingSessions(true)

    try {
      const params = new URLSearchParams()
      if (onlyMySessions) {
        params.set('mine', 'true')
      }
      if (semanticModelId.trim()) {
        params.set('semanticModelId', semanticModelId.trim())
      }
      params.set('limit', '50')

      const queryString = params.toString()
      const data = await request<{ items?: ChatSessionSummary[] }>(
        `/organizations/${encodeURIComponent(orgId)}/chat/sessions${
          queryString ? `?${queryString}` : ''
        }`,
      )

      if (currentRequest !== sessionsRequestId.current) {
        return
      }
      setSessions(Array.isArray(data?.items) ? data.items : [])
    } catch {
      if (currentRequest !== sessionsRequestId.current) {
        return
      }
      setSessions([])
    } finally {
      if (currentRequest === sessionsRequestId.current) {
        setLoadingSessions(false)
      }
    }
  }, [orgId, onlyMySessions, semanticModelId])

  const loadSessionDetail = useCallback(
    async (sessionId: string) => {
      const currentRequest = ++sessionDetailRequestId.current
      setLoadingTranscript(true)
      setErrorMessage(null)
      setActiveSessionId(sessionId)

      try {
        const detail = await request<ChatSessionDetail>(
          `/organizations/${encodeURIComponent(orgId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
        )

        if (currentRequest !== sessionDetailRequestId.current) {
          return
        }

        const turns: ConversationTurn[] = detail.messages
          .filter(
            (msg): msg is StoredChatMessageView & {
              role: 'user' | 'assistant'
            } => msg.role === 'user' || msg.role === 'assistant',
          )
          .map((msg) => ({
            id: msg.id,
            role: msg.role,
            content: msg.content,
            timestampUtc: msg.createdAt,
            providerUsed: msg.providerUsed,
            modelUsed: msg.modelUsed,
            sources: msg.sources,
          }))

        setMessages(turns)
      } catch (error) {
        if (currentRequest !== sessionDetailRequestId.current) {
          return
        }
        if (isApiError(error)) {
          setErrorMessage(error.message)
        } else {
          setErrorMessage(t('Unable to load the selected conversation history.'))
        }
      } finally {
        if (currentRequest === sessionDetailRequestId.current) {
          setLoadingTranscript(false)
        }
      }
    },
    [orgId, t],
  )

  useEffect(() => {
    void fetchDocuments()
    return () => {
      docsRequestId.current += 1
    }
  }, [fetchDocuments])

  useEffect(() => {
    void fetchSessions()
    return () => {
      sessionsRequestId.current += 1
    }
  }, [fetchSessions])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  useEffect(() => {
    if (!statusToast) {
      return
    }
    const timeout = window.setTimeout(() => {
      setStatusToast(null)
    }, 3000)
    return () => {
      window.clearTimeout(timeout)
    }
  }, [statusToast])

  const filteredDocuments = useMemo(() => {
    if (statusFilter === 'all') {
      return documents
    }
    return documents.filter((doc) => doc.status === statusFilter)
  }, [documents, statusFilter])

  const filteredSessions = useMemo(() => {
    const query = sessionSearch.trim().toLowerCase()
    if (!query) {
      return sessions
    }
    return sessions.filter((session) =>
      session.title.toLowerCase().includes(query),
    )
  }, [sessions, sessionSearch])

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  )

  const toggleDocumentScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId)
        ? prev.filter((id) => id !== docId)
        : [...prev, docId],
    )
  }

  const startNewConversation = () => {
    sessionDetailRequestId.current += 1
    setActiveSessionId(null)
    setMessages([])
    setQuestion('')
    setErrorMessage(null)
    setEditingSessionId(null)
  }

  const handleTogglePinSession = async (session: ChatSessionSummary) => {
    if (mutatingSessionId) {
      return
    }
    setMutatingSessionId(session.id)
    setErrorMessage(null)

    try {
      const updated = await request<ChatSessionSummary>(
        `/organizations/${encodeURIComponent(orgId)}/chat/sessions/${encodeURIComponent(session.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isPinned: !session.isPinned }),
        },
      )

      setSessions((prev) => {
        const next = prev.map((item) =>
          item.id === updated.id ? updated : item,
        )
        return [...next].sort((a, b) => {
          if (a.isPinned !== b.isPinned) {
            return a.isPinned ? -1 : 1
          }
          return (
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          )
        })
      })
      setStatusToast(
        updated.isPinned
          ? t('Conversation pinned.')
          : t('Conversation unpinned.'),
      )
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to update conversation pin status.'))
      }
    } finally {
      setMutatingSessionId(null)
    }
  }

  const startEditingSessionTitle = (session: ChatSessionSummary) => {
    setEditingSessionId(session.id)
    setEditingTitle(session.title)
  }

  const handleSaveSessionTitle = async (sessionId: string) => {
    const trimmed = editingTitle.trim()
    if (!trimmed || mutatingSessionId) {
      setEditingSessionId(null)
      return
    }

    setMutatingSessionId(sessionId)
    setErrorMessage(null)

    try {
      const updated = await request<ChatSessionSummary>(
        `/organizations/${encodeURIComponent(orgId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ title: trimmed }),
        },
      )

      setSessions((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      )
      setEditingSessionId(null)
      setStatusToast(t('Conversation renamed.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to rename conversation.'))
      }
    } finally {
      setMutatingSessionId(null)
    }
  }

  const handleDeleteSession = async (sessionId: string) => {
    if (mutatingSessionId) {
      return
    }

    setMutatingSessionId(sessionId)
    setErrorMessage(null)

    try {
      await request<void>(
        `/organizations/${encodeURIComponent(orgId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: 'DELETE',
        },
      )

      setSessions((prev) => prev.filter((item) => item.id !== sessionId))
      if (activeSessionId === sessionId) {
        startNewConversation()
      }
      setStatusToast(t('Conversation deleted.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to delete conversation.'))
      }
    } finally {
      setMutatingSessionId(null)
    }
  }

  const sendQuestion = async (rawText: string) => {
    const trimmed = rawText.trim()
    if (!trimmed || sending) {
      return
    }

    const userTurn: ConversationTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestampUtc: new Date().toISOString(),
    }

    const historyPayload = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }))

    setMessages((prev) => [...prev, userTurn])
    setQuestion('')
    setSending(true)
    setErrorMessage(null)

    try {
      const response = await request<TmdlChatResponse>(
        `/organizations/${encodeURIComponent(orgId)}/chat/ask`,
        {
          method: 'POST',
          body: JSON.stringify({
            question: trimmed,
            provider,
            status: statusFilter,
            maxContextDocs,
            persist: true,
            ...(activeSessionId ? { sessionId: activeSessionId } : {}),
            ...(modelOverride.trim() ? { model: modelOverride.trim() } : {}),
            ...(semanticModelId.trim()
              ? { semanticModelId: semanticModelId.trim() }
              : {}),
            ...(selectedDocIds.length > 0
              ? { documentIds: selectedDocIds }
              : {}),
            ...(historyPayload.length > 0 ? { history: historyPayload } : {}),
          }),
        },
      )

      if (response.sessionId) {
        setActiveSessionId(response.sessionId)
      }

      const assistantTurn: ConversationTurn = {
        id: response.assistantMessageId ?? `assistant-${Date.now()}`,
        role: 'assistant',
        content: response.answer,
        timestampUtc: response.generatedAtUtc,
        providerUsed: response.providerUsed,
        modelUsed: response.modelUsed,
        sources: response.sources,
      }

      setMessages((prev) => {
        const updated = [...prev]
        if (response.userMessageId && updated.length > 0) {
          const lastIdx = updated.length - 1
          if (updated[lastIdx].id === userTurn.id) {
            updated[lastIdx] = {
              ...updated[lastIdx],
              id: response.userMessageId,
            }
          }
        }
        return [...updated, assistantTurn]
      })

      void fetchSessions()
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(
          t('An unexpected error occurred while querying your TMDL models.'),
        )
      }
    } finally {
      setSending(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void sendQuestion(question)
  }

  const handleCopyAnswer = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setStatusToast(t('Answer copied to clipboard.'))
    } catch {
      setStatusToast(t('Unable to copy text.'))
    }
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            {t('TMDL Semantic Model AI Chat')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              "Ask natural-language questions about your organization's TMDL tables, DAX measures, columns, and glossary definitions using your configured AI provider.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startNewConversation}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('+ New Chat')}
          </button>
          <button
            type="button"
            onClick={() => void fetchSessions()}
            disabled={loadingSessions}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            {loadingSessions ? t('Loading History...') : t('Refresh History')}
          </button>
          <button
            type="button"
            onClick={() => void fetchDocuments()}
            disabled={loadingDocs}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            {loadingDocs ? t('Loading TMDLs...') : t('Refresh TMDLs')}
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Conversation History & Context Sidebar */}
        <aside className="space-y-4 lg:col-span-4">
          {/* Stored Conversations History */}
          <section className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {t('Saved Conversations ({{count}})', {
                  count: sessions.length,
                })}
              </h2>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                <input
                  type="checkbox"
                  checked={onlyMySessions}
                  onChange={(e) => setOnlyMySessions(e.target.checked)}
                />
                <span>{t('Mine only')}</span>
              </label>
            </div>

            <input
              type="search"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder={t('Search saved conversations...')}
              className={fieldClass}
            />

            {loadingSessions ? (
              <p className="text-xs text-neutral-500">
                {t('Loading stored conversations...')}
              </p>
            ) : filteredSessions.length === 0 ? (
              <p className="text-xs text-neutral-500">
                {sessions.length === 0
                  ? t(
                      'No stored conversations yet. Ask a question to create one.',
                    )
                  : t('No conversations match your search.')}
              </p>
            ) : (
              <ul className="max-h-72 space-y-1.5 overflow-auto pr-1">
                {filteredSessions.map((session) => {
                  const isActive = session.id === activeSessionId
                  const isEditing = editingSessionId === session.id
                  const isBusy = mutatingSessionId === session.id

                  return (
                    <li
                      key={session.id}
                      className={`rounded-md border p-2.5 text-xs transition ${
                        isActive
                          ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                          : 'border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900/60'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            value={editingTitle}
                            maxLength={LIMITS.sessionTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                void handleSaveSessionTitle(session.id)
                              } else if (e.key === 'Escape') {
                                setEditingSessionId(null)
                              }
                            }}
                            className={fieldClass}
                            autoFocus
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingSessionId(null)}
                              className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] dark:border-neutral-700"
                            >
                              {t('Cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || !editingTitle.trim()}
                              onClick={() =>
                                void handleSaveSessionTitle(session.id)
                              }
                              className="rounded bg-blue-600 px-2 py-0.5 text-[11px] text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                              {t('Save')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => void loadSessionDetail(session.id)}
                            className="block w-full text-left"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="line-clamp-2 font-medium text-neutral-900 dark:text-neutral-100">
                                {session.isPinned ? '📌 ' : ''}
                                {session.title}
                              </span>
                            </div>
                            <span className="mt-1 block text-[11px] text-neutral-500">
                              {t('{{count}} messages', {
                                count: session.messageCount,
                              })}{' '}
                              · {formatRelativeDate(session.updatedAt)}
                            </span>
                          </button>

                          <div className="flex items-center justify-end gap-1.5 pt-0.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleTogglePinSession(session)
                              }
                              title={
                                session.isPinned
                                  ? t('Unpin conversation')
                                  : t('Pin conversation')
                              }
                              className="rounded border border-neutral-300 px-1.5 py-0.5 text-[10px] hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                            >
                              {session.isPinned ? t('Unpin') : t('Pin')}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => startEditingSessionTitle(session)}
                              className="rounded border border-neutral-300 px-1.5 py-0.5 text-[10px] hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                            >
                              {t('Rename')}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleDeleteSession(session.id)
                              }
                              className="rounded border border-red-300 px-1.5 py-0.5 text-[10px] text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/50"
                            >
                              {t('Delete')}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {/* AI Provider & Model */}
          <section className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              {t('AI Provider & Model')}
            </h2>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">{t('AI Provider')}</span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as ChatProvider)}
                className={fieldClass}
              >
                {CHAT_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p === 'auto'
                      ? t('Auto (Gemini -> Claude -> OpenAI)')
                      : p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">
                {t('Model Override (Optional)')}
              </span>
              <input
                value={modelOverride}
                maxLength={LIMITS.model}
                onChange={(e) => setModelOverride(e.target.value)}
                placeholder={t('e.g. gemini-2.5-flash, claude-sonnet-4-5')}
                className={fieldClass}
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs">
                <span className="mb-1 block font-medium">
                  {t('TMDL Status')}
                </span>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as 'all' | 'RAW' | 'ENRICHED',
                    )
                  }
                  className={fieldClass}
                >
                  <option value="all">{t('All')}</option>
                  <option value="ENRICHED">{t('Enriched')}</option>
                  <option value="RAW">{t('Raw')}</option>
                </select>
              </label>

              <label className="block text-xs">
                <span className="mb-1 block font-medium">
                  {t('Max Context Docs')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={maxContextDocs}
                  onChange={(e) => setMaxContextDocs(Number(e.target.value))}
                  className={fieldClass}
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">
                {t('Semantic Model ID (Optional)')}
              </span>
              <input
                value={semanticModelId}
                maxLength={LIMITS.semanticModelId}
                onChange={(e) => setSemanticModelId(e.target.value)}
                placeholder={t('Filter by semantic model ID')}
                className={fieldClass}
              />
            </label>
          </section>

          {/* TMDL Document Scope */}
          <section className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {t('TMDL Document Scope ({{scope}})', {
                  scope: selectedDocIds.length || t('All'),
                })}
              </h2>
              {selectedDocIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDocIds([])}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  {t('Reset')}
                </button>
              )}
            </div>

            {filteredDocuments.length === 0 ? (
              <p className="text-xs text-neutral-500">
                {loadingDocs
                  ? t('Loading organization TMDL files...')
                  : t('No TMDL files found for this filter.')}
              </p>
            ) : (
              <ul className="max-h-56 space-y-1.5 overflow-auto pr-1">
                {filteredDocuments.map((doc) => {
                  const checked = selectedDocIds.includes(doc.id)
                  return (
                    <li key={doc.id}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-md border border-neutral-200 p-2 text-xs hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900/60">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDocumentScope(doc.id)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono font-medium">
                            {doc.name}
                          </span>
                          <span className="block text-[11px] text-neutral-500">
                            {t(doc.status)}
                            {doc.tableName ? ` · ${doc.tableName}` : ''}
                          </span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </aside>

        {/* Main Chat Transcript & Composer */}
        <section className="flex min-h-136 flex-col justify-between rounded-lg border border-neutral-200 p-4 dark:border-neutral-800 lg:col-span-8">
          {/* Active Session Banner */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-2.5 text-xs dark:border-neutral-800">
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                {activeSession
                  ? activeSession.title
                  : activeSessionId
                    ? t('Stored Conversation')
                    : t('New Conversation')}
              </span>
              {activeSessionId && (
                <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-500 dark:bg-neutral-900">
                  {t('Saved')}
                </span>
              )}
            </div>
            {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
            {activeSessionId && (
              <button
                type="button"
                onClick={startNewConversation}
                className="text-xs text-blue-600 hover:underline dark:text-blue-400"
              >
                {t('Start Fresh Thread')}
              </button>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {loadingTranscript ? (
              <div className="py-12 text-center text-xs text-neutral-500">
                {t('Loading conversation messages...')}
              </div>
            ) : messages.length === 0 ? (
              <div className="space-y-4 py-8 text-center">
                <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  {t('Start asking questions about your TMDL semantic model')}
                </p>
                <p className="mx-auto max-w-md text-xs text-neutral-500">
                  {t(
                    "Your question will be grounded in your organization's uploaded TMDL files and registered business glossary terms, and automatically saved to your conversation history.",
                  )}
                </p>

                <div className="mx-auto grid max-w-xl grid-cols-1 gap-2 pt-2 text-left sm:grid-cols-2">
                  {STARTER_QUESTIONS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void sendQuestion(sample)}
                      disabled={sending}
                      className="rounded-lg border border-neutral-200 p-3 text-xs text-neutral-700 transition hover:border-blue-500 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                    >
                      {t(sample)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <article
                  key={msg.id}
                  className={`rounded-lg border p-4 text-sm ${
                    msg.role === 'user'
                      ? 'ml-8 border-blue-200 bg-blue-50/60 dark:border-blue-900/60 dark:bg-blue-950/30'
                      : 'mr-8 border-neutral-200 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-900/40'
                  }`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                    <span className="font-semibold uppercase tracking-wide">
                      {msg.role === 'user'
                        ? t('You')
                        : t('AI Assistant ({{provider}} · {{model}})', {
                            provider: msg.providerUsed ?? t('ai'),
                            model: msg.modelUsed ?? t('default'),
                          })}
                    </span>

                    <div className="flex items-center gap-2">
                      <span>
                        {new Date(msg.timestampUtc).toLocaleTimeString(
                          i18n.resolvedLanguage || undefined,
                        )}
                      </span>
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => void handleCopyAnswer(msg.content)}
                          className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          {t('Copy')}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="whitespace-pre-wrap leading-relaxed">
                    {msg.content}
                  </div>

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-3 border-t border-neutral-200 pt-2.5 dark:border-neutral-800">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                        {t('TMDL Sources Referenced ({{count}})', {
                          count: msg.sources.length,
                        })}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.sources.map((src) => (
                          <span
                            key={src.documentId}
                            title={
                              src.matchedObjects.length > 0
                                ? t('Matched objects: {{objects}}', {
                                    objects: src.matchedObjects.join(', '),
                                  })
                                : t('Score: {{score}}', {
                                    score: src.relevanceScore,
                                  })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-2 py-0.5 font-mono text-[11px] dark:border-neutral-700 dark:bg-neutral-900"
                          >
                            <span>{src.documentName}</span>
                            {src.matchedObjects.length > 0 && (
                              <span className="text-neutral-500">
                                ({src.matchedObjects.slice(0, 3).join(', ')})
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              ))
            )}

            {sending && (
              <div className="mr-8 rounded-lg border border-neutral-200 p-4 text-xs text-neutral-500 dark:border-neutral-800">
                {t('Analyzing TMDL context and generating response...')}
              </div>
            )}

            <div ref={transcriptEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-800"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <textarea
                rows={2}
                value={question}
                maxLength={LIMITS.question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void sendQuestion(question)
                  }
                }}
                placeholder={t(
                  'Ask a question about your TMDL tables, DAX measures, columns, or glossary... (Press Enter to send, Shift+Enter for newline)',
                )}
                className={`${fieldClass} resize-none`}
              />

              <button
                type="submit"
                disabled={sending || !question.trim()}
                className="shrink-0 rounded-md bg-yellow-600 px-5 py-2 text-sm font-medium text-white hover:bg-yellow-500 disabled:opacity-50"
              >
                {sending ? t('Sending...') : t('Send')}
              </button>
            </div>
          </form>
        </section>
      </div>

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
