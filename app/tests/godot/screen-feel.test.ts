import { execFile } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createArena, type ArenaRules, type ArenaScene, type CombatEvent } from '../../src/shared/arena'
import { stepCombatArena } from '../../src/shared/arenaCombat'
import { DEFAULT_COMBAT } from '../../src/shared/combat'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { feedbackFlash, feedbackShake, screenFlash } from '../../src/shared/screenFeel'
import { requirePrereqs } from '../fixtures/test-prereqs'

// W201: a skill shakes and flashes in the game as in the app's preview.
const repo = join(__dirname, '../../..')
const godot = requirePrereqs('godot').godot ?? ''
const hurtboxes = [{ id: 'body', from: 0, to: 2, box: { x: -12, y: -30, width: 24, height: 30 } }]
const durations = [100, 100, 100], ms = 3000
let dir = ''

const made = newSkill('feel', '흔들림', 'hero', 'attack', 3, 1, 'melee')
const skill = (staging: Partial<SkillFile['staging']>, more: Partial<SkillFile> = {}): SkillFile => ({ ...made, activeStart: 1, activeEnd: 2, damage: 1, cooldownMs: 0,
  staging: { ...made.staging, knockback: 0, ...staging }, combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' }, recoveryMs: 0, stunMs: 0, flashStrength: 60, flashColor: '#ffcc00' },
  hitboxes: [1, 2].map((cut) => ({ id: `box${cut}`, group: cut, from: cut, to: cut, box: { x: 0, y: -30, width: 80, height: 30 } })), ...more })
