import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { ScreenLook } from '../../src/renderer/assets/home/screenLook'
import { talkPlace } from '../../src/renderer/assets/home/screenViews'

const look = new ScreenLook({ version: 1 }, { sets: [], art: new Map(), problems: [] })
const script = readFileSync('../godot/addons/workbench_play/room_talk.gd', 'utf8')
const constant = (name: string) => Number(script.match(new RegExp(`const ${name} := ([0-9.]+)`))?.[1])

it('uses room_talk layout, retaining forced breaks, wrapped lines and the last short page', () => {
  const wrap = vi.spyOn(look, 'wrapped').mockImplementation(s => s.split('|'))
  const page = talkPlace(look, [640, 360], true, { words: '1|2\n3\n4\n5\n6', space: 260 })
  expect(page.box.width).toBe(constant('MAX_WIDTH'))
  expect(page.box.top).toBe(constant('MARGIN'))
  expect(page.padding).toBe(constant('PADDING'))
  expect(page.px).toBe(constant('FONT_SIZE'))
  expect(page.row).toBe(17 + constant('LINE_GAP'))
  expect(page.limit).toBe(constant('MAX_LINES'))
  expect(wrap).toHaveBeenCalledWith('1|2', 12, 416)
  expect(page.lines.slice(page.limit)).toEqual(['5', '6'])
  expect(page.box.height).toBe(100)
  const face = talkPlace(look, [320, 180], true, { words: '안녕', space: 90, side: 32, fixed: 52 })
  expect(wrap).toHaveBeenCalledWith('안녕', 12, 244)
  expect(face.limit).toBe(1)
  expect(talkPlace(look, [320, 180], true, { words: '안녕', space: 80 }).limit).toBe(2)
})
