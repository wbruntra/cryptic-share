const STORAGE_KEY = 'cryptic_share_last_finished'

export interface LastFinished {
  puzzleId: number
  finishedAt: number
}

/** Remember the most recent puzzle the user finished, so "Next up" can continue from there. */
export const saveLastFinished = (puzzleId: number) => {
  try {
    const value: LastFinished = { puzzleId, finishedAt: Date.now() }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch (e) {
    console.error('Failed to save last finished puzzle', e)
  }
}

export const getLastFinished = (): LastFinished | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return typeof parsed?.puzzleId === 'number' ? parsed : null
  } catch (e) {
    console.error('Failed to read last finished puzzle', e)
    return null
  }
}
