import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LuEye, LuEyeOff } from 'react-icons/lu'
import {
  ClueExplanationDisplay,
  ClueSegmentationView,
  type ClueToken,
} from '../components/ClueExplanationDisplay'
import {
  chowExample,
  opalExample,
  basmatiExample,
  pitExample,
  irisExample,
  roeExample,
  twistExample,
  prowlerExample,
  type CrypticExample,
} from '../data/crypticExamples'

interface WorkedExample {
  example: CrypticExample
  title: string
  device: string
  intro: string
  lookFor: string
}

const WORKED_EXAMPLES: WorkedExample[] = [
  {
    example: chowExample,
    title: 'Two definitions',
    device: 'Double definition',
    intro:
      'The simplest kind of clue has no wordplay at all: just two plain definitions of the same word, one after the other.',
    lookFor:
      'Short clues of two or three words that read like a list rather than a sentence. If the pair seems unrelated ("dog" and "food"), look for a word that means both.',
  },
  {
    example: opalExample,
    title: 'The hidden word',
    device: 'Hidden',
    intro:
      'Sometimes the answer is sitting in the clue in plain sight, spread across the end of one word and the start of the next. An indicator tells you to dig it out.',
    lookFor:
      'Phrases like hidden in, part of, some, held by or within. Read the letters of the words around the indicator as one continuous string.',
  },
  {
    example: basmatiExample,
    title: 'The anagram',
    device: 'Anagram',
    intro:
      'The most common trick. The clue hands you the exact letters, and an indicator tells you to shuffle them.',
    lookFor:
      'A word that suggests disorder or movement (about, bats, broken, awkwardly) beside a run of words whose letters add up to the length of the answer.',
  },
  {
    example: pitExample,
    title: 'The reversal',
    device: 'Synonym + reversal',
    intro:
      'Here a word is swapped for a synonym first, and then read backwards. Note that the order of the steps matters: you reverse the answer-sized piece, not the clue word.',
    lookFor:
      'Direction words: up (in a down clue), back, returned, over, rising. "End" becomes TIP, and "up" flips it into PIT.',
  },
  {
    example: irisExample,
    title: 'The deletion',
    device: 'Synonym + deletion',
    intro:
      'Start from a longer word and chop a piece off. The clue gives you the long word as a synonym, and the indicator tells you what to remove.',
    lookFor:
      'Words about cutting or losing: cut, without, missing, dropping, heartless. Count the letters: IRISH has five and the answer has four, so one is going.',
  },
  {
    example: roeExample,
    title: 'The homophone',
    device: 'Synonym + homophone',
    intro:
      'The answer sounds like another word. You work out the sound-alike from a synonym, then say it aloud to hear the answer.',
    lookFor:
      'Words about speaking or hearing: say, we hear, announced, broadcast, aloud. "Line" is ROW, and ROW said aloud is ROE.',
  },
  {
    example: twistExample,
    title: 'The container',
    device: 'Container',
    intro:
      'One piece goes inside another. The clue gives you each piece as a synonym or abbreviation, and the indicator tells you which wraps around which.',
    lookFor:
      'Verbs of holding, eating, wearing or blocking (strangles, clothes, embraces, swallows). "Idiot strangles soprano" means TWIT wraps around S.',
  },
  {
    example: prowlerExample,
    title: 'Putting it all together',
    device: 'Nested containers',
    intro:
      'Real clues usually stack several devices. Each step produces letters that feed the next, so you can solve them from the inside out.',
    lookFor:
      'W goes inside ROLE to give ROWLE, and then PR goes around ROWLE to give PROWLER. Two abbreviations, two containers, two indicators, one answer.',
  },
]

interface DeviceRow {
  device: string
  what: string
  indicators: string
  example: string
}

