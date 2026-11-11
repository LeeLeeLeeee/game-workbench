import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { DEFAULT_ARENA, deliveryOf, simulateArena, type ArenaScene, type ArenaPlayResult } from '../../shared/arena'
import { DEFAULT_COMBAT, combatSceneProblems, type CombatRunInput, type CombatRunResult } from '../../shared/combat'
import { parseBundle } from '../../shared/experiments'
import type { CharacterView, MotionView } from '../../shared/types'
import { getCharacter } from '../assets/scan'
import type { GymGame } from './service'

const running = new Set<string>()
/** A versioned, playable scene inside the selected game. Original game scripts and art are preserved. */
export function runArena(game: GymGame, repo: string, input: CombatRunInput, play: true): Promise<ArenaPlayResult>
export function runArena(game: GymGame, repo: string, input: CombatRunInput, play: false): Promise<CombatRunResult>
export async function runArena(game: GymGame, repo: string, input: CombatRunInput, play: boolean): Promise<CombatRunResult | ArenaPlayResult> {
  if (!game.godot) return { ok: false, message: '설정에서 Godot 실행 파일을 지정하세요.' }
  if (running.has(game.id)) return { ok: false, message: '맵 전투 내보내기가 실행 중입니다.' }
  const parsed = parseBundle(input.bundle), problems = combatSceneProblems(input.scene)
  if ('problem' in parsed) return { ok: false, message: parsed.problem }
  if (problems.length || !input.scene.arena) return { ok: false, message: problems.join(' · ') || '맵 전투 설정이 없습니다.' }
  const source = parsed.bundle.skill
  const skill = { ...source, combat: { ...(source.combat ?? DEFAULT_COMBAT), delivery: deliveryOf(source) } }
  const attacker = getCharacter(game.path, skill.character), target = getCharacter(game.path, input.target)
  const motion = attacker?.motions.find((m) => m.name === skill.motion)
  if (!attacker || !motion || !target || (target.kind ?? 'character') !== 'character') return { ok: false, message: '공격자·동작·피격자를 찾을 수 없습니다.' }
  if (skill.activeEnd >= motion.sheet.frameCount) return { ok: false, message: '유효 구간이 동작 프레임 수를 넘습니다.' }
  const map = input.scene.map ? getCharacter(game.path, input.scene.map) : null
  const prop = input.scene.prop ? getCharacter(game.path, input.scene.prop) : null
  if (input.scene.map && map?.presentation?.kind !== 'map') return { ok: false, message: '등록 맵 배치 정보를 찾을 수 없습니다.' }
  if (input.scene.prop && prop?.presentation?.kind !== 'prop') return { ok: false, message: '등록 프롭을 찾을 수 없습니다.' }
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  const dir = join(game.path, '.workbench/arena-runs', id), sceneDir = join(game.path, 'gym/workbench_arena')
  const durationsOf = (m: MotionView): number[] => m.durations ?? Array.from({ length: m.sheet.frameCount }, () => Math.round(1000 / (m.fps || 10)))
  const durations = durationsOf(motion)
  running.add(game.id)
  try {
    mkdirSync(join(dir, 'art'), { recursive: true }); mkdirSync(sceneDir, { recursive: true })
    const files: { path: string; sha256: string }[] = []
    const art: Record<string, { path: string; width: number; height: number; durations: number[] }> = {}
    const saveArt = (key: string, m: MotionView | undefined): void => {
      if (!m) return
      const bytes = readFileSync(join(game.path, m.file)), destination = join(dir, 'art', `${key}.png`)
      writeFileSync(destination, bytes)
      files.push({ path: m.file, sha256: createHash('sha256').update(bytes).digest('hex') })
      art[key] = { path: `res://${relative(game.path, destination).replaceAll('\\', '/')}`, width: m.sheet.frameWidth, height: m.sheet.frameHeight, durations: durationsOf(m) }
    }
    const idleOf = (v: CharacterView): MotionView | undefined => v.motions.find((m) => m.name === 'idle') ?? v.motions[0]
    saveArt('attack', motion); saveArt('idle', idleOf(attacker)); saveArt('target', idleOf(target)); if (prop) saveArt('prop', prop.motions[0])
    const base = { ...skill, staging: { ...skill.staging, knockback: 0 }, combat: { ...skill.combat, delivery: { ...skill.combat.delivery, kind: 'area' as const, radius: 60, maxHits: 3, lifetimeMs: 900 } } }
    const wallScene: ArenaScene = { ...structuredClone(DEFAULT_ARENA), obstacles: [{ x: 120, y: 64, width: 16, height: 96, kind: 'terrain' }], inputs: [{ time: 0, dx: 1, dy: 0, fire: true, aimX: 210, aimY: 112 }] }
    const cases = [
      { name: '현재 조작 기록', skill, scene: input.scene.arena, durations },
      { name: '투사체 · 벽 소멸과 이동 충돌', skill: { ...skill, combat: { ...skill.combat, delivery: { ...skill.combat.delivery, kind: 'projectile' as const } } }, scene: wallScene, durations },
      { name: '범위 · 3개 대상 · 방어·무적·다단히트', skill: base, scene: { ...structuredClone(DEFAULT_ARENA), aim: { x: 225, y: 115 }, inputs: [{ time: 0, dx: 0, dy: 0, fire: true, aimX: 225, aimY: 115 }] }, durations }
    ].map((entry) => {
      const end = simulateArena(entry.skill, entry.skill.combat, entry.scene, entry.durations).at(-1)!
      return { ...entry, expected: { x: end.x, y: end.y, targets: end.targets.map((t) => ({ hp: t.hp, hits: t.hits, x: t.x, y: t.y })), events: end.events.map((e) => [e.time, e.kind, e.target ?? '', e.damage ?? -1]) } }
    })
    const runtime = readFileSync(join(repo, 'tools/gym/arena_runtime.gd'))
    files.push({ path: 'tools/gym/arena_runtime.gd', sha256: createHash('sha256').update(runtime).digest('hex') })
    writeFileSync(join(dir, 'runtime.gd'), runtime)
    const runScript = `res://${relative(game.path, dir).replaceAll('\\', '/')}/runtime.gd`
    writeFileSync(join(dir, 'launch.gd'), `extends SceneTree\nfunc _initialize():\n\troot.add_child.call_deferred(load("${runScript}").new())\n`)
    const payload = { version: 1, bundle: parsed.bundle, skill, scene: input.scene.arena, durations, art, map: map?.presentation?.kind === 'map' ? map.presentation.data : null, files, cases, resultPath: join(dir, 'result.json') }
    writeFileSync(join(dir, 'input.json'), JSON.stringify(payload, null, 2))
    writeFileSync(join(sceneDir, 'runtime.gd'), runtime)
    writeFileSync(join(sceneDir, 'launch.gd'), 'extends SceneTree\nfunc _initialize():\n\troot.add_child.call_deferred(load("res://gym/workbench_arena/runtime.gd").new())\n')
    writeFileSync(join(sceneDir, 'arena.tscn'), '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://gym/workbench_arena/runtime.gd" id="1"]\n\n[node name="WorkbenchArena" type="Node2D"]\nscript = ExtResource("1")\n')
    writeFileSync(join(sceneDir, 'default.json'), JSON.stringify(payload, null, 2))
    const args = ['--path', game.path, '--script', `res://${relative(game.path, dir).replaceAll('\\', '/')}/launch.gd`, '--', `--arena-input=${join(dir, 'input.json')}`]
    if (play) {
      const child = spawn(game.godot, args, { cwd: game.path, detached: true, stdio: 'ignore' })
      await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
      child.unref()
      return { ok: true, dir: relative(game.path, sceneDir) }
    }
    const exit = await new Promise<{ code: number | null; log: string }>((resolve) => {
      const child = spawn(game.godot!, ['--headless', ...args, '--arena-check'], { cwd: game.path })
      let log = ''
      const collect = (data: Buffer): void => { log = (log + data.toString()).slice(-30000) }
      child.stdout.on('data', collect); child.stderr.on('data', collect)
      const timer = setTimeout(() => child.kill(), 30000)
      child.once('error', (e) => { clearTimeout(timer); resolve({ code: -1, log: e.message }) })
      child.once('close', (code) => { clearTimeout(timer); resolve({ code, log }) })
    })
    writeFileSync(join(dir, 'godot.log'), exit.log)
    if (exit.code !== 0) return { ok: false, message: `Godot 장면 실행 실패: ${relative(game.path, dir)}/godot.log · ${exit.log.slice(-800)}` }
    const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) as { checks: { name: string; passed: boolean; detail: string }[] }
    const report = { ok: true as const, dir: relative(game.path, dir), passed: result.checks.every((c) => c.passed), checks: result.checks }
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2))
    return report
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) } }
  finally { running.delete(game.id) }
}
