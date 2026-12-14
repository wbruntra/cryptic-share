import { db } from '../kysely/db'
import { explainCrypticClue, type ClueLookup } from '../utils/openrouter'
import { assertValidExplanation } from '../utils/validateExplanation'
import { OPENROUTER_MODELS } from '../config'

export type FlatClueExplanation =
  | WordplayExplanation
  | DoubleDefinitionExplanation
  | AndLitExplanation
  | CrypticDefinitionExplanation
  | NoCleanParseExplanation

// Model/API response format (nested with clue_type + explanation)
export interface StoredClueExplanation {
  clue_type:
    | 'wordplay'
    | 'double_definition'
    | '&lit'
    | 'cryptic_definition'
    | 'no_clean_parse'
  explanation: FlatClueExplanation
}

export interface ClueToken {
  text: string
  role: 'definition' | 'wordplay' | 'indicator' | 'link'
}

export interface WordplayExplanation {
  clue_type: 'wordplay'
  clue_segmentation: ClueToken[]
  definition: string
  wordplay_steps: Array<{ tokens: string; operation: string; result: string; clue_after: string }>
  hint: {
    definition_location: 'start' | 'end'
    wordplay_types: string[]
  }
  full_explanation: string
}

export interface DoubleDefinitionExplanation {
  clue_type: 'double_definition'
  clue_segmentation: ClueToken[]
  definitions: Array<{
    definition: string
    sense: string
  }>
  hint: {
    definition_count: 2
  }
  full_explanation: string
}

export interface AndLitExplanation {
  clue_type: '&lit'
  definition_scope: 'entire_clue'
  clue_segmentation: ClueToken[]
  wordplay_steps: Array<{ tokens: string; operation: string; result: string; clue_after: string }>
  hint: {
    wordplay_types: string[]
  }
  full_explanation: string
}

export interface CrypticDefinitionExplanation {
  clue_type: 'cryptic_definition'
  definition_scope: 'entire_clue'
  clue_segmentation: ClueToken[]
  definition_paraphrase: string
  hint: {
    definition_scope: 'entire_clue'
  }
  full_explanation: string
}

export interface NoCleanParseExplanation {
  clue_type: 'no_clean_parse'
  intended_clue_type: 'wordplay' | 'double_definition' | '&lit' | 'cryptic_definition'
  clue_segmentation: ClueToken[]
  definition: string
  issue: string
  hint: {
    intended_clue_type: 'wordplay' | 'double_definition' | '&lit' | 'cryptic_definition'
  }
  full_explanation: string
}

// OLD FORMAT (for backward compatibility)
interface OldClueExplanation {
  definition?: string
  letter_breakdown?: Array<{ source: string; letters: string }>
  wordplay_steps?: Array<{ indicator: string; operation: string; result: string }>
  hint?: {
    definition_location?: 'start' | 'end'
    wordplay_types?: string[]
  }
  full_explanation?: string
}

const extractInnerExplanationForStorage = (
  data: StoredClueExplanation | FlatClueExplanation,
): FlatClueExplanation => {
  if ((data as any)?.explanation && (data as any)?.clue_type) {
    return (data as StoredClueExplanation).explanation
  }

  if ((data as any)?.clue_type) {
    return data as FlatClueExplanation
  }

  return {
    clue_type: 'wordplay',
    ...(data as any),
  } as FlatClueExplanation
}

const normalizeForClient = (data: any): FlatClueExplanation => {
  if (data?.explanation) {
    const inner = data.explanation
    if (inner?.clue_type) {
      return inner as FlatClueExplanation
    }

    if (data?.clue_type) {
      return {
        clue_type: data.clue_type,
        ...(inner ?? {}),
      } as FlatClueExplanation
    }
  }

  if (data?.clue_type) {
    return data as FlatClueExplanation
  }

  return {
    clue_type: 'wordplay',
    ...(data ?? {}),
  } as FlatClueExplanation
}

export class ExplanationService {
  /**
   * Get an existing explanation from the cache
   */
  static async getCachedExplanation(
    puzzleId: number,
    clueNumber: number,
    direction: string,
  ): Promise<FlatClueExplanation | null> {
    const row = await db
      .selectFrom('clue_explanations')
      .select('explanation_json')
      .where('puzzle_id', '=', puzzleId)
      .where('clue_number', '=', clueNumber)
      .where('direction', '=', direction)
      .executeTakeFirst()

    if (!row) {
      return null
    }

    const data = JSON.parse(row.explanation_json)

    return normalizeForClient(data)
  }

  /**
   * Save an explanation to the database
   * Validates the explanation before saving to ensure schema conformance
   */
  static async saveExplanation(
    puzzleId: number,
    clueNumber: number,
    direction: string,
    clueText: string,
    answer: string,
    explanation: StoredClueExplanation | FlatClueExplanation,
  ): Promise<void> {
    const explanationToStore = extractInnerExplanationForStorage(explanation)

    // Validate the explanation before saving
    assertValidExplanation(explanationToStore)

    await db
      .insertInto('clue_explanations')
      .values({
        puzzle_id: puzzleId,
        clue_number: clueNumber,
        direction: direction,
        clue_text: clueText,
        answer: answer,
        explanation_json: JSON.stringify(explanationToStore),
      })
      // Update the existing record on conflict
      .onConflict((oc) =>
        oc.columns(['puzzle_id', 'clue_number', 'direction']).doUpdateSet((eb) => ({
          clue_text: eb.ref('excluded.clue_text'),
          answer: eb.ref('excluded.answer'),
          explanation_json: eb.ref('excluded.explanation_json'),
        })),
      )
      .execute()
  }

  /**
   * Get or create an explanation for a clue.
   * Returns { explanation, cached: boolean }
   */
  static async getOrCreateExplanation(
    puzzleId: number,
    clueNumber: number,
    direction: string,
    clueText: string,
    answer: string,
    lookupClue?: ClueLookup,
  ): Promise<{ explanation: FlatClueExplanation; cached: boolean }> {
    // Check cache first
    const cached = await this.getCachedExplanation(puzzleId, clueNumber, direction)
    if (cached) {
      return { explanation: cached, cached: true }
    }

    // Generate new explanation via OpenRouter (Gemini Flash)
    const explanation = (await explainCrypticClue({
      clue: clueText,
      answer: answer,
      mode: 'full',
      model: OPENROUTER_MODELS['flash-latest'],
      timeoutMs: lookupClue ? 90_000 : undefined,
      lookupClue,
    })) as StoredClueExplanation

    // Save to cache
    await this.saveExplanation(puzzleId, clueNumber, direction, clueText, answer, explanation)

    return { explanation: normalizeForClient(explanation), cached: false }
  }
}
