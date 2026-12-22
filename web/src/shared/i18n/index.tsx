import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en, type TranslationKey } from './en';
import { hu } from './hu';
import type { Locale, TranslationParams } from './types';

export { SUPPORTED_LOCALES, type Locale, type TranslationParams } from './types';
export type { TranslationKey } from './en';

const STORAGE_KEY = 'atrium-locale';

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  en,
  hu,
};

export function resolveInitialLocale(
  stored?: string | null,
  browserLang?: string | null,
): Locale {
  if (stored === 'en' || stored === 'hu') return stored;
  if (browserLang && browserLang.toLowerCase().startsWith('hu')) return 'hu';
  return 'en';
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const template = DICTIONARIES[locale][key] ?? en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, token: string) =>
    token in params ? String(params[token]) : `{${token}}`,
  );
}

export interface I18nContextValue {
  locale: Locale;
  intlLocale: string;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  intlLocale: 'en-US',
  setLocale: () => {},
  t: (key, params) => translate('en', key, params),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      return resolveInitialLocale(stored, window.navigator.language);
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      intlLocale: locale === 'hu' ? 'hu-HU' : 'en-US',
      setLocale,
      t,
    }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
