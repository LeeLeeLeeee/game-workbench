import { mapCanvas, writeMapOutput, type MapSettings, type MapTerrain } from './map'
import type { RoomPlacement, RoomSnapshot } from './room'
import { addTilesetTerrains } from './tilesetTerrains'

/** Rows of ground under a new side room. */
const GROUND_ROWS = 2

/**
 * E1: a room to paint in, made without AI. Side rooms have ground along the bottom, other rooms are floor all over. The
 * floor comes from the first tileset that fits, else from a plain colour. One exit waits on the `door` side.
 */
export function blankRoom(settings: Pick<MapSettings, 'size' | 'tileSize' | 'view'>, tiles: RoomSnapshot['tiles'], door: 'left' | 'right' | null): RoomPlacement {
  const { size: [cols, rows], tileSize, view } = settings
  const side = view === 'side'
  const sky: MapTerrain = { id: 'color:sky', name: '빈 곳', label: '빈 곳', color: '#1a2230', pass: 'walk', draw: false }
  const plain: MapTerrain = { id: 'color:ground', name: '바닥', label: '바닥', color: '#5b6b5a' }
  const fill = (id: string): string[][] => Array.from({ length: rows }, () => Array<string>(cols).fill(id))
  const base = writeMapOutput({
    version: 1, size: [cols, rows], tileSize, view, terrain: fill(sky.id), terrains: side ? [sky] : [], props: [],
    missingTilesets: [], junctions: 0, preview: { size: mapCanvas(settings), origin: [0, 0] }
  }, {})
  // writeMapOutput turns an old layout into a walkable one, so what is drawn and what blocks is set after it.
  base.terrains = side ? [sky] : []
  const [tileset] = Object.keys(tiles)
  const added = tileset ? addTilesetTerrains(base, tileset, tiles) : null
  const room: RoomPlacement = added && 'placement' in added ? added.placement : { ...base, terrains: [...base.terrains, plain] }
  const link = room.tilesets.at(0)
  const ground = link?.upper ?? plain.id
  const open = side ? link?.lower ?? sky.id : ground
  const terrain = fill(open)
  if (side) for (let y = rows - GROUND_ROWS; y < rows; y++) terrain[y].fill(ground)
  const used = new Set([open, ground, ...room.tilesets.flatMap(({ upper, lower }) => lower === null ? [upper] : [upper, lower])])
  return writeMapOutput({
    ...room, terrain, footShadows: true, shadowLift: true, ...(view === 'side' && { touchPickup: true }), ...(view === 'top-down' && { flatShadows: true }),
    ...(view === 'quarter' && { lowFrontWalls: true, brightOutside: true }),
    terrains: room.terrains.filter(({ id }) => used.has(id))
      .map((entry) => ({ ...entry, pass: side && entry.id === ground ? 'block' as const : 'walk' as const })),
    exits: door === null ? [] : [{ id: 'exit_1', cell: [door === 'left' ? 0 : cols - 1, side ? rows - GROUND_ROWS - 1 : Math.floor(rows / 2)], ...(side && { tall: true as const }) }]
  }, {})
}
