import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Boxes,
  BoxesLinked,
  BuildingComplex,
  ChevronsUpDown,
  CpuAi,
  FileChartColumn,
  FileQuestionMark,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  SigmaIcon,
  SquareKanbanPlus,
  UserCog,
  Users,
  FileChartColumnIncreasing,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Logo, RoleBadge } from "@/components/app/bits";
import { can, session, type Role } from "@/lib/api";
import { meQuery, useOrgRole } from "@/lib/use-org";

export const Route = createFileRoute("/orgs/$orgId")({
  ssr: false,
  beforeLoad: () => {
    if (!session.getToken()) throw redirect({ to: "/" });
  },
  head: () => ({
    meta: [
      { title: "Workspace — Ledger" },
      {
        name: "description",
        content: "Govern semantic models, measures and glossary.",
      },
      { property: "og:title", content: "Workspace — Ledger" },
      {
        property: "og:description",
        content: "Govern semantic models, measures and glossary.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OrgLayout,
});

type NavItem = {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  exact?: boolean;
};

type NormalizedMembership = {
  id: string;
  name: string;
  slug?: string;
  role: Role;
};

function normalizeMemberships(raw: unknown): NormalizedMembership[] {
  if (!Array.isArray(raw)) return [];

  return raw
    .map((item): NormalizedMembership | null => {
      if (!item || typeof item !== "object") return null;
      const entry = item as {
        role?: Role;
        organization?: { id?: string; name?: string; slug?: string };
        organizationId?: string;
        organizationName?: string;
        organizationSlug?: string;
      };

      const id = entry.organization?.id ?? entry.organizationId;
      const name = entry.organization?.name ?? entry.organizationName;
      const slug = entry.organization?.slug ?? entry.organizationSlug;

      if (!id || !entry.role) return null;

      return {
        id,
        name: name ?? "Organization",
        ...(slug ? { slug } : {}),
        role: entry.role,
      };
    })
    .filter((m): m is NormalizedMembership => m !== null);
}

function Nav({
  orgId,
  onNavigate,
}: {
  orgId: string;
  onNavigate?: () => void;
}) {
  const role = useOrgRole(orgId);

  const items: NavItem[] = [
    { to: "/orgs/$orgId/ai", label: "AI", icon: CpuAi },
    {
      to: "/orgs/$orgId/appregistration",
      label: "App Registration",
      icon: BoxesLinked,
    },
    { to: "/orgs/$orgId/chat", label: "Chat", icon: MessageSquare },
    { to: "/orgs/$orgId/company", label: "Company", icon: BuildingComplex },
    { to: "/orgs/$orgId/pbir", label: "Converter PBIR", icon: FileChartColumnIncreasing },
    {
      to: "/orgs/$orgId/dashboard",
      label: "Dashboard",
      icon: SquareKanbanPlus,
    },
    { to: "/orgs/$orgId/fabric", label: "Fabric", icon: CpuAi },
    { to: "/orgs/$orgId/glossary", label: "Glossary", icon: BookOpen },
    { to: "/orgs/$orgId/goldenquestions", label: "Golden Questions", icon: FileQuestionMark },
    { to: "/orgs/$orgId/measures", label: "Measures", icon: SigmaIcon },
    { to: "/orgs/$orgId/members", label: "Members", icon: Users },
    { to: "/orgs/$orgId/okta", label: "Okta", icon: BoxesLinked },
        {
      to: "/orgs/$orgId",
      label: "Overview",
      icon: LayoutDashboard,
      exact: true,
    },
    { to: "/orgs/$orgId/report", label: "Report", icon: FileChartColumn },
    { to: "/orgs/$orgId/reportviewer", label: "Report Viewer", icon: FileChartColumn },
    { to: "/orgs/$orgId/models", label: "Semantic models", icon: Boxes },  
    { to: "/orgs/$orgId/tmdl", label: "TMDL", icon: BookOpen },
    { to: "/orgs/$orgId/tmdlcompare", label: "TMDL Compare", icon: BookOpen },
    { to: "/orgs/$orgId/user", label: "User", icon: UserCog },
    { to: "/orgs/$orgId/vpn", label: "VPN", icon: BoxesLinked },
    ...(can(role, "ADMIN")
      ? [{ to: "/orgs/$orgId/audit", label: "Audit log", icon: History }]
      : []),
  ];
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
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
          <item.icon className="size-4" />
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || "").trim();
  if (!source) return "U";

  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function SidebarBody({
  orgId,
  onNavigate,
}: {
  orgId: string;
  onNavigate?: () => void;
}) {
  const { data: me } = useQuery(meQuery);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const memberships = normalizeMemberships(me?.memberships);
  const current = memberships.find((m) => m.id === orgId);
  const avatarUrl =
    typeof me?.avatarUrl === "string" ? me.avatarUrl.trim() : "";

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl, me?.id]);

  const signOut = () => {
    session.clear();
    qc.clear();
    navigate({ to: "/" });
  };

  const hasPhoto = Boolean(avatarUrl) && !avatarFailed;

  return (
    <div className="flex h-full flex-col gap-6 bg-sidebar p-4 text-sidebar-foreground">
      <Logo className="px-2 pt-2 text-sidebar-accent-foreground" />
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full items-center justify-between rounded-md border border-sidebar-border px-3 py-2 text-left text-sm hover:bg-sidebar-accent">
          <span className="min-w-0">
            <span className="block truncate font-medium text-sidebar-accent-foreground">
              {current?.name ?? "…"}
            </span>
            <span className="block font-mono text-[10px] uppercase tracking-wider text-sidebar-foreground/60">
              {current?.role}
            </span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-60">
          <DropdownMenuLabel>Organizations</DropdownMenuLabel>
          {memberships.map((m) => (
            <DropdownMenuItem
              key={m.id}
              onSelect={() => {
                navigate({
                  to: "/orgs/$orgId",
                  params: { orgId: m.id },
                });
                onNavigate?.();
              }}
            >
              <span className="flex-1 truncate">{m.name}</span>
              <RoleBadge role={m.role} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Nav orgId={orgId} {...(onNavigate ? { onNavigate } : {})} />

      <div className="mt-auto border-t border-sidebar-border pt-4">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-sidebar-accent">
            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
              {hasPhoto ? (
                <img
                  src={avatarUrl}
                  alt={me?.name ? `${me.name} avatar` : "User avatar"}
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
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                navigate({
                  to: "/orgs/$orgId/user" as never,
                  params: { orgId } as never,
                });
                onNavigate?.();
              }}
            >
              <UserCog />
              Profile &amp; photo
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={signOut}>
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function OrgLayout() {
  const { orgId } = Route.useParams();
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-screen lg:block">
        <SidebarBody orgId={orgId} />
      </aside>
      <header className="flex items-center justify-between border-b bg-sidebar px-4 py-3 lg:hidden">
        <Logo className="text-sidebar-accent-foreground" />
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="text-sidebar-foreground"
              aria-label="Open menu"
            >
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 border-0 p-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <SidebarBody orgId={orgId} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 lg:py-12">
        <Outlet />
      </main>
    </div>
  );
}
