import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import rules from '../../src/shared/maker/boxWallRules.json'
import topRules from '../../src/shared/maker/topWallRules.json'
import quarterRules from '../../src/shared/maker/wallRules.json'
import {
  BOX_CROSS_ROOM, BOX_DOOR_ROOM, BOX_DOOR_SET, BOX_FACE_COLOURS, BOX_WALL_COLOURS, BOX_WALL_SET, BOX_WALL_VARIANTS, boxDoorName, boxRoomFixture,
  boxWallFace, boxWallFixture
} from '../fixtures/box-wall'
import { TOP_WALL_SET, topWallFixture } from '../fixtures/top-wall'
import { BOX_SHADE_ROLES, BOX_WALL_ROLES, boxShadeChoice, boxWallChoice, boxWallVariant } from '../../src/shared/maker/boxWalls'
import {
  EXIT_SIDES, exitWallSide, exitWallSides, readExitLayer, TOP_WALL_REQUIRED, TOP_WALL_ROLES, topWallPieces, topWallRole, topWallRoom, wallAddonNeeds,
  type TopWallGrid, type TopWallSet
} from '../../src/shared/maker/topWalls'
import { readExitFrameFields } from '../../src/shared/maker/prop'
import { boxWallPictureSizes, isTopWallJson, readBoxWallOutput, readTopWallOutput, wallFormat, wallOutputSizes } from '../../src/shared/maker/wall'

/**
 * `#` box wall with a shade, `n` box wall of a set without a shade, `f` 「앞면만」 wall (W93), `D` exit with a door frame,
 * `d` exit without one. Every other character is an open cell.
 */
const SETS: Record<string, TopWallSet> = {
  box: { shape: 'box', shade: true }, plain: { shape: 'box', shade: false },
  front: { present: new Set(Array.from({ length: TOP_WALL_REQUIRED }, (_, index) => index)), fallback: 0 }
}
function grid(rows: string[]): TopWallGrid {
  const at = (x: number, y: number) => rows[y]?.[x] ?? ' '
  const names: Record<string, string> = { '#': 'box', n: 'plain', f: 'front' }
  return {
    size: [Math.max(...rows.map((row) => row.length)), rows.length],
    wall: (x, y) => names[at(x, y)] ?? null,
    exit: (x, y) => at(x, y) === 'D' ? 'framed' : at(x, y) === 'd' ? 'open' : null
  }
}
function room(rows: string[]) {
  const result = topWallPieces(grid(rows), SETS)
  const roles = result.pieces.map((row) => row.map((index) => index < 0 ? null : TOP_WALL_ROLES[index]))
  return { ...result, roles, role: (x: number, y: number) => roles[y][x] }
}
const shadeAt = (rows: string[]) => {
  const { shades } = room(rows)
  return (x: number, y: number) => {
    const found = shades.find(({ at }) => at[0] === x && at[1] === y)
    return found ? BOX_SHADE_ROLES[found.piece] : null
  }
}

/** Every floor mask 0–255: the piece's index as one hex digit (`-` hidden), and whether it fits. aixel's test holds the same text. */
const GOLDEN_ROLES =
  '-1612a2a41212a2a000082820000828251512a2a01812a2a00008282000082823b3b21213b3b212193930000939300003b3b21213b3b21219393000093930000' +
  '71112a2a41a12a2a000082820000828231b12a2a91012a2a00008282000082823b3b21213b3b212193930000939300003b3b21213b3b21219393000093930000'
const GOLDEN_FIT =
  '11111111101011111000101010001010100000001000000010001010100010101101000000000000100000001000000011010000000000001000000010000000' +
  '11110101000001010000000000000000100000000000000000000000000000001101000000000000100000001000000011010000000000001000000010000000'

describe('boxWallRules.json', () => {
  it('is the file aixel reads, byte for byte (aixel test_w95_box_wall.py pins the same hash)', () => {
    const bytes = readFileSync(join(__dirname, '../../src/shared/maker/boxWallRules.json'))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('e5998876e2e00223e7d1da82f38b9fac9a725a8459ea72387dcd8efc0a69f52c')
  })

  it('names the first twelve top-down roles in the same order and the version 3 box format', () => {
    expect(rules.roles).toEqual(topRules.pieces.slice(0, topRules.required))
    expect(BOX_WALL_ROLES).toEqual(TOP_WALL_ROLES.slice(0, 12))
    expect(rules.format).toEqual({ version: 3, view: 'top-down', shape: 'box' })
    expect(rules.shade.roles).toEqual(['top', 'left', 'both', 'point'])
  })
})

