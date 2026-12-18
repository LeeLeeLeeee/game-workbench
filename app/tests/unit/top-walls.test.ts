import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import rules from '../../src/shared/maker/topWallRules.json'
import { TOP_DOOR_SET, TOP_WALL_COLOURS, TOP_WALL_SET, topDoorName, topWallFixture } from '../fixtures/top-wall'
import {
  exitWallSide, TOP_WALL_RAISED, TOP_WALL_REQUIRED, TOP_WALL_ROLES, topWallPiece, topWallPieces, topWallRole, topWallRoom, type TopWallGrid
} from '../../src/shared/maker/topWalls'

/**
 * `#` wall of set A, `b` wall of set B, `D` exit with a door frame, `d` exit without one. Every other character is an
 * open cell: `.` and space look different only to the reader, since terrain is not an input.
 */
function grid(rows: string[]): TopWallGrid {
  const at = (x: number, y: number) => rows[y]?.[x] ?? ' '
  return {
    size: [Math.max(...rows.map((row) => row.length)), rows.length],
    wall: (x, y) => at(x, y) === '#' ? 'a' : at(x, y) === 'b' ? 'b' : null,
    exit: (x, y) => at(x, y) === 'D' ? 'framed' : at(x, y) === 'd' ? 'open' : null
  }
}

function room(rows: string[]) {
  const walls = topWallRoom(grid(rows))
  const roles = rows.map((row, y) => [...row].map((char, x) =>
    '#b'.includes(char) && !walls.hidden(x, y) ? topWallRole(walls.cell(x, y)).role : null))
  return { cell: walls.cell, exitCell: walls.exitCell, roles, walls }
}

const role = (rows: string[], x: number, y: number) => room(rows).roles[y][x]

describe('topWallRules.json', () => {
  it('lists the roles in TOP_WALL_ROLES order with twelve required and mirrors between known roles', () => {
    expect(rules.pieces).toEqual([...TOP_WALL_ROLES])
    expect(TOP_WALL_REQUIRED).toBe(12)
    for (const [mirror, source] of Object.entries(rules.mirrors)) {
      expect(TOP_WALL_ROLES).toContain(mirror)
      expect(TOP_WALL_ROLES).toContain(source)
    }
  })

  it('lets the walls that run east–west over floor draw above their cell, and no others', () => {
    expect(TOP_WALL_RAISED).toEqual(expect.arrayContaining(['top', 'outer-top-left', 'inner-top-right', 'tee-down', 'cross']))
    for (const low of ['bottom', 'left', 'right', 'outer-bottom-left', 'inner-bottom-right'] as const) expect(TOP_WALL_RAISED).not.toContain(low)
  })
})

describe('topWallRoom', () => {
  it('finds the inside from the walls, so open ground around the room is outside', () => {
    const rows = [
      '         ',
      ' ####### ',
      ' #.....# ',
      ' #.....# ',
      ' ####### ',
      '         '
    ]
    const { roles, walls } = room(rows)
    expect([walls.inside(3, 2), walls.inside(0, 0), walls.inside(4, 5)]).toEqual([true, false, false])
    expect([roles[1][1], roles[1][4], roles[4][4], roles[2][7], roles[4][7]]).toEqual(['outer-top-left', 'top', 'bottom', 'right', 'outer-bottom-right'])
  })

  it('draws only the ring of a two-cell wall that faces the room', () => {
    const rows = [
      '########',
      '########',
      '##....##',
      '##....##',
      '########',
      '########'
    ]
    const { roles, walls } = room(rows)
    expect([walls.hidden(0, 0), walls.hidden(3, 0), walls.hidden(0, 3), walls.hidden(1, 1)]).toEqual([true, true, true, false])
    expect([roles[1][1], roles[1][3], roles[1][6], roles[2][1], roles[3][6], roles[4][1], roles[4][3]])
      .toEqual(['outer-top-left', 'top', 'outer-top-right', 'left', 'right', 'outer-bottom-left', 'bottom'])
    const sets = { a: { present: new Set(Array.from({ length: TOP_WALL_REQUIRED }, (_, index) => index)), fallback: 0 } }
    const { pieces, substituted } = topWallPieces(grid(rows), sets)
    expect(pieces[0]).toEqual([-1, -1, -1, -1, -1, -1, -1, -1])
    expect(pieces[1]).toEqual([-1, 4, 0, 0, 0, 0, 5, -1])
    expect(substituted).toBe(0)
  })

  it('draws a wall line in the open as a partition until it closes a room', () => {
    expect(room(['.....', '.###.', '.....']).roles[1]).toEqual([null, 'top', 'top', 'top', null])
  })
})

