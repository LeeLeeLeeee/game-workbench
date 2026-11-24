import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ATTEMPT_LABEL, EXPERIMENT_LABEL, parseBundle } from '../../shared/experiments'
import type { McpToolName } from '../../shared/mcpCatalog'
import { parseToolArgs, type ToolArgs } from '../../shared/mcpSchemas'
import { bundleOf, effectDefinition, effectLayers, parseEffect, parseSkill, preserveSkillSounds, skillDefinition, skillIssues, STYLE_LABEL, withEffectLayers, type EffectFile, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import type { AppControlCommand, AppControlReply, AttemptView, GameEntry, StageTarget } from '../../shared/types'
import { createEffect, createSkill, listPlayAssets, saveEffect, saveSkill } from '../assets/playAssets'
import { bakeEffect } from '../assets/effectBake'
import { listSounds } from '../assets/sounds'
import { getCharacter, listCharacters } from '../assets/scan'
import { CheckConflict, writeSkillChecks } from '../gym/checks'
import { addFeedback, attemptDir, createExperiment, getExperiment, listExperiments, saveRequest } from '../gym/experiments'
import { saveAgentInput } from '../gym/inputs'
import { createGymService, type GymGame, type GymService } from '../gym/service'
import { proposeSkillCases, runSkillCases } from '../gym/skillAgent'
import { proposeSkillBoxes, skillBoxParts } from '../gym/skillBoxProposal'
import { readSettings, writeJsonAtomic } from '../workbench'
import type { ToolOutcome } from './bridge'
import { skillSoundIds } from '../../shared/skillFeedback'

// One handler per Workbench MCP tool. Every call is parsed with the tool's schema first, then goes through the same
// domain functions as the app's IPC (path checks, atomic writes, reference rules). Attempt progress and results run
// tools/gym/gym.py with fixed arguments, so the agent contract has one implementation. Nothing here adopts an attempt,
// applies a result to a skill or registers an asset: those stay the user's actions in the app.

export interface OpsDeps {
  games: () => GameEntry[]
  /** Repository root (tools/gym/gym.py lives here). */
  repo: string
  python: string
  appVersion: string
  renderer: (command: AppControlCommand, timeoutMs?: number) => Promise<AppControlReply>
  /** Shows the app window without stealing focus (restores it when minimized). */
  reveal: () => void
  /** The whole window as PNG base64; null when it cannot be captured (minimized, hidden). */
  captureWindow: () => Promise<string | null>
  gym?: GymService
  gymGodot?: (game: GameEntry) => string | null
}

class Refusal extends Error {
  constructor(readonly code: string, message: string, readonly hint?: string) {
    super(message)
  }
}

const ok = (result: unknown, image?: string | null): ToolOutcome => image ? { ok: true, result, image: { data: image, mimeType: 'image/png' } } : { ok: true, result }

function gameOf(deps: OpsDeps, gameId: string): GameEntry {
  const game = deps.games().find((entry) => entry.id === gameId)
  if (!game) throw new Refusal('unknown-game', `등록되지 않은 게임 ID입니다: ${gameId}`, 'workbench_status의 games[].id를 쓰세요. 새 게임은 앱의 게임 추가로 등록합니다.')
  if (!existsSync(game.path)) throw new Refusal('missing-game', `게임 폴더가 없습니다: ${game.path}`, '앱의 게임 설정에서 폴더를 다시 고르세요.')
  return game
}

/** Frame counts per character/motion, read once per call. */
function motionFrames(gamePath: string): (character: string, motion: string) => number | null {
  const cache = new Map<string, Map<string, number> | null>()
  return (character, motion) => {
    if (!cache.has(character)) {
      const view = getCharacter(gamePath, character)
      cache.set(character, view ? new Map(view.motions.map((item) => [item.name, item.sheet.frameCount])) : null)
    }
    return cache.get(character)?.get(motion) ?? null
  }
}

function effectsOf(gamePath: string): Map<string, EffectFile> {
  return new Map(listPlayAssets(gamePath).effects.flatMap((entry) => entry.effect ? [[entry.id, entry.effect] as const] : []))
}

/** Character/motion presence plus the skill rules against those frames and the given effects. */
function skillProblems(skill: SkillFile, frames: (character: string, motion: string) => number | null, effects: ReadonlyMap<string, EffectFile>): string[] {
  const count = frames(skill.character, skill.motion)
  const missing = count === null ? [`캐릭터 ${skill.character}의 동작 ${skill.motion}을 찾을 수 없습니다(list_characters로 확인).`] : []
  return [...missing, ...skillIssues(skill, count, effects)]
}

function experimentOf(gamePath: string, repo: string, experimentId: string): ReturnType<typeof getExperiment> {
  try {
    return getExperiment(gamePath, repo, experimentId)
  } catch (error) {
    throw new Refusal('unknown-experiment', `실험을 읽을 수 없습니다: ${error instanceof Error ? error.message : String(error)}`, 'list_experiments로 실험 ID를 확인하세요.')
  }
}

function attemptOf(view: ReturnType<typeof getExperiment>, attemptId: string): AttemptView {
  const attempt = view.attempts.find((item) => item.record.id === attemptId)
  if (!attempt) throw new Refusal('unknown-attempt', `실험 ${view.experiment.id}에 시도 ${attemptId}이 없습니다.`, 'get_experiment로 시도 ID를 확인하세요.')
  return attempt
}

function runGym(deps: OpsDeps, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(deps.python, [join(deps.repo, 'tools', 'gym', 'gym.py'), ...args], { timeout: 30_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const reason = String(stderr).trim() || (Reflect.get(error, 'code') === 'ENOENT' ? `${deps.python}을 찾을 수 없습니다.` : error.message)
        reject(new Refusal('gym-tool', reason.replace(/^오류:\s*/, ''), 'get_attempt로 이 시도의 상태와 저장된 결과가 있는지 확인하세요. 결과가 이미 있으면 덮어쓸 수 없으니 request_attempt(fromAttempt)로 새 시도를 만드세요.'))
        return
      }
      resolve(String(stdout).trim())
    })
  })
}

