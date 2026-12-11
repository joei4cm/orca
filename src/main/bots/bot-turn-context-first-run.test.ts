import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { createBotTurnContext } from './bot-turn-context'
import { HELD_BOT_RULES } from './bot-turn-rules.test-fixture'

it('keeps first run active when the owner edits SOUL.md outside the chat', async () => {
  const folder = '/bot'
  const fs = {
    readText: async (path: string) =>
      path === join(folder, 'SOUL.md') ? 'Owner custom instructions' : '',
    replaceText: async () => false,
    writeText: async () => true
  }
  let ended = false
  const context = createBotTurnContext(fs, {
    rules: () => (ended ? null : '## First run'),
    turnReplied: () => {
      ended = true
      return null
    }
  })
  context.launched(
    'chat',
    'bot',
    folder,
    { soul: 'Old instructions', memory: '' },
    true,
    HELD_BOT_RULES,
    false
  )
  const message: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'go' }]
  }
  const plan = await context.plan('chat', message)
  expect(plan?.text).toContain('## First run')
  expect(plan?.text).toContain("SOUL.md is your owner's")
  expect(plan?.text).toContain('Owner custom instructions')
  expect(ended).toBe(false)
})
