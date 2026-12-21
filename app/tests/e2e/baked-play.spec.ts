import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, test } from '@playwright/test'
import { promisify } from 'node:util'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { combatLayerOptions } from '../../src/renderer/gym/combatPlayback'
import type { CombatEvent } from '../../src/shared/arena'
import { displayRect, type DisplayRect } from '../../src/shared/display'
import { newEffectLayer, newSkill, skillDefinition, TEMPLATES, type SheetSpec, type SkillEffect } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

test('Godot plays app-baked pixel and smooth sheets with facing offsets and isolated frame mipmaps', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = mkdtempSync(join(tmpdir(), 'wb-smooth-bake-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/baked-play.gd'), join(game, 'baked-play.gd'))
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const dir = join(game, 'assets/effects/two-cells')
    mkdirSync(dir, { recursive: true })
    const size = 64
    const sheet: SheetSpec = { file: 'sheet.png', frameWidth: size, frameHeight: size, frameCount: 2, durations: [50, 50], loop: false, anchor: { x: 10, y: 32 } }
    const pixels = new PNG({ width: 2 * size, height: size })
    for (let y = 0; y < pixels.height; y++) for (let x = 0; x < pixels.width; x++) {
      pixels.data.set(x < size ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * pixels.width + x) * 4)
    }
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(pixels))
    const layers = [
      { ...newEffectLayer('pixel-layer', { style: 'sheet', sheet }), offsetX: 3, offsetY: 2 },
      { ...newEffectLayer('smooth-layer', { style: 'sheet', sheet: { ...sheet, display: 'smooth', resolution: 4 } }), offsetX: 5, offsetY: -2, order: 1 }
    ]
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'two-cells', name: 'Two cells', layers }))
    const bake = bakeEffect(game, { effectId: 'two-cells', seed: 5, sampleMs: 20 })
    expect(bake).toMatchObject({ ok: true, record: { rendererVersion: 2 } })
    if (!bake.ok) return

    type Sprite = DisplayRect & { filter: string; mipmaps: boolean; mirrored: boolean; smallest: string | null }
    const attach = { x: 144, y: 95 }
    const skill = newSkill('strike', 'Strike', 'actor', 'attack', 2, 1, 'melee')
    for (const directionX of [1, -1]) for (const flip of [true, false]) {
      const ref: SkillEffect = { effect: 'two-cells', at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 10, offsetY: -4, scale: 1.5, flip }
      const event: CombatEvent = {
        ...attach, time: 0, timeMs: 0, kind: 'cast', label: 'Strike', seq: 0, frame: null, animFrame: 0, castId: 1,
        skillId: skill.id, attackerId: 'actor', attackId: 1, group: null, targetId: null, view: 'side', attackShape: null,
        hurtShape: null, attackShapeId: null, hurtShapeId: null, contact: null, direction: { x: directionX, y: 0 },
        anchors: { attacker: attach }, hpBefore: null, hpAfter: null
      }
      const app = combatLayerOptions(skill, ref, event, [event], () => ({ attacker: attach, target: null, frame: 0 }))
      const input = join(game, 'input.json')
      writeFileSync(input, JSON.stringify({
        effect: ref.effect, attach: [attach.x, attach.y], direction: [directionX, 0],
        scale: ref.scale, flip, offset: [ref.offsetX, ref.offsetY], times: [0, 60, 100]
      }))
      const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://baked-play.gd', '--', input],
        { timeout: 10_000, env: { ...process.env, XDG_DATA_HOME: game } })
      expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
      const line = stdout.split(/\r?\n/).find((line) => line.startsWith('{"layers":'))
      expect(line, stdout).toBeDefined()
      const played = JSON.parse(line ?? '') as { layers: string[]; times: Sprite[][] }
      expect(played.layers).toEqual(layers.map(({ id }) => id))
      expect(played.times.map((row) => row.length)).toEqual([2, 2, 0])
      const mirrored = app.layerFlip(null)
      expect(mirrored).toBe(directionX < 0 && flip)
      for (const [index, layer] of layers.entries()) {
        const baked = bake.record.layers[index]
        const origin = app.layerOrigin(layer, null, 0)
        expect(origin).not.toBeNull()
        if (!origin) throw new Error('Expected the attacker attachment point')
        const offset = app.layerOffset(layer, null, 0)
        const rect = displayRect({ width: baked.cellWidth, height: baked.cellHeight, anchor: baked.anchor, resolution: baked.resolution },
          { x: origin.x + offset.x, y: origin.y + offset.y }, ref.scale, mirrored)
        const smooth = index === 1
        for (const [frame, smallest] of ['ff0000ff', '0000ffff'].entries()) {
          const sprite = played.times[frame][index]
          expect(sprite).toMatchObject({ filter: smooth ? 'linear' : 'nearest', mipmaps: smooth, mirrored, smallest: smooth ? smallest : null })
          for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(sprite[key] - rect[key])).toBeLessThanOrEqual(1e-4)
        }
      }
    }
  } finally { rmSync(game, { recursive: true, force: true }) }
})
