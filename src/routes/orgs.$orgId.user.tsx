// src/routes/orgs.$orgId.user.tsx
import { useQueryClient } from '@tanstack/react-query'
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
import {
  LanguageCookieProvider,
  LanguageCookieSwitcher,
} from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'
import { meQuery } from '@/lib/use-org'

export const Route = createFileRoute('/orgs/$orgId/user')({
  component: UserRouteComponent,
})

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const API_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) ??
  'http://localhost:3000'
).replace(/\/+$/, '')

const API_PREFIX = '/api/v1'

const ROLES = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as const
type Role = (typeof ROLES)[number]

const ROLE_RANK: Record<Role, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
  OWNER: 4,
}

const LIMITS = {
  name: 120,
  email: 255,
  jobTitle: 120,
  phone: 40,
  avatarUrl: 2_800_000,
  avatarFileBytes: 2 * 1024 * 1024,
  passwordMin: 8,
  passwordMax: 128,
} as const

const ACCEPTED_AVATAR_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
])

const AVATAR_URL_OR_DATA_URI_REGEX =
  /^(https?:\/\/.+|data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+)$/i

const tNonHook = (
  key: string,
  options?: Record<string, string | number>,
): string => i18n.t(key, { defaultValue: key, ...options })

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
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

type UserMembershipView = {
  id: string
  organizationId: string
  organizationName: string
  organizationSlug: string
  role: Role
  createdAt: string
}

type UserProfileView = {
  id: string
  email: string
  name: string
  avatarUrl: string | null
  jobTitle: string | null
  phone: string | null
  isActive: boolean
  hasPassword?: boolean
  createdAt: string
  updatedAt: string
  memberships?: UserMembershipView[]
}

type PaginatedUsersResponse = {
  items: UserProfileView[]
  total: number
  page: number
  limit: number
  totalPages: number
}

type UserFormState = {
  name: string
  email: string
  jobTitle: string
  phone: string
  avatarUrl: string
  isActive: boolean
  role: Role
}

