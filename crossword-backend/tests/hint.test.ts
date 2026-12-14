import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import app from '../hono-app'
import db from '../db-knex'
import { SessionService } from '../services/sessionService'

describe('POST /api/sessions/:sessionId/hint', () => {
  beforeEach(async () => {
    await db.migrate.latest()
    await db('puzzle_sessions').del()
    await db('puzzles').del()
    // 1-across is "AB" (answers are stored ROT13)
    await db('puzzles').insert({
      id: 1,
      title: 'Test Puzzle',
      grid: 'N W',
      letter_count: 2,
      clues: JSON.stringify({ across: [], down: [] }),
      answers_encrypted: JSON.stringify({ across: [{ number: 1, answer: 'NO' }], down: [] }),
    })
  })

  afterEach(async () => {
    await db.migrate.rollback()
  })

  const requestHint = async (body: object) => {
    const sessionId = await SessionService.createOrResetSession(null, 1, 'anon-hint')
    const before = await SessionService.getSessionState(sessionId)
    const res = await app.request(`/api/sessions/${sessionId}/hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const after = await SessionService.getSessionState(sessionId)
    return { res, before, after }
  }

  it('should reveal a letter without filling it into the puzzle', async () => {
    const { res, before, after } = await requestHint({ type: 'letter', target: { r: 0, c: 1 } })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, value: 'B' })
    expect(after).toEqual(before)
  })

  it('should reveal a word without filling it into the puzzle', async () => {
    const { res, before, after } = await requestHint({
      type: 'word',
      target: { number: 1, direction: 'across' },
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, value: 'AB' })
    expect(after).toEqual(before)
  })
})
