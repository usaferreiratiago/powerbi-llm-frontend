// src/routes/orgs.$orgId.okta.tsx
import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/okta')({
  component: OrgOktaRouteComponent,
})

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const PRODUCTION_API_BASE_URL = 'https://powerbi-llm.vercel.app/api/v1'

function resolveApiBaseUrl(): string {
  const envBase =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim()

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
const TOKEN_STORAGE_KEY = 'pbi-llm.token'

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

type OktaTenantConfigResponse = {
  organizationId: string
  configured: boolean
  source: 'database' | 'environment'
  issuer: string | null
  clientId: string | null
  hasClientSecret: boolean
  clientSecretHint: string | null
  redirectUri: string | null
  scopes: string
  isActive: boolean
  updatedAt: string | null
}

type OktaAuthorizeResponse = {
  authorizationUrl: string
  organizationId: string | null
}

type OktaCallbackResponse = {
  accessToken?: string
  tokenType?: string
  organizationId?: string | null
  linked?: boolean
  message?: string
  user?: {
    id: string
    email: string
    name: string
  }
}

type StatusBanner = {
  type: 'info' | 'success' | 'error'
  message: string
}

class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/* -------------------------------------------------------------------------- */
/* Session & HTTP helpers                                                     */
/* -------------------------------------------------------------------------- */

function getStoredToken(): string | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

function setStoredToken(token: string): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } catch {
    // Ignore storage write restrictions.
  }
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') {
    return fallback
  }
  const parsed = body as ApiErrorResponse
  if (Array.isArray(parsed.message)) {
    return parsed.message.join(', ')
  }
  if (typeof parsed.message === 'string' && parsed.message.trim()) {
    return parsed.message
  }
  if (typeof parsed.error === 'string' && parsed.error.trim()) {
    return parsed.error
  }
  return fallback
}

async function apiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'PUT'; body?: unknown; requireAuth?: boolean } = {},
): Promise<T> {
  const headers = new Headers({
    Accept: 'application/json',
  })

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }

  const token = getStoredToken()
  if (options.requireAuth && !token) {
    throw new ApiError(
      401,
      tNonHook(
        'You must be signed in to manage organization settings or link an Okta account.',
      ),
    )
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: token ? 'omit' : 'include',
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(
      0,
      tNonHook(
        'Unable to reach the backend API. Verify that the server is running and CORS allows this origin.',
      ),
    )
  }

  const contentType = response.headers.get('content-type') ?? ''
  const body: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null)

  if (!response.ok) {
    throw new ApiError(
      response.status,
      extractErrorMessage(
        body,
        response.statusText ||
          tNonHook('Request failed with status {{status}}.', {
            status: response.status,
          }),
      ),
    )
  }

  return body as T
}

/* -------------------------------------------------------------------------- */
/* Route component                                                            */
/* -------------------------------------------------------------------------- */

function OrgOktaRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <OrgOktaPage />
    </LanguageCookieProvider>
  )
}

function OrgOktaPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [config, setConfig] = useState<OktaTenantConfigResponse | null>(null)
  const [issuer, setIssuer] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [redirectUri, setRedirectUri] = useState('')
  const [scopes, setScopes] = useState('openid profile email')
  const [isActive, setIsActive] = useState(true)

  const [savingConfig, setSavingConfig] = useState(false)
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null)
  const [callbackResult, setCallbackResult] =
    useState<OktaCallbackResponse | null>(null)
  const [loadingAction, setLoadingAction] = useState<
    'login' | 'link' | 'callback' | null
  >(null)
  const [banner, setBanner] = useState<StatusBanner | null>(null)
  const [hasSessionToken, setHasSessionToken] = useState<boolean>(() =>
    Boolean(getStoredToken()),
  )

  const loadTenantConfig = useCallback(async () => {
    if (!getStoredToken()) {
      return
    }
    try {
      const data = await apiRequest<OktaTenantConfigResponse>(
        `/organizations/${encodeURIComponent(orgId)}/okta/config`,
        { requireAuth: true },
      )
      setConfig(data)
      setIssuer(data.issuer ?? '')
      setClientId(data.clientId ?? '')
      setRedirectUri(data.redirectUri ?? '')
      setScopes(data.scopes || 'openid profile email')
      setIsActive(data.isActive)
    } catch {
      // Keep form editable if config is not readable yet.
    }
  }, [orgId])

  const handleSaveConfig = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingConfig(true)
    setBanner(null)

    try {
      const updated = await apiRequest<OktaTenantConfigResponse>(
        `/organizations/${encodeURIComponent(orgId)}/okta/config`,
        {
          method: 'PUT',
          requireAuth: true,
          body: {
            issuer: issuer.trim(),
            clientId: clientId.trim(),
            ...(clientSecret.trim()
              ? { clientSecret: clientSecret.trim() }
              : {}),
            redirectUri: redirectUri.trim(),
            scopes: scopes.trim(),
            isActive,
          },
        },
      )
      setConfig(updated)
      setClientSecret('')
      setBanner({
        type: 'success',
        message: t('Organization Okta configuration saved.'),
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to save organization Okta settings.'),
      })
    } finally {
      setSavingConfig(false)
    }
  }

  const startOktaFlow = useCallback(
    async (mode: 'login' | 'link', redirectImmediately: boolean) => {
      setLoadingAction(mode)
      setBanner(null)

      try {
        const params = new URLSearchParams({
          mode,
          organizationId: orgId,
        })
        if (issuer.trim()) {
          params.set('issuer', issuer.trim())
        }

        const endpoint =
          mode === 'link'
            ? `/auth/okta/link?${params.toString()}`
            : `/auth/okta/login?${params.toString()}`

        const data = await apiRequest<OktaAuthorizeResponse>(endpoint, {
          requireAuth: mode === 'link',
        })

        setAuthorizationUrl(data.authorizationUrl)

        if (redirectImmediately && typeof window !== 'undefined') {
          window.location.assign(data.authorizationUrl)
        } else {
          setBanner({
            type: 'info',
            message: t('Okta authorization URL generated.'),
          })
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : t('Unable to initiate Okta authentication.')
        setBanner({ type: 'error', message })
      } finally {
        setLoadingAction(null)
      }
    },
    [orgId, issuer, t],
  )

  const completeCallbackFromQuery = useCallback(
    async (searchParams: URLSearchParams) => {
      const code = searchParams.get('code')
      const state = searchParams.get('state')
      const error = searchParams.get('error')
      const errorDescription = searchParams.get('error_description')

      if (!code && !state && !error && !errorDescription) {
        return
      }

      setLoadingAction('callback')
      setBanner(null)

      try {
        const query = new URLSearchParams()
        if (code) query.set('code', code)
        if (state) query.set('state', state)
        if (error) query.set('error', error)
        if (errorDescription) query.set('error_description', errorDescription)

        const result = await apiRequest<OktaCallbackResponse>(
          `/auth/okta/callback?${query.toString()}`,
        )

        setCallbackResult(result)

        if (result.accessToken) {
          setStoredToken(result.accessToken)
          setHasSessionToken(true)
        }

        if (typeof window !== 'undefined') {
          window.history.replaceState({}, document.title, window.location.pathname)
        }

        setBanner({
          type: 'success',
          message: result.linked
            ? result.message || t('Okta account linked successfully.')
            : t('Signed in with Okta successfully.'),
        })
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : t('Okta callback verification failed.')
        setBanner({ type: 'error', message })
      } finally {
        setLoadingAction(null)
      }
    },
    [t],
  )

  useEffect(() => {
    void loadTenantConfig()
  }, [loadTenantConfig])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const params = new URLSearchParams(window.location.search)
    void completeCallbackFromQuery(params)
  }, [completeCallbackFromQuery])

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  const defaultRedirectUri = `${API_BASE_URL}/auth/okta/callback`

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-xs text-neutral-500">
            {t('Organization')}: {orgId}
          </p>
          <h1 className="text-2xl font-semibold">
            {t('Multi-Tenant Okta Single Sign-On (OIDC)')}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Configure per-organization Okta credentials and run SSO login or account linking for this tenant.',
            )}
          </p>
        </div>
      </header>
      {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border p-4 text-sm ${
            banner.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
              : banner.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                : 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200'
          }`}
        >
          {banner.message}
        </div>
      )}

      <section className="space-y-4 rounded-xl border border-neutral-200 p-6 dark:border-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">
              {t('Organization Okta Configuration')}
            </h2>
            <p className="text-xs text-neutral-500">
              {t('Source')}: {config?.source ?? t('environment')} ·{' '}
              {t('Secret')}:{' '}
              {config?.clientSecretHint ??
                (config?.hasClientSecret ? t('Configured') : t('Not set'))}
            </p>
          </div>
          <span className="rounded-full border border-neutral-300 px-3 py-1 font-mono text-xs dark:border-neutral-700">
            {t('Session Token')}:{' '}
            {hasSessionToken ? t('Present') : t('Not signed in')}
          </span>
        </div>

        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Okta Issuer URL')}
              </span>
              <input
                type="url"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder={t('https://your-org.okta.com/oauth2/default')}
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Okta Client ID')}
              </span>
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={t('0oa1234567890abcdef')}
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Okta Client Secret')}
              </span>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                autoComplete="off"
                placeholder={
                  config?.hasClientSecret
                    ? t('Saved (enter a new value to replace)')
                    : t('Enter Okta client secret')
                }
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Redirect URI')}
              </span>
              <input
                type="url"
                value={redirectUri}
                onChange={(e) => setRedirectUri(e.target.value)}
                placeholder={defaultRedirectUri}
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm sm:col-span-2">
              <span className="mb-1 block font-medium">
                {t('OIDC Scopes')}
              </span>
              <input
                value={scopes}
                onChange={(e) => setScopes(e.target.value)}
                placeholder={t('openid profile email')}
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="size-4 rounded border"
              />
              {t('Okta SSO active for this organization')}
            </label>

            <button
              type="submit"
              disabled={savingConfig || !hasSessionToken}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {savingConfig ? t('Saving...') : t('Save Okta Configuration')}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-4 rounded-xl border border-neutral-200 p-6 dark:border-neutral-800">
        <h2 className="text-base font-semibold">
          {t('Okta Authorization Flow')}
        </h2>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() => void startOktaFlow('login', true)}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {loadingAction === 'login'
              ? t('Redirecting...')
              : t('Sign in with Okta')}
          </button>

          <button
            type="button"
            disabled={loadingAction !== null || !hasSessionToken}
            onClick={() => void startOktaFlow('link', true)}
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {loadingAction === 'link'
              ? t('Redirecting...')
              : t('Link Okta to Current User')}
          </button>

          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() => void startOktaFlow('login', false)}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {t('Preview Login URL')}
          </button>
        </div>

        {authorizationUrl && (
          <div className="space-y-1 rounded-md border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <p className="text-xs font-medium text-neutral-500">
              {t('Generated Authorization URL')}
            </p>
            <p className="break-all font-mono text-xs">{authorizationUrl}</p>
          </div>
        )}
      </section>

      {callbackResult && (
        <section className="space-y-2 rounded-xl border border-neutral-200 p-6 dark:border-neutral-800">
          <h2 className="text-base font-semibold">
            {t('Latest Okta Callback Result')}
          </h2>
          <pre className="overflow-auto rounded-md bg-neutral-950 p-4 font-mono text-xs text-neutral-100">
            {JSON.stringify(callbackResult, null, 2)}
          </pre>
        </section>
      )}
    </main>
  )
}
