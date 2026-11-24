import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runCombat } from '../../src/main/gym/combat'
import { DEFAULT_COMBAT, DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill } from '../../src/shared/playAssets'

const repo = join(__dirname, '../../..')
const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

it.skipIf(!existsSync(godot))('native physics agrees on hit, miss, wall, prop, stun and death without modifying input assets', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-combat-godot-'))
  try {
    for (const name of ['knight', 'slime_lava', 'draft_cave_arena', 'draft_cave_rock']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    const sprite = join(game, 'assets/characters/knight/attack.png')
    const original = readFileSync(sprite)
    const skill = { ...newSkill('my-dash', '돌진', 'knight', 'attack', 8, 2, 'dash'), activeStart: 1, activeEnd: 3,
      damage: 10, hitboxes: ['front', 'overlap'].map((id) => ({ id, from: 1, to: 3, group: 1, box: { x: 4, y: -30, width: 28, height: 28 } })),
      anchors: { ground: [{ frame: 1, x: 4, y: 0 }] }, combat: { ...DEFAULT_COMBAT, dashDistance: 60, delivery: { kind: 'dash' as const } } }
    const result = await runCombat({ id: 'test', name: 'test', path: game, godot }, repo, {
      bundle: { skill, effects: [] }, scene: { ...DEFAULT_SCENE, map: 'draft_cave_arena', prop: 'draft_cave_rock', propX: 175 }, target: 'slime_lava'
    })
    expect(result, JSON.stringify(result, null, 2)).toMatchObject({ ok: true, passed: true })
    if (!result.ok) return
    expect(result.checks.filter((check) => check.scope === 'skill')).toHaveLength(4)
    expect(result.checks.filter((check) => check.scope === 'common')).toHaveLength(6)
    expect(result.checks.find((check) => check.caseId === 'inside' && check.scope === 'skill')).toMatchObject({
      skillId: 'my-dash', expectedPassed: true, parity: true,
      actual: { targets: [{ hits: 1 }], events: expect.arrayContaining([expect.objectContaining({ kind: 'ready', castId: 1 })]) }
    })
    expect(result.checks.filter((check) => check.scope === 'common').every((check) => check.skillId === 'probe-dash')).toBe(true)
    const input = JSON.parse(readFileSync(join(game, result.dir, 'skill/input.json'), 'utf8')) as { files: { path: string }[] }
    expect(input.files.some((f) => f.path.endsWith('knight/attack.png'))).toBe(true)
    expect(readFileSync(sprite)).toEqual(original)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
