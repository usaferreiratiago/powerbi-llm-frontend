// src/routes/index.tsx
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { LanguageCookieProvider } from "@/components/app/LanguageCookieManager";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Globe,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Logo } from "@/components/app/bits";
import { api, qk, session } from "@/lib/api";
import i18n, {
  changeLanguageAndPersist,
  getCurrentLanguage,
} from "@/i18n";
import {
  getStoredLanguage,
  setStoredLanguage,
} from "@/i18n/languages";

type AuthView = "auth" | "forgot" | "reset";

type SupportedLanguageCode = "en-US" | "pt-BR" | "es" | "fr" | "de" | "it";

interface LanguageOption {
  code: SupportedLanguageCode;
  shortLabel: string;
  name: string;
  nativeName: string;
  countryCode: "US" | "BR" | "ES" | "FR" | "DE" | "IT";
}

interface AuthMessageResponse {
  message: string;
}

interface ForgotPasswordPayload {
  email: string;
}

interface ResetPasswordPayload {
  token: string;
  newPassword: string;
}

interface MicrosoftLoginUrlResponse {
  authorizationUrl: string;
}

const tPage = (key: string, defaultValue?: string): string =>
  i18n.t(key, { defaultValue: defaultValue ?? key });

export const Route = createFileRoute("/")({
  // Session lives in localStorage, so this screen renders in the browser only.
  ssr: false,
  head: () => ({
    meta: [
      { title: tPage("Sign in — Ledger", "Sign in — Ledger") },
      {
        name: "description",
        content: tPage(
          "Sign in to govern your Power BI semantic models, measures and glossary.",
          "Sign in to govern your Power BI semantic models, measures and glossary.",
        ),
      },
      { property: "og:title", content: tPage("Sign in — Ledger", "Sign in — Ledger") },
      {
        property: "og:description",
        content: tPage(
          "Semantic governance and LLM-ready context for Power BI.",
          "Semantic governance and LLM-ready context for Power BI.",
        ),
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  {
    code: "en-US",
    shortLabel: "EN (US)",
    name: "English (United States)",
    nativeName: "English (US)",
    countryCode: "US",
  },
  {
    code: "pt-BR",
    shortLabel: "PT (BR)",
    name: "Portuguese (Brazil)",
    nativeName: "Português (Brasil)",
    countryCode: "BR",
  },
  {
    code: "es",
    shortLabel: "ES",
    name: "Spanish",
    nativeName: "Español",
    countryCode: "ES",
  },
  {
    code: "fr",
    shortLabel: "FR",
    name: "French",
    nativeName: "Français",
    countryCode: "FR",
  },
  {
    code: "de",
    shortLabel: "DE",
    name: "German",
    nativeName: "Deutsch",
    countryCode: "DE",
  },
  {
    code: "it",
    shortLabel: "IT",
    name: "Italian",
    nativeName: "Italiano",
    countryCode: "IT",
  },
] as const;

const FEATURES: [LucideIcon, string][] = [
  [ShieldCheck, "Approval workflow — editing a measure revokes its approval"],
  [Sparkles, "LLM context built from approved measures and glossary only"],
  [Server, "Multi-tenant, role-based, fully audited"],
];

function resolveLanguageOption(rawLang?: string | null): LanguageOption {
  const normalized = (rawLang ?? "en-US").trim().toLowerCase();
  if (normalized === "en" || normalized.startsWith("en-us") || normalized.startsWith("en")) {
    return LANGUAGE_OPTIONS[0];
  }
  if (normalized.startsWith("pt")) {
    return LANGUAGE_OPTIONS[1];
  }
  if (normalized.startsWith("es")) {
    return LANGUAGE_OPTIONS[2];
  }
  if (normalized.startsWith("fr")) {
    return LANGUAGE_OPTIONS[3];
  }
  if (normalized.startsWith("de")) {
    return LANGUAGE_OPTIONS[4];
  }
  if (normalized.startsWith("it")) {
    return LANGUAGE_OPTIONS[5];
  }
  return LANGUAGE_OPTIONS[0];
}

function CountryFlag({
  countryCode,
  className = "h-4 w-6",
}: {
  countryCode: LanguageOption["countryCode"];
  className?: string;
}) {
  switch (countryCode) {
    case "US":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 16"
          className={`${className} shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/15`}
        >
          <rect width="24" height="16" fill="#ffffff" />
          <rect y="0" width="24" height="1.23" fill="#b22234" />
          <rect y="2.46" width="24" height="1.23" fill="#b22234" />
          <rect y="4.92" width="24" height="1.23" fill="#b22234" />
          <rect y="7.38" width="24" height="1.23" fill="#b22234" />
          <rect y="9.84" width="24" height="1.23" fill="#b22234" />
          <rect y="12.3" width="24" height="1.23" fill="#b22234" />
          <rect y="14.76" width="24" height="1.24" fill="#b22234" />
          <rect width="10.4" height="8.62" fill="#3c3b6e" />
          <circle cx="2" cy="1.8" r="0.65" fill="#ffffff" />
          <circle cx="5.2" cy="1.8" r="0.65" fill="#ffffff" />
          <circle cx="8.4" cy="1.8" r="0.65" fill="#ffffff" />
          <circle cx="3.6" cy="4.3" r="0.65" fill="#ffffff" />
          <circle cx="6.8" cy="4.3" r="0.65" fill="#ffffff" />
          <circle cx="2" cy="6.8" r="0.65" fill="#ffffff" />
          <circle cx="5.2" cy="6.8" r="0.65" fill="#ffffff" />
          <circle cx="8.4" cy="6.8" r="0.65" fill="#ffffff" />
        </svg>
      );
    case "BR":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 16"
          className={`${className} shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/15`}
        >
          <rect width="24" height="16" fill="#009b3a" />
          <polygon points="12,2 21.5,8 12,14 2.5,8" fill="#ffdf00" />
          <circle cx="12" cy="8" r="3.8" fill="#002776" />
          <path
            d="M8.5 7.4 C10.6 6.8, 13.4 7.2, 15.5 8.6"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1"
          />
        </svg>
      );
    case "ES":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 16"
          className={`${className} shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/15`}
        >
          <rect width="24" height="4" y="0" fill="#aa151b" />
          <rect width="24" height="8" y="4" fill="#f1bf00" />
          <rect width="24" height="4" y="12" fill="#aa151b" />
        </svg>
      );
    case "FR":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 16"
          className={`${className} shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/15`}
        >
          <rect width="8" height="16" x="0" fill="#002395" />
          <rect width="8" height="16" x="8" fill="#ffffff" />
          <rect width="8" height="16" x="16" fill="#ed2939" />
        </svg>
      );
    case "DE":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 16"
          className={`${className} shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/15`}
        >
          <rect width="24" height="5.34" y="0" fill="#000000" />
          <rect width="24" height="5.33" y="5.34" fill="#dd0000" />
          <rect width="24" height="5.33" y="10.67" fill="#ffce00" />
        </svg>
      );
    case "IT":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 16"
          className={`${className} shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/15`}
        >
          <rect width="8" height="16" x="0" fill="#009246" />
          <rect width="8" height="16" x="8" fill="#ffffff" />
          <rect width="8" height="16" x="16" fill="#ce2b37" />
        </svg>
      );
  }
}

