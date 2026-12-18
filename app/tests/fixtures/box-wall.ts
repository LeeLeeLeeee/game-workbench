import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import rules from '../../src/shared/maker/boxWallRules.json'
import { BOX_SHADE_ROLES, BOX_WALL_ROLES } from '../../src/shared/maker/boxWalls'
import { EXIT_SIDES, exitWallSides, topWallPieces, topWallRoom, type ExitSide, type TopWallGrid } from '../../src/shared/maker/topWalls'
import { fixturePng } from './png'

/**
 * W95 hand-made top-down box wall set, its shade and door frames for all four walls (export-bundle-spec.md 「위에서 본
 * 상자 벽 세트」) for gw and Godot tests before aixel makes one. Files are keyed by their place in a game
 * (`assets/<name>/...`). Plain colour blocks only: a pale rim, one colour per wall face (top darkest, then left, right,
 * bottom), a dark foot line, and as many yellow pips as the variant's number plus one.
 */
export const BOX_WALL_SET = 'box_stone'
export const BOX_DOOR_SET = 'box_door'
export const BOX_WALL_TILE = 32
export const BOX_WALL_VARIANTS = 4
export const BOX_DOOR_STATES = ['closed', 'open', 'locked'] as const
export type BoxDoorState = typeof BOX_DOOR_STATES[number]
export const boxDoorName = (side: ExitSide, state: BoxDoorState) => `${BOX_DOOR_SET}_${side.replace('-', '_')}_${state}`

type Rgb = readonly [number, number, number]
type Face = 'top' | 'bottom' | 'left' | 'right'
const RIM: Rgb = [214, 204, 180], FOOT: Rgb = [26, 20, 36], PIP: Rgb = [240, 200, 60], DOOR: Rgb = [140, 90, 50]
/** The face of each wall, lit from the upper left: the top wall's face is darkest, the bottom wall's brightest. */
export const BOX_FACE_COLOURS: Readonly<Record<Face, Rgb>> = { top: [62, 54, 78], left: [88, 78, 108], right: [120, 108, 142], bottom: [152, 140, 172] }
/** Every colour the wall and door pictures paint, for tests that check no pixel is mixed. */
export const BOX_WALL_COLOURS: readonly Rgb[] = [RIM, FOOT, PIP, DOOR, ...Object.values(BOX_FACE_COLOURS)]
const SHADE_ALPHA = { top: [96, 64, 32], left: [72, 48, 24] } as const

const rimWidth = (size: number) => Math.max(1, Math.floor(size * 5 / 32))
const footWidth = (size: number) => Math.max(1, Math.floor(size * 3 / 32))

/**
 * Which wall face a pixel of a piece shows and how far it is from the wall's top edge (`depth` 0 is the rim, `size − 1`
 * touches the floor). A straight piece is one face. A corner joins the faces of its two walls along a diagonal: an outer
 * corner has both rims on its outside edges, an inner corner both feet on its floor edges.
 */
export function boxWallFace(role: string, x: number, y: number, size: number): { face: Face; depth: number } {
  const [kind, across, along] = role.split('-') as [string, Face | undefined, Face | undefined]
  const depth = (face: Face) => face === 'top' ? y : face === 'bottom' ? size - 1 - y : face === 'left' ? x : size - 1 - x
  if (!across || !along) return { face: kind as Face, depth: depth(kind as Face) }
  const first = kind === 'outer' ? depth(across) <= depth(along) : depth(across) >= depth(along)
  return first ? { face: across, depth: depth(across) } : { face: along, depth: depth(along) }
}

type Pixels = Buffer
const put = (data: Pixels, width: number, x: number, y: number, rgba: readonly number[]) => data.set(rgba, (y * width + x) * 4)

function paintPiece(data: Pixels, width: number, left: number, top: number, size: number, role: string, variant: number | null) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const { face, depth } = boxWallFace(role, x, y, size)
      const rgb = depth < rimWidth(size) ? RIM : depth >= size - footWidth(size) ? FOOT : BOX_FACE_COLOURS[face]
      put(data, width, left + x, top + y, [...rgb, 255])
    }
  }
  if (variant === null) return
  const pip = Math.max(1, Math.floor(size / 16)), middle = Math.floor(size / 2)
  for (let i = 0; i <= variant; i++) {
    for (let y = 0; y < pip; y++) for (let x = 0; x < pip; x++) put(data, width, left + middle - 4 * pip + i * 2 * pip + x, top + middle + y, [...PIP, 255])
  }
}

function shadeAlpha(steps: readonly number[], distance: number, size: number) {
  const depth = Math.floor(size * 3 / 8)
  return distance < depth ? steps[Math.min(steps.length - 1, Math.floor(distance * steps.length / depth))] : 0
}

