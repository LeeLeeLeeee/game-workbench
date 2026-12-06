import { join } from 'node:path'
import { BrowserWindow, Notification } from 'electron'
import { AGENT_IDS, AUTO_RUN_LIMIT, agentPathOf, agentTargetKey, modelChoiceOf, type AgentEnqueueResult, type AgentId, type AgentLaunchResult, type AgentModelsView, type AgentRunLog, type AgentRunView, type AgentSettings, type AgentSettingsView, type AgentStartResult, type AgentTarget, type AutoRun, type DecisionMark, type QueuePosition } from '../../shared/agents'
import type { TodoView } from '../../shared/todo'
import type { ActionResult } from '../../shared/types'
import type { AssetOverview } from '../../shared/overview'
import { EVENTS } from '../../shared/ipc'
import { agentSettings, getGame, setAgentSettings } from '../config'
import type { MainContext } from '../context'
import { createTodo, type QueuedOf, type RunOf } from '../todo'
import { runAccountEnv, teamAccounts } from './accounts'
import { agentEnv, findAgent, findPosePython } from './executable'
import { agentScopeEnv, choiceText, type AgentLaunch } from './launch'
import { NO_MODEL_LISTS, readModelLists, refreshModelLists } from './models'
import { providerOf } from './providers'
import type { PreparedRun } from './providers/types'
import { runId, type RunSpec, createAgentRunner } from './runner'
import { withAdapter, type QueuedMakeDecision, type TargetRegistry } from './targetRegistry'

/**
 * Agent runs of the whole app: starting and stopping them, the 대기 line of automatic and batch runs, continuing a decision made while its run was going, and the OS notice when a run leaves something to decide.
 * main/index.ts makes one and hands it to every register*Ipc that needs it.
 */
export interface AgentOrchestrator {
  /** The running or last run of a target. */
  runOf(target: AgentTarget): AgentRunView | null
  /** Being started (finding the executable) or waiting in the 대기 line: no process yet, but one is coming. */
  waiting(target: AgentTarget): 'starting' | 'queued' | null
  /** One-based place in this game and in the whole 대기 line, or null when the target is not waiting for a free agent. */
  queuedOf(target: AgentTarget): QueuePosition | null
  /** The 할 일 badge's number (내가 확인할 것) for one game: the game list shows the same count. */
  reviewCount(gameId: string): number
  activeTargets(gameId: string): AgentTarget[]
  /** Adds eligible starts to the shared 대기 line, in the given order. */
  enqueue(gameId: string, targets: AgentTarget[]): AgentEnqueueResult
  /** Starts one target by hand (실행). */
  start(target: AgentTarget, agent: AgentId, modelOverride?: RetryModel): Promise<AgentStartResult>
  /** 멈추기: a waiting target leaves the line, a start in progress is cancelled, a run is stopped. */
  stop(target: AgentTarget): ActionResult | Promise<ActionResult>
  /** 확정하면 자동으로 이어서 실행 after a decision or a saved request. */
  continueAfterDecision(target: AgentTarget, priority?: boolean): Promise<AutoRun>
  logOf(target: AgentTarget): AgentRunLog | null
  todoOf(gameId: string): TodoView
  assetOverviewOf(gameId: string): AssetOverview
  settingsView(): Promise<AgentSettingsView>
  saveSettings(settings: AgentSettings): Promise<AgentSettingsView>
  models(): AgentModelsView
  refreshModels(): Promise<AgentModelsView>
  /** How many agent processes run now. */
  running(): number
  /** Stops every agent's process group (SIGTERM, then SIGKILL after 5 s). */
  shutdown(): Promise<void>
  /** Kills what still runs as the process exits. */
  killAll(): void
}

/**
 * Why the folder cannot go to the trash now: an agent writes in it (running, being started) or will (대기). 이름 변경
 * only writes _display.json, which no agent touches, so it is not refused.
 */
export function deleteRefusal(agents: AgentOrchestrator, target: AgentTarget): string | null {
  if (agents.runOf(target)?.state === 'running') return '작업 중에는 지울 수 없습니다. 먼저 멈춰 주세요.'
  const waiting = agents.waiting(target)
  if (waiting === 'starting') return '작업을 시작하는 중이라 지울 수 없습니다. 먼저 멈춰 주세요.'
  if (waiting === 'queued') return '대기 중에는 지울 수 없습니다. 먼저 대기를 취소해 주세요.'
  return null
}

