
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import {
  ArrowRightLeft,
  BookOpenCheckIcon,
  BookOpenText,
  Building2,
  ChartNoAxesColumn,
  ChevronsUpDown,
  CircleUserRoundIcon,
  Cloud,
  Database,
  Eye,
  FilePenLine,
  GlobeLockIcon,
  History,
  House,
  KeyRound,
  LayoutGrid,
  LockKeyholeIcon,
  LogOut,
  Menu,
  MessageSquareIcon,
  SigmaIcon,
  Sparkles,
  Star,
  UserCog,
  UsersRound,
  WandSparklesIcon,
} from 'lucide-react'
import { useEffect, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { toast as sonnerToast } from 'sonner'
import { Logo } from '@/components/app/bits'
import {
  LanguageCookieProvider,
  LanguageCookieSwitcher,
} from '@/components/app/LanguageCookieManager'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import i18n from '@/i18n'
import { can, session, type Role } from '@/lib/api'
import { meQuery, useOrgRole } from '@/lib/use-org'

export const Route = createFileRoute('/orgs/$orgId')({
  ssr: false,
  beforeLoad: () => {
    if (!session.getToken()) throw redirect({ to: '/' })
  },
  head: () => ({
    meta: [
      {
        title: i18n.t('Workspace — Ledger', {
          defaultValue: 'Workspace — Ledger',
        }),
      },
      {
        name: 'description',
        content: i18n.t('Govern semantic models, measures and glossary.', {
          defaultValue: 'Govern semantic models, measures and glossary.',
        }),
      },
      {
        property: 'og:title',
        content: i18n.t('Workspace — Ledger', {
          defaultValue: 'Workspace — Ledger',
        }),
      },
      {
        property: 'og:description',
        content: i18n.t('Govern semantic models, measures and glossary.', {
          defaultValue: 'Govern semantic models, measures and glossary.',
        }),
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: OrgLayoutRouteComponent,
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

/* -------------------------------------------------------------------------- */
/* Types & Helpers                                                            */
/* -------------------------------------------------------------------------- */

type NavItem = {
  to: string
  label: string
  icon: ComponentType<{ className?: string }>
  exact?: boolean
}

type NormalizedMembership = {
  id: string
  name: string
  slug?: string
  role: Role
}

const ROLE_TRANSLATION_KEYS: Record<Role, string> = {
  OWNER: 'roles.owner',
  ADMIN: 'roles.admin',
  EDITOR: 'roles.editor',
  VIEWER: 'roles.viewer',
}

const ROLE_BADGE_STYLES: Record<Role, string> = {
  OWNER:
    'border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400',
  ADMIN:
    'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400',
  EDITOR:
    'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  VIEWER:
    'border-muted-foreground/30 bg-muted text-muted-foreground',
}

function normalizeRole(raw: unknown): Role | null {
  const normalized = String(raw ?? '')
    .trim()
    .toUpperCase()

  switch (normalized) {
    case 'OWNER':
      return 'OWNER'

    case 'ADMIN':
    case 'ADMINISTRATOR':
      return 'ADMIN'

    case 'EDITOR':
      return 'EDITOR'

    case 'VIEWER':
      return 'VIEWER'

    default:
      return null
  }
}

function translateRole(
  role: unknown,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  const normalizedRole = normalizeRole(role)

  if (!normalizedRole) {
    return String(role ?? '')
  }

  return t(ROLE_TRANSLATION_KEYS[normalizedRole], {
    defaultValue: normalizedRole,
  })
}

function normalizeMemberships(raw: unknown): NormalizedMembership[] {
  if (!Array.isArray(raw)) return []

  return raw
    .map((item): NormalizedMembership | null => {
      if (!item || typeof item !== 'object') return null

      const entry = item as {
        role?: unknown
        organization?: {
          id?: string
          name?: string
          slug?: string
        }
        organizationId?: string
        organizationName?: string
        organizationSlug?: string
      }

      const id = entry.organization?.id ?? entry.organizationId
      const name = entry.organization?.name ?? entry.organizationName
      const slug = entry.organization?.slug ?? entry.organizationSlug
      const role = normalizeRole(entry.role)

      if (!id || !role) return null

      return {
        id,
        name: name ?? 'Organization',
        ...(slug ? { slug } : {}),
        role,
      }
    })
    .filter((membership): membership is NormalizedMembership => {
      return membership !== null
    })
}

/* -------------------------------------------------------------------------- */
/* Translated Role Badge                                                      */
/* -------------------------------------------------------------------------- */

function TranslatedRoleBadge({ role }: { role: unknown }) {
  const { t } = useTranslation()
  const normalizedRole = normalizeRole(role)

  if (!normalizedRole) {
    return null
  }

  return (
    <span
      role="status"
      title={normalizedRole}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${ROLE_BADGE_STYLES[normalizedRole]}`}
    >
      {translateRole(normalizedRole, t)}
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* Navigation                                                                 */
/* -------------------------------------------------------------------------- */

function Nav({
  orgId,
  onNavigate,
}: {
  orgId: string
  onNavigate?: () => void
}) {
  const { t } = useTranslation()
  const role = useOrgRole(orgId)

  const items: NavItem[] = [
    { to: '/orgs/$orgId/ai', label: 'AI', icon: Sparkles },
    {
      to: '/orgs/$orgId/appregistration',
      label: 'App Registration',
      icon: KeyRound,
    },
    { to: '/orgs/$orgId/chat', label: 'Chat', icon: MessageSquareIcon },
    { to: '/orgs/$orgId/company', label: 'Company', icon: Building2 },
    {
      to: '/orgs/$orgId/pbir',
      label: 'Converter PBIR',
      icon: ArrowRightLeft,
    },
    {
      to: '/orgs/$orgId/dashboard',
      label: 'Dashboard',
      icon: LayoutGrid,
    },
    { to: '/orgs/$orgId/fabric', label: 'Fabric', icon: Cloud },
    { to: '/orgs/$orgId/glossary', label: 'Glossary', icon: BookOpenText },
    {
      to: '/orgs/$orgId/goldenquestions',
      label: 'Golden Questions',
      icon: Star,
    },
    { to: '/orgs/$orgId/measures', label: 'Measures', icon: SigmaIcon },
    {
      to: '/orgs/$orgId/measuresimprovedai',
      label: 'Measures Improved',
      icon: WandSparklesIcon,
    },
    { to: '/orgs/$orgId/members', label: 'Members', icon: UsersRound },
    { to: '/orgs/$orgId/okta', label: 'Okta', icon: LockKeyholeIcon },
    {
      to: '/orgs/$orgId',
      label: 'Overview',
      icon: House,
      exact: true,
    },
    { to: '/orgs/$orgId/report', label: 'Report', icon: ChartNoAxesColumn },
    {
      to: '/orgs/$orgId/reportviewer',
      label: 'Report Viewer',
      icon: Eye,
    },
    { to: '/orgs/$orgId/models', label: 'Semantic models', icon: Database },
    { to: '/orgs/$orgId/tmdl', label: 'TMDL', icon: FilePenLine },
    {
      to: '/orgs/$orgId/tmdlcompare',
      label: 'TMDL Compare',
      icon: BookOpenCheckIcon,
    },
    { to: '/orgs/$orgId/user', label: 'User', icon: CircleUserRoundIcon },
    { to: '/orgs/$orgId/vpn', label: 'VPN', icon: GlobeLockIcon },
    ...(can(role, 'ADMIN')
      ? [{ to: '/orgs/$orgId/audit', label: 'Audit log', icon: History }]
      : []),
  ]

  return (
    <nav className="space-y-1">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to as never}
          params={{ orgId } as never}
          onClick={onNavigate}
          activeOptions={{ exact: Boolean(item.exact) }}
          className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground"
        >
          <item.icon className="size-4 shrink-0" />
          <span className="truncate">{t(item.label)}</span>
        </Link>
      ))}
    </nav>
  )
}

/* -------------------------------------------------------------------------- */
/* User Helpers                                                               */
/* -------------------------------------------------------------------------- */

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || '').trim()

  if (!source) return 'U'

  const parts = source.split(/\s+/).filter(Boolean)

  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  }

  return source.slice(0, 2).toUpperCase()
}

/* -------------------------------------------------------------------------- */
/* Sidebar                                                                    */
/* -------------------------------------------------------------------------- */

function SidebarBody({
  orgId,
  onNavigate,
}: {
  orgId: string
  onNavigate?: () => void
}) {
  const { t } = useTranslation()
  const { data: me } = useQuery(meQuery)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [avatarFailed, setAvatarFailed] = useState(false)

  const memberships = normalizeMemberships(me?.memberships)
  const current = memberships.find((membership) => membership.id === orgId)

  const avatarUrl =
    typeof me?.avatarUrl === 'string' ? me.avatarUrl.trim() : ''

  useEffect(() => {
    setAvatarFailed(false)
  }, [avatarUrl, me?.id])

  const signOut = () => {
    session.clear()
    qc.clear()
    navigate({ to: '/' })
  }

  const hasPhoto = Boolean(avatarUrl) && !avatarFailed

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto bg-sidebar p-4 text-sidebar-foreground">
      <div className="flex items-center justify-between gap-2 px-2 pt-2">
        <Logo className="text-sidebar-accent-foreground" />
        <LanguageCookieSwitcher align="left" />
      </div>
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full items-center justify-between rounded-md border border-sidebar-border px-3 py-2 text-left text-sm hover:bg-sidebar-accent">
          <span className="min-w-0">
            <span className="block truncate font-medium text-sidebar-accent-foreground">
              {current?.name ?? t('Organization')}
            </span>

            {current?.role && (
              <span className="block font-mono text-[10px] uppercase tracking-wider text-sidebar-foreground/60">
                {translateRole(current.role, t)}
              </span>
            )}
          </span>

          <ChevronsUpDown className="size-4 shrink-0 opacity-60" />
        </DropdownMenuTrigger>

        <DropdownMenuContent className="w-60">
          <DropdownMenuLabel>{t('Organizations')}</DropdownMenuLabel>

          {memberships.map((membership) => (
            <DropdownMenuItem
              key={membership.id}
              onSelect={() => {
                navigate({
                  to: '/orgs/$orgId',
                  params: { orgId: membership.id },
                })
                onNavigate?.()
              }}
            >
              <span className="flex-1 truncate">{membership.name}</span>
              <TranslatedRoleBadge role={membership.role} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Nav
        orgId={orgId}
        {...(onNavigate ? { onNavigate } : {})}
      />

      <div className="mt-auto border-t border-sidebar-border pt-4">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-sidebar-accent">
            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
              {hasPhoto ? (
                <img
                  src={avatarUrl}
                  alt={
                    me?.name
                      ? t('{{name}} avatar', { name: me.name })
                      : t('User avatar')
                  }
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                getInitials(me?.name, me?.email)
              )}
            </span>

            <span className="min-w-0 text-sm">
              <span className="block truncate text-sidebar-accent-foreground">
                {me?.name}
              </span>
              <span className="block truncate text-xs text-sidebar-foreground/60">
                {me?.email}
              </span>
            </span>
          </DropdownMenuTrigger>

          <DropdownMenuContent className="w-56">
            <DropdownMenuLabel className="truncate font-mono text-xs font-normal">
              {me?.email ?? t('Account')}
            </DropdownMenuLabel>

            <DropdownMenuSeparator />

            <DropdownMenuItem
              onSelect={() => {
                navigate({
                  to: '/orgs/$orgId/user' as never,
                  params: { orgId } as never,
                })
                onNavigate?.()
              }}
            >
              <UserCog />
              {t('Profile & photo')}
            </DropdownMenuItem>

            <DropdownMenuItem onSelect={signOut}>
              <LogOut />
              {t('Sign out')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Route Components                                                           */
/* -------------------------------------------------------------------------- */

function OrgLayoutRouteComponent() {
  const { t } = useTranslation()

  return (
    <LanguageCookieProvider
      onLanguageChanged={(option) => {
        sonnerToast.success(`${t('Language set to')} ${t(option.label)}`)
      }}
    >
      <OrgLayout />
    </LanguageCookieProvider>
  )
}

function OrgLayout() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams()
  const [open, setOpen] = useState(false)
  const activeLang = i18n.language || 'en'

  return (
    <div
      data-lang={activeLang}
      data-api-base={API_BASE_URL}
      className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]"
    >
      <aside className="sticky top-0 hidden h-screen lg:block">
        <SidebarBody orgId={orgId} />
      </aside>

      <header className="flex items-center justify-between border-b bg-sidebar px-4 py-3 lg:hidden">
        <Logo className="text-sidebar-accent-foreground" />

        <div className="flex items-center gap-2">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="text-sidebar-foreground"
                aria-label={t('Open menu')}
              >
                <Menu />
              </Button>
            </SheetTrigger>

            <SheetContent side="left" className="w-72 border-0 p-0">
              <SheetTitle className="sr-only">{t('Menu')}</SheetTitle>
              <SidebarBody
                orgId={orgId}
                onNavigate={() => setOpen(false)}
              />
            </SheetContent>
          </Sheet>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 lg:py-12">
        <Outlet />
      </main>
    </div>
  )
}
