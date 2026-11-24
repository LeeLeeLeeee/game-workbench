import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, Notification } from 'electron'
import { AGENT_IDS, AUTO_RUN_LIMIT, agentTargetKey, type AgentId, type AgentModelsView, type AgentRunView, type AgentSettingsView, type AgentStartResult, type AgentTarget, type AutoRun, type DecisionMark } from '../../shared/agents'
import type { TodoView } from '../../shared/todo'
import type { ActionResult } from '../../shared/types'
import { EVENTS } from '../../shared/ipc'
import { CHAR_NAME } from '../../shared/maker/spec'
import { animationRunLaunch } from '../assets/animation'
import { registerMake } from '../assets/transfer'
import { agentSettings, getGame, setAgentSettings } from '../config'
import type { MainContext } from '../context'
import { handle } from '../context'
import { attemptRunLaunch } from '../gym/experiments'
import { makeLaunch } from '../maker/commands'
import { createMakeStore, makeDir } from '../maker/store'
import { getMake } from '../maker/usecases'
import { assetOverview, todoList } from '../todo'
import { sendToTeam, teamRoster } from './teamHandoff'
import { cachedUsage, runAccountEnv, teamAccounts } from './accounts'
import { agentEnv, findAgent, toolEnv } from './executable'
import { agentScopeEnv, choiceText, claudeRuleProblem, claudeRunArgs, codexRunArgs, type AgentLaunch } from './launch'
import { listAgentModels, NO_MODEL_LISTS, readModelLists, refreshModelLists } from './models'
import { createAgentRunner, type AgentRunner } from './runner'

let runner: AgentRunner | null = null

/** For screens computed in main (the asset list): the running or last run of a target. */
export function agentRunOf(target: AgentTarget): AgentRunView | null {
  return runner?.get(agentTargetKey(target)) ?? null
}

/** The same folders, instruction and permissions as the copyable commands of that screen. */
function launchFor(target: AgentTarget, repo: string): AgentLaunch {
  const game = getGame(target.gameId).path
  if (target.kind === 'animation') return animationRunLaunch(game, target.asset, target.id, repo)
  if (target.kind === 'experiment') return attemptRunLaunch(game, repo, target.experiment, target.attempt)
  if (!CHAR_NAME.test(target.char)) throw new Error('에셋 이름이 올바르지 않습니다.')
  const charDir = join(makeDir(game), target.char)
  if (!existsSync(join(charDir, 'requests', 'manifest.json'))) throw new Error('아직 시작하지 않았습니다. ‘만들기 시작’을 누르세요.')
  return makeLaunch(repo, charDir)
}

/**
 * A make target's last saved decision, kept in the run that starts now (AgentRunView.decision); undefined for other
 * targets or an unreadable decisions.json (the screens compare times then).
 */
function lastDecision(target: AgentTarget): DecisionMark | null | undefined {
  if (target.kind !== 'make') return undefined
  try {
    const last = createMakeStore(getGame(target.gameId).path).readDecisions(target.char).decisions.at(-1)
    return last === undefined ? null : { id: last.id, at: last.at }
  } catch {
    return undefined
  }
}

/** Starts still finding the executable, by target key: 멈추기 cancels one, and a decision meanwhile waits for it. */
const starting = new Map<string, { cancelled: boolean }>()
const STOPPED_BEFORE_START = '실행하기 전에 멈췄습니다.'

/**
 * Starts the agent on a target with the user's settings; the IPC handler and, later, main-side flows (e.g. continuing
 * after a confirm) use this. Refusals come back as one Korean sentence. `wanted` is asked again once the executable
 * is found (automatic continuation turned off meanwhile).
 */
