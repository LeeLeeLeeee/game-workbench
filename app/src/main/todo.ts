// 할 일: what waits for the user, what an agent is working on and what stopped, for one game, read from the same files
// and rules as the asset, animation and experiment screens. One unreadable target never hides another: it is listed
// under 멈춘 것 with its reason.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { agentLiveness, agentTargetKey, deniedText, runProgressed, runSinceDecision, startFailed, type AgentRunView, type AgentTarget } from '../shared/agents'
import { currentStage, failureRoute, finishing, makerStages, STAGE_TIERS, stageTask } from '../shared/maker/stages'
import { kindOf, type ReadyAssetKind } from '../shared/maker/kinds'
import type { AssetOverview, MakeOverviewRow, RegisteredOverviewRow } from '../shared/overview'
import type { TodoGroup, TodoItem, TodoView } from '../shared/todo'
import { animationTodoRows } from './assets/animation'
import { registeredAssets } from './assets/scan'
import { listSounds } from './assets/sounds'
import { registeredCurrent, registeredFromMake } from './assets/transfer'
import { getExperiment, listExperiments } from './gym/experiments'
import { makeDisplayName } from './maker/management'
import { createMakeStore, makeDir } from './maker/store'
import { getMake, type MakeStore } from './maker/usecases'

export type RunOf = (target: AgentTarget) => AgentRunView | null

const ORDER: Record<TodoGroup, number> = { review: 0, running: 1, stopped: 2 }

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)
const sentence = (text: string): string => text.trim().replace(/[.。]$/, '')

/**
 * One line. Refused commands of the last run block the item (멈춘 것) unless the target moved on after that run
 * (`progressed`): then they were only skipped and stay a note on the line.
 */
function item(target: AgentTarget, group: TodoGroup, title: string, task: string, run: AgentRunView | null, updatedAt: string, progressed = true): TodoItem {
  const key = agentTargetKey(target)
  const denied = run !== null && run.state !== 'running' ? run.denied.length : 0
  if (denied === 0) return { key, target, group, title, task, run, updatedAt }
  if (group === 'stopped' || !progressed) return { key, target, group: 'stopped', title, task: `${deniedText(denied, false)} · ${task}`, run, updatedAt }
  return { key, target, group, title, task: `${task} · ${deniedText(denied, true)}`, run, updatedAt }
}

/** 멈춘 것: why it stopped, then what to do next. */
const stopped = (target: AgentTarget, title: string, reason: string, next: string, run: AgentRunView | null, updatedAt: string): TodoItem =>
  item(target, 'stopped', title, `${sentence(reason)} · ${next}`, run, updatedAt)

/** Why the app's last run left a target waiting, when it did. */
function runReason(run: AgentRunView | null): string | null {
  if (run === null || run.state === 'running') return null
  if (run.state === 'stopped') return run.reason ?? '실행을 멈췄습니다'
  if (run.state === 'failed') return `실행 실패: ${run.reason ?? '이유가 기록되지 않았습니다'}`
  return '지난 실행은 끝났고, 이 단계는 아직 실행하지 않았습니다'
}

const activity = (run: AgentRunView | null, fallback: string): string => (run?.state === 'running' ? run.activity : fallback)

/** Place in the 대기 line for automatic runs (agents/ipc queuedOf), or null. */
export type QueuedOf = (target: AgentTarget) => number | null

/** Where one made asset is: on 할 일 (its item), a draft whose request is not saved yet, or already in the game. */
interface MakeEntry {
  char: string
  title: string
  kind: ReadyAssetKind | null
  stage: string | null
  place: 'todo' | 'draft' | 'registered'
  item: TodoItem | null
  updatedAt: string
  /** A 멈춤 that only waits for a run (실행 전, or the agent's turn with nothing gone wrong): 실행 기다림, not 문제 있음. */
  waitsForRun?: boolean
}

