import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('W139: keeps the body in place while a motion with a wider canvas plays, both ways round', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-wide-motion-'))
  const sheet = (frameWidth: number, frameCount = 1, handX?: number) => ({ frameWidth, frameHeight: 16, frameCount,
    durations: Array.from({ length: frameCount }, () => 30),
    ...(handX === undefined ? {} : { hand: { version: 1, source: 'marked',
      frames: Array.from({ length: frameCount }, () => ({ at: [handX, 8], pose: 'side', layer: 'front' })) } }) })
  // The canvas grows by the same columns on both sides, and the hand moves by the columns added on the left.
  const attack = sheet(40, 2, 9 + 12)
  const actors = {
    hero: { 기준그림: { ...sheet(16), anchor: [6, 16] }, 대기: sheet(16, 2, 9), 걷기: sheet(24, 2), 공격: attack, 맞음: sheet(20, 2), 쓰러짐: sheet(28, 2) },
    'wide-idle': { 기준그림: sheet(16), 대기: sheet(24, 2), 공격: attack }
  }
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Wide motion test"\n')
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, file))
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/wide-motion.gd'), join(root, 'test.gd'))
    for (const [folder, motions] of Object.entries(actors)) {
      mkdirSync(join(root, folder))
      writeFileSync(join(root, folder, 'asset.json'), JSON.stringify({ motions }))
      for (const [name, entry] of Object.entries(motions)) {
        const image = new PNG({ width: entry.frameWidth * entry.frameCount, height: 16 })
        image.data.fill(255)
        writeFileSync(join(root, folder, name + '.png'), PNG.sync.write(image))
      }
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 15_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toContain('FAILED')
    expect(output).not.toContain('SCRIPT ERROR')
    expect(run.status, output).toBe(0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