const N = 1, NE = 2, E = 4, SE = 8, S = 16, SW = 32, W = 64, NW = 128

describe('boxWallChoice', () => {

  it('answers every one of the 256 floor masks, hiding only the cell that touches no floor', () => {
    const digits = '0123456789ab'
    const choices = Array.from({ length: 256 }, (_, mask) => boxWallChoice(mask))
    for (const [mask, { role }] of choices.entries()) expect(role === null, `mask ${mask}`).toBe(mask === 0)
    expect(choices.map(({ role }) => role === null ? '-' : digits[BOX_WALL_ROLES.indexOf(role)]).join('')).toBe(GOLDEN_ROLES)
    expect(choices.map(({ fit }) => fit ? '1' : '0').join('')).toBe(GOLDEN_FIT)
  })

  it('shows the face of the wall whose floor is on one side, whatever the diagonals are', () => {
    expect(boxWallChoice(S)).toEqual({ role: 'top', fit: true })
    expect(boxWallChoice(N | NE | NW)).toEqual({ role: 'bottom', fit: true })
    expect(boxWallChoice(E | SE)).toEqual({ role: 'left', fit: true })
    expect(boxWallChoice(W)).toEqual({ role: 'right', fit: true })
  })

  it('joins two faces in an inner corner where two neighbouring sides are floor, and an outer one on a lone diagonal', () => {
    expect(boxWallChoice(S | E | SE)).toEqual({ role: 'inner-top-left', fit: true })
    expect(boxWallChoice(S | W)).toEqual({ role: 'inner-top-right', fit: true })
    expect(boxWallChoice(N | E)).toEqual({ role: 'inner-bottom-left', fit: true })
    expect(boxWallChoice(N | W)).toEqual({ role: 'inner-bottom-right', fit: true })
    expect([SE, SW, NE, NW].map((mask) => boxWallChoice(mask).role))
      .toEqual(['outer-top-left', 'outer-top-right', 'outer-bottom-left', 'outer-bottom-right'])
  })

  it('keeps a wall straight where another wall joins it, and marks what no piece fits', () => {
    expect(boxWallChoice(SE | SW)).toEqual({ role: 'top', fit: true })
    expect(boxWallChoice(NE | SE)).toEqual({ role: 'left', fit: true })
    expect(boxWallChoice(N | S)).toEqual({ role: 'top', fit: false })
    expect(boxWallChoice(E | W)).toEqual({ role: 'left', fit: false })
    expect(boxWallChoice(E | S | W)).toEqual({ role: 'top', fit: false })
    expect(boxWallChoice(N | E | S)).toEqual({ role: 'left', fit: false })
    expect(boxWallChoice(N | E | S | W)).toEqual({ role: 'top', fit: false })
    expect(boxWallChoice(SE | NW)).toEqual({ role: 'outer-top-left', fit: false })
    expect(boxWallChoice(SW | NE)).toEqual({ role: 'outer-top-right', fit: false })
    expect(boxWallChoice(SE | SW | NE)).toEqual({ role: 'inner-top-left', fit: false })
    expect(boxWallChoice(SE | SW | NE | NW)).toEqual({ role: 'top', fit: false })
  })
})

