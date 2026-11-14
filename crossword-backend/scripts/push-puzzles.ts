/**
 * Push puzzles from the local database to the production server.
 *
 * Exports the selected puzzles (plus their clue_explanations and parsewords)
 * to JSON, copies it to the server over scp, and runs scripts/import-puzzles.ts
 * there. Existing puzzles are matched on (book, puzzle_number).
 *
 * Defaults to a DRY RUN. Pass --apply to actually write. Before applying, the
 * remote database is snapshotted into <remote-dir>/backups/ (VACUUM INTO).
 *
 * Usage:
 *   bun scripts/push-puzzles.ts --book 1 --numbers 81-88            # dry run
 *   bun scripts/push-puzzles.ts --book 1 --numbers 81-88 --apply
 *   bun scripts/push-puzzles.ts --book 1 --numbers 5,7,9-12 --apply --update-existing
 *
 * Options:
 *   --book <n>             Book to push (required)
 *   --numbers <spec>       Puzzle numbers: "81-88", "5,7,9-12", or omit for the whole book
 *   --apply                Write to the server (default: dry run)
 *   --update-existing      Overwrite puzzles that already exist on the server
 *   --host <ssh-host>      Default: gaybor_new
 *   --remote-dir <path>    Default: /home/william/cryptic-share/crossword-backend
 *
 * NOTE: the server must have an up-to-date checkout (git pull) so its
 * import-puzzles.ts matches on (book, puzzle_number).
 */
import minimist from 'minimist'
import { tmpdir } from 'os'
import { join } from 'path'
import { unlink } from 'fs/promises'
import db from '../db-knex'

const argv = minimist(process.argv.slice(2), {
  string: ['book', 'numbers', 'host', 'remote-dir'],
  boolean: ['apply', 'update-existing'],
})

const host = (argv.host as string) || 'gaybor_new'
const remoteDir = (argv['remote-dir'] as string) || '/home/william/cryptic-share/crossword-backend'
const apply = !!argv.apply
const book = argv.book as string | undefined

if (!book) {
  console.error('--book is required. See header of scripts/push-puzzles.ts for usage.')
  process.exit(1)
}

function parseNumbers(spec: string | undefined): number[] | null {
  if (!spec) return null
  const out: number[] = []
  for (const part of spec.split(',')) {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/)
    if (!m) throw new Error(`Bad --numbers segment: "${part}"`)
    const a = parseInt(m[1])
    const b = m[2] ? parseInt(m[2]) : a
    for (let n = a; n <= b; n++) out.push(n)
  }
  return out
}

function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

async function ssh(cmd: string): Promise<void> {
  const proc = Bun.spawn(['ssh', host, 'bash', '-lc', shq(cmd)], {
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const code = await proc.exited
  if (code !== 0) throw new Error(`ssh command failed (exit ${code}): ${cmd}`)
}

async function run() {
  const numbers = parseNumbers(argv.numbers as string | undefined)
  let q = db('puzzles').where('book', book).orderBy('puzzle_number')
  if (numbers) q = q.whereIn('puzzle_number', numbers)
  const puzzles = await q
  if (puzzles.length === 0) {
    console.error('No local puzzles matched.')
    process.exit(1)
  }
  if (numbers) {
    const have = new Set(puzzles.map((p: any) => p.puzzle_number))
    const missing = numbers.filter((n) => !have.has(n))
    if (missing.length) console.warn(`Warning: not in local DB: ${missing.join(', ')}`)
  }
  const unpublished = puzzles.filter((p: any) => !p.is_published)
  if (unpublished.length) {
    console.warn(
      `Warning: ${unpublished.length} puzzle(s) are unpublished locally: ` +
        unpublished.map((p: any) => p.puzzle_number).join(', '),
    )
  }

  const ids = puzzles.map((p: any) => p.id)
  const explanations = await db('clue_explanations').whereIn('puzzle_id', ids)
  const parsewords = await db('parsewords_puzzles').whereIn('puzzle_id', ids)
  console.log(
    `Pushing book ${book}: ${puzzles.length} puzzle(s) ` +
      `(${puzzles[0].puzzle_number}..${puzzles.at(-1).puzzle_number}), ` +
      `${explanations.length} explanation(s), ${parsewords.length} parsewords`,
  )
  console.log(apply ? 'Mode: APPLY' : 'Mode: DRY RUN (add --apply to write)')

  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const localFile = join(tmpdir(), `push-puzzles-${stamp}.json`)
  const remoteFile = `/tmp/push-puzzles-${stamp}.json`
  await Bun.write(
    localFile,
    JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        puzzles,
        clue_explanations: explanations,
        parsewords_puzzles: parsewords,
      },
      null,
      2,
    ),
  )

  try {
    const scp = Bun.spawn(['scp', localFile, `${host}:${remoteFile}`], {
      stdout: 'inherit',
      stderr: 'inherit',
    })
    if ((await scp.exited) !== 0) throw new Error('scp failed')

    const importFlags = argv['update-existing'] ? '--update-existing' : '--skip-existing'

    if (apply) {
      const backup = `${remoteDir}/backups/crossword.pre-push-${stamp}.db`
      console.log(`\nBacking up remote DB -> ${backup}`)
      await ssh(
        `cd ${remoteDir} && mkdir -p backups && bun -e "import {Database} from 'bun:sqlite'; new Database('crossword.db').run(\\"VACUUM INTO '${backup}'\\")" && ls -la ${backup}`,
      )
    }

    console.log(`\nRunning remote import (${importFlags}${apply ? '' : ', dry-run'})...`)
    await ssh(
      `cd ${remoteDir} && bun scripts/import-puzzles.ts ${remoteFile} ${importFlags}${apply ? '' : ' --dry-run'}`,
    )
    await ssh(`rm -f ${remoteFile}`)
  } finally {
    await unlink(localFile).catch(() => {})
  }
  process.exit(0)
}

run().catch((err) => {
  console.error('Push failed:', err)
  process.exit(1)
})