const STOPPED_BEFORE_START = '실행하기 전에 멈췄습니다.'
const DECISION_CHANGED = '대기 중 제작 결정이 바뀌어 실행하지 않았습니다.'

type RetryModel = { model: string; decision: DecisionMark }
type QueueEntry = { target: AgentTarget; manual: boolean; agent?: AgentId; makeRun?: 'first' | QueuedMakeDecision; modelOverride?: RetryModel }

function sameMakeDecision(current: 'first' | QueuedMakeDecision | null | undefined, expected: QueuedMakeDecision): boolean {
  return !!current && current !== 'first' && current.decisionId === expected.decisionId &&
    current.decisionAt === expected.decisionAt && current.stepId === expected.stepId && current.nextStepId === expected.nextStepId
}

function decisionMark({ decisionId, decisionAt }: QueuedMakeDecision): DecisionMark {
  return { id: decisionId, at: decisionAt }
}

/** 에셋 목록 of one game (assets/overview), handed in by main/index.ts. */
export type AssetOverviewOf = (gameId: string, game: string, runOf: RunOf, now?: string, auto?: boolean, queued?: QueuedOf) => AssetOverview

export function createAgentOrchestrator(deps: {
  ctx: Pick<MainContext, 'emit'>
  repoDir: string
  userDataDir: string
  /** The kinds of targets (main/targets defaultTargets). */
  targets: TargetRegistry
  assetOverview: AssetOverviewOf
  /** 할 일's 제작 진행 (assets/overview productionProgress). */
  productionProgress: (game: string) => TodoView['production']
}): AgentOrchestrator {
  const { ctx, repoDir, targets } = deps
  const { todoList } = createTodo(targets, deps.productionProgress)
  // These updates change no game files, so tell 할 일 and 에셋 to query main again.
  function notifyQueues(affected: AgentTarget[]): void {
    for (const gameId of new Set(affected.map((target) => target.gameId))) ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    for (const gameId of new Set(affected.filter((target) => target.kind === 'experiment').map((target) => target.gameId))) {
      ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    }
  }
  const notifyQueue = (target: AgentTarget): void => notifyQueues([target])
  const reportedWarnings = new Map<string, { text: string; denials: number }>()
  const runner = createAgentRunner({ dir: join(deps.userDataDir, 'agent-runs'), onUpdate: (run) => {
    ctx.emit(EVENTS.agentRun, run)
    const previous = reportedWarnings.get(run.key)
    if (run.state !== 'running') reportedWarnings.delete(run.key)
    else if (run.target.kind === 'make' && run.warning !== undefined &&
      (previous?.text !== run.warning || previous.denials !== run.denied.length)) {
      reportedWarnings.set(run.key, { text: run.warning, denials: run.denied.length })
      notifyQueue(run.target)
    }
    runEnded(run)
  } })

  const runOf = (target: AgentTarget): AgentRunView | null => runner.get(agentTargetKey(target)) ?? null

  /** The same folders, instruction and permissions as the copyable commands of that screen. */
  const launchFor = (target: AgentTarget): AgentLaunch =>
    withAdapter(targets, target, (adapter, t) => adapter.buildLaunch(t, getGame(target.gameId).path, repoDir))

  /**
   * A make target's last saved decision, kept in the run that starts now (AgentRunView.decision); undefined for other
   * targets or an unreadable decisions.json (the screens compare times then).
   */
  function lastDecision(target: AgentTarget): DecisionMark | null | undefined {
    return withAdapter(targets, target, (adapter, t) => adapter.lastDecision?.(t))
  }

  /** Starts still finding the executable, by target key: 멈추기 cancels one, and a decision meanwhile waits for it. */
  const starting = new Map<string, { cancelled: boolean; target: AgentTarget }>()

  /**
   * Starts the agent on a target with the user's settings. Refusals come back as one Korean sentence. `wanted` is asked
   * again during preparation. A queued make continuation must also still match immediately before spawning.
   */
  async function startAgent(target: AgentTarget, agent: AgentId, wanted: () => boolean = () => true, makeDecision?: QueuedMakeDecision, modelOverride?: RetryModel): Promise<AgentLaunchResult> {
    if (!AGENT_IDS.includes(agent)) return { ok: false, message: '모르는 에이전트입니다.' }
    const key = agentTargetKey(target)
    if (starting.has(key)) return { ok: false, message: '이미 실행을 준비하고 있습니다.' }
    let launch: AgentLaunch
    try {
      launch = launchFor(target)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    const provider = providerOf(agent)
    const ruleProblem = provider.runProblem(launch)
    if (ruleProblem !== null) return { ok: false, message: ruleProblem }
    const start = { cancelled: false, target }
    starting.set(key, start)
    // Like the 대기 line, being started changes no file: the screens ask again (삭제 is off meanwhile).
    notifyQueue(target)
    let prepared: PreparedRun | undefined
    try {
      const settings = agentSettings()
      const found = await findAgent(agent, agentPathOf(settings, agent))
      if (start.cancelled) return { ok: false, message: STOPPED_BEFORE_START }
      if (found.path === null) return { ok: false, message: found.problem ?? '실행 파일을 찾지 못했습니다.' }
      let agyDesign: RunSpec['agyDesign']
      if (launch.agyDesignDir) {
        const agy = agent === 'agy' ? found : await findAgent('agy', agentPathOf(settings, 'agy'))
        if (start.cancelled) return { ok: false, message: STOPPED_BEFORE_START }
        launch.agyDesignRun = 'unavailable'
        if (agy.path) {
          const env = await agentEnv(agy.path)
          const python = await findPosePython(env, launch.cwd).catch(() => null)
          launch.agyDesignRun = python ? runId() : 'python-unavailable'
          if (python) agyDesign = { id: launch.agyDesignRun, dir: launch.agyDesignDir, executable: agy.path, python, env }
        }
      }
      const env = { ...await runAccountEnv(agent, settings, await agentEnv(found.path)), ...agentScopeEnv(launch) }
      if (start.cancelled) return { ok: false, message: STOPPED_BEFORE_START }
      if (!wanted()) return { ok: false, message: '자동 실행이 꺼져 실행하지 않았습니다.' }
      // 설정's model as it is now: the copied commands read the same (config modelChoice).
      const choice = modelChoiceOf(settings, agent)
      if (modelOverride) choice.model = modelOverride.model
      prepared = provider.prepareRun
        ? await provider.prepareRun(launch, choice, { executable: found.path, env })
        : { args: provider.buildRunArgs(launch, choice) }
      if (start.cancelled) return { ok: false, message: STOPPED_BEFORE_START }
      if (!wanted()) return { ok: false, message: '자동 실행이 꺼져 실행하지 않았습니다.' }
      if (makeDecision && !sameMakeDecision(manualMakeRun(target), makeDecision)) return { ok: false, message: DECISION_CHANGED }
      const decision = makeDecision ? decisionMark(makeDecision) : lastDecision(target)
      if (modelOverride && (decision?.id !== modelOverride.decision.id || decision.at !== modelOverride.decision.at)) {
        return { ok: false, message: DECISION_CHANGED }
      }
      const result = runner.start({
        target, agent, executable: found.path, ...prepared, cwd: launch.cwd, env, agyDesign,
        choice: choiceText(choice), decision,
        progress: () => withAdapter(targets, target, (adapter, concrete) => adapter.progress?.(concrete))
      })
      if (result.ok) prepared = undefined // The runner owns the temporary files now.
      return result
    } catch (error) {
      return { ok: false, message: start.cancelled ? STOPPED_BEFORE_START : error instanceof Error ? error.message : String(error) }
    } finally {
      prepared?.cleanup?.()
      starting.delete(key)
      notifyQueue(target)
    }
  }

  /** Targets decided on while their agent was still running; continued when that run ends, if still the agent's turn. */
  const continueAfterRun = new Map<string, boolean>()

  /** Keep a failed batch or automatic start visible in 할 일 and refill the slot it freed. */
  function finishQueuedStart(target: AgentTarget, agent: AgentId, started: AgentLaunchResult, manual = false, makeDecision?: QueuedMakeDecision): void {
    if (started.ok) return
    const changed = started.message === DECISION_CHANGED || (makeDecision && !sameMakeDecision(manualMakeRun(target), makeDecision))
    if (!changed && started.message !== STOPPED_BEFORE_START && (manual || agentSettings().autoContinue)) {
      // A decision saved during startup would otherwise start it again when this record arrives (runEnded).
      continueAfterRun.delete(agentTargetKey(target))
      runner.recordFailure(target, agent, `에이전트를 시작하지 못했습니다: ${started.message}`, makeDecision ? decisionMark(makeDecision) : lastDecision(target))
    }
    const key = agentTargetKey(target)
    const priority = continueAfterRun.get(key)
    if (changed && continueAfterRun.delete(key) && stillAgentTurn(target)) {
      void continueAfterDecision(target, priority)
    }
    drainQueue()
  }

  /** All waiting starts, with confirmed work ahead of new requests. */
  let queue: QueueEntry[] = []
  const busy = (): number => runner.running().length + starting.size

  function queueIndex(target: AgentTarget): number {
    const key = agentTargetKey(target)
    return queue.findIndex(({ target }) => agentTargetKey(target) === key)
  }

  function queuedOf(target: AgentTarget): QueuePosition | null {
    const at = queueIndex(target)
    if (at < 0) return null
    const game = queue.slice(0, at + 1).filter((entry) => entry.target.gameId === target.gameId).length
    return { game, total: at + 1 }
  }

  function waiting(target: AgentTarget): 'starting' | 'queued' | null {
    if (starting.has(agentTargetKey(target))) return 'starting'
    return queueIndex(target) < 0 ? null : 'queued'
  }

  /**
   * Still something for an agent: a saved make request not started yet or a decision not handled (others: their run
   * decides). A game removed meanwhile, or a make that cannot be read, wants nothing; it never stops the line.
   */
  function agentWanted(target: AgentTarget): boolean {
    return withAdapter(targets, target, (adapter, t) => adapter.wantsAgent(t))
  }

  function removeQueued(index: number) {
    const affected = queue.slice(index).map(({ target }) => target)
    const [removed] = queue.splice(index, 1)
    notifyQueues(affected)
    return removed
  }

  function dropAutomaticQueue(): void {
    const first = queue.findIndex(({ manual }) => !manual)
    if (first < 0) return
    const affected = queue.slice(first).map(({ target }) => target)
    queue = queue.filter(({ manual }) => manual)
    notifyQueues(affected)
  }

  function drainQueue(): void {
    const settings = agentSettings()
    if (!settings.autoContinue) dropAutomaticQueue()
    while (queue.length > 0 && busy() < AUTO_RUN_LIMIT) {
      const entry = removeQueued(0)
      const { target, manual, makeRun, modelOverride, agent = settings.defaultAgent } = entry
      if (starting.has(agentTargetKey(target)) || runOf(target)?.state === 'running') continue
      if (!entry.agent && (manual ? !canStartQueued(entry) : !agentWanted(target))) continue
      const decision = makeRun === 'first' ? undefined : makeRun
      void startAgent(target, agent, () => manual || agentSettings().autoContinue, decision, modelOverride)
        .then((started) => finishQueuedStart(target, agent, started, manual, decision))
    }
  }

  /** A make job with a decision its agent has not handled yet. Animation and experiment decisions make a new target. */
  function stillAgentTurn(target: AgentTarget): boolean {
    return withAdapter(targets, target, (adapter, t) => adapter.isStillAgentTurn(t))
  }

  /**
   * 확정하면 자동으로 이어서 실행: after a decision (or a saved request) that is the agent's turn, start the default agent.
   * A run already going keeps the target; it is started again when that run ends without having handled the decision.
   */
  async function continueAfterDecision(target: AgentTarget, priority = false): Promise<AutoRun> {
    const settings = agentSettings()
    if (!settings.autoContinue) return { state: 'off' }
    const key = agentTargetKey(target)
    if (runner.get(key)?.state === 'running' || starting.has(key)) {
      continueAfterRun.set(key, priority || continueAfterRun.get(key) === true)
      return { state: 'pending' }
    }
    const ahead = queueIndex(target)
    if (ahead >= 0) {
      const entry = queue[ahead]
      if (!entry.makeRun || canStartQueued(entry)) {
        if (!priority) return { state: 'queued', ahead }
        if (ahead > 0) {
          queue.splice(ahead, 1)
          queue.unshift(entry)
          notifyQueues(queue.slice(0, ahead + 1).map(({ target }) => target))
        }
        drainQueue()
        const index = queueIndex(target)
        return index >= 0 ? { state: 'queued', ahead: index } : { state: 'pending' }
      }
      removeQueued(ahead)
    }
    if (!priority) drainQueue()
    if (busy() >= AUTO_RUN_LIMIT || (!priority && queue.length > 0)) {
      const entry = { target, manual: false }
      if (priority) {
        queue.unshift(entry)
        notifyQueues(queue.map(({ target }) => target))
      } else {
        queue.push(entry)
        notifyQueue(target)
      }
      return { state: 'queued', ahead: queueIndex(target) }
    }
    const started = await startAgent(target, settings.defaultAgent, () => agentSettings().autoContinue)
    if (started.ok) return { state: 'started' }
    // Nothing runs to continue after: a decision queued meanwhile is left to the user, like this one.
    continueAfterRun.delete(key)
    finishQueuedStart(target, settings.defaultAgent, started)
    return agentSettings().autoContinue ? { state: 'failed', message: started.message } : { state: 'off' }
  }

  /** 할 일 of one game, as its tab lists it. */
  const todoOf = (gameId: string): TodoView =>
    todoList(gameId, getGame(gameId).path, repoDir, runOf, undefined, agentSettings().autoContinue, queuedOf, (target) => waiting(target) === 'starting')

  function manualMakeRun(target: AgentTarget): 'first' | QueuedMakeDecision | null | undefined {
    try {
      return withAdapter(targets, target, (adapter, t) => adapter.manualMakeRun?.(t, getGame(t.gameId).path, runOf(t)))
    } catch {
      return null
    }
  }

  function canStartQueued({ target, makeRun }: QueueEntry): boolean {
    if (makeRun === 'first') return manualMakeRun(target) === 'first'
    if (makeRun) return sameMakeDecision(manualMakeRun(target), makeRun)
    const key = agentTargetKey(target)
    try {
      // The entry has just left the queue, so it does not exclude itself from this snapshot.
      return todoOf(target.gameId).items.some((item) => item.key === key && item.enqueueable)
    } catch {
      // A game or its files went away while this entry was waiting.
      return false
    }
  }

  function enqueue(gameId: string, requested: AgentTarget[]): AgentEnqueueResult {
    const candidates = new Map(todoOf(gameId).items.filter((item) => item.enqueueable).map(({ key, target }) => [key, target]))
    const accepted: AgentTarget[] = []
    for (const target of requested) {
      const current = candidates.get(agentTargetKey(target))
      if (!current || waiting(current) !== null) continue
      const makeRun = manualMakeRun(current)
      if (makeRun === null || (makeRun !== undefined && makeRun !== 'first' && agentSettings().autoContinue)) continue
      queue.push({ target: current, manual: true, makeRun })
      accepted.push(current)
    }
    if (!accepted.length) return { ok: false, message: '실행을 기다리는 새 요청이 없습니다.' }
    notifyQueues(accepted)
    drainQueue()
    return { ok: true, accepted: accepted.length }
  }

  /** One OS notification per run that ended with something to decide, while no app window has focus (last run per target). */
  const notified = new Map<string, string>()
  function notifyDecision(run: AgentRunView): void {
    if (!agentSettings().notify || notified.get(run.key) === run.id || !Notification.isSupported()) return
    if (BrowserWindow.getAllWindows().some((window) => window.isFocused())) return
    notified.set(run.key, run.id)
    let item
    try {
      item = todoOf(run.target.gameId).items.find((i) => i.key === run.key)
    } catch {
      return
    }
    if (item?.group !== 'review') return
    new Notification({ title: 'Workbench · 내가 확인할 것', body: `${item.title} · ${item.task}` }).show()
  }

  function notifyAfterRunCheck(run: AgentRunView): boolean {
    if (run.state !== 'succeeded') return false
    try {
      const check = withAdapter(targets, run.target, (adapter, target) => adapter.afterRun?.(target, repoDir))
      if (!check) return false
      const done = (): void => {
        ctx.emit(EVENTS.changed, { gameId: run.target.gameId, scope: 'gym' })
        notifyDecision(run)
      }
      void check.then(done, done)
      return true
    } catch {
      // The target may have been removed while the agent ran.
      return false
    }
  }

  /** A run ended: continue a decision made meanwhile (not after 멈추기), and tell the user when it is their turn. */
  function runEnded(run: AgentRunView): void {
    if (run.state === 'running') return
    const priority = continueAfterRun.get(run.key)
    if (continueAfterRun.delete(run.key) && run.state !== 'stopped' && stillAgentTurn(run.target)) {
      void continueAfterDecision(run.target, priority)
    }
    drainQueue()
    notifyQueue(run.target)
    if (!notifyAfterRunCheck(run)) notifyDecision(run)
  }

  async function settingsView(): Promise<AgentSettingsView> {
    const settings = agentSettings()
    const [claude, codex, agy, accounts] = await Promise.all([
      findAgent('claude', settings.claudePath), findAgent('codex', settings.codexPath), findAgent('agy', agentPathOf(settings, 'agy')), teamAccounts()
    ])
    return { settings, accounts: accounts.map(({ name, kind, standard, inherited }) => ({ name, kind, standard, inherited })), found: { claude, codex, agy } }
  }

  const modelListsFile = join(deps.userDataDir, 'agent-models.json')
  /** One 최신화 at a time: pressing it again (or a first look meanwhile) waits for the one running. */
  let refreshingModels: Promise<AgentModelsView> | null = null

  return {
    runOf,
    waiting,
    queuedOf,
    enqueue,
    reviewCount: (gameId) => todoOf(gameId).items.filter((item) => item.group === 'review').length,
    activeTargets: (gameId) => {
      const targets = [...runner.running().map(({ target }) => target), ...[...starting.values()].map(({ target }) => target), ...queue.map(({ target }) => target)]
      return [...new Map(targets.filter((target) => target.gameId === gameId).map((target) => [agentTargetKey(target), target])).values()]
    },
    start: async (target, agent, modelOverride) => {
      if (!AGENT_IDS.includes(agent)) return { ok: false, message: '모르는 에이전트입니다.' }
      const key = agentTargetKey(target)
      if (starting.has(key)) return { ok: false, message: '이미 실행을 준비하고 있습니다.' }
      if (runOf(target)?.state === 'running') return { ok: false, message: '이미 작업 중입니다.' }
      const entry = { target, manual: true, agent, modelOverride }
      const ahead = queueIndex(target)
      if (ahead >= 0) {
        if (queue[ahead].manual || target.kind === 'animation') return { ok: false, message: '먼저 대기를 취소해 주세요.' }
        queue[ahead] = entry
        drainQueue()
        return { ok: true, queued: true }
      }
      drainQueue()
      if (busy() >= AUTO_RUN_LIMIT || queue.length > 0) {
        queue.push(entry)
        notifyQueue(target)
        return { ok: true, queued: true }
      }
      const result = await startAgent(target, agent, undefined, undefined, modelOverride)
      if (!result.ok) drainQueue()
      return result
    },
    stop: (target) => {
      const key = agentTargetKey(target)
      continueAfterRun.delete(key)
      const ahead = queueIndex(target)
      if (ahead >= 0) {
        removeQueued(ahead)
        drainQueue()
        return { ok: true }
      }
      const pending = starting.get(key)
      if (!pending) return runner.stop(key)
      pending.cancelled = true
      return { ok: true }
    },
    continueAfterDecision,
    logOf: (target) => runner.log(agentTargetKey(target)),
    todoOf,
    assetOverviewOf: (gameId) => deps.assetOverview(gameId, getGame(gameId).path, runOf, undefined, agentSettings().autoContinue, queuedOf),
    settingsView,
    saveSettings: (settings) => {
      setAgentSettings(settings)
      if (!settings.autoContinue) dropAutomaticQueue()
      return settingsView()
    },
    models: () => readModelLists(modelListsFile) ?? NO_MODEL_LISTS,
    refreshModels: () => {
      refreshingModels ??= refreshModelLists(modelListsFile, async (agent) => {
        const settings = agentSettings()
        return providerOf(agent).listModels(await findAgent(agent, agentPathOf(settings, agent)))
      }).finally(() => { refreshingModels = null })
      return refreshingModels
    },
    running: () => runner.running().length,
    shutdown: () => {
      for (const start of starting.values()) start.cancelled = true
      return runner.stopAll('앱을 종료하며 멈췄습니다.')
    },
    killAll: () => runner.killAll()
  }
}
