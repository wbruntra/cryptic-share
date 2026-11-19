import { createSlice, createSelector, type PayloadAction } from '@reduxjs/toolkit'
import type { CellType, Direction, Clue } from '@/types'
import {
  socketReceivedPuzzleUpdated,
  socketReceivedCellUpdated,
  socketReceivedWordClaimed,
  socketReceivedAnswerFeedback,
  socketReceivedPuzzleComplete,
} from '../actions/socketActions'
import { getCellsForClue } from '@/utils/lockCells'

interface Cursor {
  r: number
  c: number
  direction: Direction
}

export interface PuzzleState {
  // Core data
  grid: CellType[][]
  answers: string[]
  clues: { across: Clue[]; down: Clue[] } | null
  title: string
  sessionId: string | null
  puzzleId: number | null
  answersEncrypted: {
    across: Record<string, string>
    down: Record<string, string>
  } | null

  // UI state
  cursor: Cursor | null
  changedCells: string[]
  showChangeNotification: boolean
  correctFlashCells: string[]
  incorrectFlashCells: string[]
  isHintModalOpen: boolean
  errorCells: string[]
  isChecking: boolean
  checkResult: {
    message: string | null
    errorCount: number
    totalChecked: number
    isComplete: boolean
    show: boolean
  }

  // Attributions (who solved which word) — locked cells are derived from this
  attributions: Record<string, { userId: number | null; username: string; timestamp: string }>

  // Lock mode toggle
  isLockModeEnabled: boolean

  // Puzzle completion
  puzzleComplete: boolean

  // Meta
  isLoading: boolean
  error: string | null
  lastSyncedAt: number
}

const initialState: PuzzleState = {
  grid: [],
  answers: [],
  clues: null,
  title: '',
  sessionId: null,
  puzzleId: null,
  answersEncrypted: null,
  cursor: null,
  changedCells: [],
  showChangeNotification: false,
  correctFlashCells: [],
  incorrectFlashCells: [],
  isHintModalOpen: false,
  errorCells: [],
  isChecking: false,
  checkResult: {
    message: null,
    errorCount: 0,
    totalChecked: 0,
    isComplete: false,
    show: false,
  },
  attributions: {},
  isLockModeEnabled: true,
  puzzleComplete: false,
  isLoading: false,
  error: null,
  lastSyncedAt: 0,
}

// Helper to normalize state to grid dimensions
function normalizeToGrid(state: string[], rows: number, cols: number): string[] {
  const result: string[] = []

  for (let r = 0; r < rows; r++) {
    let row = state[r] || ''
    if (row.length !== cols) {
      row = row.padEnd(cols, ' ').slice(0, cols)
    }
    result.push(row)
  }

  return result
}

