import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ATTEMPT_LABEL, changedEffects, EXPERIMENT_LABEL, parseBundle } from '../../../shared/experiments'
import { bundleOf, effectDefinition, preserveSkillSounds, skillDefinition } from '../../../shared/playAssets'
import { skillSoundIds } from '../../../shared/skillFeedback'
import type { AppControlReply, AttemptView, StageTarget } from '../../../shared/types'
import { listPlayAssets } from '../../assets/playAssets'
import { getCharacter } from '../../assets/scan'
import { listSounds } from '../../assets/sounds'
import { addFeedback, attemptDir, createExperiment, getExperiment, listExperiments, saveRequest } from '../../gym/experiments'
import { writeJsonAtomic } from '../../workbench'
import { gameOf, ok, Refusal, type Handlers, type OpsDeps } from './context'
import { effectsOf, motionFrames, skillProblems } from './references'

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

export function experimentsHandlers(deps: OpsDeps): Pick<Handlers, 'list_experiments' | 'get_experiment' | 'create_experiment' | 'request_attempt' | 'get_attempt' | 'mark_attempt' | 'save_attempt_result' | 'add_feedback' | 'open_attempt' | 'control_playback' | 'capture_attempt'> {
  return {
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
      const list = listPlayAssets(game.path)
      const entry = list.skills.find((item) => item.id === skillId)
      if (!entry?.skill) throw new Refusal('unknown-skill', entry ? `스킬 ${skillId}를 읽을 수 없습니다: ${entry.problem}` : `스킬 ${skillId}가 없습니다.`, 'list_effects_skills로 스킬 ID를 확인하세요.')
      const effects = effectsOf(list)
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
      const changedEffect = changedEffects(start.bundle.effects, result.effects)
      if (changedEffect) throw new Refusal('changed-effects', changedEffect, '이펙트 정의는 input.bundle 그대로 두고 스킬 값만 고쳐 다시 호출하세요.')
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
}
