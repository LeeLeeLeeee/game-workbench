// One rule for exits the editor named (exit_2) against names the user typed (R1d). room_links.gd door_name uses the
// same rule in play; room-objects.test.ts checks that side with the same cases (exit_1 → 「문」, back → 「「back」 문」).
import { describe, expect, it } from 'vitest'
import { isEditorExitName, nextRoomExitId, roomExitArrivalGone, roomExitDestination, roomExitMention, roomExitNameReserved, roomExitNames, roomExitRoomMissing, roomLinkedExitIds, type RoomLinkRoom } from '../../src/shared/maker/room'
import { picksIn } from '../fixtures/room-picks'

describe('exit names', () => {
  it('tells a name the editor gave from one the user typed', () => {
    for (const id of ['exit_1', 'exit_2', 'exit_12']) expect(isEditorExitName(id)).toBe(true)
    for (const id of ['back', 'west', 'exit_', 'exit_1a', 'Exit_1', 'my_exit_1', 'exit_-1', '']) expect(isEditorExitName(id)).toBe(false)
  })

  it('shows an editor-given exit by where it is and a typed one by its name (W181)', () => {
    const names = (view: 'side' | 'top-down' | 'quarter', cells: [number, number][], ids?: string[]) =>
      roomExitNames({ view, size: [20, 12], exits: cells.map((cell, index) => ({ id: ids?.[index] ?? `exit_${index + 1}`, cell })) })
    expect(names('side', [[0, 9], [19, 9], [10, 9]])).toEqual(['왼쪽 문', '오른쪽 문', '가운데 문'])
    expect(names('side', [[19, 9], [0, 9], [19, 3]])).toEqual(['오른쪽 문 1', '왼쪽 문', '오른쪽 문 2'])
    expect(names('side', [[0, 9], [19, 9]], ['back', 'exit_7'])).toEqual(['back', '오른쪽 문'])
    expect(names('top-down', [[10, 0], [10, 11], [0, 6], [19, 6]])).toEqual(['위쪽 문', '아래쪽 문', '왼쪽 문', '오른쪽 문'])
    expect(names('quarter', [[0, 6], [19, 6], [10, 0], [10, 11]])).toEqual(['왼쪽 위 문', '오른쪽 아래 문', '오른쪽 위 문', '왼쪽 아래 문'])
  })

  it('names another room\'s exit in a link notice', () => {
    expect(roomExitMention('exit_3', ['back', 'exit_3'], ['back', '오른쪽 문'])).toBe('오른쪽 문')
    expect(roomExitMention('exit_3', ['back'], ['back'])).toBe('출입구')
    expect(roomExitMention('back', ['back', 'exit_3'], ['back', '오른쪽 문'])).toBe('출입구 「back」')
  })

  // B22 (W99): exit_1 was removed here while another room still links to it. A new exit must not take its name, or that
  // room's link would quietly lead to the new exit.
  it('does not give a new exit a name another room still links to', () => {
    expect(nextRoomExitId(new Set())).toBe('exit_1')
    expect(nextRoomExitId(new Set(['exit_1', 'exit_2']))).toBe('exit_3')
    expect(nextRoomExitId(roomLinkedExitIds([{ room: 'top', title: '위 방', exit: 'exit_1', to: 'exit_1' }]))).toBe('exit_2')
  })

  // W99 g1 review 1: a typed name is refused when a removed exit or another room's link holds it, unless this exit held it.
  it('refuses a typed exit name another exit or link holds', () => {
    const reserved = new Set(['exit_1', 'exit_2'])
    expect(roomExitNameReserved('exit_2', reserved, new Set(['exit_1']))).toBe(true)
    expect(roomExitNameReserved('exit_1', reserved, new Set(['exit_1']))).toBe(false)
    expect(roomExitNameReserved('west', reserved, new Set())).toBe(false)
  })

  // W99 g1 review 5: a link to a room the list cannot show (removed, old format) is a broken link, not 「잇지 않음」.
  it('tells a link whose room is not in the list', () => {
    const rooms: RoomLinkRoom[] = [{ name: 'q', title: '아래 방', exits: ['exit_4'], exitNames: ['오른쪽 문'] }]
    expect(roomExitRoomMissing(rooms, { room: 'gone', exit: 'exit_1', roomTitle: '지운 방' })).toBe(true)
    expect(roomExitRoomMissing(rooms, { room: 'q' })).toBe(false)
    expect(roomExitRoomMissing(rooms, undefined)).toBe(false)
  })

  it('tells a link whose arrival exit is gone from one still waiting for an exit', () => {
    const rooms: RoomLinkRoom[] = [{ name: 'q', title: '아래 방', exits: ['exit_4'], exitNames: ['오른쪽 문'] }]
    const gone = { room: 'q', exit: 'exit_1', roomTitle: '아래 방' }
    expect(roomExitDestination(rooms, gone)).toBeUndefined()
    expect(roomExitArrivalGone(rooms, gone)).toBe(rooms[0])
    expect(roomExitArrivalGone(rooms, { room: 'q', roomTitle: '아래 방' })).toBeUndefined()
    expect(roomExitArrivalGone(rooms, { room: 'q', exit: 'exit_4' })).toBeUndefined()
    expect(roomExitArrivalGone(rooms, { room: 'gone', exit: 'exit_1' })).toBeUndefined()
    expect(roomExitArrivalGone(rooms, undefined)).toBeUndefined()
  })
})

describe('link fields (W99 g1 review 5)', () => {
  it('shows a link to a room the list does not have as that room, not 「잇지 않음」', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { RoomExitLinkFields } = await import('../../src/renderer/assets/maker/RoomPlacementPanel')
    const html = renderToStaticMarkup(createElement(RoomExitLinkFields, {
      exit: { id: 'exit_1', cell: [0, 0], link: { room: 'gone', exit: 'exit_2', roomTitle: '지운 방' } },
      rooms: [{ name: 'q', title: '아래 방', exits: ['exit_4'], exitNames: ['오른쪽 문'] }], disabled: false, change: () => undefined
    }))
    expect(picksIn(html, '이어지는 방').filter(({ picked }) => picked).map(({ label }) => label)).toEqual(['지운 방 · 목록에 없음'])
    expect(html).toContain('그 방을 읽을 수 없음 · 연결은 저장된 그대로')
  })
})
