import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { Database } from 'bun:sqlite'
import { Kysely, type Generated } from 'kysely'
import app from '../hono-app'
import db from '../db-knex'
import { AuthService } from '../services/authService'
import { SessionService } from '../services/sessionService'
import { setCharAt } from '../utils/stateHelpers'
import { BunSqliteDialect } from 'kysely-bun-dialects/sqlite'
import { Hono } from 'hono'
import { clientIp } from '../hono-routes/auth'

describe('Backend Hardening Regressions', () => {
  beforeEach(async () => {
    await db.migrate.latest()
    await db('puzzle_sessions').del()
    await db('puzzles').del()
    await db('users').del()

    await db('puzzles').insert({
      id: 1,
      title: 'Hardening Puzzle',
      grid: 'N W\nW B',
      clues: JSON.stringify({ across: [], down: [] }),
      letter_count: 3,
      is_published: false,
    })
  })

  afterEach(async () => {
    await SessionService.flushAll()
    await db.migrate.rollback()
  })

  describe('Admin authorization guards & live revocation', () => {
    it('blocks unauthenticated and non-admin requests to admin explanation routes and missing-clues', async () => {
      const { token: userToken } = await AuthService.register('regular', 'password123')

      const protectedCalls = [
        () => app.request('/api/puzzles/missing-clues'),
        () => app.request('/api/admin/explanations/regenerate/req-1'),
        () =>
          app.request('/api/admin/explanations/regenerate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clue: 'test', answer: 'TEST' }),
          }),
        () =>
          app.request('/api/admin/explanations/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ puzzleId: 1, clueNumber: 1, direction: 'across', explanation: {} }),
          }),
        () =>
          app.request('/api/admin/explanations/reports', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ puzzleId: 1, clueNumber: 1, direction: 'across', feedback: 'bad' }),
          }),
      ]

      for (const call of protectedCalls) {
        const unauthRes = await call()
        expect(unauthRes.status).toBe(401)
        const json = (await unauthRes.json()) as any
        expect(json.error).toBeDefined()
      }

      const nonAdminRes = await app.request('/api/puzzles/missing-clues', {
        headers: { Authorization: `Bearer ${userToken}` },
      })
      expect(nonAdminRes.status).toBe(403)
    })

    it('immediately revokes admin access when is_admin is unset in DB', async () => {
      const { user } = await AuthService.register('adminuser', 'password123')
      await db('users').where({ id: user.id }).update({ is_admin: true })
      const { token: adminToken } = await AuthService.login('adminuser', 'password123')

      const okRes = await app.request('/api/puzzles/missing-clues', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(okRes.status).toBe(200)

      // Demote admin
      await db('users').where({ id: user.id }).update({ is_admin: false })

      const revokedRes = await app.request('/api/puzzles/missing-clues', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(revokedRes.status).toBe(403)
    })
  })

  describe('Session route validation & error handling', () => {
    it('returns 404 JSON (not 500) when checking a non-existent session', async () => {
      const res = await app.request('/api/sessions/does-not-exist/check', { method: 'POST' })
      expect(res.status).toBe(404)
      const data = (await res.json()) as any
      expect(data.error).toBe('Session not found')
    })

    it('uses JWT identity on /claim instead of client-supplied userId/username', async () => {
      const { user, token } = await AuthService.register('realuser', 'password123')
      const sessionId = await SessionService.createOrResetSession(user.id, 1)

      const res = await app.request(`/api/sessions/${sessionId}/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ clueKey: '1-across', userId: 9999, username: 'spoofed' }),
      })

      expect(res.status).toBe(200)
      const session = await SessionService.getSessionWithPuzzle(sessionId)
      expect(session.attributions['1-across'].userId).toBe(user.id)
      expect(session.attributions['1-across'].username).toBe('realuser')
    })

    it('rejects invalid cell coordinates and multi-char values on POST /cell', async () => {
      const sessionId = await SessionService.createOrResetSession(null, 1)
      const badRes = await app.request(`/api/sessions/${sessionId}/cell`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ r: -1, c: 0, value: 'A' }),
      })
      expect(badRes.status).toBe(400)

      const multiCharRes = await app.request(`/api/sessions/${sessionId}/cell`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ r: 0, c: 0, value: 'ABC' }),
      })
      expect(multiCharRes.status).toBe(400)
    })
  })

  describe('SessionService state safety & concurrency', () => {
    it('does not wipe session state when an out-of-bounds row is passed to updateCell', async () => {
      const sessionId = await SessionService.createOrResetSession(null, 1)
      await SessionService.updateCell(sessionId, 0, 0, 'A')
      await SessionService.updateCell(sessionId, 999, 0, 'Z')

      const session = await SessionService.getSessionWithPuzzle(sessionId)
      expect(session.sessionState[0][0]).toBe('A')
    })

    it('setCharAt only writes a single character so columns never shift', () => {
      expect(setCharAt('A B', 1, 'XYZ')).toBe('AXB')
      expect(setCharAt('A B', -1, 'X')).toBe('A B')
    })

    it('createOrResetSession clears cached state, attributions, and is_complete', async () => {
      const { user } = await AuthService.register('resetuser', 'password123')
      const sessionId = await SessionService.createOrResetSession(user.id, 1)
      await SessionService.updateCell(sessionId, 0, 0, 'A')
      await SessionService.recordWordAttribution(sessionId, '1-across', user.id, 'resetuser')

      const resetId = await SessionService.createOrResetSession(user.id, 1)
      expect(resetId).toBe(sessionId)

      const session = await SessionService.getSessionWithPuzzle(sessionId)
      expect(session.sessionState).toEqual([])
      expect(session.attributions).toEqual({})
    })

    it('updateSessionState returns false for non-existent sessions', async () => {
      const ok = await SessionService.updateSessionState('nonexistent-session', ['AB'])
      expect(ok).toBe(false)
    })

    it('serializes concurrent recordWordAttribution calls without losing claims', async () => {
      const sessionId = await SessionService.createOrResetSession(null, 1)
      const [c1, c2] = await Promise.all([
        SessionService.recordWordAttribution(sessionId, '1-across', null, 'alice'),
        SessionService.recordWordAttribution(sessionId, '1-down', null, 'bob'),
      ])
      expect(c1).toBe(true)
      expect(c2).toBe(true)

      const session = await SessionService.getSessionWithPuzzle(sessionId)
      expect(session.attributions['1-across'].username).toBe('alice')
      expect(session.attributions['1-down'].username).toBe('bob')
    })

    it('flushAll immediately persists dirty sessions to the database', async () => {
      const sessionId = await SessionService.createOrResetSession(null, 1)
      await SessionService.updateCell(sessionId, 0, 0, 'Q')
      await SessionService.flushAll()

      const row = await db('puzzle_sessions').where({ session_id: sessionId }).first()
      expect(JSON.parse(row.state)[0][0]).toBe('Q')
    })
  })

  describe('Kysely BunSqliteDialect', () => {
    it('supports INSERT ... RETURNING and concurrent transactions', async () => {
      const sqlite = new Database(':memory:')
      sqlite.run('CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)')
      const kysely = new Kysely<{ items: { id: Generated<number>; name: string } }>({
        dialect: new BunSqliteDialect({ database: sqlite }),
      })

      const inserted = await kysely
        .insertInto('items')
        .values({ name: 'alpha' })
        .returning(['id', 'name'])
        .executeTakeFirst()

      expect(inserted).toEqual({ id: 1, name: 'alpha' })

      // Concurrent transactions should serialize cleanly via mutex instead of throwing
      await Promise.all([
        kysely.transaction().execute(async (trx) => {
          await trx.insertInto('items').values({ name: 'tx1' }).execute()
        }),
        kysely.transaction().execute(async (trx) => {
          await trx.insertInto('items').values({ name: 'tx2' }).execute()
        }),
      ])

      const all = await kysely.selectFrom('items').selectAll().execute()
      expect(all.length).toBe(3)
      await kysely.destroy()
    })
  })

  describe('Puzzle deletion with foreign keys enforced', () => {
    it('deletes a played puzzle together with its dependent rows', async () => {
      const { user } = await AuthService.register('deleter', 'password123')
      await db('users').where({ id: user.id }).update({ is_admin: true })
      const { token } = await AuthService.login('deleter', 'password123')
      const sessionId = await SessionService.createOrResetSession(user.id, 1)
      await db('session_push_subscriptions').insert({
        session_id: sessionId,
        user_id: user.id,
        endpoint: 'https://push.example/1',
        p256dh: 'k',
        auth: 'a',
      })
      await db('clue_explanations').insert({
        puzzle_id: 1,
        clue_number: 1,
        direction: 'across',
        clue_text: 'c',
        answer: 'A',
        explanation_json: '{}',
      })
      await db('explanation_reports').insert({
        puzzle_id: 1,
        clue_number: 1,
        direction: 'across',
        feedback: 'bad',
      })

      // The server's Kysely connection enforces foreign keys, as in production
      const res = await app.request('/api/puzzles/1', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      expect(res.status).toBe(200)

      expect(await db('puzzles').where({ id: 1 }).first()).toBeUndefined()
      for (const table of ['puzzle_sessions', 'clue_explanations', 'explanation_reports']) {
        expect((await db(table).where({ puzzle_id: 1 })).length).toBe(0)
      }
      expect((await db('session_push_subscriptions').where({ session_id: sessionId })).length).toBe(0)
    })
  })

  describe('Rate limit client address', () => {
    it('ignores a spoofed X-Forwarded-For and only trusts X-Real-IP from the local proxy', async () => {
      const probe = new Hono()
      probe.get('/', (c) => c.text(clientIp(c)))
      const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: probe.fetch })
      try {
        const res = await fetch(`http://127.0.0.1:${server.port}/`, {
          headers: { 'X-Forwarded-For': '6.6.6.6', 'X-Real-IP': '203.0.113.7' },
        })
        // Loopback peer = nginx, so its X-Real-IP is used; X-Forwarded-For never is
        expect(await res.text()).toBe('203.0.113.7')

        const noHeader = await fetch(`http://127.0.0.1:${server.port}/`, {
          headers: { 'X-Forwarded-For': '6.6.6.6' },
        })
        expect(await noHeader.text()).toBe('127.0.0.1')
      } finally {
        server.stop(true)
      }
    })
  })

  describe('Admin explanation reports', () => {
    it('lets an admin file a report at the URL the review page uses', async () => {
      const { user } = await AuthService.register('reporter', 'password123')
      await db('users').where({ id: user.id }).update({ is_admin: true })
      const { token } = await AuthService.login('reporter', 'password123')

      const res = await app.request('/api/admin/explanations/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ puzzleId: 1, clueNumber: 3, direction: 'down', feedback: 'Manual admin report' }),
      })
      expect(res.status).toBe(200)

      const rows = await db('explanation_reports').where({ puzzle_id: 1, clue_number: 3, direction: 'down' })
      expect(rows.length).toBe(1)
      expect(rows[0].feedback).toBe('Manual admin report')
    })
  })
})
