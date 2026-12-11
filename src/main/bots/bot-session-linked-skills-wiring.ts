// Linked-project skills wiring for a bot session host: what projects a bot exposes and how to list them.
import type { Bot } from '../../shared/bot-types'
import type { Repo } from '../../shared/repository/repo-types'
import {
  getBotProjectDisabledSkills,
  mergeBotEffectiveSkillRepoIds,
  type BotProjectRuntimeEnvStore
} from './bot-project-runtime-env'
import {
  botLinkedSkillsFolder,
  linkedSkillListing,
  linkedSkillProjects
} from './bot-skill-projects'
import { linkedSkillsSection } from '../native-chat/native-chat-skill-roots'
import type { BotTurnLinkedSkills } from './bot-turn-linked-skills'

export function buildLinkedSkillsWiring(
  deps: {
    store: () => {
      getBots?: () => readonly Bot[]
      getRepos: () => readonly Repo[]
    } & BotProjectRuntimeEnvStore
  },
  botById: (botId: string) => Bot | undefined,
  launchScans: Map<string, { ids: readonly string[] | null; disabled?: ReadonlySet<string> }>,
  liveSkills: Set<string>
): BotTurnLinkedSkills {
  return {
    projects: (botId) => {
      const bot = botById(botId)
      const ids = bot ? mergeBotEffectiveSkillRepoIds(bot, deps.store()) : []
      return ids.length > 0 ? ids : null
    },
    launchScanned: (sessionId) => launchScans.get(sessionId)?.ids ?? null,
    disabledSkills: (id) => {
      const bot = botById(id)
      return bot ? getBotProjectDisabledSkills(bot, deps.store()) : undefined
    },
    launchDisabledSkills: (sessionId) => launchScans.get(sessionId)?.disabled,
    listed: async (botId, projects, sessionId) => {
      const store = deps.store()
      const repos = store.getRepos()
      const bot = botById(botId)
      const disabled = bot ? getBotProjectDisabledSkills(bot, store) : undefined
      if (!liveSkills.has(sessionId)) {
        const linked = await linkedSkillListing(projects, repos, disabled)
        return linkedSkillsSection(linked, linked)
      }
      const linked = await linkedSkillProjects(
        { skillProjects: [...projects] },
        repos,
        botLinkedSkillsFolder(botId),
        disabled
      )
      return linkedSkillsSection(linked.projects, [], true)
    }
  }
}