export async function startAgent(target: AgentTarget, agent: AgentId, wanted: () => boolean = () => true): Promise<AgentStartResult> {
  if (runner === null) return { ok: false, message: '에이전트 실행기가 준비되지 않았습니다.' }
  if (!AGENT_IDS.includes(agent)) return { ok: false, message: '모르는 에이전트입니다.' }
  const key = agentTargetKey(target)
  if (starting.has(key)) return { ok: false, message: '이미 실행을 준비하고 있습니다.' }
  let launch: AgentLaunch
  try {
    launch = launchFor(target, dirname(app.getAppPath()))
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
  const ruleProblem = agent === 'claude' ? claudeRuleProblem(launch) : null
  if (ruleProblem !== null) return { ok: false, message: ruleProblem }
  const start = { cancelled: false }
  starting.set(key, start)
  // Like the 대기 line, being started changes no file: the screens ask again (삭제 is off meanwhile).
  notifyQueue(target)
  try {
    const settings = agentSettings()
    const found = await findAgent(agent, agent === 'claude' ? settings.claudePath : settings.codexPath)
    if (found.path === null) return { ok: false, message: found.problem ?? '실행 파일을 찾지 못했습니다.' }
    const env = await runAccountEnv(agent, settings, await agentEnv(found.path))
    if (start.cancelled) return { ok: false, message: STOPPED_BEFORE_START }
    if (!wanted()) return { ok: false, message: '자동 실행이 꺼져 실행하지 않았습니다.' }
    const args = agent === 'claude' ? claudeRunArgs(launch) : codexRunArgs(launch)
    return runner.start({ target, agent, executable: found.path, args, cwd: launch.cwd, env: { ...env, ...agentScopeEnv(launch) }, choice: choiceText(agent), decision: lastDecision(target) })
  } finally {
    starting.delete(key)
    notifyQueue(target)
  }
}

/** Targets decided on while their agent was still running; continued when that run ends, if still the agent's turn. */
const continueAfterRun = new Set<string>()

/**
 * An automatic start (확정하면 자동으로 이어서 실행) that failed before a process existed is kept as a failed run, so
 * 할 일 and the asset say why it stopped instead of an older run's result. It is not tried again: 실행 is the user's.
 * A start stopped with 멈추기, or not made because automatic runs were turned off meanwhile, is no failure.
 */
function keepAutoFailure(target: AgentTarget, agent: AgentId, started: AgentStartResult): void {
  if (started.ok || started.message === STOPPED_BEFORE_START || !agentSettings().autoContinue) return
  // A decision saved while it was starting would otherwise start it again when this record arrives (runEnded).
  continueAfterRun.delete(agentTargetKey(target))
  runner?.recordFailure(target, agent, `에이전트를 시작하지 못했습니다: ${started.message}`, lastDecision(target))
}

/** Automatic starts over AUTO_RUN_LIMIT, oldest first: 대기 until a run ends. */
const queue: AgentTarget[] = []
let notifyQueue: (target: AgentTarget) => void = () => undefined

const busy = (): number => (runner?.running().length ?? 0) + starting.size

/** Place in the 대기 line (0 = next), or null when the target is not waiting for a free agent. */
export function queuedOf(target: AgentTarget): number | null {
  const key = agentTargetKey(target)
  const at = queue.findIndex((t) => agentTargetKey(t) === key)
  return at < 0 ? null : at
}

/** Being started (finding the executable) or waiting in the 대기 line: no process yet, but one is coming. */
export function agentWaiting(target: AgentTarget): 'starting' | 'queued' | null {
  if (starting.has(agentTargetKey(target))) return 'starting'
  return queuedOf(target) === null ? null : 'queued'
}

/**
 * Still something for an agent: a saved make request not started yet or a decision not handled (others: their run
 * decides). A game removed meanwhile, or a make that cannot be read, wants nothing; it never stops the line.
 */
function agentWanted(target: AgentTarget): boolean {
  if (target.kind !== 'make') return true
  try {
    const view = getMake(createMakeStore(getGame(target.gameId).path), target.char, new Date().toISOString())
    return view !== null && view.job.sent && !view.stale && (!view.job.started || view.job.steps.some((s) => s.waiting !== null))
  } catch {
    return false
  }
}

/** Drops the whole line (자동 이어서 실행 turned off), telling the screens. */
function dropQueue(): void {
  for (const dropped of queue.splice(0)) notifyQueue(dropped)
}

/**
 * Starts the waiting targets, oldest first, while fewer than AUTO_RUN_LIMIT agents run; with 자동 이어서 실행 off the
 * line is dropped. A start that fails before a process exists frees its place for the next one.
 */
function drainQueue(): void {
  while (queue.length > 0 && busy() < AUTO_RUN_LIMIT) {
    const next = queue.shift()!
    notifyQueue(next)
    const settings = agentSettings()
    if (!settings.autoContinue) {
      dropQueue()
      return
    }
    if (!agentWanted(next)) continue
    void startAgent(next, settings.defaultAgent, () => agentSettings().autoContinue).then((started) => {
      keepAutoFailure(next, settings.defaultAgent, started)
      if (!started.ok) drainQueue()
    })
  }
}

/** A make job with a decision its agent has not handled yet. Animation and experiment decisions make a new target. */
function stillAgentTurn(target: AgentTarget): boolean {
  if (target.kind !== 'make') return false
  try {
    const view = getMake(createMakeStore(getGame(target.gameId).path), target.char, new Date().toISOString())
    return view !== null && view.job.steps.some((s) => s.waiting !== null)
  } catch {
    return false
  }
}

/**
 * 확정하면 자동으로 이어서 실행: after a decision (or a saved request) that is the agent's turn, start the default agent.
 * A run already going keeps the target; it is started again when that run ends without having handled the decision.
 */
export async function continueAgent(target: AgentTarget): Promise<AutoRun> {
  const settings = agentSettings()
  if (!settings.autoContinue) return { state: 'off' }
  const key = agentTargetKey(target)
  if (runner?.get(key)?.state === 'running' || starting.has(key)) {
    continueAfterRun.add(key)
    return { state: 'pending' }
  }
  const waiting = queuedOf(target)
  if (waiting !== null) return { state: 'queued', ahead: waiting }
  // Older waits go first: a new request never overtakes the line.
  drainQueue()
  if (busy() >= AUTO_RUN_LIMIT || queue.length > 0) {
    queue.push(target)
    notifyQueue(target)
    return { state: 'queued', ahead: queue.length - 1 }
  }
  const started = await startAgent(target, settings.defaultAgent, () => agentSettings().autoContinue)
  if (started.ok) return { state: 'started' }
  // Nothing runs to continue after: a decision queued meanwhile is left to the user, like this one.
  continueAfterRun.delete(key)
  keepAutoFailure(target, settings.defaultAgent, started)
  return agentSettings().autoContinue ? { state: 'failed', message: started.message } : { state: 'off' }
}

/**
 * 확정하고 게임에 넣기: the last confirm needs no agent session. The repository's own `status.py prepare` records it
 * (as an agent would), then the asset is registered like 게임에 넣기.
 */
export async function finishMake(gameId: string, char: string): Promise<ActionResult> {
  const game = getGame(gameId).path
  const repo = dirname(app.getAppPath())
  const env = await toolEnv()
  const prepared = await new Promise<{ failed: Error | null; stdout: string; stderr: string }>((resolve) => {
    execFile('python3', [join(repo, 'tools', 'make', 'status.py'), 'prepare', join(makeDir(game), char)], { cwd: repo, env, timeout: 60_000 },
      (error, stdout, stderr) => resolve({ failed: error, stdout: String(stdout), stderr: String(stderr) }))
  })
  // A prepare that did not finish has not recorded the confirm: what is on disk may be an older result.
  if (prepared.failed) {
    const detail = prepared.stderr.trim().split('\n').at(-1) || prepared.failed.message
    return { ok: false, message: `제작 기록을 정리하지 못해 게임에 넣지 않았습니다: ${detail}` }
  }
  const registered = registerMake(game, char)
  if (registered.ok) return registered
  let stop = ''
  try { stop = String((JSON.parse(prepared.stdout) as { stop?: unknown }).stop ?? '') } catch { stop = prepared.stderr.trim().split('\n').at(-1) ?? '' }
  return { ok: false, message: stop && !stop.includes('모두') ? `${registered.message} (${stop})` : registered.message }
}

/** 할 일 of one game, as its tab lists it. */
function todoOf(gameId: string): TodoView {
  return todoList(gameId, getGame(gameId).path, dirname(app.getAppPath()), agentRunOf, undefined, agentSettings().autoContinue, queuedOf)
}

/** The 할 일 badge's number (내가 확인할 것) for one game: the game list shows the same count. */
export function reviewCount(gameId: string): number {
  return todoOf(gameId).items.filter((item) => item.group === 'review').length
}

/** One OS notification per run that ended with something to decide, while no app window has focus (last run per target). */
const notified = new Map<string, string>()
function notifyDecision(run: AgentRunView): void {
  if (!agentSettings().notify || notified.get(run.key) === run.id || !Notification.isSupported()) return
  if (BrowserWindow.getAllWindows().some((window) => window.isFocused())) return
  notified.set(run.key, run.id)
  let item
  try {
    item = todoList(run.target.gameId, getGame(run.target.gameId).path, dirname(app.getAppPath()), agentRunOf, undefined, agentSettings().autoContinue, queuedOf).items.find((i) => i.key === run.key)
  } catch {
    return
  }
  if (item?.group !== 'review') return
  new Notification({ title: 'Workbench · 내가 확인할 것', body: `${item.title} · ${item.task}` }).show()
}

/** A run ended: continue a decision made meanwhile (not after 멈추기), and tell the user when it is their turn. */
function runEnded(run: AgentRunView): void {
  if (run.state === 'running') return
  const settings = agentSettings()
  if (continueAfterRun.delete(run.key) && run.state !== 'stopped' && settings.autoContinue && stillAgentTurn(run.target)) {
    void startAgent(run.target, settings.defaultAgent, () => agentSettings().autoContinue).then((started) => keepAutoFailure(run.target, settings.defaultAgent, started))
  }
  drainQueue()
  notifyDecision(run)
}

async function settingsView(): Promise<AgentSettingsView> {
  const settings = agentSettings()
  const [claude, codex, accounts] = await Promise.all([findAgent('claude', settings.claudePath), findAgent('codex', settings.codexPath), teamAccounts()])
  return { settings, accounts: accounts.map(({ name, kind, standard, inherited }) => ({ name, kind, standard, inherited })), found: { claude, codex } }
}

const modelListsFile = (): string => join(app.getPath('userData'), 'agent-models.json')
/** One 최신화 at a time: pressing it again (or a first look meanwhile) waits for the one running. */
let refreshingModels: Promise<AgentModelsView> | null = null

function refreshModels(): Promise<AgentModelsView> {
  refreshingModels ??= refreshModelLists(modelListsFile(), async (agent) => {
    const settings = agentSettings()
    return listAgentModels(agent, await findAgent(agent, agent === 'claude' ? settings.claudePath : settings.codexPath))
  }).finally(() => { refreshingModels = null })
  return refreshingModels
}

/** agentRunStart / Stop / Get / Log, getAgentSettings, saveAgentSettings, agentModels(Refresh); stops every agent before the app quits. */
export function registerAgentIpc(ctx: MainContext): void {
  const active = createAgentRunner({ dir: join(app.getPath('userData'), 'agent-runs'), onUpdate: (run) => { ctx.emit(EVENTS.agentRun, run); runEnded(run) } })
  runner = active
  // Joining or leaving the 대기 line changes no file: 할 일 and 에셋 read it again.
  notifyQueue = (target) => ctx.emit(EVENTS.changed, { gameId: target.gameId, scope: 'maker' })

  // 실행 by hand leaves the 대기 line: the run starts now.
  handle('agentRunStart', (target, agent) => {
    const waiting = queuedOf(target)
    if (waiting !== null) queue.splice(waiting, 1)
    return startAgent(target, agent)
  })
  handle('agentRunStop', (target): ActionResult | Promise<ActionResult> => {
    const key = agentTargetKey(target)
    continueAfterRun.delete(key)
    const waiting = queuedOf(target)
    if (waiting !== null) {
      queue.splice(waiting, 1)
      notifyQueue(target)
      return { ok: true }
    }
    const pending = starting.get(key)
    if (!pending) return active.stop(key)
    pending.cancelled = true
    return { ok: true }
  })
  handle('agentRunGet', (target) => active.get(agentTargetKey(target)))
  handle('agentRunLog', (target) => active.log(agentTargetKey(target)))
  handle('agentWaiting', (target) => agentWaiting(target))
  handle('todoList', (gameId) => todoOf(gameId))
  handle('assetOverview', (gameId) => assetOverview(gameId, getGame(gameId).path, agentRunOf, undefined, agentSettings().autoContinue, queuedOf))
  handle('getTeamRoster', () => teamRoster(dirname(app.getAppPath())))
  handle('sendToTeam', (team, member, prompt) => sendToTeam(dirname(app.getAppPath()), team, member, prompt))
  handle('getAgentUsage', () => cachedUsage())
  handle('getAgentSettings', settingsView)
  handle('saveAgentSettings', (settings) => {
    setAgentSettings(settings)
    // Waits for an automatic run mean nothing once it is off: 할 일 and 에셋 show them as not run yet.
    if (!settings.autoContinue) dropQueue()
    return settingsView()
  })
  handle('agentModels', () => readModelLists(modelListsFile()) ?? NO_MODEL_LISTS)
  handle('agentModelsRefresh', refreshModels)

  // Quitting waits for every agent's process group to stop (SIGTERM, then SIGKILL after 5 s), then quits again.
  let quitting = false
  app.on('before-quit', (event) => {
    if (quitting || active.running().length === 0) return
    event.preventDefault()
    quitting = true
    void active.stopAll('앱을 종료하며 멈췄습니다.').finally(() => app.quit())
  })
  process.on('exit', () => active.killAll())
}
