import type { Knex } from 'knex'
import path from 'path'
import { BACKEND_DIR } from './paths.ts'

const unifiedConfig = {
  client: 'sqlite3',
  connection: {
    filename: path.join(BACKEND_DIR, 'crossword.db'),
  },
  useNullAsDefault: true,
}

const config: { [key: string]: Knex.Config } = {
  development: {
    client: 'sqlite3',
    connection: {
      filename: path.join(BACKEND_DIR, 'crossword.db'),
    },
    useNullAsDefault: true,
  },

  staging: unifiedConfig,

  production: unifiedConfig,

  test: {
    client: 'sqlite3',
    connection: {
      filename: ':memory:',
    },
    useNullAsDefault: true,
    migrations: {
      tableName: 'knex_migrations',
      directory: path.join(BACKEND_DIR, 'migrations'),
      extension: 'ts',
    },
  },
}

export default config
