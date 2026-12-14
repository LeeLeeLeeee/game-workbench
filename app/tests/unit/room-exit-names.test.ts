// One rule for exits the editor named (exit_2) against names the user typed (R1d). room_links.gd door_name uses the
// same rule in play; room-objects.test.ts checks that side with the same cases (exit_1 → 「문」, back → 「「back」 문」).
import { describe, expect, it } from 'vitest'
import { isEditorExitName, roomExitLabel, roomExitMention } from '../../src/shared/maker/room'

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
})
