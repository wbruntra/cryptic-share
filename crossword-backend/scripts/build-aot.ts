/**
 * Builds the backend into an ahead-of-time compiled executable: ./server
 *
 * The server queries SQLite through Kysely and bun:sqlite, which is built into
 * Bun, so no native addon needs embedding. (Knex and its sqlite3 addon are only
 * used by migrations and command-line scripts.)
 */
import { dirname, join } from 'path'

const backend = dirname(import.meta.dir)

const result = await Bun.build({
  entrypoints: [join(backend, 'bin/server.ts')],
  target: 'bun',
  compile: { aot: true, outfile: join(backend, 'server') } as any,
})

for (const log of result.logs.filter((l) => l.level === 'error')) console.error(log)
if (!result.success) process.exit(1)
console.log(`Built ${result.outputs[0]!.path}`)
