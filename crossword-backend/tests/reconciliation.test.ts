import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import db from '../db-knex'
import { SessionService } from '../services/sessionService'

describe('Session Reconciliation', () => {
  beforeEach(async () => {
    await db.migrate.latest()
    await db('puzzle_sessions').del()
    await db('puzzles').del()
    await db('users').del()

    // Create a dummy puzzle
    await db('puzzles').insert({
      id: 1,
      title: 'Test Puzzle',
      grid: 'N N\nN W',
      clues: JSON.stringify({ across: [], down: [] }),
      // 1-across AB, 3-across CD, 1-down AC, 2-down BD (stored ROT13)
      answers_encrypted: JSON.stringify({
        across: [
          { number: 1, answer: 'NO' },
          { number: 3, answer: 'PQ' },
        ],
        down: [
          { number: 1, answer: 'NP' },
          { number: 2, answer: 'OQ' },
        ],
      }),
    })

    // Create a dummy user
    await db('users').insert({
      id: 1,
      username: 'testuser',
      password_hash: 'hash',
    })
  })

  afterEach(async () => {
    await db.migrate.rollback()
  })

  it('should simple claim (no conflict) when user has no session', async () => {
    const anonymousId = 'anon-1'
    // Create anonymous session
    const anonSessionId = await SessionService.createOrResetSession(null, 1, anonymousId)

    // Simulate some progress
    await SessionService.updateCell(anonSessionId, 0, 0, 'A')
    // Wait for debounce
    await new Promise((r) => setTimeout(r, 1100))

    // Sync
    const count = await SessionService.syncSessions(1, [anonSessionId])
    expect(count).toBe(1)

    // Verify session is now owned by user
    const session = await db('puzzle_sessions').where({ session_id: anonSessionId }).first()
    expect(session.user_id).toBe(1)
  })

  it('should merge verified words from both sessions when conflict exists', async () => {
    const anonymousId = 'anon-2'

    // 1. User session has 1-across solved
    const userSessionId = await SessionService.createOrResetSession(1, 1)
    await SessionService.updateCell(userSessionId, 0, 0, 'A')
    await SessionService.updateCell(userSessionId, 0, 1, 'B')
    await new Promise((r) => setTimeout(r, 1100))

    // 2. Anonymous session has 3-across solved
    const anonSessionId = await SessionService.createOrResetSession(null, 1, anonymousId)
    await SessionService.updateCell(anonSessionId, 1, 0, 'C')
    await SessionService.updateCell(anonSessionId, 1, 1, 'D')
    await new Promise((r) => setTimeout(r, 1100))

    // 3. Sync
    const count = await SessionService.syncSessions(1, [anonSessionId])
    expect(count).toBe(1)

    // 4. Verify Anonymous Session is deleted
    const anonSession = await db('puzzle_sessions').where({ session_id: anonSessionId }).first()
    expect(anonSession).toBeUndefined()

    // 5. Verify User Session has both words
    const userSession = await db('puzzle_sessions').where({ session_id: userSessionId }).first()
    expect(JSON.parse(userSession.state)).toEqual(['AB', 'CD'])
  })

  it('should discard letters that are not part of a correct word when merging', async () => {
    const anonymousId = 'anon-3'

    // 1. User session: 1-across solved, plus a stray letter that completes no correct word
    const userSessionId = await SessionService.createOrResetSession(1, 1)
    await SessionService.updateCell(userSessionId, 0, 0, 'A')
    await SessionService.updateCell(userSessionId, 0, 1, 'B')
    await SessionService.updateCell(userSessionId, 1, 0, 'Q')
    await new Promise((r) => setTimeout(r, 1100))

    // 2. Anonymous session: a wrong letter over the solved word
    const anonSessionId = await SessionService.createOrResetSession(null, 1, anonymousId)
    await SessionService.updateCell(anonSessionId, 0, 0, 'Z')
    await new Promise((r) => setTimeout(r, 1100))

    // 3. Sync
    await SessionService.syncSessions(1, [anonSessionId])

    // 4. Only the verified word survives
    const userSession = await db('puzzle_sessions').where({ session_id: userSessionId }).first()
    expect(JSON.parse(userSession.state)).toEqual(['AB', '  '])
  })
})