function makeEntry(gameId: string, game: string, store: MakeStore, char: string, runOf: RunOf, now: string, auto: boolean, queued: QueuedOf): MakeEntry | null {
  const target: AgentTarget = { kind: 'make', gameId, char }
  const lastRun = runOf(target)
  let title = char
  try { title = makeDisplayName(game, char) } catch { /* the folder name */ }
  const entry = (item: TodoItem, kind: ReadyAssetKind | null = null, stage: string | null = null): MakeEntry => ({ char, title, kind, stage, place: 'todo', item, updatedAt: item.updatedAt })
  try {
    // getMake reads an unreadable spec.json as "no asset"; here it is an asset that stopped. A folder that lost it but
    // keeps its request or progress is one too.
    if (store.readSpec(char) === null) {
      const folder = join(makeDir(game), char)
      if (!['status.json', 'decisions.json', 'requests'].some((file) => existsSync(join(folder, file)))) return null
      return entry(stopped(target, title, '이 에셋의 설정 파일(spec.json)이 없습니다', `art/make/${char}/spec.json을 되살리거나 에셋을 지우세요`, lastRun, ''))
    }
  } catch (error) {
    return entry(stopped(target, title, `설정 파일(spec.json)을 읽을 수 없습니다: ${messageOf(error)}`, `art/make/${char}/spec.json을 고치세요`, lastRun, ''))
  }
  let view
  try {
    view = getMake(store, char, now)
  } catch (error) {
    return entry(stopped(target, title, `만든 기록 파일을 읽을 수 없습니다: ${messageOf(error)}`, '에셋 화면에서 ‘자세히’를 눌러 이유를 보세요', lastRun, ''))
  }
  if (view === null) return null
  // A run that ended before the decision now waiting neither blocks (its refused commands) nor explains the wait.
  const run = runSinceDecision(lastRun, view.job.steps.find((s) => s.waiting !== null)?.waiting ?? null)
  const kind = kindOf(view.spec)
  const updatedAt = view.job.updatedAt ?? ''
  if (!view.job.sent && view.fileProblem === null) return { char, title, kind, stage: null, place: 'draft', item: null, updatedAt: view.spec.createdAt }
  if (view.fileProblem || view.job.broken) return entry(stopped(target, title, '만든 기록 파일을 읽을 수 없습니다', '에셋 화면에서 ‘자세히’를 눌러 이유를 보세요', run, updatedAt), kind)
  if (view.stale) return entry(item(target, 'stopped', title, view.job.hint, run, updatedAt), kind)
  const agent = agentLiveness(lastRun, view.job.updatedAt)
  const stage = currentStage(makerStages(view.job, now, agent))
  const at = (made: TodoItem): MakeEntry => entry(made, kind, stage.id === 'complete' ? null : stage.label)
  const progressed = run === null || (runProgressed(run, view.job.updatedAt) && STAGE_TIERS[stage.state] !== 'stopped')
  if (stage.state === 'done') {
    const outputs = view.job.steps.at(-1)?.outputs.map((o) => o.file) ?? []
    const registered = registeredFromMake(game, char, outputs)
    // Parts made again after the asset went in the game (2026-11-21): 게임에 넣기 puts the new ones in.
    if (registered === true && !registeredCurrent(game, char, view.job.steps.at(-1)?.id ?? '')) {
      return at(item(target, 'review', title, '다시 만든 결과를 게임에 반영하세요(게임에 넣기)', run, updatedAt))
    }
    if (registered === true) return { char, title, kind, stage: null, place: 'registered', item: null, updatedAt }
    if (registered === false) return at(stopped(target, title, '같은 이름의 에셋이 이미 게임에 들어 있습니다', '기존 에셋의 이름을 바꾸거나 옮긴 뒤 게임에 넣기를 다시 누르세요', run, updatedAt))
    return at(item(target, 'review', title, '완성했습니다. 게임에 넣으세요', run, updatedAt))
  }
  if (stage.state === 'running') return at(item(target, 'running', title, `${stage.label} · ${activity(run, '에이전트가 작업 중입니다')}`, run, updatedAt))
  if (stage.state === 'review') return at(item(target, 'review', title, stageTask(stage, agent, auto), run, updatedAt, progressed))
  if (stage.state === 'waiting') return null
  // 대기: the automatic run waits for a free agent (AUTO_RUN_LIMIT); nothing for the user to do.
  const waiting = queued(target)
  if (waiting !== null && (stage.state === 'before_run' || stage.state === 'agent_turn')) {
    return at({ ...item(target, 'running', title, `${stage.label} · 대기 · ${waiting === 0 ? '다음 차례입니다' : `앞에 ${waiting}건`}`, run, updatedAt), queued: waiting })
  }
  const next = stageTask(stage, agent, auto, false, startFailed(run))
  if (stage.state === 'failed') {
    // The redo follows the recorded cause (size/tool → 픽셀 그림 again, design → 디자인).
    const action = failureRoute(stage.step, view.job.kind)?.task ?? '이유를 보고 다시 요청하세요'
    return at(stopped(target, title, `${stage.label} 실패: ${stage.reason ?? '이유가 기록되지 않았습니다'}`, action, run, updatedAt))
  }
  // A recorded last confirm says itself why it waits (확정했지만 게임에 넣지 못했습니다).
  const reason = finishing(stage) ? null : runReason(run) ?? (stage.state === 'before_run' ? '실행 전입니다' : null)
  const last = at(reason ? stopped(target, title, reason, next, run, updatedAt) : item(target, 'stopped', title, next, run, updatedAt))
  // Nothing went wrong (no failed or stopped run, no refused command, not a confirm left out of the game): it waits for a run.
  const denied = run !== null && run.state !== 'running' && run.denied.length > 0
  const idle = stage.state === 'before_run' || stage.state === 'agent_turn'
  return { ...last, waitsForRun: idle && !finishing(stage) && runReason(run) === null && !denied }
}

