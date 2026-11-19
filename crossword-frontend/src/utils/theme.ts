export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'theme'

// Browser UI colours (mobile address bar etc.), matching --color-bg in index.css
const META_COLORS: Record<Theme, string> = { light: '#f8f9fa', dark: '#0f172a' }

/** The theme the player explicitly chose with the toggle, if any. */
export function getStoredTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

/** The device's light/dark preference. */
export function getSystemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** Explicit choice if there is one, otherwise follow the device. */
export function resolveTheme(): Theme {
  return getStoredTheme() ?? getSystemTheme()
}

/**
 * Single place that applies a theme. Both the CSS variables and Tailwind's `dark:` variant
 * (see @custom-variant in index.css) key off the data-theme attribute.
 * NOTE: index.html has a small inline copy of this logic that runs before first paint.
 */
export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLORS[theme])
}

/** Remember an explicit choice. Only call this when the player toggles, never automatically. */
export function storeTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // storage unavailable (private mode etc.); the choice just won't persist
  }
}
