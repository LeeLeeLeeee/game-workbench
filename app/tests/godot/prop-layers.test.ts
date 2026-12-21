import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W99 g3 B14: one level is the map's heightStep (the side-face set's low piece), not half the cell: 8px and 4px at 16px.
it.skipIf(!existsSync(godot)).each([8, 4])('loops independent prop layers and applies the same height and draw order as the prop (one level %ipx)', (heightStep) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-prop-layers-'))
  const json = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value))
  const png = (path: string, width: number, height: number) =>
    writeFileSync(join(root, path), PNG.sync.write(new PNG({ width, height })))
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Prop layer test"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    copyFileSync(join(__dirname, '../fixtures/prop-layers.gd'), join(root, 'test.gd'))
    for (const name of ['water', 'torch', 'static', 'broken']) {
      mkdirSync(join(root, name, 'layers'), { recursive: true })
      json(`${name}/prop.json`, { footprint: [1, 1], anchor: [8, 16], ...(name !== 'static' && { layers: 1 }) })
      png(`${name}/${name}.png`, 16, 16)
    }
    const layers = (id: string) => ({ id, file: `layers/${id}.png`, x: -32, y: -24, cellWidth: 36, cellHeight: 24 })
    for (const name of ['water', 'torch']) {
      json(`${name}/layers/layers.json`, { version: 1, canvas: { width: 16, height: 16 }, layers: [
        { ...layers('spray'), order: 1, blend: 'add', frameCount: 2, columns: 2, durations: [30, 50] },
        { ...layers('flow'), order: 0, blend: 'normal', frameCount: 3, columns: 2, durations: [20, 40, 60] }
      ] })
      png(`${name}/layers/flow.png`, 72, 48)
      png(`${name}/layers/spray.png`, 72, 24)
    }
    png('ground.png', 48, 32)
    json('map.json', { version: 3, size: [2, 2], view: 'quarter', tileSize: 16, heightStep, heights: ['01', '00'],
      pass: ['..', '..'], heightFaces: '', ground: { file: 'ground.png' }, brightness: 30,
      props: [
        { name: 'water', x: 0, y: 0 }, { name: 'torch', x: 1, y: 0 },
        { name: 'static', x: 0, y: 1 }, { name: 'broken', x: 1, y: 1 }
      ] })
    const result = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '100', '--script', 'res://test.gd'],
      { encoding: 'utf8', timeout: 20_000 })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).not.toContain('SCRIPT ERROR')
    const line = result.stdout.split('\n').find(line => line.startsWith('PROP_LAYERS:'))
    expect(line, result.stdout + result.stderr).toBeDefined()
    expect(JSON.parse(line!.slice('PROP_LAYERS:'.length))).toEqual({
      // One level up: the picture rises the level and its sort share (map.gd _raise, heightRules sortHeightRatio 0.5).
      torchRaise: heightStep * 1.5, loop: [true, true], sequences: [[0, 1, 2], [0, 1]], atlasSecondRow: true,
      additive: true, normal: true, firstCutAlpha: 0, staticFirstCut: true, brokenFirstCut: true,
      sameHeight: true, sameSortPosition: true, bounds: true, brightness: 0.3
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
