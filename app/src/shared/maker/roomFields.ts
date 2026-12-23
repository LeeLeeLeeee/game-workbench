import type { EditableMap } from './map'
import type { RoomPlacement } from './room'
import fields from './roomFields.json'

type KeyOf<T> = T extends unknown ? keyof T : never
export type RoomField = KeyOf<RoomPlacement>
type EditorField = Exclude<RoomField, KeyOf<EditableMap> | 'wallPieceOverrides'>

/**
 * Every field of a room, also read by tools/map/map.py. A field missing here fails the type check, and one that comparing,
 * recovering a draft, making a new room or drawing the room again forgets fails room-fields.test.ts or test_room_fields.py.
 * `game`: the user's choice, in the game's map.json. `derived`: in map.json too, worked out from the others.
 * `editor`: only in the room's 05-map/placement.json.
 */
export const ROOM_FIELDS: Record<RoomField, string> = fields

const editorFields = (Object.keys(fields) as RoomField[]).filter((key): key is EditorField => ROOM_FIELDS[key] === 'editor')

/** The room without what only the editor keeps. */
export function gameRoom(room: RoomPlacement): EditableMap & Pick<RoomPlacement, 'wallPieceOverrides'> {
  const map = { ...room }
  for (const key of editorFields) delete map[key]
  return map
}
