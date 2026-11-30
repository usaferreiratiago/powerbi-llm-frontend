Ajuste e devolva completo, funcional e em ingles

/home/vboxuser/Documents/powerbi-llm-frontend/src/routes/orgs.$orgId.glossary.tsx

import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'

export const Route = createFileRoute('/orgs/$orgId/glossary')({
  component: GlossaryPage,
})

/* -------------------------------------------------------------------------- */
/*  API layer — adapt API_URL / getToken() if your app stores them elsewhere   */
/* -------------------------------------------------------------------------- */

const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000'

function getToken(): string | null {
  // Must match the key your login flow uses to store the JWT.
  return localStorage.getItem('accessToken')
}

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  })
  if (res.status === 204) return undefined as T

  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const raw = body?.message
    const message = Array.isArray(raw) ? raw.join(', ') : (raw ?? res.statusText)
    throw new ApiError(res.status, message || `Request failed (${res.status})`)
  }
  return body as T
}

/* -------------------------------------------------------------------------- */
/*  Types                                                                      */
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
type Membership = { role: Role; organization: { id: string } }

const RANK: Record<Role, number> = { VIEWER: 1, EDITOR: 2, ADMIN: 3, OWNER: 4 }

const LIMITS = { term: 200, definition: 4000, synonyms: 50 }

type FormState = { term: string; definition: string; synonyms: string }
const EMPTY_FORM: FormState = { term: '', definition: '', synonyms: '' }