/** `box_stone`: `walls.png` with twelve columns and one row per variant, `shade.png` with the four shade pieces. */
export function boxWallSetFiles(size = BOX_WALL_TILE, variants = BOX_WALL_VARIANTS): Record<string, Buffer> {
  const pieces = BOX_WALL_ROLES.map((role, index) => ({ index, role, atlas: [index, 0] }))
  const shade = BOX_SHADE_ROLES.map((role, index) => ({ index, role, atlas: [index, 0] }))
  const json = {
    ...rules.format, tileSize: size, file: 'walls.png', columns: pieces.length,
    variants: { count: variants, pick: rules.variants.pick }, pieces, shade: { file: 'shade.png', pieces: shade }
  }
  const width = pieces.length * size
  const walls = fixturePng(width, variants * size, (data) => {
    for (let variant = 0; variant < variants; variant++) pieces.forEach(({ role }, i) => paintPiece(data, width, i * size, variant * size, size, role, variant))
  })
  const shadeWidth = shade.length * size
  const shades = fixturePng(shadeWidth, size, (data) => shade.forEach(({ role }, i) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const top = shadeAlpha(SHADE_ALPHA.top, y, size), left = shadeAlpha(SHADE_ALPHA.left, x, size)
        const alpha = role === 'top' ? top : role === 'left' ? left : role === 'both' ? Math.max(top, left) : Math.min(top, left)
        put(data, shadeWidth, i * size + x, y, [0, 0, 0, alpha])
      }
    }
  }))
  const dir = `assets/${BOX_WALL_SET}`
  return { [`${dir}/wall.json`]: Buffer.from(JSON.stringify(json, null, 2) + '\n'), [`${dir}/walls.png`]: walls, [`${dir}/shade.png`]: shades }
}

const DOOR_WALL: Record<ExitSide, Face> = { up: 'top', down: 'bottom', side: 'left', 'side-right': 'right' }

/**
 * One door frame prop per wall and state, twelve in all: the wall's straight piece with a door in it. Open cuts the door
 * out so the floor shows; locked adds a dark lock. Each is one cell, anchored at the cell's bottom centre (exit
 * `framePosition: "cell"`) and drawn on the floor layer (`exitLayer`).
 */
export function boxDoorFiles(size = BOX_WALL_TILE): Record<string, Buffer> {
  const files: Record<string, Buffer> = {}
  const quarter = Math.floor(size / 4), middle = Math.floor(size / 2)
  for (const side of EXIT_SIDES) {
    for (const state of BOX_DOOR_STATES) {
      const name = boxDoorName(side, state)
      files[`assets/${name}/${name}.png`] = fixturePng(size, size, (data) => {
        paintPiece(data, size, 0, 0, size, DOOR_WALL[side], null)
        for (let y = quarter; y < size - quarter; y++) for (let x = quarter; x < size - quarter; x++) put(data, size, x, y, state === 'open' ? [0, 0, 0, 0] : [...DOOR, 255])
        if (state !== 'locked') return
        for (let y = middle - 3; y < middle + 3; y++) for (let x = middle - 3; x < middle + 3; x++) put(data, size, x, y, [...FOOT, 255])
      })
      const prop = {
        footprint: [1, 1], tileSize: size, anchor: [middle, size], collision: { x: 0, y: 0, width: size, height: size },
        exitFrame: true, exitSide: side, exitState: state, exitSet: BOX_DOOR_SET, exitLayer: 'floor'
      }
      files[`assets/${name}/prop.json`] = Buffer.from(JSON.stringify(prop, null, 2) + '\n')
    }
  }
  return files
}

export const boxWallFixture = (size = BOX_WALL_TILE) => ({ ...boxWallSetFiles(size), ...boxDoorFiles(size) })

/** Writes the fixture into a game (or temporary Godot project) folder. */
export function writeBoxWallFixture(game: string, size = BOX_WALL_TILE) {
  for (const [path, bytes] of Object.entries(boxWallFixture(size))) {
    mkdirSync(dirname(join(game, path)), { recursive: true })
    writeFileSync(join(game, path), bytes)
  }
}

/** A room with all twelve pieces, and a rectangle with a door in each wall: the two sample rooms aixel checks. */
export const BOX_CROSS_ROOM = ['  ####  ', '  #..#  ', '###..###', '#......#', '###..###', '  #..#  ', '  ####  ']
export const BOX_DOOR_ROOM = ['###D###', '#.....#', 'D.....D', '#.....#', '###D###']

/**
 * The wall fields of a `map.json` for a room drawn in text, as the contract functions fill them: `#` is a `box_stone`
 * wall, `D` an exit with the `box_door` frames of its wall, `d` an exit without a frame, anything else open. `tile` is
 * the cell size of the set it is used with (`boxWallFixture(tile)`).
 */
export function boxRoomFixture(rows: readonly string[], tile = BOX_WALL_TILE) {
  const at = (x: number, y: number) => rows[y]?.[x] ?? ' '
  const size: [number, number] = [Math.max(...rows.map((row) => row.length)), rows.length]
  const grid: TopWallGrid = {
    size,
    wall: (x, y) => at(x, y) === '#' ? BOX_WALL_SET : null,
    exit: (x, y) => at(x, y) === 'D' ? 'framed' : at(x, y) === 'd' ? 'open' : null
  }
  const { pieces, shades } = topWallPieces(grid, { [BOX_WALL_SET]: { shape: 'box', shade: true } })
  const room = topWallRoom(grid)
  const cells = rows.flatMap((row, y) => [...row].flatMap((char, x) => 'Dd'.includes(char) ? [[x, y] as [number, number]] : []))
  const exits = cells.map(([x, y], index) => {
    const side = grid.exit(x, y) === 'framed' ? exitWallSides('top-down', room.exitCell(x, y))[0]?.side : undefined
    return {
      id: `exit-${index + 1}`, cell: [x, y],
      ...(side ? { frame: boxDoorName(side, 'closed'), openFrame: boxDoorName(side, 'open'), lockedFrame: boxDoorName(side, 'locked'), framePosition: 'cell' } : {})
    }
  })
  return {
    grid, size, tileSize: tile, wallSets: [{ name: BOX_WALL_SET, height: tile, lowHeight: tile }],
    walls: rows.map((_, y) => Array.from({ length: size[0] }, (_, x) => grid.wall(x, y))), wallPieces: pieces, wallShades: shades, exits
  }
}
