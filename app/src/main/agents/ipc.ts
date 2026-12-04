import { dirname } from 'node:path'
import { app } from 'electron'
import { handle } from '../context'
import { cachedUsage } from './accounts'
import type { AgentOrchestrator } from './orchestrator'
import { sendToTeam, teamRoster } from './teamHandoff'

/**
 * agentRunStart / Stop / Get / Log, agentWaiting, 할 일 and 에셋 overview, team handoff, getAgentSettings,
 * saveAgentSettings, agentModels(Refresh). The work is the orchestrator's.
 */
export function registerAgentIpc(agents: AgentOrchestrator): void {
  const repo = dirname(app.getAppPath())
  handle('agentRunStart', (target, agent) => agents.start(target, agent))
  handle('agentRunEnqueue', (gameId, targets) => agents.enqueueAnimations(gameId, targets))
  handle('agentRunStop', (target) => agents.stop(target))
  handle('agentRunGet', (target) => agents.runOf(target))
  handle('agentRunLog', (target) => agents.logOf(target))
  handle('agentWaiting', (target) => agents.waiting(target))
  handle('todoList', (gameId) => agents.todoOf(gameId))
  handle('assetOverview', (gameId) => agents.assetOverviewOf(gameId))
  handle('getTeamRoster', () => teamRoster(repo))
  handle('sendToTeam', (team, member, prompt) => sendToTeam(repo, team, member, prompt))
  handle('getAgentUsage', () => cachedUsage())
  handle('getAgentSettings', () => agents.settingsView())
  handle('saveAgentSettings', (settings) => agents.saveSettings(settings))
  handle('agentModels', () => agents.models())
  handle('agentModelsRefresh', () => agents.refreshModels())
}