describe('box wall pieces of a room', () => {
  const closed = [
    ['#####', '#...#', '#...#', '#####'],
    ['####    ', '#..#    ', '#..#####', '#......#', '########'],
    BOX_CROSS_ROOM,
    ['         ', ' ####### ', ' #.....# ', ' #.....# ', ' ####### ', '         ']
  ]

  it.each(closed)('draws a closed room without a partition with the pieces the 「앞면만」 rule names (%#)', (...rows) => {
    const { roles, unfit, unclosed } = room(rows)
    const walls = topWallRoom(grid(rows))
    rows.forEach((row, y) => [...row].forEach((char, x) => {
      if (char === '#') expect(roles[y][x], `${x},${y}`).toBe(topWallRole(walls.cell(x, y)).role)
    }))
    expect([unfit, unclosed]).toEqual([[], []])
  })

  it('has all twelve pieces in the cross room', () => {
    expect(new Set(room(BOX_CROSS_ROOM).roles.flat().filter(Boolean))).toEqual(new Set(BOX_WALL_ROLES))
  })

  it('keeps the walls beside an exit straight, with a door frame or without (review 1)', () => {
    for (const door of 'Dd') {
      const { role, unfit } = room([`##${door}##`, '#...#', `${door}...${door}`, '#...#', `##${door}##`])
      expect([role(1, 0), role(3, 0), role(1, 4), role(3, 4)]).toEqual(['top', 'top', 'bottom', 'bottom'])
      expect([role(0, 1), role(0, 3), role(4, 1), role(4, 3)]).toEqual(['left', 'left', 'right', 'right'])
      expect(unfit).toEqual([])
    }
  })

  it('hides the outer row of a wall two cells thick and gives each room its own face of a shared wall', () => {
    const { pieces, role, unfit } = room([
      '##########',
      '##########',
      '##...##..#',
      '##...##..#',
      '##########'
    ])
    expect(pieces[0]).toEqual(Array(10).fill(-1))
    expect([pieces[2][0], pieces[1][0]]).toEqual([-1, -1])
    expect([role(1, 1), role(2, 1), role(5, 1), role(6, 1), role(7, 1), role(9, 1)])
      .toEqual(['outer-top-left', 'top', 'outer-top-right', 'outer-top-left', 'top', 'outer-top-right'])
    expect([role(1, 2), role(5, 2), role(6, 2), role(9, 2)]).toEqual(['left', 'right', 'left', 'right'])
    expect(unfit).toEqual([])
  })

  it('still draws a one-cell partition, a pillar and a four-room junction, and lists them as cells no piece fits', () => {
    const partition = room(['#######', '#..#..#', '#..#..#', '#######'])
    expect([partition.role(3, 0), partition.role(3, 1), partition.role(3, 3)]).toEqual(['top', 'left', 'bottom'])
    expect(partition.unfit).toEqual([[3, 1], [3, 2]])
    const pillar = room(['#####', '#...#', '#.#.#', '#...#', '#####'])
    expect([pillar.role(2, 2), pillar.unfit]).toEqual(['top', [[2, 2]]])
    const junction = room(['#####', '#.#.#', '#####', '#.#.#', '#####'])
    expect(junction.role(2, 2)).toBe('top')
    expect(junction.unfit).toEqual([[2, 1], [1, 2], [2, 2], [3, 2], [2, 3]])
    const diagonal = room(['#####', '#.###', '#####', '###.#', '#####'])
    expect([diagonal.role(2, 2), diagonal.unfit]).toEqual(['outer-top-left', [[2, 2]]])
  })

  it('draws walls that close no room yet with every open cell as floor, and lists them apart (review 2)', () => {
    const line = room(['.....', '.###.', '.....'])
    expect(line.roles[1]).toEqual([null, 'right', 'top', 'left', null])
    expect([line.unfit, line.unclosed]).toEqual([[], [[1, 1], [2, 1], [3, 1]]])
    const corner = room(['......', '.####.', '.#....', '.#....'])
    expect(corner.pieces.flat().filter((piece) => piece >= 0)).toHaveLength(6)
    expect([corner.unfit, corner.unclosed.length]).toEqual([[], 6])
    expect(room(['...', '.#.', '...']).roles[1][1]).toBe('top')
  })

  it('draws a wall painted on from a closed room and lists it as unclosed, cell by cell (contract review 2)', () => {
    const { roles, pieces, unfit, unclosed } = room(['...........', '.####......', '.#..#####..', '.#..#......', '.####......', '...........'])
    expect(roles[2].slice(4, 9)).toEqual(['right', 'top', 'top', 'top', 'left'])
    expect(unclosed).toEqual([[5, 2], [6, 2], [7, 2], [8, 2]])
    expect(unfit).toEqual([])
    expect(pieces.flat().filter((piece) => piece >= 0)).toHaveLength(16)
    const thick = room(['.......', '.#####.', '.#####.', '.##.##.', '.#####.', '.#####.', '.......'])
    expect([thick.role(2, 2), thick.role(3, 2), thick.role(1, 1), thick.role(3, 1)]).toEqual(['outer-top-left', 'top', 'inner-bottom-right', 'bottom'])
    expect(thick.unclosed).toHaveLength(16)
    expect(thick.unfit).toEqual([])
  })

  it('marks the shared corner of two rooms that touch corner to corner as a cell no piece fits (contract review 1)', () => {
    const { role, unfit } = room(['########', '#..#####', '#..#####', '########', '###..###', '###..###', '########'])
    expect([role(3, 3), role(2, 3)]).toEqual(['top', 'bottom'])
    expect(unfit).toEqual([[2, 3], [3, 3]])
    expect(boxWallChoice(S | SE | NW)).toEqual({ role: 'top', fit: false })
    expect(boxWallChoice(S | NE)).toEqual({ role: 'top', fit: false })
    expect(boxWallChoice(S | E | NW)).toEqual({ role: 'inner-top-left', fit: false })
    expect(boxWallChoice(S | SE | SW)).toEqual({ role: 'top', fit: true })
    expect(boxWallChoice(S | E | SE | NE | SW)).toEqual({ role: 'inner-top-left', fit: true })
  })

  it('follows each cell\'s own set in a room that mixes both shapes', () => {
    const { role, substituted, unfit } = room(['fffff', '#...#', '#...#', '#####'])
    expect([role(0, 0), role(2, 0), role(4, 0)]).toEqual(['top', 'top', 'top'])
    expect([role(0, 1), role(4, 2), role(0, 3), role(2, 3)]).toEqual(['left', 'right', 'outer-bottom-left', 'bottom'])
    expect([substituted, unfit]).toEqual([0, []])
  })
})

