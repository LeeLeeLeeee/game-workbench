import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { GymEnableResult } from '../../shared/contracts/gym'
import type { GymPlayConnection, GymPlayConnectionResult, PlayVerified } from '../../shared/gymPlayConnection'
import type { CombatRunResult } from '../../shared/combat'
import { readSkill } from '../assets/playAssets'
import { isRecord, writeJsonAtomic } from '../workbench'
import { reimportGodot } from '../infra/godotRunner'
import { within } from '../infra/pathGuard'
import { runHeadless } from './arenaRuntime'
import { openWiringExperiment } from './experiments'
import { gymAddonFilesPresent } from './item'
import { checkGame, gameDir, readPlayAddon, updateAddonFiles, withAddonLock } from './playAddon'
import { enableGymInProject, hasEnabledGym } from './tscn'
import type { GymGame } from './service'

const runtime = 'addons/workbench_play'
const runtimeScripts = ['assets.gd', 'baked_effects.gd', 'check.gd', 'combat.gd', 'judgment_draw.gd', 'workbench_play.gd']
export const playConnectionConfig = '.workbench/play-connection.json'
export const playRuntimeFiles = runtimeScripts.map((name) => `${runtime}/${name}`)

interface Setup { scene: string | null; verified: PlayVerified | null; legacyWired?: boolean }
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

function isVerified(value: unknown): value is PlayVerified {
  return isRecord(value) && typeof value.runId === 'string' && typeof value.skillId === 'string' &&
    typeof value.caseId === 'string' && typeof value.at === 'string'
}

