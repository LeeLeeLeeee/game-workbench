import { relative } from 'node:path'
import type { CharacterRoom } from '../shared/characterSettings'
import { registeredDirectory } from './assets/registeredDirectory'
import { registrationBytes, registrationJson } from './assets/registrationOutput'
import { registeredAssets } from './assets/scan'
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

/** The saved picture of the room this character is in; else of the room the game starts in, or its first room. */
export function characterRoom(game: string, character: string): CharacterRoom | null {
  const start = gameStartRoom(game)?.room
  const rooms = registeredAssets(game).assets.filter(({ kind }) => kind === 'map').sort((a, b) => Number(b.name === start) - Number(a.name === start))
  let first: CharacterRoom | null = null
  for (const { name } of rooms) {
    try {
      const folder = relative(game, registeredDirectory(game, name))
      const map = registrationJson(game, `${folder}/map.json`)
      if (!isRecord(map) || !isRecord(map.preview) || !isPoint(map.preview.origin)) continue
      const found = standing(map, character)
      if (!found || first && !found.own) continue
      const bytes = registrationBytes(game, `${folder}/map-preview.png`)
      if (!bytes) continue
      const [left, top] = map.preview.origin
      const room: CharacterRoom = { image: `data:image/png;base64,${bytes.toString('base64')}`, at: [found.at[0] + left, found.at[1] + top] }
      if (found.own) return room
      first = room
    } catch { /* A room that cannot be read is only passed over: this is a backdrop. */ }
  }
  return first
}
