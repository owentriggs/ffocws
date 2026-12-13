/**
 * ffocws design tokens.
 * Source of truth: the "ffocws" design system artifact (project/tokens.json).
 * Keep these values in step with it; tokens.css mirrors them as CSS variables.
 */

export const color = {
  'chalk-100': '#f2efe9', // page background; text on ink and orange
  'chalk-200': '#e4e0d8', // cards, fields, secondary buttons, tab bar
  'chalk-300': '#d9d4ca', // inside a card: badges, stat tiles, dividers
  'chalk-400': '#cbc5b9', // chart bars, ripples, switch off
  ink: '#1e1e1e', // primary text, main buttons
  'ink-muted': '#5f594f', // secondary text (keep off chalk-400)
  'ink-faint': '#7a7368', // placeholders only, never body text
  orange: '#ff570a', // the one accent: header tab, live states, dock mark. Never a button fill.
  'orange-glow': 'rgba(255,87,10,0.28)',
  'dock-offline': '#a49d91',
  scrim: 'rgba(30,30,30,0.5)',
} as const;

export const semantic = {
  bg: color['chalk-100'],
  surface: color['chalk-200'],
  surfaceInset: color['chalk-300'],
  line: color['chalk-300'],
  text: color.ink,
  textMuted: color['ink-muted'],
  accent: color.orange,
  onAccent: color['chalk-100'],
  action: color.ink,
  onAction: color['chalk-100'],
} as const;

/** Squircle radii (use with corner-shape: squircle on the web). */
export const radius = {
  hero: 44,
  sheet: 40,
  panel: 36,
  card: 32,
  buttonXl: 30,
  button: 26,
  buttonSecondary: 24,
  buttonMedium: 20,
  inset: 18,
  control: 16,
  iconTile: 14,
  badge: 10,
  bar: 4,
  track: 2,
} as const;

/** Smaller radii for the dense desktop admin (from the stack plan). */
export const adminRadius = {
  card: 20,
  control: 12,
  badge: 8,
} as const;

export const space = {
  2: 2, 4: 4, 6: 6, 8: 8, 10: 10, 12: 12, 14: 14, 16: 16,
  18: 18, 20: 20, 22: 22, 28: 28, 32: 32, 40: 40,
} as const;

export const size = {
  headerTab: 88,
  buttonXl: 76,
  button: 64,
  buttonSecondary: 56,
  buttonMedium: 52,
  textLink: 48,
  touch: 44,
  iconTile: 40,
  tabBar: 92,
  progress: 4,
  liveDot: 10,
  icon: 20,
} as const;

export const font = {
  family: '"Google Sans Flex", system-ui, -apple-system, sans-serif',
  /** Variable font axes. ROND is 40 everywhere. */
  googleFontsUrl:
    'https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wdth,wght,ROND@75..125,300..900,0..100&display=swap',
  rond: 40,
  weight: { body: 400, muted: 520, medium: 560, button: 600, row: 620, title: 720, display: 860 },
} as const;

export const opacity = { disabled: 0.45 } as const;

export type ColorToken = keyof typeof color;
