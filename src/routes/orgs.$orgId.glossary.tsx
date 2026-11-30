import { createFileRoute } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { FormEvent } from 'react'
import axios from 'axios'
import type { AxiosError, InternalAxiosRequestConfig } from 'axios'

export const Route = createFileRoute('/orgs/$orgId/glossary')({
  component: GlossaryPage,
})

/* -------------------------------------------------------------------------- */
/* API CONFIGURATION                                                          */
/* -------------------------------------------------------------------------- */

const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ??
  'http://localhost:3000'

const api = axios.create({
  baseURL: `${API_URL}/api/v1`,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  timeout: 15000,
})

/* -------------------------------------------------------------------------- */
/* JWT AUTHENTICATION                                                         */
/* -------------------------------------------------------------------------- */

function getToken(): string | null {
  if (typeof window === 'undefined') return null

  return (
    localStorage.getItem('accessToken') ??
    localStorage.getItem('access_token')
  )
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = getToken()

    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    } else {
      delete config.headers.Authorization
    }

    return config
  },
  (error) => Promise.reject(error),
)

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: string | string[] }>) => {
    if (error.response?.status === 401) {
      // Do not silently remove tokens here.
      // Your application authentication layer should handle logout
      // and redirect the user to the login page.
      window.dispatchEvent(new Event('auth:unauthorized'))
    }

    return Promise.reject(error)
  },
)

/* -------------------------------------------------------------------------- */
/* API ERROR HANDLING                                                         */
/* -------------------------------------------------------------------------- */

class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function handleApiError(error: unknown): ApiError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0

    const responseMessage = error.response?.data?.message

    const message = Array.isArray(responseMessage)
      ? responseMessage.join(', ')
      : responseMessage ||
        error.message ||
        'An unexpected API error occurred.'

    return new ApiError(status, message)
  }

  if (error instanceof Error) {
    return new ApiError(0, error.message)
  }

  return new ApiError(0, 'An unexpected error occurred.')
}

/* -------------------------------------------------------------------------- */
/* TYPES                                                                      */
/* -------------------------------------------------------------------------- */

type GlossaryTerm = {
  id: string
  term: string
  definition: string
  synonyms: string[]
  createdAt: string
  updatedAt: string
}

type Role = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'

type Membership = {
  role: Role
  organization: {
    id: string
  }
}

const RANK: Record<Role, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
  OWNER: 4,
}

