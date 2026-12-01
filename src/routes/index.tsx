// src/routes/index.tsx
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircle2,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Logo } from "@/components/app/bits";
import { api, qk, session } from "@/lib/api";

export const Route = createFileRoute("/")({
  // Session lives in localStorage, so this screen renders in the browser only.
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — Ledger" },
      { name: "description", content: "Sign in to govern your Power BI semantic models, measures and glossary." },
      { property: "og:title", content: "Sign in — Ledger" },
      { property: "og:description", content: "Semantic governance and LLM-ready context for Power BI." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

const FEATURES: [LucideIcon, string][] = [
  [ShieldCheck, "Approval workflow — editing a measure revokes its approval"],
  [Sparkles, "LLM context built from approved measures and glossary only"],
  [Server, "Multi-tenant, role-based, fully audited"],
];

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function AuthPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [apiUrl, setApiUrl] = useState(session.getApiUrl());
  const [health, setHealth] = useState<"idle" | "checking" | "ok" | "down">("idle");

  const goToOrg = async (orgId?: string) => {
    const me = await qc.fetchQuery({ queryKey: qk.me, queryFn: api.me });
    const id = orgId ?? me.memberships[0]?.organization.id;
    if (!id) {
      toast.error("Your account isn't in any organization yet.");
      return;
    }
    await navigate({ to: "/orgs/$orgId", params: { orgId: id } });
  };

  useEffect(() => {
    if (session.getToken()) goToOrg().catch(() => session.clear());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const check = async () => {
    session.setApiUrl(apiUrl);
    setHealth("checking");
    setHealth((await api.health().catch(() => false)) ? "ok" : "down");
  };

  const login = useMutation({
    mutationFn: api.login,
    onSuccess: async (r) => {
      session.setToken(r.accessToken);
      await goToOrg();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const register = useMutation({
    mutationFn: api.register,
    onSuccess: async (r) => {
      session.setToken(r.accessToken);
      toast.success("Workspace created");
      await goToOrg(r.organizationId);
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const onLogin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    session.setApiUrl(apiUrl);
    const f = new FormData(e.currentTarget);
    login.mutate({
      email: String(f.get("email")),
      password: String(f.get("password")),
    });
  };

  const onRegister = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    session.setApiUrl(apiUrl);
    const f = new FormData(e.currentTarget);
    register.mutate({
      name: String(f.get("name")),
      email: String(f.get("email")),
      password: String(f.get("password")),
      organizationName: String(f.get("organizationName")),
    });
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <Logo className="text-lg text-sidebar-accent-foreground" />
        <div className="relative z-10 max-w-lg">
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-sidebar-primary">
            Semantic governance
          </p>
          <h1 className="text-5xl font-semibold leading-[1.05] text-sidebar-accent-foreground">
            One trusted definition for every number your AI quotes.
          </h1>
          <p className="mt-6 text-lg text-sidebar-foreground/70">
            Curate Power BI measures, approve them, and hand your LLM only what's been signed off.
          </p>
          <ul className="mt-10 space-y-4 text-sm">
            {FEATURES.map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <Icon className="size-4 text-sidebar-primary" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <pre className="pointer-events-none absolute -right-10 bottom-10 font-mono text-xs leading-6 text-sidebar-foreground/15">
          {`Total Revenue :=
  SUMX ( Sales,
    Sales[Qty] * Sales[Price] )

Gross Margin % :=
  DIVIDE ( [Gross Profit],
    [Total Revenue] )`}
        </pre>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <Logo className="mb-10 lg:hidden" />
          <Tabs defaultValue="login">
            <TabsList className="mb-6 grid w-full grid-cols-2">
              <TabsTrigger value="login">Sign in</TabsTrigger>
              <TabsTrigger value="register">Create workspace</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <h2 className="text-2xl font-semibold">Welcome back</h2>
              <p className="mb-6 text-sm text-muted-foreground">
                Sign in to your organization.
              </p>
              <form onSubmit={onLogin} className="space-y-4">
                <Field id="email" label="Email" type="email" autoComplete="email" />
                <Field id="password" label="Password" type="password" autoComplete="current-password" />
                <Button type="submit" className="w-full" disabled={login.isPending}>
                  {login.isPending && <Loader2 className="animate-spin" />}
                  Sign in
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register">
              <h2 className="text-2xl font-semibold">Start a workspace</h2>
              <p className="mb-6 text-sm text-muted-foreground">
                You'll be the owner of a new organization.
              </p>
              <form onSubmit={onRegister} className="space-y-4">
                <Field id="name" label="Your name" minLength={2} autoComplete="name" />
                <Field id="organizationName" label="Organization" minLength={2} />
                <Field id="r-email" name="email" label="Email" type="email" autoComplete="email" />
                <Field
                  id="r-password"
                  name="password"
                  label="Password"
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  hint="At least 10 characters"
                />
                <Button type="submit" className="w-full" disabled={register.isPending}>
                  {register.isPending && <Loader2 className="animate-spin" />}
                  Create workspace
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          {/* <div className="mt-10 rounded-lg border bg-card p-4">
            <Label htmlFor="api-url" className="text-xs uppercase tracking-wider text-muted-foreground">
              API server
            </Label>
            <div className="mt-2 flex gap-2">
              <Input
                id="api-url"
                value={apiUrl}
                onChange={(e) => {
                  setApiUrl(e.target.value);
                  setHealth("idle");
                }}
                className="font-mono text-xs"
              />
              <Button type="button" variant="outline" onClick={check}>
                Test
              </Button>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              {health === "checking" && (
                <>
                  <Loader2 className="size-3 animate-spin" />
                  Checking…
                </>
              )}
              {health === "ok" && (
                <>
                  <CheckCircle2 className="size-3 text-emerald-500" />
                  Connected, database is up
                </>
              )}
              {health === "down" && (
                <>
                  <XCircle className="size-3 text-destructive" />
                  Unreachable — check the address and CORS_ORIGINS
                </>
              )}
              {health === "idle" && "The address where the governance API runs."}
            </p>
          </div> */}
        </div>
      </main>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  name,
  ...rest
}: { id: string; label: string; hint?: string; name?: string } & ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name ?? id} required {...rest} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}