const puzzleSlice = createSlice({
  name: 'puzzle',
  initialState,
  reducers: {
    loadSessionStart: (state) => {
      state.isLoading = true
      state.error = null
      state.grid = []
      state.answers = []
      state.clues = null
      state.title = ''
      state.sessionId = null
      state.puzzleId = null
      state.answersEncrypted = null
      state.cursor = null
      state.attributions = {}
      state.puzzleComplete = false
    },
    loadSessionSuccess: (
      state,
      action: PayloadAction<{
        grid: string
        clues: { across: Clue[]; down: Clue[] }
        title: string
        sessionState: string[]
        sessionId: string
        puzzleId: number
        answersEncrypted?: {
          across: Record<string, string>
          down: Record<string, string>
        }
        attributions?: Record<
          string,
          { userId: number | null; username: string; timestamp: string }
        >
      }>,
    ) => {
      const {
        grid: gridString,
        clues,
        title,
        sessionState,
        sessionId,
        puzzleId,
        answersEncrypted,
        attributions,
      } = action.payload

      // Parse grid
      const parsedGrid = gridString
        .split('\n')
        .map((row: string) => row.trim().split(' ') as CellType[])

      const rows = parsedGrid.length
      const cols = parsedGrid[0]?.length || 0

      // Normalize answers
      const normalizedAnswers =
        sessionState?.length > 0
          ? normalizeToGrid(sessionState, rows, cols)
          : Array(rows).fill(' '.repeat(cols))

      state.grid = parsedGrid
      state.clues = clues
      state.title = title
      state.answers = normalizedAnswers
      state.sessionId = sessionId
      state.puzzleId = puzzleId
      state.answersEncrypted = answersEncrypted || null
      state.attributions = attributions || {}
      state.isLoading = false
      state.lastSyncedAt = Date.now()
    },
    loadSessionError: (state, action: PayloadAction<string>) => {
      state.isLoading = false
      state.error = action.payload
    },
    setCursor: (state, action: PayloadAction<Cursor>) => {
      state.cursor = action.payload
    },
    toggleDirection: (state) => {
      if (!state.cursor) return
      const { r, c } = state.cursor
      const playable = (rr: number, cc: number) =>
        rr >= 0 && rr < state.grid.length && cc >= 0 && cc < state.grid[0].length && state.grid[rr][cc] !== 'B'
      // Only toggle when the cell is part of both an across and a down word
      const isHorizontal = playable(r, c - 1) || playable(r, c + 1)
      const isVertical = playable(r - 1, c) || playable(r + 1, c)
      if (!isHorizontal || !isVertical) return
      state.cursor.direction = state.cursor.direction === 'across' ? 'down' : 'across'
    },
    moveCursor: (state, action: PayloadAction<{ direction: Direction; delta: number }>) => {
      if (!state.cursor || state.grid.length === 0) return

      const { direction, delta } = action.payload
      let { r, c } = state.cursor

      // Always update direction to match movement intent
      state.cursor.direction = direction

      if (direction === 'across') c += delta
      else r += delta

      // Find next playable cell
      let loopCount = 0
      while (loopCount < 100) {
        if (r < 0 || r >= state.grid.length || c < 0 || c >= state.grid[0].length) {
          break
        }
        if (state.grid[r][c] !== 'B') {
          state.cursor = { ...state.cursor, r, c, direction }
          return
        }
        if (direction === 'across') c += delta
        else r += delta
        loopCount++
      }
    },
    updateCell: (state, action: PayloadAction<{ r: number; c: number; value: string }>) => {
      const { r, c, value } = action.payload
      if (r >= 0 && r < state.answers.length) {
        const row = state.answers[r] || ''
        state.answers[r] = row.substring(0, c) + value + row.substring(c + 1)
        if (state.errorCells.length > 0) {
          const key = `${r}-${c}`
          state.errorCells = state.errorCells.filter((cell) => cell !== key)
        }
      }
    },
    syncFromServer: (state, action: PayloadAction<string[]>) => {
      const serverState = action.payload
      if (!serverState || state.grid.length === 0) return

      const normalizedServer = normalizeToGrid(
        serverState,
        state.grid.length,
        state.grid[0].length,
      )

      // Find changed cells
      const changedCells: string[] = []
      for (let r = 0; r < normalizedServer.length; r++) {
        const localRow = state.answers[r] || ''
        const serverRow = normalizedServer[r] || ''
        for (let c = 0; c < serverRow.length; c++) {
          if (localRow[c] !== serverRow[c]) {
            changedCells.push(`${r}-${c}`)
          }
        }
      }

      state.answers = normalizedServer
      state.changedCells = changedCells
      state.showChangeNotification = changedCells.length > 0
      state.lastSyncedAt = Date.now()
    },
    dismissChangeNotification: (state) => {
      state.changedCells = []
      state.showChangeNotification = false
    },
    addChangedCells: (state, action: PayloadAction<string[]>) => {
      const uniqueChanged = new Set([...state.changedCells, ...action.payload])
      state.changedCells = Array.from(uniqueChanged)
      if (action.payload.length > 0) {
        state.showChangeNotification = true
      }
    },
    setCorrectFlashCells: (state, action: PayloadAction<string[]>) => {
      // Additive (union, deduped): a single keystroke can complete both the
      // across and down word sharing the typed cell. Each completion dispatches
      // its own cells, and we want every completed cell to flash, not just the
      // last one. The shared timeout clears all of them together after 500ms.
      state.correctFlashCells = Array.from(
        new Set([...state.correctFlashCells, ...action.payload]),
      )
    },
    setIncorrectFlashCells: (state, action: PayloadAction<string[]>) => {
      state.incorrectFlashCells = Array.from(
        new Set([...state.incorrectFlashCells, ...action.payload]),
      )
    },
    clearFlashCells: (state) => {
      state.correctFlashCells = []
      state.incorrectFlashCells = []
    },
    setErrorCells: (state, action: PayloadAction<string[]>) => {
      state.errorCells = action.payload
    },
    clearErrorCells: (state) => {
      state.errorCells = []
    },
    setCheckInProgress: (state, action: PayloadAction<boolean>) => {
      state.isChecking = action.payload
    },
    setCheckResult: (
      state,
      action: PayloadAction<{ errorCells: string[]; totalChecked?: number; isComplete?: boolean }>,
    ) => {
      const errorCount = action.payload.errorCells.length
      state.errorCells = action.payload.errorCells
      state.checkResult = {
        errorCount,
        totalChecked: action.payload.totalChecked || 0,
        isComplete: action.payload.isComplete || false,
        message:
          errorCount === 0
            ? `Good job! All ${action.payload.totalChecked || 0} checked answers are correct.`
            : `${errorCount} cells incorrect`,
        show: errorCount === 0,
      }
    },
    dismissCheckResult: (state) => {
      state.checkResult.show = false
      state.checkResult.message = null
    },
    setHintModalOpen: (state, action: PayloadAction<boolean>) => {
      state.isHintModalOpen = action.payload
    },
    setAttribution: (
      state,
      action: PayloadAction<{
        clueKey: string
        userId: number | null
        username: string
        timestamp: string
      }>,
    ) => {
      const { clueKey, userId, username, timestamp } = action.payload
      state.attributions[clueKey] = { userId, username, timestamp }
    },

    toggleLockMode: (state) => {
      state.isLockModeEnabled = !state.isLockModeEnabled
    },

    setPuzzleComplete: (state, action: PayloadAction<boolean>) => {
      state.puzzleComplete = action.payload
    },
    clearPuzzle: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(socketReceivedPuzzleUpdated, (state, action) => {
        const serverState = action.payload.state
        if (!serverState || state.grid.length === 0) return

        const normalizedServer = normalizeToGrid(
          serverState,
          state.grid.length,
          state.grid[0].length,
        )

        // Find changed cells
        const changedCells: string[] = []
        for (let r = 0; r < normalizedServer.length; r++) {
          const localRow = state.answers[r] || ''
          const serverRow = normalizedServer[r] || ''
          for (let c = 0; c < serverRow.length; c++) {
            if (localRow[c] !== serverRow[c]) {
              changedCells.push(`${r}-${c}`)
            }
          }
        }

        state.answers = normalizedServer
        state.changedCells = changedCells
        state.showChangeNotification = changedCells.length > 0
        state.lastSyncedAt = Date.now()
      })
      .addCase(socketReceivedCellUpdated, (state, action) => {
        const { r, c, value } = action.payload
        if (r >= 0 && r < state.answers.length) {
          const row = state.answers[r] || ''
          const oldVal = row[c]
          state.answers[r] = row.substring(0, c) + value + row.substring(c + 1)
          state.lastSyncedAt = Date.now()

          if (oldVal !== value) {
            const cellKey = `${r}-${c}`
            // Add to changedCells if not present
            if (!state.changedCells.includes(cellKey)) {
              state.changedCells.push(cellKey)
            }
            state.showChangeNotification = true
          }
        }
      })
      .addCase(socketReceivedWordClaimed, (state, action) => {
        const { clueKey, userId, username, timestamp } = action.payload
        state.attributions[clueKey] = { userId, username, timestamp }
      })
      .addCase(socketReceivedAnswerFeedback, (state, action) => {
        const { cells, isCorrect } = action.payload
        if (isCorrect) {
          state.correctFlashCells = cells
          state.incorrectFlashCells = []
        } else {
          state.correctFlashCells = []
          state.incorrectFlashCells = cells
        }
      })
      .addCase(socketReceivedPuzzleComplete, (state) => {
        state.puzzleComplete = true
      })
  },
})

