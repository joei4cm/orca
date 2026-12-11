// A new bot's first run: its rules ride every turn of its Chat until a turn its owner opened there
// ends, or its SOUL.md was set up outside the chat. Both the store and the bot-home note race: once
// either acknowledges the end, it survives a restart; a kill before any acknowledgement loses it
// like any unacknowledged write (the same contract bot.json's avatar revision follows).
import type { Bot } from '../../shared/bot-types'
import { botHomeFolder, localBotHomeFilesystem } from './bot-home'
import { BOT_FIRST_RUN_RULES } from './bot-preamble'
import { leaveBotFirstRunEndNote, readBotFirstRunEndNote } from './bot-first-run-end-note'
import type { BotFirstRun } from './bot-turn-context-types'
import { ownerOpened } from './bot-turn-rows'

export function botFirstRun(deps: {
  /** The host's bots, for the opener check (`shares`). */
  botById: (botId: string) => Pick<Bot, 'shares'> | undefined
  rules: string
  /** Whether the store still says the bot is in first run in that session. */
  inFirstRun: (botId: string, sessionId: string) => boolean
  /** Ends the first run in the store; rejects when the write could not be made. */
  endFirstRun: (botId: string) => Promise<void>
  /** The bot home's note of a first run end, read back after a restart. */
  endNote?: {
    /** The bot the home's note names, or null when it carries none it names. */
    read: (botId: string) => Promise<string | null>
    /** Leaves the note; rejects when the write could not be made. */
    leave: (botId: string) => Promise<void>
  }
}): BotFirstRun {
  const ended = new Set<string>()
  const pending = new Map<string, Promise<void>>()
  const { endNote } = deps
  const write = (botId: string, sessionId: string): Promise<void> => {
    if (!deps.inFirstRun(botId, sessionId)) {
      return Promise.resolve()
    }
    ended.add(botId)
    const existing = pending.get(botId)
    if (existing) {
      return existing
    }
    const attempt = (async () => {
      const noteWrite = endNote
        ? endNote.leave(botId).then(
            () => true,
            (error: unknown) => {
              console.warn("[bots] leaving a bot's first-run end note failed", botId, error)
              return false
            }
          )
        : null
      let storeError: unknown
      const storeWrite = deps.endFirstRun(botId).then(
        () => true,
        (error: unknown) => {
          storeError = error
          console.warn("[bots] ending a bot's first run failed", botId, error)
          return false
        }
      )
      const [noteOk, storeOk] = await Promise.all([noteWrite, storeWrite])
      if (!noteOk && !storeOk) {
        throw storeError
      }
    })()
    pending.set(botId, attempt)
    void attempt
      .finally(() => {
        if (pending.get(botId) === attempt) {
          pending.delete(botId)
        }
      })
      .catch(() => {})
    return attempt
  }
  return {
    rules: (botId, sessionId) => {
      if (ended.has(botId)) {
        return null
      }
      return deps.inFirstRun(botId, sessionId) ? deps.rules : null
    },
    // Ended by the same turns that are sent the rules, less those whose opener isn't the owner.
    turnReplied: (botId, sessionId, turnId, readItems) => {
      const bot = deps.botById(botId)
      if (!bot || !deps.inFirstRun(botId, sessionId)) {
        return null
      }
      return readItems(null)
        .then((journal) =>
          ownerOpened(journal, turnId, bot) ? write(botId, sessionId) : undefined
        )
        .catch(() => {})
    },
    ...(endNote
      ? {
          recall: async (botId: string, sessionId: string) => {
            const noted = await endNote.read(botId)
            if (noted === botId) {
              ended.add(botId)
            }
            if (ended.has(botId)) {
              await write(botId, sessionId)
            }
          }
        }
      : {})
  }
}

/** First-run gate wired to the host's bot lookup and the bot home's note. */
export function createWiredBotFirstRunGate(deps: {
  botById: (botId: string) => Bot | undefined
  inFirstRun: (botId: string, sessionId: string) => boolean
  endFirstRun: (botId: string) => Promise<void>
}): BotFirstRun {
  return botFirstRun({
    botById: deps.botById,
    rules: BOT_FIRST_RUN_RULES,
    inFirstRun: deps.inFirstRun,
    endFirstRun: deps.endFirstRun,
    endNote: {
      read: (botId) => {
        const bot = deps.botById(botId)
        return bot
          ? readBotFirstRunEndNote(localBotHomeFilesystem, botHomeFolder(bot))
          : Promise.resolve(null)
      },
      leave: (botId) => {
        const bot = deps.botById(botId)
        return bot
          ? leaveBotFirstRunEndNote(localBotHomeFilesystem, botHomeFolder(bot), botId)
          : Promise.resolve()
      }
    }
  })
}