const DEVICES: DeviceRow[] = [
  {
    device: 'Anagram',
    what: 'Rearrange the letters of the fodder.',
    indicators: 'about, bats, awkwardly, funnily, broken, new',
    example: '"I am bats about" gives BASMATI',
  },
  {
    device: 'Hidden word',
    what: 'The answer is inside a run of letters from the clue.',
    indicators: 'in, part of, some, stripped, held by',
    example: '"hidden in sago palm" gives OPAL',
  },
  {
    device: 'Container',
    what: 'Put one piece inside another.',
    indicators: 'strangles, clothes, blocks, in, about',
    example: 'TWIT around S gives TWIST',
  },
  {
    device: 'Reversal',
    what: 'Read a piece backwards (or upwards in a down clue).',
    indicators: 'back, backing, up, fed up, returned',
    example: 'TIP, "up" gives PIT',
  },
  {
    device: 'Initials & finals',
    what: 'Take the first (or last) letters of some words.',
    indicators: 'initially, leading, first, finally, tips',
    example: '"Statement in court initially" gives SIC',
  },
  {
    device: 'Deletion',
    what: 'Remove a letter or a piece from something.',
    indicators: 'missing, without, loses, sacrifices, dropping',
    example: '"Cut" IRISH gives IRIS',
  },
  {
    device: 'Charade',
    what: 'Join pieces end to end, in order.',
    indicators: 'often none, or with, after, next to',
    example: 'NAME + PLATE gives NAMEPLATE',
  },
  {
    device: 'Homophone',
    what: 'Replace a word with one that sounds the same.',
    indicators: 'say, we hear, announced, broadcast, aloud',
    example: 'ROW "say" gives ROE',
  },
]

const OTHER_TYPES: { name: string; text: string; example: string }[] = [
  {
    name: 'Double definition',
    text: 'Two ordinary definitions of the same word, with no wordplay at all. The challenge is that they pull in different directions.',
    example: '"Dog food" is CHOW, shown above.',
  },
  {
    name: 'Cryptic definition',
    text: 'The whole clue is one sly, misleading description of the answer. There is no wordplay to decode, so you have to read it twice.',
    example: '"Snake seen in summer" is ADDER: a summer is one who adds.',
  },
  {
    name: '&lit (all-in-one)',
    text: 'The entire clue is both the definition and the wordplay. Rare, and usually the cleverest clue in the grid.',
    example: '"Act the same either way" is DEED: it means act, and it reads the same both ways.',
  },
]

function AnswerTiles({ answer }: { answer: string }) {
  return (
    <div className="flex gap-0.5 flex-wrap">
      {answer
        .replace(/[^A-Za-z]/g, '')
        .split('')
        .map((letter, i) => (
          <span
            key={i}
            className="w-7 h-7 flex items-center justify-center rounded bg-amber-500/20 border border-amber-500/50 text-amber-600 dark:text-amber-100 font-mono font-bold text-sm"
          >
            {letter.toUpperCase()}
          </span>
        ))}
    </div>
  )
}

function ExampleCard({ item, index }: { item: WorkedExample; index: number }) {
  const [open, setOpen] = useState(false)
  const { example } = item

  return (
    <section className="border border-border rounded-xl bg-surface overflow-hidden">
      <div className="p-5 space-y-3">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <h3 className="text-lg font-bold text-text">
            {index + 1}. {item.title}
          </h3>
          <span className="px-3 py-1 bg-secondary/10 text-secondary text-xs rounded-full">
            {item.device}
          </span>
        </div>
        <p className="text-text-secondary">{item.intro}</p>

        <div className="rounded-lg bg-bg border border-border px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary mb-1">
            Clue {example.clueNumber} · {example.source}
          </p>
          <p className="text-lg italic text-text">{example.clue}</p>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-primary bg-primary/10 rounded hover:bg-primary/20 transition-colors"
        >
          {open ? <LuEyeOff size={16} /> : <LuEye size={16} />}
          {open ? 'Hide the breakdown' : 'Show me how it works'}
        </button>
        {!open && (
          <p className="text-sm text-text-secondary">
            Have a go first: which words are the definition, and which are the wordplay?
          </p>
        )}
      </div>

      {open && (
        <div className="px-5 pb-5 space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Answer
            </span>
            <AnswerTiles answer={example.answer} />
          </div>
          <ClueExplanationDisplay explanation={example.explanation} revealAll />
          <div className="border-l-4 border-primary/50 pl-3">
            <p className="text-sm font-semibold text-text-secondary uppercase tracking-wide mb-1">
              What to look for
            </p>
            <p className="text-text">{item.lookFor}</p>
          </div>
        </div>
      )}
    </section>
  )
}

