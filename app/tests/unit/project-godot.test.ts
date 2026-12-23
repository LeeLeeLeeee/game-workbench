import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { withScreenSize } from '../../src/main/config'
import { gameWindowSize } from '../../src/main/infra/gameWindow'
import { projectSection, projectValue } from '../../src/main/infra/projectGodot'
import { gameClearColor, roomViewport } from '../../src/main/maker/projectScreen'
import { projectMainScene } from '../../src/main/maker/roomMainScene'

vi.mock('electron', () => ({ app: {}, dialog: {}, ipcMain: { handle: vi.fn() }, shell: {} }))

let game = ''
beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-project-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

const plain = `config_version=5

[application]

config/name="A; \\"B\\""
run/main_scene="res://main.tscn"

[display]

window/size/viewport_width=640
window/size/viewport_height=360

[rendering]

environment/defaults/default_clear_color=Color(1, 0, 0, 1)

[workbench_pixel_screen]
enabled=true
own_size=true
`

it.each([
  ['as Godot writes it', plain],
  ['with Windows line ends', plain.replaceAll('\n', '\r\n')],
  ['with comments after sections and values', plain.replace(/^(\[.*\]|\S+=.*)$/gm, '$1 ; note')],
  ['indented and spaced', plain.replace(/^(\S[^=\n]*)=(.*)$/gm, '  $1 = $2').replace(/^\[/gm, '  [')]
])('reads one project.godot the same everywhere %s', (_, text) => {
  writeFileSync(join(game, 'project.godot'), text)
  expect(roomViewport(game)).toEqual([640, 360])
  expect(gameClearColor(game)).toBe('#ff0000')
  expect(projectMainScene(text)).toBe('"res://main.tscn"')
  expect(projectValue(text, 'application', 'config/name')).toBe('"A; \\"B\\""')
  expect(gameWindowSize(text, { width: 1600, height: 1000 })).toEqual({ width: 1280, height: 720 })
  expect(withScreenSize(text, [640, 360]).replaceAll(' ', '')).toBe(text.replaceAll(' ', ''))
})

it('keeps a setting to its own section', () => {
  expect(projectValue('[a]\nkey=1\n[b]\nother=2\n', 'b', 'key')).toBeNull()
  expect(projectSection('[a]\nkey=1\n', 'b')).toEqual([])
})

it('marks the own screen size inside its section when the lines carry comments', () => {
  const text = '[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n\n[workbench_pixel_screen] ; app\nenabled=true ; on\n'
  expect(projectValue(withScreenSize(text, [640, 360]), 'workbench_pixel_screen', 'own_size')).toBe('true')
})