function attemptSummary(view: ReturnType<typeof getExperiment>, attempt: AttemptView): Record<string, unknown> {
  return {
    id: attempt.record.id, n: attempt.record.n, from: attempt.record.from, state: attempt.state, stateLabel: ATTEMPT_LABEL[attempt.state],
    adopted: view.experiment.adopted === attempt.record.id, summary: attempt.record.summary,
    request: attempt.input?.request ?? null,
    agent: attempt.agent ? { status: attempt.agent.status, reason: attempt.agent.reason } : null,
    result: attempt.result ? { summary: attempt.result.summary, changes: attempt.result.changes.map((change) => ({ animFrame: change.frame, text: change.text })), savedAt: attempt.result.savedAt } : null,
    resultProblem: attempt.resultProblem, changedFiles: attempt.changedFiles, adoptBlock: attempt.adoptBlock,
    feedback: attempt.record.feedback.map((item) => ({ text: item.text, animFrame: item.frame, timeMs: item.timeMs, phase: item.phase, by: item.source === 'agent' ? 'AI' : '사용자', at: item.at }))
  }
}

function nextFor(attempt: AttemptView): string {
  switch (attempt.state) {
    case 'waiting': return 'get_attempt로 input.bundle을 받아 mark_attempt(working) 뒤 고친 묶음을 save_attempt_result로 저장하세요.'
    case 'working': return '고친 묶음을 save_attempt_result로 저장하세요. 못 하면 mark_attempt(failed, reason).'
    case 'review': return 'capture_attempt로 시작·맞기 직전·맞는 순간·정지 직후·끝을 직접 보고, open_attempt로 사용자에게 보여주세요. 채택과 스킬 반영은 사용자가 앱에서 합니다.'
    case 'failed':
    case 'invalid':
    case 'rejected': return 'request_attempt(fromAttempt)로 새 시도를 만드세요. 이 시도는 기록으로 남습니다.'
    default: return '채택된 시도입니다. 더 다듬으려면 request_attempt(fromAttempt)로 새 시도를 만드세요.'
  }
}

