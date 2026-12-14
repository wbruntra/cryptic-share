import crypto from 'crypto'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { adminMiddleware, type AuthUser } from '../hono-middleware/auth'
import { sql } from 'kysely'
import { db } from '../kysely/db'

// Same text format Knex's db.fn.now() wrote, e.g. "2026-01-20 18:54:24"
const now = () => sql<string>`CURRENT_TIMESTAMP`
import { regenerateCrypticClueExplanation } from '../utils/openrouter'
import { buildExplanationRequestBody } from '../utils/openai'
import { rot13 } from '../utils/answerChecker'
import { OPENROUTER_MODELS } from '../config'
import OpenAI from 'openai'

type Variables = { user: AuthUser | null }

const adminExplanations = new Hono<{ Variables: Variables }>()

adminExplanations.use('*', adminMiddleware)

// GET /api/admin/explanations/models
adminExplanations.get('/models', (c) => {
  return c.json(Object.keys(OPENROUTER_MODELS))
})

// GET /api/admin/explanations/reports (also proxied from /api/admin/reports)
adminExplanations.get('/reports', async (c) => {
  try {
    const reports = await db
      .selectFrom('explanation_reports')
      .innerJoin('clue_explanations', (join) =>
        join
          .onRef('explanation_reports.puzzle_id', '=', 'clue_explanations.puzzle_id')
          .onRef('explanation_reports.clue_number', '=', 'clue_explanations.clue_number')
          .onRef('explanation_reports.direction', '=', 'clue_explanations.direction'),
      )
      .where('explanation_reports.explanation_updated', '=', 0)
      .selectAll('explanation_reports')
      .select(['clue_explanations.answer', 'clue_explanations.clue_text'])
      .orderBy('explanation_reports.reported_at', 'desc')
      .execute()

    return c.json(reports)
  } catch (error) {
    console.error('Error fetching reports:', error)
    throw new HTTPException(500, { message: 'Failed to fetch reports' })
  }
})

// GET /api/admin/explanations/regenerate/:requestId - Check status
adminExplanations.get('/regenerate/:requestId', async (c) => {
  const requestId = c.req.param('requestId')

  try {
    const record = await db
      .selectFrom('explanation_regenerations')
      .selectAll()
      .where('request_id', '=', requestId)
      .executeTakeFirst()

    if (!record) {
      throw new HTTPException(404, { message: 'Request not found' })
    }

    if (record.status === 'success' && record.explanation_json) {
      return c.json({
        requestId,
        status: 'success',
        explanation: JSON.parse(record.explanation_json),
      })
    }

    if (record.status === 'error') {
      return c.json({
        requestId,
        status: 'error',
        error: record.error_message || 'Failed to regenerate explanation',
      })
    }

    return c.json({
      requestId,
      status: 'pending',
      message: 'Regeneration in progress...',
    })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error checking regeneration status:', error)
    throw new HTTPException(500, { message: 'Failed to check regeneration status' })
  }
})

// POST /api/admin/explanations/regenerate
adminExplanations.post('/regenerate', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const { clue, answer, feedback, previousExplanation, modelKey } = body

  if (!clue || !answer) {
    throw new HTTPException(400, { message: 'Missing clue or answer' })
  }

  const modelSlug = modelKey ? (OPENROUTER_MODELS[modelKey as keyof typeof OPENROUTER_MODELS] ?? undefined) : undefined

  const requestId = crypto.randomUUID()
  console.log(`[Regenerate] Request received. RequestID: ${requestId}, model: ${modelSlug ?? 'default'}`)

  try {
    await db
      .insertInto('explanation_regenerations')
      .values({
        request_id: requestId,
        clue_text: clue,
        answer,
        feedback: feedback || null,
        previous_explanation_json: previousExplanation ? JSON.stringify(previousExplanation) : null,
        status: 'pending',
      })
      .execute()
  } catch (error) {
    console.error('Error recording regeneration request:', error)
  }

  // Process in background
  setImmediate(async () => {
    try {
      const newExplanation = await regenerateCrypticClueExplanation({
        clue,
        answer,
        feedback: feedback || 'Admin requested regeneration',
        previousExplanation,
        model: modelSlug,
      })

      try {
        await db
          .updateTable('explanation_regenerations')
          .set({
            status: 'success',
            explanation_json: JSON.stringify(newExplanation),
            updated_at: now(),
          })
          .where('request_id', '=', requestId)
          .execute()
      } catch (updateError) {
        console.error('Error updating regeneration record (success):', updateError)
      }

      console.log(`[Regenerate] Completed ${requestId}`)
    } catch (error) {
      console.error('Error in async regeneration:', error)
      try {
        await db
          .updateTable('explanation_regenerations')
          .set({
            status: 'error',
            error_message: (error as Error)?.message || 'Failed to regenerate explanation',
            updated_at: now(),
          })
          .where('request_id', '=', requestId)
          .execute()
      } catch (updateError) {
        console.error('Error updating regeneration record (error):', updateError)
      }
    }
  })

  return c.json(
    {
      processing: true,
      message: 'Regeneration started...',
      requestId,
    },
    202,
  )
})

