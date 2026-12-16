import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { propLayerFrame } from '../../src/shared/maker/propLayers'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

it.skipIf(!existsSync(godot))('plays ground motion with the room clock and opens invalid or static rooms on their first cut', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-ground-motion-'))
  const block = [16, 8]
  const groups = [
    { tileset: 'lake', durations: [20, 50, 60, 40], rows: [0, 1], places: [[16, 8, 0]] },
    { tileset: 'river', durations: [70, 40, 80, 40], rows: [1, 2], places: [[16, 8, 1], [16, 16, 0]] }
  ]
  const motion = { version: 1, file: 'map-ground-motion.png', block, groups }
  const cases = {
    animated: motion,
    still: undefined,
    version: { ...motion, version: 2 },
    extent: { ...motion, block: [16, 16] },
    unlisted: { ...motion, groups: [{ ...groups[0], tileset: 'unlisted' }] },
    timing: { ...motion, groups: [{ ...groups[0], durations: [20, 19, 60, 40] }, groups[1]] },
    rows: { ...motion, groups: [groups[0], { ...groups[1], rows: [2, 1] }] },
    places: { ...motion, groups: [groups[0], { ...groups[1], places: [...groups[1].places].reverse() }] },
    short: motion,
    missing: motion
  }
  const png = (name: string, width: number, height: number) => {
    const image = new PNG({ width, height })
    image.data.fill(255)
    writeFileSync(join(root, name), PNG.sync.write(image))
  }
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Ground motion test"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    copyFileSync(join(__dirname, '../fixtures/ground-motion.gd'), join(root, 'test.gd'))
    for (const [name, spec] of Object.entries(cases)) {
      mkdirSync(join(root, name))
      writeFileSync(join(root, name, 'map.json'), JSON.stringify({
        version: 2, size: [3, 3], view: 'quarter', tileSize: 16, pass: ['...', '...', '...'],
        shadowPalette: ['#666666'],
        terrainOrder: ['sky', 'stone', 'water'],
        tilesets: [{ name: 'overlay', upper: 'stone', lower: null }, { name: 'lake' }, { name: 'river' }],
        ground: { file: 'map-ground.png', size: [48, 24], motion: spec }
      }))
      png(`${name}/map-ground.png`, 48, 24)
      if (name !== 'missing') png(`${name}/map-ground-motion.png`, 64, name === 'short' ? 16 : 24)
    }
    const result = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '100', '--script', 'res://test.gd'],
      { encoding: 'utf8', timeout: 20_000 })
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stderr).not.toContain('SCRIPT ERROR')
    const line = result.stdout.split('\n').find(line => line.startsWith('GROUND_MOTION:'))
    expect(line, result.stdout + result.stderr).toBeDefined()
    const output = JSON.parse(line!.slice('GROUND_MOTION:'.length))
    expect(output.order).toEqual([-3, -3, -2, true, true])
    expect(output.positions).toEqual([[[16, 8, 0]], [[16, 8, 16], [16, 16, 8]]])
    const ends = groups.map(({ durations }) => {
      let end = 0
      return durations.map(duration => end += duration)
    })
    for (const { elapsed, cuts } of output.samples) {
      expect(cuts).toEqual(ends.map(end => propLayerFrame(end, elapsed)))
    }
    expect(new Set(output.samples.map(({ cuts }: { cuts: number[] }) => cuts[0]))).toEqual(new Set([0, 1, 2, 3]))
    expect(output.samples.at(-1).elapsed).toBeGreaterThan(230)
    expect(output.still).toEqual([true, false, true, []])
    for (const name of Object.keys(cases).slice(2)) {
      expect(output[name], name).toEqual([true, false, true, ['바닥 물결 그림을 읽지 못해 멈춘 채로 보입니다']])
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
