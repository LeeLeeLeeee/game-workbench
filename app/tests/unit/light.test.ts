// Lighting function against Godot 4 captures from the light gate (fixtures/light-gate: Forward+ screenshots,
// 6 panels of 200 px per setup, sprite = walk.png frame 1 at panel × 200 + (60, 48), lights from setups.json).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { decodeNormals, defaultLight, lightFrame, type Light } from '../../src/renderer/assets/light'

const DIR = join(__dirname, 'fixtures', 'light-gate')

interface Setup {
  name: string
  ambient: number
  lights: { x: number; y: number; height: number; energy: number; color: [number, number, number]; radius: number }[]
}

const config = JSON.parse(readFileSync(join(DIR, 'setups.json'), 'utf8')) as {
  panel_width: number
  sprite_offset: [number, number]
  panels: string[]
  setups: Setup[]
}

const png = (name: string): PNG => PNG.sync.read(readFileSync(join(DIR, name)))
const color = png('walk.png')
const normalPng = png('walk_n.png')
const normals = decodeNormals(normalPng.data, normalPng.width, normalPng.height)
const [FW, FH] = [80, 64]

/** Largest channel difference over the opaque pixels between our frame and a Godot panel. */
function maxError(shot: PNG, panel: string, ours: Uint8ClampedArray): number {
  const x0 = config.panels.indexOf(panel) * config.panel_width + config.sprite_offset[0]
  const y0 = config.sprite_offset[1]
  let max = 0
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const o = (y * FW + x) * 4
      if (ours[o + 3] === 0) continue
      const g = ((y0 + y) * shot.width + x0 + x) * 4
      for (let c = 0; c < 3; c++) max = Math.max(max, Math.abs(shot.data[g + c] - ours[o + c]))
    }
  }
  return max
}

describe('lightFrame matches Godot 2D lighting (light gate, Forward+)', () => {
  for (const setup of config.setups) {
    it(setup.name, () => {
      const shot = png(`${setup.name}.png`)
      const lights: Light[] = setup.lights
      const frame = (flip: boolean, withNormals: boolean): Uint8ClampedArray =>
        lightFrame(
          { rgba: color.data, sheetWidth: color.width, frameWidth: FW, frameHeight: FH, frame: 0, normals: withNormals ? normals : null },
          { lights, ambient: setup.ambient, flip }
        )
      expect(maxError(shot, 'normal', frame(false, true))).toBeLessThanOrEqual(1)
      expect(maxError(shot, 'normal_flip', frame(true, true))).toBeLessThanOrEqual(1)
      // No normal map: Godot applies no N·L (attenuation only).
      expect(maxError(shot, 'plain', frame(false, false))).toBeLessThanOrEqual(1)
      expect(maxError(shot, 'ct_no_normal', frame(false, false))).toBeLessThanOrEqual(1)
    })
  }

  it('keeps alpha and skips transparent pixels', () => {
    const out = lightFrame(
      { rgba: color.data, sheetWidth: color.width, frameWidth: FW, frameHeight: FH, frame: 0, normals },
      { lights: config.setups[1].lights, ambient: 0.3, flip: false }
    )
    for (let p = 0; p < FW * FH; p++) {
      const alpha = color.data[(Math.floor(p / FW) * color.width + (p % FW)) * 4 + 3]
      expect(out[p * 4 + 3]).toBe(alpha)
      if (alpha === 0) expect([...out.slice(p * 4, p * 4 + 3)]).toEqual([0, 0, 0])
    }
  })
})

describe('defaultLight', () => {
  it('gives the walk defaults of the spec: x 9, y 6, height 22, energy 0.57, radius 240, white', () => {
    expect(defaultLight(color.data, color.width, FW, FH, 0)).toEqual({ x: 9, y: 6, height: 22, energy: 0.57, radius: 240, color: [1, 1, 1] })
    // Light 2 a quarter turn clockwise: upper right of the same centre, in the warm color of Light.dc.html.
    expect(defaultLight(color.data, color.width, FW, FH, 1)).toMatchObject({ x: 66, y: 6, color: [1, 217 / 255, 160 / 255] })
  })
})
