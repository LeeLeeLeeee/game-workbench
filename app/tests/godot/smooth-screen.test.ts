import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('filters only smooth props and allows a smaller window only when the game opts in', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-smooth-'))
  try {
    writeFileSync(join(root, 'project.godot'), '[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540\n')
    for (const file of ['map.gd', 'pixel_screen.gd', 'ui_look.gd']) {
      copyFileSync(join(__dirname, '../../../godot/addons/workbench_play', file), join(root, file))
    }
    copyFileSync(join(__dirname, '../fixtures/smooth-screen.gd'), join(root, 'test.gd'))
    const image = new PNG({ width: 16, height: 32 })
    image.data.fill(255)
    image.data[image.data.length - 1] = 127
    for (const name of ['dot', 'smooth']) {
      mkdirSync(join(root, name))
      writeFileSync(join(root, name, name + '.png'), PNG.sync.write(image))
      writeFileSync(join(root, name, 'prop.json'), JSON.stringify({
        footprint: [1, 1], anchor: [8, 32], ...(name === 'smooth' && { display: 'smooth' })
      }))
    }
    // Two copies of a prop with two cuts.
    mkdirSync(join(root, 'flow/layers'), { recursive: true })
    writeFileSync(join(root, 'flow/flow.png'), PNG.sync.write(image))
    writeFileSync(join(root, 'flow/layers/a.png'), PNG.sync.write(new PNG({ width: 32, height: 32 })))
    writeFileSync(join(root, 'flow/prop.json'), JSON.stringify({ footprint: [1, 1], anchor: [8, 32], display: 'smooth', layers: 1 }))
    writeFileSync(join(root, 'flow/layers/layers.json'), JSON.stringify({ version: 1, canvas: { width: 16, height: 32 }, layers: [
      { id: 'a', file: 'layers/a.png', x: 0, y: 0, cellWidth: 16, cellHeight: 32, order: 0, blend: 'normal', frameCount: 2, columns: 2, durations: [100, 100] }
    ] }))
    writeFileSync(join(root, 'ground.png'), PNG.sync.write(new PNG({ width: 32, height: 32 })))
    writeFileSync(join(root, 'map.json'), JSON.stringify({
      version: 2, view: 'top-down', size: [2, 2], tileSize: 16, pass: ['..', '..'], ground: { file: 'ground.png' },
      footShadows: true, props: [{ name: 'dot', x: 0, y: 1 }, { name: 'smooth', x: 1, y: 1 },
        { name: 'flow', x: 0, y: 0 }, { name: 'flow', x: 1, y: 0 }]
    }))
    const result = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 15000 })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).not.toContain('SCRIPT ERROR')
    expect(result.stdout).toContain('shared cuts:true')
    expect(result.stdout).toContain('smooth:0.5 dot:1.0')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