describe('boxWallVariant', () => {
  it('gives side-by-side cells consecutive variants', () => {
    expect([0, 1, 2, 3, 4, 5].map((x) => boxWallVariant(x, 0, 4))).toEqual([0, 1, 2, 3, 0, 1])
    expect([0, 1, 2, 3].map((y) => boxWallVariant(6, y, 4))).toEqual([2, 3, 0, 1])
    expect(boxWallVariant(7, 9, 1)).toBe(0)
    expect(boxWallVariant(2, 5, 3)).toBe(1)
  })
})

describe('wall shades', () => {
  it('casts from the walls above and to the left only, merging the two in the corner cell', () => {
    const shade = shadeAt(['#####', '#...#', '#...#', '#####'])
    expect([shade(1, 1), shade(2, 1), shade(3, 1)]).toEqual(['both', 'top', 'top'])
    expect([shade(1, 2), shade(2, 2), shade(3, 2)]).toEqual(['left', null, null])
    expect(room(['#####', '#...#', '#...#', '#####']).shades[0]).toEqual({ at: [1, 1], set: 'box', piece: 2 })
  })

  it('stops at a door, leaving only the end of the wall beside it, and never covers an exit or the outside', () => {
    const rows = [' ##D## ', ' #...# ', ' D...# ', ' #...# ', ' ##### ', '       ']
    const shade = shadeAt(rows)
    expect([shade(2, 1), shade(3, 1), shade(4, 1)]).toEqual(['both', 'point', 'top'])
    expect([shade(2, 2), shade(2, 3)]).toEqual(['point', 'left'])
    expect([shade(3, 0), shade(1, 2), shade(2, 5), shade(6, 1)]).toEqual([null, null, null, null])
  })

  it('puts a point where a wall corner juts into the room', () => {
    const shade = shadeAt(['#######', '###...#', '###...#', '#.....#', '#######'])
    expect([shade(3, 1), shade(3, 2), shade(1, 3), shade(2, 3), shade(3, 3), shade(4, 3)]).toEqual(['both', 'left', 'both', 'top', 'point', null])
  })

  it('draws the shade of the casting cell\'s set and none from a set without one or from a 「앞면만」 wall', () => {
    expect(room(['nnnnn', '#...n', '#...n', '#####']).shades).toEqual([
      { at: [1, 1], set: 'box', piece: 1 }, { at: [1, 2], set: 'box', piece: 1 }
    ])
    expect(room(['fffff', 'f...f', 'fffff']).shades).toEqual([])
  })

  it('casts only onto enclosed floor, even beside an open wall or the outside of a double wall', () => {
    expect(room(['....', '.##.', '....']).shades).toEqual([])
    expect(room(['       ', ' ##### ', ' ##.## ', ' ##### ', '       ']).shades)
      .toEqual([{ at: [3, 2], set: 'box', piece: 2 }])
  })

  it('names a shade for every caster mask', () => {
    expect(boxShadeChoice(0)).toBeNull()
    expect(boxShadeChoice(1 | 128)).toEqual({ index: 0, from: 1 })
    expect(boxShadeChoice(64)).toEqual({ index: 1, from: 64 })
    expect(boxShadeChoice(1 | 64 | 128)).toEqual({ index: 2, from: 1 })
    expect(boxShadeChoice(128)).toEqual({ index: 3, from: 128 })
  })
})

