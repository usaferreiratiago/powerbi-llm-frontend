import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { getStoredLanguage, setStoredLanguage, LANGUAGE_COOKIE_NAME } from './languages';


const isBrowser = typeof window !== 'undefined';


const resources = {
  en: {
        translation: {}
  }
}



const savedLanguage = getStoredLanguage();


if (isBrowser) {

  const detectionOptions = {

    order: ['cookie', 'localStorage', 'navigator', 'htmlTag', 'path', 'subdomain'],
    

    lookupCookie: LANGUAGE_COOKIE_NAME,
    lookupLocalStorage: LANGUAGE_COOKIE_NAME,
    

    caches: ['cookie'],
    

    cookieMinutes: 365 * 24 * 60,
    cookieDomain: window.location.hostname,
    cookiePath: '/',
    cookieSecure: false,
    

    checkWhitelist: true
  };

  i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources,
      lng: savedLanguage,
      fallbackLng: 'en',
      supportedLngs: Object.keys(resources),
      detection: detectionOptions,
      interpolation: {
        escapeValue: false,
      },
      react: {
        useSuspense: false,
      },

      saveMissing: false,
      missingKeyHandler: (lng: string, ns: string, key: string) => {
        console.warn(`[i18n] Missing translation: ${key} for language ${lng}`);
      },

      initImmediate: false,

      ns: ['translation'],
      defaultNS: 'translation'
    });


  const originalChangeLanguage = i18n.changeLanguage.bind(i18n);
  i18n.changeLanguage = async function(lng: string, callback?: (error: any, t: any) => void) {
    try {

      setStoredLanguage(lng);
      

      return await originalChangeLanguage(lng, callback);
    } catch (error) {
      console.error('Error changing language:', error);
      if (callback) callback(error, null);
      throw error;
    }
  };


  console.log('[i18n] Initialized with language:', savedLanguage);
  console.log('[i18n] Available languages:', Object.keys(resources));
  console.log('[i18n] Document cookie:', document.cookie);
}


if (!isBrowser) {

  i18n
    .use(initReactI18next)
    .init({
      resources,
      lng: 'en',
      fallbackLng: 'en',
      interpolation: {
        escapeValue: false,
      },
      react: {
        useSuspense: false,
      },
      initImmediate: false
    });
}


export const changeLanguageAndPersist = async (langCode: string): Promise<void> => {
  if (!isBrowser) {
    console.warn('Cannot change language in server environment');
    return;
  }
  
  try {

    setStoredLanguage(langCode);
    

    await i18n.changeLanguage(langCode);
    
   
    if (['ar'].includes(langCode)) {
      if (isBrowser) {
        document.documentElement.dir = 'rtl';
      }
    } else if (isBrowser) {
      document.documentElement.dir = 'ltr';
    }
    
    console.log(`[i18n] Language changed to: ${langCode}`);
  } catch (error) {
    console.error('[i18n] Failed to change language:', error);
    throw error;
  }
};


export const changeLanguage = changeLanguageAndPersist;

export const getCurrentLanguage = (): string => {
  if (!isBrowser) return 'en';
  return i18n.language || savedLanguage;
};


export const isRTL = (): boolean => {
  if (!isBrowser) return false;
  const lang = getCurrentLanguage();
  return ['ar'].includes(lang);
};

export default i18n;