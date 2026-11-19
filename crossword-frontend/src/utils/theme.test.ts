import { describe, it, expect, beforeEach, vi } from 'vitest'
import { applyTheme, getStoredTheme, resolveTheme, storeTheme } from './theme'

function mockSystemTheme(dark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: dark && query.includes('dark'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
}

// Node's experimental global localStorage shadows jsdom's and is unusable without a flag,
// so tests use a tiny in-memory stand-in.
function stubLocalStorage() {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  })
}

describe('theme', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    stubLocalStorage()
    document.documentElement.removeAttribute('data-theme')
  })

  it('follows a dark device when nothing is saved', () => {
    mockSystemTheme(true)
    expect(resolveTheme()).toBe('dark')
  })

  it('follows a light device when nothing is saved', () => {
    mockSystemTheme(false)
    expect(resolveTheme()).toBe('light')
  })

  it('a saved choice beats the device setting', () => {
    mockSystemTheme(true)
    storeTheme('light')
    expect(resolveTheme()).toBe('light')
    mockSystemTheme(false)
    storeTheme('dark')
    expect(resolveTheme()).toBe('dark')
  })

  it('ignores junk in storage', () => {
    mockSystemTheme(false)
    localStorage.setItem('theme', 'purple')
    expect(getStoredTheme()).toBeNull()
    expect(resolveTheme()).toBe('light')
  })

  it('applyTheme sets the data-theme attribute', () => {
    applyTheme('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    applyTheme('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })
})
