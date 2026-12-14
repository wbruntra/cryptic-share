import { dirname } from 'path'
import { fileURLToPath } from 'url'

// Not import.meta.dir: the knex CLI may load this under Node.
const sourceDir = dirname(fileURLToPath(import.meta.url))

// Inside a compiled executable, source files live in a virtual filesystem, so data
// files are looked up next to the executable instead.
export const BACKEND_DIR = sourceDir.startsWith('/$bunfs') ? dirname(process.execPath) : sourceDir
