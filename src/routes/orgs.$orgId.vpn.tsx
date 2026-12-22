// src/routes/orgs.$orgId.vpn.tsx
import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'
import { session } from '@/lib/api'

export const Route = createFileRoute('/orgs/$orgId/vpn')({
  component: OrgVpnRouteComponent,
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

  const sessionUrl = session.getApiUrl()?.trim()
  const raw =
    envBase ||
    sessionUrl ||
    (import.meta.env.PROD
      ? PRODUCTION_API_BASE_URL
      : 'http://localhost:3000/api/v1')

  const trimmed = raw.replace(/\/+$/, '')

  if (/\/api\/v\d+$/i.test(trimmed)) {
    return trimmed
  }
  if (trimmed.endsWith('/api')) {
    return `${trimmed}/v1`
  }
  return `${trimmed}/api/v1`
}

const API_BASE_URL = resolveApiBaseUrl()

const DEFAULT_PROVIDERS: Array<{ code: string; label: string }> = [
  {
    code: 'FORTICLIENT_ZTNA',
    label: 'FortiClient VPN & Zero Trust Fabric Agent',
  },
  { code: 'FORTINET_EMS', label: 'Fortinet FortiClient EMS' },
  { code: 'CISCO_ANYCONNECT', label: 'Cisco Secure Client / AnyConnect' },
  { code: 'GLOBALPROTECT', label: 'Palo Alto GlobalProtect' },
  { code: 'ZSCALER_ZPA', label: 'Zscaler Private Access (ZPA)' },
  { code: 'TAILSCALE', label: 'Tailscale Mesh VPN' },
  { code: 'WIREGUARD', label: 'WireGuard' },
  { code: 'OPENVPN', label: 'OpenVPN' },
  { code: 'CUSTOM', label: 'Custom Enterprise VPN Gateway' },
]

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

type VpnProviderItem = {
  code: string
  label: string
}

type VpnConfigResponse = {
  organizationId: string
  configured: boolean
  source: 'database' | 'environment'
  provider: string
  displayName: string | null
  gatewayHost: string | null
  gatewayPort: number
  ztnaTelemetryUrl: string | null
  profileName: string | null
  realm: string | null
  authMethod: string
  clientId: string | null
  hasClientSecret: boolean
  clientSecretHint: string | null
  hasApiToken: boolean
  apiTokenHint: string | null
  allowedCidrs: string[]
  requireZtnaPosture: boolean
  healthCheckPath: string | null
  isActive: boolean
  lastTestedAt: string | null
  lastTestStatus: string | null
  lastTestLatencyMs: number | null
  updatedAt: string | null
}

type VpnTestResponse = {
  organizationId: string
  provider: string
  healthy: boolean
  status: string
  gateway: string | null
  cidrAllowed: boolean | null
  ztnaPostureVerified: boolean | null
  reachability: {
    reachable: boolean
    latencyMs: number
    error?: string
  } | null
  issues: string[]
}

type VpnSessionCheckResponse = {
  organizationId: string
  provider: string
  allowed: boolean
  isActive: boolean
  clientIp: string
  inAllowedCidr: boolean
  ztnaCompliant: boolean
  profileName: string | null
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
/* HTTP helpers                                                               */
/* -------------------------------------------------------------------------- */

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

function parseCidrsInput(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

async function apiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'PUT' | 'POST'; body?: unknown } = {},
): Promise<T> {
  const headers = new Headers({
    Accept: 'application/json',
  })

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }

  const token = session.getToken()
  if (!token) {
    throw new ApiError(
      401,
      tNonHook(
        'You must be signed in to view or configure organization VPN settings.',
      ),
    )
  }
  headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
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

function OrgVpnRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <OrgVpnPage />
    </LanguageCookieProvider>
  )
}

function OrgVpnPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [providers, setProviders] =
    useState<VpnProviderItem[]>(DEFAULT_PROVIDERS)
  const [config, setConfig] = useState<VpnConfigResponse | null>(null)

  const [provider, setProvider] = useState('FORTICLIENT_ZTNA')
  const [displayName, setDisplayName] = useState('')
  const [gatewayHost, setGatewayHost] = useState('')
  const [gatewayPort, setGatewayPort] = useState('443')
  const [ztnaTelemetryUrl, setZtnaTelemetryUrl] = useState('')
  const [profileName, setProfileName] = useState('')
  const [realm, setRealm] = useState('')
  const [authMethod, setAuthMethod] = useState('SAML_SSO')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [apiToken, setApiToken] = useState('')
  const [allowedCidrsText, setAllowedCidrsText] = useState('')
  const [healthCheckPath, setHealthCheckPath] = useState('')
  const [requireZtnaPosture, setRequireZtnaPosture] = useState(false)
  const [isActive, setIsActive] = useState(true)

  const [testClientIp, setTestClientIp] = useState('')
  const [testZtnaTag, setTestZtnaTag] = useState('')
  const [probeReachability, setProbeReachability] = useState(false)

  const [sessionClientIp, setSessionClientIp] = useState('')
  const [sessionZtnaTag, setSessionZtnaTag] = useState('')

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [checkingSession, setCheckingSession] = useState(false)
  const [testResult, setTestResult] = useState<VpnTestResponse | null>(null)
  const [sessionResult, setSessionResult] =
    useState<VpnSessionCheckResponse | null>(null)
  const [banner, setBanner] = useState<StatusBanner | null>(null)
  const [hasSessionToken] = useState<boolean>(() => Boolean(session.getToken()))

  const loadVpnData = useCallback(async () => {
    if (!session.getToken()) {
      return
    }

    try {
      const [providersRes, configRes] = await Promise.allSettled([
        apiRequest<{ providers: VpnProviderItem[] }>(
          `/organizations/${encodeURIComponent(orgId)}/vpn/providers`,
        ),
        apiRequest<VpnConfigResponse>(
          `/organizations/${encodeURIComponent(orgId)}/vpn/config`,
        ),
      ])

      if (
        providersRes.status === 'fulfilled' &&
        Array.isArray(providersRes.value.providers) &&
        providersRes.value.providers.length > 0
      ) {
        setProviders(providersRes.value.providers)
      }

      if (configRes.status === 'fulfilled') {
        const cfg = configRes.value
        setConfig(cfg)
        setProvider(cfg.provider || 'FORTICLIENT_ZTNA')
        setDisplayName(cfg.displayName ?? '')
        setGatewayHost(cfg.gatewayHost ?? '')
        setGatewayPort(String(cfg.gatewayPort || 443))
        setZtnaTelemetryUrl(cfg.ztnaTelemetryUrl ?? '')
        setProfileName(cfg.profileName ?? '')
        setRealm(cfg.realm ?? '')
        setAuthMethod(cfg.authMethod || 'SAML_SSO')
        setClientId(cfg.clientId ?? '')
        setAllowedCidrsText(cfg.allowedCidrs.join('\n'))
        setHealthCheckPath(cfg.healthCheckPath ?? '')
        setRequireZtnaPosture(cfg.requireZtnaPosture)
        setIsActive(cfg.isActive)
      } else if (configRes.status === 'rejected') {
        setBanner({
          type: 'error',
          message:
            configRes.reason instanceof Error
              ? configRes.reason.message
              : t('Unable to load VPN configuration.'),
        })
      }
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : t('Failed to load VPN settings.'),
      })
    }
  }, [orgId, t])

  useEffect(() => {
    void loadVpnData()
  }, [loadVpnData])

  const handleSaveConfig = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setBanner(null)

    const parsedPort = Number(gatewayPort)
    const normalizedPort =
      Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
        ? parsedPort
        : 443

    try {
      const updated = await apiRequest<VpnConfigResponse>(
        `/organizations/${encodeURIComponent(orgId)}/vpn/config`,
        {
          method: 'PUT',
          body: {
            provider,
            displayName: displayName.trim() || undefined,
            gatewayHost: gatewayHost.trim() || undefined,
            gatewayPort: normalizedPort,
            ztnaTelemetryUrl: ztnaTelemetryUrl.trim() || undefined,
            profileName: profileName.trim() || undefined,
            realm: realm.trim() || undefined,
            authMethod: authMethod.trim() || 'SAML_SSO',
            clientId: clientId.trim() || undefined,
            ...(clientSecret.trim()
              ? { clientSecret: clientSecret.trim() }
              : {}),
            ...(apiToken.trim() ? { apiToken: apiToken.trim() } : {}),
            allowedCidrs: parseCidrsInput(allowedCidrsText),
            healthCheckPath: healthCheckPath.trim() || undefined,
            requireZtnaPosture,
            isActive,
          },
        },
      )

      setConfig(updated)
      setClientSecret('')
      setApiToken('')
      setBanner({
        type: 'success',
        message: t('Organization VPN configuration saved.'),
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to save organization VPN configuration.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const handleRunConnectionTest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setTesting(true)
    setBanner(null)

    try {
      const result = await apiRequest<VpnTestResponse>(
        `/organizations/${encodeURIComponent(orgId)}/vpn/test`,
        {
          method: 'POST',
          body: {
            ...(testClientIp.trim() ? { clientIp: testClientIp.trim() } : {}),
            ...(testZtnaTag.trim() ? { ztnaTag: testZtnaTag.trim() } : {}),
            probeReachability,
          },
        },
      )

      setTestResult(result)
      await loadVpnData()
      setBanner({
        type: result.healthy ? 'success' : 'info',
        message: result.healthy
          ? t('VPN connectivity and policy check passed (HEALTHY).')
          : t('VPN check completed with status: {{status}}.', {
              status: result.status,
            }),
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : t('Unable to run VPN test.'),
      })
    } finally {
      setTesting(false)
    }
  }

  const handleSessionCheck = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCheckingSession(true)
    setBanner(null)

    try {
      const result = await apiRequest<VpnSessionCheckResponse>(
        `/organizations/${encodeURIComponent(orgId)}/vpn/session-check`,
        {
          method: 'POST',
          body: {
            clientIp: sessionClientIp.trim(),
            ...(sessionZtnaTag.trim()
              ? { ztnaTag: sessionZtnaTag.trim() }
              : {}),
          },
        },
      )

      setSessionResult(result)
      setBanner({
        type: result.allowed ? 'success' : 'info',
        message: result.allowed
          ? t('Session allowed for {{clientIp}}.', {
              clientIp: result.clientIp,
            })
          : t('Session denied for {{clientIp}}.', {
              clientIp: result.clientIp,
            }),
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to evaluate VPN session access.'),
      })
    } finally {
      setCheckingSession(false)
    }
  }

  const activeLang = i18n.language || 'en'
  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main
      data-lang={activeLang}
      data-api-base={API_BASE_URL}
      className="mx-auto max-w-5xl space-y-6 p-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-xs text-neutral-500">
            {t('Organization')}: {orgId}
          </p>
          <h1 className="text-2xl font-semibold">
            {t('Multi-Tenant VPN & Zero Trust Gateway')}
          </h1>
          <p className="max-w-3xl text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Configure enterprise VPN gateways and Zero Trust posture rules—including FortiClient VPN & Zero Trust Fabric Agent, Cisco AnyConnect, GlobalProtect, Zscaler ZPA, WireGuard, OpenVPN, and custom gateways.',
            )}
          </p>
        </div>
      </header>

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
              {t('Organization VPN Configuration')}
            </h2>
            <p className="text-xs text-neutral-500">
              {t('Source')}: {t(config?.source ?? 'environment')} ·{' '}
              {t('Status')}: {config?.lastTestStatus ?? t('Not tested')} ·{' '}
              {t('Client Secret')}:{' '}
              {config?.clientSecretHint ??
                (config?.hasClientSecret ? t('Configured') : t('None'))}{' '}
              · {t('API Token')}:{' '}
              {config?.apiTokenHint ??
                (config?.hasApiToken ? t('Configured') : t('None'))}
            </p>
          </div>
          <span className="rounded-full border border-neutral-300 px-3 py-1 font-mono text-xs dark:border-neutral-700">
            {t('Session')}:{' '}
            {hasSessionToken ? t('Authenticated') : t('Unauthenticated')}
          </span>
        </div>

        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('VPN / ZTNA Provider')}
              </span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className={fieldClass}
              >
                {providers.map((item) => (
                  <option key={item.code} value={item.code}>
                    {t(item.label)} ({item.code})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Profile Display Name')}
              </span>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('Corporate FortiClient Zero Trust Fabric')}
                className={fieldClass}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('VPN Gateway Host / IP')}
              </span>
              <input
                value={gatewayHost}
                onChange={(e) => setGatewayHost(e.target.value)}
                placeholder="vpn.company.internal"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Gateway Port')}
              </span>
              <input
                type="number"
                min={1}
                max={65535}
                value={gatewayPort}
                onChange={(e) => setGatewayPort(e.target.value)}
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Zero Trust Telemetry / EMS URL (optional)')}
              </span>
              <input
                type="url"
                value={ztnaTelemetryUrl}
                onChange={(e) => setZtnaTelemetryUrl(e.target.value)}
                placeholder="https://ems.company.internal:8013"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('VPN Profile / Tunnel Name')}
              </span>
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="FortiClient-ZTNA-Prod"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Realm / User Group (optional)')}
              </span>
              <input
                value={realm}
                onChange={(e) => setRealm(e.target.value)}
                placeholder="Engineering-ZTNA"
                className={fieldClass}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Authentication Method')}
              </span>
              <input
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value)}
                placeholder="SAML_SSO"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Client ID / App Identifier (optional)')}
              </span>
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="vpn-client-id"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Client Secret / PSK (optional)')}
              </span>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                autoComplete="off"
                placeholder={
                  config?.hasClientSecret
                    ? t('Saved (enter a new value to rotate)')
                    : t('Enter client secret or pre-shared key')
                }
                className={`${fieldClass} font-mono`}
              />
            </label>
            {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Telemetry / Management API Token (optional)')}
              </span>
              <input
                type="password"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                autoComplete="off"
                placeholder={
                  config?.hasApiToken
                    ? t('Saved (enter a new value to rotate)')
                    : t('Enter EMS or gateway API token')
                }
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Health Check Path (optional)')}
              </span>
              <input
                value={healthCheckPath}
                onChange={(e) => setHealthCheckPath(e.target.value)}
                placeholder="/remote/login"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm sm:col-span-2">
              <span className="mb-1 block font-medium">
                {t(
                  'Allowed VPN CIDRs or IPs (one per line or comma-separated)',
                )}
              </span>
              <textarea
                rows={3}
                value={allowedCidrsText}
                onChange={(e) => setAllowedCidrsText(e.target.value)}
                placeholder={'10.20.0.0/16\n172.16.10.0/24'}
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={requireZtnaPosture}
                  onChange={(e) => setRequireZtnaPosture(e.target.checked)}
                  className="size-4 rounded border"
                />
                {t('Require Zero Trust Fabric Agent / posture tag')}
              </label>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="size-4 rounded border"
                />
                {t('VPN integration active')}
              </label>
            </div>

            <button
              type="submit"
              disabled={saving || !hasSessionToken}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? t('Saving...') : t('Save VPN Configuration')}
            </button>
          </div>
        </form>
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-neutral-200 p-6 dark:border-neutral-800">
          <h2 className="text-base font-semibold">
            {t('Connection & Posture Test')}
          </h2>

          <form onSubmit={handleRunConnectionTest} className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Client IP to Validate (optional)')}
              </span>
              <input
                value={testClientIp}
                onChange={(e) => setTestClientIp(e.target.value)}
                placeholder="10.20.14.88"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Zero Trust / Fabric Agent Tag (optional)')}
              </span>
              <input
                value={testZtnaTag}
                onChange={(e) => setTestZtnaTag(e.target.value)}
                placeholder="ZTNA-Compliant-Endpoint"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={probeReachability}
                onChange={(e) => setProbeReachability(e.target.checked)}
                className="size-4 rounded border"
              />
              {t('Perform live TCP reachability probe to gateway port')}
            </label>

            <button
              type="submit"
              disabled={testing || !hasSessionToken}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {testing ? t('Testing...') : t('Run VPN Test')}
            </button>
          </form>

          {testResult && (
            <pre className="overflow-auto rounded-md bg-neutral-950 p-3 font-mono text-xs text-neutral-100">
              {JSON.stringify(testResult, null, 2)}
            </pre>
          )}
        </section>

        <section className="space-y-4 rounded-xl border border-neutral-200 p-6 dark:border-neutral-800">
          <h2 className="text-base font-semibold">
            {t('Session Access Check')}
          </h2>

          <form onSubmit={handleSessionCheck} className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Source Client IP')}
              </span>
              <input
                required
                value={sessionClientIp}
                onChange={(e) => setSessionClientIp(e.target.value)}
                placeholder="10.20.1.5"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Zero Trust / Fabric Agent Tag (optional)')}
              </span>
              <input
                value={sessionZtnaTag}
                onChange={(e) => setSessionZtnaTag(e.target.value)}
                placeholder="FortiClient-Fabric-Verified"
                className={`${fieldClass} font-mono`}
              />
            </label>

            <button
              type="submit"
              disabled={checkingSession || !hasSessionToken}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {checkingSession ? t('Checking...') : t('Check Session Access')}
            </button>
          </form>

          {sessionResult && (
            <pre className="overflow-auto rounded-md bg-neutral-950 p-3 font-mono text-xs text-neutral-100">
              {JSON.stringify(sessionResult, null, 2)}
            </pre>
          )}
        </section>
      </div>
    </main>
  )
}