function makeEntries(gameId: string, game: string, runOf: RunOf, now: string, auto: boolean, queued: QueuedOf): MakeEntry[] {
  const store = createMakeStore(game)
  return store.listChars().flatMap((char) => makeEntry(gameId, game, store, char, runOf, now, auto, queued) ?? [])
}

/** Registered assets that have animation requests (art/make/.animations/<hash>/<id>/request.json names the asset). */
function animationAssets(game: string): string[] {
  const root = join(makeDir(game), '.animations')
  if (!existsSync(root)) return []
  const names = new Set<string>()
  for (const hash of readdirSync(root, { withFileTypes: true })) {
    if (!hash.isDirectory()) continue
    for (const id of readdirSync(join(root, hash.name), { withFileTypes: true })) {
      if (!id.isDirectory()) continue
      try {
        const asset = (JSON.parse(readFileSync(join(root, hash.name, id.name, 'request.json'), 'utf8')) as { asset?: unknown }).asset
        if (typeof asset === 'string') names.add(asset)
        break
      } catch { /* the next request folder names the asset */ }
    }
  }
  return [...names]
}

function animations(gameId: string, game: string, runOf: RunOf, queued: QueuedOf): TodoItem[] {
  return animationAssets(game).flatMap((asset) => {
    let rows
    try {
      rows = animationTodoRows(game, asset, (id) => runOf({ kind: 'animation', gameId, asset, id }))
    } catch {
      return [] // the asset name itself is not a registered asset folder: nothing here can be approved
    }
    return rows.flatMap((row): TodoItem[] => {
      if (row.state === 'published' || row.superseded) return []
      const target: AgentTarget = { kind: 'animation', gameId, asset, id: row.id }
      const title = `${asset} · ${row.motion ?? row.id.slice(0, 8)}`
      const run = runOf(target)
      const at = row.createdAt
      if (row.motion === null) return [stopped(target, title, row.message, '에셋 화면에서 새 동작을 다시 요청하세요', run, at)]
      if (run?.state === 'running') return [item(target, 'running', title, `새 동작 · ${run.activity}`, run, at)]
      if (row.stale) return [item(target, 'stopped', title, row.message, run, at)]
      if (row.state === 'review') return [item(target, 'review', title, '새 동작을 재생해 보고 확정하세요', run, at)]
      if (row.state === 'failed') return [stopped(target, title, row.message || '에이전트가 이 단계를 마치지 못했습니다', '아래 이유를 보고 다시 요청하세요', run, at)]
      const waiting = queued(target)
      if (row.state === 'requested' && waiting !== null) return [{ ...item(target, 'running', title, `새 동작 · 대기 · ${waiting === 0 ? '다음 차례입니다' : `앞에 ${waiting}건`}`, run, at), queued: waiting }]
      if (row.state === 'requested') return [stopped(target, title, runReason(run) ?? '실행 전입니다', '실행하세요', run, at)]
      const cut = run !== null || row.message.startsWith('20분')
      return [cut ? stopped(target, title, row.message || '작업이 멈췄습니다', '작업 기록을 확인하고 다시 실행하세요', run, at)
        : item(target, 'running', title, row.message || '에이전트가 작업 중입니다', run, at)]
    })
  })
}

