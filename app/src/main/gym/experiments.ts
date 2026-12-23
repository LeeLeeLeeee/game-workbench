import { combatSceneProblems, type CombatScene } from '../../shared/combat'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import {
  adoptBlock, attemptState, attemptSummary, ATTEMPT_ID, checkResult, EXPERIMENT_ID, experimentState, inputHashSource, parseBundle, parseExperiment, proposalBase,
  type AgentStatus, type AttemptInput, type AttemptResult, type ExperimentFile, type ExperimentRequest, type ExperimentNote, type FileRef, type StagingStart
} from '../../shared/experiments'
import { canonical, mergeSkillChanges, sameValue, skillEffectIds, type EffectFile, type PlayBundle } from '../../shared/playAssets'
import type { ActionResult, AttemptView, ExperimentRow, ExperimentView, NewExperiment, PlaySaveResult, RunAfter } from '../../shared/types'
import { createEffect, createSkill, deleteEffect, listPlayAssets, saveSkill } from '../assets/playAssets'
import { soundFiles } from '../assets/sounds'
import { readSkillNames } from '../assets/skillNames'
import { readSettings, writeJsonAtomic } from '../workbench'
import { GYM_COMMANDS, type AgentLaunch } from '../agents/launch'
import { manualCommands } from '../agents/providers'
import { skillSoundIds } from '../../shared/skillFeedback'
import { sha256 } from '../infra/jsonStore'
import { within } from '../infra/pathGuard'
import type { WiringCheck, WiringInput } from '../../shared/contracts/gym'
import { isRecord } from '../workbench'
import { paths } from './store'
import { parseItemScene } from './tscn'

// <game>/gym/experiments/<id>/experiment.json + attempts/<aN>/{request.json,request.md,input.json} (app) and
// attempts/<aN>/{agent.json,result.json} (agent, tools/gym/gym.py). gym/*.tscn discovery only reads the top level.

const quote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`
const sha = sha256
const now = (): string => new Date().toISOString()
const fail = (error: unknown): { ok: false; message: string } => ({ ok: false, message: error instanceof Error ? error.message : String(error) })

function realDir(game: string, dir: string): void {
  const stat = lstatSync(dir)
  if (stat.isSymbolicLink() || !stat.isDirectory() || !within(realpathSync(dir), realpathSync(game))) throw new Error(`${relative(game, dir)}는 게임 안의 일반 폴더여야 합니다.`)
}

export function experimentsRoot(game: string, create: boolean): string | null {
  let dir = game
  for (const part of ['gym', 'experiments']) {
    dir = join(dir, part)
    if (!existsSync(dir)) {
      if (!create) return null
      mkdirSync(dir)
    }
    realDir(game, dir)
  }
  // Godot imports every resource under the project; experiment files are the app's.
  if (!existsSync(join(dir, '.gdignore'))) writeFileSync(join(dir, '.gdignore'), '')
  return dir
}

function experimentDir(game: string, id: string): string {
  if (!EXPERIMENT_ID.test(id)) throw new Error(`잘못된 실험 ID입니다: ${id}`)
  const root = experimentsRoot(game, false)
  if (root === null) throw new Error('실험 폴더가 없습니다.')
  const dir = join(root, id)
  realDir(game, dir)
  return dir
}

/** The attempt folder, checked to be a real folder inside the game (no symlinks). */
export function attemptDir(game: string, id: string, attempt: string): string {
  if (!ATTEMPT_ID.test(attempt)) throw new Error(`잘못된 시도 ID입니다: ${attempt}`)
  const parent = join(experimentDir(game, id), 'attempts')
  realDir(game, parent)
  const dir = join(parent, attempt)
  realDir(game, dir)
  return dir
}

function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${file}는 일반 파일이 아닙니다.`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

function readExperiment(game: string, id: string): ExperimentFile {
  const parsed = parseExperiment(readJson(join(experimentDir(game, id), 'experiment.json')))
  if ('problem' in parsed) throw new Error(parsed.problem)
  return parsed.experiment
}

function writeExperiment(game: string, experiment: ExperimentFile): void {
  writeJsonAtomic(join(experimentDir(game, experiment.id), 'experiment.json'), { ...experiment, updatedAt: now() })
}

function fileRef(game: string, rel: string): FileRef | null {
  const file = resolve(game, rel)
  if (!within(file, resolve(game)) || !existsSync(file)) return null
  if (!within(realpathSync(file), realpathSync(game)) || !lstatSync(file).isFile()) return null
  return { path: rel, sha256: sha(readFileSync(file)) }
}

/** Both actors' strips and layout/timing metadata, plus every frame-sheet effect. */
function stagingFiles(game: string, bundle: PlayBundle, target: { name: string; motion: string }, combat?: CombatScene): FileRef[] {
  const dir = readSettings(game).characterDir ?? 'assets/characters'
  const paths = [`${dir}/${bundle.skill.character}/${bundle.skill.motion}.png`, `${dir}/${target.name}/${target.motion}.png`,
    `${dir}/${bundle.skill.character}/asset.json`, `${dir}/${target.name}/asset.json`,
    ...soundFiles(game, skillSoundIds(bundle.skill)),
    ...bundle.effects.filter((effect) => effect.style === 'sheet').map((effect) => `assets/effects/${effect.id}/sheet.png`)]
  if (combat) {
    for (const name of [combat.map, combat.prop]) {
      if (!name) continue
      const folder = join(game, dir, name)
      if (existsSync(folder)) paths.push(...readdirSync(folder).filter((file) => /\.(png|json)$/.test(file)).map((file) => `${dir}/${name}/${file}`))
    }
    paths.push(...Object.values(combat.reactions).flatMap((name) => name ? [`${dir}/${target.name}/${name}.png`] : []))
  }
  return [...new Set(paths)].flatMap((path) => fileRef(game, path) ?? [])
}

