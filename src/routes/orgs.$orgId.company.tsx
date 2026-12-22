// src/routes/orgs.$orgId.company.tsx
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
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/company')({
  component: CompanyRouteComponent,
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
  name: 200,
  legalName: 240,
  website: 500,
  industry: 160,
  taxId: 80,
  description: 2000,
  logoUrl: 2_000_000,
  logoFileBytes: 1_200_000,
} as const

const ACCEPTED_LOGO_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
  'image/gif',
])

const LOGO_URL_OR_DATA_URI_REGEX =
  /^(https?:\/\/[^\s/$.?#].[^\s]*|data:image\/(png|jpeg|jpg|webp|svg\+xml|gif);base64,[A-Za-z0-9+/=]+)$/i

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

type CompanyProfile = {
  id: string | null
  organizationId: string
  name: string
  logoUrl: string | null
  legalName: string | null
  website: string | null
  industry: string | null
  taxId: string | null
  description: string | null
  createdAt: string | null
  updatedAt: string | null
}

type MemberRecord = {
  id: string
  userId: string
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

type CompanyFormState = {
  name: string
  logoUrl: string
  legalName: string
  website: string
  industry: string
  taxId: string
  description: string
}

const EMPTY_FORM: CompanyFormState = {
  name: '',
  logoUrl: '',
  legalName: '',
  website: '',
  industry: '',
  taxId: '',
  description: '',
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

function profileToForm(profile: CompanyProfile): CompanyFormState {
  return {
    name: profile.name ?? '',
    logoUrl: profile.logoUrl ?? '',
    legalName: profile.legalName ?? '',
    website: profile.website ?? '',
    industry: profile.industry ?? '',
    taxId: profile.taxId ?? '',
    description: profile.description ?? '',
  }
}

function formatTimestamp(iso: string | null): string | null {
  if (!iso) {
    return null
  }

  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return null
  }

  return date.toLocaleString(i18n.resolvedLanguage || undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function getInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0) {
    return 'CO'
  }

  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase()
  }

  return `${words[0][0]}${words[1][0]}`.toUpperCase()
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* -------------------------------------------------------------------------- */
/* Company page                                                               */
/* -------------------------------------------------------------------------- */

function CompanyRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <CompanyPage />
    </LanguageCookieProvider>
  )
}

function CompanyPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [profile, setProfile] = useState<CompanyProfile | null>(null)
  const [form, setForm] = useState<CompanyFormState>(EMPTY_FORM)
  const [role, setRole] = useState<Role | null>(null)
  const [roleResolved, setRoleResolved] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false)
  const [statusToast, setStatusToast] = useState<string | null>(null)

  const requestId = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const canManage =
    !roleResolved || role === null || ROLE_RANK[role] >= ROLE_RANK.ADMIN

  const loadCompany = useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setLoadError(null)

    try {
      const [companyOutcome, membersOutcome, meOutcome] =
        await Promise.allSettled([
          request<CompanyProfile>(
            `/organizations/${encodeURIComponent(orgId)}/company`,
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

      if (companyOutcome.status === 'rejected') {
        throw companyOutcome.reason
      }

      const loaded = companyOutcome.value
      setProfile(loaded)
      setForm(profileToForm(loaded))
      setLogoPreviewFailed(false)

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
              'You do not have permission to view company information for this organization.',
            ),
          )
        } else if (error.status === 404) {
          setLoadError(t('Organization was not found.'))
        } else {
          setLoadError(error.message)
        }
      } else {
        setLoadError(
          t('An unexpected error occurred while loading company details.'),
        )
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false)
      }
    }
  }, [orgId, t])

  useEffect(() => {
    void loadCompany()

    return () => {
      requestId.current += 1
    }
  }, [loadCompany])

  useEffect(() => {
    if (!statusToast) {
      return
    }

    const timeout = window.setTimeout(() => {
      setStatusToast(null)
    }, 3500)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [statusToast])

  const isDirty = useMemo(() => {
    if (!profile) {
      return false
    }

    const baseline = profileToForm(profile)
    return (
      form.name !== baseline.name ||
      form.logoUrl !== baseline.logoUrl ||
      form.legalName !== baseline.legalName ||
      form.website !== baseline.website ||
      form.industry !== baseline.industry ||
      form.taxId !== baseline.taxId ||
      form.description !== baseline.description
    )
  }, [profile, form])

  const handleLogoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) {
      return
    }

    if (!ACCEPTED_LOGO_MIME_TYPES.has(file.type)) {
      setFormError(
        t(
          'Unsupported logo format. Please upload a PNG, JPEG, WebP, SVG, or GIF image.',
        ),
      )
      return
    }

    if (file.size > LIMITS.logoFileBytes) {
      setFormError(t('Logo image file must be smaller than 1.2 MB.'))
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      if (!result) {
        setFormError(t('Failed to read the selected logo image.'))
        return
      }

      if (result.length > LIMITS.logoUrl) {
        setFormError(
          t('Encoded logo image exceeds the maximum allowed payload size.'),
        )
        return
      }

      setFormError(null)
      setLogoPreviewFailed(false)
      setForm((previous) => ({ ...previous, logoUrl: result }))
    }
    reader.onerror = () => {
      setFormError(t('Unable to read the selected logo file.'))
    }
    reader.readAsDataURL(file)
  }

  const handleClearLogo = () => {
    setFormError(null)
    setLogoPreviewFailed(false)
    setForm((previous) => ({ ...previous, logoUrl: '' }))
  }

  const handleReset = () => {
    if (!profile) {
      return
    }
    setFormError(null)
    setLogoPreviewFailed(false)
    setForm(profileToForm(profile))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (saving || !canManage) {
      return
    }

    const trimmedName = form.name.trim()
    const trimmedLogo = form.logoUrl.trim()
    const trimmedLegalName = form.legalName.trim()
    const trimmedWebsite = form.website.trim()
    const trimmedIndustry = form.industry.trim()
    const trimmedTaxId = form.taxId.trim()
    const trimmedDescription = form.description.trim()

    if (!trimmedName) {
      setFormError(t('Company name is required.'))
      return
    }

    if (trimmedName.length > LIMITS.name) {
      setFormError(
        t('Company name must be at most {{max}} characters.', {
          max: LIMITS.name,
        }),
      )
      return
    }

    if (trimmedLogo) {
      if (trimmedLogo.length > LIMITS.logoUrl) {
        setFormError(t('Logo URL or data URI exceeds maximum length.'))
        return
      }
      if (!LOGO_URL_OR_DATA_URI_REGEX.test(trimmedLogo)) {
        setFormError(
          t(
            'Logo must be a valid HTTP/HTTPS URL or an uploaded PNG, JPEG, WebP, SVG, or GIF image.',
          ),
        )
        return
      }
    }

    if (trimmedLegalName.length > LIMITS.legalName) {
      setFormError(
        t('Legal name must be at most {{max}} characters.', {
          max: LIMITS.legalName,
        }),
      )
      return
    }

    if (trimmedWebsite.length > LIMITS.website) {
      setFormError(
        t('Website URL must be at most {{max}} characters.', {
          max: LIMITS.website,
        }),
      )
      return
    }

    if (trimmedIndustry.length > LIMITS.industry) {
      setFormError(
        t('Industry must be at most {{max}} characters.', {
          max: LIMITS.industry,
        }),
      )
      return
    }

    if (trimmedTaxId.length > LIMITS.taxId) {
      setFormError(
        t('Tax / registration ID must be at most {{max}} characters.', {
          max: LIMITS.taxId,
        }),
      )
      return
    }

    if (trimmedDescription.length > LIMITS.description) {
      setFormError(
        t('Description must be at most {{max}} characters.', {
          max: LIMITS.description,
        }),
      )
      return
    }

    setSaving(true)
    setFormError(null)

    try {
      const saved = await request<CompanyProfile>(
        `/organizations/${encodeURIComponent(orgId)}/company`,
        {
          method: 'PUT',
          body: JSON.stringify({
            name: trimmedName,
            logoUrl: trimmedLogo || null,
            legalName: trimmedLegalName || null,
            website: trimmedWebsite || null,
            industry: trimmedIndustry || null,
            taxId: trimmedTaxId || null,
            description: trimmedDescription || null,
          }),
        },
      )

      setProfile(saved)
      setForm(profileToForm(saved))
      setLogoPreviewFailed(false)
      setStatusToast(t('Company profile saved.'))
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
              'Administrator access is required to update company settings.',
            ),
          )
        } else {
          setFormError(error.message)
        }
      } else {
        setFormError(
          t('An unexpected error occurred while saving company info.'),
        )
      }
    } finally {
      setSaving(false)
    }
  }

  const trimmedLogoPreview = form.logoUrl.trim()
  const showImagePreview = Boolean(trimmedLogoPreview) && !logoPreviewFailed
  const lastUpdatedText = formatTimestamp(profile?.updatedAt ?? null)

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-4xl p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('Company Profile')}</h1>

          <p className="mt-1 max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Configure your company name, brand logo, and corporate details for this organization.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {lastUpdatedText && (
            <span className="text-xs text-neutral-500">
              {t('Last updated')}: {lastUpdatedText}
            </span>
          )}
        </div>
      </header>

      {loading && (
        <p className="py-12 text-center text-sm text-neutral-500">
          {t('Loading company profile...')}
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
            onClick={() => void loadCompany()}
            className="mt-2 font-medium underline"
          >
            {t('Try again')}
          </button>
        </div>
      )}

      {!loading && !loadError && profile && (
        <div className="space-y-6">
          {/* Live Brand Preview Card */}
          <section
            aria-label={t('Company brand preview')}
            className="flex flex-wrap items-center gap-6 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
          >
            <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 p-2 sm:h-32 sm:w-32 dark:border-neutral-700 dark:bg-neutral-800">
              {showImagePreview ? (
                <img
                  src={trimmedLogoPreview}
                  alt={t('{{name}} logo', {
                    name: form.name.trim() || t('Company'),
                  })}
                  onError={() => setLogoPreviewFailed(true)}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-2xl font-semibold text-neutral-600 dark:text-neutral-300">
                  {getInitials(form.name)}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="truncate text-xl font-semibold">
                {form.name.trim() || t('Company Name')}
              </h2>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-600 dark:text-neutral-400">
                {form.legalName.trim() && <span>{form.legalName.trim()}</span>}
                {form.industry.trim() && (
                  <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                    {form.industry.trim()}
                  </span>
                )}
                {form.website.trim() && (
                  <span className="truncate font-mono text-xs text-blue-600 dark:text-blue-400">
                    {form.website.trim()}
                  </span>
                )}
              </div>
            </div>
          </section>
          {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
          {!canManage && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t(
                'You have read-only access. Organization administrators or owners can edit company information.',
              )}
            </div>
          )}

          {/* Company Settings Form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
          >
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('Company Name *')}
                </span>
                <input
                  value={form.name}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      name: event.target.value,
                    }))
                  }
                  maxLength={LIMITS.name}
                  disabled={!canManage || saving}
                  placeholder={t('Acme Data Governance')}
                  required
                  className={fieldClass}
                />
              </label>

              {/* Logo URL + File Upload */}
              <div className="space-y-2 sm:col-span-2">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">
                    {t('Company Logo (URL or Uploaded Image)')}
                  </span>
                  <input
                    value={
                      form.logoUrl.startsWith('data:image/')
                        ? ''
                        : form.logoUrl
                    }
                    onChange={(event) => {
                      setLogoPreviewFailed(false)
                      setForm((previous) => ({
                        ...previous,
                        logoUrl: event.target.value,
                      }))
                    }}
                    disabled={!canManage || saving}
                    placeholder={
                      form.logoUrl.startsWith('data:image/')
                        ? t(
                            'Uploaded image selected (paste a URL here to replace)',
                          )
                        : 'https://example.com/logo.png'
                    }
                    className={fieldClass}
                  />
                </label>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                      onChange={handleLogoFileChange}
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      {t('Upload logo image')}
                    </button>

                    {trimmedLogoPreview && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleClearLogo}
                        className="rounded-md border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                      >
                        {t('Remove logo')}
                      </button>
                    )}

                    <span className="text-xs text-neutral-500">
                      {t('PNG, JPEG, WebP, SVG, or GIF up to 1.2 MB.')}
                    </span>
                  </div>
                )}

                {logoPreviewFailed && trimmedLogoPreview && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {t(
                      'The logo preview could not be rendered from this URL. Verify that the image URL is publicly accessible.',
                    )}
                  </p>
                )}
              </div>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Legal Entity Name')}
                </span>
                <input
                  value={form.legalName}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      legalName: event.target.value,
                    }))
                  }
                  maxLength={LIMITS.legalName}
                  disabled={!canManage || saving}
                  placeholder={t('Acme Data Governance Ltd.')}
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">{t('Industry')}</span>
                <input
                  value={form.industry}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      industry: event.target.value,
                    }))
                  }
                  maxLength={LIMITS.industry}
                  disabled={!canManage || saving}
                  placeholder={t('Enterprise Analytics & AI')}
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">{t('Website')}</span>
                <input
                  value={form.website}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      website: event.target.value,
                    }))
                  }
                  maxLength={LIMITS.website}
                  disabled={!canManage || saving}
                  placeholder="https://acme.example.com"
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Tax / Registration ID')}
                </span>
                <input
                  value={form.taxId}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      taxId: event.target.value,
                    }))
                  }
                  maxLength={LIMITS.taxId}
                  disabled={!canManage || saving}
                  placeholder="12.345.678/0001-99"
                  className={fieldClass}
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('Description')}
                </span>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      description: event.target.value,
                    }))
                  }
                  maxLength={LIMITS.description}
                  disabled={!canManage || saving}
                  placeholder={t(
                    'Brief overview of your company and analytics governance scope.',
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
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={!isDirty || saving}
                  onClick={handleReset}
                  className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  {t('Discard changes')}
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {saving ? t('Saving...') : t('Save company profile')}
                </button>
              </div>
            )}
          </form>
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
