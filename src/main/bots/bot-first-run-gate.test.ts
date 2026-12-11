// A bot's first run ends when the owner's turn ends, or when its SOUL.md was set up outside the
// chat; when that end cannot be written, the rules must not come back (#52596).
import { describe, expect, it, vi } from 'vitest'
import type { AgentJournalTurnOpenerRows } from '../../shared/agent-session/journal/agent-session-journal-turn-opener'
import { botFirstRun } from './bot-first-run'

const RULES = '## First run'

/** A journal whose only turn was opened by the owner, so its end can end the first run. */
const ownerTurn: AgentJournalTurnOpenerRows = {
  items: [
    {
      itemId: 'u1',
      revision: 1,
      sequence: 1,
      observedAt: 1,
      body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'go' }] }
    },
    {
      itemId: 't1',
      revision: 1,
      sequence: 2,
      observedAt: 2,
      body: { kind: 'turn', turnId: 't1', state: 'completed', userItemId: 'u1' }
    }
  ],
  openerIds: new Map()
}

/** The same journal, but its turn came in through a connector, so its end cannot. */
const connectorTurn: AgentJournalTurnOpenerRows = {
  items: [
    {
      itemId: 'u1',
      revision: 1,
      sequence: 1,
      observedAt: 1,
      body: {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'text', text: 'go' }],
        origin: 'connector'
      }
    },
    {
      itemId: 't1',
      revision: 1,
      sequence: 2,
      observedAt: 2,
      body: { kind: 'turn', turnId: 't1', state: 'completed', userItemId: 'u1' }
    }
  ],
  openerIds: new Map()
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const gate = (deps: Partial<Parameters<typeof botFirstRun>[0]> = {}) =>
  botFirstRun({
    botById: () => ({}),
    rules: RULES,
    inFirstRun: () => true,
    endFirstRun: async () => {},
    ...deps
  })

describe("a bot's first run gate", () => {
  it('gives the rules while the store says the bot is in first run', () => {
    expect(gate().rules('bot-1', 'chat')).toBe(RULES)
  })

  it('keeps the rules off when the end could not be written', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const writes: string[] = []
    const first = gate({
      endFirstRun: async (botId) => {
        writes.push(botId)
        throw new Error('the store is down')
      }
    })
    first.turnReplied('bot-1', 'chat', 't1', async () => ownerTurn)
    await settle()
    expect(warning).toHaveBeenCalledTimes(1)
    expect(writes).toEqual(['bot-1'])
    expect(first.rules('bot-1', 'chat')).toBeNull()
    warning.mockRestore()
  })

  it('does not end first run when a different session ends', () => {
    const writes: string[] = []
    const first = gate({
      inFirstRun: (_botId, sessionId) => sessionId === 'chat',
      endFirstRun: async (botId) => {
        writes.push(botId)
      }
    })
    first.turnReplied('bot-1', 'thread', 't1', async () => ownerTurn)
    expect(first.rules('bot-1', 'chat')).toBe(RULES)
    expect(writes).toEqual([])
  })

  it('does not end first run when a connector opened the turn', () => {
    const writes: string[] = []
    const first = gate({
      endFirstRun: async (botId) => {
        writes.push(botId)
      }
    })
    first.turnReplied('bot-1', 'chat', 't1', async () => connectorTurn)
    expect(first.rules('bot-1', 'chat')).toBe(RULES)
    expect(writes).toEqual([])
  })

  it('writes the end once when the store takes it', async () => {
    let firstRun = true
    const writes: string[] = []
    const first = gate({
      inFirstRun: () => firstRun,
      endFirstRun: async (botId) => {
        writes.push(botId)
        firstRun = false
      }
    })
    first.turnReplied('bot-1', 'chat', 't1', async () => ownerTurn)
    await settle()
    expect(first.rules('bot-1', 'chat')).toBeNull()
    expect(writes).toEqual(['bot-1'])
  })

  it('waits for the durable note before a later turn proceeds', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const notes = new Set<string>()
    let releaseNote: (() => void) | undefined
    const first = gate({
      endFirstRun: async () => {
        throw new Error('the store is down')
      },
      endNote: {
        read: async (botId) => (notes.has(botId) ? botId : null),
        leave: async (botId) => {
          await new Promise<void>((resolve) => {
            releaseNote = resolve
          })
          notes.add(botId)
        }
      }
    })
    first.turnReplied('bot-1', 'chat', 't1', async () => ownerTurn)
    await settle()
    expect(first.rules('bot-1', 'chat')).toBeNull()
    let recalled = false
    const recalling = first.recall?.('bot-1', 'chat').then(() => {
      recalled = true
    })
    await Promise.resolve()
    expect(recalled).toBe(false)
    releaseNote?.()
    await recalling
    expect(recalled).toBe(true)
    expect([...notes]).toEqual(['bot-1'])
    warning.mockRestore()
  })

  it('recalls an end a restart lost from the bot home, and writes it again', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const notes = new Set<string>()
    const endNote = {
      read: async (botId: string) => (notes.has(botId) ? botId : null),
      leave: async (botId: string) => {
        notes.add(botId)
      }
    }
    const before = gate({
      endFirstRun: async () => {
        throw new Error('the store is down')
      },
      endNote
    })
    before.turnReplied('bot-1', 'chat', 't1', async () => ownerTurn)
    await settle()
    expect([...notes]).toEqual(['bot-1'])
    expect(warning).toHaveBeenCalledTimes(1)
    // The restart: the store still says first run, but the home's note ends it before the rules.
    const writes: string[] = []
    let firstRun = true
    const after = gate({
      inFirstRun: () => firstRun,
      endFirstRun: async (botId) => {
        writes.push(botId)
        firstRun = false
      },
      endNote
    })
    await after.recall?.('bot-1', 'chat')
    expect(after.rules('bot-1', 'chat')).toBeNull()
    expect(writes).toEqual(['bot-1'])
    warning.mockRestore()
  })

  it('ignores a note that names another bot', async () => {
    const first = gate({
      endFirstRun: async () => {},
      endNote: {
        read: async () => 'bot-2',
        leave: async () => {}
      }
    })
    await first.recall?.('bot-1', 'chat')
    expect(first.rules('bot-1', 'chat')).toBe(RULES)
  })

  it('leaves the note again on a later turn when that write failed too', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const notes = new Set<string>()
    let noteWrites = 0
    const first = gate({
      endFirstRun: async () => {
        throw new Error('the store is down')
      },
      endNote: {
        read: async (botId) => (notes.has(botId) ? botId : null),
        leave: async (botId) => {
          if (noteWrites++ > 0) {
            notes.add(botId)
            return
          }
          throw new Error('the disk is full')
        }
      }
    })
    first.turnReplied('bot-1', 'chat', 't1', async () => ownerTurn)
    await settle()
    expect(notes.size).toBe(0)
    expect(warning).toHaveBeenCalledTimes(2)
    // A later turn tries both writes again before it can use the rules.
    await first.recall?.('bot-1', 'chat')
    expect(first.rules('bot-1', 'chat')).toBeNull()
    expect([...notes]).toEqual(['bot-1'])
    expect(warning).toHaveBeenCalledTimes(3)
    warning.mockRestore()
  })
})