export function snapshotWiringFiles(game: string): FileRef[] {
  const files: FileRef[] = []
  const skip = new Set(['addons', '.godot', '.git', 'gym', '.workbench'])
  function visit(dir: string): void {
    for (const entry of readdirSync(join(game, dir), { withFileTypes: true })) {
      if (!dir && skip.has(entry.name)) continue
      const path = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) visit(path)
      if (entry.isFile() && (path === 'project.godot' || /\.(gd|tscn)$/.test(path))) {
        const ref = fileRef(game, path)
        if (ref) files.push(ref)
      }
    }
  }
  visit('')
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

function wiringChanges(before: FileRef[], after: FileRef[]): NonNullable<AttemptView['wiringFiles']> {
  const remaining = new Map(before.map((file) => [file.path, file.sha256]))
  const changes: NonNullable<AttemptView['wiringFiles']> = []
  for (const file of after) {
    const hash = remaining.get(file.path)
    if (hash !== file.sha256) changes.push({ path: file.path, change: hash === undefined ? 'added' : 'changed' })
    remaining.delete(file.path)
  }
  for (const path of remaining.keys()) changes.push({ path, change: 'deleted' })
  return changes.sort((a, b) => a.path.localeCompare(b.path))
}

function readWiringCheck(dir: string): WiringCheck | null {
  try {
    const value = readJson(join(dir, 'wiring-check.json'))
    if (isRecord(value) && value.version === 1 && typeof value.at === 'string' && Number.isFinite(Date.parse(value.at)) &&
      (value.scene === null || typeof value.scene === 'string') && (value.sceneProblem === null || typeof value.sceneProblem === 'string') &&
      (value.runId === null || typeof value.runId === 'string') && typeof value.passed === 'boolean' && typeof value.detail === 'string') {
      const { at, scene, sceneProblem, runId, passed, detail } = value
      return { version: 1, at, scene, sceneProblem, runId, passed, detail }
    }
  } catch { /* A missing or unreadable check must be run again. */ }
  return null
}

function changedFiles(game: string, files: FileRef[]): string[] {
  return files.filter((ref) => fileRef(game, ref.path)?.sha256 !== ref.sha256).map((ref) => ref.path)
}

function runsAfter(game: string, scene: string | null, after: string): RunAfter[] {
  if (!scene || !after) return []
  const dir = join(game, '.workbench', 'runs', scene)
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((file) => file.endsWith('.meta.json')).flatMap((file) => {
    try {
      const meta = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { runId?: unknown; at?: unknown; outcome?: unknown; input?: unknown }
      if (typeof meta.runId !== 'string' || typeof meta.at !== 'string' || meta.at <= after) return []
      return [{ runId: meta.runId, at: meta.at, outcome: String(meta.outcome), input: typeof meta.input === 'string' ? meta.input : null }]
    } catch { return [] }
  }).sort((a, b) => a.at.localeCompare(b.at))
}

