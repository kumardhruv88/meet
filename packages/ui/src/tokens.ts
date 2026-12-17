/**
 * Crimson Night design tokens (docs/16). `styles/tokens.css` mirrors these
 * values for Tailwind; a test keeps the two in sync and verifies contrast.
 */

export const colors = {
  bg: '#0B0607',
  'surface-1': 'rgb(255 255 255 / 0.04)',
  'surface-2': 'rgb(255 255 255 / 0.07)',
  'surface-3': 'rgb(255 255 255 / 0.1)',
  'surface-tint': 'rgb(60 16 18 / 0.55)',
  'surface-solid': '#1E1214',
  line: 'rgb(255 255 255 / 0.08)',
  'line-strong': 'rgb(255 255 255 / 0.14)',
  accent: '#FF4545',
  'accent-solid': '#DC2F34',
  'accent-solid-hover': '#D42A2F',
  'accent-solid-press': '#BF2429',
  'accent-soft': 'rgb(255 69 69 / 0.16)',
  'fg-1': '#F5F5F5',
  'fg-2': '#A1A1AA',
  'fg-3': '#8A8A93',
  'fg-disabled': '#5A5A63',
  success: '#22C55E',
  warning: '#F5B70A',
  info: '#38BDF8',
  violet: '#9B6BFF',
} as const;

export type ColorToken = keyof typeof colors;

export const radii = { xs: '4px', sm: '8px', md: '12px', lg: '16px', xl: '20px' } as const;
