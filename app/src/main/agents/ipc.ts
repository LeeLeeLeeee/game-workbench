import { dirname } from 'node:path'
import { app } from 'electron'
import { handle } from '../context'
import { cachedUsage } from './accounts'
import type { AgentOrchestrator } from './orchestrator'
import { sendToTeam, teamRoster } from './teamHandoff'

/**
 * agentRunStart / Stop / Get / Log, agentWaiting, 할 일 and 에셋 overview, team handoff, getAgentSettings,
 * saveAgentSettings, agentModels(Refresh); stops every agent before the app quits. The work is the orchestrator's.
 */
export function registerAgentIpc(agents: AgentOrchestrator): void {
  const repo = dirname(app.getAppPath())
  handle('agentRunStart', (target, agent) => agents.start(target, agent))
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

  // Quitting waits for every agent's process group to stop (SIGTERM, then SIGKILL after 5 s), then quits again.
  let quitting = false
  app.on('before-quit', (event) => {
    if (quitting || agents.running() === 0) return
    event.preventDefault()
    quitting = true
    void agents.shutdown().finally(() => app.quit())
  })
  process.on('exit', () => agents.killAll())
}
