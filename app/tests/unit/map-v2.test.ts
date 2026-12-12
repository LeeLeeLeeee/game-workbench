import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pictureAt } from '../../src/shared/display'
import { readMapOutput, writeMapOutput, type MapSettings } from '../../src/shared/maker/map'

const s: MapSettings = { size: [8, 8], tileSize: 16, view: 'quarter', tilesets: [], props: ['rock'], description: '' }
const legacy = {
  version: 1, size: s.size, view: s.view, tileSize: s.tileSize,
  terrains: [{ id: 'floor', name: 'floor', color: '#808080' }],
  terrain: Array.from({ length: 8 }, () => Array(8).fill('floor')),
  props: [{ name: 'rock', x: 0, y: 0 }, { name: 'rock', x: 5, y: 0, pass: 'walk' }],
  missingTilesets: [], junctions: 0, preview: { size: [128, 64], origin: [0, 0] }
}
const walls = Array.from({ length: 8 }, () => Array<string | null>(8).fill(null))
walls[0][2] = walls[0][3] = 'wall'
const wallPieces = walls.map((row) => row.map((wall) => wall ? 0 : -1))
const v2 = {
  ...legacy, version: 2,
  terrains: [{ ...legacy.terrains[0], pass: 'block', draw: false }],
  passEdits: [{ x: 1, y: 0, pass: 'walk' }, { x: 2, y: 0, pass: 'walk' }],
  walls, wallPieces, wallSets: [{ name: 'wall', height: 32, lowHeight: 4 }],
  exits: [{ id: 'door', cell: [3, 0] }], actors: [], feet: {}, tilesets: [], seed: 1,
  pass: ['#.#.#..#', '#####..#', ...Array(6).fill('########')],
  ground: { file: 'map-ground.png', size: [128, 64] }
}

describe('map.json v2', () => {
  it('keeps the v1 reader and upgrades to walkable terrain with blocking quarter-view props', () => {
    const original = { ...legacy, props: legacy.props.slice(0, 1) }
    const map = readMapOutput(original, s)
    expect(map).toEqual(original)
    const upgraded = writeMapOutput(map!, { rock: [2, 2] })
    expect(upgraded.props).toEqual(original.props)
    expect(upgraded.pass).toEqual(['##......', '##......', ...Array(6).fill('........')])
  })

  it('reads and writes the same pass rows in TypeScript and Python', () => {
    const map = readMapOutput(v2, s)
    expect(map).toEqual(v2)
    const written = writeMapOutput(map!, { rock: [2, 2] })
    expect(written.pass).toEqual(v2.pass)
    const python = execFileSync('python3', ['-c', [
      'import json, sys',
      'from map_geometry import pass_rows, valid_layout',
      'm = json.load(sys.stdin)',
      'assert valid_layout({**m, "props": ["rock"]}, m, {"floor"})',
      'print(json.dumps(pass_rows(m, {"rock": [2, 2]})))',
    ].join('\n')], {
      timeout: 30_000, killSignal: 'SIGKILL',
      input: JSON.stringify(written), env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8'
    })
    expect(JSON.parse(python)).toEqual(written.pass)
  })

  it('keeps a left-facing prop in TypeScript and Python and refuses other sides (W60e)', () => {
    const facing = (side: unknown) => ({ ...v2, props: v2.props.map((prop, index) => index ? prop : { ...prop, facing: side }) })
    expect(readMapOutput(facing('left'), s)).toEqual(facing('left'))
    expect(readMapOutput(facing('up'), s)).toBeNull()
    const python = execFileSync('python3', ['-c', [
      'import json, sys',
      'from map_geometry import valid_layout',
      'm = json.load(sys.stdin)',
      'print(json.dumps([valid_layout({**m, "props": ["rock"]}, {**m, "props": [{**m["props"][0], "facing": side}]}, {"floor"}) for side in ("left", "up")]))',
    ].join('\n')], {
      timeout: 30_000, killSignal: 'SIGKILL',
      input: JSON.stringify(v2), env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8'
    })
    expect(JSON.parse(python)).toEqual([true, false])
  })

  it('keeps a room brightness from 10 to 100 percent', () => {
    expect(readMapOutput({ ...v2, brightness: 40 }, s)).toEqual({ ...v2, brightness: 40 })
    for (const brightness of [5, 120, 2.5, '50']) expect(readMapOutput({ ...v2, brightness }, s)).toBeNull()
  })

  it('rejects platform in quarter-view and malformed grid rows', () => {
    expect(readMapOutput({ ...v2, terrains: [{ ...v2.terrains[0], pass: 'platform' }] }, s)).toBeNull()
    expect(readMapOutput({ ...v2, pass: ['.'] }, s)).toBeNull()
  })

  it.each([
    ['tileset name', { tilesets: [{ name: '../tiles', upper: 'floor', lower: 'stone' }] }],
    ['wall set name', { wallSets: [{ name: 'Bad Wall', height: 32, lowHeight: 4 }], walls: walls.map((row) => row.map(() => null)) }],
    ['closed exit frame', { exits: [{ id: 'door', cell: [3, 0], frame: '../door' }] }],
    ['open exit frame', { exits: [{ id: 'door', cell: [3, 0], openFrame: null }] }],
    ['actor name', { actors: [{ asset: 'Hero!', at: [12, 34], scale: 1, tag: 'player', order: 0 }] }],
    ['feet name', { feet: { 'Bad Name': [12, 34] } }],
    ['fractional actor coordinate', { actors: [{ asset: 'hero', at: [12.5, 34], scale: 1, tag: 'player', order: 0 }] }]
  ] as const)('rejects an invalid %s in both readers', (_field, change) => {
    const map = { ...v2, terrains: [...v2.terrains, { id: 'stone', name: 'stone', color: '#808080', pass: 'walk' }], ...change }
    expect(readMapOutput(map, s)).toBeNull()
    expect(pythonAccepts(JSON.stringify(map))).toBe(false)
  })

  // W60f: an exit can wait for a switch, the placed prop with this order.
  it('reads an exit opened by a switch prop and rejects other openings', () => {
    const exit = { id: 'door', cell: [3, 0], opens: 'switch', switch: 2 }
    expect(readMapOutput({ ...v2, exits: [exit] }, s)).toMatchObject({ exits: [exit] })
    expect(readMapOutput({ ...v2, exits: [{ ...exit, opens: 'lever' }] }, s)).toBeNull()
    expect(readMapOutput({ ...v2, exits: [{ ...exit, switch: -1 }] }, s)).toBeNull()
    expect(readMapOutput({ ...v2, exits: [{ ...exit, switch: 1.5 }] }, s)).toBeNull()
  })

  // W60e: a link may name only the room until an exit there is chosen; an empty exit name is still refused.
  it('reads an exit linked to a room without an arrival exit yet', () => {
    const exit = { id: 'door', cell: [3, 0], link: { room: 'bell_hall', roomTitle: '종탑' } }
    expect(readMapOutput({ ...v2, exits: [exit] }, s)).toMatchObject({ exits: [exit] })
    expect(readMapOutput({ ...v2, exits: [{ ...exit, link: { ...exit.link, exit: '' } }] }, s)).toBeNull()
  })

  // W60g: the pass brush paints hazard cells ('!') in every view; both readers take them and write the same rows.
  it('writes hazard cells from the pass brush in both readers', () => {
    const map = readMapOutput({ ...v2, passEdits: [...v2.passEdits, { x: 5, y: 0, pass: 'hazard' }] }, s)
    expect(map).not.toBeNull()
    const written = writeMapOutput(map!, {})
    expect(written.pass[0][5]).toBe('!')
    expect(pythonAccepts(JSON.stringify(written))).toBe(true)
  })

  it('reads integral actor coordinates written with a decimal point in both readers', () => {
    const input = JSON.stringify({ ...v2, actors: [{ asset: 'hero', at: [12, 34], scale: 1, tag: 'player', order: 0 }] })
      .replace('[12,34]', '[12.0,34.0]')
    expect(readMapOutput(JSON.parse(input), s)).not.toBeNull()
    expect(pythonAccepts(input)).toBe(true)
  })
})

