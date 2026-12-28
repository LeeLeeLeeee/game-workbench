import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { idleMotion, motionDurations } from '../../shared/motionUse'
import { DEFAULT_ARENA, deliveryOf, legacyArenaDelivery, simulateArena, type ArenaScene, type ArenaPlayResult } from '../../shared/arena'
import { combatSceneProblems, type CombatScene, type CombatRunInput, type CombatRunResult } from '../../shared/combat'
import { arenaRules } from '../../shared/arenaCombat'
import { withHead } from '../../shared/characterStage'
import { statusRule } from '../assets/statuses'
import { snakeHead } from '../characterSettings'
import { parseBundle } from '../../shared/experiments'
import type { ActionResult, CharacterView, MotionView } from '../../shared/types'
import { findSkillMotion, type PlayBundle } from '../../shared/playAssets'
import { getCharacter } from '../assets/scan'
import { gameWindowArgs } from '../infra/gameWindow'
import { installArenaRuntime, runHeadless, runtimeSkill, sha256 } from './arenaRuntime'
import type { GymGame } from './service'

type ArenaError = Extract<ActionResult, { ok: false }>
type ArenaEngine = NonNullable<Parameters<typeof installArenaRuntime>[2]>

interface ArenaInput {
  game: GymGame & { godot: string }
  bundle: PlayBundle
  scene: CombatScene & { arena: ArenaScene }
  attacker: CharacterView
  motion: MotionView
  target: CharacterView
  map: CharacterView | null
  prop: CharacterView | null
}

const running = new Set<string>()

function prepareArena(game: ArenaInput['game'], input: CombatRunInput): ArenaInput | ArenaError {
  const parsed = parseBundle(input.bundle)
  const problems = combatSceneProblems(input.scene)
  if ('problem' in parsed) return { ok: false, message: parsed.problem }
  if (problems.length || !input.scene.arena) return { ok: false, message: problems.join(' · ') || '맵 전투 설정이 없습니다.' }
  const skill = parsed.bundle.skill
  const attacker = getCharacter(game.path, skill.character)
  const target = getCharacter(game.path, input.target)
  const motion = findSkillMotion(attacker?.motions, skill.motion)
  if (!attacker || !motion || !target || (target.kind ?? 'character') !== 'character') return { ok: false, message: '공격자·동작·피격자를 찾을 수 없습니다.' }
  if (skill.activeEnd >= motion.sheet.frameCount) return { ok: false, message: '유효 구간이 동작 프레임 수를 넘습니다.' }
  const map = input.scene.map ? getCharacter(game.path, input.scene.map) : null
  const prop = input.scene.prop ? getCharacter(game.path, input.scene.prop) : null
  if (input.scene.map && map?.presentation?.kind !== 'map') return { ok: false, message: '등록 맵 배치 정보를 찾을 수 없습니다.' }
  if (input.scene.prop && prop?.presentation?.kind !== 'prop') return { ok: false, message: '등록 소품을 찾을 수 없습니다.' }
  return { game, bundle: parsed.bundle, scene: { ...input.scene, arena: input.scene.arena }, attacker, motion, target, map, prop }
}

async function withArena<T>(game: GymGame, input: CombatRunInput, run: (arena: ArenaInput) => Promise<T>): Promise<T | ArenaError> {
  if (!game.godot) return { ok: false, message: '설정에서 Godot 실행 파일을 지정하세요.' }
  if (running.has(game.id)) return { ok: false, message: '맵 전투 내보내기가 실행 중입니다.' }
  running.add(game.id)
  try {
    const arena = prepareArena({ ...game, godot: game.godot }, input)
    return 'ok' in arena ? arena : await run(arena)
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  } finally {
    running.delete(game.id)
  }
}

function checksFor(skill: ReturnType<typeof runtimeSkill>, scene: ArenaScene, durations: number[]) {
  const base = { ...skill, staging: { ...skill.staging, knockback: 0 }, combat: { ...skill.combat, delivery: { ...legacyArenaDelivery(skill), kind: 'area' as const, radius: 60, maxHits: 3, lifetimeMs: 900 } } }
  const wallScene: ArenaScene = { ...structuredClone(DEFAULT_ARENA), obstacles: [{ x: 120, y: 64, width: 16, height: 96, kind: 'terrain' }], inputs: [{ time: 0, dx: 1, dy: 0, fire: true, aimX: 210, aimY: 112 }] }
  return [
    { name: '현재 조작 기록', skill, scene, durations },
    { name: '투사체 · 벽 소멸과 이동 충돌', skill: { ...skill, combat: { ...skill.combat, delivery: { ...legacyArenaDelivery(skill), kind: 'projectile' as const } } }, scene: wallScene, durations },
    { name: '범위 · 3개 대상 · 방어·무적·다단히트', skill: base, scene: { ...structuredClone(DEFAULT_ARENA), aim: { x: 225, y: 115 }, inputs: [{ time: 0, dx: 0, dy: 0, fire: true, aimX: 225, aimY: 115 }] }, durations }
  ].map((entry) => {
    const end = simulateArena(entry.skill, entry.skill.combat, entry.scene, entry.durations).at(-1)!
    return { ...entry, expected: { x: end.x, y: end.y, targets: end.targets.map((t) => ({ hp: t.hp, hits: t.hits, x: t.x, y: t.y })), events: end.events.map((e) => [e.time, e.kind, e.target ?? '', e.damage ?? -1]) } }
  })
}