/** Only an experiment's latest attempt, as its own state is (experimentState): an older result was replaced by it. */
function experiments(gameId: string, game: string, repo: string, runOf: RunOf, queued: QueuedOf): TodoItem[] {
  return listExperiments(game).filter((row) => !row.archived && (row.problem !== null || ['review', 'working', 'waiting', 'failed', 'invalid'].includes(row.state))).flatMap((row): TodoItem[] => {
    const title = `실험 · ${row.name}`
    let attempt
    try {
      if (row.problem !== null) throw new Error(row.problem)
      attempt = getExperiment(game, repo, row.id).attempts.at(-1)
    } catch (error) {
      const target: AgentTarget = { kind: 'experiment', gameId, experiment: row.id, attempt: '' }
      return [stopped(target, title, `실험 기록(experiment.json)을 읽을 수 없습니다: ${messageOf(error)}`, `gym/experiments/${row.id}을 확인하세요`, runOf(target), row.updatedAt)]
    }
    if (!attempt) return []
    const target: AgentTarget = { kind: 'experiment', gameId, experiment: row.id, attempt: attempt.record.id }
    const run = runOf(target)
    const n = `결과 ${attempt.record.n}`
    if (run?.state === 'running') return [item(target, 'running', title, `${n} · ${run.activity}`, run, row.updatedAt)]
    if (attempt.state === 'review') return [item(target, 'review', title, `${n} 결과를 재생해 보고 확정하세요`, run, row.updatedAt)]
    // The app's run of a working attempt ended without a result: the agent is not working on it any more.
    if (attempt.state === 'working' && run === null) return [item(target, 'running', title, `${n} · 에이전트가 작업 중입니다`, run, row.updatedAt)]
    if (attempt.state === 'working') return [stopped(target, title, `${n} · ${runReason(run) ?? '작업이 멈췄습니다'}`, '작업 기록을 확인하고 다시 실행하세요', run, row.updatedAt)]
    if (attempt.state === 'failed') return [stopped(target, title, `${n} · ${attempt.agent?.reason || '에이전트가 실패했습니다'}`, '고칠 점을 적어 다시 요청하세요', run, row.updatedAt)]
    if (attempt.state === 'invalid') return [stopped(target, title, `${n} · ${attempt.resultProblem ?? '결과를 읽을 수 없습니다'}`, '고칠 점을 적어 다시 요청하세요', run, row.updatedAt)]
    const waiting = queued(target)
    if (waiting !== null) return [{ ...item(target, 'running', title, `${n} · 대기 · ${waiting === 0 ? '다음 차례입니다' : `앞에 ${waiting}건`}`, run, row.updatedAt), queued: waiting }]
    return [stopped(target, title, `${n} · ${runReason(run) ?? '실행 전입니다'}`, '실행하세요', run, row.updatedAt)]
  })
}

/** `auto`: 확정하면 자동으로 이어서 실행 is on, so a waiting job's next action is the app's 실행. */
export function todoList(gameId: string, game: string, repo: string, runOf: RunOf, now = new Date().toISOString(), auto = false, queued: QueuedOf = () => null): TodoView {
  const makes = makeEntries(gameId, game, runOf, now, auto, queued).flatMap((entry) => entry.item ?? [])
  const items = [...makes, ...animations(gameId, game, runOf, queued), ...experiments(gameId, game, repo, runOf, queued)]
  items.sort((a, b) => ORDER[a.group] - ORDER[b.group] || a.updatedAt.localeCompare(b.updatedAt))
  return { gameId, items }
}

/**
 * 에셋 목록: every made asset by the same rules as 할 일 (its group there, or 작성 중), and the assets in the game with
 * the new animations waiting on 할 일. Reads no pictures.
 */
export function assetOverview(gameId: string, game: string, runOf: RunOf, now = new Date().toISOString(), auto = false, queued: QueuedOf = () => null): AssetOverview {
  const found = registeredAssets(game)
  const inGame = new Set(found.assets.map((asset) => asset.name))
  const entries = makeEntries(gameId, game, runOf, now, auto, queued)
  // Registered from a make of this game: its make page opens from the asset (제작 화면 열기).
  const madeHere = new Set(entries.filter((entry) => entry.place === 'registered').map((entry) => entry.char))
  const makes = entries.flatMap((entry): MakeOverviewRow[] => {
    if (entry.place === 'registered') return []
    const base = { char: entry.char, title: entry.title, kind: entry.kind, stage: entry.stage, updatedAt: entry.updatedAt, inGame: inGame.has(entry.char) }
    if (entry.item === null) return [{ ...base, state: 'draft', task: '요청을 아직 저장하지 않았습니다', queued: null }]
    const state = entry.item.queued !== undefined ? 'queued' : entry.waitsForRun ? 'idle' : entry.item.group
    return [{ ...base, state, task: entry.item.task, queued: entry.item.queued ?? null }]
  })
  const reviews = new Map<string, number>()
  const working = new Map<string, number>()
  for (const todo of animations(gameId, game, runOf, queued)) {
    if (todo.target.kind !== 'animation') continue
    if (todo.group === 'review') reviews.set(todo.target.asset, (reviews.get(todo.target.asset) ?? 0) + 1)
    if (todo.group === 'running' && todo.queued === undefined) working.set(todo.target.asset, (working.get(todo.target.asset) ?? 0) + 1)
  }
  // One asset, one card: a made asset that is still listed (unfinished, damaged record, name taken) carries the
  // registered one of its name (inGame) instead of a second card.
  const made = new Set(makes.map((row) => row.char))
  const registered = found.assets.filter((asset) => !made.has(asset.name)).map((asset): RegisteredOverviewRow => ({ ...asset, reviews: reviews.get(asset.name) ?? 0, working: working.get(asset.name) ?? 0, made: madeHere.has(asset.name) }))
  const sounds = listSounds(game)
  return { gameId, makes, registered, ...(sounds.length ? { sounds } : {}), characterDir: found.characterDir, dirExists: found.dirExists }
}