describe('wall.json formats', () => {
  const files = boxWallFixture()
  const box = () => JSON.parse(files[`assets/${BOX_WALL_SET}/wall.json`].toString())
  const front = JSON.parse(topWallFixture()[`assets/${TOP_WALL_SET}/wall.json`].toString())
  const quarter = { version: 1, view: 'quarter', tileSize: 32 }

  it('tells the three sets apart by version, view and shape together', () => {
    expect([wallFormat(quarter), wallFormat(front), wallFormat(box())]).toEqual(['quarter', 'top-front', 'top-box'])
    expect(wallFormat({ ...box(), version: 2 })).toBeNull()
    expect(wallFormat({ ...front, shape: 'box' })).toBeNull()
    expect(wallFormat({ ...box(), shape: 'front' })).toBeNull()
    expect(wallFormat({ version: 3, view: 'quarter', shape: 'room' })).toBeNull()
    expect(wallFormat({ ...box(), shape: undefined })).toBeNull()
  })

  it('is refused by the readers made before it, never read as a 「앞면만」 or quarter set', () => {
    expect(isTopWallJson(box())).toBe(false)
    expect(readTopWallOutput(box())).toBeNull()
    expect(wallOutputSizes(box(), { view: 'quarter', tileSize: 32, height: 2, layout: 6 })).toBeNull()
    expect(readBoxWallOutput(front)).toBeNull()
  })

  it('refuses a shape on a version 1 or 2 set in the old readers too (contract review 6)', () => {
    expect(readTopWallOutput(front)).not.toBeNull()
    expect(readTopWallOutput({ ...front, shape: 'box' })).toBeNull()
    expect(readTopWallOutput({ ...front, shape: 'front' })).toBeNull()
    const settings = { view: 'quarter' as const, tileSize: 16, height: 2, layout: 6 as const }
    const wall = {
      version: 1, view: 'quarter', tileSize: 16, tileWidth: 16, tileHeight: 8, columns: 6, fallback: quarterRules.fallback,
      high: { file: 'walls.png', height: 32 }, low: { file: 'walls-low.png', height: 8 },
      pieces: quarterRules.pieces.slice(0, 6).map(([role, mask], index) => ({ index, role, mask, atlas: [index, 0] }))
    }
    expect(wallOutputSizes(wall, settings)).not.toBeNull()
    expect(wallOutputSizes({ ...wall, shape: 'box' }, settings)).toBeNull()
  })

  it('reads the box set with its variants and shade, and the picture sizes they need', () => {
    const output = readBoxWallOutput(box())
    expect(output).toMatchObject({ tileSize: 32, columns: 12, variants: BOX_WALL_VARIANTS })
    expect(output?.pieces.map(({ index, atlas }) => [index, ...atlas])).toEqual(BOX_WALL_ROLES.map((_, index) => [index, index, 0]))
    expect(output?.shade).toHaveLength(4)
    expect(output && boxWallPictureSizes(output)).toEqual({ walls: { width: 384, height: 128 }, shade: { width: 128, height: 32 } })
    const { shade: _shade, ...bare } = box()
    const plain = readBoxWallOutput(bare)
    expect(plain?.shade).toBeNull()
    expect(plain && boxWallPictureSizes(plain).shade).toBeNull()
  })

  it('refuses a mirrored or missing piece, an unknown variant rule and a broken shade', () => {
    const change = (edit: (json: ReturnType<typeof box>) => void) => {
      const json = box()
      edit(json)
      return readBoxWallOutput(json)
    }
    expect(change((json) => { json.pieces[3].flipX = true })).toBeNull()
    expect(change((json) => { json.pieces[3].flipX = false })).toBeNull()
    expect(change((json) => { json.pieces.pop() })).toBeNull()
    expect(change((json) => { json.pieces[5].atlas = [4, 0] })).toBeNull()
    expect(change((json) => { [json.pieces[2].atlas, json.pieces[3].atlas] = [json.pieces[3].atlas, json.pieces[2].atlas] })).toBeNull()
    expect(change((json) => { [json.shade.pieces[0].atlas, json.shade.pieces[3].atlas] = [json.shade.pieces[3].atlas, json.shade.pieces[0].atlas] })).toBeNull()
    expect(change((json) => { json.shade.pieces[1].atlas = [1, 1] })).toBeNull()
    for (const columns of [13, 11, 1e308, 12.5, '12', -12]) expect(change((json) => { json.columns = columns })).toBeNull()
    expect(change((json) => { json.variants.count = 2.5 })).toBeNull()
    expect(change((json) => { json.tileSize = 1e308 })).toBeNull()
    expect(change((json) => { json.pieces[5].role = 'tee-up' })).toBeNull()
    expect(change((json) => { json.variants.count = 0 })).toBeNull()
    expect(change((json) => { json.variants.count = rules.variants.max + 1 })).toBeNull()
    expect(change((json) => { json.variants.pick = 'random' })).toBeNull()
    expect(change((json) => { json.variants = 4 })).toBeNull()
    expect(change((json) => { json.shade.pieces.pop() })).toBeNull()
    expect(change((json) => { json.shade.file = 'walls.png' })).toBeNull()
    expect(change((json) => { json.tileSize = 4 })).toBeNull()
    expect(change((json) => { json.variants.count = 1 })).not.toBeNull()
  })
})

