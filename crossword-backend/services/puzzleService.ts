import { sql, type Updateable } from 'kysely'
import { db } from '../kysely/db'
import type { Puzzles } from '../kysely/db.d'
import { calculateLetterCount } from '../utils/stateHelpers'

export class PuzzleService {
  static async getAllPuzzles(includeUnpublished = false) {
    let query = db
      .selectFrom('puzzles')
      .select(['id', 'title', 'book', 'puzzle_number'])
      // Numeric-cast so book "10" sorts after "9", not before "2"
      .orderBy(sql`CAST(book as INTEGER)`)
      .orderBy('puzzle_number')
      .orderBy('title')
    if (!includeUnpublished) {
      query = query.where('is_published', '=', 1)
    }
    return await query.execute()
  }

  static isPlaceholder(value: string) {
    const normalized = value.trim().toUpperCase()
    return normalized === '[CLUE PENDING]' || normalized === 'CLUE PENDING'
  }

  static hasAnyRealClue(list: any): boolean {
    if (!Array.isArray(list) || list.length === 0) return false
    return list.some((item) => {
      const clue = typeof item?.clue === 'string' ? item.clue : ''
      return clue.trim().length > 0 && !PuzzleService.isPlaceholder(clue)
    })
  }

  static hasMissingClues(cluesRaw: unknown): boolean {
    try {
      const clues = typeof cluesRaw === 'string' ? JSON.parse(cluesRaw) : cluesRaw
      const hasAcross = PuzzleService.hasAnyRealClue((clues as any)?.across)
      const hasDown = PuzzleService.hasAnyRealClue((clues as any)?.down)
      return !(hasAcross && hasDown)
    } catch {
      return true
    }
  }

  static async getPuzzlesMissingClues() {
    const puzzles = await db
      .selectFrom('puzzles')
      .select(['id', 'title', 'grid', 'clues', 'book', 'puzzle_number'])
      .execute()

    return puzzles
      .filter((p) => typeof p.grid === 'string' && p.grid.trim().length > 0)
      .filter((p) => PuzzleService.hasMissingClues(p.clues))
      .map((p) => ({
        id: p.id,
        title: p.title,
        book: p.book,
        puzzle_number: p.puzzle_number,
      }))
  }

  static async getPuzzleById(id: number) {
    const puzzle: any = await db.selectFrom('puzzles').selectAll().where('id', '=', id).executeTakeFirst()

    if (!puzzle) {
      return null
    }

    puzzle.clues = JSON.parse(puzzle.clues)
    // Return encrypted answers as 'answers' for frontend compatibility
    // but keep as string since it's encrypted JSON/string
    if (puzzle.answers_encrypted) {
      puzzle.answers = JSON.parse(puzzle.answers_encrypted)
    }
    return puzzle
  }

  static async createPuzzle(
    title: string,
    grid: string,
    clues: any,
    options?: { book?: string; puzzleNumber?: string },
  ) {
    // Normalize the grid so trailing/leading whitespace doesn't create phantom
    // cells that mismatch letter_count later.
    const normalizedGrid = grid.trim()
    const letterCount = calculateLetterCount(normalizedGrid)
    const isPublished = !PuzzleService.hasMissingClues(clues)

    const inserted = await db
      .insertInto('puzzles')
      .values({
        title,
        grid: normalizedGrid,
        clues: JSON.stringify(clues),
        letter_count: letterCount,
        answers_encrypted: clues.answers_encrypted
          ? JSON.stringify(clues.answers_encrypted)
          : undefined,
        // Stored as text when it comes from a title; the column type is loose in SQLite
        puzzle_number: (options?.puzzleNumber ?? title) as any,
        book: options?.book ?? '3',
        is_published: isPublished ? 1 : 0,
      })
      .executeTakeFirst()
    const id = Number(inserted.insertId)

    return { id, title, grid: normalizedGrid, clues, letter_count: letterCount, answers: clues.answers_encrypted, is_published: isPublished }
  }

  static async updatePuzzle(id: number, updates: { grid?: string; clues?: any; title?: string; is_published?: boolean }) {
    const exists = await db.selectFrom('puzzles').select('id').where('id', '=', id).executeTakeFirst()

    if (!exists) {
      return null
    }

    const dbUpdates: Updateable<Puzzles> = {}
    if (updates.grid !== undefined) {
      // Normalize the grid so trailing/leading whitespace doesn't create phantom
      // cells that mismatch letter_count later.
      const normalizedGrid = updates.grid.trim()
      dbUpdates.grid = normalizedGrid
      // Recalculate letter_count when grid changes
      dbUpdates.letter_count = calculateLetterCount(normalizedGrid)
    }
    if (updates.clues !== undefined) {
      dbUpdates.clues = JSON.stringify(updates.clues)
      // Auto-publish if they fix the clues
      if (!PuzzleService.hasMissingClues(updates.clues)) {
        dbUpdates.is_published = 1
      }
    }
    if (updates.title !== undefined) dbUpdates.title = updates.title
    if (updates.is_published !== undefined) dbUpdates.is_published = updates.is_published ? 1 : 0
    // Handle answers separately if passed in updates (e.g. from frontend as 'answers')
    if ((updates as any).answers !== undefined) {
      dbUpdates.answers_encrypted = JSON.stringify((updates as any).answers)
    }

    if (Object.keys(dbUpdates).length === 0) {
      return { updated: false, message: 'No fields to update' }
    }

    await db.updateTable('puzzles').set(dbUpdates).where('id', '=', id).execute()
    return { updated: true, id }
  }

  /**
   * Delete a puzzle and everything that references it. Foreign keys are
   * enforced at runtime, so dependent rows must go first or the delete fails.
   */
  static async deletePuzzle(id: number): Promise<boolean> {
    return db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom('session_push_subscriptions')
        .where('session_id', 'in', (eb) =>
          eb.selectFrom('puzzle_sessions').select('session_id').where('puzzle_id', '=', id),
        )
        .execute()
      for (const table of [
        'puzzle_sessions',
        'explanation_reports',
        'clue_explanations',
        'explanation_batches',
        'parsewords_puzzles',
      ] as const) {
        await trx.deleteFrom(table).where('puzzle_id', '=', id).execute()
      }

      const deleted = await trx.deleteFrom('puzzles').where('id', '=', id).executeTakeFirst()
      return Number(deleted.numDeletedRows) > 0
    })
  }
}
