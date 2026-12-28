import type { GameCheckBase } from '../../shared/gameCheck'
import { heightGrid, roomCellReach } from '../../shared/maker/heightGeometry'
import { DEFAULT_GAME_MAKE, gameReferenceHeight } from '../../shared/maker/kinds'
import { roomCellFoot } from '../../shared/maker/room'
import { mapRooms, oldMotionRooms } from '../maker/roomEditor'
import { createMakeStore } from '../maker/store'
import { standingAssets } from './scan'
import { readJudgments, updateJudgments } from '../workbench'

export function gameCheckBase(game: string): GameCheckBase {
  const rooms = mapRooms(game).flatMap(({ name, layout }) => {
    if (!layout) return []
    const reach = roomCellReach(layout, layout.version === 3 ? heightGrid(layout) : null)
    return reach?.cells.length ? [{ room: name, cells: reach.cells.map((cell) => roomCellFoot(layout, cell)), start: reach.start }] : []
  })
  return { rooms, oldMotions: oldMotionRooms(game), kept: readJudgments(game).kept ?? {}, standing: standingAssets(game, ['character', 'prop', 'item']),
    referenceHeight: gameReferenceHeight(createMakeStore(game).readGame() ?? DEFAULT_GAME_MAKE) }
}

export function setGameCheckKept(game: string, id: string, mark: string | null): void {
  updateJudgments(game, (judgments) => {
    const kept = { ...judgments.kept }
    if (mark === null) delete kept[id]
    else kept[id] = mark
    if (Object.keys(kept).length) judgments.kept = kept
    else delete judgments.kept
  })
}