function LanguageSelector({
  selectedLanguage,
  onSelectLanguage,
  isChanging,
}: {
  selectedLanguage: LanguageOption;
  onSelectLanguage: (option: LanguageOption) => void;
  isChanging: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("Select language")}
        disabled={isChanging}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <CountryFlag countryCode={selectedLanguage.countryCode} />
        <span>{t(selectedLanguage.shortLabel)}</span>
        {isChanging ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground" />
        )}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
          />
          <ul
            role="listbox"
            aria-label={t("Available languages")}
            className="absolute right-0 z-40 mt-1.5 w-60 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
          >
            {LANGUAGE_OPTIONS.map((option) => {
              const isSelected = option.code === selectedLanguage.code;
              return (
                <li key={option.code}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setOpen(false);
                      onSelectLanguage(option);
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent ${
                      isSelected ? "bg-accent/70 font-medium" : ""
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CountryFlag countryCode={option.countryCode} />
                      <span className="truncate">
                        <span className="block text-foreground">
                          {t(option.name)}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {t(option.nativeName)}
                        </span>
                      </span>
                    </span>
                    {isSelected && (
                      <Check className="size-3.5 shrink-0 text-primary" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function getBaseApiUrl(): string {
  return session.getApiUrl().replace(/\/+$/, "");
}

function getResetTokenFromUrl(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  return params.get("resetToken")?.trim() ?? "";
}

function clearAuthQueryParams(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("resetToken");
  url.searchParams.delete("accessToken");
  url.searchParams.delete("microsoftError");
  window.history.replaceState({}, "", url.toString());
}

async function postAuthJson<TPayload extends object>(
  path: string,
  payload: TPayload,
): Promise<AuthMessageResponse> {
  const response = await fetch(`${getBaseApiUrl()}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | { message?: string | string[] }
    | null;

  if (!response.ok) {
    const detail = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message;
    throw new Error(
      detail ||
        tPage(
          `Request failed with status ${response.status}`,
          `Request failed with status ${response.status}`,
        ),
    );
  }

  return {
    message:
      typeof data?.message === "string"
        ? data.message
        : tPage("Request completed successfully.", "Request completed successfully."),
  };
}

function requestForgotPassword(
  payload: ForgotPasswordPayload,
): Promise<AuthMessageResponse> {
  return postAuthJson("/api/v1/auth/forgot-password", payload);
}

function requestResetPassword(
  payload: ResetPasswordPayload,
): Promise<AuthMessageResponse> {
  return postAuthJson("/api/v1/auth/reset-password", payload);
}

async function fetchMicrosoftAuthorizationUrl(): Promise<string> {
  const response = await fetch(`${getBaseApiUrl()}/api/v1/auth/microsoft/login`, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
  });

  const data = (await response.json().catch(() => null)) as
    | { authorizationUrl?: string; message?: string | string[] }
    | null;

  if (!response.ok) {
    const detail = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message;
    throw new Error(
      detail ||
        tPage(
          `Microsoft SSO initialization failed (${response.status}).`,
          `Microsoft SSO initialization failed (${response.status}).`,
        ),
    );
  }

  if (!data?.authorizationUrl) {
    throw new Error(
      tPage(
        "Microsoft authorization URL was not returned.",
        "Microsoft authorization URL was not returned.",
      ),
    );
  }

  return (data as MicrosoftLoginUrlResponse).authorizationUrl;
}

function MicrosoftIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 21 21"
      className="size-4 shrink-0"
    >
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

function AuthPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [resetToken, setResetToken] = useState<string>(() => getResetTokenFromUrl());
  const [view, setView] = useState<AuthView>(() =>
    getResetTokenFromUrl() ? "reset" : "auth",
  );
  const [forgotSubmitted, setForgotSubmitted] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<LanguageOption>(() =>
    resolveLanguageOption(getStoredLanguage?.() || getCurrentLanguage?.()),
  );
  const [changingLanguage, setChangingLanguage] = useState(false);

  const handleSelectLanguage = async (option: LanguageOption) => {
    setChangingLanguage(true);
    try {
      setStoredLanguage?.(option.code);
      await changeLanguageAndPersist(option.code);
      setSelectedLanguage(option);
      toast.success(`${t("Language set to")} ${t(option.name)}`);
    } catch (error) {
      toast.error(errMessage(error));
    } finally {
      setChangingLanguage(false);
    }
  };

  const goToOrg = async (orgId?: string) => {
    const me = await qc.fetchQuery({ queryKey: qk.me, queryFn: api.me });
    const id = orgId ?? me.memberships[0]?.organization.id;
    if (!id) {
      toast.error(t("Your account isn't in any organization yet."));
      return;
    }
    await navigate({ to: "/orgs/$orgId", params: { orgId: id } });
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const ssoToken = params.get("accessToken")?.trim();
      const ssoError = params.get("microsoftError")?.trim();

      if (ssoError) {
        clearAuthQueryParams();
        toast.error(decodeURIComponent(ssoError));
        return;
      }

      if (ssoToken) {
        session.setToken(ssoToken);
        clearAuthQueryParams();
        goToOrg().catch(() => {
          session.clear();
          toast.error(t("Unable to complete Microsoft sign-in."));
        });
        return;
      }
    }

    if (resetToken) return;
    if (session.getToken()) goToOrg().catch(() => session.clear());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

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
      toast.success(t("Workspace created"));
      await goToOrg(r.organizationId);
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const microsoftLogin = useMutation({
    mutationFn: fetchMicrosoftAuthorizationUrl,
    onSuccess: (authorizationUrl) => {
      window.location.assign(authorizationUrl);
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const forgotPassword = useMutation({
    mutationFn: requestForgotPassword,
    onSuccess: (res) => {
      setForgotSubmitted(true);
      toast.success(res.message);
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const resetPassword = useMutation({
    mutationFn: requestResetPassword,
    onSuccess: (res) => {
      toast.success(res.message);
      setResetToken("");
      clearAuthQueryParams();
      setView("auth");
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const onLogin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    login.mutate({
      email: String(f.get("email")),
      password: String(f.get("password")),
    });
  };

  const onRegister = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    register.mutate({
      name: String(f.get("name")),
      email: String(f.get("email")),
      password: String(f.get("password")),
      organizationName: String(f.get("organizationName")),
    });
  };

  const onForgotPassword = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    forgotPassword.mutate({
      email: String(f.get("email")),
    });
  };

  const onResetPassword = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const nextPassword = String(f.get("newPassword"));
    const confirmPassword = String(f.get("confirmPassword"));

    if (nextPassword !== confirmPassword) {
      toast.error(t("Passwords do not match."));
      return;
    }

    resetPassword.mutate({
      token: resetToken,
      newPassword: nextPassword,
    });
  };

  const renderMicrosoftSsoButton = () => (
    <div className="mt-6 space-y-4">
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-background px-2 text-muted-foreground">
            {t("Or continue with")}
          </span>
        </div>
      </div>

      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={microsoftLogin.isPending}
        onClick={() => microsoftLogin.mutate()}
      >
        {microsoftLogin.isPending ? (
          <Loader2 className="animate-spin" />
        ) : (
          <MicrosoftIcon />
        )}
        {t("Continue with Microsoft SSO")}
      </Button>
    </div>
  );

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <Logo className="text-lg text-sidebar-accent-foreground" />
        <div className="relative z-10 max-w-lg">
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-sidebar-primary">
            {t("Semantic governance")}
          </p>
          <h1 className="text-5xl font-semibold leading-[1.05] text-sidebar-accent-foreground">
            {t("One trusted definition for every number your AI quotes.")}
          </h1>
          <p className="mt-6 text-lg text-sidebar-foreground/70">
            {t(
              "Curate Power BI measures, approve them, and hand your LLM only what's been signed off.",
            )}
          </p>
          <ul className="mt-10 space-y-4 text-sm">
            {FEATURES.map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <Icon className="size-4 text-sidebar-primary" />
                {t(text)}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="flex flex-col p-6 sm:p-10">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground lg:visible">
            <Globe className="size-3.5" />
            <span>{t("Language")}</span>
          </div>
          <LanguageSelector
            selectedLanguage={selectedLanguage}
            onSelectLanguage={handleSelectLanguage}
            isChanging={changingLanguage}
          />
        </div>
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
        <div className="my-auto flex items-center justify-center py-8">
          <div className="w-full max-w-md">
            <Logo className="mb-10 lg:hidden" />

            {view === "auth" && (
              <Tabs defaultValue="login">
                <TabsList className="mb-6 grid w-full grid-cols-2">
                  <TabsTrigger value="login">{t("Sign in")}</TabsTrigger>
                  <TabsTrigger value="register">{t("Create workspace")}</TabsTrigger>
                </TabsList>

                <TabsContent value="login">
                  <h2 className="text-2xl font-semibold">{t("Welcome")}</h2>
                  <p className="mb-6 text-sm text-muted-foreground">
                    {t("Sign in to your organization.")}
                  </p>
                  <form onSubmit={onLogin} className="space-y-4">
                    <Field
                      id="email"
                      label={t("Email")}
                      type="email"
                      autoComplete="email"
                    />
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="password">{t("Password")}</Label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotSubmitted(false);
                            setView("forgot");
                          }}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          {t("Forgot password?")}
                        </button>
                      </div>
                      <Input
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={login.isPending}>
                      {login.isPending && <Loader2 className="animate-spin" />}
                      {t("Sign in")}
                    </Button>
                  </form>

                  {renderMicrosoftSsoButton()}
                </TabsContent>

                <TabsContent value="register">
                  <h2 className="text-2xl font-semibold">{t("Start a workspace")}</h2>
                  <p className="mb-6 text-sm text-muted-foreground">
                    {t("You'll be the owner of a new organization.")}
                  </p>
                  <form onSubmit={onRegister} className="space-y-4">
                    <Field
                      id="name"
                      label={t("Your name")}
                      minLength={2}
                      autoComplete="name"
                    />
                    <Field
                      id="organizationName"
                      label={t("Organization")}
                      minLength={2}
                    />
                    <Field
                      id="r-email"
                      name="email"
                      label={t("Email")}
                      type="email"
                      autoComplete="email"
                    />
                    <Field
                      id="r-password"
                      name="password"
                      label={t("Password")}
                      type="password"
                      minLength={10}
                      autoComplete="new-password"
                      hint={t("At least 10 characters")}
                    />
                    <Button type="submit" className="w-full" disabled={register.isPending}>
                      {register.isPending && <Loader2 className="animate-spin" />}
                      {t("Create workspace")}
                    </Button>
                  </form>

                  {renderMicrosoftSsoButton()}
                </TabsContent>
              </Tabs>
            )}

            {view === "forgot" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-semibold">{t("Forgot password")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("Enter your account email and we will send a password reset link.")}
                  </p>
                </div>

                {forgotSubmitted ? (
                  <div className="space-y-4 rounded-lg border bg-card p-4 text-sm">
                    <p className="text-foreground">
                      {t(
                        "If an account exists for that email address, a password reset link has been sent.",
                      )}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={() => {
                        setForgotSubmitted(false);
                        setView("auth");
                      }}
                    >
                      <ArrowLeft className="mr-2 size-4" />
                      {t("Back to sign in")}
                    </Button>
                  </div>
                ) : (
                  <form onSubmit={onForgotPassword} className="space-y-4">
                    <Field
                      id="forgot-email"
                      name="email"
                      label={t("Email")}
                      type="email"
                      autoComplete="email"
                    />
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={forgotPassword.isPending}
                    >
                      {forgotPassword.isPending && <Loader2 className="animate-spin" />}
                      {t("Send reset link")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full"
                      onClick={() => setView("auth")}
                    >
                      <ArrowLeft className="mr-2 size-4" />
                      {t("Back to sign in")}
                    </Button>
                  </form>
                )}
              </div>
            )}

            {view === "reset" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-semibold">{t("Reset password")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("Choose a new password for your account.")}
                  </p>
                </div>

                <form onSubmit={onResetPassword} className="space-y-4">
                  <Field
                    id="new-password"
                    name="newPassword"
                    label={t("New password")}
                    type="password"
                    minLength={10}
                    autoComplete="new-password"
                    hint={t("At least 10 characters")}
                  />
                  <Field
                    id="confirm-password"
                    name="confirmPassword"
                    label={t("Confirm new password")}
                    type="password"
                    minLength={10}
                    autoComplete="new-password"
                  />
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={resetPassword.isPending}
                  >
                    {resetPassword.isPending && <Loader2 className="animate-spin" />}
                    {t("Update password")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => setView("auth")}
                  >
                    <ArrowLeft className="mr-2 size-4" />
                    {t("Back to sign in")}
                  </Button>
                </form>
              </div>
            )}
          </div>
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