/** Experiment/attempt exist, are staging, and have what `show` asks for. */
function checkTarget(deps: OpsDeps, target: StageTarget): { view: ReturnType<typeof getExperiment>; attempt: AttemptView; warnings: string[] } {
  const game = gameOf(deps, target.gameId)
  const view = experimentOf(game.path, deps.repo, target.experimentId)
  if (view.experiment.kind !== 'staging') throw new Refusal('unsupported', '로직 검사 실험에는 앱 미리보기 무대가 없습니다.', '로직 검사 화면에서 Godot로 실행해 확인하세요.')
  const attempt = attemptOf(view, target.attemptId)
  if (!attempt.input) throw new Refusal('invalid-attempt', attempt.resultProblem ?? '이 시도의 입력을 읽을 수 없습니다.', '새 시도를 만드세요.')
  if (target.show === 'result' && !attempt.result?.bundle) {
    throw new Refusal('no-result', `시도 ${attempt.record.n}에는 아직 결과가 없습니다.`, "show: 'input'으로 시작 입력을 보거나 save_attempt_result로 결과를 저장하세요.")
  }
  if (target.show === 'attempt') {
    if (!target.compareAttempt || target.compareAttempt === target.attemptId) throw new Refusal('bad-target', "show: 'attempt'에는 다른 시도의 compareAttempt가 필요합니다.")
    const other = attemptOf(view, target.compareAttempt)
    if (!other.result?.bundle) throw new Refusal('no-result', `시도 ${other.record.n}에는 결과가 없어 비교할 수 없습니다.`)
  }
  const warnings = attempt.changedFiles.length ? [`결과가 쓰는 파일이 저장 뒤 바뀌어 지금 그림은 저장 당시와 다를 수 있습니다: ${attempt.changedFiles.join(', ')}`] : []
  return { view, attempt, warnings }
}

const targetOf = (args: { gameId: string; experimentId: string; attemptId: string; show: StageTarget['show']; compareAttempt?: string }): StageTarget =>
  ({ gameId: args.gameId, experimentId: args.experimentId, attemptId: args.attemptId, show: args.show, compareAttempt: args.show === 'attempt' ? args.compareAttempt ?? null : null })

function fromRenderer(reply: AppControlReply): Extract<AppControlReply, { ok: true }> {
  if (!reply.ok) throw new Refusal(reply.code, reply.message, reply.hint)
  return reply
}

/**
 * Before an existing effect/skill file is replaced: the user must not be editing it in the app. When the screen state
 * cannot be read, the overwrite is refused too (fail closed); reads and new files do not need this.
 */
async function ensureNotEditing(deps: OpsDeps, key: string, what: '이펙트' | '스킬'): Promise<void> {
  const reply = await deps.renderer({ kind: 'state' }, 5000)
  if (!reply.ok) {
    throw new Refusal('screen-unknown', `앱 화면 상태를 확인하지 못해 기존 ${what} 파일을 덮어쓰지 않았습니다: ${reply.message}`,
      `앱 창이 열려 있는지 확인하고 다시 시도하세요. 새 ${what} 만들기와 조회는 지금도 할 수 있습니다.`)
  }
  const editing = reply.screen.unsaved.find((item) => item.startsWith(`${key} `))
  if (editing) throw new Refusal('user-editing', `사용자가 앱에서 이 ${what} 편집 중이며 저장하지 않은 변경이 있습니다: ${editing}`, '사용자에게 저장하거나 되돌린 뒤 다시 요청해 달라고 하세요.')
}

type Handlers = { [T in McpToolName]: (args: ToolArgs<T>) => Promise<ToolOutcome> }

