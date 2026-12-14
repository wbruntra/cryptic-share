import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

// Not import.meta.dir: the knex CLI may load this under Node.
const sourceDir = dirname(fileURLToPath(import.meta.url))

// Inside a compiled executable, source files live in a virtual filesystem, so data
// files are looked up next to the executable instead.
export const BACKEND_DIR = sourceDir.startsWith('/$bunfs') ? dirname(process.execPath) : sourceDir

/**
 * The SQLite file the server uses. Tests point both Knex (migrations and
 * fixtures) and Kysely (the server's queries) at one temporary file, because
 * two separate connections cannot share an in-memory database.
 */
export const DATABASE_FILE =
  process.env.NODE_ENV === 'test' && process.env.TEST_DATABASE_FILE
    ? process.env.TEST_DATABASE_FILE
    : join(BACKEND_DIR, 'crossword.db')
