import type { ClueExplanation } from '../components/ClueExplanationDisplay'

/**
 * Worked examples for the "How Cryptics Work" page.
 *
 * Clue text, answer and explanation JSON are copied verbatim from the
 * clue_explanations table, so these are the exact explanations players see
 * in-game. They are drawn from several puzzles (see `source`) to cover a
 * variety of devices; these clues are intentionally spoiled on the explainer.
 */

export interface CrypticExample {
  id: string
  clueNumber: string
  clue: string
  answer: string
  /** Where the clue comes from, e.g. "Book 3, Puzzle 158" */
  source: string
  explanation: ClueExplanation
}

export const chowExample: CrypticExample = {
  id: 'chow',
  clueNumber: '23 down',
  clue: "Dog food (4)",
  answer: "CHOW",
  source: 'Book 3, Puzzle 123',
  explanation: {
    "clue_type": "double_definition",
    "definitions": [
      {
        "definition": "Dog",
        "sense": "a breed — the Chow (Chow Chow)"
      },
      {
        "definition": "Food",
        "sense": "informal term for food or a meal (chow)"
      }
    ],
    "hint": {
      "definition_count": 2
    },
    "full_explanation": "Simple double definition: one sense of CHOW is a dog breed (the Chow), the other is an informal word for food or a meal (chow). Both definitions directly and unambiguously yield the same four-letter answer."
  } as ClueExplanation,
}

export const opalExample: CrypticExample = {
  id: 'opal',
  clueNumber: '5 down',
  clue: "Stone hidden in sago palm (4)",
  answer: "OPAL",
  source: 'Book 3, Puzzle 202',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "Stone",
        "role": "definition"
      },
      {
        "text": "hidden",
        "role": "indicator"
      },
      {
        "text": "in",
        "role": "indicator"
      },
      {
        "text": "sago",
        "role": "wordplay"
      },
      {
        "text": "palm",
        "role": "wordplay"
      }
    ],
    "definition": "Stone",
    "wordplay_steps": [
      {
        "tokens": "hidden in sago palm",
        "operation": "hidden",
        "result": "OPAL",
        "clue_after": "Stone OPAL"
      }
    ],
    "hint": {
      "definition_location": "start",
      "wordplay_types": [
        "hidden"
      ]
    },
    "full_explanation": "Definition = \"Stone\". Indicator \"hidden in\" signals a hidden-word; the letters OPAL appear contiguously across \"sago palm\". Hence OPAL."
  } as ClueExplanation,
}

export const basmatiExample: CrypticExample = {
  id: 'basmati',
  clueNumber: '9 across',
  clue: "Variety of rice I am bats about (7)",
  answer: "BASMATI",
  source: 'Book 3, Puzzle 158',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "Variety",
        "role": "definition"
      },
      {
        "text": "of",
        "role": "definition"
      },
      {
        "text": "rice",
        "role": "definition"
      },
      {
        "text": "I",
        "role": "wordplay"
      },
      {
        "text": "am",
        "role": "wordplay"
      },
      {
        "text": "bats",
        "role": "wordplay"
      },
      {
        "text": "about",
        "role": "indicator"
      }
    ],
    "definition": "Variety of rice",
    "wordplay_steps": [
      {
        "tokens": "I am bats about",
        "operation": "anagram",
        "result": "BASMATI",
        "clue_after": "Variety of rice BASMATI"
      }
    ],
    "hint": {
      "definition_location": "start",
      "wordplay_types": [
        "anagram"
      ]
    },
    "full_explanation": "Definition at the start: \"Variety of rice\". Indicator \"about\" signals anagram of the fodder \"I AM BATS\", which anagrams to BASMATI."
  } as ClueExplanation,
}

export const pitExample: CrypticExample = {
  id: 'pit',
  clueNumber: '25 down',
  clue: "End up in mine (3)",
  answer: "PIT",
  source: 'Book 3, Puzzle 170',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "End",
        "role": "wordplay"
      },
      {
        "text": "up",
        "role": "indicator"
      },
      {
        "text": "in",
        "role": "link"
      },
      {
        "text": "mine",
        "role": "definition"
      }
    ],
    "definition": "mine",
    "wordplay_steps": [
      {
        "tokens": "End",
        "operation": "synonym",
        "result": "TIP",
        "clue_after": "TIP up in mine"
      },
      {
        "tokens": "TIP up",
        "operation": "reversal",
        "result": "PIT",
        "clue_after": "PIT in mine"
      }
    ],
    "hint": {
      "definition_location": "end",
      "wordplay_types": [
        "synonym",
        "reversal"
      ]
    },
    "full_explanation": "Take END -> TIP (synonym). 'Up' is the reversal indicator, giving PIT. Definition at the end: 'mine' = PIT."
  } as ClueExplanation,
}

export const irisExample: CrypticExample = {
  id: 'iris',
  clueNumber: '25 down',
  clue: "Cut Gaelic flower (4)",
  answer: "IRIS",
  source: 'Book 3, Puzzle 183',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "Cut",
        "role": "indicator"
      },
      {
        "text": "Gaelic",
        "role": "wordplay"
      },
      {
        "text": "flower",
        "role": "definition"
      }
    ],
    "definition": "flower",
    "wordplay_steps": [
      {
        "tokens": "Gaelic",
        "operation": "synonym",
        "result": "IRISH",
        "clue_after": "Cut IRISH flower"
      },
      {
        "tokens": "Cut IRISH",
        "operation": "delete",
        "result": "IRIS",
        "clue_after": "IRIS flower"
      }
    ],
    "hint": {
      "definition_location": "end",
      "wordplay_types": [
        "synonym",
        "delete"
      ]
    },
    "full_explanation": "‘Gaelic’ → IRISH (synonym). Indicator ‘Cut’ instructs removal of the final H from IRISH, giving IRIS, which matches the definition ‘flower’."
  } as ClueExplanation,
}

