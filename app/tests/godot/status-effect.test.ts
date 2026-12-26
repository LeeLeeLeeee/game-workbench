import { execFile } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer, newSkill, type EffectLayer } from '../../src/shared/playAssets'
import { putEffect, setEffect } from '../../src/shared/skillStatus'
import { statusRamp, type SkillStatus } from '../../src/shared/status/status'
import { bodyColour, standOf, statusEffectSpot, statusFigure } from '../../src/shared/status/statusLook'
import { requirePrereqs } from '../fixtures/test-prereqs'

// W231: a status made from an installed layer effect. Its layers loop behind and before the body, which takes its colour.
const godot = requirePrereqs('godot').godot ?? ''
type Rgb = [number, number, number]
const hex = (rgb: readonly number[]): string => '#' + rgb.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')

it('plays the layers behind and before the body, round and round, and colours it as the app does', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-status-effect-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/status-effect.gd'), join(game, 'test.gd'))
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    // Files list the foremost layer first. `front` waits 150 ms, and `back` is over after one round if it were not for the status.
    const sheets: { id: string; size: number; order: number; delayMs: number; ms: number; colours: Rgb[] }[] = [
      { id: 'front', size: 6, order: 1, delayMs: 150, ms: 70, colours: [[0, 200, 0], [0, 100, 0], [0, 50, 0]] },
      { id: 'back', size: 60, order: -1, delayMs: 0, ms: 100, colours: [[200, 0, 0], [100, 0, 0]] },
      { id: 'far', size: 80, order: -2, delayMs: 0, ms: 90, colours: [[0, 0, 200]] }
    ]
    const dir = join(game, 'assets/effects/aura')
    mkdirSync(join(dir, 'layers'), { recursive: true })
    const layers: EffectLayer[] = sheets.map(({ id, size, order, delayMs, ms, colours }) => {
      const png = new PNG({ width: size * colours.length, height: size })
      for (let i = 0; i < png.width * size; i++) png.data.set([...colours[Math.floor(i % png.width / size)], 255], i * 4)
      writeFileSync(join(dir, `layers/${id}.png`), PNG.sync.write(png))
      return { ...newEffectLayer(id, { style: 'sheet', sheet: { file: `layers/${id}.png`, frameWidth: size, frameHeight: size, frameCount: colours.length, durations: colours.map(() => ms), loop: false, anchor: { x: size / 2, y: size / 2 } } }), order, delayMs, lasts: 'once' }
    })
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'aura', name: '기운', layers }))
    expect(bakeEffect(game, { effectId: 'aura', seed: 1, sampleMs: 20 })).toMatchObject({ ok: true })

    const width = 40, height = 50, body = new PNG({ width, height })
    for (let y = 10; y < height; y++) for (let x = 14; x < 30; x++) body.data.set([y * 5, x * 6, 90, 255], (y * width + x) * 4)
    writeFileSync(join(game, 'body.png'), PNG.sync.write(body))
    const status = putEffect(newSkill('slash', '베기', 'hero', '베기', 4, 2, 'melee'), 'aura').skill.combat!.status as SkillStatus
    const places: { age: number; flip: boolean; scale: number; ended?: true; status: SkillStatus }[] = [
      { age: 300, flip: false, scale: 1, status }, { age: 460, flip: true, scale: 1, status: setEffect(status, { at: 'feet', colour: '#33cc55' }) },
      { age: 5730, flip: true, scale: 2, status: setEffect(status, { colour: '#ff7a00' }) }, { age: 100, flip: false, scale: 1, status },
      { age: 900, flip: false, scale: 1, status: { ...status, kind: 'fire' } }, { age: 2000, flip: false, scale: 1, ended: true, status }
    ]
    writeFileSync(join(game, 'input.json'), JSON.stringify({ places }))
    const { stdout, stderr } = await promisify(execFile)(godot, ['--path', game, '--fixed-fps', '60', '--script', 'res://test.gd'], { timeout: 60_000 })
    expect(stdout + stderr).not.toMatch(/SCRIPT ERROR|SHADER ERROR|Parse Error/)

    const figure = statusFigure({ data: body.data, frameWidth: width, frameHeight: height, frameCount: 1, feet: height }, 0)!
    for (const [index, { age, flip, scale, ended, status: look }] of places.entries()) {
      const want = Array<string>(200 * 200).fill('')
      const put = (x: number, y: number, colour: string): void => { if (x > -100 && x < 100 && y >= -150 && y < 50) want[(y + 150) * 200 + x + 100] = colour }
      const spot = statusEffectSpot(standOf(figure, -width / 2), flip, scale, look.effect!.at)
      const drawn = (pass: (order: number) => boolean): void => {
        for (const sheet of [...sheets].reverse()) {
          if (ended || !pass(sheet.order) || age < sheet.delayMs) continue
          const colour = hex(sheet.colours[Math.floor((age - sheet.delayMs) / sheet.ms) % sheet.colours.length])
          for (let y = 0; y < sheet.size; y++) for (let x = 0; x < sheet.size; x++) put(spot.x - sheet.size / 2 + x, spot.y - sheet.size / 2 + y, colour)
        }
      }
      drawn((order) => order < 0)
      for (let y = 0; y < height * scale; y++) for (let x = 0; x < width * scale; x++) {
        const at = [Math.floor((flip ? width * scale - 1 - x : x) / scale), Math.floor(y / scale)], [r, g, b, a] = body.data.subarray((at[1] * width + at[0]) * 4)
        if (a) put(x - width * scale / 2, y - height * scale, ended ? hex([r, g, b]) : statusRamp(look)[bodyColour(figure, look, age, at[0], at[1], r, g, b)] ?? hex([r, g, b]))
      }
      drawn((order) => order >= 0)
      const got = PNG.sync.read(readFileSync(join(game, `picture-${index}.png`))).data
      const wrong = want.flatMap((colour, at) => {
        const real = got[at * 4 + 3] === 0 ? '' : hex([...got.subarray(at * 4, at * 4 + 3)])
        return at % 200 > 0 && real !== colour ? [`${at % 200 - 100},${Math.floor(at / 200) - 150} ${colour || 'none'} → ${real || 'none'}`] : []
      })
      expect(wrong.slice(0, 6), `${wrong.length} px · picture ${index}`).toEqual([])
    }
  } finally { rmSync(game, { recursive: true, force: true }) }
})
