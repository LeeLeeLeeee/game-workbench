import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { installFont } from '../../src/main/maker/screenLook'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { readGameScreen } from '../../src/shared/gameScreen'
import { inkOver, nineSlice, readUiParts, type UiPicture } from '../../src/shared/screenUi'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play'), resources = join(__dirname, '../../resources')

// W209: the editor and the game read the same values and draw the same dots.
it('reads and draws the UI set and the pixel font as the app does, and neither without values', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-ui-look-'))
  try {
    mkdirSync(join(root, 'addon'))
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, 'addon', file))
    cpSync(join(resources, 'ui/basic'), join(root, 'assets/ui/basic'), { recursive: true })
    installFont(root, join(resources, 'fonts'), 'neodgm')
    copyFileSync(join(__dirname, '../fixtures/ui-look.gd'), join(root, 'test.gd'))
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="UI look test"\n')
    const parts = readUiParts(JSON.parse(readFileSync(join(resources, 'ui/basic/asset.json'), 'utf8')))!
    // Make just the hover state light. Visiting normal again must use its own cached ink.
    const hover = join(root, 'assets/ui/basic', parts.button!.hover.file)
    const light = PNG.sync.read(readFileSync(hover))
    light.data.fill(255)
    writeFileSync(hover, PNG.sync.write(light))
    const bar = { at: { left: 8, top: 8 }, style: 'bar', height: 20 }
    const layout = { version: 1, health: bar, ui: { again: { set: 'basic', part: 'button' }, health: { set: 'basic', part: 'bar' }, talk: { set: 'basic', part: 'dialog' } }, font: { id: 'neodgm', sizes: { damage: 2 } } }
    const smooth = { version: 1, ui: { health: { set: 'sea', part: 'bar' }, heart: { set: 'sea', part: 'heart' }, pointer: { set: 'sea', part: 'pointer' } } }
    const sea = join(root, 'assets/ui/sea')
    cpSync(join(resources, 'ui/basic'), sea, { recursive: true })
    const icon = { file: 'icon.png' }
    writeFileSync(join(sea, icon.file), PNG.sync.write(new PNG({ width: 48, height: 36, fill: true })))
    writeFileSync(join(sea, 'asset.json'), JSON.stringify({ version: 1, kind: 'ui', display: 'smooth',
      parts: { bar: parts.bar, heart: { full: icon, empty: icon }, pointer: icon } }))
    const layouts = [layout, smooth, { version: 1, ui: { enemy: layout.ui.health } }, { version: 1, ui: { enemy: smooth.ui.heart } }, { version: 1, health: { at: { left: 8, top: 8 }, style: 'hearts' } }, { version: 1, ui: {} }, { version: 1, ui: { health: { set: 'basic', part: 'window' } } },
      { version: 1, ui: { talk: { set: '../basic', part: 'dialog' } } }, { version: 1, font: { id: 'neodgm', sizes: { damage: 5 } } }, { version: 1, font: { id: 'neodgm', extra: 1 } },
      { version: 1, font: { id: 'neodgm', sizes: {} } }, { version: 1, boss: { at: { center: 0, top: 8 }, width: 200, height: 12 } }, { version: 1, health: { ...bar, height: 0 } },
      { version: 1, minimap: { at: { right: 8, top: 8 }, width: 84, height: 9 } }]
    const drawn: UiPicture[] = [parts.window!, parts.dialog!, parts.bar!.frame, parts.bar!.fill, { file: parts.button!.normal.file, slice: parts.button!.slice }]
    const boxes = drawn.flatMap(({ file, slice }) => [[140, 14], [61, 47], [5, 5]].map((size) => ({ file, slice, size: size as [number, number] })))
    writeFileSync(join(root, 'workbench-screen.json'), JSON.stringify(layout))
    writeFileSync(join(root, 'cases.json'), JSON.stringify({ layouts, boxes, room: 100, words: ['등불이 꺼지기 전에 레버를 당기세요.', '아주긴낱말하나가한줄보다길때만자릅니다 끝'] }))
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 40_000 })
    const line = run.stdout.split('\n').find((text) => text.startsWith('UI_LOOK '))
    expect(line, run.stdout + run.stderr).toBeDefined()
    expect(run.stderr).not.toContain('SCRIPT ERROR')
    const game = JSON.parse(line!.slice('UI_LOOK '.length))
    expect(game.gradient).toEqual([0, 1, 1, 2, 2, 3, 3, 4])
    expect(game.overlap).toEqual([5, 9])
    expect(game.edge).toBeGreaterThan(250)
    expect(game.read).toEqual(layouts.map((each) => readGameScreen(each) !== null))
    expect(game.plain).toEqual([true, false, false, '↑ −1', false])
    boxes.forEach(({ file, slice, size }, index) => {
      const source = PNG.sync.read(readFileSync(join(resources, 'ui/basic', file)))
      const made = new PNG({ width: size[0], height: size[1] })
      made.data.fill(0)
      for (const { from, to, size: [w, h] } of nineSlice([source.width, source.height], slice, size)) PNG.bitblt(source, made, ...from, w, h, ...to)
      expect(game.boxes[index] === made.data.toString('base64'), `${file} ${size}`).toBe(true)
    })
    expect(game.sizes).toEqual({ text: 16, damage: 32, talk: 16, end: 32 })
    const dialog = PNG.sync.read(readFileSync(join(resources, 'ui/basic', parts.dialog!.file)))
    expect(`#${game.ink}`).toBe(inkOver(dialog.data, [dialog.width, dialog.height], parts.dialog!.slice))
    const inks = (['normal', 'hover', 'pressed', 'normal'] as const).map(state => {
      const image = PNG.sync.read(readFileSync(join(root, 'assets/ui/basic', parts.button![state].file)))
      return inkOver(image.data, [image.width, image.height], parts.button!.slice)
    })
    expect(inks[1]).not.toBe(inks[0])
    expect(game.button).toEqual(inks)
    expect(game.barHeight).toBe(PNG.sync.read(readFileSync(join(resources, 'ui/basic', parts.bar!.frame.file))).height)
    expect(game.smooth).toEqual([true, 12, 9, game.barHeight / 4])
    expect(game.enemy).toEqual([false, true, true, false])
    expect(game.kept).toBe(true)
    expect(game.rim).toBeGreaterThan(250)
    expect(game.shown).toBe('▲ -1')
    expect(game.wrapped[0].split('\n').join(' ')).toBe('등불이 꺼지기 전에 레버를 당기세요.')
    expect(game.wrapped[0].split('\n').length).toBeGreaterThan(1)
    expect(game.wrapped[1].replaceAll('\n', '')).toBe('아주긴낱말하나가한줄보다길때만자릅니다 끝')
    expect(game.wrapped[1].split('\n').length).toBeGreaterThan(2)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
