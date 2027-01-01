import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import pl from "./locales/pl.json";

const LANG_KEY = "chess_trainer_lang";
export const SUPPORTED_LANGUAGES = ["pl", "en"] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];

function loadInitialLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "pl" || saved === "en") return saved;
  } catch {
    return "pl";
  }
  return "pl";
}

void i18n.use(initReactI18next).init({
  resources: {
    pl: { translation: pl },
    en: { translation: en },
  },
  lng: loadInitialLanguage(),
  fallbackLng: "pl",
  interpolation: { escapeValue: false },
});

export function changeAppLanguage(lang: AppLanguage): void {
  void i18n.changeLanguage(lang);
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    return;
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
    document.title = i18n.t("appTitle");
  }
}

export default i18n;