describe('topWallRole', () => {
  it('gives a rectangle top, bottom, left, right walls and the four outer corners', () => {
    const { roles } = room([
      '#####',
      '#...#',
      '#...#',
      '#####'
    ])
    expect(roles).toEqual([
      ['outer-top-left', 'top', 'top', 'top', 'outer-top-right'],
      ['left', null, null, null, 'right'],
      ['left', null, null, null, 'right'],
      ['outer-bottom-left', 'bottom', 'bottom', 'bottom', 'outer-bottom-right']
    ])
  })

  it('names an L room\'s bend after the side the room is cut away', () => {
    const rows = [
      '####    ',
      '#..#    ',
      '#..#####',
      '#......#',
      '########'
    ]
    expect(role(rows, 3, 0)).toBe('outer-top-right')
    expect(role(rows, 3, 1)).toBe('right')
    expect(role(rows, 3, 2)).toBe('inner-top-right')
    expect(role(rows, 4, 2)).toBe('top')
    expect(role(rows, 7, 2)).toBe('outer-top-right')
    expect(role(rows, 7, 3)).toBe('right')
  })

  it('finds all four inner corners in a cross-shaped room', () => {
    const rows = [
      '  ####  ',
      '  #..#  ',
      '###..###',
      '#......#',
      '###..###',
      '  #..#  ',
      '  ####  '
    ]
    expect([role(rows, 2, 2), role(rows, 5, 2), role(rows, 2, 4), role(rows, 5, 4)])
      .toEqual(['inner-top-left', 'inner-top-right', 'inner-bottom-left', 'inner-bottom-right'])
    expect([role(rows, 2, 0), role(rows, 0, 2), role(rows, 7, 4), role(rows, 5, 6)])
      .toEqual(['outer-top-left', 'outer-top-left', 'outer-bottom-right', 'outer-bottom-right'])
    expect([role(rows, 1, 2), role(rows, 1, 4), role(rows, 2, 1), role(rows, 5, 5)]).toEqual(['top', 'bottom', 'left', 'right'])
  })

  it('shows the front face of a partition with floor on both sides, and gives a north–south partition left', () => {
    const across = [
      '#######',
      '#.....#',
      '#.###.#',
      '#.....#',
      '#######'
    ]
    expect([2, 3, 4].map((x) => role(across, x, 2))).toEqual(['top', 'top', 'top'])
    const down = [
      '#####',
      '#.#.#',
      '#.#.#',
      '#...#',
      '#####'
    ]
    expect([role(down, 2, 1), role(down, 2, 2)]).toEqual(['left', 'left'])
  })

  it('asks for T and cross pieces with the straight piece of the wall they sit in as the substitute', () => {
    const { cell } = room([
      '#####',
      '#.#.#',
      '#####',
      '#.#.#',
      '#####'
    ])
    expect(topWallRole(cell(2, 0))).toEqual({ role: 'tee-down', substitute: 'top' })
    expect(topWallRole(cell(2, 4))).toEqual({ role: 'tee-up', substitute: 'bottom' })
    expect(topWallRole(cell(0, 2))).toEqual({ role: 'tee-right', substitute: 'left' })
    expect(topWallRole(cell(4, 2))).toEqual({ role: 'tee-left', substitute: 'right' })
    expect(topWallRole(cell(2, 2))).toEqual({ role: 'cross', substitute: 'top' })
  })

  it('runs a wall into a framed exit and ends it at a frameless gap', () => {
    const rows = [
      '##D##',
      '#...#',
      'd...#',
      '#...#',
      '#####'
    ]
    expect([role(rows, 1, 0), role(rows, 3, 0)]).toEqual(['top', 'top'])
    expect([role(rows, 0, 1), role(rows, 0, 3)]).toEqual(['left', 'left'])
  })
})

describe('topWallPiece', () => {
  const required = new Set(Array.from({ length: TOP_WALL_REQUIRED }, (_, index) => index))
  const all = new Set(TOP_WALL_ROLES.map((_, index) => index))

  it('draws the role when the set has it, else the substitute or the fallback, counting both as drawn instead', () => {
    expect(topWallPiece({ role: 'outer-top-left', substitute: null }, required, 0)).toEqual({ index: 4, fallback: false })
    expect(topWallPiece({ role: 'tee-down', substitute: 'top' }, all, 0)).toEqual({ index: 13, fallback: false })
    expect(topWallPiece({ role: 'tee-down', substitute: 'top' }, required, 0)).toEqual({ index: 0, fallback: true })
    expect(topWallPiece({ role: 'cross', substitute: 'bottom' }, required, 0)).toEqual({ index: 1, fallback: true })
    expect(topWallPiece({ role: null, substitute: null }, required, 0)).toEqual({ index: 0, fallback: true })
  })
})