describe('door frames for four walls', () => {
  const { exitCell: cell } = topWallRoom(grid([' ##D## ', '#.....#', 'D.....D', '#.....#', '##D####']))

  it('asks for the right wall\'s own picture first and the mirrored left one last, as before W95', () => {
    expect(exitWallSides('top-down', cell(6, 2))).toEqual([{ side: 'side-right', flip: false }, { side: 'side', flip: true }])
    expect(exitWallSide('top-down', cell(6, 2))).toEqual({ side: 'side', flip: true })
    expect(exitWallSides('top-down', cell(0, 2))).toEqual([{ side: 'side', flip: false }])
    expect(exitWallSides('top-down', cell(3, 0))).toEqual([{ side: 'up', flip: false }])
    expect(exitWallSides('top-down', cell(2, 4))).toEqual([{ side: 'down', flip: false }])
  })

  it('leaves quarter rooms and unclear walls as they were', () => {
    expect(exitWallSides('quarter', cell(6, 2))).toEqual([{ side: 'down', flip: true }])
    expect(exitWallSides('side', cell(3, 0))).toEqual([])
    const corner = topWallRoom(grid(['D###', '#..#', '####'])).exitCell
    expect(exitWallSides('top-down', corner(0, 0))).toEqual([])
    expect(exitWallSide('top-down', corner(0, 0))).toBeNull()
  })

  it('accepts side-right and the floor layer only on a door frame prop', () => {
    expect(EXIT_SIDES).toEqual(['up', 'down', 'side', 'side-right'])
    const prop = { exitFrame: true, exitSide: 'side-right', exitState: 'closed', exitSet: 'box_door', exitLayer: 'floor' }
    expect(readExitFrameFields(prop)).toEqual({ exitSide: 'side-right', exitState: 'closed', exitSet: 'box_door' })
    expect(readExitFrameFields({ ...prop, exitSide: 'side-left' })).toBeNull()
    expect(readExitLayer(prop)).toBe('floor')
    expect(readExitLayer({ exitFrame: true })).toBeUndefined()
    expect(readExitLayer({ exitLayer: 'floor' })).toBeNull()
    expect(readExitLayer({ exitFrame: true, exitLayer: 'front' })).toBeNull()
  })
})