const LIMITS = {
  term: 200,
  definition: 4000,
  synonyms: 50,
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

/* -------------------------------------------------------------------------- */
/* HELPERS                                                                    */
/* -------------------------------------------------------------------------- */

const parseSynonyms = (raw: string): string[] =>
  Array.from(
    new Set(
      raw
        .split(/[,\n]/)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  )

const byTerm = (a: GlossaryTerm, b: GlossaryTerm) =>
  a.term.localeCompare(b.term, undefined, {
    sensitivity: 'base',
  })

/* -------------------------------------------------------------------------- */
/* GLOSSARY PAGE                                                              */
/* -------------------------------------------------------------------------- */

function GlossaryPage() {
  const { orgId } = Route.useParams()

  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  const [role, setRole] = useState<Role | null>(null)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [search, setSearch] = useState('')

  const [editing, setEditing] = useState<GlossaryTerm | 'new' | null>(null)
  const [deleting, setDeleting] = useState<GlossaryTerm | null>(null)

  const [toast, setToast] = useState<string | null>(null)

  const canEdit = role === null || RANK[role] >= RANK.EDITOR
  const canDelete = role === null || RANK[role] >= RANK.ADMIN

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setLoadError(null)

    try {
      const [glossaryResponse, organizationsResponse] =
        await Promise.all([
          api.get<GlossaryTerm[]>(
            `/organizations/${orgId}/glossary`,
            { signal },
          ),
          api.get<Membership[]>('/organizations', { signal }),
        ])

      setTerms(
        Array.isArray(glossaryResponse.data)
          ? glossaryResponse.data
          : [],
      )

      const membership = organizationsResponse.data.find(
        (item) => item.organization.id === orgId,
      )

      setRole(membership?.role ?? null)
    } catch (error) {
      if (axios.isCancel(error)) return

      const err = handleApiError(error)

      if (err.status === 401) {
        setLoadError(
          'Your session has expired. Please sign in again.',
        )
      } else if (err.status === 403) {
        setLoadError(
          'You do not have access to this organization.',
        )
      } else {
        setLoadError(err.message)
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false)
      }
    }
  }, [orgId])

  useEffect(() => {
    const controller = new AbortController()

    void load(controller.signal)

    return () => {
      controller.abort()
    }
  }, [load])

  useEffect(() => {
    if (!toast) return

    const timer = window.setTimeout(() => {
      setToast(null)
    }, 3500)

    return () => window.clearTimeout(timer)
  }, [toast])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return terms

    return terms.filter(
      (item) =>
        item.term.toLowerCase().includes(query) ||
        item.definition.toLowerCase().includes(query) ||
        item.synonyms.some((synonym) =>
          synonym.toLowerCase().includes(query),
        ),
    )
  }, [terms, search])

  const upsertLocal = (saved: GlossaryTerm) => {
    setTerms((previous) =>
      [
        ...previous.filter((item) => item.id !== saved.id),
        saved,
      ].sort(byTerm),
    )
  }

  return (
    <div className="mx-auto max-w-5xl p-6">

      {/* HEADER */}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            Business Glossary
          </h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            Define the vocabulary of your company. Terms and their
            synonyms are shared with the AI so questions like
            "net revenue" or "churn" are interpreted the way your
            business means them.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            + New term
          </button>
        )}
      </header>

      {/* SEARCH */}

      <div className="mb-4 flex items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search terms, definitions or synonyms..."
          aria-label="Search glossary"
          className="w-full max-w-md rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700"
        />

        {!loading && !loadError && (
          <span className="text-sm text-neutral-500">
            {filtered.length} of {terms.length}{' '}
            {terms.length === 1 ? 'term' : 'terms'}
          </span>
        )}
      </div>

      {/* LOADING */}

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          Loading glossary...
        </p>
      )}

      {/* ERROR */}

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
            Try again
          </button>
        </div>
      )}

      {/* EMPTY STATE */}

      {!loading && !loadError && terms.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">
            No glossary terms yet
          </p>

          <p className="mt-1 text-sm text-neutral-500">
            Add your first term to teach the AI your business language.
          </p>

          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              + New term
            </button>
          )}
        </div>
      )}

      {/* SEARCH EMPTY STATE */}

      {!loading && !loadError && terms.length > 0 && filtered.length === 0 && (
        <p className="py-12 text-center text-sm text-neutral-500">
          No terms match "{search}".
        </p>
      )}

      {/* GLOSSARY LIST */}

      {!loading && !loadError && filtered.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">

          {filtered.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-4 p-4"
            >
              <div className="min-w-0">

                <h2 className="font-medium">
                  {item.term}
                </h2>

                <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-700 dark:text-neutral-300">
                  {item.definition}
                </p>

                {item.synonyms?.length > 0 && (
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
                      Edit
                    </button>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleting(item)}
                      className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                    >
                      Delete
                    </button>
                  )}

                </div>
              )}
            </li>
          ))}

        </ul>
      )}

      {/* CREATE / EDIT DIALOG */}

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
                ? `"${saved.term}" added.`
                : `"${saved.term}" updated.`,
            )
          }}
        />
      )}

      {/* DELETE DIALOG */}

      {deleting && (
        <DeleteDialog
          orgId={orgId}
          term={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setTerms((previous) =>
              previous.filter(
                (item) => item.id !== deleting.id,
              ),
            )

            setToast(`"${deleting.term}" deleted.`)
            setDeleting(null)
          }}
        />
      )}

      {/* TOAST */}

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
        >
          {toast}
        </div>
      )}

    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* MODAL                                                                       */
/* -------------------------------------------------------------------------- */