const parseSynonyms = (raw: string): string[] =>
  Array.from(
    new Set(
      raw
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  )

const byTerm = (a: GlossaryTerm, b: GlossaryTerm) =>
  a.term.localeCompare(b.term, undefined, { sensitivity: 'base' })

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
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

  // If the role could not be loaded we still show the actions; the API enforces permissions.
  const canEdit = role === null || RANK[role] >= RANK.EDITOR
  const canDelete = role === null || RANK[role] >= RANK.ADMIN

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    const [glossary, mine] = await Promise.allSettled([
      request<GlossaryTerm[]>(`/organizations/${orgId}/glossary`),
      request<Membership[]>(`/organizations`),
    ])
    if (glossary.status === 'fulfilled') {
      setTerms(glossary.value)
    } else {
      const err = glossary.reason as ApiError
      setLoadError(
        err.status === 401
          ? 'Your session has expired. Please sign in again.'
          : err.status === 403
            ? 'You do not have access to this organization.'
            : err.message,
      )
    }
    if (mine.status === 'fulfilled') {
      setRole(mine.value.find((m) => m.organization.id === orgId)?.role ?? null)
    }
    setLoading(false)
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return terms
    return terms.filter(
      (t) =>
        t.term.toLowerCase().includes(q) ||
        t.definition.toLowerCase().includes(q) ||
        t.synonyms.some((s) => s.toLowerCase().includes(q)),
    )
  }, [terms, search])

  const upsertLocal = (saved: GlossaryTerm) =>
    setTerms((prev) => [...prev.filter((t) => t.id !== saved.id), saved].sort(byTerm))

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Business Glossary</h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            Define the vocabulary of your company. Terms and their synonyms are shared with the
            AI so questions like “net revenue” or “churn” are interpreted the way your business
            means them.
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

      <div className="mb-4 flex items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search terms, definitions or synonyms…"
          aria-label="Search glossary"
          className="w-full max-w-md rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700"
        />
        {!loading && !loadError && (
          <span className="text-sm text-neutral-500">
            {filtered.length} of {terms.length} {terms.length === 1 ? 'term' : 'terms'}
          </span>
        )}
      </div>

      {loading && <p className="py-12 text-center text-sm text-neutral-500">Loading glossary…</p>}

      {!loading && loadError && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          <p>{loadError}</p>
          <button type="button" onClick={() => void load()} className="mt-2 font-medium underline">
            Try again
          </button>
        </div>
      )}

      {!loading && !loadError && terms.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">No glossary terms yet</p>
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

      {!loading && !loadError && terms.length > 0 && filtered.length === 0 && (
        <p className="py-12 text-center text-sm text-neutral-500">
          No terms match “{search}”.
        </p>
      )}

      {!loading && !loadError && filtered.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {filtered.map((t) => (
            <li key={t.id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0">
                <h2 className="font-medium">{t.term}</h2>
                <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-700 dark:text-neutral-300">
                  {t.definition}
                </p>
                {t.synonyms.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {t.synonyms.map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                      >
                        {s}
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
                      onClick={() => setEditing(t)}
                      className="rounded-md border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      Edit
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleting(t)}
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

      {editing && (
        <TermDialog
          orgId={orgId}
          term={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, created) => {
            upsertLocal(saved)
            setEditing(null)
            setToast(created ? `“${saved.term}” added.` : `“${saved.term}” updated.`)
          }}
        />
      )}

      {deleting && (
        <DeleteDialog
          orgId={orgId}
          term={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setTerms((prev) => prev.filter((t) => t.id !== deleting.id))
            setToast(`“${deleting.term}” deleted.`)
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
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Dialogs                                                                    */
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
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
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
      ? { term: term.term, definition: term.definition, synonyms: term.synonyms.join(', ') }
      : EMPTY_FORM,
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const firstField = useRef<HTMLInputElement>(null)

  useEffect(() => firstField.current?.focus(), [])

  const synonyms = parseSynonyms(form.synonyms)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const name = form.term.trim()
    const definition = form.definition.trim()
    if (!name) return setError('Term is required.')
    if (!definition) return setError('Definition is required.')
    if (name.length > LIMITS.term) return setError(`Term must be at most ${LIMITS.term} characters.`)
    if (definition.length > LIMITS.definition)
      return setError(`Definition must be at most ${LIMITS.definition} characters.`)
    if (synonyms.length > LIMITS.synonyms)
      return setError(`At most ${LIMITS.synonyms} synonyms are allowed.`)

    setSaving(true)
    setError(null)
    try {
      const payload = JSON.stringify({ term: name, definition, synonyms })
      const saved = term
        ? await request<GlossaryTerm>(`/organizations/${orgId}/glossary/${term.id}`, {
            method: 'PATCH',
            body: payload,
          })
        : await request<GlossaryTerm>(`/organizations/${orgId}/glossary`, {
            method: 'POST',
            body: payload,
          })
      onSaved(saved, !term)
    } catch (err) {
      const e = err as ApiError
      setError(
        e.status === 409
          ? `A term named “${name}” already exists.`
          : e.status === 403
            ? 'You do not have permission to change the glossary.'
            : e.message,
      )
      setSaving(false)
    }
  }

  const field =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <Modal title={term ? 'Edit term' : 'New term'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Term</span>
          <input
            ref={firstField}
            value={form.term}
            onChange={(e) => setForm({ ...form, term: e.target.value })}
            maxLength={LIMITS.term}
            placeholder="e.g. Net Revenue"
            className={field}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">Definition</span>
          <textarea
            value={form.definition}
            onChange={(e) => setForm({ ...form, definition: e.target.value })}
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
          <span className="mb-1 block font-medium">Synonyms</span>
          <input
            value={form.synonyms}
            onChange={(e) => setForm({ ...form, synonyms: e.target.value })}
            placeholder="Comma-separated, e.g. sales, turnover"
            className={field}
          />
          {synonyms.length > 0 && (
            <span className="mt-1 block text-xs text-neutral-500">
              {synonyms.length} {synonyms.length === 1 ? 'synonym' : 'synonyms'}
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
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : term ? 'Save changes' : 'Add term'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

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
      await request<void>(`/organizations/${orgId}/glossary/${term.id}`, { method: 'DELETE' })
      onDeleted()
    } catch (err) {
      const e = err as ApiError
      setError(e.status === 403 ? 'Only admins can delete glossary terms.' : e.message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Delete term" onClose={onClose}>
      <p className="text-sm">
        Delete <strong>{term.term}</strong>? The AI will no longer use this definition. This
        action cannot be undone.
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
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={busy}
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {busy ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </Modal>
  )
}