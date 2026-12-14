import crypto from 'crypto'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { HTTPException } from 'hono/http-exception'
import { requireAuth, optionalAuth, type AuthUser } from '../hono-middleware/auth'
import { SessionService } from '../services/sessionService'
import { SSEService } from '../services/sseService'
import { Broadcaster } from '../services/broadcaster'
import { PushService } from '../services/pushService'
import { db } from '../kysely/db'
import type { ClueLookup, ReferencedClue } from '../utils/openrouter'

type Variables = { user: AuthUser | null }

const sessions = new Hono<{ Variables: Variables }>()

// Deduplicate concurrent explanation generations for the same clue
const inFlightExplanations = new Map<string, Promise<any>>()

// GET /api/sessions - Get all sessions for authenticated user
sessions.get('/', async (c) => {
  const user = requireAuth(c)

  try {
    const userSessions = await SessionService.getUserAndFriendsSessions(user.id as number)
    return c.json(userSessions)
  } catch (error) {
    console.error('Error fetching user sessions:', error)
    throw new HTTPException(500, { message: 'Failed to fetch sessions' })
  }
})

// POST /api/sessions/sync - Sync/Claim sessions
sessions.post('/sync', async (c) => {
  const user = requireAuth(c)
  const body = await c.req.json().catch(() => ({}))
  const { sessionIds } = body

  if (!Array.isArray(sessionIds)) {
    throw new HTTPException(400, { message: 'sessionIds must be an array' })
  }

  if (sessionIds.length === 0) {
    return c.json({ success: true, count: 0 })
  }

  try {
    const count = await SessionService.syncSessions(user.id as number, sessionIds)
    return c.json({ success: true, count })
  } catch (error) {
    console.error('Error syncing sessions:', error)
    throw new HTTPException(500, { message: 'Failed to sync sessions' })
  }
})

// POST /api/sessions - Create a new session
sessions.post('/', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const { puzzleId, anonymousId } = body

  if (!puzzleId) {
    throw new HTTPException(400, { message: 'Missing puzzleId' })
  }

  try {
    const sessionId = await SessionService.createOrResetSession(
      (user?.id as number | null) || null,
      puzzleId,
      anonymousId,
    )
    return c.json({ sessionId })
  } catch (error) {
    console.error('Error creating session:', error)
    throw new HTTPException(500, { message: 'Failed to create session' })
  }
})

// POST /api/sessions/go - Get existing session or create new one
sessions.post('/go', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const { puzzleId, anonymousId } = body

  if (!puzzleId) {
    throw new HTTPException(400, { message: 'Missing puzzleId' })
  }

  console.log(
    `[/go] User: ${user?.username || 'anonymous'}, AnonymousId: ${
      anonymousId || 'none'
    }, PuzzleId: ${puzzleId}`,
  )

  try {
    const result = await SessionService.getOrCreateSession(
      (user?.id as number | null) || null,
      puzzleId,
      anonymousId,
    )
    // Return 201 if new, 200 if existing
    const statusCode = result.isNew ? 201 : 200
    return c.json(result, statusCode)
  } catch (error) {
    console.error('Error getting/creating session:', error)
    throw new HTTPException(500, { message: 'Failed to get or create session' })
  }
})

// GET /api/sessions/:sessionId - Get session details
sessions.get('/:sessionId', async (c) => {
  const sessionId = c.req.param('sessionId')

  try {
    const result = await SessionService.getSessionWithPuzzle(sessionId)

    if (!result) {
      throw new HTTPException(404, { message: 'Session or puzzle not found' })
    }

    return c.json(result)
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error fetching session:', error)
    throw new HTTPException(500, { message: 'Failed to fetch session' })
  }
})

// PUT /api/sessions/:sessionId - Update session state
sessions.put('/:sessionId', async (c) => {
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { state } = body

  if (state === undefined) {
    throw new HTTPException(400, { message: 'Missing state' })
  }

  try {
    const updated = await SessionService.updateSessionState(sessionId, state)

    if (!updated) {
      throw new HTTPException(404, { message: 'Session not found' })
    }

    return c.json({ success: true })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error updating session:', error)
    throw new HTTPException(500, { message: 'Failed to update session' })
  }
})

// POST /api/sessions/:sessionId/check - Check answers
sessions.post('/:sessionId/check', async (c) => {
  const sessionId = c.req.param('sessionId')

  try {
    const session = await SessionService.getSessionWithPuzzle(sessionId)
    if (!session) {
      throw new HTTPException(404, { message: 'Session not found' })
    }

    const { checkSessionAnswers } = await import('../utils/answerChecker')
    const { results } = await checkSessionAnswers(session.id, session.sessionState)

    const incorrect = results.filter((r) => !r.isCorrect)
    const errorCells: string[] = []
    incorrect.forEach((item) => {
      item.cells.forEach((cell) => {
        errorCells.push(`${cell.r}-${cell.c}`)
      })
    })

    return c.json({ success: true, incorrectCount: incorrect.length, errorCells })
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('Error checking session:', error)
    throw new HTTPException(500, { message: 'Failed to check session' })
  }
})

