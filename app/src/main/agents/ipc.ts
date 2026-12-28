import { dirname } from 'node:path'
import { app } from 'electron'
import type { WorkbenchApi } from '../../shared/contracts/api'
import { handle } from '../context'
import { cachedUsage } from './accounts'
import type { AgentOrchestrator } from './orchestrator'
import { sendToTeam, teamRoster } from './teamHandoff'

interface TodoReader {
  readTodo: WorkbenchApi['todoList']
  readOverview: WorkbenchApi['assetOverview']
}

export function registerAgentIpc(agents: AgentOrchestrator, reader?: TodoReader): void {
  const readTodo = reader?.readTodo ?? agents.todoOf
  const repo = dirname(app.getAppPath())
  handle('agentRunStart', (target, agent) => agents.start(target, agent))
  handle('agentRunEnqueue', (gameId, targets) => agents.enqueue(gameId, targets))
  handle('agentRunStop', (target) => agents.stop(target))
  handle('agentRunGet', (target) => agents.runOf(target))
  handle('agentRunLog', (target) => agents.logOf(target))
  handle('agentWaiting', (target) => agents.waiting(target))
  handle('todoList', readTodo)
  handle('attentionCount', async (gameId) => (await readTodo(gameId)).items.filter((item) => item.group === 'review').length)
  handle('assetOverview', reader?.readOverview ?? ((gameId) => agents.assetOverviewOf(gameId)))
  handle('getTeamRoster', () => teamRoster(repo))
  handle('sendToTeam', (team, member, prompt) => sendToTeam(repo, team, member, prompt))
  handle('getAgentUsage', () => cachedUsage())
  handle('getAgentSettings', () => agents.settingsView())
  handle('saveAgentSettings', (settings) => agents.saveSettings(settings))
  handle('agentModels', () => agents.models())
  handle('agentModelsRefresh', () => agents.refreshModels())
}