// POST /api/admin/explanations/save
adminExplanations.post('/save', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const { puzzleId, clueNumber, direction, clueText, answer, explanation } = body

  if (!puzzleId || !clueNumber || !direction || !explanation) {
    throw new HTTPException(400, { message: 'Missing required fields' })
  }

  try {
    const explanationToSave = explanation.explanation || explanation

    await db
      .insertInto('clue_explanations')
      .values({
        puzzle_id: puzzleId,
        clue_number: clueNumber,
        direction: direction,
        clue_text: clueText,
        answer: answer,
        explanation_json: JSON.stringify(explanationToSave),
      })
      .onConflict((oc) =>
        oc.columns(['puzzle_id', 'clue_number', 'direction']).doUpdateSet((eb) => ({
          clue_text: eb.ref('excluded.clue_text'),
          answer: eb.ref('excluded.answer'),
          explanation_json: eb.ref('excluded.explanation_json'),
        })),
      )
      .execute()

    const updated = await db
      .updateTable('explanation_reports')
      .set({ explanation_updated: 1 })
      .where('puzzle_id', '=', puzzleId)
      .where('clue_number', '=', clueNumber)
      .where('direction', '=', direction)
      .where('explanation_updated', '=', 0)
      .executeTakeFirst()

    return c.json({ success: true, resolvedReports: Number(updated.numUpdatedRows) })
  } catch (error) {
    console.error('Error saving explanation:', error)
    throw new HTTPException(500, { message: 'Failed to save explanation' })
  }
})

// POST /api/admin/reports
adminExplanations.post('/reports', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const { puzzleId, clueNumber, direction, feedback } = body

  if (!puzzleId || !clueNumber || !direction || !feedback) {
    throw new HTTPException(400, { message: 'Missing required fields' })
  }

  try {
    await db
      .insertInto('explanation_reports')
      .values({
        puzzle_id: puzzleId,
        clue_number: clueNumber,
        direction: direction,
        feedback: feedback,
        explanation_updated: 0,
      })
      .execute()

    return c.json({ success: true })
  } catch (error) {
    console.error('Error creating report:', error)
    throw new HTTPException(500, { message: 'Failed to create report' })
  }
})

// ==========================================
// BATCH EXPLANATION ROUTES
// ==========================================

