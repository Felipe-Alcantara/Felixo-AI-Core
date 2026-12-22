/** O registro do que vai ser digitado no terminal, a partir do que quem chama o `sendText` informou. */
import { promptInsertionSourceForContextKind, type ContextFileKind } from '../services/context-file-delivery'
import { createPromptInsertion, isPromptInsertion, promptRequestsSubmission, type PromptInsertion } from '../../shared/types/prompt-insertion'
import type { SendTextInput } from './terminal-session-api'

function insertionFromSendInput(input: SendTextInput | undefined): PromptInsertion | undefined {
  if (!input) return undefined
  if (isPromptInsertion(input)) return input
  return input.insertion ?? input.promptInsertion ?? input.metadata
}

export function kindFromSendInput(input: SendTextInput | undefined): ContextFileKind | undefined {
  return input && !isPromptInsertion(input) ? input.kind : undefined
}

/**
 * Aligns an explicit record with the bytes that are actually about to be
 * delivered. This prevents a stale edited body from being reported when an
 * adapter reuses an insertion record with a newer catalog definition.
 */
export function normalizeInsertionForDelivery(
  text: string,
  input: SendTextInput | undefined,
  kind?: ContextFileKind,
): PromptInsertion {
  const explicit = insertionFromSendInput(input)
  const source = explicit?.source ?? promptInsertionSourceForContextKind(kind ?? 'manual-prompt')
  return createPromptInsertion({
    ...(explicit ?? {}),
    source,
    content: text,
    autoSubmit: promptRequestsSubmission(text),
    ...(explicit?.combinedNames ? { combinedNames: explicit.combinedNames } : {}),
  })
}
