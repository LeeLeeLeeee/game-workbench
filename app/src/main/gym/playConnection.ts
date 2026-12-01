import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { GymPlayConnection, GymPlayConnectionAction, GymPlayConnectionResult } from '../../shared/gymPlayConnection'
import { isRecord, writeJsonAtomic } from '../workbench'
import { runHeadless } from './arenaRuntime'
import { hasGymAutoload } from './tscn'
import type { GymGame } from './service'
import { within } from '../infra/pathGuard'

const runtime = 'addons/workbench_play'
const runtimeScripts = ['assets.gd', 'baked_effects.gd', 'check.gd', 'combat.gd', 'judgment_draw.gd', 'workbench_play.gd']
export const playConnectionConfig = '.workbench/play-connection.json'
export const playRuntimeFiles = runtimeScripts.map((name) => `${runtime}/${name}`)

interface Setup { wiringConfirmed: boolean; scene: string | null }

function readSetup(root: string): Setup {
  const file = join(root, playConnectionConfig)
  if (!existsSync(file)) return { wiringConfirmed: false, scene: null }
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(data) || data.version !== 1 || typeof data.wiringConfirmed !== 'boolean' ||
      !(data.scene === null || typeof data.scene === 'string')) throw new Error('전투 장면 연결 기록을 읽을 수 없습니다.')
  return { wiringConfirmed: data.wiringConfirmed, scene: data.scene }
}

export function gameResource(root: string, file: string): string {
  const [base, real] = [realpathSync(root), realpathSync(file)]
  if (!within(real, base, false) || !statSync(file).isFile()) throw new Error('게임 폴더 안의 파일을 고르세요.')
  return relative(base, real).split(sep).join('/')
}

export function readPlayConnection(game: GymGame): GymPlayConnection {
  const { path } = game
  const project = join(path, 'project.godot')
  const gymCopied = ['plugin.cfg', 'plugin.gd', 'gym.gd'].every((file) => existsSync(join(path, 'addons/gym', file)))
  const gymInstalled = gymCopied && existsSync(project) && hasGymAutoload(readFileSync(project, 'utf8'))
  const runtimeInstalled = playRuntimeFiles.every((file) => existsSync(join(path, file)))
  let setup: Setup
  try { setup = readSetup(path) } catch (error) {
    return { gymCopied, gymInstalled, runtimeInstalled, wiringConfirmed: false, scene: null, ready: false,
      step: 3, problem: error instanceof Error ? error.message : String(error) }
  }
  const base = { gymCopied, gymInstalled, runtimeInstalled, ...setup, ready: false }
  if (!existsSync(project)) return { ...base, step: 1, problem: '게임 폴더에 project.godot가 없습니다.' }
  if (!gymInstalled) return { ...base, step: 1, problem: gymCopied ? 'Godot의 프로젝트 설정 → 플러그인에서 Gym을 켜세요.' : undefined }
  if (!runtimeInstalled) return { ...base, step: 2 }
  if (!setup.wiringConfirmed) return { ...base, step: 3 }
  if (!game.godot || !existsSync(game.godot)) return { ...base, step: 4, problem: '게임 설정에서 Godot 실행 파일을 지정하세요.' }
  if (!setup.scene) return { ...base, step: 4 }
  try {
    if (!setup.scene.endsWith('.tscn') || setup.scene !== gameResource(path, join(path, setup.scene))) throw new Error()
    return { ...base, ready: true }
  } catch {
    return { ...base, step: 4, problem: '선택한 전투 장면을 찾을 수 없습니다. 다시 고르세요.' }
  }
}

export function runPlayScene(game: GymGame, scene: string, args: string[], signal?: AbortSignal) {
  if (!game.godot) throw new Error('게임 설정에서 Godot 실행 파일을 지정하세요.')
  return runHeadless(game.godot, game.path, ['--path', game.path, '--script', `res://${runtime}/check.gd`, '--', `--scene=res://${scene}`, ...args], signal)
}

async function checkScene(game: GymGame, scene: string): Promise<string | undefined> {
  const { code, log } = await runPlayScene(game, scene, ['--validate'])
  const problem = /^WORKBENCH_PLAY: (.+)$/m.exec(log)?.[1] ?? /^SCRIPT ERROR: (.+)$/m.exec(log)?.[1]
  if (code === 0 && !problem) return
  const reason = problem || log.trim().slice(-1000) || '전투 장면을 열 수 없습니다.'
  const missingImport = /\.godot\/imported\/|(?:no loader found for resource|failed loading resource).+\.(?:wav|ogg|mp3|png|webp)(?:[\s'":.]|$)/i.test(log)
  return missingImport ? `${reason}
Godot 편집기에서 이 게임을 열고 새 애드온과 소리 가져오기가 끝나면 장면 검사를 다시 실행하세요.` : reason
}

export async function validatePlayConnection(game: GymGame): Promise<GymPlayConnection> {
  const connection = readPlayConnection(game)
  if (!connection.ready || !connection.scene) return connection
  const problem = await checkScene(game, connection.scene)
  return problem ? { ...connection, ready: false, step: 4, problem } : connection
}

function copyAddonFiles(source: string, target: string): void {
  mkdirSync(target, { recursive: true })
  if (!lstatSync(target).isDirectory()) throw new Error('게임 안의 실제 addons 폴더가 필요합니다.')
  for (const file of readdirSync(source, { withFileTypes: true })) {
    if (file.name.startsWith('.')) continue
    if (file.isDirectory()) copyAddonFiles(join(source, file.name), join(target, file.name))
    if (!file.isFile()) continue
    try { copyFileSync(join(source, file.name), join(target, file.name), constants.COPYFILE_EXCL) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  }
}

function copyAddon(game: string, repo: string, name: string): void {
  const addons = join(game, 'addons')
  mkdirSync(addons, { recursive: true })
  if (!lstatSync(addons).isDirectory()) throw new Error('게임 안의 실제 addons 폴더가 필요합니다.')
  copyAddonFiles(join(repo, 'godot/addons', name), join(addons, name))
}

export async function connectPlay(game: GymGame, repo: string, action: Exclude<GymPlayConnectionAction, 'open-guide'>, chosen?: string): Promise<GymPlayConnectionResult> {
  try {
    const current = readPlayConnection(game)
    const config = join(game.path, playConnectionConfig)
    if (action === 'install-gym' || action === 'install-runtime') {
      if (!existsSync(join(game.path, 'project.godot'))) throw new Error('게임 폴더에 project.godot가 없습니다.')
      if (action === 'install-runtime' && !current.gymInstalled) throw new Error('먼저 검사 애드온을 켜세요.')
      copyAddon(game.path, repo, action === 'install-gym' ? 'gym' : 'workbench_play')
    } else if (action === 'confirm-wiring') {
      if (!current.gymInstalled || !current.runtimeInstalled) throw new Error('먼저 두 애드온을 넣으세요.')
      writeJsonAtomic(config, { version: 1, ...readSetup(game.path), wiringConfirmed: true })
    } else if (chosen) {
      if (!current.gymInstalled || !current.runtimeInstalled || !current.wiringConfirmed) throw new Error('03 잇기까지 마치세요.')
      const scene = gameResource(game.path, chosen)
      if (!scene.endsWith('.tscn')) throw new Error('Godot 전투 장면(.tscn)을 고르세요.')
      const problem = await checkScene(game, scene)
      if (problem) throw new Error(problem)
      writeJsonAtomic(config, { version: 1, wiringConfirmed: true, scene })
    }
    return { ok: true, connection: readPlayConnection(game) }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
