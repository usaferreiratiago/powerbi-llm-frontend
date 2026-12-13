import i18n, { type Callback, type InitOptions, type TFunction } from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import {
  getStoredLanguage,
  setStoredLanguage,
  LANGUAGE_COOKIE_NAME,
} from './languages';

const isBrowser = typeof window !== 'undefined';

const resources = {
  en: {
    translation: {},
  },
} as const;

const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);

function resolveInitialLanguage(): string {
  const stored = getStoredLanguage?.();
  if (typeof stored === 'string' && stored.trim()) {
    return stored.trim();
  }
  return 'en';
}

const savedLanguage = resolveInitialLanguage();

function applyDocumentDirection(langCode: string): void {
  if (!isBrowser) {
    return;
  }
  const baseLang = langCode.toLowerCase().split('-')[0];
  document.documentElement.dir = RTL_LANGUAGES.has(baseLang) ? 'rtl' : 'ltr';
}

const baseOptions: InitOptions = {
  resources,
  fallbackLng: 'en',
  supportedLngs: Object.keys(resources),
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
  saveMissing: false,
  missingKeyHandler: (
    lngs: readonly string[],
    ns: string,
    key: string,
    _fallbackValue: string,
    _updateMissing: boolean,
    _options: unknown,
  ): void => {
    if (import.meta.env.DEV) {
      console.warn(
        `[i18n] Missing translation key "${key}" in namespace "${ns}" for languages: ${lngs.join(', ')}`,
      );
    }
  },
  ns: ['translation'],
  defaultNS: 'translation',
};

if (isBrowser) {
  const detectionOptions = {
    order: [
      'cookie',
      'localStorage',
      'navigator',
      'htmlTag',
      'path',
      'subdomain',
    ],
    lookupCookie: LANGUAGE_COOKIE_NAME,
    lookupLocalStorage: LANGUAGE_COOKIE_NAME,
    caches: ['cookie'],
    cookieMinutes: 365 * 24 * 60,
    cookieDomain: window.location.hostname,
    cookiePath: '/',
    cookieSecure: window.location.protocol === 'https:',
    checkWhitelist: true,
  };

  void i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      ...baseOptions,
      lng: savedLanguage,
      detection: detectionOptions,
    });

  const originalChangeLanguage = i18n.changeLanguage.bind(i18n);

  i18n.changeLanguage = async function (
    lng?: string,
    callback?: Callback,
  ): Promise<TFunction<'translation', undefined>> {
    const targetLang = lng?.trim() || 'en';
    try {
      setStoredLanguage(targetLang);
      const t = await originalChangeLanguage(targetLang, callback);
      applyDocumentDirection(targetLang);
      return t as TFunction<'translation', undefined>;
    } catch (error) {
      console.error('[i18n] Error changing language:', error);
      if (callback) {
        callback(error, i18n.getFixedT(targetLang, 'translation'));
      }
      throw error;
    }
  };

  applyDocumentDirection(savedLanguage);

  if (import.meta.env.DEV) {
    console.log('[i18n] Initialized with language:', savedLanguage);
    console.log('[i18n] Available languages:', Object.keys(resources));
  }
} else {
  void i18n.use(initReactI18next).init({
    ...baseOptions,
    lng: 'en',
  });
}

export const changeLanguageAndPersist = async (
  langCode: string,
): Promise<void> => {
  if (!isBrowser) {
    console.warn('[i18n] Cannot change language in server environment');
    return;
  }

  try {
    const normalizedLang = langCode.trim() || 'en';
    setStoredLanguage(normalizedLang);
    await i18n.changeLanguage(normalizedLang);
    applyDocumentDirection(normalizedLang);
  } catch (error) {
    console.error('[i18n] Failed to change language:', error);
    throw error;
  }
};

export const changeLanguage = changeLanguageAndPersist;

export const getCurrentLanguage = (): string => {
  if (!isBrowser) {
    return 'en';
  }
  return i18n.language || savedLanguage || 'en';
};

export const isRTL = (): boolean => {
  if (!isBrowser) {
    return false;
  }
  const baseLang = getCurrentLanguage().toLowerCase().split('-')[0];
  return RTL_LANGUAGES.has(baseLang);
};

export default i18n;