function requestMd(game: string, repo: string, experiment: ExperimentFile, input: AttemptInput, dir: string, previous: AttemptResult | null): string {
  const d = quote(dir)
  const gameNames = Object.entries(input.wiring?.names ?? {}).map(([name, entry]) => `${name} → ${entry.skill}`)
  const lines = [
    `# Gym 실험 작업: ${experiment.name} · 시도 ${input.attempt.slice(1)}`, '',
    `저장소: ${repo}`, `게임: ${game}`, `시도 폴더: ${dir}`, `종류: ${experiment.kind === 'staging' ? '연출 실험' : experiment.kind === 'wiring' ? '전투 잇기' : '로직 검사'} · 대상: ${experiment.target.label}`, '',
    '먼저 저장소의 `tools/gym/RUNBOOK.md`를 읽고 따르세요. 이 파일과 `input.json`이 이번 작업의 전부입니다.', '',
    '## 요청',
    ...(input.wiring ? [
      '- 게임 전투에서 앱 스킬 파일대로 공격이 맞고, HP가 줄고, 소리와 이펙트가 나게 합니다. 전투 장면 루트에 workbench_combat_case 함수를 둡니다.',
      ...(input.request.want ? [`- 원하는 결과: ${input.request.want}`] : []),
      ...(input.request.problem ? [`- 현재 문제: ${input.request.problem}`] : []),
      ...(input.request.keep ? [`- 유지할 부분: ${input.request.keep}`] : []),
      `- 검사에 쓸 스킬: ${input.wiring.skill} · 피격자: ${input.wiring.target}`,
      `- 게임에서 부르는 이름: ${gameNames.join(', ') || '(없음)'}`,
      '- 이름이 있으면 godot/addons/workbench_play/README.md의 「게임 행동 이름으로 스킬 찾기」를 따라 `Assets.skill_path(이름)`으로 경로를 찾으세요.',
      `- 장면: ${input.wiring.scene ?? '게임의 주 전투 장면을 고르세요.'}`,
      '- godot/addons/workbench_play/README.md의 「공격 시작과 피격 처리」와 「앱에 전투 장면 등록」을 읽으세요.'
    ] : [`- 원하는 결과: ${input.request.want || '(없음)'}`, `- 현재 문제: ${input.request.problem || '(없음)'}`, `- 유지할 부분: ${input.request.keep || '(없음)'}`])
  ]
  if (input.logic?.bug) {
    const bug = input.logic.bug
    lines.push('', '## 버그 메모', `- 메모: ${bug.id}`, `- 장면: gym/${input.logic.scene}.tscn`,
      `- 연결 입력: ${bug.input ? `gym/inputs/${bug.input}.json` : '(입력 없는 장면)'}`,
      `- 기존 실행 결과: .workbench/runs/${input.logic.scene}/`, '- 연결 입력과 기존 실행 기록은 보존합니다. 입력 이벤트를 메모에 복사하지 않습니다.')
  }
  if (input.logic?.run) {
    const run = input.logic.run
    lines.push('', '## 고른 실패 실행', `- 실행 ID: ${run.runId}`, `- 결과: ${run.resultPath}`,
      '- 입력과 실패 프레임, 기대값·실제값, 그림 경로는 `input.json`의 `logic.run`을 읽으세요.')
  }
  if (input.base) {
    lines.push('', `## 이전 시도 ${input.base.slice(1)}에서 이어서`, previous ? `- 이전 결과 요약: ${previous.summary}` : '- 이전 시도에는 결과가 없습니다.')
    for (const item of input.feedback) lines.push(`- ${item.source === 'agent' ? 'AI 검토 ' : ''}피드백${item.frame !== null ? ` (애니 ${item.frame}${item.phase ? ` · ${item.phase}` : ''})` : ''}: ${item.text}`)
  }
  if (experiment.kind === 'staging' && input.staging?.conditions.combat) lines.push('', '## 실제 스킬·피격 실험',
      '- `staging.conditions.combat`는 거리·HP·저항·벽·맵·프롭·피격 동작 연결의 고정 비교 조건입니다. 바꾸지 않습니다.',
      '- 돌진·정지 대상·경직·회복·밀림은 `bundle.skill.combat`, 피해·유효 프레임·공격 영역·재사용은 스킬 필드, 번쩍임 시간·밀림 거리는 `skill.staging`에 있습니다.',
      '- 접촉 프레임을 강제로 맞추지 않습니다. 유효 구간 중 공격 영역과 피격 영역이 실제 겹쳐야 피해가 생깁니다.',
      '- 결과는 앱에서 동일한 조건으로 A/B 재생합니다. 이 형식 검사만으로 Godot 또는 게임 본편 판정이 검증됐다고 보고하지 않습니다.')
  lines.push('', '## 순서', `1. \`python3 tools/gym/gym.py start ${d}\``)
  if (experiment.kind === 'staging') {
    lines.push(
      `2. \`input.json\`의 \`staging.bundle\`(스킬+이펙트 정의)을 \`${dir}/work/bundle.json\`으로 복사해 요청에 맞게 스킬 값을 고칩니다. 이펙트 정의, 캐릭터·동작과 유지할 부분은 바꾸지 않습니다. 이펙트는 aixel에서 고칩니다. 형식은 docs/design/gym-workbench/effect-skill-assets-implementation.md를 따릅니다.`,
      `3. \`python3 tools/gym/gym.py check ${d} --bundle ${quote(join(dir, 'work', 'bundle.json'))}\`로 형식과 참조를 확인합니다.`,
      `4. \`python3 tools/gym/gym.py result ${d} --bundle ${quote(join(dir, 'work', 'bundle.json'))} --summary '바꾼 점 한 줄' --change '5:맞는 컷의 변화' ...\``,
      '', '## 지킬 것', '- `assets/`의 이펙트·스킬·캐릭터 파일과 Godot 장면을 수정하지 않습니다. 결과는 이 시도 폴더에만 저장합니다.')
  } else if (input.wiring) {
    lines.push('2. 게임의 전투 장면과 스크립트를 잇습니다.',
      `3. \`python3 tools/gym/gym.py result ${d} --summary '바꾼 점 한 줄' --file '바꾼 게임 상대 경로' --scene '전투 장면.tscn'\``,
      '', '## 지킬 것', '- addons/, assets/, .workbench/, gym/은 고치지 않습니다.',
      '- 기존 조작과 AI를 유지하고, 검사 중에는 장면의 일반 조작과 AI를 끕니다.',
      '- Godot 실행 결과를 꾸며 쓰지 않습니다. 앱이 실행 뒤 자동으로 검사합니다.')
  } else {
    lines.push(
      `2. 대상 장면 \`gym/${experiment.target.scene ?? ''}.tscn\`과 요청에 필요한 게임 스크립트만 고칩니다. \`.workbench/\`의 입력·실행 기록은 지우거나 고치지 않습니다.`,
      `3. \`python3 tools/gym/gym.py result ${d} --summary '바꾼 점 한 줄' --file 'res 경로 대신 게임 폴더 상대 경로' ...\``,
      '', '## 지킬 것', '- 실제 판정은 사용자가 앱의 로직 검사에서 Godot로 실행해 확인합니다. 설명을 실행 결과처럼 쓰지 않습니다.')
  }
  lines.push('- 실패하면 `python3 tools/gym/gym.py fail <시도 폴더> --reason \'이유\'`로 남깁니다.',
    '- 결과를 저장하면 멈추고 사용자에게 앱에서 재생·검토하라고 알립니다. experiment.json을 쓰거나 채택하지 않습니다.', '')
  return lines.join('\n')
}

/** Logic attempts change the game's gym scene and scripts; staging attempts write only their own folder. */
function attemptLaunch(repo: string, game: string, experiment: ExperimentFile, dir: string): AgentLaunch {
  const prompt = `${dir}/request.md를 읽고 tools/gym/RUNBOOK.md에 따라 이 Gym 실험 시도를 진행하세요. 결과를 저장한 뒤 사용자 검토에서 멈추세요.`
  const write = experiment.kind === 'staging' ? dir : game
  return { cwd: repo, gameDir: game, prompt, dirs: [write], edit: [write], bash: GYM_COMMANDS }
}

function commands(repo: string, game: string, experiment: ExperimentFile, dir: string, prompt: string): AttemptView['commands'] {
  const launch = attemptLaunch(repo, game, experiment, dir)
  return { ...manualCommands(launch), prompt }
}

/** 실행 for one attempt; throws a Korean sentence for an unknown attempt or one that already has a result. */
export function attemptRunLaunch(game: string, repo: string, id: string, attempt: string): AgentLaunch {
  const experiment = readExperiment(game, id)
  if (!experiment.attempts.some((a) => a.id === attempt)) throw new Error('없는 시도입니다.')
  const dir = attemptDir(game, id, attempt)
  if (existsSync(join(dir, 'result.json'))) throw new Error('결과가 저장된 시도입니다. 고치려면 앱에서 새 시도를 만드세요.')
  return attemptLaunch(repo, game, experiment, dir)
}

/**
 * A staging bundle as the screens read it: the file of a new-format (v2) skill keeps only its hitboxes, and the one-box
 * preview (`hitbox`) is derived on reading, as it is for results and skill files (parseBundle). A bundle that does not
 * parse stays as written (its problems are told where it is used). V3: a v2 experiment whose skill was deleted showed
 * this raw input, and the diff of its attempt stopped the whole screen (audit-r2 60).
 */
function readable(bundle: PlayBundle): PlayBundle {
  const parsed = parseBundle(bundle)
  return 'bundle' in parsed ? parsed.bundle : bundle
}

function readAttempt(game: string, repo: string, experiment: ExperimentFile, record: ExperimentFile['attempts'][number], withWiringFiles = true): AttemptView {
  const dir = attemptDir(game, experiment.id, record.id)
  let input: AttemptInput | null = null
  let inputProblem: string | null = null
  try {
    const value = readJson(join(dir, 'input.json'))
    if (value === undefined) inputProblem = 'input.json이 없습니다.'
    else {
      const stored = value as AttemptInput
      const { inputHash, ...rest } = stored
      if (sha(inputHashSource(rest)) !== inputHash) inputProblem = 'input.json이 저장 뒤 바뀌어 이 시도를 재현할 수 없습니다.'
      else input = stored
    }
  } catch (error) { inputProblem = `input.json을 읽을 수 없습니다: ${error instanceof Error ? error.message : String(error)}` }
  let agent: AgentStatus | null = null
  let result: AttemptResult | null = null
  let resultProblem: string | null = null
  try {
    const value = readJson(join(dir, 'agent.json'))
    if (value !== undefined) agent = value as AgentStatus // display only: status/reason strings
    const raw = readJson(join(dir, 'result.json'))
    if (raw !== undefined && input) {
      const checked = checkResult(input, raw)
      if ('problem' in checked) resultProblem = checked.problem
      else {
        result = checked.result
        if (result.bundle && input.staging) {
          const missing = stagingFiles(game, result.bundle, input.staging.conditions.target, input.staging.conditions.combat).filter((ref) => !result?.files.some((file) => file.path === ref.path))
          if (missing.length) resultProblem = `결과의 재생 파일 기록이 빠졌습니다: ${missing.map((ref) => ref.path).join(', ')}. 새 시도를 만드세요.`
        }
      }
    }
  } catch (error) { resultProblem = `결과를 읽을 수 없습니다: ${error instanceof Error ? error.message : String(error)}` }
  if (inputProblem && !resultProblem) resultProblem = inputProblem
  const changed = result ? changedFiles(game, experiment.kind === 'staging' ? result.files : []) : []
  const runs = experiment.kind === 'logic' && result ? runsAfter(game, experiment.target.scene, result.savedAt) : []
  const wiringCheck = experiment.kind === 'wiring' ? readWiringCheck(dir) : null
  const wiringFiles = withWiringFiles && input?.wiring ? wiringChanges(input.wiring.files, snapshotWiringFiles(game)) : undefined
  const prompt = existsSync(join(dir, 'request.md')) ? readFileSync(join(dir, 'request.md'), 'utf8') : ''
  const shown = input?.staging ? { ...input, staging: { ...input.staging, bundle: readable(input.staging.bundle) } } : input
  return {
    record, input: shown, agent, result, resultProblem, changedFiles: changed, runsAfter: runs,
    state: attemptState(experiment, record, agent, result, resultProblem),
    adoptBlock: adoptBlock(experiment.kind, result, resultProblem, changed, runs.length, wiringCheck),
    ...(experiment.kind === 'wiring' ? { wiringCheck, wiringFiles } : {}),
    dir: relative(game, dir).split(sep).join('/'),
    commands: commands(repo, game, experiment, dir, prompt)
  }
}

