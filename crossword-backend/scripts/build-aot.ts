/**
 * Builds the backend into an ahead-of-time compiled executable: ./server
 *
 * sqlite3 normally searches for its native addon at run time, which the compiler
 * cannot follow. This points it at the fixed path so the addon is embedded.
 */
import { dirname, join } from 'path'

const backend = dirname(import.meta.dir)
const sqlite3 = dirname(Bun.resolveSync('sqlite3/package.json', backend))
const addon = join(sqlite3, 'build/Release/node_sqlite3.node')

const result = await Bun.build({
  entrypoints: [join(backend, 'bin/server.ts')],
  target: 'bun',
  compile: { aot: true, outfile: join(backend, 'server') },
  plugins: [
    {
      name: 'embed-sqlite3-addon',
      setup(build) {
        build.onLoad({ filter: /sqlite3[\\/]lib[\\/]sqlite3-binding\.js$/ }, () => ({
          contents: `module.exports = require(${JSON.stringify(addon)})`,
          loader: 'js',
        }))
      },
    },
  ],
})

for (const log of result.logs.filter((l) => l.level === 'error')) console.error(log)
if (!result.success) process.exit(1)
console.log(`Built ${result.outputs[0]!.path}`)
