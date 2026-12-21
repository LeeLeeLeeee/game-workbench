import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ArenaVictim } from '../../src/shared/arena'
import { activeHurtboxes, arenaRules } from '../../src/shared/arenaCombat'
import { contactPoint, forward, rectangle } from '../../src/shared/arenaGeometry'
import { DEFAULT_SCENE, type CombatBox } from '../../src/shared/combat'
import { defaultAttackBox } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

// 바닥 판정 표 (W8-H0, H1–H2): in a top (quarter) view the app's judgement (arenaCombat: the skill screen's table, replays
// and checks) and the add-on's (combat.gd: the real game) say hit or miss alike for the same box, hurt box, aim and place.
const app = join(__dirname, '..', '..')
const godot = requirePrereqs('godot').godot ?? ''
const ORIGIN = { x: 200, y: 200 }

const BOXES: Record<string, CombatBox> = {
  stamp: { x: 0, y: -14, width: 40, height: 28 },
  slam: { x: 0, y: -25, width: 65, height: 50 },
  topDefault: defaultAttackBox('top'),
  bodyHeight: { x: 8, y: -40, width: 24, height: 28 },
  offCentre: { x: 4, y: 2, width: 30, height: 10 }
}
const HURTS: Record<string, CombatBox | null> = { default: null, screenSaved: { x: -12, y: -31, width: 24, height: 30 }, small: { x: -5, y: -3, width: 10, height: 12 } }
const AIMS: [number, number][] = [[1, 0], [0, 1], [1, 1], [-2, 1]]
// A quarter pixel off every whole number, so no point sits on a box edge where 32-bit Godot vectors could round either way.
const POINTS: [number, number][] = []
for (let f = -15.75; f < 90; f += 3) for (let l = -59.75; l < 60; l += 3) POINTS.push([f, l])
const CASES = Object.entries(BOXES).flatMap(([box, b]) => Object.entries(HURTS).flatMap(([hurt, h]) =>
  AIMS.map((aim) => ({ name: `${box} · ${hurt} · aim ${aim.join(',')}`, box: b, hurt: h, aim }))))

function appRow(box: CombatBox, hurt: CombatBox | null, aimAt: [number, number]): string {
  const aim = forward(aimAt[0], aimAt[1])
  const attack = rectangle(box, ORIGIN, aim, 'top')
  const rules = arenaRules('top', DEFAULT_SCENE, hurt ? { motions: [{ name: 'idle', durations: [100], fps: 10, sheet: { frameCount: 1 },
    hurtboxes: [{ id: 'body', from: 0, to: 0, box: hurt }], loop: true }] } : null)
  return POINTS.map(([f, l]) => {
    const x = ORIGIN.x + aim.x * f - aim.y * l, y = ORIGIN.y + aim.y * f + aim.x * l
    const victim: ArenaVictim = { id: 'A', x, y, hp: 1, resistance: 0, defense: 'normal', blockPercent: 0, invincibleMs: 0,
      stunUntil: 0, stopUntil: 0, hits: 0, lastHit: 0, vx: 0, vy: 0, clock: 0, facing: forward(ORIGIN.x - x, ORIGIN.y - y) }
    const hit = activeHurtboxes(victim, rules).some(({ box: body }) => contactPoint(attack, rectangle(body, victim, victim.facing!, 'top')) !== null)
    return hit ? '1' : '0'
  }).join('')
}

test('the skill screen and the game agree, point by point, on what a top-view attack box touches', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = mkdtempSync(join(tmpdir(), 'wb-ground-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Ground"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/combat-ground.gd'), join(game, 'combat-ground.gd'))
    const input = join(game, 'input.json')
    writeFileSync(input, JSON.stringify({ origin: [ORIGIN.x, ORIGIN.y], points: POINTS, cases: CASES.map(({ box, hurt, aim }) => ({ box, hurt, aim })) }))
    const { stdout } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://combat-ground.gd', '--', input],
      { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })
    const line = stdout.split('\n').find((text) => text.startsWith('{"rows"'))
    expect(line, stdout).toBeTruthy()
    const rows = (JSON.parse(line ?? '{}') as { rows: string[] }).rows
    expect(rows).toHaveLength(CASES.length)
    for (const [i, item] of CASES.entries()) {
      const mine = appRow(item.box, item.hurt, item.aim)
      // Each table has both hits and misses, so it says something.
      expect(mine, item.name).toMatch(/1/)
      expect(mine, item.name).toMatch(/0/)
      expect(rows[i], item.name).toBe(mine)
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
