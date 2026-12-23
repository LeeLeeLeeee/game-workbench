// Gym actions (spec §5): play sessions, save attempt + reproduction check, R, Shift+R, replay, delete, new item.
// Holds the in-memory state that is not on disk (what is running, the open window, the last Shift+R).
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { gymCodeHash } from './codeHash'
import { NO_GODOT } from '../../shared/contracts/gym'
import type { GymFrameCapture, LogicAgentRun } from '../../shared/gymAgent'
import { runAllLabel, worstOutcome, type RunAllFacts } from '../../shared/gymStatus'
import type { GymInputRunResult } from '../../shared/gymInput'
import { EVENTS } from '../../shared/ipc'
import type {
  ActionResult,
  GymActivity,
  GymItemView,
  GymListView,
  GymSnapshotResult,
  InputPress,
  NewItemResult,
  RunAllView,
  RunKind,
  RunMeta,
  RunOutcome,
  SavedInput,
  Verdict
} from '../../shared/types'
import type { MainContext } from '../context'
import { openEditor } from '../infra/godotRunner'
import { ensureWorkbenchDir, writeJsonAtomic } from '../workbench'
import { loadItem, readAddonInfo } from './item'
import { openWindow, runHeadless } from './runner'
import { checkInputEdit, forkInput, getInput, temporaryInput, validItemName } from './inputs'
import { captureLogicRun, writeLogicAgentRun } from './logicAgent'
import { withSceneDisplayName } from './tscn'
import {
  countAttempts,
  isAttempt,
  listItemNames,
  listRunMetas,
  listSavedInputs,
  paths,
  readJson,
  readRunResult,
  runId as makeRunId,
  sessionId,
  upsertGymJudgment,
  writeSavedInput
} from './store'
import { gymItemView, gymListRow, latestPair, loadItemData, pairRepro, runEnabled, type ItemData, type ItemLive } from './view'

/** A game as the gym needs it. */
export interface GymGame {
  view?: import('../../shared/combat').CombatView
  id: string
  path: string
  name: string
  /** Effective Godot executable (per-game override, else global); null when unset. */
  godot: string | null
}

type Running = NonNullable<ItemLive['running']>

type ValueResult<T> = { ok: true; value: T } | Extract<ActionResult, { ok: false }>

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function fail(error: unknown): Extract<ActionResult, { ok: false }> {
  return { ok: false, message: errorMessage(error) }
}


/** The game's Godot executable when it exists on disk. */
function godotOf(game: GymGame): string | null {
  return game.godot && existsSync(game.godot) ? game.godot : null
}

