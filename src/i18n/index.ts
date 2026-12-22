
import i18n, { type InitOptions, type Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import {
  getStoredLanguage,
  setStoredLanguage,
  LANGUAGE_COOKIE_NAME,
} from './languages';

const isBrowser = typeof window !== 'undefined';

const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/**
 * Load every JSON locale from the locales directory.
 *
 * Expected files:
 * src/i18n/locales/en.json
 * src/i18n/locales/pt.json
 * src/i18n/locales/es.json
 * ...
 */
const localeModules = import.meta.glob('./locales/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, unknown>>;

/**
 * Convert locale files into the i18next resource structure.
 *
 * Example:
 * en.json -> resources.en.translation
 * pt.json -> resources.pt.translation
 */
const resources = Object.fromEntries(
  Object.entries(localeModules).map(([filePath, translations]) => {
    const fileName = filePath.split('/').pop() ?? 'en.json';

    const languageCode = fileName
      .replace(/\.json$/i, '')
      .toLowerCase()
      .split('-')[0];

    return [
      languageCode,
      {
        translation: translations,
      },
    ];
  }),
) as Resource;

const availableLanguages = Object.keys(resources);

const DEFAULT_LANGUAGE = resources.en
  ? 'en'
  : availableLanguages[0] ?? 'en';

if (availableLanguages.length === 0 && import.meta.env.DEV) {
  console.warn('[i18n] No locale JSON files found in src/i18n/locales.');
}

function normalizeLanguageCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') {
    return DEFAULT_LANGUAGE;
  }

  const normalized = raw.trim().toLowerCase();

  if (!normalized) {
    return DEFAULT_LANGUAGE;
  }

  const baseLanguage = normalized.split('-')[0];

  if (
    baseLanguage &&
    Object.prototype.hasOwnProperty.call(resources, baseLanguage)
  ) {
    return baseLanguage;
  }

  return DEFAULT_LANGUAGE;
}

function readLanguageCookie(): string | null {
  if (!isBrowser || typeof document === 'undefined') {
    return null;
  }

  const prefix = `${encodeURIComponent(LANGUAGE_COOKIE_NAME)}=`;

  const cookies = document.cookie
    ? document.cookie.split(';').map((cookie) => cookie.trim())
    : [];

  for (const cookie of cookies) {
    if (cookie.startsWith(prefix)) {
      try {
        const value = decodeURIComponent(
          cookie.slice(prefix.length),
        ).trim();

        return value || null;
      } catch {
        return null;
      }
    }
  }

  return null;
}