export function HowCrypticsWorkPage() {
  const segmentation: ClueToken[] =
    (basmatiExample.explanation.clue_segmentation as ClueToken[] | undefined) ?? []

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-8 pb-16 space-y-10">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold text-text">How Cryptic Crosswords Work</h1>
        <p className="text-lg text-text-secondary">
          A cryptic clue is a small puzzle with a built-in answer check. Once you see how the
          pieces fit, a clue that looked like nonsense reads like a sentence with a trick in it.
        </p>
        <p className="text-sm text-text-secondary border border-border rounded-lg px-3 py-2 bg-surface">
          Spoiler note: the worked examples below are real clues from our puzzles, and each one
          shows its source. Reading them will give away those answers.
        </p>
      </header>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-text">Every clue says the answer twice</h2>
        <p className="text-text">
          In a normal crossword, a clue gives you one route to the answer. A cryptic clue gives you
          two, and they have to agree:
        </p>
        <ul className="space-y-2 text-text list-disc pl-6">
          <li>
            <span className="font-semibold text-emerald-500">The definition</span> is a plain
            description of the answer, like in any crossword. It is always at the very start or the
            very end of the clue.
          </li>
          <li>
            <span className="font-semibold text-blue-500">The wordplay</span> is the rest of the
            clue. It builds the same answer letter by letter, using the fodder (the raw material)
            and <span className="font-semibold text-amber-500">indicators</span> (words that tell
            you what to do with it).
          </li>
          <li>
            Occasionally a small <span className="font-semibold">link word</span> such as "for" or
            "in" joins the two halves.
          </li>
        </ul>
        <p className="text-text">
          Here is a real clue, 9 across, with its words colour-coded. Hover over a word to see its
          role:
        </p>
        <div>
          <p className="text-lg italic text-text mb-2">{basmatiExample.clue}</p>
          <ClueSegmentationView segmentation={segmentation} />
        </div>
        <p className="text-text-secondary">
          "Variety of rice" is the definition. "I am bats" is the fodder, and "about" tells you to
          shuffle it. The shuffled letters make BASMATI, which is a variety of rice. Both halves
          agree, so you know you have it right.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-text">Eight clues, step by step</h2>
        <p className="text-text">
          Each of these is a real clue from our library, shown with the same step-by-step breakdown
          you get in the hints while you play. Each yellow tile is the part of the clue being used,
          the italic word is what happens to it, and the blue pill is what it turns into.
        </p>
        <div className="space-y-6">
          {WORKED_EXAMPLES.map((item, i) => (
            <ExampleCard key={item.example.id} item={item} index={i} />
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-text">The common devices</h2>
        <p className="text-text">
          There are only a handful of tricks, and indicator words repeat constantly. Learn to
          spot these and you are most of the way there. Every example below is a real clue from the
          worked examples above (or its puzzle).
        </p>
        <div className="border border-border rounded-xl overflow-hidden bg-surface">
          <div className="hidden sm:grid grid-cols-[9rem_1fr_1fr_1fr] gap-4 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-text-secondary border-b border-border">
            <span>Device</span>
            <span>What it does</span>
            <span>Typical indicators</span>
            <span>Example</span>
          </div>
          {DEVICES.map((row) => (
            <div
              key={row.device}
              className="grid grid-cols-1 sm:grid-cols-[9rem_1fr_1fr_1fr] gap-1 sm:gap-4 px-4 py-3 border-b border-border last:border-b-0 text-sm"
            >
              <span className="font-semibold text-text">{row.device}</span>
              <span className="text-text">{row.what}</span>
              <span className="text-amber-500 italic">{row.indicators}</span>
              <span className="text-text-secondary">{row.example}</span>
            </div>
          ))}
        </div>

        <h3 className="text-lg font-bold text-text pt-2">Clues without wordplay</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {OTHER_TYPES.map((t) => (
            <div key={t.name} className="border border-border rounded-lg p-4 bg-surface">
              <p className="font-semibold text-text mb-1">{t.name}</p>
              <p className="text-sm text-text-secondary">{t.text}</p>
              <p className="text-sm text-text mt-2 italic">{t.example}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-text">A routine for any clue</h2>
        <ol className="space-y-3 text-text list-decimal pl-6">
          <li>
            <span className="font-semibold">Find the definition.</span> Try the first few words and
            the last few. The answer has to fit the enumeration in brackets, e.g. (7).
          </li>
          <li>
            <span className="font-semibold">Hunt for an indicator.</span> Words that sound
            slightly out of place in the sentence are usually doing a job.
          </li>
          <li>
            <span className="font-semibold">Identify the fodder next to it.</span> Count its
            letters. If it matches the answer length, suspect an anagram.
          </li>
          <li>
            <span className="font-semibold">Check both halves agree.</span> If the wordplay builds
            the same word the definition describes, you are done.
          </li>
        </ol>
      </section>

      <div className="text-center pt-2">
        <Link
          to="/"
          className="inline-block px-6 py-3 bg-primary text-white font-medium rounded-lg no-underline hover:bg-primary-hover transition-colors"
        >
          Try a puzzle
        </Link>
      </div>
    </div>
  )
}