function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKey)

    return () => {
      window.removeEventListener('keydown', handleKey)
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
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
        <h2 className="mb-4 text-lg font-semibold">
          {title}
        </h2>

        {children}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* CREATE / EDIT TERM DIALOG                                                  */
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

  useEffect(() => {
    firstField.current?.focus()
  }, [])

  const synonyms = parseSynonyms(form.synonyms)

  const submit = async (event: FormEvent) => {
    event.preventDefault()

    const name = form.term.trim()
    const definition = form.definition.trim()

    if (!name) {
      setError('Term is required.')
      return
    }

    if (!definition) {
      setError('Definition is required.')
      return
    }

    if (name.length > LIMITS.term) {
      setError(
        `Term must be at most ${LIMITS.term} characters.`,
      )
      return
    }

    if (definition.length > LIMITS.definition) {
      setError(
        `Definition must be at most ${LIMITS.definition} characters.`,
      )
      return
    }

    if (synonyms.length > LIMITS.synonyms) {
      setError(
        `At most ${LIMITS.synonyms} synonyms are allowed.`,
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

      const response = term
        ? await api.patch<GlossaryTerm>(
            `/organizations/${orgId}/glossary/${term.id}`,
            payload,
          )
        : await api.post<GlossaryTerm>(
            `/organizations/${orgId}/glossary`,
            payload,
          )

      onSaved(response.data, !term)
    } catch (error) {
      const err = handleApiError(error)

      if (err.status === 401) {
        setError('Your session has expired. Please sign in again.')
      } else if (err.status === 403) {
        setError('You do not have permission to change the glossary.')
      } else if (err.status === 409) {
        setError(`A term named "${name}" already exists.`)
      } else {
        setError(err.message)
      }

      setSaving(false)
    }
  }

  const field =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <Modal
      title={term ? 'Edit term' : 'New term'}
      onClose={onClose}
    >
      <form
        onSubmit={submit}
        className="space-y-4"
      >

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            Term
          </span>

          <input
            ref={firstField}
            value={form.term}
            onChange={(event) =>
              setForm({
                ...form,
                term: event.target.value,
              })
            }
            maxLength={LIMITS.term}
            placeholder="e.g. Net Revenue"
            className={field}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            Definition
          </span>

          <textarea
            value={form.definition}
            onChange={(event) =>
              setForm({
                ...form,
                definition: event.target.value,
              })
            }
            maxLength={LIMITS.definition}
            rows={5}
            placeholder="What does this term mean in your business?"
            className={field}
          />

          <span className="mt-1 block text-right text-xs text-neutral-500">
            {form.definition.length}/{LIMITS.definition}
          </span>
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">
            Synonyms
          </span>

          <input
            value={form.synonyms}
            onChange={(event) =>
              setForm({
                ...form,
                synonyms: event.target.value,
              })
            }
            placeholder="Comma-separated, e.g. sales, turnover"
            className={field}
          />

          {synonyms.length > 0 && (
            <span className="mt-1 block text-xs text-neutral-500">
              {synonyms.length}{' '}
              {synonyms.length === 1 ? 'synonym' : 'synonyms'}
            </span>
          )}
        </label>

        {error && (
          <p
            role="alert"
            className="text-sm text-red-600 dark:text-red-400"
          >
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
            Cancel
          </button>

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : term
                ? 'Save changes'
                : 'Add term'}
          </button>

        </div>
      </form>
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* DELETE TERM DIALOG                                                         */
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setBusy(true)
    setError(null)

    try {
      await api.delete(
        `/organizations/${orgId}/glossary/${term.id}`,
      )

      onDeleted()
    } catch (error) {
      const err = handleApiError(error)

      if (err.status === 401) {
        setError('Your session has expired. Please sign in again.')
      } else if (err.status === 403) {
        setError('Only admins can delete glossary terms.')
      } else {
        setError(err.message)
      }

      setBusy(false)
    }
  }

  return (
    <Modal
      title="Delete term"
      onClose={onClose}
    >
      <p className="text-sm">
        Delete <strong>{term.term}</strong>? The AI will no longer
        use this definition. This action cannot be undone.
      </p>

      {error && (
        <p
          role="alert"
          className="mt-3 text-sm text-red-600 dark:text-red-400"
        >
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
          Cancel
        </button>

        <button
          type="button"
          onClick={() => void confirm()}
          disabled={busy}
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {busy ? 'Deleting...' : 'Delete'}
        </button>

      </div>
    </Modal>
  )
}
