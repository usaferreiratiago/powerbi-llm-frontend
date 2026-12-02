import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { FormEvent } from 'react'

export const Route = createFileRoute('/orgs/$orgId/chat')({
  component: ChatPage,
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
  question: 4000,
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

type TmdlChatResponse = {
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
  providerUsed?: TmdlChatResponse['providerUsed']
  modelUsed?: string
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

  const url = `${API_URL}${API_PREFIX}${path}`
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
  const body: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null)

  if (!response.ok) {
    const fallback =
      response.statusText || `Request failed with status ${response.status}.`
    throw new ApiError(response.status, getErrorMessage(body, fallback), body)
  }

  return body as T
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* -------------------------------------------------------------------------- */
/* Chat Page                                                                  */
/* -------------------------------------------------------------------------- */

function ChatPage() {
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

  // Chat state
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<ConversationTurn[]>([])
  const [sending, setSending] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const docsRequestId = useRef(0)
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
      // Keep chat usable even if document list endpoint is unavailable
      setDocuments([])
    } finally {
      if (currentRequest === docsRequestId.current) {
        setLoadingDocs(false)
      }
    }
  }, [orgId])

  useEffect(() => {
    void fetchDocuments()
    return () => {
      docsRequestId.current += 1
    }
  }, [fetchDocuments])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  useEffect(() => {
    if (!toast) {
      return
    }
    const timeout = window.setTimeout(() => {
      setToast(null)
    }, 3000)
    return () => {
      window.clearTimeout(timeout)
    }
  }, [toast])

  const filteredDocuments = useMemo(() => {
    if (statusFilter === 'all') {
      return documents
    }
    return documents.filter((doc) => doc.status === statusFilter)
  }, [documents, statusFilter])

  const toggleDocumentScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId)
        ? prev.filter((id) => id !== docId)
        : [...prev, docId],
    )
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

      const assistantTurn: ConversationTurn = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: response.answer,
        timestampUtc: response.generatedAtUtc,
        providerUsed: response.providerUsed,
        modelUsed: response.modelUsed,
        sources: response.sources,
      }

      setMessages((prev) => [...prev, assistantTurn])
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(
          'An unexpected error occurred while querying your TMDL models.',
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
      setToast('Answer copied to clipboard.')
    } catch {
      setToast('Unable to copy text.')
    }
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">TMDL Semantic Model AI Chat</h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            Ask natural-language questions about your organization&apos;s TMDL
            tables, DAX measures, columns, and glossary definitions using your
            configured AI provider.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchDocuments()}
            disabled={loadingDocs}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            {loadingDocs ? 'Loading TMDLs...' : 'Refresh TMDLs'}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
            >
              Clear Conversation
            </button>
          )}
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
        {/* Context & AI Settings Sidebar */}
        <aside className="space-y-4 lg:col-span-4">
          <section className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              AI Provider & Model
            </h2>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">AI Provider</span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as ChatProvider)}
                className={fieldClass}
              >
                {CHAT_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p === 'auto'
                      ? 'Auto (Gemini -> Claude -> OpenAI)'
                      : p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">
                Model Override (Optional)
              </span>
              <input
                value={modelOverride}
                maxLength={LIMITS.model}
                onChange={(e) => setModelOverride(e.target.value)}
                placeholder="e.g. gemini-2.5-flash, claude-sonnet-4-5"
                className={fieldClass}
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs">
                <span className="mb-1 block font-medium">TMDL Status</span>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as 'all' | 'RAW' | 'ENRICHED',
                    )
                  }
                  className={fieldClass}
                >
                  <option value="all">All</option>
                  <option value="ENRICHED">Enriched</option>
                  <option value="RAW">Raw</option>
                </select>
              </label>

              <label className="block text-xs">
                <span className="mb-1 block font-medium">Max Context Docs</span>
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
                Semantic Model ID (Optional)
              </span>
              <input
                value={semanticModelId}
                maxLength={LIMITS.semanticModelId}
                onChange={(e) => setSemanticModelId(e.target.value)}
                placeholder="Filter by semantic model ID"
                className={fieldClass}
              />
            </label>
          </section>

          <section className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                TMDL Document Scope ({selectedDocIds.length || 'All'})
              </h2>
              {selectedDocIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDocIds([])}
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                >
                  Reset
                </button>
              )}
            </div>

            {filteredDocuments.length === 0 ? (
              <p className="text-xs text-neutral-500">
                {loadingDocs
                  ? 'Loading organization TMDL files...'
                  : 'No TMDL files found for this filter.'}
              </p>
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-auto pr-1">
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
                            {doc.status}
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
          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {messages.length === 0 ? (
              <div className="space-y-4 py-8 text-center">
                <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  Start asking questions about your TMDL semantic model
                </p>
                <p className="mx-auto max-w-md text-xs text-neutral-500">
                  Your question will be grounded in your organization&apos;s
                  uploaded TMDL files and registered business glossary terms.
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
                      {sample}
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
                        ? 'You'
                        : `AI Assistant (${msg.providerUsed ?? 'ai'} · ${msg.modelUsed ?? 'default'})`}
                    </span>

                    <div className="flex items-center gap-2">
                      <span>
                        {new Date(msg.timestampUtc).toLocaleTimeString()}
                      </span>
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => void handleCopyAnswer(msg.content)}
                          className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          Copy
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
                        TMDL Sources Referenced ({msg.sources.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.sources.map((src) => (
                          <span
                            key={src.documentId}
                            title={
                              src.matchedObjects.length > 0
                                ? `Matched objects: ${src.matchedObjects.join(', ')}`
                                : `Score: ${src.relevanceScore}`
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
                Analyzing TMDL context and generating response...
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
                placeholder="Ask a question about your TMDL tables, DAX measures, columns, or glossary... (Press Enter to send, Shift+Enter for newline)"
                className={`${fieldClass} resize-none`}
              />

              <button
                type="submit"
                disabled={sending || !question.trim()}
                className="shrink-0 rounded-md bg-yellow-600 px-5 py-2 text-sm font-medium text-white hover:bg-yellow-500 disabled:opacity-50"
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
            </div>
          </form>
        </section>
      </div>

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