export function openWiringExperiment(game: string): ExperimentFile | null {
  const root = experimentsRoot(game, false)
  if (!root) return null
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !EXPERIMENT_ID.test(entry.name)) continue
    try {
      const experiment = readExperiment(game, entry.name)
      if (experiment.kind === 'wiring' && !experiment.adopted) return experiment
    } catch { /* Unreadable experiments are reported by the list. */ }
  }
  return null
}

function logicSceneDisplayName(game: string, experiment: ExperimentFile): string | null {
  const scene = experiment.target.scene
  if (experiment.kind !== 'logic' || !scene || basename(scene) !== scene) return null
  try {
    const file = paths.scene(game, scene)
    if (!lstatSync(file).isFile() || !within(realpathSync(file), realpathSync(game))) return null
    return parseItemScene(readFileSync(file, 'utf8')).displayName
  } catch {
    return null
  }
}

export function listExperiments(game: string): ExperimentRow[] {
  const root = experimentsRoot(game, false)
  if (root === null) return []
  return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && EXPERIMENT_ID.test(entry.name)).map((entry): ExperimentRow => {
    try {
      const experiment = readExperiment(game, entry.name)
      const states = experiment.attempts.map((record) => readAttempt(game, '', experiment, record, false).state)
      const adopted = experiment.attempts.find((record) => record.id === experiment.adopted)
      const { name, target } = experiment
      const sceneName = logicSceneDisplayName(game, experiment)
      const displayName = sceneName && name === `${target.scene} 고치기` ? `${sceneName} 고치기`
        : sceneName && name === `버그 메모 · ${target.scene}` ? `버그 메모 · ${sceneName}` : undefined
      return { id: experiment.id, name, displayName, kind: experiment.kind, target: target.label, archived: experiment.archived,
        state: experimentState(states), attempts: experiment.attempts.length, adopted: adopted?.n ?? null, updatedAt: experiment.updatedAt, problem: null, skill: experiment.target.skill }
    } catch (error) {
      return { id: entry.name, name: entry.name, kind: 'staging', target: '', archived: false, state: 'draft', attempts: 0, adopted: null, updatedAt: '',
        problem: error instanceof Error ? error.message : String(error) }
    }
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getExperiment(game: string, repo: string, id: string): ExperimentView {
  const read = readExperiment(game, id)
  const start = read.start.staging
  const experiment = start ? { ...read, start: { ...read.start, staging: { ...start, bundle: readable(start.bundle) } } } : read
  const attempts = experiment.attempts.map((record) => readAttempt(game, repo, experiment, record))
  const inputOf = (attempt: string): PlayBundle | null => attempts.find((item) => item.record.id === attempt)?.input?.staging?.bundle ?? null
  return { experiment, sceneDisplayName: logicSceneDisplayName(game, experiment),
    attempts: attempts.map((item) => ({ ...item, mergeBase: mergeBase(game, experiment, inputOf, item.record.id) })) }
}

export async function deleteExperimentAttempt(game: string, repo: string, id: string, attempt: string, trash: (path: string) => Promise<void>): Promise<ActionResult> {
  const stale = { ok: false as const, message: '실험 기록이 바뀌었습니다. 목록에서 다시 고르세요.' }
  try {
    const dir = experimentDir(game, id)
    if (attempt === '') {
      try {
        getExperiment(game, repo, id)
      } catch {
        await trash(dir)
        return { ok: true }
      }
      return stale
    }
    const experiment = readExperiment(game, id)
    if (experiment.id !== id || experiment.attempts.at(-1)?.id !== attempt) return stale
    if (experiment.attempts.length === 1) {
      await trash(dir)
      return { ok: true }
    }
    const path = attemptDir(game, id, attempt)
    const file = join(dir, 'experiment.json')
    const original = readJson(file)
    writeJsonAtomic(file, { ...experiment, attempts: experiment.attempts.slice(0, -1),
      adopted: experiment.adopted === attempt ? null : experiment.adopted, updatedAt: now() })
    try {
      await trash(path)
    } catch (error) {
      writeJsonAtomic(file, original)
      return fail(error)
    }
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

/**
 * What 확정 merges an attempt's proposal against (AttemptView.mergeBase). A chain that began at the experiment's start
 * while the skill file has not been written since the experiment was made is written as proposed: its start may hold
 * values a lab set up on purpose (스킬·피격 실험's 실험으로 남기기), not values the skill had.
 */
function mergeBase(game: string, experiment: ExperimentFile, inputOf: (attempt: string) => PlayBundle | null, attempt: string): PlayBundle | null {
  if (experiment.kind !== 'staging' || !experiment.target.skill) return null
  const base = proposalBase(experiment, inputOf, attempt)
  if (!base.fromStart) return base.bundle
  let written = 0
  try { written = statSync(join(game, 'assets', 'skills', experiment.target.skill, 'skill.json')).mtimeMs } catch { return base.bundle }
  return written > Date.parse(experiment.createdAt) ? base.bundle : null
}

function newId(game: string, name: string): string {
  const root = experimentsRoot(game, true)
  if (root === null) throw new Error('실험 폴더를 만들 수 없습니다.')
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)
  const base = /^[a-z]/.test(slug) ? slug : 'exp'
  for (let n = 1; n < 10000; n++) {
    const id = `${base}-${n}`
    try {
      mkdirSync(join(root, id))
      return id
    } catch (error) {
      if (!isRecord(error) || error.code !== 'EEXIST') throw error
    }
  }
  throw new Error('새 실험 ID를 만들 수 없습니다.')
}

export function createExperiment(game: string, draft: NewExperiment): PlaySaveResult {
  try {
    const name = draft.name.trim().slice(0, 60)
    if (!name) return { ok: false, message: '실험 이름을 입력하세요.' }
    if (draft.kind === 'staging' && !draft.staging) return { ok: false, message: '연출 실험은 시작 조건(스킬과 배우)이 필요합니다.' }
    if (draft.kind === 'wiring' && (!draft.wiring || openWiringExperiment(game))) return fail('전투 잇기의 시작 조건이 없거나 진행 중인 잇기 실험이 있습니다.')
    if (draft.kind === 'logic' && !draft.scene) return { ok: false, message: '로직 실험은 Gym 장면을 골라야 합니다.' }
    if (draft.kind === 'staging' && draft.staging) {
      const bundle = parseBundle(draft.staging.bundle)
      if ('problem' in bundle) return { ok: false, message: bundle.problem }
      const problems = draft.staging.conditions.combat ? combatSceneProblems(draft.staging.conditions.combat) : []
      if (problems.length) return { ok: false, message: problems.join(' · ') }
    }
    const id = newId(game, name)
    const staging: StagingStart | null = draft.kind === 'staging' && draft.staging
      ? { ...draft.staging, files: stagingFiles(game, draft.staging.bundle, draft.staging.conditions.target, draft.staging.conditions.combat) } : null
    const logic = draft.kind === 'logic' && draft.scene ? { scene: draft.scene, ...(draft.bug ? { bug: draft.bug } : {}), files: [`gym/${draft.scene}.tscn`, `gym/${draft.scene}.gd`, ...(draft.bug?.input ? [`gym/inputs/${draft.bug.input}.json`] : [])].flatMap((path) => fileRef(game, path) ?? []) } : null
    const experiment: ExperimentFile = {
      version: 1, id, name, kind: draft.kind,
      target: { skill: draft.kind === 'staging' ? draft.staging?.bundle.skill.id ?? null : draft.wiring?.skill ?? null, scene: draft.scene, label: draft.targetLabel },
      archived: false, createdAt: now(), updatedAt: now(), start: { staging, logic, ...(draft.wiring ? { wiring: draft.wiring } : {}) }, adopted: null, adoptions: [], importedFrom: draft.importedFrom, attempts: []
    }
    writeJsonAtomic(join(experimentDir(game, id), 'experiment.json'), experiment)
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

/**
 * Saves a request as a new attempt (request.json, input.json, request.md). Never runs anything. `from` revises an earlier
 * attempt: its result (or input) becomes the new input with its feedback; the earlier attempt is not changed.
 */
export function saveRequest(game: string, repo: string, id: string, request: ExperimentRequest, from: string | null, run?: import('../../shared/types').GymFailure | null, wiring?: Omit<WiringInput, 'names' | 'files'>): PlaySaveResult {
  let made: string | undefined
  try {
    const experiment = readExperiment(game, id)
    if (experiment.kind !== 'wiring' && !request.want.trim() && !request.problem.trim()) return { ok: false, message: '원하는 결과나 현재 문제를 한 줄 이상 적으세요.' }
    if (run && experiment.start.logic?.scene !== run.item) return fail('고른 실패 실행과 요청의 장면이 다릅니다.')
    const base = from ? experiment.attempts.find((record) => record.id === from) : undefined
    if (from && !base) return { ok: false, message: `시도 ${from}이 없습니다.` }
    const baseView = base ? readAttempt(game, repo, experiment, base) : null
    const wiringBase = wiring ?? baseView?.input?.wiring
    if (experiment.kind === 'wiring' && !wiringBase) return fail('이 시도의 스킬과 피격자를 고르세요.')
    const wiringInput = wiringBase ? { ...wiringBase, names: readSkillNames(game).table.skills, files: snapshotWiringFiles(game) } : undefined
    const failure = run ?? baseView?.input?.logic?.run
    let staging = experiment.start.staging
    if (staging && baseView?.input?.staging) {
      const bundle = baseView.result?.bundle ?? baseView.input.staging.bundle
      staging = { ...baseView.input.staging, bundle, files: stagingFiles(game, bundle, baseView.input.staging.conditions.target, baseView.input.staging.conditions.combat) }
    } else if (staging) staging = { ...staging, files: stagingFiles(game, staging.bundle, staging.conditions.target, staging.conditions.combat) }
    const n = experiment.attempts.reduce((max, record) => Math.max(max, record.n), 0) + 1
    const attempt = `a${n}`
    const dir = join(experimentDir(game, id), 'attempts', attempt)
    mkdirSync(join(experimentDir(game, id), 'attempts'), { recursive: true })
    realDir(game, join(experimentDir(game, id), 'attempts'))
    mkdirSync(dir)
    made = dir
    const body: Omit<AttemptInput, 'inputHash'> = { version: 1, experiment: id, attempt, kind: experiment.kind, request, feedback: base?.feedback ?? [], base: base?.id ?? null,
      staging, ...(wiringInput ? { wiring: wiringInput } : {}), logic: experiment.start.logic ? { ...experiment.start.logic, ...(failure ? { run: failure } : {}), files: experiment.start.logic.files.flatMap((ref) => fileRef(game, ref.path) ?? []) } : null }
    const input: AttemptInput = { ...body, inputHash: sha(inputHashSource(body)) }
    writeJsonAtomic(join(dir, 'request.json'), { version: 1, experiment: id, attempt, request, from: input.base, createdAt: now() })
    writeJsonAtomic(join(dir, 'input.json'), input)
    writeFileSync(join(dir, 'request.md'), requestMd(game, repo, experiment, input, dir, baseView?.result ?? null))
    experiment.attempts.push({ id: attempt, n, createdAt: now(), from: input.base, summary: attemptSummary(request), rejected: null, feedback: [] })
    writeExperiment(game, experiment)
    return { ok: true, id: attempt }
  } catch (error) {
    // Left behind, it would hold the number of the next request.
    if (made) rmSync(made, { recursive: true, force: true })
    return fail(error)
  }
}

export function addFeedback(game: string, id: string, attempt: string, item: Omit<ExperimentNote, 'id' | 'at'>): PlaySaveResult {
  try {
    if (!item.text.trim()) return { ok: false, message: '피드백을 적으세요.' }
    const experiment = readExperiment(game, id)
    const record = experiment.attempts.find((entry) => entry.id === attempt)
    if (!record) return { ok: false, message: `시도 ${attempt}이 없습니다.` }
    record.feedback.push({ ...item, text: item.text.trim().slice(0, 500), id: randomUUID().slice(0, 8), at: now() })
    writeExperiment(game, experiment)
    return { ok: true, id: attempt }
  } catch (error) { return fail(error) }
}

export type Verdict = { kind: 'adopt' } | { kind: 'reject'; reason: string } | { kind: 'clear' }

/** The user's decision. Adoption is refused with the reason when the attempt has no usable, reproducible result. */
export function setVerdict(game: string, repo: string, id: string, attempt: string, verdict: Verdict): PlaySaveResult {
  try {
    const experiment = readExperiment(game, id)
    const record = experiment.attempts.find((entry) => entry.id === attempt)
    if (!record) return { ok: false, message: `시도 ${attempt}이 없습니다.` }
    if (verdict.kind === 'adopt') {
      // The same confirmation twice (a double click, a retry) is one adoption.
      if (experiment.adopted === attempt) return { ok: true, id: attempt }
      const view = readAttempt(game, repo, experiment, record)
      if (view.adoptBlock) return { ok: false, message: view.adoptBlock }
      experiment.adopted = attempt
      experiment.adoptions.push({ attempt, at: now() })
      record.rejected = null
    } else if (verdict.kind === 'reject') {
      if (!verdict.reason.trim()) return { ok: false, message: '쓰지 않는 이유를 적으세요.' }
      record.rejected = { reason: verdict.reason.trim().slice(0, 300), at: now() }
      if (experiment.adopted === attempt) experiment.adopted = null
    } else record.rejected = null
    writeExperiment(game, experiment)
    return { ok: true, id: attempt }
  } catch (error) { return fail(error) }
}

export function updateExperiment(game: string, id: string, patch: { name?: string; archived?: boolean }): PlaySaveResult {
  try {
    const experiment = readExperiment(game, id)
    if (patch.name !== undefined) {
      if (!patch.name.trim()) return { ok: false, message: '실험 이름을 입력하세요.' }
      experiment.name = patch.name.trim().slice(0, 60)
    }
    if (patch.archived !== undefined) experiment.archived = patch.archived
    writeExperiment(game, experiment)
    return { ok: true, id }
  } catch (error) { return fail(error) }
}

/** A new experiment (new ID) with the same target and start; attempts are not copied. */
export function duplicateExperiment(game: string, id: string): PlaySaveResult {
  try {
    const source = readExperiment(game, id)
    if (source.kind === 'wiring') return fail('전투 잇기는 기존 실험에서 다시 요청하세요.')
    const copy = newId(game, source.name)
    writeJsonAtomic(join(experimentDir(game, copy), 'experiment.json'), { ...source, id: copy, name: `${source.name} 복사`.slice(0, 60), archived: false,
      createdAt: now(), updatedAt: now(), adopted: null, adoptions: [], attempts: [] })
    return { ok: true, id: copy }
  } catch (error) { return fail(error) }
}

/**
 * Writes an attempt's proposed skill: into the target skill (`skill`) or a new skill (`new`). Into the target it is
 * merged with the skill as it is now: what the proposal changed from its input replaces, the rest (a value edited by
 * hand since) stays. Effect definitions the proposal changed become new effect assets (an identical copy made by an
 * earlier try is reused); existing shared effects are never changed. When writing the target fails, the effects made
 * here are removed and this attempt's adoption is undone, so 확정 can be tried again.
 */
export function applyAttempt(game: string, repo: string, id: string, attempt: string, mode: 'skill' | 'new', name: string): PlaySaveResult {
  try {
    const experiment = readExperiment(game, id)
    const record = experiment.attempts.find((entry) => entry.id === attempt)
    if (!record) return { ok: false, message: `시도 ${attempt}이 없습니다.` }
    const view = readAttempt(game, repo, experiment, record)
    if (view.resultProblem) return { ok: false, message: view.resultProblem }
    const bundle = view.result?.bundle
    if (!bundle) return { ok: false, message: '이 시도에는 스킬로 저장할 결과가 없습니다.' }
    if (view.changedFiles.length) return { ok: false, message: `결과가 쓰는 그림이 바뀌었습니다: ${view.changedFiles.join(', ')}` }
    const list = listPlayAssets(game)
    const target = mode === 'skill' ? list.skills.find((entry) => entry.id === experiment.target.skill)?.skill ?? null : null
    if (mode === 'skill' && !target) {
      undoAdoption(game, id, attempt)
      return { ok: false, message: experiment.target.skill ? `대상 스킬 ${experiment.target.skill}을 찾거나 읽을 수 없어 반영하지 않았습니다.` : '이 실험에는 대상 스킬이 없습니다. 새 스킬로 저장하세요.' }
    }
    const input = getExperiment(game, repo, id).attempts.find((item) => item.record.id === attempt)?.mergeBase ?? null
    const assets = new Map(list.effects.flatMap((entry) => entry.effect ? [[entry.id, entry.effect] as const] : []))
    const rename = new Map<string, string>()
    const created: string[] = []
    const undo = (message: string): PlaySaveResult => {
      for (const effect of created) deleteEffect(game, effect)
      if (mode === 'skill') undoAdoption(game, id, attempt)
      return { ok: false, message }
    }
    if (bundle.skill.version === 1) return undo('결과의 스킬에서 공격 방식을 명시하고 v2로 저장하세요.')
    const proposed = target && input ? mergeSkillChanges(input.skill, target, bundle.skill) : bundle.skill
    const usedEffects = new Set(skillEffectIds(proposed))
    for (const effect of bundle.effects) {
      if (!usedEffects.has(effect.id)) continue
      const current = assets.get(effect.id)
      if (current && canonical(current) === canonical(effect)) continue
      // An effect the proposal left as its input had it: the asset as it is now is kept.
      const before = input?.effects.find((item) => item.id === effect.id)
      if (current && before && sameValue(before, effect)) continue
      if (effect.style === 'sheet') return undo(`프레임 이미지 이펙트 ${effect.name}의 정의가 에셋과 달라 자동으로 저장하지 않습니다. 이펙트 편집에서 반영하세요.`)
      const copy: EffectFile = { ...effect, name: `${effect.name} · ${experiment.name}`.slice(0, 40) }
      const earlier = [...assets].find(([, asset]) => sameValue({ ...asset, id: '' }, { ...copy, id: '' }))?.[0]
      if (earlier) { rename.set(effect.id, earlier); continue }
      const result = createEffect(game, copy)
      if (!result.ok) return undo(result.message)
      rename.set(effect.id, result.id)
      created.push(result.id)
    }
    const skill = { ...proposed, effects: proposed.effects.map((item) => ({ ...item, effect: rename.get(item.effect) ?? item.effect })) }
    const delivery = skill.combat?.delivery
    if (delivery && skill.combat) {
      const bodyEffect = delivery.kind === 'projectile' ? delivery.bodyEffect : undefined
      const { endEffect } = delivery
      skill.combat = { ...skill.combat, delivery: { ...delivery,
        ...(bodyEffect && { bodyEffect: rename.get(bodyEffect) ?? bodyEffect }),
        ...(endEffect && { endEffect: rename.get(endEffect) ?? endEffect }) } }
    }
    const result = mode === 'skill'
      ? saveSkill(game, { ...skill, id: experiment.target.skill ?? skill.id })
      : createSkill(game, { ...skill, name: name.trim().slice(0, 40) || `${skill.name} 새 버전`.slice(0, 40) })
    if (!result.ok) return undo(result.message)
    return { ok: true, id: result.id, message: created.length ? `새 이펙트 ${created.join(', ')}를 만들어 연결했습니다. 기존 이펙트는 그대로입니다.` : undefined }
  } catch (error) { return fail(error) }
}

/**
 * 확정 (V3 review P1): the skill file first (`apply`, when the experiment has a skill to write), then the adoption, so an
 * experiment whose skill did not change is never recorded as adopted and stays in 할 일. Confirming again after the
 * adoption alone failed writes the same skill again (the merge and reused effect copies give the same file).
 */
export function adoptAttempt(game: string, repo: string, id: string, attempt: string, apply: boolean): PlaySaveResult {
  try {
    const experiment = readExperiment(game, id)
    const record = experiment.attempts.find((entry) => entry.id === attempt)
    if (!record) return { ok: false, message: `시도 ${attempt}이 없습니다.` }
    const view = readAttempt(game, repo, experiment, record)
    if (view.adoptBlock) return { ok: false, message: view.adoptBlock }
    const applied = apply && experiment.kind === 'staging' ? applyAttempt(game, repo, id, attempt, 'skill', '') : null
    if (applied && !applied.ok) return { ok: false, message: `스킬 파일에 반영하지 못해 확정하지 않았습니다: ${applied.message} 고친 뒤 다시 확정하세요.` }
    const adopted = setVerdict(game, repo, id, attempt, { kind: 'adopt' })
    if (!adopted.ok) return { ok: false, message: applied ? `스킬 파일에는 반영했지만 확정을 기록하지 못했습니다: ${adopted.message} 다시 확정하면 기록합니다.` : adopted.message }
    return { ok: true, id: attempt, message: applied?.ok ? applied.message : undefined }
  } catch (error) { return fail(error) }
}

/** 확정 whose writing failed: this attempt's latest adoption is taken back (the one before it, if any, stands again). */
function undoAdoption(game: string, id: string, attempt: string): void {
  const experiment = readExperiment(game, id)
  if (experiment.adopted !== attempt || experiment.adoptions.at(-1)?.attempt !== attempt) return
  experiment.adoptions.pop()
  experiment.adopted = experiment.adoptions.at(-1)?.attempt ?? null
  writeExperiment(game, experiment)
}