function latestVerified(root: string, scene: string): PlayVerified | null {
  const reports = join(root, '.workbench/combat-runs')
  if (!existsSync(reports)) return null
  let latest: PlayVerified | null = null
  for (const entry of readdirSync(reports, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    try {
      const report: unknown = JSON.parse(readFileSync(join(reports, entry.name, 'report.json'), 'utf8'))
      if (!isRecord(report) || report.venue !== 'game' || report.scenePath !== scene ||
          typeof report.finishedAt !== 'string' || !Array.isArray(report.checks)) continue
      const check: unknown = report.checks.find((row: unknown) => isRecord(row) && row.scope === 'skill' && row.passed === true)
      if (!isRecord(check) || typeof check.skillId !== 'string' || typeof check.caseId !== 'string') continue
      const found = { runId: entry.name, skillId: check.skillId, caseId: check.caseId, at: report.finishedAt }
      if (!latest || latest.at < found.at) latest = found
    } catch { /* An incomplete report cannot verify the scene. */ }
  }
  return latest
}

function readSetup(root: string): Setup {
  const file = join(root, playConnectionConfig)
  if (!existsSync(file)) return { scene: null, verified: null }
  const problem = new Error('전투 장면 연결 기록을 읽을 수 없습니다.')
  let data: unknown
  try { data = JSON.parse(readFileSync(file, 'utf8')) } catch { throw problem }
  if (!isRecord(data) || (data.scene !== null && typeof data.scene !== 'string')) throw problem
  if (data.version === 2 && (data.verified === null || isVerified(data.verified))) return { scene: data.scene, verified: data.verified }
  if (data.version !== 1 || typeof data.wiringConfirmed !== 'boolean') throw problem
  let verified: PlayVerified | null
  try { verified = data.scene ? latestVerified(root, data.scene) : null } catch { throw problem }
  return { scene: data.scene, verified, legacyWired: !!data.scene && data.wiringConfirmed && !verified }
}

function verifiedSkillName(game: string, id: string): string | null {
  try { return readSkill(game, id).skill?.name ?? null } catch { return null }
}

export function gameResource(root: string, file: string): string {
  const [base, real] = [realpathSync(root), realpathSync(file)]
  if (!within(real, base, false) || !statSync(file).isFile()) throw new Error('게임 폴더 안의 파일을 고르세요.')
  return relative(base, real).split(sep).join('/')
}

export function readPlayConnection(game: GymGame, gymSource?: string): GymPlayConnection {
  const project = join(game.path, 'project.godot')
  const copied = gymAddonFilesPresent(game.path)
  const gym = { copied, enabled: copied && existsSync(project) && hasEnabledGym(readFileSync(project, 'utf8')), old: false }
  const runtimeInstalled = playRuntimeFiles.every((file) => existsSync(join(game.path, file)))
  const base = { gym, runtimeInstalled, scene: null, verified: null, wiring: null, ready: false }
  try {
    if (gymSource) {
      const addon = readPlayAddon(game.path, gymSource, 'gym')
      gym.old = addon.installed && !!addon.old.length
    }
    const open = openWiringExperiment(game.path)
    const setup = readSetup(game.path)
    const verified = setup.verified ? { ...setup.verified, skillName: verifiedSkillName(game.path, setup.verified.skillId) } : null
    const state = { ...base, ...setup, verified, wiring: open && !open.archived ? { experiment: open.id } : null }
    if (!state.scene || !runtimeInstalled) return state
    if (!game.godot || !existsSync(game.godot)) return { ...state, problem: '게임 설정에서 Godot 실행 파일을 지정하세요.' }
    try {
      if (!state.scene.endsWith('.tscn') || state.scene !== gameResource(game.path, join(game.path, state.scene))) throw new Error()
      return { ...state, ready: true }
    } catch {
      return { ...state, problem: '선택한 전투 장면을 찾을 수 없습니다. 다시 고르세요.' }
    }
  } catch (error) {
    return { ...base, problem: message(error) }
  }
}

export function savePlayScene(root: string, scene: string): void {
  const setup = readSetup(root)
  gameDir(root, '.workbench', true)
  writeJsonAtomic(join(root, playConnectionConfig), { version: 2, scene, verified: setup.scene === scene ? setup.verified : null })
}

export function recordPlayVerified(root: string, scene: string, report: CombatRunResult & { runId?: string }): boolean {
  if (!report.ok || !report.runId || !/^[0-9a-z-]+$/i.test(report.runId)) return false
  const saved: unknown = JSON.parse(readFileSync(join(root, '.workbench/combat-runs', report.runId, 'report.json'), 'utf8'))
  if (!isRecord(saved) || saved.venue !== 'game' || saved.scenePath !== scene || typeof saved.finishedAt !== 'string') return false
  const check = report.checks.find((row) => row.scope === 'skill' && row.passed && row.skillId && row.caseId)
  if (!check?.skillId || !check.caseId || readSetup(root).scene !== scene) return false
  const verified: PlayVerified = { runId: report.runId, skillId: check.skillId, caseId: check.caseId, at: saved.finishedAt }
  gameDir(root, '.workbench', true)
  writeJsonAtomic(join(root, playConnectionConfig), { version: 2, scene, verified })
  return true
}

export function runPlayScene(game: GymGame, scene: string, args: string[], signal?: AbortSignal) {
  if (!game.godot) throw new Error('게임 설정에서 Godot 실행 파일을 지정하세요.')
  return runHeadless(game.godot, game.path, ['--path', game.path, '--script', `res://${runtime}/check.gd`, '--', `--scene=res://${scene}`, ...args], signal)
}

export async function checkScene(game: GymGame, scene: string): Promise<string | undefined> {
  try {
    if (!scene.endsWith('.tscn') || scene !== gameResource(game.path, join(game.path, scene))) throw new Error()
  } catch { return '선택한 전투 장면을 찾을 수 없습니다. 다시 고르세요.' }
  if (!game.godot || !existsSync(game.godot)) return '게임 설정에서 Godot 실행 파일을 지정하세요.'
  const { code, log } = await runPlayScene(game, scene, ['--validate'])
  const problem = /^WORKBENCH_PLAY: (.+)$/m.exec(log)?.[1] ?? /^SCRIPT ERROR: (.+)$/m.exec(log)?.[1]
  if (code === 0 && !problem) return
  const reason = problem || log.trim().slice(-1000) || '전투 장면을 열 수 없습니다.'
  const missingImport = /\.godot\/imported\/|(?:no loader found for resource|failed loading resource).+\.(?:wav|ogg|mp3|png|webp)(?:[\s'":.]|$)/i.test(log)
  return missingImport ? `${reason}
Godot 편집기에서 이 게임을 열고 새 애드온과 소리 가져오기가 끝나면 장면 검사를 다시 실행하세요.` : reason
}

export async function validatePlayConnection(game: GymGame, gymSource?: string): Promise<GymPlayConnection> {
  const connection = readPlayConnection(game, gymSource)
  if (!connection.ready || !connection.scene) return connection
  const problem = await checkScene(game, connection.scene)
  return problem ? { ...connection, ready: false, problem } : connection
}

export async function connectPlay(game: GymGame, gymSource: string, chosen?: string): Promise<GymPlayConnectionResult> {
  try {
    if (chosen) {
      if (!readPlayConnection(game).runtimeInstalled) throw new Error('먼저 실행 애드온을 넣으세요.')
      const scene = gameResource(game.path, chosen)
      const problem = await checkScene(game, scene)
      if (problem) throw new Error(problem)
      savePlayScene(game.path, scene)
    }
    return { ok: true, connection: readPlayConnection(game, gymSource) }
  } catch (error) {
    return { ok: false, message: message(error) }
  }
}

function realpathOrOriginal(path: string): string {
  try { return realpathSync(path) } catch { return path }
}

export function godotEditorOpen(commands: string, game: string): boolean {
  const project = realpathOrOriginal(game)
  return commands.split('\n').some((line) => {
    if (!/^\s*\d+\s+.*?godot/i.test(line) || !/(?:^|\s)(?:-e|--editor)(?:\s|$)/.test(line)) return false
    const path = line.match(/(?:^|\s)--path\s+(?:"([^"]+)"|'([^']+)'|(.+?))(?=\s+-|\s*$)/)
    const argument = path?.[1] ?? path?.[2] ?? path?.[3]
    return !!argument && realpathOrOriginal(argument) === project
  })
}

function checkEditor(game: string): void {
  const commands = execFileSync('ps', ['-axo', 'pid=,args='], { encoding: 'utf8' })
  if (godotEditorOpen(commands, game)) throw new Error('Godot 편집기를 닫은 뒤 다시 누르세요.')
}

const sha = (file: Buffer) => createHash('sha256').update(file).digest('hex')

export function writeGymProject(game: string, original: Buffer, text: string): void {
  const project = join(game, 'project.godot')
  const mode = lstatSync(project).mode
  const temp = join(game, `.project-godot-${randomUUID()}.tmp`)
  try {
    writeFileSync(temp, text, { flag: 'wx', mode })
    const backups = gameDir(game, '.workbench/project-godot-backups', true)!
    checkEditor(game)
    if (!lstatSync(project).isFile() || sha(readFileSync(project)) !== sha(original)) {
      throw new Error('project.godot가 바뀌었습니다. 다시 누르세요.')
    }
    writeFileSync(join(backups, `${new Date().toISOString().replace(/[:.]/g, '-')}.godot`), original, { flag: 'wx' })
    if (!lstatSync(project).isFile() || sha(readFileSync(project)) !== sha(original)) {
      throw new Error('project.godot가 바뀌었습니다. 다시 누르세요.')
    }
    renameSync(temp, project)
  } finally {
    rmSync(temp, { force: true })
  }
}

export async function importAddon(game: GymGame, addon: 'gym' | 'workbench_play'): Promise<{ problem?: string; log?: string; warning?: string }> {
  if (!game.godot) return { warning: '게임 설정에서 Godot 실행 파일을 지정하면 가져오기까지 합니다.' }
  const result = await reimportGodot(game.godot, game.path)
  const scriptError = result.combinedTail.split('SCRIPT ERROR:').slice(1).some((error) => error.includes(`addons/${addon}/`))
  if (result.code === 0 && !scriptError) return {}
  return { problem: result.timedOut ? 'Godot 가져오기가 120초 안에 끝나지 않았습니다.' :
    result.spawnError?.message ?? 'Godot에서 애드온을 가져오지 못했습니다.', log: result.combinedTail.trim().slice(-700) }
}

export async function enableGym(game: GymGame, source: string, token?: string,
  progress?: (stage: 'files' | 'enable' | 'import') => void): Promise<GymEnableResult> {
  let stage: 'check' | 'files' | 'enable' | 'import' = 'check'
  try {
    checkGame(game.path)
    checkEditor(game.path)
    const failure = withAddonLock(game.path, (): GymEnableResult | undefined => {
      const original = readFileSync(join(game.path, 'project.godot'))
      stage = 'files'
      progress?.(stage)
      const state = readPlayAddon(game.path, source, 'gym')
      if (state.interrupted) return { ok: false, stage, problem: state.interrupted.problem ?? '애드온 바꾸기가 중간에 멈췄습니다. 먼저 되돌리세요.' }
      if (state.edited.length && token !== state.token) return { ok: false, stage, edited: state.edited, token: state.token }
      const result = updateAddonFiles(game.path, source, token ?? state.token, 'gym')
      if (!result.ok) return { ok: false, stage, problem: result.message }
      stage = 'enable'
      progress?.(stage)
      const enabled = enableGymInProject(original.toString('utf8'))
      if ('problem' in enabled) return { ok: false, stage, problem: enabled.problem }
      if (!hasEnabledGym(enabled.text)) return { ok: false, stage, problem: 'project.godot에서 Gym을 켤 수 없습니다.' }
      if (enabled.changed) writeGymProject(game.path, original, enabled.text)
      return undefined
    })
    if (failure) return failure
    stage = 'import'
    progress?.(stage)
    const imported = await importAddon(game, 'gym')
    if (imported.problem) return { ok: false, stage, problem: imported.problem, log: imported.log }
    return { ok: true, connection: readPlayConnection(game, source), warning: imported.warning }
  } catch (error) {
    return { ok: false, stage, problem: message(error) }
  }
}