describe('wallAddonNeeds', () => {
  const none = new Set<string>(), boxSets = new Set(['box'])
  const map = (walls: (string | null)[][], more: object = {}) => ({ view: 'top-down' as const, walls, exits: [], ...more })

  it('asks a W93 room for the top wall marker only, so the addon it has keeps opening it', () => {
    expect(wallAddonNeeds(map([['front', null]]), boxSets, none)).toEqual({ TOP_WALL_API: 1, BOX_WALL_API: 0 })
    expect(wallAddonNeeds({ view: 'quarter', walls: [['stone:low']], exits: [{ frameFlip: true }] }, none, none)).toEqual({ TOP_WALL_API: 1, BOX_WALL_API: 0 })
    expect(wallAddonNeeds({ view: 'quarter', walls: [['stone']], exits: [{}] }, boxSets, none)).toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 0 })
  })

  it('asks for the box wall marker by what the room uses: a box wall cell, a shade, or a frame on the floor layer', () => {
    expect(wallAddonNeeds(map([['box', null]]), boxSets, none)).toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 1 })
    expect(wallAddonNeeds(map([['box', 'front']]), boxSets, none)).toEqual({ TOP_WALL_API: 1, BOX_WALL_API: 1 })
    expect(wallAddonNeeds(map([[null]], { wallShades: [{ at: [0, 0], set: 'box', piece: 0 }] }), boxSets, none)).toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 1 })
    expect(wallAddonNeeds(map([[null]], { exits: [{ frame: 'flat_door' }] }), none, new Set(['flat_door']))).toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 1 })
    // Open and locked pictures follow the closed frame's layer: a standing closed frame keeps the old addon (review 5).
    expect(wallAddonNeeds(map([[null]], { exits: [{ frame: 'door', openFrame: 'flat_door', lockedFrame: 'flat_door' }] }), none, new Set(['flat_door'])))
      .toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 0 })
    expect(wallAddonNeeds(map([[null]], { exits: [{ frame: 'door' }] }), none, new Set(['flat_door']))).toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 0 })
  })
})

