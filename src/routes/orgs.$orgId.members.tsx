// src/routes/orgs.$orgId.members.tsx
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

export const Route = createFileRoute('/orgs/$orgId/members')({
  component: MembersRouteComponent,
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
  email: 320,
  name: 160,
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

type Role = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'

type MemberUser = {
  id: string
  email: string
  name: string
  createdAt?: string
}

type Member = {
  id: string
  userId: string
  organizationId: string
  role: Role
  createdAt: string
  user?: MemberUser
  email?: string
  name?: string
}

type CurrentUser = {
  id?: string
  sub?: string
  email?: string
  userId?: string
}

type AddMemberFormState = {
  email: string
  name: string
  role: Role
}

const EMPTY_ADD_FORM: AddMemberFormState = {
  email: '',
  name: '',
  role: 'VIEWER',
}

const ROLES: Role[] = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']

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

function normalizeMember(raw: Member): Member {
  const email = raw.user?.email ?? raw.email ?? ''
  const name =
    raw.user?.name ?? raw.name ?? (email.split('@')[0] || tNonHook('Member'))
  const role = normalizeRole(raw.role) ?? 'VIEWER'

  return {
    ...raw,
    role,
    user: {
      id: raw.user?.id ?? raw.userId,
      email,
      name,
      createdAt: raw.user?.createdAt,
    },
  }
}

function sortByRoleAndName(first: Member, second: Member): number {
  const rankDiff = ROLE_RANK[second.role] - ROLE_RANK[first.role]
  if (rankDiff !== 0) {
    return rankDiff
  }

  const firstName = first.user?.name ?? first.user?.email ?? ''
  const secondName = second.user?.name ?? second.user?.email ?? ''
  return firstName.localeCompare(secondName, undefined, {
    sensitivity: 'base',
  })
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
/* Members page                                                               */
/* -------------------------------------------------------------------------- */

function MembersRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <MembersPage />
    </LanguageCookieProvider>
  )
}

function MembersPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [members, setMembers] = useState<Member[]>([])
  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL')

  const [addingMember, setAddingMember] = useState(false)
  const [deletingMember, setDeletingMember] = useState<Member | null>(null)
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null)

  const [toast, setToast] = useState<string | null>(null)

  const requestId = useRef(0)

  const canManage =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN

  const loadMembers = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)

    try {
      const [membersOutcome, meOutcome] = await Promise.allSettled([
        request<
          | Member[]
          | {
              data?: Member[]
              items?: Member[]
              members?: Member[]
            }
        >(`/organizations/${encodeURIComponent(orgId)}/members`),
        request<CurrentUser | { user?: CurrentUser }>('/auth/me'),
      ])

      if (currentRequest !== requestId.current) {
        return
      }

      if (membersOutcome.status === 'rejected') {
        throw membersOutcome.reason
      }

      const list = extractList<Member>(membersOutcome.value).map(
        normalizeMember,
      )
      setMembers([...list].sort(sortByRoleAndName))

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

      const matched = list.find((member) => {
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

      const resolvedRole = normalizeRole(matched?.role)
      setRole(resolvedRole)
      setRoleResolved(resolvedRole !== null)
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
              'You do not have permission to view members in this organization.',
            ),
          )
        } else if (error.status === 404) {
          setLoadError(t('Organization was not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(t('An unexpected error occurred while loading members.'))
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, t])

  useEffect(() => {
    void loadMembers()

    return () => {
      requestId.current += 1
    }
  }, [loadMembers])

  useEffect(() => {
    if (!toast) {
      return
    }

    const timeout = window.setTimeout(() => {
      setToast(null)
    }, 3500)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [toast])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()

    return members.filter((member) => {
      if (roleFilter !== 'ALL' && member.role !== roleFilter) {
        return false
      }

      if (!query) {
        return true
      }

      const name = (member.user?.name ?? '').toLowerCase()
      const email = (member.user?.email ?? '').toLowerCase()
      return (
        name.includes(query) ||
        email.includes(query) ||
        member.role.toLowerCase().includes(query)
      )
    })
  }, [members, search, roleFilter])

  const upsertLocal = useCallback((saved: Member) => {
    const normalized = normalizeMember(saved)
    setMembers((previous) =>
      [...previous.filter((item) => item.id !== normalized.id), normalized].sort(
        sortByRoleAndName,
      ),
    )
  }, [])

  const handleRoleChange = async (member: Member, nextRole: Role) => {
    if (updatingRoleId || member.role === nextRole) {
      return
    }

    setUpdatingRoleId(member.id)

    try {
      const updated = await request<Member>(
        `/organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(member.id)}/role`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role: nextRole }),
        },
      )

      upsertLocal(updated)
      const label = updated.user?.email ?? member.user?.email ?? t('Member')
      setToast(
        t('Updated role for {{label}} to {{role}}.', {
          label,
          role: updated.role,
        }),
      )
    } catch (error) {
      setToast(
        isApiError(error)
          ? error.message
          : t('Failed to update member role.'),
      )
    } finally {
      setUpdatingRoleId(null)
    }
  }

  return (
    <main className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            {t('Organization Members')}
          </h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Manage who has access to this organization and assign roles (OWNER, ADMIN, EDITOR, VIEWER).',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <button
              type="button"
              onClick={() => setAddingMember(true)}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('+ Add member')}
            </button>
          )}
        </div>
      </header>

      {/* Search & role filter */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('Search members by name, email, or role...')}
            aria-label={t('Search members')}
            className="w-full max-w-md rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700"
          />

          <select
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(event.target.value as 'ALL' | Role)
            }
            aria-label={t('Filter by role')}
            className="rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700"
          >
            <option value="ALL">{t('All roles')}</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(r)}
              </option>
            ))}
          </select>
        </div>

        {!loading && !loadError && (
          <span className="text-sm text-neutral-500">
            {t('{{filtered}} of {{total}} {{label}}', {
              filtered: filtered.length,
              total: members.length,
              label: members.length === 1 ? t('member') : t('members'),
            })}
          </span>
        )}
      </div>

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading members...')}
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
            onClick={() => void loadMembers()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading && !loadError && members.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-12 text-center dark:border-neutral-700">
          <p className="font-medium">{t('No members found')}</p>

          <p className="mt-1 text-sm text-neutral-500">
            {t(
              'Add team members by email address to grant access to this organization.',
            )}
          </p>

          {canManage && (
            <button
              type="button"
              onClick={() => setAddingMember(true)}
              className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('+ Add member')}
            </button>
          )}
        </div>
      )}

      {!loading && !loadError && members.length > 0 && filtered.length === 0 && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('No members match your current filter.')}
        </p>
      )}

      {!loading && !loadError && filtered.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {filtered.map((member) => {
            const displayName =
              member.user?.name || member.user?.email || t('Member')
            const displayEmail = member.user?.email ?? ''

            return (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-medium">{displayName}</h2>

                    <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                      {t(member.role)}
                    </span>
                  </div>

                  {displayEmail && (
                    <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                      {displayEmail}
                    </p>
                  )}
                </div>

                {canManage && (
                  <div className="flex shrink-0 items-center gap-2">
                    <select
                      aria-label={t('Role for {{target}}', {
                        target: displayEmail || displayName,
                      })}
                      value={member.role}
                      disabled={updatingRoleId === member.id}
                      onChange={(event) =>
                        void handleRoleChange(
                          member,
                          event.target.value as Role,
                        )
                      }
                      className="rounded-md border border-neutral-300 bg-transparent px-2.5 py-1 text-sm focus:border-blue-500 focus:outline-none disabled:opacity-50 dark:border-neutral-700"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {t(r)}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => setDeletingMember(member)}
                      className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                    >
                      {t('Remove')}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {addingMember && (
        <AddMemberDialog
          orgId={orgId}
          onClose={() => setAddingMember(false)}
          onAdded={(created) => {
            upsertLocal(created)
            setAddingMember(false)
            setToast(
              t('Added {{email}} as {{role}}.', {
                email: created.user?.email ?? t('member'),
                role: created.role,
              }),
            )
          }}
        />
      )}

      {deletingMember && (
        <RemoveMemberDialog
          orgId={orgId}
          member={deletingMember}
          onClose={() => setDeletingMember(null)}
          onRemoved={() => {
            setMembers((previous) =>
              previous.filter((item) => item.id !== deletingMember.id),
            )
            setToast(
              t('Removed {{email}} from organization.', {
                email: deletingMember.user?.email ?? t('member'),
              }),
            )
            setDeletingMember(null)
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
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-6 shadow-xl dark:bg-neutral-900"
      >
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>

        {children}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Add member dialog                                                          */
/* -------------------------------------------------------------------------- */

function AddMemberDialog({
  orgId,
  onClose,
  onAdded,
}: {
  orgId: string
  onClose: () => void
  onAdded: (created: Member) => void
}) {
  const { t } = useTranslation()

  const [form, setForm] = useState<AddMemberFormState>(EMPTY_ADD_FORM)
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

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (saving) {
      return
    }

    const email = form.email.trim()
    const name = form.name.trim()

    if (!email) {
      setError(t('Email address is required.'))
      return
    }

    if (email.length > LIMITS.email) {
      setError(
        t('Email address must be at most {{max}} characters.', {
          max: LIMITS.email,
        }),
      )
      return
    }

    if (name.length > LIMITS.name) {
      setError(
        t('Name must be at most {{max}} characters.', { max: LIMITS.name }),
      )
      return
    }

    setSaving(true)
    setError(null)

    try {
      const created = await request<Member>(
        `/organizations/${encodeURIComponent(orgId)}/members`,
        {
          method: 'POST',
          body: JSON.stringify({
            email,
            ...(name ? { name } : {}),
            role: form.role,
          }),
        },
      )
      {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      if (!isMounted.current) {
        return
      }

      onAdded(created)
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
          setError(t('You do not have permission to add members.'))
        } else if (err.status === 409) {
          setError(t('This user is already a member of the organization.'))
        } else {
          setError(err.message)
        }
      } else {
        setError(t('An unexpected error occurred while adding the member.'))
      }

      setSaving(false)
    }
  }

  return (
    <Modal title={t('Add member')} onClose={onClose} disabled={saving}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Email')}</span>
          <input
            ref={firstField}
            type="email"
            value={form.email}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, email: event.target.value }))
            }
            maxLength={LIMITS.email}
            placeholder={t('analyst@example.com')}
            required
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Name (optional)')}</span>
          <input
            value={form.name}
            onChange={(event) =>
              setForm((previous) => ({ ...previous, name: event.target.value }))
            }
            maxLength={LIMITS.name}
            placeholder={t('Data Analyst')}
            className={fieldClass}
          />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('Role')}</span>
          <select
            value={form.role}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                role: event.target.value as Role,
              }))
            }
            className={fieldClass}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(r)}
              </option>
            ))}
          </select>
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
            {saving ? t('Adding...') : t('Add member')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* Remove member dialog                                                       */
/* -------------------------------------------------------------------------- */

function RemoveMemberDialog({
  orgId,
  member,
  onClose,
  onRemoved,
}: {
  orgId: string
  member: Member
  onClose: () => void
  onRemoved: () => void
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
        `/organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(member.id)}`,
        { method: 'DELETE' },
      )

      if (!isMounted.current) {
        return
      }

      onRemoved()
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
          setError(
            err.message ||
              t('You do not have permission to remove this member.'),
          )
        } else {
          setError(err.message)
        }
      } else {
        setError(t('An unexpected error occurred while removing the member.'))
      }

      setBusy(false)
    }
  }

  const label = member.user?.email || member.user?.name || t('this member')

  return (
    <Modal title={t('Remove member')} onClose={onClose} disabled={busy}>
      <p className="text-sm">
        {t(
          'Remove {{label}} from this organization? They will lose access to its semantic models, measures, and governance resources.',
          { label },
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
          {busy ? t('Removing...') : t('Remove')}
        </button>
      </div>
    </Modal>
  )
}
