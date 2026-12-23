import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RoomExitConditionFields, RoomExitFields } from '../../src/renderer/assets/maker/RoomPlacementPanel'
import { exitPictureFits, exitPicturesNote } from '../../src/shared/maker/roomWalls'
import { picksIn } from '../fixtures/room-picks'

// W62b: rooms seen from above and quarter-view rooms fight in play too, so every exit offers 「적을 다 잡으면」.
it('offers 「적을 다 잡으면」 for an exit in any view', () => {
  const fields = renderToStaticMarkup(createElement(RoomExitConditionFields, {
    exit: { id: 'gate', cell: [3, 0] }, switches: [], disabled: false, change: () => {}
  }))
  const ways = picksIn(fields, '열리는 때')
  expect(ways.filter(({ disabled }) => !disabled).map(({ value, label }) => [value, label])).toEqual(expect.arrayContaining([['enemy-clear', '적을 다 잡으면'], ['key', '열쇠']]))
  expect(fields).not.toContain('옆모습 방에서만')
})

it('shows both exit picture positions and marks the current choice when supported', () => {
  const fields = (position?: Parameters<typeof RoomExitFields>[0]['position']) =>
    renderToStaticMarkup(createElement(RoomExitFields, {
      exit: { id: 'gate', frame: 'door' }, choices: { frames: ['door'], props: [] }, props: {},
      disabled: false, position, onId: () => {}, onFrame: () => {}
    }))
  expect(fields()).not.toContain('그림 위치')
  const fitted = fields({ value: 'cell', change: () => {} })
  const legacy = fields({ value: undefined, change: () => {} })
  expect(fitted).toContain('aria-pressed="true">칸에 맞춤</button>')
  expect(fitted).toContain('aria-pressed="false">예전 자리</button>')
  expect(legacy).toContain('aria-pressed="false">칸에 맞춤</button>')
  expect(legacy).toContain('aria-pressed="true">예전 자리</button>')
})

// B21 (W99): a top-down room took the same quarter 「아래 낮게 열림」 frame for both its closed and open pictures, with no
// notice. Frames that fit the state and the room's view come first; a picked one that does not is said where it was picked.
it('says where a door picture picked by hand does not fit its state or the room\'s view', () => {
  const image = { width: 1, height: 1, data: new Uint8Array(4) }
  const prop = (exitState: 'closed' | 'open', exitWallHeight?: 'low') => ({ image, footprint: [1, 1] as [number, number], anchor: [0, 0] as [number, number],
    folder: 'f', exitFrame: true, exitSide: 'down' as const, exitState, exitSet: 'door', ...(exitWallHeight && { exitWallHeight }) })
  const props = { closed: prop('closed'), open: prop('open'), quarterOpen: prop('open', 'low') }
  const fields = (view: 'top-down' | 'quarter', frame: string, openFrame: string) => renderToStaticMarkup(createElement(RoomExitFields, {
    exit: { id: 'gate', frame, openFrame }, view, choices: { frames: ['closed', 'open', 'quarterOpen'], props: [] }, props,
    disabled: false, onId: () => {}, onFrame: () => {}
  }))
  // The line under the pictures that says what does not fit; it is there, empty, when all fit.
  const note = (html: string) => html.match(/<p class="room-reason" role="status"[^>]*>(.*?)<\/p>/)?.[1]
  const same = fields('top-down', 'quarterOpen', 'quarterOpen')
  expect(note(same)).toBe('닫힘에 열림 그림 · 닫힘·열림 같은 그림 · 쿼터뷰 문틀 · 이 방은 탑다운')
  expect(note(fields('quarter', 'quarterOpen', 'open'))).toContain('닫힘에 열림 그림')
  expect(note(fields('quarter', 'quarterOpen', 'open'))).not.toContain('이 방은')
  const fine = fields('top-down', 'closed', 'open')
  expect(note(fine)).toBe('')
  // The closed picture's list starts with the frames drawn closed for this view.
  expect(picksIn(fine, '닫힌 문틀').map(({ value, title, picked }) => [value, title, picked])).toEqual([
    ['', '그림 없음', false], ['closed', 'closed', true], ['open', 'open · 다른 상태·시점 문틀', false], ['quarterOpen', 'quarterOpen · 다른 상태·시점 문틀', false]])
  expect(picksIn(fine, '열린 문틀').map(({ value, title, picked }) => [value, title, picked])).toEqual([
    ['', '그림 없음', false], ['open', 'open', true], ['closed', 'closed · 다른 상태·시점 문틀', false], ['quarterOpen', 'quarterOpen · 다른 상태·시점 문틀', false]])
})

// W99 g1 review 11-13: a top-down floor frame (`exitLayer: floor`) does not fit a quarter room; the note shows with only
// plain one-cell props to pick from; and it keeps two lines of room so a longer note does not move the fields below.
it('tells a top-down floor frame in a quarter room, the note without frame props, and keeps two lines', () => {
  const image = { width: 1, height: 1, data: new Uint8Array(4) }
  const floor = { image, footprint: [1, 1] as [number, number], anchor: [0, 0] as [number, number], folder: 'f', exitFrame: true,
    exitSide: 'down' as const, exitState: 'closed' as const, exitSet: 'door', exitLayer: 'floor' as const }
  expect(exitPictureFits('quarter', 'frame', floor)).toBe(false)
  expect(exitPictureFits('top-down', 'frame', floor)).toBe(true)
  expect(exitPicturesNote('quarter', { frame: 'floor' }, { floor })).toBe('탑다운 문틀 · 이 방은 쿼터뷰')
  const plain = { image, footprint: [1, 1] as [number, number], anchor: [0, 0] as [number, number], folder: 'f' }
  const html = renderToStaticMarkup(createElement(RoomExitFields, {
    exit: { id: 'gate', frame: 'rock', openFrame: 'rock' }, view: 'top-down', choices: { frames: [], props: ['rock'] }, props: { rock: plain },
    disabled: false, onId: () => {}, onFrame: () => {}
  }))
  expect(html).toContain('닫힘·열림 같은 그림')
  expect(html).toMatch(/class="room-reason" role="status" style="min-height:2lh"/)
})
