import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import cases from '../fixtures/fall-cases.json'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// The app's stage answers the same cases in tests/unit/stage-stride.test.ts.
it('W202: picks the picture off a ledge, and the cut it stands on after it', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-fall-picture-'))
  const { write, png } = projectFiles(root)
  try {
    write('project.godot', '[application]\nconfig/name="Fall picture test"\n')
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/fall-picture.gd'), join(root, 'test.gd'))
    copyFileSync(join(__dirname, '../fixtures/fall-cases.json'), join(root, 'cases.json'))
    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 4, durations: Array(4).fill(100) }
    for (const [at, { motions }] of cases.entries()) {
      const all = { 기준그림: { ...frame, frameCount: 1, durations: [100] }, ...Object.fromEntries(Object.entries(motions).map(([name, extra]) => [name, { ...frame, ...extra }])) }
      write(`${at}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions: all }))
      for (const [name, { frameCount }] of Object.entries(all)) png(`${at}/${name}.png`, 16 * frameCount, 16)
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 15_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toContain('SCRIPT ERROR')
    expect(output).toContain(`FALL_PICTURE_OK ${cases.length}`)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
