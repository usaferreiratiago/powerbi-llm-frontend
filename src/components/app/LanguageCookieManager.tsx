import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Globe, Loader2 } from "lucide-react";
import i18n, { changeLanguageAndPersist } from "@/i18n";
import { LANGUAGE_COOKIE_NAME, setStoredLanguage } from "@/i18n/languages";

/* -------------------------------------------------------------------------- */
/* Types & Constants                                                          */
/* -------------------------------------------------------------------------- */

export type SupportedLocale = "en" | "pt" | "es" | "fr" | "de" | "it" | "pl";

export interface LocaleOption {
  code: SupportedLocale;
  i18nCode: string;
  shortLabel: string;
  label: string;
  nativeLabel: string;
  countryCode: "US" | "BR" | "ES" | "FR" | "DE" | "IT" | "PL";
}

export const SUPPORTED_LOCALES: readonly LocaleOption[] = [
  {
    code: "en",
    i18nCode: "en-US",
    shortLabel: "EN (US)",
    label: "English (United States)",
    nativeLabel: "English (US)",
    countryCode: "US",
  },
  {
    code: "pt",
    i18nCode: "pt-BR",
    shortLabel: "PT (BR)",
    label: "Portuguese (Brazil)",
    nativeLabel: "Português (Brasil)",
    countryCode: "BR",
  },
  {
    code: "es",
    i18nCode: "es",
    shortLabel: "ES",
    label: "Spanish",
    nativeLabel: "Español",
    countryCode: "ES",
  },
  {
    code: "fr",
    i18nCode: "fr",
    shortLabel: "FR",
    label: "French",
    nativeLabel: "Français",
    countryCode: "FR",
  },
  {
    code: "de",
    i18nCode: "de",
    shortLabel: "DE",
    label: "German",
    nativeLabel: "Deutsch",
    countryCode: "DE",
  },
  {
    code: "it",
    i18nCode: "it",
    shortLabel: "IT",
    label: "Italian",
    nativeLabel: "Italiano",
    countryCode: "IT",
  },
  {
    code: "pl",
    i18nCode: "pl",
    shortLabel: "PL",
    label: "Poland",
    nativeLabel: "Polska",
    countryCode: "PL",
  },
] as const;

const DEFAULT_LOCALE: SupportedLocale = "en";
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // 1 year
const RTL_LOCALES = new Set<string>(["ar", "he", "fa", "ur"]);

/* -------------------------------------------------------------------------- */
/* Cookie & Storage Utilities                                                 */
/* -------------------------------------------------------------------------- */

export function normalizeLocale(raw?: string | null): SupportedLocale {
  if (!raw || typeof raw !== "string") {
    return DEFAULT_LOCALE;
  }

  const base = raw.trim().toLowerCase().split("-")[0];
  const match = SUPPORTED_LOCALES.find((item) => item.code === base);
  return match ? match.code : DEFAULT_LOCALE;
}

export function getLocaleOption(raw?: string | null): LocaleOption {
  const code = normalizeLocale(raw);
  return (
    SUPPORTED_LOCALES.find((item) => item.code === code) ?? SUPPORTED_LOCALES[0]
  );
}

export function readLanguageFromCookie(
  cookieName: string = LANGUAGE_COOKIE_NAME,
): SupportedLocale | null {
  if (typeof document === "undefined") {
    return null;
  }

  const encodedName = `${encodeURIComponent(cookieName)}=`;
  const entries = document.cookie ? document.cookie.split("; ") : [];

  for (const entry of entries) {
    if (entry.startsWith(encodedName)) {
      const rawValue = decodeURIComponent(entry.slice(encodedName.length)).trim();
      if (rawValue) {
        return normalizeLocale(rawValue);
      }
    }
  }

  return null;
}

export function writeLanguageToCookie(
  locale: string,
  cookieName: string = LANGUAGE_COOKIE_NAME,
  maxAgeSeconds: number = COOKIE_MAX_AGE_SECONDS,
): SupportedLocale {
  const normalized = normalizeLocale(locale);

  if (typeof document !== "undefined") {
    const isHttps =
      typeof window !== "undefined" && window.location.protocol === "https:";
    const secureAttribute = isHttps ? "; Secure" : "";

    document.cookie = [
      `${encodeURIComponent(cookieName)}=${encodeURIComponent(normalized)}`,
      "Path=/",
      `Max-Age=${maxAgeSeconds}`,
      "SameSite=Lax",
    ].join("; ") + secureAttribute;
  }

  try {
    setStoredLanguage?.(normalized);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(cookieName, normalized);
    }
  } catch {
    // Ignore storage quota or private-browsing errors.
  }

  return normalized;
}

export function getPersistedLanguage(
  cookieName: string = LANGUAGE_COOKIE_NAME,
): SupportedLocale {
  const fromCookie = readLanguageFromCookie(cookieName);
  if (fromCookie) {
    return fromCookie;
  }

  if (typeof window !== "undefined") {
    try {
      const fromStorage = window.localStorage.getItem(cookieName);
      if (fromStorage) {
        return normalizeLocale(fromStorage);
      }
    } catch {
      // Ignore storage access errors.
    }
  }

  return DEFAULT_LOCALE;
}