export const roeExample: CrypticExample = {
  id: 'roe',
  clueNumber: '15 down',
  clue: "Deer in line, say (3)",
  answer: "ROE",
  source: 'Book 3, Puzzle 171',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "Deer",
        "role": "definition"
      },
      {
        "text": "in",
        "role": "link"
      },
      {
        "text": "line",
        "role": "wordplay"
      },
      {
        "text": "say",
        "role": "indicator"
      }
    ],
    "definition": "Deer",
    "wordplay_steps": [
      {
        "tokens": "line",
        "operation": "synonym",
        "result": "ROW",
        "clue_after": "Deer in ROW say"
      },
      {
        "tokens": "ROW say",
        "operation": "homophone",
        "result": "ROE",
        "clue_after": "Deer in ROE"
      }
    ],
    "hint": {
      "definition_location": "start",
      "wordplay_types": [
        "synonym",
        "homophone"
      ]
    },
    "full_explanation": "Definition is 'Deer' = ROE. 'Line' → ROW. 'Say' flags a homophone: ROW (line) spoken → ROE, the deer."
  } as ClueExplanation,
}

export const twistExample: CrypticExample = {
  id: 'twist',
  clueNumber: '3 down',
  clue: "Idiot strangles soprano - it makes a story exciting (5)",
  answer: "TWIST",
  source: 'Book 3, Puzzle 158',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "Idiot",
        "role": "wordplay"
      },
      {
        "text": "strangles",
        "role": "indicator"
      },
      {
        "text": "soprano",
        "role": "wordplay"
      },
      {
        "text": "it",
        "role": "definition"
      },
      {
        "text": "makes",
        "role": "definition"
      },
      {
        "text": "a",
        "role": "definition"
      },
      {
        "text": "story",
        "role": "definition"
      },
      {
        "text": "exciting",
        "role": "definition"
      }
    ],
    "definition": "it makes a story exciting",
    "wordplay_steps": [
      {
        "tokens": "soprano",
        "operation": "abbreviate",
        "result": "S",
        "clue_after": "Idiot strangles S it makes a story exciting"
      },
      {
        "tokens": "Idiot",
        "operation": "synonym",
        "result": "TWIT",
        "clue_after": "TWIT strangles S it makes a story exciting"
      },
      {
        "tokens": "TWIT strangles S",
        "operation": "container",
        "result": "TWIST",
        "clue_after": "TWIST it makes a story exciting"
      }
    ],
    "hint": {
      "definition_location": "end",
      "wordplay_types": [
        "abbreviate",
        "synonym",
        "container"
      ]
    },
    "full_explanation": "Take IDIOT = TWIT and let it 'strangle' S (abbrev. soprano) by inserting S into TWIT to form TWIST, which matches the definition 'it makes a story exciting'."
  } as ClueExplanation,
}

export const prowlerExample: CrypticExample = {
  id: 'prowler',
  clueNumber: '13 across',
  clue: "Wife in part blocks publicity for thief possibly (7)",
  answer: "PROWLER",
  source: 'Book 3, Puzzle 158',
  explanation: {
    "clue_type": "wordplay",
    "clue_segmentation": [
      {
        "text": "Wife",
        "role": "wordplay"
      },
      {
        "text": "in",
        "role": "indicator"
      },
      {
        "text": "part",
        "role": "wordplay"
      },
      {
        "text": "blocks",
        "role": "indicator"
      },
      {
        "text": "publicity",
        "role": "wordplay"
      },
      {
        "text": "for",
        "role": "link"
      },
      {
        "text": "thief",
        "role": "definition"
      },
      {
        "text": "possibly",
        "role": "definition"
      }
    ],
    "definition": "thief possibly",
    "wordplay_steps": [
      {
        "tokens": "Wife",
        "operation": "abbreviate",
        "result": "W",
        "clue_after": "W in part blocks publicity for thief possibly"
      },
      {
        "tokens": "part",
        "operation": "synonym",
        "result": "ROLE",
        "clue_after": "W in ROLE blocks publicity for thief possibly"
      },
      {
        "tokens": "W in ROLE",
        "operation": "container",
        "result": "ROWLE",
        "clue_after": "ROWLE blocks publicity for thief possibly"
      },
      {
        "tokens": "publicity",
        "operation": "abbreviate",
        "result": "PR",
        "clue_after": "ROWLE blocks PR for thief possibly"
      },
      {
        "tokens": "ROWLE blocks PR",
        "operation": "container",
        "result": "PROWLER",
        "clue_after": "PROWLER for thief possibly"
      }
    ],
    "hint": {
      "definition_location": "end",
      "wordplay_types": [
        "abbreviate",
        "synonym",
        "container"
      ]
    },
    "full_explanation": "PUBLICITY = PR; part = ROLE; wife abbreviated to W and placed in ROLE gives ROWLE, then PR 'blocks' (surrounds) ROWLE to produce PROWLER. Definition at the end: 'thief possibly' (a prowler may be a thief)."
  } as ClueExplanation,
}