function writeLanguageCookie(langCode: string): void {
  if (!isBrowser || typeof document === 'undefined') {
    return;
  }

  const normalized = normalizeLanguageCode(langCode);

  const secureFlag =
    window.location.protocol === 'https:' ? '; Secure' : '';

  document.cookie =
    `${encodeURIComponent(LANGUAGE_COOKIE_NAME)}=` +
    `${encodeURIComponent(normalized)}; ` +
    `Path=/; ` +
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}; ` +
    `SameSite=Lax${secureFlag}`;
}

function resolveInitialLanguage(): string | undefined {
  const cookieLanguage = readLanguageCookie();

  if (cookieLanguage) {
    return normalizeLanguageCode(cookieLanguage);
  }

  const storedLanguage = getStoredLanguage?.();

  if (
    typeof storedLanguage === 'string' &&
    storedLanguage.trim()
  ) {
    return normalizeLanguageCode(storedLanguage);
  }

  return undefined;
}

function applyDocumentDirection(langCode: string): void {
  if (!isBrowser || typeof document === 'undefined') {
    return;
  }

  const baseLanguage = normalizeLanguageCode(langCode);

  document.documentElement.lang = baseLanguage;
  document.documentElement.dir = RTL_LANGUAGES.has(baseLanguage)
    ? 'rtl'
    : 'ltr';
}

const baseOptions: InitOptions = {
  resources,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: availableLanguages,
  load: 'languageOnly',

  interpolation: {
    escapeValue: false,
  },

  react: {
    useSuspense: false,
  },

  saveMissing: false,

  missingKeyHandler: (
    languages,
    namespace,
    key,
  ): void => {
    if (import.meta.env.DEV) {
      console.warn(
        `[i18n] Missing translation key "${key}" ` +
        `in namespace "${namespace}" ` +
        `for languages: ${languages.join(', ')}`,
      );
    }
  },

  ns: ['translation'],
  defaultNS: 'translation',
};

if (isBrowser) {
  const initialLanguage = resolveInitialLanguage();

  if (initialLanguage) {
    writeLanguageCookie(initialLanguage);
    setStoredLanguage?.(initialLanguage);
  }

  const detectionOptions = {
    order: [
      'cookie',
      'localStorage',
      'navigator',
      'htmlTag',
    ],

    lookupCookie: LANGUAGE_COOKIE_NAME,
    lookupLocalStorage: LANGUAGE_COOKIE_NAME,

    caches: ['cookie', 'localStorage'],

    cookieMinutes: 365 * 24 * 60,
    cookiePath: '/',

    cookieSecure: window.location.protocol === 'https:',

    cookieOptions: {
      path: '/',
      sameSite: 'lax' as const,
      secure: window.location.protocol === 'https:',
    },
  };

  void i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      ...baseOptions,
      ...(initialLanguage ? { lng: initialLanguage } : {}),
      detection: detectionOptions,
    })
    .then(() => {
      const currentLanguage = normalizeLanguageCode(
        i18n.resolvedLanguage || i18n.language,
      );

      writeLanguageCookie(currentLanguage);
      setStoredLanguage?.(currentLanguage);
      applyDocumentDirection(currentLanguage);

      if (import.meta.env.DEV) {
        console.log(
          '[i18n] Initialized with language:',
          currentLanguage,
        );

        console.log(
          '[i18n] Available languages:',
          availableLanguages,
        );
      }
    })
    .catch((error: unknown) => {
      console.error('[i18n] Initialization failed:', error);
    });

  /**
   * Keep the document direction and persisted language
   * synchronized whenever the active language changes.
   */
  i18n.on('languageChanged', (language: string) => {
    const normalizedLanguage = normalizeLanguageCode(language);

    writeLanguageCookie(normalizedLanguage);
    setStoredLanguage?.(normalizedLanguage);
    applyDocumentDirection(normalizedLanguage);
  });
} else {
  void i18n.use(initReactI18next).init({
    ...baseOptions,
    lng: DEFAULT_LANGUAGE,
  });
}

/**
 * Change the active language and persist the selection.
 */
export const changeLanguageAndPersist = async (
  langCode: string,
): Promise<void> => {
  if (!isBrowser) {
    console.warn(
      '[i18n] Cannot change language in server environment.',
    );
    return;
  }

  const normalizedLanguage = normalizeLanguageCode(langCode);

  try {
    await i18n.changeLanguage(normalizedLanguage);

    writeLanguageCookie(normalizedLanguage);
    setStoredLanguage?.(normalizedLanguage);
    applyDocumentDirection(normalizedLanguage);
  } catch (error) {
    console.error('[i18n] Failed to change language:', error);
    throw error;
  }
};

export const changeLanguage = changeLanguageAndPersist;

/**
 * Return the currently active language.
 */
export const getCurrentLanguage = (): string => {
  if (!isBrowser) {
    return DEFAULT_LANGUAGE;
  }

  return normalizeLanguageCode(
    i18n.resolvedLanguage ||
      i18n.language ||
      readLanguageCookie() ||
      DEFAULT_LANGUAGE,
  );
};

/**
 * Check whether the active language uses RTL direction.
 */
export const isRTL = (): boolean => {
  if (!isBrowser) {
    return false;
  }

  return RTL_LANGUAGES.has(getCurrentLanguage());
};

/**
 * Return all available locale codes.
 */
export const getAvailableLanguages = (): string[] => {
  return [...availableLanguages];
};

export default i18n;



/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */
