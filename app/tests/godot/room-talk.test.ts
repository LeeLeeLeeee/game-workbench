import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('puts a bubble right over the painted head and keeps long words on its paper', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-talk-'))
  try {
    projectFiles(root).write('project.godot', '[application]\nconfig/name="Room talk test"\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n')
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(root, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/room-talk.gd'), join(root, 'test.gd'))
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 60_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const line = output.split('\n').find((text) => text.startsWith('ROOM_TALK '))
    expect(line, output).toBeDefined()
    expect(JSON.parse(line!.slice('ROOM_TALK '.length))).toEqual({ gaps: [3, 3, 3], outside: 0, pages: 3, starts: [0, 1, 2], beside: true, gap_beside: 3, resized: [true, 1] })
  } finally { rmSync(root, { recursive: true, force: true }) }
})