// GET /api/admin/explanations/batches/puzzles
adminExplanations.get('/batches/puzzles', async (c) => {
  try {
    const [puzzles, explanationCounts, activeBatches] = await Promise.all([
      db
        .selectFrom('puzzles')
        .select(['id', 'title', 'book', 'puzzle_number', 'clues'])
        .orderBy('id', 'desc')
        .execute(),
      db
        .selectFrom('clue_explanations')
        .select((eb) => ['puzzle_id', eb.fn.countAll<number>().as('count')])
        .groupBy('puzzle_id')
        .execute(),
      db
        .selectFrom('explanation_batches')
        .select(['puzzle_id', 'batch_id', 'status', 'created_at'])
        .where('applied_at', 'is', null)
        .orderBy('created_at', 'desc')
        .execute(),
    ])

    const explainedByPuzzle = new Map<number, number>()
    for (const row of explanationCounts as any[]) {
      explainedByPuzzle.set(Number(row.puzzle_id), Number(row.count) || 0)
    }

    const activeBatchByPuzzle = new Map<number, { batch_id: string; status: string; created_at: string }>()
    for (const batch of activeBatches as any[]) {
      const pid = Number(batch.puzzle_id)
      if (!activeBatchByPuzzle.has(pid)) {
        activeBatchByPuzzle.set(pid, {
          batch_id: batch.batch_id,
          status: batch.status,
          created_at: batch.created_at,
        })
      }
    }

    const result = puzzles.map((p: any) => {
      const cluesObj = JSON.parse(p.clues)
      const totalClues = (cluesObj.across?.length || 0) + (cluesObj.down?.length || 0)
      const explained = explainedByPuzzle.get(p.id) ?? 0
      const activeBatch = activeBatchByPuzzle.get(p.id) ?? null

      return {
        id: p.id,
        title: p.title,
        book: p.book,
        puzzle_number: p.puzzle_number,
        total_clues: totalClues,
        explained_clues: explained,
        remaining: totalClues - explained,
        active_batch: activeBatch,
      }
    })
    return c.json(result)
  } catch (error) {
    console.error('Error fetching puzzles batches status:', error)
    throw new HTTPException(500, { message: 'Failed to fetch puzzles status' })
  }
})

// GET /api/admin/explanations/batches/history
adminExplanations.get('/batches/history', async (c) => {
  try {
    const batches = await db
      .selectFrom('explanation_batches')
      .innerJoin('puzzles', 'explanation_batches.puzzle_id', 'puzzles.id')
      .selectAll('explanation_batches')
      .select(['puzzles.title as puzzle_title', 'puzzles.puzzle_number'])
      .orderBy('explanation_batches.created_at', 'desc')
      .limit(50)
      .execute()

    return c.json(batches)
  } catch (error) {
    console.error('Error fetching batch history:', error)
    throw new HTTPException(500, { message: 'Failed to fetch batch history' })
  }
})