describe('exitWallSide', () => {
  const { exitCell: cell } = room([
    ' ##D## ',
    '#.....#',
    'D.....D',
    '#.#D#.#',
    '#.....#',
    '##D####'
  ])

  it('picks up, down and side pictures in a top-down room, mirroring the east side', () => {
    expect(exitWallSide('top-down', cell(3, 0))).toEqual({ side: 'up', flip: false })
    expect(exitWallSide('top-down', cell(2, 5))).toEqual({ side: 'down', flip: false })
    expect(exitWallSide('top-down', cell(0, 2))).toEqual({ side: 'side', flip: false })
    expect(exitWallSide('top-down', cell(6, 2))).toEqual({ side: 'side', flip: true })
  })

  it('uses two mirrored pairs in a quarter room', () => {
    expect(exitWallSide('quarter', cell(3, 0))).toEqual({ side: 'up', flip: false })
    expect(exitWallSide('quarter', cell(0, 2))).toEqual({ side: 'up', flip: true })
    expect(exitWallSide('quarter', cell(2, 5))).toEqual({ side: 'down', flip: false })
    expect(exitWallSide('quarter', cell(6, 2))).toEqual({ side: 'down', flip: true })
  })

  it('treats a door in a partition as facing north and leaves a corner door to the person', () => {
    expect(exitWallSide('top-down', cell(3, 3))).toEqual({ side: 'up', flip: false })
    const corner = room(['D###', '#..#', '####']).exitCell
    expect(exitWallSide('top-down', corner(0, 0))).toBeNull()
    expect(exitWallSide('side', cell(3, 0))).toBeNull()
  })

  it('leaves a door in an inner corner to the person', () => {
    const bend = room([
      '####    ',
      '#..#    ',
      '#..D####',
      '#......#',
      '########'
    ]).exitCell
    expect(exitWallSide('top-down', bend(3, 2))).toBeNull()
  })

  it('counts a wall of another set beside a partition door as wall', () => {
    const mixed = room([
      '#######',
      '#.....#',
      'bbbD###',
      '#.....#',
      '#######'
    ]).exitCell
    expect(exitWallSide('top-down', mixed(3, 2))).toEqual({ side: 'up', flip: false })
  })

  it('takes no terrain, so a passable cell with hidden terrain beside a door is room floor like any other', () => {
    const hiddenTerrain = room([
      '#####',
      '##D##',
      '#,,,#',
      '#...#',
      '#####'
    ]).exitCell
    expect(exitWallSide('top-down', hiddenTerrain(2, 1))).toEqual({ side: 'up', flip: false })
  })

  it('reads the room from the walls, so a room off the map edge still faces its doors inward', () => {
    const away = room([
      '         ',
      ' ###D### ',
      ' #.....# ',
      ' D.....# ',
      ' ####### ',
      '         '
    ]).exitCell
    expect(exitWallSide('top-down', away(4, 1))).toEqual({ side: 'up', flip: false })
    expect(exitWallSide('top-down', away(1, 3))).toEqual({ side: 'side', flip: false })
  })
})

describe('hand-made top-down wall fixture', () => {
  it.each([1, 2])('has the required pieces, mirrored ones flipped from their left-hand column (front height %i)', (frontHeight) => {
    const files = topWallFixture(frontHeight)
    const wall = JSON.parse(files[`assets/${TOP_WALL_SET}/wall.json`].toString())
    const picture = PNG.sync.read(files[`assets/${TOP_WALL_SET}/walls.png`])
    expect(wall).toMatchObject({ version: 2, view: 'top-down', tileSize: 32, frontHeight, file: 'walls.png', fallback: 0 })
    expect([picture.width, picture.height]).toEqual([wall.columns * 32, 32 * frontHeight])
    expect(wall.pieces.map((piece: { role: string }) => piece.role)).toEqual(TOP_WALL_ROLES.slice(0, TOP_WALL_REQUIRED))
    const mirrors: Record<string, string> = rules.mirrors
    const column = (role: string) => wall.pieces.find((piece: { role: string }) => piece.role === role).atlas
    for (const piece of wall.pieces) {
      expect(piece.index).toBe(TOP_WALL_ROLES.indexOf(piece.role))
      expect(piece.flipX).toBe(piece.role in mirrors)
      if (piece.flipX) expect(piece.atlas).toEqual(column(mirrors[piece.role]))
    }
  })

  it('has a door frame for every side and state of one set, anchored at the cell bottom', () => {
    const files = topWallFixture(2)
    for (const side of ['up', 'side', 'down'] as const) {
      for (const state of ['closed', 'open', 'locked'] as const) {
        const name = topDoorName(side, state)
        const picture = PNG.sync.read(files[`assets/${name}/${name}.png`])
        expect([picture.width, picture.height]).toEqual([32, 64])
        expect(JSON.parse(files[`assets/${name}/prop.json`].toString())).toMatchObject({
          footprint: [1, 1], tileSize: 32, anchor: [16, 64], exitFrame: true, exitSide: side, exitState: state, exitSet: TOP_DOOR_SET
        })
      }
    }
  })

  it.each([30, 31])('paints whole pixels in the known colours and anchors doors on a whole pixel at %ipx', (size) => {
    const files = topWallFixture(2, size)
    const known = new Set(TOP_WALL_COLOURS.map((rgb) => rgb.join()))
    for (const [path, bytes] of Object.entries(files)) {
      if (path.endsWith('prop.json')) {
        const { anchor } = JSON.parse(bytes.toString())
        expect(anchor).toEqual([Math.floor(size / 2), size * 2])
        continue
      }
      if (!path.endsWith('.png')) continue
      const { data } = PNG.sync.read(bytes)
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue
        expect(data[i + 3]).toBe(255)
        expect(known.has([data[i], data[i + 1], data[i + 2]].join()), `${path} pixel ${i / 4}`).toBe(true)
      }
    }
  })
})
