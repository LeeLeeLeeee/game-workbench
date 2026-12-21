import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runCombat } from '../../src/main/gym/combat'
import { compareActual } from '../../src/main/gym/combatCases'
import { getCharacter } from '../../src/main/assets/scan'
import { DEFAULT_COMBAT, DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill, TEMPLATES, type SkillEffect } from '../../src/shared/playAssets'
import fixture from '../fixtures/weapon-tip.json'
import { requirePrereqs } from '../fixtures/test-prereqs'

const repo = join(__dirname, '../../..')
const godot = requirePrereqs('godot').godot ?? ''

it.skipIf(!existsSync(godot)).each([false, true])('app and Godot combat events agree with weapon effect: %s', async (withWeapon) => {
  const game = mkdtempSync(join(tmpdir(), 'wb-combat-weapon-parity-'))
  try {
    for (const name of ['knight', 'slime_lava']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    if (withWeapon) {
      const dir = join(game, 'assets/characters/knight'), file = join(dir, 'asset.json')
      const asset = JSON.parse(readFileSync(file, 'utf8')) as { motions: { attack: { frameCount: number; partRig?: typeof fixture.partRig; partRigSheetSha256?: string } } }
      const motion = asset.motions.attack
      motion.partRig = { ...fixture.partRig, frames: Array.from({ length: motion.frameCount }, (_, i) => fixture.partRig.frames[Math.min(i + 1, fixture.partRig.frames.length - 1)]) }
      motion.partRigSheetSha256 = createHash('sha256').update(readFileSync(join(dir, 'attack.png'))).digest('hex')
      writeFileSync(file, JSON.stringify(asset))
      expect(getCharacter(game, 'knight')?.motions.find(({ name }) => name === 'attack')?.partRig?.weapon).toEqual(fixture.partRig.weapon)
    }
    const ref: SkillEffect = { effect: 'ring', at: 'start', frame: 0, when: 'always', attach: 'weapon', offsetX: 0, offsetY: 0, scale: 1, flip: false }
    const skill = { ...newSkill('my-dash', '돌진', 'knight', 'attack', 8, 2, 'dash'), activeStart: 1, activeEnd: 3,
      damage: 10, hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 4, y: -30, width: 28, height: 28 } }],
      effects: withWeapon ? [ref] : [], combat: { ...DEFAULT_COMBAT, dashDistance: 60, delivery: { kind: 'dash' as const } } }
    const effects = withWeapon ? [{ version: 1 as const, id: 'ring', name: 'Ring', description: '', ...TEMPLATES.ring }] : []
    const result = await runCombat({ id: 'test', name: 'test', path: game, godot }, repo,
      { bundle: { skill, effects }, scene: DEFAULT_SCENE, target: 'slime_lava' }, undefined,
      { scope: 'skill', caseIds: ['inside'] })
    expect(result, JSON.stringify(result, null, 2)).toMatchObject({ ok: true })
    if (!result.ok) return
    expect(result.checks).toHaveLength(1)
    const check = result.checks[0]
    expect(check.parity, JSON.stringify(check, null, 2)).toBe(true)
    expect(compareActual(check.appActual, check.godotActual)).toBe(true)
    expect(check.appActual?.events.length).toBeGreaterThan(0)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