function syncHtmlLanguageAttributes(locale: SupportedLocale): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.lang = locale;
  document.documentElement.dir = RTL_LOCALES.has(locale) ? "rtl" : "ltr";
}

/* -------------------------------------------------------------------------- */
/* Context                                                                    */
/* -------------------------------------------------------------------------- */

interface LanguageContextValue {
  locale: SupportedLocale;
  currentOption: LocaleOption;
  isChanging: boolean;
  setLocale: (nextLocale: string) => Promise<void>;
}

const LanguageCookieContext = createContext<LanguageContextValue | null>(null);

export function usePersistedLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageCookieContext);
  if (!ctx) {
    throw new Error(
      "usePersistedLanguage must be used within a <LanguageCookieProvider />.",
    );
  }
  return ctx;
}

/* -------------------------------------------------------------------------- */
/* Provider (Restores cookie language immediately on mount / F5 / Ctrl+F5)   */
/* -------------------------------------------------------------------------- */

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function LanguageCookieProvider({
  children,
  cookieName = LANGUAGE_COOKIE_NAME,
  onLanguageChanged,
}: {
  children: ReactNode;
  cookieName?: string;
  onLanguageChanged?: (option: LocaleOption) => void;
}) {
  const [locale, setLocaleState] = useState<SupportedLocale>(() =>
    getPersistedLanguage(cookieName),
  );
  const [isChanging, setIsChanging] = useState(false);
  const hydratedRef = useRef(false);

  // Synchronize i18next and <html lang> before first paint so Ctrl+F5 never flashes the wrong language.
  useIsomorphicLayoutEffect(() => {
    const persisted = getPersistedLanguage(cookieName);
    writeLanguageToCookie(persisted, cookieName);
    syncHtmlLanguageAttributes(persisted);

    if (normalizeLocale(i18n.language) !== persisted) {
      void i18n.changeLanguage(persisted);
    }

    if (!hydratedRef.current) {
      hydratedRef.current = true;
      setLocaleState(persisted);
    }
  }, [cookieName]);

  // Keep state synced if another tab updates the cookie/localStorage.
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleStorageSync = (event: StorageEvent) => {
      if (event.key !== cookieName || !event.newValue) {
        return;
      }
      const next = normalizeLocale(event.newValue);
      writeLanguageToCookie(next, cookieName);
      syncHtmlLanguageAttributes(next);
      setLocaleState(next);
      void i18n.changeLanguage(next);
    };

    window.addEventListener("storage", handleStorageSync);
    return () => window.removeEventListener("storage", handleStorageSync);
  }, [cookieName]);

  const setLocale = useCallback(
    async (nextLocale: string) => {
      const normalized = normalizeLocale(nextLocale);
      setIsChanging(true);
      try {
        writeLanguageToCookie(normalized, cookieName);
        await changeLanguageAndPersist(normalized);
        syncHtmlLanguageAttributes(normalized);
        setLocaleState(normalized);
        onLanguageChanged?.(getLocaleOption(normalized));
      } finally {
        setIsChanging(false);
      }
    },
    [cookieName, onLanguageChanged],
  );

  const currentOption = useMemo(() => getLocaleOption(locale), [locale]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      currentOption,
      isChanging,
      setLocale,
    }),
    [locale, currentOption, isChanging, setLocale],
  );

  return (
    <LanguageCookieContext.Provider value={value}>
      {children}
    </LanguageCookieContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Country Flag Icons                                                         */
/* -------------------------------------------------------------------------- */

function CountryFlag({
  countryCode,
  className = "h-4 w-6",
}: {
  countryCode: LocaleOption["countryCode"];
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
      case "PL":
      return (
        <span
          className={`${className} inline-flex flex-col overflow-hidden rounded-sm border border-gray-200`}
          role="img"
          aria-label="Poland flag"
        >
          <span className="h-1/2 w-full bg-white" />
          <span className="h-1/2 w-full bg-red-600" />
        </span>
      );
  }
}

/* -------------------------------------------------------------------------- */
/* Ready-to-use Dropdown Switcher Component                                   */
/* -------------------------------------------------------------------------- */

export function LanguageCookieSwitcher({
  showLabel = false,
  align = "right",
}: {
  showLabel?: boolean;
  align?: "left" | "right";
}) {
  const { t } = useTranslation();
  const { currentOption, isChanging, setLocale } = usePersistedLanguage();
  const [open, setOpen] = useState(false);
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="inline-flex items-center gap-2">
      {showLabel && (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Globe className="size-3.5" />
          <span>{t("Language")}</span>
        </span>
      )}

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
          <CountryFlag countryCode={currentOption.countryCode} />
          <span>{t(currentOption.shortLabel)}</span>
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
              className={`absolute ${
                align === "right" ? "right-0" : "left-0"
              } z-40 mt-1.5 w-60 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md`}
            >
              {SUPPORTED_LOCALES.map((option) => {
                const isSelected = option.code === currentOption.code;
                return (
                  <li key={option.code}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setOpen(false);
                        void setLocale(option.code);
                      }}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent ${
                        isSelected ? "bg-accent/70 font-medium" : ""
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <CountryFlag countryCode={option.countryCode} />
                        <span className="truncate">
                          <span className="block text-foreground">
                            {t(option.label)}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
                            {option.nativeLabel}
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
    </div>
  );
}
