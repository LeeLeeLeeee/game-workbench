import { getGame } from '../config'
import { handle } from '../context'
import { editRoomPlan, readRoomPlan } from './plannedDrafts'

/** 방 편집기의 「기획에서 온 것」. */
export function registerPlannedIpc(): void {
  handle('roomPlan', (gameId, room) => readRoomPlan(getGame(gameId).path, room))
  handle('editRoomPlan', (gameId, room, edit) => editRoomPlan(getGame(gameId).path, room, edit))
}
