import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { setCursor, toggleDirection } from '@/store/slices/puzzleSlice'
import type { AppDispatch, RootState } from '@/store/store'
import type { Direction } from '@/types'

// Selectors
const selectGrid = (state: RootState) => state.puzzle.grid
const selectCursor = (state: RootState) => state.puzzle.cursor

/**
 * Direction to use when the player clicks a different cell.
 * - A cell that only belongs to an across word (or only a down word) forces that direction.
 * - A cell that could be either keeps the direction the player was already using
 *   (across when there is no previous direction). Clicking the same cell again toggles.
 */
export function chooseDirectionForCell(
  isPlayable: (r: number, c: number) => boolean,
  r: number,
  c: number,
  previous: Direction | undefined,
): Direction {
  const isHorizontal = isPlayable(r, c - 1) || isPlayable(r, c + 1)
  const isVertical = isPlayable(r - 1, c) || isPlayable(r + 1, c)

  if (isVertical && !isHorizontal) return 'down'
  if (isHorizontal && !isVertical) return 'across'
  return previous ?? 'across'
}

export function useCursorSelection() {
  const dispatch = useDispatch<AppDispatch>()
  const grid = useSelector(selectGrid)
  const cursor = useSelector(selectCursor)
  const cursorRef = useRef(cursor)

  useEffect(() => {
    cursorRef.current = cursor
  }, [cursor])

  const isPlayable = useMemo(() => {
    return (r: number, c: number): boolean => {
      if (grid.length === 0) return false
      if (r < 0 || r >= grid.length || c < 0 || c >= grid[0].length) return false
      return grid[r][c] !== 'B'
    }
  }, [grid])

  const selectCell = useCallback(
    (r: number, c: number) => {
      if (!isPlayable(r, c)) return

      const currentCursor = cursorRef.current

      // If clicking same cell, toggle direction
      if (currentCursor && currentCursor.r === r && currentCursor.c === c) {
        dispatch(toggleDirection())
        return
      }

      const direction = chooseDirectionForCell(isPlayable, r, c, currentCursor?.direction)

      dispatch(setCursor({ r, c, direction }))
    },
    [isPlayable, dispatch],
  )

  const navigateToClue = useCallback(
    (clueNumber: number, direction: Direction) => {
      if (grid.length === 0) return

      // Find the cell with this clue number
      let targetR = -1
      let targetC = -1
      let currentNum = 1

      for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[0].length; c++) {
          if (grid[r][c] === 'N') {
            if (currentNum === clueNumber) {
              targetR = r
              targetC = c
              break
            }
            currentNum++
          }
        }
        if (targetR !== -1) break
      }

      if (targetR !== -1 && targetC !== -1) {
        dispatch(setCursor({ r: targetR, c: targetC, direction }))
      }
    },
    [grid, dispatch],
  )

  return { selectCell, navigateToClue, isPlayable }
}