function stageArena(arena: ArenaInput, repo: string, engine: ArenaEngine, makeChecks?: typeof checksFor) {
  const { game, bundle, scene, attacker, motion, target, map, prop } = arena
  const modern = engine === 'modern', head = snakeHead(game.path, target)
  const skill = runtimeSkill(bundle.skill, modern)
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  const dir = join(game.path, '.workbench/arena-runs', id)
  const sceneDir = join(game.path, 'gym/workbench_arena')
  const durations = motionDurations(motion)
  const cases = makeChecks?.(skill, scene.arena, durations) ?? []
  mkdirSync(join(dir, 'art'), { recursive: true })
  mkdirSync(sceneDir, { recursive: true })
  const files: { path: string; sha256: string }[] = []
  const art: Record<string, { path: string; width: number; height: number; durations: number[]; scale?: number; groundY?: number }> = {}
  const saveArt = (key: string, m: MotionView | undefined, actor?: CharacterView): void => {
    if (!m) return
    const bytes = readFileSync(join(game.path, m.file)), destination = join(dir, 'art', `${key}.png`)
    writeFileSync(destination, bytes)
    files.push({ path: m.file, sha256: sha256(bytes) })
    art[key] = { path: `res://${relative(game.path, destination).replaceAll('\\', '/')}`, width: m.sheet.frameWidth, height: m.sheet.frameHeight,
      durations: motionDurations(m), ...(actor && { scale: actor.gameScale ?? 1, groundY: m.groundY }) }
  }
  saveArt('attack', motion, attacker)
  saveArt('idle', idleMotion(attacker.motions), attacker)
  saveArt('target', idleMotion(target.motions), target)
  if (prop) saveArt('prop', prop.motions[0])
  files.push(...installArenaRuntime(repo, dir, engine))
  const runScript = `res://${relative(game.path, dir).replaceAll('\\', '/')}/runtime.gd`
  writeFileSync(join(dir, 'launch.gd'), `extends SceneTree\nfunc _initialize():\n\troot.add_child.call_deferred(load("${runScript}").new())\n`)
  const payload = { version: modern ? 2 : 1, ...(modern ? { rules: { ...arenaRules(game.view ?? 'side', scene, head ? withHead(target, head) : target), ...statusRule(game.path, bundle.skill) } } : {}), bundle, skill, scene: scene.arena, durations, art, map: map?.presentation?.kind === 'map' ? map.presentation.data : null, files, cases, resultPath: join(dir, 'result.json') }
  writeFileSync(join(dir, 'input.json'), JSON.stringify(payload, null, 2))
  installArenaRuntime(repo, sceneDir, engine)
  writeFileSync(join(sceneDir, 'launch.gd'), 'extends SceneTree\nfunc _initialize():\n\troot.add_child.call_deferred(load("res://gym/workbench_arena/runtime.gd").new())\n')
  writeFileSync(join(sceneDir, 'arena.tscn'), '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://gym/workbench_arena/runtime.gd" id="1"]\n\n[node name="WorkbenchArena" type="Node2D"]\nscript = ExtResource("1")\n')
  writeFileSync(join(sceneDir, 'default.json'), JSON.stringify(payload, null, 2))
  const args = ['--path', game.path, '--script', `res://${relative(game.path, dir).replaceAll('\\', '/')}/launch.gd`, '--', `--arena-input=${join(dir, 'input.json')}`]
  return { dir, sceneDir, args }
}

/** Opens a versioned, playable scene using the engine for the source skill. */
export function playArena(game: GymGame, repo: string, input: CombatRunInput): Promise<ArenaPlayResult> {
  return withArena(game, input, async (arena) => {
    const { sceneDir, args } = stageArena(arena, repo, deliveryOf(arena.bundle.skill) ? 'modern' : 'legacy')
    const child = spawn(arena.game.godot, [...gameWindowArgs(game.path), ...args], { cwd: game.path, detached: true, stdio: 'ignore' })
    await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
    child.unref()
    return { ok: true as const, dir: relative(game.path, sceneDir) }
  })
}

/** Runs the saved 8 ms parity cases in the legacy engine. */
export function runArenaChecks(game: GymGame, repo: string, input: CombatRunInput): Promise<CombatRunResult> {
  return withArena(game, input, async (arena) => {
    const { dir, args } = stageArena(arena, repo, 'legacy', checksFor)
    const exit = await runHeadless(arena.game.godot, game.path, [...args, '--arena-check'])
    writeFileSync(join(dir, 'godot.log'), exit.log)
    if (exit.code !== 0) return { ok: false as const, message: `Godot 장면 실행 실패: ${relative(game.path, dir)}/godot.log · ${exit.log.slice(-800)}` }
    const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) as { checks: { name: string; passed: boolean; detail: string }[] }
    const report = { ok: true as const, dir: relative(game.path, dir), passed: result.checks.every((c) => c.passed), checks: result.checks }
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2))
    return report
  })
}