function pythonAccepts(input: string): boolean {
  return execFileSync('python3', ['-c', [
    'import json, sys',
    'from map_geometry import valid_layout',
    'm = json.load(sys.stdin)',
    'print(valid_layout({**m, "props": ["rock"]}, m, {"floor", "stone"}))',
  ].join('\n')], {
    timeout: 30_000, killSignal: 'SIGKILL',
    input, env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8'
  }).trim() === 'True'
}


it('round-trips room pictures while keeping default and legacy map bytes', () => {
  const pixel = { id: 'near', file: 'pictures/near.png', at: [-1, 4], layer: 'front', order: 3 }
  const smooth = { id: 'far', file: 'pictures/far.png', at: [-3, -1], layer: 'back', order: 2,
    display: 'smooth', resolution: 2.5, parallax: 0.5 }
  const map = readMapOutput({ ...v2, pictures: [{ ...pixel, display: 'pixel', resolution: 1, parallax: 1 }, smooth] }, s)
  if (!map || map.version === 1) throw new Error('Expected a v2 map')
  expect(map.pictures).toEqual([pixel, smooth])
  expect(writeMapOutput(map, { rock: [2, 2] }).pictures).toEqual([pixel, smooth])
  expect(JSON.stringify(readMapOutput({ ...v2, pictures: [] }, s))).toBe(JSON.stringify(readMapOutput(v2, s)))
  expect(JSON.stringify(readMapOutput({ ...legacy, pictures: [pixel] }, s))).toBe(JSON.stringify(readMapOutput(legacy, s)))

  for (const pictures of [
    [pixel, pixel], [{ ...pixel, file: 'pictures/other.png' }], [{ ...pixel, order: 4 }],
    [{ ...pixel, at: [0, 1.5] }], [{ ...pixel, parallax: 0.5 }], [{ ...pixel, resolution: 2 }],
    [{ ...smooth, resolution: 16.5 }], [{ ...smooth, display: 5 }]
  ]) expect(readMapOutput({ ...v2, pictures }, s), JSON.stringify(pictures)).toBeNull()

  expect(pictureAt({ x: 0, y: 0 }, { x: -1, y: 1 }, { parallax: 0.5 })).toEqual({ x: -1, y: 1 })
  expect(pictureAt({ x: 0, y: 0 }, { x: -1, y: 1 }, { display: 'smooth', parallax: 0.5 })).toEqual({ x: -0.5, y: 0.5 })
})
