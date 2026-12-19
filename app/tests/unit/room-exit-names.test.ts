// One rule for exits the editor named (exit_2) against names the user typed (R1d). room_links.gd door_name uses the
// same rule in play; room-objects.test.ts checks that side with the same cases (exit_1 → 「문」, back → 「「back」 문」).
import { describe, expect, it } from 'vitest'
import { isEditorExitName, nextRoomExitId, roomExitArrivalGone, roomExitDestination, roomExitLabel, roomExitMention, roomLinkedExitIds, type RoomLinkRoom } from '../../src/shared/maker/room'

describe('exit names', () => {
  it('tells a name the editor gave from one the user typed', () => {
    for (const id of ['exit_1', 'exit_2', 'exit_12']) expect(isEditorExitName(id)).toBe(true)
    for (const id of ['back', 'west', 'exit_', 'exit_1a', 'Exit_1', 'my_exit_1', 'exit_-1', '']) expect(isEditorExitName(id)).toBe(false)
  })

  it('shows an editor-given exit by its place and a typed one by its name', () => {
    expect(roomExitLabel('exit_1', 0)).toBe('출입구 1')
    expect(roomExitLabel('exit_7', 2)).toBe('출입구 3')
    expect(roomExitLabel('back', 1)).toBe('back')
  })

  it('names another room\'s exit in a link notice', () => {
    expect(roomExitMention('exit_3', ['back', 'exit_3'])).toBe('출입구 2')
    expect(roomExitMention('exit_3', ['back'])).toBe('출입구')
    expect(roomExitMention('back', ['back', 'exit_3'])).toBe('출입구 「back」')
  })

  // B22 (W99): exit_1 was removed here while another room still links to it. A new exit must not take its name, or that
  // room's link would quietly lead to the new exit.
  it('does not give a new exit a name another room still links to', () => {
    const rooms: RoomLinkRoom[] = [{ name: 'top', title: '위 방', exits: ['exit_1'], linksHere: [{ exit: 'exit_1', to: 'exit_1' }] }]
    expect(nextRoomExitId(new Set())).toBe('exit_1')
    expect(nextRoomExitId(new Set(['exit_1', 'exit_2']))).toBe('exit_3')
    expect(nextRoomExitId(roomLinkedExitIds(rooms))).toBe('exit_2')
  })

  it('tells a link whose arrival exit is gone from one still waiting for an exit', () => {
    const rooms: RoomLinkRoom[] = [{ name: 'q', title: '아래 방', exits: ['exit_4'] }]
    const gone = { room: 'q', exit: 'exit_1', roomTitle: '아래 방' }
    expect(roomExitDestination(rooms, gone)).toBeUndefined()
    expect(roomExitArrivalGone(rooms, gone)).toBe(rooms[0])
    expect(roomExitArrivalGone(rooms, { room: 'q', roomTitle: '아래 방' })).toBeUndefined()
    expect(roomExitArrivalGone(rooms, { room: 'q', exit: 'exit_4' })).toBeUndefined()
    expect(roomExitArrivalGone(rooms, { room: 'gone', exit: 'exit_1' })).toBeUndefined()
    expect(roomExitArrivalGone(rooms, undefined)).toBeUndefined()
  })
})
