import { describe, it, expect } from 'vitest'
import reducer, { setCursor, toggleDirection, clearPuzzle } from './puzzleSlice'
import type { CellType } from '@/types'

function stateWithGrid(rows: string[]) {
  const base = reducer(undefined, clearPuzzle())
  return { ...base, grid: rows.map((row) => row.split('') as CellType[]) }
}

describe('toggleDirection', () => {
  it('toggles when the cell is part of both an across and a down word', () => {
    let state = stateWithGrid(['WWW', 'WWW', 'WWW'])
    state = reducer(state, setCursor({ r: 1, c: 1, direction: 'across' }))
    state = reducer(state, toggleDirection())
    expect(state.cursor?.direction).toBe('down')
    state = reducer(state, toggleDirection())
    expect(state.cursor?.direction).toBe('across')
  })

  it('does not toggle a cell that only belongs to an across word', () => {
    // (0,1): left/right neighbours, but nothing above and a block below
    let state = stateWithGrid(['WWW', 'WBW', 'WWW'])
    state = reducer(state, setCursor({ r: 0, c: 1, direction: 'across' }))
    state = reducer(state, toggleDirection())
    expect(state.cursor?.direction).toBe('across')
  })

  it('does not toggle a cell that only belongs to a down word', () => {
    // (1,0): up/down neighbours, but nothing to the left and a block to the right
    let state = stateWithGrid(['WWW', 'WBW', 'WWW'])
    state = reducer(state, setCursor({ r: 1, c: 0, direction: 'down' }))
    state = reducer(state, toggleDirection())
    expect(state.cursor?.direction).toBe('down')
  })

  it('does nothing without a cursor', () => {
    const state = reducer(stateWithGrid(['WWW']), toggleDirection())
    expect(state.cursor).toBeNull()
  })
})
