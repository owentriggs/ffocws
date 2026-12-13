import { en, type Messages } from './en.ts';
import { cy } from './cy.ts';

/** The product is always one language at a time, never mixed. */
export const languages = ['cy', 'en'] as const;
export type Language = (typeof languages)[number];

export const messages: Record<Language, Messages> = { cy, en };

export function isLanguage(value: unknown): value is Language {
  return value === 'cy' || value === 'en';
}

/** Get the message tree for one language. */
export function getMessages(lang: Language): Messages {
  return messages[lang];
}

/** Pick a language from an Accept-Language header or navigator.languages. Welsh wins if listed at all. */
export function pickLanguage(preferred: readonly string[] | string | null | undefined, fallback: Language = 'en'): Language {
  const list = typeof preferred === 'string' ? preferred.split(',') : (preferred ?? []);
  for (const raw of list) {
    const code = raw.trim().slice(0, 2).toLowerCase();
    if (isLanguage(code)) return code;
  }
  return fallback;
}

/** Durations in the house style: "38 min" / "1h 23m" (en), "38 mun" / "1a 23m" (cy). */
export function formatDuration(totalMinutes: number, lang: Language): string {
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  if (h === 0) return lang === 'cy' ? `${m} mun` : `${m} min`;
  return lang === 'cy' ? `${h}a ${m}m` : `${h}h ${m}m`;
}

export type { Messages };
