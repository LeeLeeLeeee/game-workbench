import { runArena } from './arena'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { COMBAT_FLOOR, DEFAULT_COMBAT, DEFAULT_SCENE, combatPlacementProblems, combatSceneProblems, simulateCombat, type CombatBox, type CombatRunInput, type CombatRunResult } from '../../shared/combat'
import { parseBundle } from '../../shared/experiments'
import { newSkill } from '../../shared/playAssets'
import { getCharacter } from '../assets/scan'
import type { GymGame } from './service'

const running = new Set<string>()
/** Independent native physics probe, isolated from the user's project and scripts. It never modifies game assets. */
export async function runCombat(game: GymGame, repo: string, input: CombatRunInput): Promise<CombatRunResult> {
  if (input.scene?.arena) return runArena(game, repo, input, false)
  if (!game.godot) return { ok: false, message: '설정에서 Godot 실행 파일을 지정하세요.' }
  if (running.has(game.id)) return { ok: false, message: '이 게임의 Godot 판정 검사가 이미 실행 중입니다.' }
  const parsed = parseBundle(input.bundle)
  const problems = combatSceneProblems(input.scene)
  if ('problem' in parsed) return { ok: false, message: parsed.problem }
  if (problems.length) return { ok: false, message: problems.join(' · ') }
  const bundle = parsed.bundle, scene = input.scene
  const attacker = getCharacter(game.path, bundle.skill.character), target = getCharacter(game.path, input.target)
  const motion = attacker?.motions.find((m) => m.name === bundle.skill.motion)
  if (!motion || !target || (target.kind ?? 'character') !== 'character') return { ok: false, message: '공격 동작 또는 피격자 에셋을 찾을 수 없습니다.' }
  if (bundle.skill.activeEnd >= motion.sheet.frameCount) return { ok: false, message: '유효 프레임이 등록 동작의 프레임 수를 넘습니다.' }
  const views = [attacker, target]
  const durations = motion.durations ?? Array.from({ length: motion.sheet.frameCount }, () => Math.round(1000 / (motion.fps || 10)))
  let obstacle: CombatBox | null = null
  if (scene.map) {
    const map = getCharacter(game.path, scene.map)
    if (map?.presentation?.kind !== 'map') return { ok: false, message: '등록 맵 배치 정보가 없습니다.' }
    views.push(map)
  }
  if (scene.prop) {
    const prop = getCharacter(game.path, scene.prop)
    if (prop?.presentation?.kind !== 'prop') return { ok: false, message: '등록 프롭의 충돌 정보가 없습니다.' }
    const p = prop.presentation.data
    obstacle = { ...p.collision, x: scene.propX - p.anchor[0] + p.collision.x, y: COMBAT_FLOOR - p.anchor[1] + p.collision.y }
    views.push(prop)
    const placement = combatPlacementProblems(scene, obstacle)
    if (placement.length) return { ok: false, message: placement.join(' · ') }
  }
  for (const name of Object.values(scene.reactions)) if (name && !target.motions.some((m) => m.name === name)) return { ok: false, message: `피격 동작 ${name}이 없습니다.` }
  const baseline = { ...newSkill('probe-dash', '검사 돌진', 'knight', 'attack', 8, 2), activeStart: 1, activeEnd: 3,
    hitbox: { x: 4, y: -30, width: 28, height: 28 }, damage: 10, cooldownMs: 1200,
    staging: { ...bundle.skill.staging, hitstop: 70, knockback: 40 }, combat: { ...DEFAULT_COMBAT, dashDistance: 60 } }
  const cases = [
    { name: '현재 설정 · 앱과 Godot 비교', skill: bundle.skill, scene, durations, obstacle },
    { name: '거리 안 · 1회 피해', skill: baseline, scene: DEFAULT_SCENE, durations: Array(8).fill(100) as number[], obstacle: null },
    { name: '거리 밖 · 피해와 밀림 없음', skill: baseline, scene: { ...DEFAULT_SCENE, targetX: 240 }, durations: Array(8).fill(100) as number[], obstacle: null },
    { name: '벽 앞 · 밀림 정지', skill: baseline, scene: { ...DEFAULT_SCENE, wallX: 170 }, durations: Array(8).fill(100) as number[], obstacle: null },
    { name: '경직 · 행동 불가 후 회복', skill: baseline, scene: DEFAULT_SCENE, durations: Array(8).fill(100) as number[], obstacle: null },
    { name: 'HP 0 · 사망 유지', skill: baseline, scene: { ...DEFAULT_SCENE, targetHp: 5 }, durations: Array(8).fill(100) as number[], obstacle: null },
    { name: '프롭 · 밀림 정지', skill: baseline, scene: DEFAULT_SCENE, durations: Array(8).fill(100) as number[], obstacle: { x: 175, y: 143, width: 10, height: 5 } }
  ].map((entry) => {
    const replay = simulateCombat(entry.skill, entry.scene, entry.durations, entry.obstacle)
    return { ...entry, total: replay.total, expected: { hit: replay.hitAt !== null, hp: replay.samples.at(-1)!.hp, x: replay.samples.at(-1)!.targetX, state: replay.samples.at(-1)!.targetState, wall: replay.wallAt !== null } }
  })
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  const dir = join(game.path, '.workbench/combat-runs', id)
  running.add(game.id)
  try {
    mkdirSync(dir, { recursive: true })
    const script = readFileSync(join(repo, 'tools/gym/combat_probe.gd'))
    const sha = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')
    const paths = views.flatMap((view) => view ? readdirSync(join(game.path, view.dir)).filter((file) => /\.(png|json)$/.test(file)).map((file) => join(view.dir, file)) : [])
    paths.push(...bundle.effects.filter((e) => e.style === 'sheet').map((e) => `assets/effects/${e.id}/sheet.png`))
    const files = [...new Set(paths)].map((path) => ({ path, sha256: sha(readFileSync(join(game.path, path))) }))
    writeFileSync(join(dir, 'input.json'), JSON.stringify({ version: 1, bundle, scene, target: input.target, files, probeSha256: sha(script), cases }, null, 2))
    writeFileSync(join(dir, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Workbench combat probe"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    writeFileSync(join(dir, 'probe.gd'), script)
    const exit = await new Promise<{ code: number | null; log: string }>((resolve) => {
      const child = spawn(game.godot!, ['--headless', '--path', dir, '--script', 'probe.gd'], { cwd: dir })
      let log = ''
      child.stdout.on('data', (data: Buffer) => { log += data.toString().slice(0, 20000) })
      child.stderr.on('data', (data: Buffer) => { log += data.toString().slice(0, 20000) })
      const timer = setTimeout(() => { child.kill(); }, 30000)
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, log: e.message }) })
      child.on('close', (code) => { clearTimeout(timer); resolve({ code, log }) })
    })
    writeFileSync(join(dir, 'godot.log'), exit.log)
    if (exit.code !== 0) return { ok: false, message: `Godot 검사를 끝내지 못했습니다. ${relative(game.path, dir)}/godot.log를 확인하세요. ${exit.log.slice(-700)}` }
    const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) as { checks: { name: string; passed: boolean; detail: string }[] }
    const changed = files.filter((f) => !existsSync(join(game.path, f.path)) || sha(readFileSync(join(game.path, f.path))) !== f.sha256)
    if (changed.length) result.checks.push({ name: '입력 버전', passed: false, detail: `실행 중 변경됨: ${changed.map((f) => f.path).join(', ')}` })
    const report = { ok: true as const, dir: relative(game.path, dir), passed: result.checks.every((check) => check.passed), checks: result.checks }
    writeFileSync(join(dir, 'report.json'), JSON.stringify({ ...report, finishedAt: new Date().toISOString() }, null, 2))
    return report
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) } }
  finally { running.delete(game.id) }
}
