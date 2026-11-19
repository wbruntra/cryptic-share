/**
 * Repair clue text corrupted by an old OCR/escape bug.
 *
 * Some older imports (book 4) contain control characters (U+0000-U+001F) where
 * punctuation should be: the low byte of the intended character survived (e.g. U+2019
 * became U+0019), sometimes with stray digits left over ("\u00027s", "\u0002013").
 * Browsers render these as a box with an X.
 *
 * Repair rules (decided by context):
 *   - letter + garbage + lowercase letter  -> apostrophe  (that\u00194s -> that's)
 *   - letter + garbage + uppercase letter  -> hyphen      (European\u0005Russian -> European-Russian)
 *   - anything else (spaces around, or newline between words) -> " – " (en dash, as in clean clues)
 *   - a few known exceptions are in OVERRIDES / ACCENTS below
 * Anything that can't be resolved is left untouched and reported.
 *
 * USAGE (from crossword-backend/):
 *   bun scripts/repair-clue-characters.ts --book 4            # dry run (default): shows every change
 *   bun scripts/repair-clue-characters.ts --book 4 --apply    # writes; copies crossword.db to backups/ first
 *
 * After applying locally, push to prod with:
 *   bun scripts/push-puzzles.ts --book 4 --numbers <list> --update-existing --apply
 */
import { Database } from 'bun:sqlite'
import minimist from 'minimist'
import { existsSync, mkdirSync } from 'node:fs'

const argv = minimist(Bun.argv.slice(2), { boolean: ['apply'] })
const book = String(argv.book ?? '4')
const apply = Boolean(argv.apply)
const DB_PATH = argv.db ?? 'crossword.db'

const EN_DASH = '–'

/** Exact-clue overrides where context alone isn't enough (keyed by "<puzzle>:<number><a|d>"). */
const OVERRIDES: Record<string, (clue: string) => string> = {
  // Scan (cw53 p.56): "...to be sure – about time!" -- the dash and the "a" of "about" were mangled.
  '56:14a': (clue) => clue.replace(/sure [^\n]*\nbout/, 'sure – about'),
  // Scan (cw61 p.64): "...represented as crude ——— (5)" -- a long dash standing in for a blank.
  '64:18a': (clue) => clue.replace(/crude [^(]*\(/, 'crude —— ('),
}

/** Clues whose original text can't be inferred (reported as UNRESOLVED, left unchanged). */
const SKIP = new Set<string>()

/** Accented letters that were corrupted (the "e" after the garbage char is real text). */
const ACCENTS: Array<[string, string]> = [
  ['flamb\u0012e', 'flambée'], // flambée
  ['caf\u0012?', 'café?'], // café?
]

/** Leftover characters that can trail the garbage char. Tried in order. */
const JUNK = ['013', 'b7', '27', 'd', '7', '4', '2']

const isGarbage = (ch: string | undefined): boolean => {
  if (ch === undefined) return false
  const c = ch.charCodeAt(0)
  return c < 32 // control chars, including NUL and newline
}
const isLetter = (ch: string | undefined) => !!ch && /[A-Za-z]/.test(ch)
const isUpper = (ch: string | undefined) => !!ch && /[A-Z]/.test(ch)

/** Returns the repaired clue text, flagging `unresolved` if some garbage could not be classified. */
function repairClue(original: string): { text: string; unresolved: boolean } {
  let s = original
  for (const [from, to] of ACCENTS) s = s.split(from).join(to)

  let out = ''
  let unresolved = false
  let i = 0
  while (i < s.length) {
    if (!isGarbage(s[i])) {
      out += s[i++]
      continue
    }
    // Consume a run of garbage chars as one unit.
    let j = i
    while (isGarbage(s[j])) j++
    const prev = out[out.length - 1]

    // Pick the leftover junk (if any) so that what follows the unit makes sense.
    let junk = ''
    for (const cand of [...JUNK, '']) {
      if (cand && !s.startsWith(cand, j)) continue
      const next = s[j + cand.length]
      const ok = isLetter(prev) ? isLetter(next) || next === ' ' : next === ' '
      if (!ok) continue
      if (cand === 'd' && next !== ' ') continue
      junk = cand
      break
    }
    const end = j + junk.length
    const next = s[end]

    if (isLetter(prev) && isLetter(next)) {
      out += isUpper(next) ? '-' : "'" // European-Russian vs that's
      i = end
    } else if ((prev === ' ' || isLetter(prev)) && next === ' ') {
      out = out.replace(/ +$/, '') + ' ' + EN_DASH + ' '
      i = end
      while (s[i] === ' ') i++
    } else {
      unresolved = true
      out += s.slice(i, end)
      i = end
    }
  }
  return { text: out, unresolved }
}

const db = new Database(DB_PATH, { readonly: !apply })
const rows = db.query('select id, puzzle_number, clues from puzzles where book = ?').all(book) as Array<{
  id: number
  puzzle_number: number
  clues: string
}>

let changedClues = 0
let unresolvedClues = 0
const changedPuzzles = new Map<number, { id: number; clues: any }>()

for (const row of rows) {
  let parsed: any
  try {
    parsed = JSON.parse(row.clues)
  } catch {
    console.log(`#${row.puzzle_number}: clues not valid JSON, skipping`)
    continue
  }
  let touched = false
  for (const dir of ['across', 'down'] as const) {
    for (const entry of parsed?.[dir] ?? []) {
      if (typeof entry.clue !== 'string') continue
      const hasAccent = ACCENTS.some(([from]) => entry.clue.includes(from))
      if (!hasAccent && !Array.from(entry.clue as string).some(isGarbage)) continue
      const key = `${row.puzzle_number}:${entry.number}${dir[0]}`
      let result = SKIP.has(key) ? { text: entry.clue as string, unresolved: true } : repairClue(entry.clue)
      if (OVERRIDES[key]) result = { text: OVERRIDES[key]!(entry.clue), unresolved: false }
      const label = `book ${book} #${row.puzzle_number} ${entry.number}${dir[0]}`
      if (result.unresolved) {
        unresolvedClues++
        console.log(`UNRESOLVED ${label}: ${JSON.stringify(entry.clue)}  (left unchanged)`)
        continue
      }
      changedClues++
      console.log(`${label}\n  - ${JSON.stringify(entry.clue)}\n  + ${JSON.stringify(result.text)}`)
      entry.clue = result.text
      touched = true
    }
  }
  if (touched) changedPuzzles.set(row.puzzle_number, { id: row.id, clues: parsed })
}

console.log(
  `\n${changedClues} clue(s) repaired in ${changedPuzzles.size} puzzle(s); ${unresolvedClues} unresolved.` +
    ` Puzzles: ${[...changedPuzzles.keys()].sort((a, b) => a - b).join(',')}`,
)

if (!apply) {
  console.log('\nDRY RUN: nothing written. Re-run with --apply to save.')
} else if (changedPuzzles.size > 0) {
  mkdirSync('backups', { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backup = `backups/crossword.pre-clue-repair-${stamp}.db`
  if (!existsSync(DB_PATH)) throw new Error(`db not found: ${DB_PATH}`)
  db.exec(`VACUUM INTO '${backup}'`)
  console.log(`\nBackup written to ${backup}`)
  const update = db.prepare('update puzzles set clues = ? where id = ?')
  db.transaction(() => {
    for (const { id, clues } of changedPuzzles.values()) update.run(JSON.stringify(clues), id)
  })()
  console.log(`Updated ${changedPuzzles.size} puzzle(s).`)
}
