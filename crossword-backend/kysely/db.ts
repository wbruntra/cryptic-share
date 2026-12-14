import { Kysely } from 'kysely'
import { BunSqliteDialect } from 'kysely-bun-dialects/sqlite'
import { Database } from 'bun:sqlite'
import { DATABASE_FILE } from '../paths'
import type { DB } from './db.d'

const database = new Database(DATABASE_FILE, { create: true })
database.run('PRAGMA busy_timeout = 5000')
database.run('PRAGMA foreign_keys = ON')
database.run('PRAGMA journal_mode = WAL')
if (process.env.NODE_ENV === 'test') {
  database.run('PRAGMA synchronous = OFF')
}

/**
 * The database handle the server uses for all queries. Knex is kept only for
 * migrations, command-line scripts, and test fixtures.
 */
export const db = new Kysely<DB>({
  dialect: new BunSqliteDialect({
    database,
  }),
})

export default db