// POST /api/sessions/:sessionId/hint - Get hint
// A hint is private to the player asking: never save it to the session or broadcast it.
sessions.post('/:sessionId/hint', async (c) => {
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { type, target } = body

  if (!type || !target) {
    throw new HTTPException(400, { message: 'Missing type or target' })
  }

  try {
    const session = await SessionService.getSessionWithPuzzle(sessionId)
    if (!session) {
      throw new HTTPException(404, { message: 'Session not found' })
    }

    const { getCorrectAnswersStructure, rot13, extractClueMetadata } = await import(
      '../utils/answerChecker'
    )
    const { puzzle, puzzleAnswers } = await getCorrectAnswersStructure(session.id)

    if (!puzzleAnswers) {
      throw new HTTPException(400, { message: 'No answers available for this puzzle' })
    }

    let valueToReveal = ''

    if (type === 'letter') {
      // not `c`: that is the request context
      const { r, c: col } = target
      const grid = puzzle.grid.split('\n').map((row: string) => row.trim().split(' ') as any[])
      const metadata = extractClueMetadata(grid)

      let found = false
      for (const item of metadata) {
        let cr = item.row
        let cc = item.col
        let index = 0
        while (cr < grid.length && cc < grid[0].length && grid[cr][cc] !== 'B') {
          if (cr === r && cc === col) {
            const list = puzzleAnswers[item.direction]
            const answerEntry = list?.find((a: any) => a.number === item.number)
            if (answerEntry) {
              const decrypted = rot13(answerEntry.answer)
                .toUpperCase()
                .replace(/[^A-Z]/g, '')
              valueToReveal = decrypted[index] || ''
              found = true
              break
            }
          }
          if (item.direction === 'across') cc++
          else cr++
          index++
        }
        if (found) break
      }

      if (!found) {
        throw new HTTPException(404, { message: 'Answer not found for this cell' })
      }
    } else if (type === 'word') {
      const { number, direction } = target
      const list = puzzleAnswers[direction]
      const answerEntry = list?.find((a: any) => a.number === number)

      if (!answerEntry) {
        throw new HTTPException(404, { message: 'Answer not found for this clue' })
      }

      const decrypted = rot13(answerEntry.answer)
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
      valueToReveal = decrypted
    } else {
      throw new HTTPException(400, { message: 'Invalid hint type' })
    }

    return c.json({ success: true, value: valueToReveal })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error providing hint:', error)
    throw new HTTPException(500, { message: 'Failed to provide hint' })
  }
})

// POST /api/sessions/:sessionId/explain - Get explanation for a clue
sessions.post('/:sessionId/explain', async (c) => {
  const user = c.get('user')
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { clueNumber, direction, cachedOnly } = body

  if (!clueNumber || !direction) {
    throw new HTTPException(400, { message: 'Missing clueNumber or direction' })
  }

  const requestId = crypto.randomUUID()

  try {
    const session = await SessionService.getSessionWithPuzzle(sessionId)
    if (!session) {
      throw new HTTPException(404, { message: 'Session not found' })
    }

    const { ExplanationService } = await import('../services/explanationService')
    const cached = await ExplanationService.getCachedExplanation(session.id, clueNumber, direction)

    if (cached) {
      return c.json({ success: true, explanation: cached, cached: true })
    }

    if (cachedOnly) {
      throw new HTTPException(404, {
        message: 'Explanation not cached yet',
      })
    }

    if (!user) {
      throw new HTTPException(401, {
        message: 'Authentication required to generate new explanations',
      })
    }

    // Return 202 immediately and process in background
    const inFlightKey = `${session.id}:${clueNumber}:${direction}`
    setImmediate(async () => {
      try {
        let pending = inFlightExplanations.get(inFlightKey)
        if (!pending) {
          pending = (async () => {
            const { getCorrectAnswersStructure, rot13 } = await import('../utils/answerChecker')
            const { puzzleAnswers } = await getCorrectAnswersStructure(session.id)

            if (!puzzleAnswers) {
              throw new Error('No answers available for this puzzle')
            }

            const clueList = direction === 'across' ? session.clues.across : session.clues.down
            const clueEntry = clueList?.find((c: any) => c.number === clueNumber)
            if (!clueEntry) {
              throw new Error('Clue not found')
            }

            const answerList = puzzleAnswers[direction]
            const answerEntry = answerList?.find((a: any) => a.number === clueNumber)
            if (!answerEntry) {
              throw new Error('Answer not found for clue')
            }

            const decryptedAnswer = rot13(answerEntry.answer)
              .toUpperCase()
              .replace(/[^A-Z]/g, '')

            const lookupClue: ClueLookup = async (number, dir) => {
              const found: ReferencedClue[] = []
              for (const d of ['across', 'down'] as const) {
                if (dir && dir !== d) continue
                const clue = session.clues[d]?.find((c: any) => c.number === number)
                const answer = puzzleAnswers[d]?.find((a: any) => a.number === number)
                if (!clue || !answer) continue
                found.push({
                  number,
                  direction: d,
                  clue: clue.clue,
                  answer: rot13(answer.answer).toUpperCase().replace(/[^A-Z]/g, ''),
                })
              }
              return found
            }

            const { ExplanationService: ES } = await import('../services/explanationService')
            const { explanation } = await ES.getOrCreateExplanation(
              session.id,
              clueNumber,
              direction,
              clueEntry.clue,
              decryptedAnswer,
              lookupClue,
            )
            return explanation
          })().finally(() => {
            inFlightExplanations.delete(inFlightKey)
          })
          inFlightExplanations.set(inFlightKey, pending)
        }

        const explanation = await pending

        await Broadcaster.broadcast(sessionId, 'explanation_ready', {
          requestId,
          clueNumber,
          direction,
          explanation,
          success: true,
        })
      } catch (error) {
        console.error('Background explanation error:', error)
        try {
          await Broadcaster.broadcast(sessionId, 'explanation_ready', {
            requestId,
            clueNumber,
            direction,
            success: false,
            error: 'Failed to generate explanation',
          })
        } catch (e) {
          console.error('Failed to emit error socket event:', e)
        }
      }
    })

    return c.json(
      {
        success: true,
        processing: true,
        requestId,
        message: 'Explanation is being generated...',
      },
      202,
    )
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error providing explanation:', error)
    throw new HTTPException(500, { message: 'Failed to provide explanation' })
  }
})

