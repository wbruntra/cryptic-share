import type { Knex } from 'knex'
import path from 'path'
import { BACKEND_DIR, DATABASE_FILE } from './paths.ts'

const sqliteAfterCreate =
  (opts: { foreignKeys: boolean; wal: boolean; fastUnsafe?: boolean }) => (conn: any, done: (err: any, conn: any) => void) => {
    const runNext = (cmds: string[]) => {
      if (cmds.length === 0) return done(null, conn)
      const [cmd, ...rest] = cmds
      conn.run(cmd, (err: any) => {
        if (err) return done(err, conn)
        runNext(rest)
      })
    }
    const pragmas = ['PRAGMA busy_timeout = 5000']
    if (opts.fastUnsafe) pragmas.push('PRAGMA synchronous = OFF')
    if (opts.foreignKeys) pragmas.push('PRAGMA foreign_keys = ON')
    if (opts.wal) pragmas.push('PRAGMA journal_mode = WAL')
    runNext(pragmas)
  }

const unifiedConfig: Knex.Config = {
  client: 'sqlite3',
  connection: {
    filename: path.join(BACKEND_DIR, 'crossword.db'),
  },
  useNullAsDefault: true,
  pool: {
    afterCreate: sqliteAfterCreate({ foreignKeys: true, wal: true }),
  },
}

const config: { [key: string]: Knex.Config } = {
  development: unifiedConfig,

  staging: unifiedConfig,

  production: unifiedConfig,

  test: {
    client: 'sqlite3',
    connection: {
      // Shared with the Kysely connection; see DATABASE_FILE in paths.ts
      filename: DATABASE_FILE,
    },
    useNullAsDefault: true,
    pool: {
      // Keep foreign_keys off in test so Knex rollback table-rebuilds succeed with populated tables
      afterCreate: sqliteAfterCreate({ foreignKeys: false, wal: true, fastUnsafe: true }),
    },
    migrations: {
      tableName: 'knex_migrations',
      directory: path.join(BACKEND_DIR, 'migrations'),
      extension: 'ts',
    },
  },
}

export default config
