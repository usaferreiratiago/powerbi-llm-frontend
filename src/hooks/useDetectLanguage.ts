import { useEffect, useState } from 'react';
import { languages, Language, getLanguageByCode, readCookie, setStoredLanguage } from "../i18n/languages";


const countryToLanguageCode: Record<string, string> = {
  DE: 'de',
  US: 'en',
  ES: 'es',
  FR: 'fr',
  IN: 'en',
  IT: 'it',
  JP: 'ja',
  PL: 'pl',
  BR: 'pt',
  RU: 'ru',
  CN: 'zh',
  SA: 'ar',
  UA: 'uk',
  SG: 'en',
  SG_MS: 'sg-ms',
  SG_TA: 'sg-ta'
};

export const useDetectLanguage = () => {
  const defaultLanguage = languages.find(lang => lang.code === "en")!;
  const [language, setLanguage] = useState<Language>(defaultLanguage);

  useEffect(() => {
    let canceled = false;

    const fetchGeo = async () => {

      const urls = [
        'https://ipinfo.io/json?token=501f1b10560b3a',
        'https://geolocation-db.com/json/',
        'https://ipwho.is/'
      ];

      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;

          const data = await res.json();
          
          const countryCode = (data.country || data.country_code || data.countryCode || '').toUpperCase();
          if (!countryCode) continue;

          
          const langCode = countryToLanguageCode[countryCode] || 'en';
          const newLang = getLanguageByCode(langCode);

          if (newLang && !canceled) {
            setLanguage(newLang);
            
            setStoredLanguage(langCode);
            return;
          }
        } catch (err) {
          console.warn('Falha ao detectar idioma pelo IP:', err);
          continue;
        }
      }

      
      if (!canceled) {
        setLanguage(defaultLanguage);
        setStoredLanguage('en');
      }
    };

    
    const storedLangCode = readCookie();
    if (storedLangCode) {
      
      const storedLang = getLanguageByCode(storedLangCode);
      if (storedLang && !canceled) {
        setLanguage(storedLang);
      }
    } else {
      
      fetchGeo();
    }

    return () => {
      canceled = true;
    };
  }, []);

  return language;
};