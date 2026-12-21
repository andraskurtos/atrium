export type Locale = 'en' | 'hu';

export const SUPPORTED_LOCALES: readonly { code: Locale; label: string; nativeLabel: string }[] = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'hu', label: 'Hungarian', nativeLabel: 'Magyar' },
] as const;

export type TranslationParams = Record<string, string | number>;