const EMPTY_FORM: UserFormState = {
  name: '',
  email: '',
  jobTitle: '',
  phone: '',
  avatarUrl: '',
  isActive: true,
  role: 'VIEWER',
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
/* HTTP & Helpers                                                             */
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

function normalizeRole(value: unknown): Role | null {
  if (typeof value !== 'string') return null
  const upper = value.toUpperCase()
  if (ROLES.includes(upper as Role)) {
    return upper as Role
  }
  return null
}

function getUserOrgRole(user: UserProfileView, orgId: string): Role | null {
  const match = user.memberships?.find((m) => m.organizationId === orgId)
  return normalizeRole(match?.role) ?? null
}

function userToForm(user: UserProfileView, orgId: string): UserFormState {
  return {
    name: user.name ?? '',
    email: user.email ?? '',
    jobTitle: user.jobTitle ?? '',
    phone: user.phone ?? '',
    avatarUrl: user.avatarUrl ?? '',
    isActive: user.isActive ?? true,
    role: getUserOrgRole(user, orgId) ?? 'VIEWER',
  }
}

function getInitials(name: string, email?: string): string {
  const words = (name || email || 'U')
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0) return 'U'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0]}${words[1][0]}`.toUpperCase()
}

/* -------------------------------------------------------------------------- */
/* User Page                                                                  */
/* -------------------------------------------------------------------------- */

function UserRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <UserPage />
    </LanguageCookieProvider>
  )
}

function UserPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }
  const queryClient = useQueryClient()

  const [currentUser, setCurrentUser] = useState<UserProfileView | null>(null)
  const [users, setUsers] = useState<UserProfileView[]>([])
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM)

  // Create new user modal/panel state
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newJobTitle, setNewJobTitle] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newRole, setNewRole] = useState<Role>('EDITOR')
  const [newAvatarUrl, setNewAvatarUrl] = useState('')
  const [creatingUser, setCreatingUser] = useState(false)

  // Password change state for selected user
  const [currentPassword, setCurrentPassword] = useState('')
  const [newUserPassword, setNewUserPassword] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  // Filters & UI state
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [avatarPreviewFailed, setAvatarPreviewFailed] = useState(false)
  const [statusToast, setToast] = useState<string | null>(null)

  const loadRequestId = useRef(0)
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null)
  const newAvatarFileInputRef = useRef<HTMLInputElement | null>(null)

  const syncCurrentUserCache = useCallback(
    async (updated: UserProfileView) => {
      if (currentUser?.id !== updated.id) return
      setCurrentUser((prev) => (prev ? { ...prev, ...updated } : updated))
      queryClient.setQueryData(meQuery.queryKey, (previous: unknown) => {
        if (!previous || typeof previous !== 'object') return previous
        return { ...(previous as Record<string, unknown>), ...updated }
      })
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
        queryClient.refetchQueries({ queryKey: meQuery.queryKey }),
      ])
    },
    [currentUser?.id, queryClient],
  )

  const currentUserRole = useMemo(() => {
    if (!currentUser) return null
    return getUserOrgRole(currentUser, orgId)
  }, [currentUser, orgId])

  const canManageOrgUsers =
    currentUserRole === null || ROLE_RANK[currentUserRole] >= ROLE_RANK.ADMIN

  const selectedUser = useMemo(() => {
    if (!selectedUserId) return currentUser
    return (
      users.find((u) => u.id === selectedUserId) ??
      (currentUser?.id === selectedUserId ? currentUser : currentUser)
    )
  }, [selectedUserId, users, currentUser])

  const canEditSelectedUser = useMemo(() => {
    if (!selectedUser) return false
    if (currentUser?.id === selectedUser.id) return true
    return canManageOrgUsers
  }, [selectedUser, currentUser, canManageOrgUsers])

  const loadUsersAndProfile = useCallback(async () => {
    const reqId = ++loadRequestId.current
    setLoading(true)
    setErrorMessage(null)

    try {
      const [meOutcome, listOutcome] = await Promise.allSettled([
        request<UserProfileView | { user?: UserProfileView }>('/users/me'),
        request<PaginatedUsersResponse | UserProfileView[]>(
          `/users?organizationId=${encodeURIComponent(orgId)}&limit=100`,
        ),
      ])

      if (reqId !== loadRequestId.current) return

      let resolvedMe: UserProfileView | null = null
      if (meOutcome.status === 'fulfilled' && meOutcome.value) {
        const raw = meOutcome.value
        resolvedMe =
          typeof raw === 'object' && 'user' in raw && raw.user
            ? raw.user
            : (raw as UserProfileView)
        setCurrentUser(resolvedMe)
      }

      let resolvedList: UserProfileView[] = []
      if (listOutcome.status === 'fulfilled' && listOutcome.value) {
        resolvedList = Array.isArray(listOutcome.value)
          ? listOutcome.value
          : (listOutcome.value.items ?? [])
      }

      if (resolvedMe && !resolvedList.some((u) => u.id === resolvedMe!.id)) {
        resolvedList = [resolvedMe, ...resolvedList]
      }

      setUsers(resolvedList)

      const targetUser =
        resolvedList.find((u) => u.id === selectedUserId) ??
        resolvedMe ??
        resolvedList[0] ??
        null

      if (targetUser) {
        setSelectedUserId(targetUser.id)
        setForm(userToForm(targetUser, orgId))
        setAvatarPreviewFailed(false)
      }
    } catch (error) {
      if (reqId !== loadRequestId.current) return
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(
          t('Unable to load user profile and organization users.'),
        )
      }
    } finally {
      if (reqId === loadRequestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, selectedUserId, t])

  useEffect(() => {
    void loadUsersAndProfile()
    return () => {
      loadRequestId.current += 1
    }
  }, [loadUsersAndProfile])

  useEffect(() => {
    if (!statusToast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [statusToast])

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return users
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.jobTitle ?? '').toLowerCase().includes(q),
    )
  }, [users, searchQuery])

  const selectUserForEditing = (user: UserProfileView) => {
    setSelectedUserId(user.id)
    setForm(userToForm(user, orgId))
    setAvatarPreviewFailed(false)
    setErrorMessage(null)
    setCurrentPassword('')
    setNewUserPassword('')
  }

  const readFileAsDataUri = (
    file: File,
    onSuccess: (dataUri: string) => void,
  ) => {
    if (!ACCEPTED_AVATAR_MIME_TYPES.has(file.type.toLowerCase())) {
      setErrorMessage(
        t(
          'Unsupported photo format. Please use PNG, JPEG, WebP, GIF, or SVG.',
        ),
      )
      return
    }
    if (file.size > LIMITS.avatarFileBytes) {
      setErrorMessage(t('Profile photo must be 2 MB or smaller.'))
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      if (!result || result.length > LIMITS.avatarUrl) {
        setErrorMessage(t('Unable to process the selected photo.'))
        return
      }
      setErrorMessage(null)
      onSuccess(result)
    }
    reader.onerror = () => {
      setErrorMessage(t('Failed to read the selected photo file.'))
    }
    reader.readAsDataURL(file)
  }

  const handleSelectedAvatarFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !selectedUser || !canEditSelectedUser) return

    if (!ACCEPTED_AVATAR_MIME_TYPES.has(file.type.toLowerCase())) {
      setErrorMessage(
        t(
          'Unsupported photo format. Please use PNG, JPEG, WebP, GIF, or SVG.',
        ),
      )
      return
    }
    if (file.size > LIMITS.avatarFileBytes) {
      setErrorMessage(t('Profile photo must be 2 MB or smaller.'))
      return
    }

    setUploadingPhoto(true)
    setErrorMessage(null)

    try {
      const formData = new FormData()
      formData.append('file', file)

      const endpoint =
        currentUser?.id === selectedUser.id
          ? '/users/me/avatar/upload'
          : `/users/${encodeURIComponent(selectedUser.id)}/avatar/upload`

      const updated = await request<UserProfileView>(endpoint, {
        method: 'POST',
        body: formData,
      })

      setUsers((prev) =>
        prev.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        ),
      )
      await syncCurrentUserCache(updated)
      setForm((prev) => ({ ...prev, avatarUrl: updated.avatarUrl ?? '' }))
      setAvatarPreviewFailed(false)
      setToast(t('Profile photo uploaded.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to upload profile photo.'))
      }
    } finally {
      setUploadingPhoto(false)
    }
  }

  const handleRemoveSelectedAvatar = async () => {
    if (!selectedUser || !canEditSelectedUser || uploadingPhoto) return

    setUploadingPhoto(true)
    setErrorMessage(null)

    try {
      const endpoint =
        currentUser?.id === selectedUser.id
          ? '/users/me/avatar'
          : `/users/${encodeURIComponent(selectedUser.id)}/avatar`

      const updated = await request<UserProfileView>(endpoint, {
        method: 'DELETE',
      })

      setUsers((prev) =>
        prev.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        ),
      )
      await syncCurrentUserCache(updated)
      setForm((prev) => ({ ...prev, avatarUrl: '' }))
      setAvatarPreviewFailed(false)
      setToast(t('Profile photo removed.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to remove profile photo.'))
      }
    } finally {
      setUploadingPhoto(false)
    }
  }

  const handleSaveUserProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedUser || !canEditSelectedUser || saving) return

    const trimmedName = form.name.trim()
    const trimmedEmail = form.email.trim().toLowerCase()
    const trimmedAvatar = form.avatarUrl.trim()

    if (!trimmedName) {
      setErrorMessage(t('Full name is required.'))
      return
    }
    if (!trimmedEmail) {
      setErrorMessage(t('Email address is required.'))
      return
    }
    if (trimmedAvatar && !AVATAR_URL_OR_DATA_URI_REGEX.test(trimmedAvatar)) {
      setErrorMessage(
        t('Photo must be a valid HTTP/HTTPS URL or an uploaded image.'),
      )
      return
    }

    setSaving(true)
    setErrorMessage(null)

    try {
      const endpoint =
        currentUser?.id === selectedUser.id
          ? '/users/me'
          : `/users/${encodeURIComponent(selectedUser.id)}`

      let updated = await request<UserProfileView>(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          jobTitle: form.jobTitle.trim() || null,
          phone: form.phone.trim() || null,
          avatarUrl: trimmedAvatar || null,
          isActive: form.isActive,
        }),
      })

      if (canManageOrgUsers) {
        updated = await request<UserProfileView>(
          `/users/${encodeURIComponent(selectedUser.id)}/memberships`,
          {
            method: 'PUT',
            body: JSON.stringify({
              organizationId: orgId,
              role: form.role,
            }),
          },
        )
      }

      setUsers((prev) =>
        prev.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        ),
      )
      await syncCurrentUserCache(updated)
      setForm(userToForm(updated, orgId))
      setAvatarPreviewFailed(false)
      setToast(t('User profile saved.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to save user profile.'))
      }
    } finally {
      setSaving(false)
    }
  }

  const handleCreateUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canManageOrgUsers || creatingUser) return

    const trimmedName = newName.trim()
    const trimmedEmail = newEmail.trim().toLowerCase()
    const trimmedAvatar = newAvatarUrl.trim()

    if (!trimmedName || !trimmedEmail) {
      setErrorMessage(t('Name and email are required to create a user.'))
      return
    }
    if (trimmedAvatar && !AVATAR_URL_OR_DATA_URI_REGEX.test(trimmedAvatar)) {
      setErrorMessage(
        t('Photo must be a valid HTTP/HTTPS URL or an uploaded image.'),
      )
      return
    }

    setCreatingUser(true)
    setErrorMessage(null)

    try {
      const created = await request<UserProfileView>('/users', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          jobTitle: newJobTitle.trim() || null,
          phone: newPhone.trim() || null,
          password: newPassword.trim() || undefined,
          avatarUrl: trimmedAvatar || null,
          organizationId: orgId,
          role: newRole,
          isActive: true,
        }),
      })

      setUsers((prev) => [created, ...prev])
      setSelectedUserId(created.id)
      setForm(userToForm(created, orgId))
      setShowCreateForm(false)
      setNewName('')
      setNewEmail('')
      setNewJobTitle('')
      setNewPhone('')
      setNewPassword('')
      setNewAvatarUrl('')
      setNewRole('EDITOR')
      setToast(t('User created and added to organization.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to create user.'))
      }
    } finally {
      setCreatingUser(false)
    }
  }

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedUser || !canEditSelectedUser || changingPassword) return

    if (
      newUserPassword.length < LIMITS.passwordMin ||
      newUserPassword.length > LIMITS.passwordMax
    ) {
      setErrorMessage(
        t(
          'New password must be between {{min}} and {{max}} characters.',
          {
            min: LIMITS.passwordMin,
            max: LIMITS.passwordMax,
          },
        ),
      )
      return
    }

    setChangingPassword(true)
    setErrorMessage(null)

    try {
      await request<{ success: true }>(
        `/users/${encodeURIComponent(selectedUser.id)}/password`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            ...(currentPassword.trim()
              ? { currentPassword: currentPassword.trim() }
              : {}),
            newPassword: newUserPassword,
          }),
        },
      )

      setCurrentPassword('')
      setNewUserPassword('')
      setToast(t('Password updated.'))
    } catch (error) {
      if (isApiError(error)) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage(t('Unable to update password.'))
      }
    } finally {
      setChangingPassword(false)
    }
  }

  const trimmedPreviewUrl = form.avatarUrl.trim()
  const showAvatarImage = Boolean(trimmedPreviewUrl) && !avatarPreviewFailed

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('Users & Profile')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Manage user profiles, profile photos, passwords, and organization access roles.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* <LanguageCookieSwitcher showLabel align="right" /> */}

          <button
            type="button"
            onClick={() => void loadUsersAndProfile()}
            disabled={loading}
            className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            {loading ? t('Refreshing...') : t('Refresh')}
          </button>

          {canManageOrgUsers && (
            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {showCreateForm ? t('Close New User') : t('+ Add User')}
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

      {showCreateForm && canManageOrgUsers && (
        <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-5 dark:border-blue-900/60 dark:bg-blue-950/20">
          <h2 className="mb-4 text-base font-semibold">
            {t('Create New User')}
          </h2>
          <form
            onSubmit={handleCreateUser}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <label className="block text-xs">
              <span className="mb-1 block font-medium">
                {t('Full Name *')}
              </span>
              <input
                value={newName}
                maxLength={LIMITS.name}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('Jane Doe')}
                required
                className={fieldClass}
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">{t('Email *')}</span>
              <input
                type="email"
                value={newEmail}
                maxLength={LIMITS.email}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="jane.doe@company.com"
                required
                className={fieldClass}
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">
                {t('Organization Role')}
              </span>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as Role)}
                className={fieldClass}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t(r)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">{t('Job Title')}</span>
              <input
                value={newJobTitle}
                maxLength={LIMITS.jobTitle}
                onChange={(e) => setNewJobTitle(e.target.value)}
                placeholder={t('Analytics Engineer')}
                className={fieldClass}
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">{t('Phone')}</span>
              <input
                value={newPhone}
                maxLength={LIMITS.phone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="+1 555 010 9999"
                className={fieldClass}
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium">
                {t('Initial Password (Optional)')}
              </span>
              <input
                type="password"
                value={newPassword}
                minLength={LIMITS.passwordMin}
                maxLength={LIMITS.passwordMax}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('Min. 8 characters')}
                className={fieldClass}
              />
            </label>

            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <label className="block text-xs">
                <span className="mb-1 block font-medium">
                  {t('Profile Photo URL (or Upload File)')}
                </span>
                <input
                  value={
                    newAvatarUrl.startsWith('data:image/') ? '' : newAvatarUrl
                  }
                  onChange={(e) => setNewAvatarUrl(e.target.value)}
                  placeholder={
                    newAvatarUrl.startsWith('data:image/')
                      ? t('Uploaded image selected')
                      : 'https://example.com/avatar.png'
                  }
                  className={fieldClass}
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={newAvatarFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    readFileAsDataUri(file, (dataUri) =>
                      setNewAvatarUrl(dataUri),
                    )
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => newAvatarFileInputRef.current?.click()}
                  className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  {t('Choose photo file')}
                </button>
                {newAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => setNewAvatarUrl('')}
                    className="rounded-md border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                  >
                    {t('Clear photo')}
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-md border border-neutral-300 px-4 py-2 text-xs font-medium dark:border-neutral-700"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={creatingUser}
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {creatingUser ? t('Creating...') : t('Create User')}
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading user directory...')}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Users List Sidebar */}
          <aside className="space-y-3 rounded-lg border border-neutral-200 p-4 lg:col-span-4 dark:border-neutral-800">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              {t('Organization Users ({{count}})', {
                count: filteredUsers.length,
              })}
            </h2>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('Search by name, email, or title...')}
              className={fieldClass}
            />

            {filteredUsers.length === 0 ? (
              <p className="py-6 text-center text-xs text-neutral-500">
                {t('No users found.')}
              </p>
            ) : (
              <ul className="max-h-136 space-y-2 overflow-y-auto pr-1">
                {filteredUsers.map((user) => {
                  const isSelected = selectedUser?.id === user.id
                  const roleInOrg = getUserOrgRole(user, orgId)
                  const avatarSrc = user.avatarUrl?.trim() || ''

                  return (
                    <li key={user.id}>
                      <button
                        type="button"
                        onClick={() => selectUserForEditing(user)}
                        className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                            : 'border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900/60'
                        }`}
                      >
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800">
                          {avatarSrc ? (
                            <img
                              src={avatarSrc}
                              alt={t('{{name}} photo', { name: user.name })}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                              {getInitials(user.name, user.email)}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">
                              {user.name}
                            </span>
                            {currentUser?.id === user.id && (
                              <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                                {t('You')}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-neutral-500">
                            {user.email}
                          </p>
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-500">
                            {roleInOrg && (
                              <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                                {t(roleInOrg)}
                              </span>
                            )}
                            <span>
                              {user.isActive ? t('Active') : t('Inactive')}
                            </span>
                          </div>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </aside>

          {/* Selected User Profile, Photo & Credentials Editor */}
          <div className="space-y-6 lg:col-span-8">
            {selectedUser ? (
              <>
                {/* Photo & Header Card */}
                <section className="flex flex-wrap items-center gap-6 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800">
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800">
                    {showAvatarImage ? (
                      <img
                        src={trimmedPreviewUrl}
                        alt={t('{{name}} profile photo', {
                          name: form.name.trim() || selectedUser.name,
                        })}
                        onError={() => setAvatarPreviewFailed(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xl font-semibold text-neutral-600 dark:text-neutral-300">
                        {getInitials(
                          form.name || selectedUser.name,
                          form.email || selectedUser.email,
                        )}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <h2 className="truncate text-xl font-semibold">
                        {form.name.trim() || selectedUser.name}
                      </h2>
                      <p className="truncate text-sm text-neutral-500">
                        {form.email.trim() || selectedUser.email}
                        {form.jobTitle.trim() ? ` · ${form.jobTitle.trim()}` : ''}
                      </p>
                    </div>

                    {canEditSelectedUser && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          ref={avatarFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                          onChange={(e) =>
                            void handleSelectedAvatarFileChange(e)
                          }
                          className="hidden"
                        />

                        <button
                          type="button"
                          disabled={uploadingPhoto || saving}
                          onClick={() => avatarFileInputRef.current?.click()}
                          className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          {uploadingPhoto
                            ? t('Uploading...')
                            : t('Upload photo')}
                        </button>

                        {trimmedPreviewUrl && (
                          <button
                            type="button"
                            disabled={uploadingPhoto || saving}
                            onClick={() => void handleRemoveSelectedAvatar()}
                            className="rounded-md border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                          >
                            {t('Remove photo')}
                          </button>
                        )}

                        <span className="text-xs text-neutral-500">
                          {t('PNG, JPEG, WebP, GIF, or SVG up to 2 MB.')}
                        </span>
                      </div>
                    )}
                  </div>
                </section>

                {/* Profile Details Form */}
                <form
                  onSubmit={handleSaveUserProfile}
                  className="space-y-5 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
                >
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                    {t('Profile Information')}
                  </h3>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium">
                        {t('Full Name *')}
                      </span>
                      <input
                        value={form.name}
                        maxLength={LIMITS.name}
                        disabled={!canEditSelectedUser || saving}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, name: e.target.value }))
                        }
                        required
                        className={fieldClass}
                      />
                    </label>

                    <label className="block text-sm">
                      <span className="mb-1 block font-medium">
                        {t('Email *')}
                      </span>
                      <input
                        type="email"
                        value={form.email}
                        maxLength={LIMITS.email}
                        disabled={!canEditSelectedUser || saving}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            email: e.target.value,
                          }))
                        }
                        required
                        className={fieldClass}
                      />
                    </label>

                    <label className="block text-sm">
                      <span className="mb-1 block font-medium">
                        {t('Job Title')}
                      </span>
                      <input
                        value={form.jobTitle}
                        maxLength={LIMITS.jobTitle}
                        disabled={!canEditSelectedUser || saving}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            jobTitle: e.target.value,
                          }))
                        }
                        placeholder={t('Senior Data Engineer')}
                        className={fieldClass}
                      />
                    </label>

                    <label className="block text-sm">
                      <span className="mb-1 block font-medium">
                        {t('Phone')}
                      </span>
                      <input
                        value={form.phone}
                        maxLength={LIMITS.phone}
                        disabled={!canEditSelectedUser || saving}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            phone: e.target.value,
                          }))
                        }
                        placeholder="+48 000 000 000"
                        className={fieldClass}
                      />
                    </label>

                    <label className="block text-sm sm:col-span-2">
                      <span className="mb-1 block font-medium">
                        {t('Photo URL')}
                      </span>
                      <input
                        value={
                          form.avatarUrl.startsWith('data:image/')
                            ? ''
                            : form.avatarUrl
                        }
                        disabled={!canEditSelectedUser || saving}
                        onChange={(e) => {
                          setAvatarPreviewFailed(false)
                          setForm((prev) => ({
                            ...prev,
                            avatarUrl: e.target.value,
                          }))
                        }}
                        placeholder={
                          form.avatarUrl.startsWith('data:image/')
                            ? t('Uploaded image active (paste a URL to replace)')
                            : 'https://example.com/photo.jpg'
                        }
                        className={fieldClass}
                      />
                    </label>

                    {canManageOrgUsers && (
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium">
                          {t('Role in Organization')}
                        </span>
                        <select
                          value={form.role}
                          disabled={saving}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              role: e.target.value as Role,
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
                    )}

                    <div className="flex items-end pb-1">
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={form.isActive}
                          disabled={!canManageOrgUsers || saving}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              isActive: e.target.checked,
                            }))
                          }
                        />
                        <span>{t('Account active')}</span>
                      </label>
                    </div>
                  </div>

                  {canEditSelectedUser && (
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => selectUserForEditing(selectedUser)}
                        className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {t('Reset')}
                      </button>

                      <button
                        type="submit"
                        disabled={saving}
                        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {saving ? t('Saving...') : t('Save profile')}
                      </button>
                    </div>
                  )}
                </form>

                {/* Password Update Form */}
                {canEditSelectedUser && (
                  <form
                    onSubmit={handleChangePassword}
                    className="space-y-4 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
                  >
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                      {t('Password')}
                    </h3>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium">
                          {t('Current Password (Optional for Admin Reset)')}
                        </span>
                        <input
                          type="password"
                          value={currentPassword}
                          disabled={changingPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="••••••••"
                          className={fieldClass}
                        />
                      </label>
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium">
                          {t('New Password *')}
                        </span>
                        <input
                          type="password"
                          value={newUserPassword}
                          minLength={LIMITS.passwordMin}
                          maxLength={LIMITS.passwordMax}
                          disabled={changingPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                          placeholder={t('Min. 8 characters')}
                          required
                          className={fieldClass}
                        />
                      </label>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={changingPassword || !newUserPassword.trim()}
                        className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {changingPassword
                          ? t('Updating...')
                          : t('Update password')}
                      </button>
                    </div>
                  </form>
                )}
              </>
            ) : (
              <div className="rounded-lg border border-neutral-200 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800">
                {t('Select a user from the list to view or edit their profile.')}
              </div>
            )}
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