// POST /api/sessions/:sessionId/report-explanation - Report bad explanation
sessions.post('/:sessionId/report-explanation', async (c) => {
  const user = c.get('user')
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { clueNumber, direction, feedback } = body

  if (!clueNumber || !direction) {
    throw new HTTPException(400, { message: 'Missing clueNumber or direction' })
  }

  try {
    const session = await SessionService.getSessionWithPuzzle(sessionId)
    if (!session) {
      throw new HTTPException(404, { message: 'Session not found' })
    }

    const userId = (user?.id as number) || null
    const anonymousId = session.anonymous_id || null

    await db
      .insertInto('explanation_reports')
      .values({
        puzzle_id: session.id,
        clue_number: clueNumber,
        direction,
        user_id: userId,
        anonymous_id: anonymousId,
        feedback: feedback || null,
      })
      .execute()

    return c.json({ success: true, message: 'Report submitted successfully' })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error reporting explanation:', error)
    throw new HTTPException(500, { message: 'Failed to submit report' })
  }
})

// POST /api/sessions/:sessionId/claim - Claim a word
sessions.post('/:sessionId/claim', async (c) => {
  const sessionId = c.req.param('sessionId')
  const authUser = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const { clueKey, username: bodyUsername } = body

  // Derive identity from JWT when authenticated; never trust client-supplied userId
  const resolvedUserId = authUser ? Number(authUser.id) : null
  const resolvedUsername = authUser
    ? authUser.username
    : typeof bodyUsername === 'string'
      ? bodyUsername.trim()
      : ''

  if (!sessionId || !clueKey || !resolvedUsername || resolvedUsername.length > 64) {
    throw new HTTPException(400, { message: 'Missing sessionId, clueKey, or valid username' })
  }

  try {
    const claimed = await SessionService.recordWordAttribution(
      sessionId,
      clueKey,
      resolvedUserId,
      resolvedUsername,
    )

    if (claimed) {
      const timestamp = new Date().toISOString()

      await Broadcaster.broadcast(sessionId, 'word_claimed', {
        clueKey,
        userId: resolvedUserId,
        username: resolvedUsername,
        timestamp,
      })

      // Trigger push notifications for other subscribers
      try {
        // Get puzzle title for the notification
        const session = await db
          .selectFrom('puzzle_sessions')
          .innerJoin('puzzles', 'puzzle_sessions.puzzle_id', 'puzzles.id')
          .where('puzzle_sessions.session_id', '=', sessionId)
          .select('puzzles.title')
          .executeTakeFirst()

        if (session) {
          void PushService.notifyOnWordClaim(
            sessionId,
            session.title,
            resolvedUserId,
            resolvedUsername,
            clueKey,
          )
        }
      } catch (notifyError) {
        // Don't fail the claim if notifications fail
        console.error('[Push] Error triggering notification:', notifyError)
      }
    }

    return c.json({ success: true, claimed })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error claiming word via HTTP:', error)
    throw new HTTPException(500, { message: 'Failed to claim word' })
  }
})