describe('hand-made box wall fixture', () => {
  const files = boxWallFixture()
  const picture = (path: string) => PNG.sync.read(files[path])
  const pixel = ({ data, width }: PNG, x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]

  it('has twelve pieces in four variants, each face lit by its wall and no pixel mixed', () => {
    const walls = picture(`assets/${BOX_WALL_SET}/walls.png`)
    expect([walls.width, walls.height]).toEqual([12 * 32, BOX_WALL_VARIANTS * 32])
    const known = new Set(BOX_WALL_COLOURS.map((rgb) => rgb.join()))
    for (let i = 0; i < walls.data.length; i += 4) {
      expect(walls.data[i + 3]).toBe(255)
      expect(known.has([walls.data[i], walls.data[i + 1], walls.data[i + 2]].join()), `pixel ${i / 4}`).toBe(true)
    }
    BOX_WALL_ROLES.forEach((role, column) => {
      for (const [x, y] of [[8, 20], [24, 12], [20, 8], [12, 24]]) {
        const { face, depth } = boxWallFace(role, x, y, 32)
        if (depth >= 5 && depth < 29) expect(pixel(walls, column * 32 + x, y), `${role} ${x},${y}`).toEqual([...BOX_FACE_COLOURS[face], 255])
      }
    })
    const tile = (column: number, variant: number) => PNG.sync.write(Object.assign(new PNG({ width: 32, height: 32 }), {
      data: Buffer.concat(Array.from({ length: 32 }, (_, y) => walls.data.subarray(((variant * 32 + y) * walls.width + column * 32) * 4, ((variant * 32 + y) * walls.width + column * 32 + 32) * 4)))
    }))
    expect(new Set([0, 1, 2, 3].map((variant) => tile(0, variant).toString('base64'))).size).toBe(4)
  })

  it('puts a corner\'s rims on its outside edges and an inner corner\'s feet on its floor edges', () => {
    expect(boxWallFace('outer-top-left', 20, 2, 32)).toEqual({ face: 'top', depth: 2 })
    expect(boxWallFace('outer-top-left', 2, 20, 32)).toEqual({ face: 'left', depth: 2 })
    expect(boxWallFace('inner-top-left', 2, 30, 32)).toEqual({ face: 'top', depth: 30 })
    expect(boxWallFace('inner-top-left', 30, 2, 32)).toEqual({ face: 'left', depth: 30 })
    expect(boxWallFace('inner-bottom-right', 20, 1, 32)).toEqual({ face: 'bottom', depth: 30 })
    expect(boxWallFace('outer-bottom-right', 30, 10, 32)).toEqual({ face: 'right', depth: 1 })
  })

  it('has a shade that is dark only near the casting wall and clear elsewhere', () => {
    const shade = picture(`assets/${BOX_WALL_SET}/shade.png`)
    expect([shade.width, shade.height]).toEqual([4 * 32, 32])
    const alpha = (role: string, x: number, y: number) => pixel(shade, BOX_SHADE_ROLES.indexOf(role) * 32 + x, y)[3]
    expect([alpha('top', 16, 0), alpha('top', 16, 11), alpha('top', 16, 12), alpha('top', 16, 31)]).toEqual([96, 32, 0, 0])
    expect([alpha('left', 0, 16), alpha('left', 12, 16)]).toEqual([72, 0])
    expect([alpha('both', 0, 0), alpha('both', 20, 2), alpha('both', 2, 20), alpha('both', 20, 20)]).toEqual([96, 96, 72, 0])
    expect([alpha('point', 0, 0), alpha('point', 20, 2), alpha('point', 2, 20)]).toEqual([72, 0, 0])
  })

  it('has a one-cell door frame for every wall and state of one set, drawn on the floor layer', () => {
    for (const side of EXIT_SIDES) {
      for (const state of ['closed', 'open', 'locked'] as const) {
        const name = boxDoorName(side, state)
        expect(name).toMatch(/^[a-z][a-z0-9_]{1,31}$/)
        const door = picture(`assets/${name}/${name}.png`)
        expect([door.width, door.height]).toEqual([32, 32])
        const prop = JSON.parse(files[`assets/${name}/prop.json`].toString())
        expect(prop).toMatchObject({ footprint: [1, 1], tileSize: 32, anchor: [16, 32], exitFrame: true, exitSide: side, exitState: state, exitSet: BOX_DOOR_SET })
        expect(readExitFrameFields(prop)).not.toBeNull()
        expect(readExitLayer(prop)).toBe('floor')
      }
    }
  })

  it.each([8, 31, 64])('paints whole pixels in the known colours at %ipx', (size) => {
    const sized = boxWallFixture(size)
    const known = new Set(BOX_WALL_COLOURS.map((rgb) => rgb.join()))
    expect(readBoxWallOutput(JSON.parse(sized[`assets/${BOX_WALL_SET}/wall.json`].toString()))?.tileSize).toBe(size)
    for (const [path, bytes] of Object.entries(sized)) {
      if (!path.endsWith('.png') || path.endsWith('shade.png')) continue
      const { data } = PNG.sync.read(bytes)
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue
        expect(known.has([data[i], data[i + 1], data[i + 2]].join()), `${path} pixel ${i / 4}`).toBe(true)
      }
    }
  })

  it('fills the wall fields of a map for the two sample rooms, framing each door by its wall', () => {
    const cross = boxRoomFixture(BOX_CROSS_ROOM)
    expect(new Set(cross.wallPieces.flat().filter((piece) => piece >= 0)).size).toBe(12)
    expect(cross.wallShades.length).toBeGreaterThan(0)
    const doors = boxRoomFixture(BOX_DOOR_ROOM)
    expect(doors.exits.map(({ cell, frame }) => [...cell, frame])).toEqual([
      [3, 0, 'box_door_up_closed'], [0, 2, 'box_door_side_closed'], [6, 2, 'box_door_side_right_closed'], [3, 4, 'box_door_down_closed']
    ])
    expect(doors.walls[0]).toEqual(['box_stone', 'box_stone', 'box_stone', null, 'box_stone', 'box_stone', 'box_stone'])
  })

  it('makes a room of the cell size of the set it goes with (contract review 8)', () => {
    for (const size of [16, 32, 48]) {
      const set = readBoxWallOutput(JSON.parse(boxWallFixture(size)[`assets/${BOX_WALL_SET}/wall.json`].toString()))
      const room = boxRoomFixture(BOX_DOOR_ROOM, size)
      expect([room.tileSize, room.wallSets]).toEqual([set?.tileSize, [{ name: BOX_WALL_SET, height: size, lowHeight: size }]])
    }
    expect(boxRoomFixture(BOX_DOOR_ROOM).tileSize).toBe(32)
  })
})
