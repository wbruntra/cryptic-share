import { describe, it, expect } from 'vitest'
import { chooseDirectionForCell } from './useCursorSelection'

// W = playable, B = block. A ring with a block in the middle: edge cells run one way only.
const ring = ['WWW', 'WBW', 'WWW']
const isPlayable = (r: number, c: number) => ring[r]?.[c] === 'W'

// Fully open 3x3 area: the centre cell has neighbours in both directions (ambiguous).
const open = ['WWW', 'WWW', 'WWW']
const isOpen = (r: number, c: number) => open[r]?.[c] === 'W'

describe('chooseDirectionForCell', () => {
  it('keeps the current direction when the cell could be either', () => {
    expect(chooseDirectionForCell(isOpen, 1, 1, 'down')).toBe('down')
    expect(chooseDirectionForCell(isOpen, 1, 1, 'across')).toBe('across')
  })

  it('defaults to across when ambiguous and there is no previous direction', () => {
    expect(chooseDirectionForCell(isOpen, 1, 1, undefined)).toBe('across')
  })

  it('forces down for a cell that only belongs to a down word', () => {
    // (1,0) in the ring has up/down neighbours but (1,-1) is off-grid and (1,1) is a block
    expect(chooseDirectionForCell(isPlayable, 1, 0, 'across')).toBe('down')
  })

  it('forces across for a cell that only belongs to an across word', () => {
    // (0,1) in the ring has left/right neighbours but (-1,1) is off-grid and (1,1) is a block
    expect(chooseDirectionForCell(isPlayable, 0, 1, 'down')).toBe('across')
  })
})