const often = Array.from({ length: 12 }, (_, i) => i * 250)
const fights: { name: string; skill: SkillFile; presses: number[] }[] = [
  { name: 'saved', skill: skill({ hitstop: 70, flash: 90, shake: 5, shakeMs: 260, screenFlash: 30 }), presses: often },
  { name: 'long', skill: skill({ hitstop: 0, flash: 240, shake: 12, shakeMs: 400, screenFlash: 80 }), presses: often },
  { name: 'none', skill: skill({ hitstop: 40, flash: 0, shake: 0, shakeMs: 0, screenFlash: 0 }), presses: often },
  { name: 'pieces', presses: often, skill: skill({ hitstop: 30, flash: 90, shake: 3, shakeMs: 160, screenFlash: 20 }, {
    motionEvents: [{ id: 'swing', frame: 1 }], feedbacks: [
      { id: 'a', trigger: { kind: 'hit' }, delayMs: 40, kind: 'shake', amount: 9, ms: 200 },
      { id: 'b', trigger: { kind: 'motion', id: 'swing' }, delayMs: 0, kind: 'flash', target: 'attacker', color: '#66ccff', ms: 70 },
      { id: 'c', trigger: { kind: 'hit' }, delayMs: 20, kind: 'flash', target: 'target', color: '#ff2244', ms: 120 },
      { id: 'd', trigger: { kind: 'cast' }, delayMs: 0, kind: 'shake', amount: 2, ms: 500 }] }) }
]

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-feel-godot-'))
  cpSync(join(repo, 'godot/addons/workbench_play'), join(dir, 'addons/workbench_play'), { recursive: true })
  copyFileSync(join(__dirname, '../fixtures/screen-feel.gd'), join(dir, 'test.gd'))
  writeFileSync(join(dir, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Screen feel"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
  writeFileSync(join(dir, 'hero.json'), JSON.stringify({ motions: Object.fromEntries(['attack', 'idle'].map((name) => [name, { frameWidth: 8, frameHeight: 8, frameCount: 3, durations, loop: true, hurtboxes }])) }))
  writeFileSync(join(dir, 'idle.png'), PNG.sync.write(new PNG({ width: 24, height: 8 })))
  for (const one of fights) writeFileSync(join(dir, `${one.name}.json`), JSON.stringify(skillDefinition(one.skill)))
  writeFileSync(join(dir, 'picture.json'), JSON.stringify(skillDefinition(skill({ flash: 90, shake: 6, shakeMs: 160, screenFlash: 50 }))))
  writeFileSync(join(dir, 'input.json'), JSON.stringify({ fights: fights.map(({ name, presses }) => ({ skill: `${name}.json`, presses, ms })) }))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const run = async (more: string[]): Promise<unknown> => {
  const { stdout, stderr } = await promisify(execFile)(godot, [...more, '--path', dir, '--fixed-fps', '60', '--script', 'res://test.gd'], { timeout: 60_000 })
  expect(stdout + stderr).not.toMatch(/SCRIPT ERROR|SHADER ERROR|Parse Error/)
  return JSON.parse(readFileSync(join(dir, 'output.json'), 'utf8'))
}

it('shakes and flashes at the same millisecond and as much in the app and in Godot', async () => {
  const rules: ArenaRules = { view: 'side', floorY: 146, hurtbox: hurtboxes[0].box, idle: { durations, loop: true, hurtboxes } }
  const scene: ArenaScene = { attacker: { x: 100, y: 146 }, aim: { x: 101, y: 146 }, obstacles: [], durationMs: ms, inputs: [],
    targets: ['A', 'B'].map((id, i) => ({ id, x: 140 + i * 10, y: 146, hp: 9999, resistance: 100, defense: 'normal', blockPercent: 0, invincibleMs: 0 })) }
  const near = (value: number): number => Math.round(value * 1000) / 1000 + 0
  const app = fights.map(({ skill: tested, presses }) => {
    const { staging } = tested, combat = tested.combat!, state = createArena(scene)
    return Array.from({ length: ms }, (_, time) => {
      stepCombatArena(state, scene, tested, combat, durations, { time, dx: 0, dy: 0, aimX: 200, aimY: 146, fire: presses.includes(time) }, rules)
      const events = state.eventsV2 ?? [], shake = feedbackShake(events, state.time, staging.shakeMs, staging.shake)
      const flashes = [null, 'A', 'B'].map((id) => {
        const flash = feedbackFlash(events, state.time, id, staging.flash, combat.flashStrength / 100, combat.flashColor)
        return [near(flash.strength), flash.strength > 0 ? flash.color.slice(1) : '']
      })
      return [shake.x + 0, shake.y + 0, near(screenFlash(events, state.time, staging.screenFlash)), ...flashes]
    })
  })
  const moved = (rows: unknown[][]): number => rows.filter(([x, y]) => x !== 0 || y !== 0).length
  expect(app.map(moved).map((count) => count > 200)).toEqual([true, true, false, true])
  expect(app[3].some(([, , , attacker]) => (attacker as unknown[])[0] === 1)).toBe(true)
  const plain = (row: unknown): unknown => Array.isArray(row) ? row.map(plain) : typeof row === 'number' ? near(row) : row && typeof row === 'object' ? Object.fromEntries(Object.entries(row).map(([name, value]) => [name, plain(value)])) : row
  const { fights: game, key } = plain(await run(['--headless'])) as { fights: unknown[][][]; key: unknown[] }
  for (const [i, rows] of app.entries()) expect(game[i].findIndex((row, at) => JSON.stringify(row) !== JSON.stringify(rows[at])), `${fights[i].name}: ${JSON.stringify(game[i].find((row, at) => JSON.stringify(row) !== JSON.stringify(rows[at])))}`).toBe(-1)
  const on = '화면 흔들림과 번쩍임 줄이기: 켬'
  // The word for the key; before, after F2 while paused, kept, said; two files that do not count; off again, kept; and a game with its own F2.
  expect(key).toEqual(['F2 흔들림 줄이기', false, true, true, on, true, false, false, false, false, false, ''])
})

it('moves the world by whole px, not the HUD, with nothing empty at the edge', async () => {
  const out = await run([]) as Record<string, { ground: string; corner: string; end: string; heart: string; beside: string; by: string; body: string }> & { less: { ground: string; body: string }; paused: string }
  // A px of the ground is (x, y, 100); past the edge it is the mirrored one.
  const event = { kind: 'hit', time: 0, targetId: 'A' } as CombatEvent
  for (const time of [0, 4, 30, 300]) {
    const by = feedbackShake([event], time, 160, 6), white = screenFlash([event], time, 50)
    const ground = (x: number, y: number): number[] => [x - by.x, y - by.y].map((at, i) => { const size = [240, 200][i]; return at < 0 ? -at - 1 : at >= size ? 2 * size - 1 - at : at }).concat(100).map((value) => value + (255 - value) * white)
    const seen = (hex: string): number[] => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
    for (const [name, x, y] of [['ground', 60, 60], ['corner', 0, 199], ['end', 239, 0], ['beside', 20, 5]] as const) {
      seen(out[time][name]).forEach((value, i) => expect(Math.abs(value - ground(x, y)[i]), `${time}ms ${name} ${out[time][name]}`).toBeLessThanOrEqual(1))
    }
    expect(out[time].heart).toBe('00ff00')
  }
  expect([out[300].body, out[30].body]).toEqual(['ff0000', 'ffa755']) // #ffcc00 at 60% over red, then the screen's white.
  expect(out.less).toEqual({ ground: '3c3c64', body: 'ff3d00' }) // No shake, no white, half the flash.
  expect(out.paused).toBe('3c3c64')
})