export const {
  loadSessionStart,
  loadSessionSuccess,
  loadSessionError,
  setCursor,
  toggleDirection,
  moveCursor,
  updateCell,
  syncFromServer,
  dismissChangeNotification,
  setCorrectFlashCells,
  setIncorrectFlashCells,
  clearFlashCells,
  addChangedCells,
  setHintModalOpen,
  setErrorCells,
  clearErrorCells,
  setCheckInProgress,
  setCheckResult,
  dismissCheckResult,
  setAttribution,
  toggleLockMode,
  setPuzzleComplete,
  clearPuzzle,
} = puzzleSlice.actions

/**
 * Derives the set of locked cell keys ("r-c") from attributions.
 * Cells belonging to a claimed/correct word are locked.
 * Memoized — only recomputes when grid or attributions change.
 */
export const selectLockedCells = createSelector(
  (state: { puzzle: PuzzleState }) => state.puzzle.grid,
  (state: { puzzle: PuzzleState }) => state.puzzle.attributions,
  (grid, attributions) => {
    const locked = new Set<string>()
    if (!grid || grid.length === 0) return locked
    for (const clueKey of Object.keys(attributions)) {
      const [numberStr, direction] = clueKey.split('-')
      const cells = getCellsForClue(grid, parseInt(numberStr, 10), direction as Direction)
      for (const cell of cells) locked.add(cell)
    }
    return locked
  },
)

export default puzzleSlice.reducer
