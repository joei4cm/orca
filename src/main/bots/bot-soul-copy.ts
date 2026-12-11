// The agent's copy of a bot's SOUL.md and the file on disk: a fingerprint difference means the
// file changed since the agent last saw it, so the turn carries an update notice.
import type { BotFirstRun } from './bot-turn-context-types'
import { botSoulUpdateText, botTurnFingerprint as fingerprint } from './bot-turn-memory-update'

/** A host with no first run of its own. */
export const NO_BOT_FIRST_RUN: BotFirstRun = {
  rules: () => null,
  turnReplied: () => null
}

/** The notice for a SOUL.md the agent has not seen, with the fingerprint to record once it lands.
 *  A file that could not be read proves nothing, so no notice comes from it. */
export function soulTurnFor(
  entry: { soul: string | null },
  files: { soul: string | null; soulGone?: boolean },
  personTurn: boolean
): { text: string; fingerprint: string } | null {
  if (files.soul === null && !files.soulGone) {
    return null
  }
  const soul = fingerprint(files.soul)
  if (entry.soul !== null && soul === entry.soul) {
    return null
  }
  return { text: botSoulUpdateText(files.soul, personTurn), fingerprint: soul }
}
