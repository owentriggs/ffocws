/**
 * Writes the Android string resources from this package, so the app and the web share one copy.
 *   pnpm --filter @ffocws/i18n android-strings
 * Output: apps/android/app/src/main/res/values/strings.xml (en) and values-cy/strings.xml.
 * Keys are flattened: welcome.title -> welcome_title. The generated files are committed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { messages, type Language } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const resDir = resolve(here, '../../../apps/android/app/src/main/res');

function flatten(obj: Record<string, unknown>, prefix = ''): [string, string][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'string' ? [[`${prefix}${k}`, v] as [string, string]] : flatten(v as Record<string, unknown>, `${prefix}${k}_`),
  );
}

function escape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/@/g, '\\@')
    .replace(/\?/g, '\\?');
}

/** Sections the app doesn't use (server emails, website account pages); kept out of the app. */
const serverOnly = new Set(['email', 'account']);

const folders: Record<Language, string> = { en: 'values', cy: 'values-cy' };

for (const lang of Object.keys(folders) as Language[]) {
  const tree = Object.fromEntries(Object.entries(messages[lang]).filter(([k]) => !serverOnly.has(k)));
  const lines = flatten(tree).map(
    ([k, v]) => `    <string name="${k}">${escape(v)}</string>`,
  );
  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Generated from packages/i18n by scripts/android-strings.ts. Do not edit by hand. -->',
    '<resources>',
    '    <string name="app_name" translatable="false">ffocws</string>',
    ...lines,
    '</resources>',
    '',
  ].join('\n');
  const out = resolve(resDir, folders[lang], 'strings.xml');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, xml);
  console.log(`wrote ${out} (${lines.length} strings)`);
}