// GET /api/sessions/:sessionId/events - SSE endpoint
sessions.get('/:sessionId/events', async (c) => {
  const sessionId = c.req.param('sessionId')

  return streamSSE(c, async (stream) => {
    let clientId: string | null = null
    let closed = false

    const abortPromise = new Promise<void>((resolve) => {
      stream.onAbort(() => {
        closed = true
        if (clientId) {
          SSEService.removeClient(clientId)
        }
        resolve()
      })
    })

    // Create writer interface for SSEService
    const writer = {
      write(data: string) {
        if (closed || stream.closed || stream.aborted) {
          throw new Error('SSE stream closed')
        }
        void stream.write(data)
      },
    } as any

    // Add client to SSE service
    clientId = SSEService.addClient(sessionId, writer)

    // Send initial connection message
    await stream.writeSSE({
      event: 'connection_established',
      data: JSON.stringify({ socketId: clientId }),
    })

    // Send initial puzzle snapshot
    try {
      const state = await SessionService.getSessionState(sessionId)
      if (state) {
        await stream.writeSSE({
          event: 'puzzle_updated',
          data: JSON.stringify({ state }),
        })
      }
    } catch (error) {
      console.error('Error sending session snapshot on SSE connect:', error)
    }

    // Keep connection open until client disconnects (exits cleanly on abort)
    await abortPromise
  })
})

// POST /api/sessions/:sessionId/cell - Update single cell
sessions.post('/:sessionId/cell', async (c) => {
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { r, c: col, value } = body

  if (
    !Number.isInteger(r) ||
    r < 0 ||
    !Number.isInteger(col) ||
    col < 0 ||
    typeof value !== 'string' ||
    value.length > 1
  ) {
    throw new HTTPException(400, { message: 'Invalid r, c, or value' })
  }

  try {
    await SessionService.updateCell(sessionId, r, col, value)

    const senderId = c.req.query('socketId') || 'REST_API'
    await Broadcaster.broadcastCellUpdate(sessionId, r, col, value, senderId)

    return c.json({ success: true })
  } catch (error) {
    console.error('Error updating cell:', error)
    throw new HTTPException(500, { message: 'Failed to update cell' })
  }
})

// POST /api/sessions/:sessionId/cells - Bulk update cells
sessions.post('/:sessionId/cells', async (c) => {
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { updates } = body

  if (!Array.isArray(updates) || updates.length > 500) {
    throw new HTTPException(400, { message: 'Missing or invalid updates array' })
  }

  for (const update of updates) {
    if (
      !update ||
      !Number.isInteger(update.r) ||
      update.r < 0 ||
      !Number.isInteger(update.c) ||
      update.c < 0 ||
      typeof update.value !== 'string' ||
      update.value.length > 1
    ) {
      throw new HTTPException(400, { message: 'Invalid r, c, or value in update item' })
    }
  }

  try {
    await SessionService.updateCells(sessionId, updates)

    const senderId = c.req.query('socketId') || 'REST_API'
    for (const update of updates) {
      await Broadcaster.broadcastCellUpdate(sessionId, update.r, update.c, update.value, senderId)
    }

    return c.json({ success: true })
  } catch (error) {
    console.error('Error updating cells in bulk:', error)
    throw new HTTPException(500, { message: 'Failed to update cells' })
  }
})

// POST /api/sessions/:sessionId/puzzle-complete - Broadcast puzzle completion to all session clients
sessions.post('/:sessionId/puzzle-complete', async (c) => {
  const sessionId = c.req.param('sessionId')

  try {
    const senderId = c.req.query('socketId') || 'REST_API'
    await Broadcaster.broadcast(sessionId, 'puzzle_complete', {}, senderId)

    return c.json({ success: true })
  } catch (error) {
    console.error('Error broadcasting puzzle complete:', error)
    throw new HTTPException(500, { message: 'Failed to broadcast puzzle complete' })
  }
})

// POST /api/sessions/:sessionId/feedback - Broadcast answer feedback
sessions.post('/:sessionId/feedback', async (c) => {
  const sessionId = c.req.param('sessionId')
  const body = await c.req.json().catch(() => ({}))
  const { cells, isCorrect } = body

  if (!Array.isArray(cells) || typeof isCorrect !== 'boolean') {
    throw new HTTPException(400, { message: 'Missing or invalid cells or isCorrect' })
  }

  try {
    const senderId = c.req.query('socketId') || 'REST_API'
    await Broadcaster.broadcastAnswerFeedback(sessionId, cells, isCorrect, senderId)

    return c.json({ success: true })
  } catch (error) {
    console.error('Error broadcasting answer feedback:', error)
    throw new HTTPException(500, { message: 'Failed to broadcast answer feedback' })
  }
})

export { sessions }
