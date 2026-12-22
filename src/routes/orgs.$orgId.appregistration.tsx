// src/routes/orgs.$orgId.appregistration.tsx
import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { LanguageCookieProvider } from '@/components/app/LanguageCookieManager'
import i18n from '@/i18n'

export const Route = createFileRoute('/orgs/$orgId/appregistration')({
  component: OrgAppRegistrationRouteComponent,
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
const TOKEN_STORAGE_KEY = 'pbi-llm.token'

type CloudProvider = 'AZURE' | 'AWS' | 'GCP'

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

type CloudAppRegistrationItem = {
  id: string
  organizationId: string
  cloudProvider: CloudProvider
  displayName: string
  environment: string
  azureTenantId: string | null
  azureClientId: string | null
  azureObjectId: string | null
  azureRedirectUri: string | null
  awsAccountId: string | null
  awsRegion: string | null
  awsRoleArn: string | null
  awsExternalId: string | null
  awsClientId: string | null
  gcpProjectId: string | null
  gcpClientId: string | null
  gcpServiceAccountEmail: string | null
  gcpRedirectUri: string | null
  hasClientSecret: boolean
  clientSecretHint: string | null
  scopes: string[]
  metadata: Record<string, unknown> | null
  isActive: boolean
  lastValidatedAt: string | null
  lastTestStatus: string | null
  createdAt: string
  updatedAt: string
}

type TestRegistrationResponse = {
  id: string
  organizationId: string
  cloudProvider: CloudProvider
  displayName: string
  healthy: boolean
  status: string
  discoveryReachable: boolean | null
  issues: string[]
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
    return (
      window.localStorage.getItem(TOKEN_STORAGE_KEY) ||
      window.sessionStorage.getItem(TOKEN_STORAGE_KEY)
    )
  } catch {
    return null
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

function parseScopesInput(raw: string): string[] {
  return raw
    .split(/[\n,\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

async function apiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'PUT' | 'POST' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const headers = new Headers({
    Accept: 'application/json',
  })

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }

  const token = getStoredToken()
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

function OrgAppRegistrationRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        toast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <OrgAppRegistrationPage />
    </LanguageCookieProvider>
  )
}

function OrgAppRegistrationPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams() as { orgId: string }

  const [providerFilter, setProviderFilter] = useState<'ALL' | CloudProvider>(
    'ALL',
  )
  const [items, setItems] = useState<CloudAppRegistrationItem[]>([])
  const [selectedExisting, setSelectedExisting] =
    useState<CloudAppRegistrationItem | null>(null)

  const [cloudProvider, setCloudProvider] = useState<CloudProvider>('AZURE')
  const [displayName, setDisplayName] = useState('')
  const [environment, setEnvironment] = useState('PRODUCTION')

  // Azure fields
  const [azureTenantId, setAzureTenantId] = useState('')
  const [azureClientId, setAzureClientId] = useState('')
  const [azureObjectId, setAzureObjectId] = useState('')
  const [azureRedirectUri, setAzureRedirectUri] = useState('')

  // AWS fields
  const [awsAccountId, setAwsAccountId] = useState('')
  const [awsRegion, setAwsRegion] = useState('')
  const [awsRoleArn, setAwsRoleArn] = useState('')
  const [awsExternalId, setAwsExternalId] = useState('')
  const [awsClientId, setAwsClientId] = useState('')

  // GCP fields
  const [gcpProjectId, setGcpProjectId] = useState('')
  const [gcpClientId, setGcpClientId] = useState('')
  const [gcpServiceAccountEmail, setGcpServiceAccountEmail] = useState('')
  const [gcpRedirectUri, setGcpRedirectUri] = useState('')

  // Shared fields
  const [clientSecret, setClientSecret] = useState('')
  const [scopesText, setScopesText] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [probeDiscovery, setProbeDiscovery] = useState(false)

  const [loadingList, setLoadingList] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<TestRegistrationResponse | null>(
    null,
  )
  const [banner, setBanner] = useState<StatusBanner | null>(null)
  const [hasSessionToken] = useState<boolean>(() => Boolean(getStoredToken()))

  const loadRegistrations = useCallback(async () => {
    setLoadingList(true)
    try {
      const query =
        providerFilter !== 'ALL' ? `?provider=${providerFilter}` : ''
      const res = await apiRequest<{ items: CloudAppRegistrationItem[] }>(
        `/organizations/${encodeURIComponent(orgId)}/app-registrations${query}`,
      )
      setItems(Array.isArray(res.items) ? res.items : [])
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to load cloud app registrations.'),
      })
    } finally {
      setLoadingList(false)
    }
  }, [orgId, providerFilter, t])

  useEffect(() => {
    void loadRegistrations()
  }, [loadRegistrations])

  const populateFormFromItem = (item: CloudAppRegistrationItem) => {
    setSelectedExisting(item)
    setCloudProvider(item.cloudProvider)
    setDisplayName(item.displayName)
    setEnvironment(item.environment)
    setAzureTenantId(item.azureTenantId ?? '')
    setAzureClientId(item.azureClientId ?? '')
    setAzureObjectId(item.azureObjectId ?? '')
    setAzureRedirectUri(item.azureRedirectUri ?? '')
    setAwsAccountId(item.awsAccountId ?? '')
    setAwsRegion(item.awsRegion ?? '')
    setAwsRoleArn(item.awsRoleArn ?? '')
    setAwsExternalId(item.awsExternalId ?? '')
    setAwsClientId(item.awsClientId ?? '')
    setGcpProjectId(item.gcpProjectId ?? '')
    setGcpClientId(item.gcpClientId ?? '')
    setGcpServiceAccountEmail(item.gcpServiceAccountEmail ?? '')
    setGcpRedirectUri(item.gcpRedirectUri ?? '')
    setClientSecret('')
    setScopesText(item.scopes.join(', '))
    setIsActive(item.isActive)
    setTestResult(null)
  }

  const resetForm = () => {
    setSelectedExisting(null)
    setDisplayName('')
    setEnvironment('PRODUCTION')
    setAzureTenantId('')
    setAzureClientId('')
    setAzureObjectId('')
    setAzureRedirectUri('')
    setAwsAccountId('')
    setAwsRegion('')
    setAwsRoleArn('')
    setAwsExternalId('')
    setAwsClientId('')
    setGcpProjectId('')
    setGcpClientId('')
    setGcpServiceAccountEmail('')
    setGcpRedirectUri('')
    setClientSecret('')
    setScopesText('')
    setIsActive(true)
    setTestResult(null)
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setBanner(null)

    try {
      const payload = {
        cloudProvider,
        displayName: displayName.trim(),
        environment: environment.trim() || 'PRODUCTION',
        azureTenantId: azureTenantId.trim() || undefined,
        azureClientId: azureClientId.trim() || undefined,
        azureObjectId: azureObjectId.trim() || undefined,
        azureRedirectUri: azureRedirectUri.trim() || undefined,
        awsAccountId: awsAccountId.trim() || undefined,
        awsRegion: awsRegion.trim() || undefined,
        awsRoleArn: awsRoleArn.trim() || undefined,
        awsExternalId: awsExternalId.trim() || undefined,
        awsClientId: awsClientId.trim() || undefined,
        gcpProjectId: gcpProjectId.trim() || undefined,
        gcpClientId: gcpClientId.trim() || undefined,
        gcpServiceAccountEmail: gcpServiceAccountEmail.trim() || undefined,
        gcpRedirectUri: gcpRedirectUri.trim() || undefined,
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        scopes: parseScopesInput(scopesText),
        isActive,
      }

      const saved = await apiRequest<CloudAppRegistrationItem>(
        `/organizations/${encodeURIComponent(orgId)}/app-registrations`,
        {
          method: 'PUT',
          body: payload,
        },
      )

      setSelectedExisting(saved)
      setClientSecret('')
      await loadRegistrations()
      setBanner({
        type: 'success',
        message: t('Saved {{provider}} app registration "{{name}}".', {
          provider: saved.cloudProvider,
          name: saved.displayName,
        }),
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to save cloud app registration.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async (item: CloudAppRegistrationItem) => {
    setTestingId(item.id)
    setBanner(null)
    try {
      const result = await apiRequest<TestRegistrationResponse>(
        `/organizations/${encodeURIComponent(orgId)}/app-registrations/${encodeURIComponent(item.id)}/test`,
        {
          method: 'POST',
          body: { probeDiscovery },
        },
      )
      setTestResult(result)
      await loadRegistrations()
      setBanner({
        type: result.healthy ? 'success' : 'info',
        message: `${item.displayName}: ${result.status}`,
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to validate app registration.'),
      })
    } finally {
      setTestingId(null)
    }
  }

  const handleDelete = async (item: CloudAppRegistrationItem) => {
    setDeletingId(item.id)
    setBanner(null)
    try {
      await apiRequest<{ deleted: true; id: string }>(
        `/organizations/${encodeURIComponent(orgId)}/app-registrations/${encodeURIComponent(item.id)}`,
        { method: 'DELETE' },
      )
      if (selectedExisting?.id === item.id) {
        resetForm()
      }
      await loadRegistrations()
      setBanner({
        type: 'success',
        message: t('Deleted app registration "{{name}}".', {
          name: item.displayName,
        }),
      })
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('Unable to delete app registration.'),
      })
    } finally {
      setDeletingId(null)
    }
  }

  const fieldClass =
    'w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-neutral-700'

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-xs text-neutral-500">
            {t('Organization')}: {orgId}
          </p>
          <h1 className="text-2xl font-semibold">
            {t('Multi-Tenant Cloud App Registrations (Azure, AWS & GCP)')}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {t(
              'Manage Microsoft Entra ID / Azure app registrations, AWS IAM / OIDC app registrations, and Google Cloud Platform (GCP) OAuth / service account registrations per organization.',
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              {selectedExisting
                ? t('Edit {{provider}} App Registration', {
                    provider: selectedExisting.cloudProvider,
                  })
                : t('Create or Update App Registration')}
            </h2>
            <p className="text-xs text-neutral-500">
              {selectedExisting?.hasClientSecret
                ? t('Stored secret hint: {{hint}}', {
                    hint: selectedExisting.clientSecretHint ?? '••••',
                  })
                : t('Secrets are encrypted with AES-256-GCM before storage.')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-neutral-300 px-3 py-1 font-mono text-xs dark:border-neutral-700">
              {t('Session')}:{' '}
              {hasSessionToken ? t('Token Session') : t('Cookie / Server Session')}
            </span>
            {selectedExisting && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {t('New Registration')}
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Cloud Provider')}
              </span>
              <select
                value={cloudProvider}
                onChange={(e) =>
                  setCloudProvider(e.target.value as CloudProvider)
                }
                className={fieldClass}
              >
                <option value="AZURE">
                  {t('Microsoft Azure (Entra ID)')}
                </option>
                <option value="AWS">
                  {t('Amazon Web Services (AWS)')}
                </option>
                <option value="GCP">
                  {t('Google Cloud Platform (GCP)')}
                </option>
              </select>
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Display Name')}
              </span>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('Fabric & Power BI Service Principal')}
                className={fieldClass}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Environment')}
              </span>
              <input
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
                placeholder="PRODUCTION"
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>

          {cloudProvider === 'AZURE' && (
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Azure Tenant ID')}
                </span>
                <input
                  value={azureTenantId}
                  onChange={(e) => setAzureTenantId(e.target.value)}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Application (Client) ID')}
                </span>
                <input
                  value={azureClientId}
                  onChange={(e) => setAzureClientId(e.target.value)}
                  placeholder="11111111-1111-1111-1111-111111111111"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Service Principal / Object ID (optional)')}
                </span>
                <input
                  value={azureObjectId}
                  onChange={(e) => setAzureObjectId(e.target.value)}
                  placeholder="22222222-2222-2222-2222-222222222222"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              {/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Redirect URI (optional)')}
                </span>
                <input
                  type="url"
                  value={azureRedirectUri}
                  onChange={(e) => setAzureRedirectUri(e.target.value)}
                  placeholder={`${API_BASE_URL}/auth/microsoft/callback`}
                  className={`${fieldClass} font-mono`}
                />
              </label>
            </div>
          )}

          {cloudProvider === 'AWS' && (
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('AWS Account ID')}
                </span>
                <input
                  value={awsAccountId}
                  onChange={(e) => setAwsAccountId(e.target.value)}
                  placeholder="123456789012"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Default Region')}
                </span>
                <input
                  value={awsRegion}
                  onChange={(e) => setAwsRegion(e.target.value)}
                  placeholder="us-east-1"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  {t('IAM Role ARN')}
                </span>
                <input
                  value={awsRoleArn}
                  onChange={(e) => setAwsRoleArn(e.target.value)}
                  placeholder="arn:aws:iam::123456789012:role/PowerBiGovernanceRole"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('STS External ID (optional)')}
                </span>
                <input
                  value={awsExternalId}
                  onChange={(e) => setAwsExternalId(e.target.value)}
                  placeholder="external-trust-id"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('OIDC / IAM App Client ID (optional)')}
                </span>
                <input
                  value={awsClientId}
                  onChange={(e) => setAwsClientId(e.target.value)}
                  placeholder="aws-oidc-client-id"
                  className={`${fieldClass} font-mono`}
                />
              </label>
            </div>
          )}

          {cloudProvider === 'GCP' && (
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('GCP Project ID')}
                </span>
                <input
                  value={gcpProjectId}
                  onChange={(e) => setGcpProjectId(e.target.value)}
                  placeholder="my-gcp-project-id"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('OAuth 2.0 Client ID (optional)')}
                </span>
                <input
                  value={gcpClientId}
                  onChange={(e) => setGcpClientId(e.target.value)}
                  placeholder="1234567890-apps.googleusercontent.com"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Service Account Email')}
                </span>
                <input
                  value={gcpServiceAccountEmail}
                  onChange={(e) => setGcpServiceAccountEmail(e.target.value)}
                  placeholder="pbi-governance@my-project.iam.gserviceaccount.com"
                  className={`${fieldClass} font-mono`}
                />
              </label>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {t('Redirect URI (optional)')}
                </span>
                <input
                  type="url"
                  value={gcpRedirectUri}
                  onChange={(e) => setGcpRedirectUri(e.target.value)}
                  placeholder={`${API_BASE_URL}/auth/google/callback`}
                  className={`${fieldClass} font-mono`}
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Client Secret / Credential (optional)')}
              </span>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                autoComplete="off"
                placeholder={
                  selectedExisting?.hasClientSecret
                    ? t('Saved (enter a new value to rotate)')
                    : t('Enter client secret or credential')
                }
                className={`${fieldClass} font-mono`}
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium">
                {t('Scopes / Permissions (comma or space separated)')}
              </span>
              <input
                value={scopesText}
                onChange={(e) => setScopesText(e.target.value)}
                placeholder="https://analysis.windows.net/powerbi/api/.default"
                className={`${fieldClass} font-mono`}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="size-4 rounded border"
              />
              {t('App registration active')}
            </label>

            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? t('Saving...') : t('Save App Registration')}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-4 rounded-xl border border-neutral-200 p-6 dark:border-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold">
              {t('Registered Cloud Applications ({{count}})', {
                count: items.length,
              })}
            </h2>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={probeDiscovery}
                onChange={(e) => setProbeDiscovery(e.target.checked)}
                className="size-3.5 rounded border"
              />
              {t('Probe OIDC discovery on test')}
            </label>
          </div>

          <div className="flex gap-2">
            {(['ALL', 'AZURE', 'AWS', 'GCP'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setProviderFilter(tab)}
                className={`rounded-md border px-3 py-1 text-xs font-medium ${
                  providerFilter === tab
                    ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
                    : 'border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
                }`}
              >
                {tab === 'ALL' ? t('ALL') : tab}
              </button>
            ))}
          </div>
        </div>

        {loadingList ? (
          <p className="text-sm text-neutral-500">
            {t('Loading registrations...')}
          </p>
        ) : items.length === 0 ? (
          <p className="text-sm text-neutral-500">
            {t('No cloud app registrations found for this filter.')}
          </p>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-4 py-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs font-semibold dark:bg-neutral-800">
                      {item.cloudProvider}
                    </span>
                    <span className="text-sm font-medium">
                      {item.displayName}
                    </span>
                    <span className="font-mono text-xs text-neutral-500">
                      [{item.environment}]
                    </span>
                    {item.lastTestStatus && (
                      <span className="rounded-full border border-neutral-300 px-2 py-0.5 font-mono text-[11px] dark:border-neutral-700">
                        {item.lastTestStatus}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-xs text-neutral-500">
                    {item.cloudProvider === 'AZURE' &&
                      `${t('Tenant')}: ${item.azureTenantId ?? '-'} · ${t('Client')}: ${item.azureClientId ?? '-'}`}
                    {item.cloudProvider === 'AWS' &&
                      `${t('Account')}: ${item.awsAccountId ?? '-'} · ${t('Role')}: ${item.awsRoleArn ?? '-'}`}
                    {item.cloudProvider === 'GCP' &&
                      `${t('Project')}: ${item.gcpProjectId ?? '-'} · ${t('SA')}: ${item.gcpServiceAccountEmail ?? '-'}`}
                    {item.clientSecretHint
                      ? ` · ${t('Secret')}: ${item.clientSecretHint}`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => populateFormFromItem(item)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  >
                    {t('Edit')}
                  </button>
                  <button
                    type="button"
                    disabled={testingId === item.id}
                    onClick={() => void handleTest(item)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  >
                    {testingId === item.id ? t('Testing...') : t('Test')}
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => void handleDelete(item)}
                    className="rounded-md border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                  >
                    {deletingId === item.id ? t('Deleting...') : t('Delete')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {testResult && (
          <pre className="overflow-auto rounded-md bg-neutral-950 p-3 font-mono text-xs text-neutral-100">
            {JSON.stringify(testResult, null, 2)}
          </pre>
        )}
      </section>
    </main>
  )
}
