
export interface Language {
  code: string;
  name: string;
  country: string;
  flag: string;
}

export const languages: Language[] = [
//   { code: 'af', name: 'Afrikaans', country: 'South Africa', flag: '🇿🇦' },
//   { code: 'ar', name: 'العربية', country: 'المملكة العربية السعودية', flag: '🇸🇦' },
//   { code: 'be', name: 'Беларуская', country: 'Беларусь', flag: '🇧🇾' },
//   { code: 'ch', name: 'Deutsch', country: 'Schweiz', flag: '🇨🇭' },
//   { code: 'da', name: 'Dansk', country: 'Danmark', flag: '🇩🇰' },
//   { code: 'cs', name: 'Čeština', country: 'Česko', flag: '🇨🇿' },
//   { code: 'de', name: 'Deutsch', country: 'Deutschland', flag: '🇩🇪' },
//   { code: 'el', name: 'Ελληνικά', country: 'Ελλάδα', flag: '🇬🇷' },  
   { code: 'en', name: 'English', country: 'United States', flag: '🇺🇸' },
//   { code: 'ga', name: 'Gaeilge', country: 'Ireland', flag: '🇮🇪' },
//   { code: 'ms', name: 'Bahasa Melayu', country: 'Singapore', flag: '🇸🇬' },  
//   { code: 'es', name: 'Español', country: 'España', flag: '🇪🇸' },
//   { code: 'et', name: 'Eesti', country: 'Eesti', flag: '🇪🇪' },
//   { code: 'fi', name: 'Suomi', country: 'Suomi', flag: '🇫🇮' },
//   { code: 'fr', name: 'Français', country: 'France', flag: '🇫🇷' },
//   { code: 'hi', name: 'हिन्दी', country: 'भारत', flag: '🇮🇳' },
//   { code: 'hy', name: 'Հայերեն', country: 'Հայաստան', flag: '🇦🇲' },
//   { code: 'it', name: 'Italiano', country: 'Italia', flag: '🇮🇹' },
//   { code: 'ja', name: '日本語', country: '日本', flag: '🇯🇵' },
//   { code: 'ko', name: '한국어', country: '대한민국', flag: '🇰🇷' },
//   { code: 'lt', name: 'Lietuvių', country: 'Lietuva', flag: '🇱🇹' },
//   { code: 'nl', name: 'Nederlands', country: 'Nederland', flag: '🇳🇱' },
//   { code: 'no', name: 'Norsk', country: 'Norge', flag: '🇳🇴' },
//   { code: 'pl', name: 'Polski', country: 'Polska', flag: '🇵🇱' },
//   { code: 'pt', name: 'Português', country: 'Brasil', flag: '🇧🇷' },
//   { code: 'pt-pt', name: 'Português', country: 'Portugal', flag: '🇵🇹' },
//   { code: 'ro', name: 'Română', country: 'România', flag: '🇷🇴' },
//   { code: 'ru', name: 'Русский', country: 'Россия', flag: '🇷🇺' },
//   { code: 'sv', name: 'Svenska', country: 'Sverige', flag: '🇸🇪' },
//   { code: 'tr', name: 'Türkçe', country: 'Türkiye', flag: '🇹🇷' },
//   { code: 'uk', name: 'Українська', country: 'Україна', flag: '🇺🇦' },
//   { code: 'vi', name: 'Tiếng Việt', country: 'Việt Nam', flag: '🇻🇳' },
//   { code: 'zh', name: '中文', country: '中国', flag: '🇨🇳' }
];


const COOKIE_NAME = 'app_language';


export const readCookie = (): string | null => {
  if (typeof window === "undefined") return null;
  
  try {

    const match = document.cookie.match(new RegExp('(^|;\\s*)(' + COOKIE_NAME + ')=([^;]*)'));
    return match ? decodeURIComponent(match[3]) : null;
  } catch (error) {
    console.error('Error reading cookie:', error);
    return null;
  }
};


const writeCookie = (value: string): void => {
  if (typeof window === "undefined") return;
  
  try {

    const maxAge = 365 * 24 * 60 * 60;
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent(value)};path=/;max-age=${maxAge};SameSite=Lax`;
  } catch (error) {
    console.error('Error writing cookie:', error);
  }
};


export const deleteCookie = (): void => {
  if (typeof window === "undefined") return;
  document.cookie = `${COOKIE_NAME}=;path=/;max-age=0;SameSite=Lax`;
};


export const getStoredLanguage = (): string => {
  try {
    const saved = readCookie();
    

    if (typeof window !== 'undefined') {
      console.log('Cookie raw:', document.cookie);
      console.log('Cookie read:', saved);
    }
    

    const isValid = saved && languages.some(l => l.code === saved);
    return isValid ? saved : 'en';
  } catch (error) {
    console.error('Error in getStoredLanguage:', error);
    return 'en';
  }
};

export const setStoredLanguage = (code: string): void => {
  if (languages.some(l => l.code === code)) {
    writeCookie(code);
    

    if (typeof window !== 'undefined') {
      console.log('Language saved to cookie:', code);
      console.log('Cookie after save:', document.cookie);
    }
  } else {
    console.warn(`Tentando salvar idioma não suportado: ${code}`);
  }
};

export const getLanguageByCode = (code?: string) => {
  try {
    const langCode = code || getStoredLanguage();
    const lang = languages.find(l => l.code === langCode);
    
    if (lang) {
      return lang;
    }
    

    return languages.find(l => l.code === 'en') || languages[0];
  } catch (error) {
    console.error('Error in getLanguageByCode:', error);
    return languages.find(l => l.code === 'en') || languages[0];
  }
};


export const LANGUAGE_COOKIE_NAME = COOKIE_NAME;
/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */