import { execFile } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { runCombat } from '../../src/main/gym/combat'
import { createArena, type ArenaRules, type ArenaScene, type CombatEvent } from '../../src/shared/arena'
import { stepCombatArena } from '../../src/shared/arenaCombat'
import type { BodySheet } from '../../src/shared/bodyBox'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type SkillCase } from '../../src/shared/combat'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { STATUS_KINDS, STATUS_RAMPS, STATUS_SAMPLES, STATUSES_FILE, type SkillStatus, type StatusMove } from '../../src/shared/status/status'
import { bodyColour, standOf, STATUS_PIECES, statusFigure, statusLook, type StatusDot, type StatusPiece } from '../../src/shared/status/statusLook'
import { requirePrereqs } from '../fixtures/test-prereqs'

// W192: a status runs and looks the same in the app and in the game.
const repo = join(__dirname, '../../..')
const godot = requirePrereqs('godot').godot ?? ''
const { ice, fire, poison, shock } = STATUS_SAMPLES
let game = ''
beforeAll(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-status-godot-'))
  for (const id of ['knight', 'slime_lava']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', id), join(game, 'assets/characters', id), { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, STATUSES_FILE), JSON.stringify({ version: 1, statuses: { 'status-1': { ...fire, name: '센 불', damagePerSecond: 5 } } }))
})
afterAll(() => rmSync(game, { recursive: true, force: true }))

const made = newSkill('status', '상태', 'knight', 'attack', 8, 1, 'melee')
const skill = (status: SkillStatus | string, more: Partial<SkillFile> = {}): SkillFile => ({ ...made, activeStart: 1, activeEnd: 2, damage: 3, cooldownMs: 900,
  staging: { ...made.staging, hitstop: 40, knockback: 6 }, hitboxes: [{ id: 'one', group: 1, from: 1, to: 2, box: { x: 0, y: -32, width: 90, height: 35 } }], ...more,
  combat: { ...DEFAULT_COMBAT, stunMs: 200, delivery: { kind: 'melee' }, status } })

const run = async (tested: SkillFile, presses: number[], durationMs: number, target: Partial<ArenaScene['targets'][number]> = {}, view: 'side' | 'top' = 'side'): Promise<CombatEvent[]> => {
  const aim = { x: 200, y: 146 }, still = { dx: 0, dy: 0, aimX: 200, aimY: 146 }
  const scene: ArenaScene = { attacker: { x: 110, y: 146 }, aim, obstacles: [], durationMs,
    targets: [{ id: 'A', x: 136, y: 146, hp: 60, resistance: 0, defense: 'normal', blockPercent: 100, invincibleMs: 0, ...target }],
    inputs: presses.flatMap((time) => [{ ...still, time, fire: true }, { ...still, time: time + 1, fire: false }]) }
  const row: SkillCase = { id: 'one', name: 'one', targetAsset: 'slime_lava', view, scene, expect: {} }
  const result = await runCombat({ id: 'status', name: 'status', path: game, godot, view }, repo,
    { bundle: { skill: tested, effects: [] }, scene: DEFAULT_SCENE, target: row.targetAsset }, undefined, { scope: 'skill', checks: { version: 1, cases: [row] } })
  if (!result.ok) throw new Error(result.message)
  const check = result.checks[0]
  expect(check, JSON.stringify(check).slice(0, 3000)).toMatchObject({ parity: true })
  return check.godotActual!.events
}
const count = (events: CombatEvent[], kind: CombatEvent['kind']): number => events.filter((event) => event.kind === kind).length

it('starts, hurts, starts anew and ends at the same millisecond in the app and in Godot', async () => {
  const again = await run(skill(fire), [0, 950, 1900], 6500)
  expect([count(again, 'status'), count(again, 'status-damage'), count(again, 'status-end')]).toEqual([3, 4, 1])
  const named = await run(skill('status-1'), [0], 4500, {}, 'top')
  expect(named.filter(({ kind }) => kind === 'status-damage').map(({ damage }) => damage)).toEqual([5, 5, 5])
  const dies = await run(skill({ ...poison, damagePerSecond: 4 }), [0], 5000, { hp: 9 })
  expect(dies.filter(({ kind }) => ['kill', 'status-end'].includes(kind)).map(({ kind }) => kind)).toEqual(['kill', 'status-end'])
  for (const status of [ice, shock, poison]) expect(count(await run(skill(status), [0, 950], 6000), 'status-end')).toBe(1)
  expect(count(await run(skill(ice), [0, 950, 1900, 2850], 8000, { stopLimited: true }), 'status')).toBe(4)
  expect(count(await run(skill(fire), [0], 2000, { defense: 'block' }), 'status')).toBe(0)
  expect(count(await run(skill(fire), [0], 2000, { defense: 'invincible', invincibleMs: 9000 }), 'status')).toBe(0)
  expect(count(await run(skill(fire), [0], 2000, { hp: 3 }), 'status')).toBe(0)
})

const SHEET = { knight: ['idle', 'attack'], slime_lava: ['idle'] } as const
interface Cut { file: string; frame: number; width: number; height: number }

it('changes, slows the attacker and looks the same', async () => {
  const dir = join(game, 'look')
  mkdirSync(dir)
  cpSync(join(repo, 'godot/addons/workbench_play'), join(dir, 'addons/workbench_play'), { recursive: true })
  copyFileSync(join(__dirname, '../fixtures/skill-status.gd'), join(dir, 'test.gd'))
  writeFileSync(join(dir, 'project.godot'), 'config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
  const hurtboxes = [{ id: 'body', from: 0, to: 2, box: { x: -12, y: -30, width: 24, height: 30 } }]
  writeFileSync(join(dir, 'hero.json'), JSON.stringify({ motions: Object.fromEntries(['attack', 'idle'].map((name) => [name, { frameWidth: 8, frameHeight: 8, frameCount: 3, durations: [100, 100, 100], loop: true, hurtboxes }])) }))
  writeFileSync(join(dir, 'idle.png'), PNG.sync.write(new PNG({ width: 24, height: 8 })))
  const swing: SkillFile = { ...skill(fire), character: 'hero', activeEnd: 1, cooldownMs: 0, hitboxes: [{ id: 'a', from: 1, to: 1, group: 1, box: { x: 0, y: -30, width: 60, height: 30 } }] }
  writeFileSync(join(dir, 'skill.json'), JSON.stringify(skillDefinition(swing)))

  // From fire to ice to poison, while the attacker is slowed, stopped and free again.
  const changes: { at: number; status?: SkillStatus; held?: StatusMove | null }[] = [{ at: 900, status: ice }, { at: 1500, held: 'slow' }, { at: 2600, held: 'stop' }, { at: 3300, held: null }, { at: 3400, status: poison }]
  const presses = Array.from({ length: 24 }, (_, i) => i * 250), ms = 9000

  const sheets = new Map<string, BodySheet>()
  const cuts: Cut[] = Object.entries(SHEET).flatMap(([id, motions]) => motions.flatMap((motion) => {
    const from = join(game, 'assets/characters', id), file = `${id}-${motion}.png`
    copyFileSync(join(from, `${motion}.png`), join(dir, file))
    const { frameWidth: width, frameHeight: height, frameCount } = (JSON.parse(readFileSync(join(from, 'asset.json'), 'utf8')) as { motions: Record<string, { frameWidth: number; frameHeight: number; frameCount: number }> }).motions[motion]
    sheets.set(file, { data: PNG.sync.read(readFileSync(join(dir, file))).data, frameWidth: width, frameHeight: height, frameCount, feet: height })
    return Array.from({ length: frameCount }, (_, frame) => ({ file, frame, width, height }))
  }))
  const standing = (cut: Cut): Cut => cuts.find((one) => one.file === cut.file.replace('attack', 'idle'))!
  const strong = (status: SkillStatus, strength: number, cover = status.cover): SkillStatus => ({ ...status, cover,
    layers: { ground: { on: true, strength }, body: { on: true }, attach: { on: true, strength }, scatter: { on: true, strength } } })
  const looks = cuts.flatMap((cut, i) => STATUS_KINDS.flatMap((kind, j) => [
    { cut, standing: standing(cut), status: strong(STATUS_SAMPLES[kind], 100), place: { left: -cut.width / 2, flip: i % 2 === 1, scale: 1, age: 137 + i * 211 + j * 97 } },
    { cut, standing: standing(cut), status: strong(STATUS_SAMPLES[kind], 20 + i * 23 % 181, 10 + i * 17 % 91), place: { left: -cut.width / 2, flip: i % 2 === 0, scale: [2, 1.5, 4][i % 3], age: 1000 + i * 333 } },
    { cut, standing: standing(cut), status: STATUS_SAMPLES[kind], place: { left: -cut.width / 2, flip: false, scale: 1, age: 3000, ended: i * 90 } }
  ]))
  const pictures = looks.filter(({ place }, i) => i % 5 === 0 && place.scale <= 2 && Number.isInteger(place.scale)).slice(0, 24)
  writeFileSync(join(dir, 'input.json'), JSON.stringify({ fight: { changes, presses, ms }, looks, pictures }))

  // The window draws what a headless Godot cannot; they write the pictures and the numbers apart.
  const args = ['--path', dir, '--fixed-fps', '60', '--script', 'res://test.gd']
  const start = async (more: string[]) => { const { stdout, stderr } = await promisify(execFile)(godot, [...more, ...args], { timeout: 90_000 }); expect(stdout + stderr).not.toMatch(/SCRIPT ERROR|SHADER ERROR|Parse Error/) }
  await start(['--headless'])
  const out = JSON.parse(readFileSync(join(dir, 'output.json'), 'utf8')) as { fight: unknown; looks: { body: number[]; look: Record<string, unknown[]> }[] }

  const rules: ArenaRules = { view: 'side', floorY: 146, hurtbox: hurtboxes[0].box, idle: { durations: [100, 100, 100], loop: true, hurtboxes }, status: fire }
  const scene: ArenaScene = { attacker: { x: 100, y: 146 }, aim: { x: 101, y: 146 }, obstacles: [], durationMs: ms, inputs: [], targets: [{ id: 'A', x: 140, y: 146, hp: 100, resistance: 100, defense: 'normal', blockPercent: 0, invincibleMs: 0 }] }
  const state = createArena(scene), clocks: number[][] = []
  for (let time = 0; time < ms; time++) {
    for (const change of changes) {
      if (change.at !== time) continue
      if (change.status) rules.status = change.status
      if (change.held !== undefined) state.held = change.held ? { move: change.held, pace: 0 } : undefined
    }
    stepCombatArena(state, scene, swing, swing.combat!, [100, 100, 100], { time, dx: 0, dy: 0, aimX: 200, aimY: 146, fire: presses.includes(time) }, rules)
    if (time % 50 === 0) clocks.push([state.targets[0].clock ?? 0, (state.clock ?? 0) + 0]) // + 0: no -0.
  }
  const events = state.eventsV2!.map(({ time, kind, hpAfter, damage }) => [time, kind, hpAfter, damage ?? null])
  expect(events.filter(([, kind]) => kind === 'status').length).toBeGreaterThan(5)
  expect(out.fight).toEqual({ events, clocks })

  const stand = (cut: Cut) => standOf(statusFigure(sheets.get(cut.file)!, 0)!, -cut.width / 2)
  const dots = (list: StatusDot[]) => list.map(({ x, y, c }) => [x, y, c]), pieces = (list: StatusPiece[]) => list.map(({ name, cut, x, y, flip }) => [name, cut, x, y, flip])
  const app = looks.map((entry) => {
    const body = statusFigure(sheets.get(entry.cut.file)!, entry.cut.frame)!
    return { entry, body, look: statusLook(body, entry.status, { ...entry.place, stand: stand(entry.standing) }) }
  })
  for (const [i, { entry, body, look }] of app.entries()) {
    expect(out.looks[i], JSON.stringify(entry)).toEqual({ body: [body.x0, body.x1, body.top],
      look: { ground: dots(look.ground), back: pieces(look.back), front: pieces(look.front), burst: dots(look.burst), scatter: dots(look.scatter) } })
  }

  await start([])
  for (const [i, entry] of pictures.entries()) {
    const { body, look } = app[looks.indexOf(entry)], { data, frameWidth, frameHeight, frameCount } = sheets.get(entry.cut.file)!
    const ramp = STATUS_RAMPS[entry.status.kind], want = Array<string>(240 * 200).fill('')
    const put = (x: number, y: number, hex: string): void => { if (x > -120 && x < 120 && y >= -170 && y < 30) want[(y + 170) * 240 + x + 120] = hex }
    const draw = (list: StatusPiece[]): void => {
      for (const piece of list) {
        const { width, height, cuts: drawn } = STATUS_PIECES[piece.name]
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const c = drawn[piece.cut][y * width + x]
          if (c !== '.') put(piece.x + (piece.flip ? width - 1 - x : x), piece.y + y, ramp[Number(c)])
        }
      }
    }
    const paint = (list: StatusDot[]): void => { for (const { x, y, c } of list) put(x, y, ramp[c]) }
    paint(look.ground); draw(look.back)
    const { flip, scale, age } = entry.place
    for (let y = 0; y < frameHeight * scale; y++) for (let x = 0; x < frameWidth * scale; x++) {
      const at = [Math.floor((flip ? frameWidth * scale - 1 - x : x) / scale), Math.floor(y / scale)], from = (at[1] * frameWidth * frameCount + entry.cut.frame * frameWidth + at[0]) * 4
      const [r, g, b, a] = data.subarray(from, from + 4)
      if (a === 0) continue
      const c = 'ended' in entry.place ? -1 : bodyColour(body, entry.status, age, at[0], at[1], r, g, b)
      put(x - frameWidth * scale / 2, y - frameHeight * scale, c < 0 ? '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('') : ramp[c])
    }
    draw(look.front); paint(look.burst); paint(look.scatter)
    const got = PNG.sync.read(readFileSync(join(dir, `picture-${i}.png`))).data
    const wrong: string[] = []
    for (let at = 0; at < want.length; at++) {
      const hex = got[at * 4 + 3] === 0 ? '' : '#' + [0, 1, 2].map((v) => got[at * 4 + v].toString(16).padStart(2, '0')).join('')
      if (at % 240 > 0 && hex !== want[at]) wrong.push(`${at % 240 - 120},${Math.floor(at / 240) - 170} ${want[at] || 'none'} → ${hex || 'none'}`)
    }
    expect(wrong.slice(0, 8), `${wrong.length} px · ${JSON.stringify(entry)}`).toEqual([])
  }
})
