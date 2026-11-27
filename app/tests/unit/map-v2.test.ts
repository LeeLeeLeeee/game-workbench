import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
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
  it('keeps the v1 reader and starts a v1 upgrade with walkable terrain', () => {
    const original = { ...legacy, props: legacy.props.slice(0, 1) }
    const map = readMapOutput(original, s)
    expect(map).toEqual(original)
    expect(writeMapOutput(map!, { rock: [2, 2] }).pass).toEqual(Array(8).fill('........'))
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
      input: JSON.stringify(written), env: { ...process.env, PYTHONPATH: resolve('../tools/make') }, encoding: 'utf8'
    })
    expect(JSON.parse(python)).toEqual(written.pass)
  })

  it('rejects platform in quarter-view and malformed grid rows', () => {
    expect(readMapOutput({ ...v2, terrains: [{ ...v2.terrains[0], pass: 'platform' }] }, s)).toBeNull()
    expect(readMapOutput({ ...v2, pass: ['.'] }, s)).toBeNull()
  })
})