// POST /api/admin/explanations/batches/create
adminExplanations.post('/batches/create', async (c) => {
  const { puzzleId, force } = await c.req.json().catch(() => ({}))

  if (!puzzleId) {
    throw new HTTPException(400, { message: 'Missing puzzleId' })
  }

  try {
    const puzzle = await db
      .selectFrom('puzzles')
      .selectAll()
      .where('id', '=', puzzleId)
      .executeTakeFirst()
    if (!puzzle) {
      throw new HTTPException(404, { message: 'Puzzle not found' })
    }

    const clues = JSON.parse(puzzle.clues)
    const encrypted = JSON.parse(puzzle.answers_encrypted || '{}')

    const decryptList = (list: any[]) => (list || []).map((a) => ({ ...a, answer: rot13(a.answer) }))
    const answersByDirection: Record<'across' | 'down', Map<number, string>> = {
      across: new Map(decryptList(encrypted.across).map((a: any) => [a.number, a.answer])),
      down: new Map(decryptList(encrypted.down).map((a: any) => [a.number, a.answer])),
    }

    const existingRows = await db
      .selectFrom('clue_explanations')
      .select(['clue_number', 'direction', 'explanation_json'])
      .where('puzzle_id', '=', puzzle.id)
      .execute()

    const existingMap = new Map<string, any>()
    for (const row of existingRows) {
      existingMap.set(`${row.clue_number}:${row.direction}`, row)
    }

    const requests = []

    for (const direction of ['across', 'down'] as const) {
      for (const clue of clues[direction] || []) {
        const existing = existingMap.get(`${clue.number}:${direction}`)

        if (existing && !force) continue
        if (existing && force) {
          try {
            const parsed = JSON.parse(existing.explanation_json)
            const steps = parsed?.wordplay_steps ?? parsed?.explanation?.wordplay_steps
            if (Array.isArray(steps?.[0]?.tokens)) continue
          } catch {}
        }

        const answer = answersByDirection[direction].get(clue.number)
        if (!answer) continue

        requests.push({
          custom_id: `p${puzzle.id}_c${clue.number}_${direction}`,
          method: 'POST',
          url: '/v1/responses',
          body: buildExplanationRequestBody(clue.clue, answer),
        })
      }
    }

    if (requests.length === 0) {
      return c.json({ success: true, message: 'No new clues to explain.', batchId: null })
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

    const jsonlContent = requests.map((r) => JSON.stringify(r)).join('\n')
    const blobOrFile = new Blob([jsonlContent], { type: 'application/jsonl' }) as any

    const file = await openai.files.create({
      file: blobOrFile,
      purpose: 'batch',
    })

    const batch = await openai.batches.create({
      input_file_id: file.id,
      endpoint: '/v1/responses',
      completion_window: '24h',
    })

    await db
      .insertInto('explanation_batches')
      .values({
        batch_id: batch.id,
        puzzle_id: puzzle.id,
        status: 'pending',
        input_file_id: file.id,
      })
      .execute()

    return c.json({
      success: true,
      message: `Successfully created batch job with ${requests.length} requests.`,
      batchId: batch.id,
      requestCount: requests.length,
    })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error creating batch job:', error)
    throw new HTTPException(500, { message: error.message || 'Failed to create batch job' })
  }
})

// POST /api/admin/explanations/batches/status/:batchId
adminExplanations.post('/batches/status/:batchId', async (c) => {
  const batchId = c.req.param('batchId')

  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    const batchStatus = await openai.batches.retrieve(batchId)

    await db
      .updateTable('explanation_batches')
      .set({
        status: batchStatus.status,
        output_file_id: batchStatus.output_file_id || null,
        updated_at: now(),
      })
      .where('batch_id', '=', batchId)
      .execute()

    return c.json({
      batch_id: batchId,
      status: batchStatus.status,
      output_file_id: batchStatus.output_file_id || null,
    })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error checking batch status:', error)
    throw new HTTPException(500, { message: error.message || 'Failed to retrieve batch status' })
  }
})

