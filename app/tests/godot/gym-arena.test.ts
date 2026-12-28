import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runArenaChecks } from '../../src/main/gym/arena'
import { DEFAULT_ARENA } from '../../src/shared/arena'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import type { EffectFile, SkillFile } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/test-prereqs'

const repo = join(__dirname, '../../..'), godot = requirePrereqs('godot').godot ?? ''
it('game-side arena agrees with app replay on projectile, movement, wall, multi-hit, block and invulnerability', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-arena-'))
  try {
    for (const name of ['lava_shaman', 'slime_lava', 'draft_cave_arena', 'draft_cave_rock']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const skill = JSON.parse(readFileSync(join(repo, 'examples/sprite-lab/assets/skills/lava-bolt/skill.json'), 'utf8')) as SkillFile
    const effect = JSON.parse(readFileSync(join(repo, 'examples/sprite-lab/assets/effects/lava-impact/effect.json'), 'utf8')) as EffectFile
    const attackerPath = join(game, 'assets/characters/lava_shaman/asset.json')
    const attacker = JSON.parse(readFileSync(attackerPath, 'utf8'))
    attacker.gameScale = 0.75
    attacker.motions.attack.directionGroundY = 58
    writeFileSync(attackerPath, JSON.stringify(attacker))
    const source = readFileSync(join(game, 'assets/characters/lava_shaman/attack.png'))
    const result = await runArenaChecks({ id: 'arena-test', name: 'arena-test', path: game, godot }, repo, { bundle: { skill, effects: [effect] }, target: 'slime_lava', scene: { ...DEFAULT_SCENE, map: 'draft_cave_arena', prop: 'draft_cave_rock', arena: structuredClone(DEFAULT_ARENA) } })
    expect(result, JSON.stringify(result, null, 2)).toMatchObject({ ok: true, passed: true })
    if (!result.ok) return
    expect(result.checks).toHaveLength(3)
    expect(JSON.parse(readFileSync(join(game, 'gym/workbench_arena/default.json'), 'utf8'))).toMatchObject({
      version: 1, art: { attack: { scale: 0.75, groundY: 58 }, idle: { scale: 0.75 }, target: { scale: 1 } }
    })
    const play = spawnSync(godot, ['--headless', '--path', game, 'res://gym/workbench_arena/arena.tscn', '--quit-after', '5'], { encoding: 'utf8', timeout: 10000 })
    expect(play.status, play.stdout + play.stderr).toBe(0)
    expect(play.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
    expect(readFileSync(attackerPath, 'utf8')).toBe(JSON.stringify(attacker))
    expect(readFileSync(join(game, 'assets/characters/lava_shaman/attack.png'))).toEqual(source)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