export function createToolHandler(deps: OpsDeps): (tool: McpToolName, raw: unknown) => Promise<ToolOutcome> {
  const gym = deps.gym ?? createGymService({ emit: () => {} })
  const gymGame = (id: string): GymGame => {
    const game = gameOf(deps, id)
    return { id, name: game.name, path: game.path, godot: deps.gymGodot?.(game) ?? null, view: readSettings(game.path).view }
  }
  const handlers: Handlers = {
    workbench_status: async () => {
      const reply = await deps.renderer({ kind: 'state' }, 5000)
      return ok({
        app: { running: true, version: deps.appVersion },
        games: deps.games().map((game) => ({ id: game.id, name: game.name, path: game.path, folderExists: existsSync(game.path) })),
        screen: reply.ok ? reply.screen : null,
        screenProblem: reply.ok ? null : reply.message,
        next: '게임을 고른 뒤 list_characters·list_effects_skills·list_experiments로 먼저 조회하세요. 채택·스킬 반영·등록은 사용자가 앱에서 합니다.'
      })
    },

    list_characters: async ({ gameId }) => {
      const game = gameOf(deps, gameId)
      const list = listCharacters(game.path)
      const characters = list.characters.map((row) => {
        const view = getCharacter(game.path, row.name)
        return {
          name: row.name, displayName: row.displayName ?? row.name, kind: row.kind,
          motions: (view?.motions ?? []).map((motion) => ({
            name: motion.name, frameWidth: motion.sheet.frameWidth, frameHeight: motion.sheet.frameHeight, frameCount: motion.sheet.frameCount,
            durationsMs: motion.durations ?? null, fps: motion.durations ? null : motion.fps, loop: motion.loop ?? true,
            intents: (motion.frameIntents ?? []).map((item, index) => ({ animFrame: index + 1, intent: item.intent, next: item.next }))
          }))
        }
      })
      return ok({ gameId, characterDir: list.characterDir, characters, next: '스킬의 hitFrame 등 파일 형식 프레임은 0부터, intents의 animFrame은 1부터입니다.' })
    },

    list_effects_skills: async ({ gameId }) => {
      const game = gameOf(deps, gameId)
      const list = listPlayAssets(game.path)
      const effects = effectsOf(game.path)
      const frames = motionFrames(game.path)
      return ok({
        gameId,
        sounds: list.sounds ?? [],
        effects: list.effects.map((entry) => ({
          id: entry.id, name: entry.effect?.name ?? entry.id, style: entry.effect?.style ?? null, styleLabel: entry.effect ? STYLE_LABEL[entry.effect.style] : null,
          problem: entry.problem, usedBy: entry.usedBy, hasSheet: entry.sheetImage !== null, file: `${entry.dir}/effect.json`, definition: entry.effect ? effectDefinition(entry.effect) : null
        })),
        skills: list.skills.map((entry) => ({
          id: entry.id, name: entry.skill?.name ?? entry.id, character: entry.skill?.character ?? null, motion: entry.skill?.motion ?? null,
          problem: entry.problem, missingEffects: entry.missing, missingSounds: entry.missingSounds ?? [], issues: entry.skill ? skillProblems(entry.skill, frames, effects) : [], file: `${entry.dir}/skill.json`, definition: entry.skill
        }))
      })
    },

    save_effect: async ({ gameId, effect }) => {
      const game = gameOf(deps, gameId)
      const list = listPlayAssets(game.path)
      const existing = effect.id ? list.effects.find((entry) => entry.id === effect.id) : undefined
      if (effect.id && !existing) throw new Refusal('unknown-effect', `이펙트 ${effect.id}가 없습니다.`, '새로 만들려면 id를 빼세요.')
      if (existing?.effect?.version === 1) throw new Refusal('legacy-effect', '옛 형식 이펙트는 복제본에서 고칠 수 있습니다.')
      if (existing && !('layers' in effect) && existing.effect?.version === 2 && (existing.effect.layers.length !== 1 || existing.effect.style === 'sheet')) {
        throw new Refusal('invalid', '기존 층을 편집하려면 v2의 layers 전체를 보내세요.')
      }
      const parsed = parseEffect({ version: 1, ...effect, id: effect.id ?? 'new' })
      if (!parsed.ok) throw new Refusal('invalid', parsed.problems.join(' · '))
      const next = withEffectLayers(parsed.value, [...effectLayers(parsed.value)])
      const warnings = next.layers.flatMap((layer) => [
        ...(layer.trigger !== 'inherit' && layer.trigger.kind === 'motion' ? [`${layer.id}: 동작 사건은 시전·명중 기준으로 미리 재생합니다.`] : []),
        ...(layer.colorRamp?.some(({ color }) => typeof color !== 'string' && color.palette !== 'game')
          ? [`${layer.id}: 공격자·피격자 팔레트는 재생할 때 확인합니다.`] : [])
      ])
      if (existing) {
        await ensureNotEditing(deps, `effect:${existing.id}`, '이펙트')
        // A new style must still fit every skill that references this effect.
        const frames = motionFrames(game.path)
        const after = new Map(effectsOf(game.path)).set(existing.id, next)
        const broken = list.skills.flatMap((entry) => entry.skill && entry.skill.effects.some((item) => item.effect === existing.id)
          ? skillIssues(entry.skill, frames(entry.skill.character, entry.skill.motion), after).map((issue) => `${entry.skill?.name}: ${issue}`) : [])
        if (broken.length) throw new Refusal('breaks-skills', `이 변경은 이 이펙트를 쓰는 스킬의 규칙에 맞지 않습니다: ${broken.join(' · ')}`)
      }
      const saved = existing ? saveEffect(game.path, next, false) : createEffect(game.path, next)
      if (!saved.ok) throw new Refusal('save-failed', saved.message)
      const path = `assets/effects/${saved.id}/effect.json`
      const sha256 = createHash('sha256').update(readFileSync(join(game.path, path))).digest('hex')
      return ok({ id: saved.id, created: !existing, path, file: path, version: 2, sha256, warnings, usedBy: existing?.usedBy ?? [],
        next: existing ? '이 이펙트를 참조한 스킬은 바뀐 정의를 읽습니다. 진행 중인 실험 시도의 묶음은 저장 당시 사본이라 바뀌지 않습니다.' : 'save_skill로 스킬에 참조를 추가하세요.' })
    },

    bake_effect: async ({ gameId, ...input }) => {
      const result = bakeEffect(gameOf(deps, gameId).path, input)
      if (!result.ok) throw new Refusal('bake-failed', result.message)
      const { effectId, sourceHash, layers, warnings } = result.record
      return ok({ effectId, sourceHash, layers, warnings })
    },

    save_skill: async ({ gameId, skill }) => {
      const game = gameOf(deps, gameId)
      const list = listPlayAssets(game.path)
      const existing = skill.id ? list.skills.find((entry) => entry.id === skill.id) : undefined
      if (skill.id && !existing) throw new Refusal('unknown-skill', `스킬 ${skill.id}가 없습니다.`, '새로 만들려면 id를 빼세요.')
      const { id, ...body } = skill
      const draft = { ...body, version: 2, id: id ?? 'new', sounds: body.sounds ?? existing?.skill?.sounds }
      const parsed = parseSkill(draft)
      if (!parsed.ok) throw new Refusal('invalid', parsed.problems.join(' · '))
      const problems = skillProblems(parsed.value, motionFrames(game.path), effectsOf(game.path))
      const knownSounds = new Set(listSounds(game.path).filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
      problems.push(...skillSoundIds(parsed.value).filter((id) => !knownSounds.has(id)).map((id) => `소리 파일이 없습니다: ${id}`))
      if (problems.length) throw new Refusal('invalid', problems.join(' · '))
      if (existing) await ensureNotEditing(deps, `skill:${existing.id}`, '스킬')
      const saved = existing ? saveSkill(game.path, parsed.value) : createSkill(game.path, parsed.value)
      if (!saved.ok) throw new Refusal('save-failed', saved.message)
      const path = `assets/skills/${saved.id}/skill.json`
      const sha256 = createHash('sha256').update(readFileSync(join(game.path, path))).digest('hex')
      return ok({ id: saved.id, created: !existing, path, file: path, version: 2, sha256, warnings: [] })
    },

    propose_skill_boxes: async ({ gameId, skillId, ...selection }) => {
      const game = gameOf(deps, gameId)
      const skill = listPlayAssets(game.path).skills.find((entry) => entry.id === skillId)?.skill
      if (!skill) throw new Refusal('unknown-skill', '저장한 스킬을 찾지 못했습니다.')
      const parts = skillBoxParts(game.path, skill)
      if (!parts.ok) throw new Refusal('invalid', parts.message)
      const result = proposeSkillBoxes(game.path, { skill, ...selection })
      if (!result.ok) throw new Refusal('invalid', result.message)
      return ok({ ...parts.parts, frames: result.frames })
    },

    propose_skill_cases: async ({ gameId, ...args }) => {
      const result = proposeSkillCases(gymGame(gameId), args)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    save_skill_checks: async ({ gameId, skillId, checks, baseSha256 }) => {
      const result = writeSkillChecks(gameOf(deps, gameId).path, skillId, checks, baseSha256)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    run_skill_cases: async ({ gameId, ...args }) => {
      const result = await runSkillCases(gymGame(gameId), deps.repo, args)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    save_input: async ({ gameId, ...args }) => {
      const result = await saveAgentInput(gameOf(deps, gameId).path, args)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    run_gym: async ({ gameId, item, input }) => ok(await gym.runAgent(gymGame(gameId), item, input)),

    capture_gym_frames: async ({ gameId, item, runId, frames }) =>
      ok(await gym.captureAgentFrames(gymGame(gameId), item, runId, frames)),

    list_experiments: async ({ gameId, includeArchived }) => {
      const game = gameOf(deps, gameId)
      const rows = listExperiments(game.path).filter((row) => includeArchived || !row.archived)
      return ok({ gameId, experiments: rows.map((row) => ({ ...row, stateLabel: EXPERIMENT_LABEL[row.state] })) })
    },

    get_experiment: async ({ gameId, experimentId }) => {
      const game = gameOf(deps, gameId)
      const view = experimentOf(game.path, deps.repo, experimentId)
      const { experiment } = view
      return ok({
        experiment: { id: experiment.id, name: experiment.name, kind: experiment.kind, target: experiment.target, archived: experiment.archived, adopted: experiment.adopted, createdAt: experiment.createdAt, updatedAt: experiment.updatedAt },
        attempts: view.attempts.map((attempt) => attemptSummary(view, attempt)),
        next: view.attempts.length ? nextFor(view.attempts[view.attempts.length - 1]) : 'request_attempt로 첫 요청을 저장하세요.'
      })
    },

    create_experiment: async ({ gameId, name, skillId, target, attackerFacesLeft, scene, seed, request }) => {
      const game = gameOf(deps, gameId)
      const entry = listPlayAssets(game.path).skills.find((item) => item.id === skillId)
      if (!entry?.skill) throw new Refusal('unknown-skill', entry ? `스킬 ${skillId}를 읽을 수 없습니다: ${entry.problem}` : `스킬 ${skillId}가 없습니다.`, 'list_effects_skills로 스킬 ID를 확인하세요.')
      const effects = effectsOf(game.path)
      const problems = skillProblems(entry.skill, motionFrames(game.path), effects)
      if (problems.length) throw new Refusal('invalid-skill', `스킬을 재생할 수 없습니다: ${problems.join(' · ')}`, 'save_skill로 먼저 고치세요.')
      const victim = getCharacter(game.path, target.name)
      if (!victim) throw new Refusal('unknown-character', `피격자 캐릭터 ${target.name}가 없습니다.`, 'list_characters로 이름을 확인하세요.')
      const names = victim.motions.map((motion) => motion.name)
      const motion = target.motion ?? ['idle', '기준그림'].find((item) => names.includes(item)) ?? names[0]
      if (!motion || !names.includes(motion)) throw new Refusal('unknown-motion', `${target.name}에 동작 ${target.motion ?? ''}이 없습니다: ${names.join(', ')}`)
      const created = createExperiment(game.path, {
        name, kind: 'staging', targetLabel: `스킬 ${entry.skill.name}`, scene: null, importedFrom: null,
        staging: { bundle: bundleOf(entry.skill, effects), conditions: { target: { name: target.name, motion, facesLeft: target.facesLeft }, attackerFacesLeft, scene, seed } }
      })
      if (!created.ok) throw new Refusal('save-failed', created.message)
      let attemptId: string | null = null
      if (request && (request.want.trim() || request.problem.trim())) {
        const saved = saveRequest(game.path, deps.repo, created.id, request, null)
        if (!saved.ok) throw new Refusal('save-failed', `실험은 만들었지만 요청을 저장하지 못했습니다: ${saved.message}`)
        attemptId = saved.id
      }
      return ok({ experimentId: created.id, attemptId, target: { name: target.name, motion },
        next: attemptId ? 'get_attempt로 input.bundle을 받아 작업하세요.' : 'request_attempt로 첫 요청을 저장하세요.' })
    },

    request_attempt: async ({ gameId, experimentId, request, fromAttempt }) => {
      const game = gameOf(deps, gameId)
      experimentOf(game.path, deps.repo, experimentId)
      const saved = saveRequest(game.path, deps.repo, experimentId, request, fromAttempt ?? null)
      if (!saved.ok) throw new Refusal('save-failed', saved.message)
      const dir = attemptDir(game.path, experimentId, saved.id)
      return ok({ attemptId: saved.id, dir, state: 'waiting', next: 'get_attempt로 input.bundle(이전 결과와 피드백을 이어받은 묶음)을 받고 mark_attempt(working) 뒤 작업하세요.' })
    },

    get_attempt: async ({ gameId, experimentId, attemptId }) => {
      const game = gameOf(deps, gameId)
      const view = experimentOf(game.path, deps.repo, experimentId)
      const attempt = attemptOf(view, attemptId)
      const input = attempt.input
      return ok({
        experiment: { id: view.experiment.id, name: view.experiment.name, kind: view.experiment.kind, adopted: view.experiment.adopted },
        attempt: attemptSummary(view, attempt),
        input: input ? {
          base: input.base, inheritedFeedback: input.feedback.map((item) => ({ text: item.text, animFrame: item.frame, phase: item.phase, by: item.source === 'agent' ? 'AI' : '사용자' })),
          bundle: input.staging?.bundle ?? null, conditions: input.staging?.conditions ?? null, inputHash: input.inputHash
        } : null,
        resultBundle: attempt.result?.bundle ?? null,
        dir: attemptDir(game.path, experimentId, attemptId),
        next: nextFor(attempt)
      })
    },

    mark_attempt: async ({ gameId, experimentId, attemptId, status, reason }) => {
      const game = gameOf(deps, gameId)
      const view = experimentOf(game.path, deps.repo, experimentId)
      attemptOf(view, attemptId)
      if (status === 'failed' && !reason.trim()) throw new Refusal('bad-request', '실패로 남기려면 reason이 필요합니다.')
      const dir = attemptDir(game.path, experimentId, attemptId)
      const message = await runGym(deps, status === 'working' ? ['start', dir] : ['fail', dir, '--reason', reason.trim()])
      const attempt = attemptOf(experimentOf(game.path, deps.repo, experimentId), attemptId)
      return ok({ attemptId, state: attempt.state, stateLabel: ATTEMPT_LABEL[attempt.state], tool: message, next: nextFor(attempt) })
    },

    save_attempt_result: async ({ gameId, experimentId, attemptId, summary, changes, bundle }) => {
      const game = gameOf(deps, gameId)
      const view = experimentOf(game.path, deps.repo, experimentId)
      const attempt = attemptOf(view, attemptId)
      if (view.experiment.kind !== 'staging') throw new Refusal('unsupported', '로직 검사 실험의 결과는 이번 버전의 MCP로 저장하지 않습니다.', '시도 폴더의 request.md와 tools/gym/RUNBOOK.md를 따르세요.')
      if (attempt.result || attempt.agent?.status === 'done') throw new Refusal('already-saved', `시도 ${attempt.record.n}에는 이미 결과가 있어 덮어쓰지 않습니다.`, 'request_attempt(fromAttempt)로 새 시도를 만드세요.')
      const start = attempt.input?.staging
      if (!start) throw new Refusal('invalid-attempt', attempt.resultProblem ?? '이 시도의 입력을 읽을 수 없습니다.', '새 시도를 만드세요.')
      const normal = {
        skill: { ...bundle.skill, version: bundle.skill.version ?? start.bundle.skill.version },
        effects: bundle.effects.map((effect) => ({ ...effect, version: effect.version ?? 1 }))
      }
      const parsed = parseBundle(normal)
      if ('problem' in parsed) throw new Refusal('invalid', `묶음을 쓸 수 없습니다: ${parsed.problem}`, '아직 아무것도 저장하지 않았습니다. 고쳐서 다시 호출하세요.')
      const result = { ...parsed.bundle, skill: preserveSkillSounds(parsed.bundle.skill, start.bundle.skill) }
      if (result.skill.character !== start.bundle.skill.character || result.skill.motion !== start.bundle.skill.motion) {
        throw new Refusal('changed-actor', `캐릭터·동작은 시작 입력(${start.bundle.skill.character} ${start.bundle.skill.motion})과 같아야 합니다.`, '이번 버전은 그림·모션을 유지한 채 연출만 고칩니다.')
      }
      const problems = skillProblems(result.skill, motionFrames(game.path), new Map(result.effects.map((effect) => [effect.id, effect])))
      const knownSounds = new Set(listSounds(game.path).filter((entry) => entry.sound && !entry.problem).map((entry) => entry.id))
      problems.push(...skillSoundIds(result.skill).filter((id) => !knownSounds.has(id)).map((id) => `소리 파일이 없습니다: ${id}`))
      if (problems.length) throw new Refusal('invalid', problems.join(' · '), '아직 아무것도 저장하지 않았습니다. 고쳐서 다시 호출하세요.')
      const dir = attemptDir(game.path, experimentId, attemptId)
      const work = join(dir, 'work')
      if (existsSync(work) && (lstatSync(work).isSymbolicLink() || !lstatSync(work).isDirectory())) throw new Refusal('unsafe-path', 'work 폴더가 일반 폴더가 아닙니다.')
      mkdirSync(work, { recursive: true })
      const file = join(work, `mcp-result-${randomUUID().slice(0, 8)}.json`)
      writeJsonAtomic(file, { skill: skillDefinition(result.skill), effects: result.effects.map(effectDefinition) })
      const changeArgs = changes.flatMap((change) => ['--change', change.animFrame ? `${change.animFrame}:${change.text}` : /^\s*\d+\s*:/.test(change.text) ? `· ${change.text}` : change.text])
      await runGym(deps, ['result', dir, '--bundle', file, '--summary', summary, ...changeArgs])
      const after = attemptOf(experimentOf(game.path, deps.repo, experimentId), attemptId)
      if (after.state !== 'review') {
        throw new Refusal('saved-invalid', `결과 파일은 저장됐지만 앱이 이 결과를 쓸 수 없다고 판단했습니다: ${after.resultProblem ?? after.state}`, 'request_attempt(fromAttempt)로 새 시도를 만들어 다시 작업하세요.')
      }
      return ok({ attemptId, state: after.state, stateLabel: ATTEMPT_LABEL[after.state], adoptBlock: after.adoptBlock, next: nextFor(after) })
    },

    add_feedback: async ({ gameId, experimentId, attemptId, text, animFrame, timeMs, phase }) => {
      const game = gameOf(deps, gameId)
      attemptOf(experimentOf(game.path, deps.repo, experimentId), attemptId)
      const saved = addFeedback(game.path, experimentId, attemptId, { text, frame: animFrame ?? null, timeMs: timeMs === undefined ? null : Math.round(timeMs), phase: phase ?? null, source: 'agent' })
      if (!saved.ok) throw new Refusal('save-failed', saved.message)
      return ok({ attemptId, saved: true, next: '이 피드백은 request_attempt(fromAttempt)로 만든 다음 시도에 넘어갑니다.' })
    },

    open_attempt: async (args) => {
      const target = targetOf(args)
      const { warnings } = checkTarget(deps, target)
      deps.reveal()
      const reply = fromRenderer(await deps.renderer({ kind: 'open', target }, 25_000))
      return ok({ screen: reply.screen, stage: reply.stage, timeline: reply.timeline, warnings,
        next: '사용자가 앱에서 같은 화면을 계속 조작할 수 있습니다. 시점별 확인은 capture_attempt로 하세요.' })
    },

    control_playback: async ({ action, loop, speed, timeMs, animFrame }) => {
      const reply = fromRenderer(await deps.renderer({ kind: 'playback', action: action ?? null, loop: loop ?? null, speed: speed ?? null, timeMs: timeMs ?? null, animFrame: animFrame ?? null }))
      return ok({ stage: reply.stage, screen: reply.screen })
    },

    capture_attempt: async (args) => {
      const target = targetOf(args)
      const { warnings } = checkTarget(deps, target)
      if (args.area === 'window') deps.reveal()
      const reply = fromRenderer(await deps.renderer({ kind: 'capture', target, timeMs: args.timeMs ?? null, animFrame: args.animFrame ?? null, moment: args.moment ?? null, area: args.area }, 25_000))
      const png = args.area === 'window' ? await deps.captureWindow() : reply.png
      if (!png) throw new Refusal('capture-failed', '앱 창을 캡처하지 못했습니다(창이 최소화되었거나 가려졌을 수 있음).', "area: 'stage'로 무대만 캡처하거나 앱 창을 화면에 띄운 뒤 다시 시도하세요.")
      return ok({ area: args.area, stage: reply.stage, timeline: reply.timeline, warnings,
        note: '앱 미리보기를 지정 시점에 다시 그린 실제 화면입니다. 게임(Godot)의 판정·물리 결과가 아닙니다.' }, png)
    }
  }

  const run = async (tool: McpToolName, raw: unknown): Promise<ToolOutcome> => {
    const parsed = parseToolArgs(tool, raw)
    if (!parsed.ok) return { ok: false, code: 'bad-arguments', message: `입력이 올바르지 않습니다: ${parsed.problems.join(' · ')}`, hint: '도구 설명의 형식과 범위를 확인하세요. 아무것도 바꾸지 않았습니다.' }
    try {
      // Each handler takes its own tool's arguments; the record type pairs them, TS cannot narrow T here.
      const handler = handlers[tool] as (args: ToolArgs<typeof tool>) => Promise<ToolOutcome>
      return await handler(parsed.value)
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, code: error.code, message: error.message, hint: error.hint }
      if (error instanceof CheckConflict) return { ok: false, code: 'conflict', message: error.message }
      return { ok: false, code: 'internal', message: error instanceof Error ? error.message : String(error) }
    }
  }

  // One tool call at a time, start to finish: a window screenshot cannot pick up the next call's screen, and a result's
  // "no result yet" check and its gym.py write cannot interleave with another call. A failed call releases the queue;
  // everything a call waits on (renderer, gym.py, window capture) has its own time limit.
  let queue: Promise<unknown> = Promise.resolve()
  return (tool, raw) => {
    const result = queue.then(() => run(tool, raw), () => run(tool, raw))
    queue = result.catch(() => undefined)
    return result
  }
}
