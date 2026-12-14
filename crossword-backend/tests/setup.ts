import { afterAll } from 'bun:test'
import { rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

process.env.NODE_ENV = 'test'

// One throwaway database file per test run, shared by Knex (migrations and
// fixtures) and Kysely (what the server code queries through).
const testDatabaseFile = join(tmpdir(), `cryptic-share-test-${process.pid}.db`)
process.env.TEST_DATABASE_FILE = testDatabaseFile

const removeTestDatabase = () => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(testDatabaseFile + suffix, { force: true })
  }
}
removeTestDatabase()
afterAll(removeTestDatabase)
