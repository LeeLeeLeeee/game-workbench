import { dirname, relative } from 'node:path'
import type { CharacterRoom, CharacterRoomGround } from '../shared/characterSettings'
import { registeredDirectory } from './assets/registeredDirectory'
import { readImage, registrationBytes, registrationJson } from './assets/registrationOutput'
import { registeredAssets, smoothRoom } from './assets/scan'
import { emptyRoomPicture } from './maker/roomEditor'
import { gameStartRoom } from './maker/roomMainScene'
import { isRecord } from './workbench'

const isPoint = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)

/** Where this character stands in an installed room, or someone else when it is not there: the feet on the floor below, in pixels. */
function standing(map: Record<string, unknown>, character: string): { own: boolean; at: [number, number] } | null {
  const { tileSize, size, pass } = map
  if (typeof tileSize !== 'number' || !(tileSize > 0) || !isPoint(size)) return null
  const actors = (Array.isArray(map.actors) ? map.actors : []).filter((actor) => isRecord(actor) && isPoint(actor.at))
  const mine = actors.find(({ asset }) => asset === character)
  const actor = mine ?? actors.find(({ tag }) => tag === 'player') ?? actors[0]
  const own = mine !== undefined
  if (map.view !== 'side') return actor ? { own, at: actor.at } : null
  const solid = (x: number, y: number): boolean => Array.isArray(pass) && typeof pass[y] === 'string' && ['#', '='].includes(pass[y][x])
  const [x, y] = actor ? actor.at : [size[0] * tileSize / 2, 0]
  const column = Math.floor(x / tileSize)
  // The feet are on the line between two cells, or in the air for one that flies.
  if (actor) for (let row = Math.round(y / tileSize); row < size[1]; row++) if (solid(column, row)) return { own, at: [x, row * tileSize] }
  if (actor) return { own, at: actor.at }
  for (let row = size[1] - 1; row > 0; row--) if (solid(column, row) && !solid(column, row - 1)) return { own, at: [x, row * tileSize] }
  return null
}

/**
 * The passage of a side room as map.gd reads it: a prop that blocks also blocks the plain cells its picture reaches above
 * its footprint. Undefined for another view, or for rows this app cannot walk.
 */
function passage(game: string, map: Record<string, unknown>, at: [number, number]): CharacterRoomGround | undefined {
  const { tileSize, size, pass } = map
  if (map.view !== 'side' || typeof tileSize !== 'number' || !isPoint(size) || !Array.isArray(pass)) return undefined
  const rows = pass.filter((row): row is string => typeof row === 'string' && row.length === size[0] && /^[.#=!]+$/.test(row))
  if (!rows.length || rows.length !== size[1] || rows.length !== pass.length) return undefined
  const exits = new Set((Array.isArray(map.exits) ? map.exits : []).flatMap((exit) => isRecord(exit) && isPoint(exit.cell) ? [exit.cell.join()] : []))
  for (const prop of Array.isArray(map.props) ? map.props : []) {
    if (!isRecord(prop) || prop.pass !== 'block' || typeof prop.name !== 'string' || typeof prop.x !== 'number' || typeof prop.y !== 'number') continue
    const { x: left, y: bottom, name } = prop
    try {
      const folder = relative(game, registeredDirectory(game, name))
      const meta = registrationJson(game, `${folder}/prop.json`), bytes = registrationBytes(game, `${folder}/${name}.png`)
      if (!isRecord(meta) || !bytes) continue
      const [width, height] = isPoint(meta.footprint) ? meta.footprint : [1, 1]
      const above = Math.round(readImage(bytes, name).height * (typeof prop.scale === 'number' ? prop.scale : 1) / tileSize) - height
      for (let y = Math.max(bottom - above, 0); y < bottom; y++) {
        rows[y] = rows[y].replace(/\./g, (mark, x: number) => x >= left && x < left + width && !exits.has(`${x},${y}`) ? '#' : mark)
      }
    } catch { /* The game leaves out a prop it cannot read, too. */ }
  }
  return { pass: rows, tile: tileSize, at }
}

/** The room without the characters placed in it, who would stand there twice; the saved picture when it cannot be drawn so. */
function roomPicture(game: string, name: string, saved: Buffer, origin: [number, number]): { png: Buffer; origin: [number, number] } {
  try { return emptyRoomPicture(game, name) ?? { png: saved, origin } } catch { return { png: saved, origin } }
}

/** The picture of the room this character is in; else of the room the game starts in, or its first room. */
export function characterRoom(game: string, character: string): CharacterRoom | null {
  const start = gameStartRoom(game)?.room
  const rooms = registeredAssets(game).assets.filter(({ kind }) => kind === 'map').sort((a, b) => Number(b.name === start) - Number(a.name === start))
  let first: (() => CharacterRoom) | null = null
  for (const { name } of rooms) {
    try {
      const folder = relative(game, registeredDirectory(game, name))
      const map = registrationJson(game, `${folder}/map.json`)
      if (!isRecord(map) || !isRecord(map.preview) || !isPoint(map.preview.origin)) continue
      const found = standing(map, character)
      if (!found || first && !found.own) continue
      const bytes = registrationBytes(game, `${folder}/map-preview.png`)
      if (!bytes) continue
      const origin = map.preview.origin
      const read = (): CharacterRoom => {
        const { png, origin: [left, top] } = roomPicture(game, name, bytes, origin)
        const room: CharacterRoom = { image: `data:image/png;base64,${png.toString('base64')}`, at: [found.at[0] + left, found.at[1] + top],
          ...(map.view === 'top-down' && map.flatShadows === true && { flatShadows: true }),
          ...(smoothRoom(dirname(registeredDirectory(game, name)), map) && { display: 'smooth' }) }
        const ground = passage(game, map, [left, top])
        if (ground) room.ground = ground
        return room
      }
      if (found.own) return read()
      first = read
    } catch { /* A room that cannot be read is only passed over: this is a backdrop. */ }
  }
  return first?.() ?? null
}