export function createGymService(ctx: Pick<MainContext, 'emit'>) {
  const headless = new Map<string, Running>()
  const lastPlayEmpty = new Set<string>()
  const runAlls = new Map<string, RunAllFacts>()
  let window: { gameId: string; item: string; activity: 'play' | 'replay' } | null = null

  const captures = new Map<string, Promise<ValueResult<Awaited<ReturnType<typeof captureLogicRun>>>>>()

  async function captureFrames(game: GymGame, item: string, runId: string, frames: number[] | null): Promise<ValueResult<Awaited<ReturnType<typeof captureLogicRun>>>> {
    const captureKey = JSON.stringify([game.path, item, runId])
    const before = captures.get(captureKey)
    const next = (async () => {
      if (before) await before
      if (window) {
        const message = 'Godot 검사 창이 이미 열려 있습니다.'
        return frames ? { ok: true as const, value: { runId, frames: [], missing: frames.map((frame) => ({ frame, reason: message })) } } : fail(message)
      }
      window = { gameId: game.id, item, activity: 'replay' }
      try {
        return { ok: true as const, value: await captureLogicRun(game, item, runId, frames) }
      } catch (error) {
        return fail(error)
      } finally {
        window = null
        changed(game.id)
      }
    })()
    captures.set(captureKey, next)
    try {
      return await next
    } finally {
      if (captures.get(captureKey) === next) captures.delete(captureKey)
    }
  }

  const key = (gameId: string, item: string) => `${gameId}\n${item}`

  function live(gameId: string, item: string): ItemLive {
    const own = window && window.gameId === gameId && window.item === item
    return {
      running: own && window ? { activity: window.activity, done: 0, total: 0, checkingInput: null } : (headless.get(key(gameId, item)) ?? null),
      lastPlayEmpty: lastPlayEmpty.has(key(gameId, item)),
      otherWindowOpen: window !== null && !own
    }
  }

  /** Item page / list refresh; `results` also refreshes the sidebar count. */
  function changed(gameId: string, results = false): void {
    ctx.emit('wb:changed', { gameId, scope: 'gym' })
    if (results) ctx.emit('wb:changed', { gameId: null, scope: 'games' })
  }

  function progress(gameId: string, item: string | null, activity: GymActivity, done: number, total: number, finished: boolean): void {
    ctx.emit('wb:gym-progress', { gameId, item, activity, done, total, finished })
  }

  /** One headless run; writes the RunMeta sidecar next to the add-on's RunResult. */
  async function runOnce(game: GymGame, godot: string, item: string, fp: string, input: SavedInput | null, kind: RunKind, pairId: string | null,
    snapshot?: { file: string; hash: string }): Promise<RunMeta> {
    const inputBytes = input && !snapshot ? await readFile(paths.input(game.path, input.name)) : null
    const inputSha256 = snapshot?.hash ?? (inputBytes ? createHash('sha256').update(inputBytes).digest('hex') : undefined)
    const codeSha256 = await gymCodeHash(game.path)
    const at = new Date()
    const id = makeRunId(at, input?.name ?? null)
    ensureWorkbenchDir(game.path)
    await mkdir(paths.runs(game.path, item), { recursive: true })
    const temp = inputBytes ? await mkdtemp(join(tmpdir(), 'wb-gym-check-')) : null
    const copy = temp ? join(temp, `${input?.name}.json`) : null
    const out = await (async () => {
      try {
        if (copy && inputBytes) await writeFile(copy, inputBytes)
        return await runHeadless({
          godot, gamePath: game.path, item, inputPath: snapshot?.file ?? copy,
          outPath: paths.runResult(game.path, item, id)
        })
      } finally {
        if (temp) await rm(temp, { recursive: true, force: true })
      }
    })()
    const meta: RunMeta = {
      version: 1,
      runId: id,
      item,
      input: input?.name ?? null,
      kind,
      at: at.toISOString(),
      outcome: out.outcome,
      judgeFrame: out.error || !out.result ? null : out.result.judgeFrame,
      error: out.error,
      log: out.log,
      logCounts: out.logCounts,
      pairId,
      fingerprint: fp,
      durationMs: out.durationMs,
      codeSha256,
      ...(inputSha256 ? { inputSha256 } : {})
    }
    writeJsonAtomic(paths.runMeta(game.path, item, id), meta)
    return meta
  }

  /**
   * R for one item: every saved input (재현 안 됨 inputs twice as a pair) or one no-input run.
   * Marks the item running before its first await, so a second R / Shift+R sees it.
   */
  async function runItem(game: GymGame, godot: string, data: ItemData, activity: 'auto' | 'run_all'): Promise<RunOutcome> {
    const item = data.def.name
    const k = key(game.id, item)
    const state: Running = { activity, done: 0, total: 0, checkingInput: null }
    headless.set(k, state)
    lastPlayEmpty.delete(k)
    const outcomes: RunOutcome[] = []
    try {
      const metas = await listRunMetas(game.path, item)
      const plan: { input: SavedInput | null; twice: boolean }[] = data.def.usesInput
        ? data.inputs.map((input) => ({ input, twice: pairRepro(latestPair(metas.filter((m) => m.input === input.name))) === 'not_reproduced' }))
        : [{ input: null, twice: false }]
      state.total = plan.length
      progress(game.id, item, activity, 0, plan.length, false)
      changed(game.id)
      for (const step of plan) {
        const pairId = step.twice ? randomUUID() : null
        state.checkingInput = step.twice ? (step.input?.name ?? null) : null
        for (let i = 0; i < (step.twice ? 2 : 1); i++) {
          outcomes.push((await runOnce(game, godot, item, data.def.fingerprint, step.input, 'auto', pairId)).outcome)
        }
        state.done++
        state.checkingInput = null
        progress(game.id, item, activity, state.done, state.total, false)
        changed(game.id, true)
      }
    } finally {
      headless.delete(k)
      progress(game.id, item, activity, state.done, state.total, true)
      changed(game.id, true)
    }
    return worstOutcome(outcomes)
  }

  return {
    async listGymItems(game: GymGame): Promise<GymListView> {
      const items = []
      for (const name of await listItemNames(game.path)) {
        const row = await gymListRow(game.path, name, live(game.id, name))
        if (row) items.push(row)
      }
      const s = runAlls.get(game.id)
      const runAll: RunAllView | null = s ? { running: s.running, done: s.done, total: s.total, label: runAllLabel(s) } : null
      return { addonPresent: (await readAddonInfo(game.path)).present, items, runAll }
    },

    async getGymItem(game: GymGame, item: string, runId: string | null, input?: string | null): Promise<GymItemView | null> {
      const data = await loadItemData(game.path, item)
      if (!data) return null
      return gymItemView(game.path, game.name, data, live(game.id, item), runId, input)
    },

    async play(game: GymGame, item: string): Promise<ActionResult> {
      if (window) return fail('창이 열려 있습니다.')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      window = { gameId: game.id, item, activity: 'play' }
      let started = false
      try {
        const def = await loadItem(game.path, item)
        if (!def) return fail('항목을 찾을 수 없습니다.')
        if (!def.configured) return fail('맵과 배치 채우기 전')
        const session = sessionId(new Date())
        const dir = paths.session(game.path, item, session)
        ensureWorkbenchDir(game.path)
        await mkdir(dir, { recursive: true })
        const k = key(game.id, item)
        lastPlayEmpty.delete(k)
        const handle = await openWindow(godot, { gamePath: game.path, item, mode: 'play', out: dir }).catch((error: unknown) => {
          throw new Error(`Godot을 실행하지 못했습니다: ${errorMessage(error)}`)
        })
        started = true
        changed(game.id)
        void handle.exited.then(async () => {
          window = null
          const attempts = await countAttempts(dir)
          if (!attempts) lastPlayEmpty.add(k)
          ctx.emit('wb:gym-play-ended', { gameId: game.id, item, session, attempts })
          changed(game.id, true)
        }).catch((error: unknown) => {
          console.warn('해 보기의 기록을 읽지 못했습니다.', error)
          changed(game.id, true)
        })
        return { ok: true }
      } catch (error) {
        return fail(error)
      } finally {
        if (!started) window = null
      }
    },

    async saveAttempt(game: GymGame, item: string, session: string, attempt: number): Promise<ActionResult & { failureRunId?: string }> {
      const k = key(game.id, item)
      if (headless.has(k)) return fail('검사 중')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      const state: Running = { activity: 'save_check', done: 0, total: 2, checkingInput: null }
      headless.set(k, state)
      try {
        const a = await readJson(paths.attempt(game.path, item, session, attempt))
        if (!isAttempt(a)) return fail('시도 파일을 찾을 수 없습니다.')
        const inputs = await listSavedInputs(game.path, item)
        if (inputs.some((i) => !i.baseInput && i.savedFrom.session === session && i.savedFrom.attempt === attempt)) return fail('이미 저장한 시도입니다.')
        const def = await loadItem(game.path, item)
        if (!def) return fail('항목을 찾을 수 없습니다.')
        const saved = await writeSavedInput(game.path, item, {
          version: 1,
          item,
          fps: a.fps,
          seed: a.seed,
          frames: a.frames,
          actions: a.actions,
          presses: a.presses,
          savedFrom: { session, attempt },
          fingerprint: def.fingerprint,
          savedAt: new Date().toISOString()
        })
        state.checkingInput = saved.name
        lastPlayEmpty.delete(k)
        progress(game.id, item, 'save_check', 0, 2, false)
        changed(game.id)
        const pairId = randomUUID()
        const runs: RunMeta[] = []
        for (let i = 0; i < 2; i++) {
          runs.push(await runOnce(game, godot, item, def.fingerprint, saved, 'save_check', pairId))
          state.done++
          progress(game.id, item, 'save_check', state.done, 2, false)
          changed(game.id)
        }
        const latest = runs.at(-1)
        return latest?.outcome === 'fail' && pairRepro(runs) === 'reproduced'
          ? { ok: true, failureRunId: latest.runId } : { ok: true }
      } catch (error) {
        return fail(error)
      } finally {
        headless.delete(k)
        if (state.checkingInput) {
          progress(game.id, item, 'save_check', state.done, 2, true)
          changed(game.id, true)
        }
      }
    },

    async run(game: GymGame, item: string): Promise<ActionResult> {
      const k = key(game.id, item)
      if (headless.has(k)) return fail('검사 중')
      // Held across the awaits below, so a second R (or Shift+R) cannot start the same item meanwhile.
      headless.set(k, { activity: 'auto', done: 0, total: 0, checkingInput: null })
      try {
        const data = await loadItemData(game.path, item)
        if (!data) return fail('항목을 찾을 수 없습니다.')
        if (!data.def.hasJudge) return fail('판정 코드(judge)를 쓰면 켜집니다.')
        if (!runEnabled(data.def, data.inputs.length)) return fail('저장한 시도 없음')
        const godot = godotOf(game)
        if (!godot) return fail(NO_GODOT)
        await runItem(game, godot, data, 'auto')
        return { ok: true }
      } catch (error) {
        return fail(error)
      } finally {
        headless.delete(k)
      }
    },

    notifyAgentChange(gameId: string) {
      changed(gameId, true)
    },

    async runAgent(game: GymGame, item: string, name?: string) {
      if (!validItemName(item)) return fail('장면 이름을 확인하세요.')
      const k = key(game.id, item)
      if (headless.has(k) || runAlls.get(game.id)?.running) return fail('이미 장면을 검사 중입니다.')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      headless.set(k, { activity: 'auto', done: 0, total: 1, checkingInput: name ?? null })
      changed(game.id)
      let draft: Awaited<ReturnType<typeof temporaryInput>> | undefined
      try {
        const def = await loadItem(game.path, item)
        if (!def) return fail('항목을 찾을 수 없습니다.')
        if (def.usesInput !== (name !== undefined)) return fail(def.usesInput ? '저장한 입력을 고르세요.' : '입력 없이 검사하는 장면입니다.')
        const source = name === undefined ? null : await getInput(game.path, item, name)
        if (source && !source.ok) return source
        if (source?.sceneChanged) return fail('입력 저장 뒤 맵이나 배치가 바뀌었습니다.')
        if (source) draft = await temporaryInput(source.input, source.input.presses)
        const meta = await runOnce(game, godot, item, def.fingerprint, source?.input ?? null, 'auto', null,
          draft && source ? { file: draft.file, hash: source.sourceHash } : undefined)
        const result = await readRunResult(game.path, item, meta.runId)
        const report: LogicAgentRun = { runId: meta.runId, input: meta.input, verdict: meta.outcome, judgeFrame: meta.judgeFrame, reason: result?.reason ?? null, logCounts: meta.logCounts,
          ...(meta.error ? { error: meta.error } : {}) }
        writeLogicAgentRun(game.path, item, report)
        if (meta.error || !result) return { ok: true as const, value: { ...report, item, message: meta.error?.line ?? 'Godot 실행 결과가 없습니다.' } }
        return { ok: true as const, value: {
          ...report, item, seed: result.seed, frames: result.frames, series: result.series,
          resultPath: relative(game.path, paths.runResult(game.path, item, meta.runId)), inputSha256: meta.inputSha256 ?? null, fingerprint: meta.fingerprint
        } }
      } catch (error) {
        return fail(error)
      } finally {
        headless.delete(k)
        changed(game.id, true)
        await draft?.cleanup().catch(console.error)
      }
    },

    captureAgentFrames(game: GymGame, item: string, runId: string, frames: number[]): Promise<ValueResult<GymFrameCapture>> {
      return captureFrames(game, item, runId, frames)
    },

    async captureSnapshot(game: GymGame, item: string, runId: string): Promise<GymSnapshotResult> {
      const result = await captureFrames(game, item, runId, null)
      if (!result.ok) return result
      const message = result.value.missing[0]?.reason
      return message ? { ok: false, message, next: result.value.next } : { ok: true }
    },

    async runAll(game: GymGame, targets?: readonly string[]): Promise<ActionResult> {
      if (runAlls.get(game.id)?.running) return fail('모두 검사 중')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      const names = targets ? [...new Set(targets)] : await listItemNames(game.path)
      if (runAlls.get(game.id)?.running) return fail('모두 검사 중')
      const s: RunAllFacts = {
        running: true,
        done: 0,
        total: names.length,
        counts: { pass: 0, pass_with_warnings: 0, fail: 0, error: 0, not_triggered: 0, no_judge: 0 },
        skipped: 0,
        cancelled: false,
        finishedAt: null
      }
      runAlls.set(game.id, s)
      progress(game.id, null, 'run_all', 0, s.total, false)
      changed(game.id)
      try {
        for (const name of names) {
          if (s.cancelled) break
          const data = await loadItemData(game.path, name)
          if (!data || !runEnabled(data.def, data.inputs.length) || headless.has(key(game.id, name))) {
            s.skipped++
          } else {
            s.counts[await runItem(game, godot, data, 'run_all')]++
          }
          s.done++
          progress(game.id, null, 'run_all', s.done, s.total, false)
          changed(game.id)
        }
      } catch (error) {
        return fail(error)
      } finally {
        s.running = false
        s.finishedAt = new Date().toISOString()
        progress(game.id, null, 'run_all', s.done, s.total, true)
        changed(game.id, true)
      }
      return { ok: true }
    },

    cancelRunAll(gameId: string): ActionResult {
      const s = runAlls.get(gameId)
      if (s?.running) s.cancelled = true
      return { ok: true }
    },

    getInput(game: GymGame, item: string, name: string) {
      return getInput(game.path, item, name)
    },

    async forkInput(game: GymGame, item: string, name: string, frame: number, presses: InputPress[], hash: string) {
      const result = await forkInput(game.path, item, name, frame, presses, hash)
      if (result.ok) changed(game.id)
      return result
    },

    async runInput(game: GymGame, item: string, name: string, presses: InputPress[], hash: string): Promise<GymInputRunResult> {
      const k = key(game.id, item)
      if (headless.has(k)) return fail('검사 중')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      headless.set(k, { activity: 'auto', done: 0, total: 1, checkingInput: null })
      try {
        const source = await getInput(game.path, item, name)
        if (!source.ok) return source
        const draft = await temporaryInput(source.input, checkInputEdit(source, presses, hash))
        try {
          const out = await runHeadless({ godot, gamePath: game.path, item, inputPath: draft.file, outPath: draft.out })
          if (out.error) return fail(out.error.line)
          return out.result ? { ok: true, result: out.result, outcome: out.outcome, logCounts: out.logCounts } : fail('Godot 실행 결과가 없습니다.')
        } finally {
          await draft.cleanup()
        }
      } catch (error) {
        return fail(error)
      } finally {
        headless.delete(k)
      }
    },

    async replayInput(game: GymGame, item: string, name: string, frame: number, presses: InputPress[], hash: string): Promise<ActionResult> {
      if (window) return fail('창이 열려 있습니다.')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      window = { gameId: game.id, item, activity: 'replay' }
      let draft: Awaited<ReturnType<typeof temporaryInput>> | undefined
      let started = false
      try {
        const source = await getInput(game.path, item, name)
        if (!source.ok) return source
        if (!Number.isSafeInteger(frame) || frame >= source.maxFrames) return fail(`이 장면은 게임 프레임 ${source.maxFrames - 1}까지 실행합니다.`)
        const edited = checkInputEdit(source, presses, hash, frame)
        const addon = await readFile(join(game.path, 'addons', 'gym', 'gym.gd'), 'utf8').catch(() => '')
        if (!addon.includes('"gym-start-frame"')) return fail('고른 프레임에서 열려면 게임의 addons/gym을 최신 버전으로 바꾸세요.')
        draft = await temporaryInput(source.input, edited)
        const { cleanup } = draft
        const handle = await openWindow(godot, { gamePath: game.path, item, mode: 'replay', input: draft.file, startFrame: frame })
        started = true
        changed(game.id)
        void handle.exited.then(() => {
          window = null
          changed(game.id)
          return cleanup()
        }).catch(console.error)
        return { ok: true }
      } catch (error) {
        return fail(error)
      } finally {
        if (!started) {
          window = null
          await draft?.cleanup().catch(console.error)
        }
      }
    },

    async replay(game: GymGame, item: string, inputName: string): Promise<ActionResult> {
      if (window) return fail('창이 열려 있습니다.')
      const godot = godotOf(game)
      if (!godot) return fail(NO_GODOT)
      if (!isInputOf(item, inputName) || !existsSync(paths.input(game.path, inputName))) return fail('저장한 입력을 찾을 수 없습니다.')
      window = { gameId: game.id, item, activity: 'replay' }
      let handle
      try {
        handle = await openWindow(godot, { gamePath: game.path, item, mode: 'replay', input: paths.input(game.path, inputName) })
      } catch (err) {
        window = null
        return fail(`Godot을 실행하지 못했습니다: ${errorMessage(err)}`)
      }
      changed(game.id)
      void handle.exited.then(() => {
        window = null
        changed(game.id)
      })
      return { ok: true }
    },

    async deleteInput(game: GymGame, item: string, inputName: string, trash: (path: string) => Promise<void>): Promise<ActionResult> {
      if (!isInputOf(item, inputName)) return fail('저장한 입력 이름을 확인하세요.')
      const file = paths.input(game.path, inputName)
      if (!existsSync(file)) return { ok: true }
      try {
        await trash(file)
      } catch (error) {
        return fail(error)
      }
      changed(game.id, true)
      return { ok: true }
    },

    async setJudgment(game: GymGame, item: string, session: string, verdict: Verdict | null, memo: string): Promise<ActionResult> {
      try {
        await upsertGymJudgment(game.path, item, session, verdict, memo, new Date().toISOString())
      } catch (error) {
        return fail(error)
      }
      changed(game.id, true)
      return { ok: true }
    },

    /** Creates gym/<name>.tscn + .gd; an editor launch failure is reported alongside the created item. */
    async newItem(game: GymGame, name: string, displayName: string): Promise<NewItemResult> {
      if (typeof name !== 'string' || !/^[A-Za-z0-9_]+$/.test(name)) return fail('이름은 영문, 숫자, _만 씁니다.')
      if (typeof displayName !== 'string' || !displayName.trim()) return fail('검사 장면 이름을 적으세요.')
      const templatesDir = join(game.path, 'addons', 'gym', 'templates')
      const templates = (await readdir(templatesDir).catch(() => [])).filter((f) => f.endsWith('.txt'))
      if (!templates.length) return fail('gym 애드온에 템플릿이 없습니다.')
      // `item.tscn.txt` → `gym/<name>.tscn`
      const targets = templates.map((f) => ({ src: join(templatesDir, f), dest: join(paths.gym(game.path), name + f.slice(0, -4).replace(/^[^.]*/, '')) }))
      if (existsSync(paths.scene(game.path, name)) || targets.some((t) => existsSync(t.dest))) return fail('이미 있는 이름입니다.')
      const created: string[] = []
      try {
        await mkdir(paths.gym(game.path), { recursive: true })
        for (const { src, dest } of targets) {
          const template = await readFile(src, 'utf8')
          const file = await open(dest, 'wx')
          created.push(dest)
          try {
            const text = template.replaceAll('{{NAME}}', name)
            await file.writeFile(dest === paths.scene(game.path, name) ? withSceneDisplayName(text, displayName.trim()) : text, 'utf8')
          } finally {
            await file.close()
          }
        }
      } catch (error) {
        await Promise.allSettled(created.map((file) => rm(file, { force: true })))
        if (error instanceof Error && Reflect.get(error, 'code') === 'EEXIST') return fail('이미 있는 이름입니다.')
        return fail(error)
      }
      changed(game.id)
      const godot = godotOf(game)
      if (!godot) return { ok: true, message: NO_GODOT }
      try {
        await openEditor(godot, game.path, `res://gym/${name}.tscn`, waiting => ctx.emit(EVENTS.godotImportWait, { gameId: game.id, waiting }))
      } catch (err) {
        return { ok: true, message: `Godot을 실행하지 못했습니다: ${errorMessage(err)}` }
      }
      return { ok: true, message: null }
    },

    async log(game: GymGame, item: string, runId: string): Promise<string[]> {
      const meta = await readJson(paths.runMeta(game.path, item, runId))
      if (typeof meta !== 'object' || meta === null || !('log' in meta) || !Array.isArray(meta.log)) return []
      return meta.log.filter((l): l is string => typeof l === 'string')
    }
  }
}

/** `coyote_time-1` belongs to `coyote_time` (also keeps paths inside gym/inputs). */
function isInputOf(item: string, inputName: string): boolean {
  return validItemName(item) && typeof inputName === 'string' && inputName.startsWith(`${item}-`) && /^\d+$/.test(inputName.slice(item.length + 1))
}

export type GymService = ReturnType<typeof createGymService>

const services = new WeakMap<Pick<MainContext, 'emit'>, GymService>()
export function gymServiceFor(ctx: Pick<MainContext, 'emit'>): GymService {
  const current = services.get(ctx)
  if (current) return current
  const gym = createGymService(ctx)
  services.set(ctx, gym)
  return gym
}
