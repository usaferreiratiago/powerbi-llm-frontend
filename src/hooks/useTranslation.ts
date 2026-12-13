import i18n from "@/i18n";
import { changeLanguage } from "i18next";
import { useTranslation as useTranslationOriginal} from "react-i18next";

export const useTranslation = () => {
  try {
    return useTranslationOriginal();
  } catch(error) {
    console.warn("i18n not innitialized, using fallback");

    const browserLang =
    typeof navigator !== "undefined" && navigator.language
    ? navigator.language.split("-")[0] : "en";

    return {
      t: (key: string) => key,
        i18n: {
          language: browserLang || "en",
          changeLanguage: () => {}
        }
      
    }
  }
};