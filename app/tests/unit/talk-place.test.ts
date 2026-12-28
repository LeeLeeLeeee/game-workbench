import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { ScreenLook } from '../../src/renderer/assets/home/screenLook'
import { bubblePlace, talkPlace } from '../../src/renderer/assets/home/screenViews'

const look = new ScreenLook({ version: 1 }, { sets: [], art: new Map(), problems: [] })
const script = readFileSync('../godot/addons/workbench_play/room_talk.gd', 'utf8')
const constant = (name: string) => Number(script.match(new RegExp(`const ${name} := ([0-9.]+)`))?.[1])

it('centres the words, keeping the tail at the speaker when the body moves or flips', () => {
  const wrap = vi.spyOn(look, 'wrapped').mockImplementation(s => [s])
  const measure = vi.spyOn(look, 'width').mockImplementation((s, px) => s.length * px)
  for (const u of [1, 2]) {
    const left = bubblePlace(look, [480 * u, 270 * u], false, '하나\n둘\n셋', { x: 32 * u, top: 8 * u, bottom: 36 * u })
    expect(left.below).toBe(true)
    expect(left.box.left).toBe(4 * u)
    expect(left.box.top - 8 * u).toBe(39 * u)
    expect(left.box.left + left.tail.left + left.tail.width / 2).toBe(32 * u)
    expect(left.box.height).toBe(2 * (left.row + left.padding))
    expect(left.lines).toHaveLength(3)
    expect(wrap).toHaveBeenCalledWith('셋', 12 * u, 184 * u - 2 * (left.padding + 8 * u))
    expect(left.box.width).toBe(64 * u)
    const long = bubblePlace(look, [480 * u, 270 * u], false, '하나\n조금 더 길게\n셋')
    expect(long.box.width).toBe(7 * 12 * u + 2 * (long.padding + 8 * u))
    expect(long.box.height).toBe(left.box.height)
    const last = bubblePlace(look, [480 * u, 270 * u], false, '하나\n조금 더 길게\n셋', undefined, 1)
    expect(last.box.width).toBe(64 * u)
    expect(last.box.top).toBe(long.box.top)
    expect(last.box.left + last.tail.left).toBe(long.box.left + long.tail.left)
    expect(bubblePlace(look, [480 * u, 270 * u], false, '별'.repeat(15)).box.width).toBe(184 * u)
    const right = bubblePlace(look, [480 * u, 270 * u], false, '끝', { x: 448 * u, top: 170 * u, bottom: 198 * u })
    expect(right.below).toBe(false)
    expect(right.box.left + right.box.width).toBe(476 * u)
    expect(right.box.left + right.tail.left + right.tail.width / 2).toBe(448 * u)
  }
  measure.mockRestore()
  wrap.mockRestore()
})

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

it('fits the paper and tail above or below before paging a large bubble one line at a time', () => {
  const big = new ScreenLook({ version: 1, font: { id: 'neodgm', sizes: { talk: 4 } } }, { sets: [], art: new Map(), problems: [] })
  vi.spyOn(big, 'wrapped').mockImplementation(s => [s])
  vi.spyOn(big, 'width').mockImplementation((s, px) => s.length * px)
  const place = (top: number, page = 0, x = 176) =>
    bubblePlace(big, [384, 216], true, '가나\n다\n라마', { x, width: 32, top, bottom: top + 32 }, page)
  // 152px of paper + 11px of tail and gap + 4px at the edge.
  expect(place(167, 1)).toMatchObject({ limit: 2, below: false, box: { top: 4, height: 152 } })
  expect(place(17)).toMatchObject({ limit: 2, below: true, box: { top: 60, height: 152 } })
  expect(place(18)).toMatchObject({ limit: 1, below: true, box: { top: 61, height: 84 } })
  expect(place(152)).toMatchObject({ limit: 1, below: false, box: { top: 57, height: 84, width: 160 } })
  expect(place(152, 1).box.width).toBe(96)
  expect(place(152, 2).box.width).toBe(160)
  expect(place(88)).toMatchObject({ limit: 1, side: 1, box: { left: 203, top: 62 } })
  expect(place(88, 0, 208)).toMatchObject({ limit: 1, side: -1, box: { left: 21, top: 62 } })
})