// POST /api/admin/explanations/batches/apply/:batchId
adminExplanations.post('/batches/apply/:batchId', async (c) => {
  const batchId = c.req.param('batchId')

  try {
    const batchRecord = await db
      .selectFrom('explanation_batches')
      .selectAll()
      .where('batch_id', '=', batchId)
      .executeTakeFirst()
    if (!batchRecord) {
      throw new HTTPException(404, { message: 'Batch not found in database' })
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    const batch = await openai.batches.retrieve(batchId)

    if (batch.status !== 'completed') {
      return c.json({ success: false, message: `Batch status is ${batch.status}, not completed.` })
    }

    if (!batch.output_file_id) {
      throw new HTTPException(400, { message: 'No output file ID found' })
    }

    const fileResponse = await openai.files.content(batch.output_file_id)
    const fileContents = await fileResponse.text()

    const results = fileContents
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))

    let successCount = 0
    let failCount = 0
    let validationFailCount = 0

    const he = await import('he')
    const decodeEntities = (value: unknown): unknown => {
      if (typeof value === 'string') return he.decode(value)
      if (Array.isArray(value)) return value.map(decodeEntities)
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decodeEntities(v)]))
      }
      return value
    }

    const { ExplanationSchema } = await import('../utils/crypticSchema')
    const { ExplanationService } = await import('../services/explanationService')

    const puzzleCache = new Map<number, { clues: any; encrypted: any } | null>()

    for (const result of results) {
      try {
        const customId = result.custom_id
        const [pPart, cPart, dir] = customId.split('_')
        const puzzleId = parseInt(pPart.substring(1))
        const clueNumber = parseInt(cPart.substring(1))
        const direction = dir

        if (result.response.status_code !== 200) {
          failCount++
          continue
        }

        let content: string | undefined
        const body = result.response.body

        if (body.output && Array.isArray(body.output)) {
          const messageOutput = body.output.find((o: any) => o.type === 'message')
          if (messageOutput && messageOutput.content && Array.isArray(messageOutput.content)) {
            const textOutput = messageOutput.content.find((c: any) => c.type === 'output_text')
            if (textOutput && textOutput.text) {
              content = textOutput.text
            }
          }
        }

        if (!content && body.choices?.[0]?.message?.content) {
          content = body.choices[0].message.content
        }

        if (!content) {
          failCount++
          continue
        }

        let parsed = JSON.parse(content)
        parsed = decodeEntities(parsed)

        let explanation: any
        if (parsed.explanation && typeof parsed.explanation === 'object') {
          explanation = parsed.explanation
        } else if (parsed.clue_type) {
          explanation = parsed
        } else {
          failCount++
          continue
        }

        const validationResult = ExplanationSchema.safeParse(explanation)
        if (!validationResult.success) {
          validationFailCount++
          continue
        }

        if (!puzzleCache.has(puzzleId)) {
          const puzzle = await db
            .selectFrom('puzzles')
            .select(['clues', 'answers_encrypted'])
            .where('id', '=', puzzleId)
            .executeTakeFirst()
          puzzleCache.set(
            puzzleId,
            puzzle
              ? { clues: JSON.parse(puzzle.clues), encrypted: JSON.parse(puzzle.answers_encrypted || '{}') }
              : null,
          )
        }
        const cachedPuzzle = puzzleCache.get(puzzleId)
        if (!cachedPuzzle) continue

        const { clues, encrypted } = cachedPuzzle
        const clueList = direction === 'across' ? clues.across : clues.down
        const answerList = direction === 'across' ? encrypted.across : encrypted.down

        const clueObj = clueList.find((c: any) => c.number === clueNumber)
        const answerObj = (answerList as any[])?.find((a) => a.number === clueNumber)

        if (!clueObj || !answerObj) continue

        const decryptedAnswer = rot13(answerObj.answer)

        await ExplanationService.saveExplanation(
          puzzleId,
          clueNumber,
          direction,
          clueObj.clue,
          decryptedAnswer,
          explanation,
        )

        successCount++
      } catch (err) {
        console.error(`Error processing result inside API:`, err)
        failCount++
      }
    }

    if (successCount > 0) {
      await db
        .updateTable('explanation_batches')
        .set({
          status: batch.status,
          output_file_id: batch.output_file_id,
          applied_at: now(),
          updated_at: now(),
        })
        .where('batch_id', '=', batchId)
        .execute()
    }

    return c.json({
      success: true,
      saved: successCount,
      failed: failCount,
      validation_failed: validationFailCount,
    })
  } catch (error: any) {
    if (error instanceof HTTPException) throw error
    console.error('Error applying batch results:', error)
    throw new HTTPException(500, { message: error.message || 'Failed to apply batch results' })
  }
})

// GET /api/admin/explanations/:puzzleId (kept after static routes)
adminExplanations.get('/:puzzleId', async (c) => {
  const puzzleId = c.req.param('puzzleId')

  try {
    const explanations = await db
      .selectFrom('clue_explanations')
      .selectAll('clue_explanations')
      .select((eb) =>
        eb
          .selectFrom('explanation_reports')
          .select(eb.fn.countAll<number>().as('count'))
          .whereRef('explanation_reports.puzzle_id', '=', 'clue_explanations.puzzle_id')
          .whereRef('explanation_reports.clue_number', '=', 'clue_explanations.clue_number')
          .whereRef('explanation_reports.direction', '=', 'clue_explanations.direction')
          .where('explanation_reports.explanation_updated', '=', 0)
          .as('pending_reports'),
      )
      .where('clue_explanations.puzzle_id', '=', Number(puzzleId))
      .orderBy('clue_explanations.clue_number')
      .orderBy('clue_explanations.direction')
      .execute()

    return c.json(explanations)
  } catch (error) {
    console.error('Error fetching explanations:', error)
    throw new HTTPException(500, { message: 'Failed to fetch explanations' })
  }
})

export { adminExplanations }
