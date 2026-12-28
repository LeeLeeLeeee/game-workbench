import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { standSurface, suggestedLine, topGap } from '../../src/renderer/assets/maker/standLine'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { readMapOutput, writeMapOutput, type MapSettings, type MapProp } from '../../src/shared/maker/map'
import type { RoomPropImage } from '../../src/shared/maker/room'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')
const settings: MapSettings = { size: [20, 12], view: 'side', tileSize: 16, tilesets: [], props: ['roof'], description: '' }
const room = blankRoom(settings, {}, null)
const prop: MapProp = { name: 'roof', x: 4, y: 7, pass: 'platform' }
const line: MapProp = { ...prop, standLine: [4, 14, 5] }
const footprints = { roof: [1, 1] as [number, number] }

it('uses v4 only for a side room with a line, keeps other copies and restores the original cells on undo', () => {
  const before = writeMapOutput({ ...room, props: [prop, { ...prop, x: 8 }] }, footprints)
  const after = writeMapOutput({ ...before, props: [line, before.props[1]] }, footprints)
  expect(before.version).toBe(2)
  expect(before.pass[7][4]).toBe('=')
  expect(after.version).toBe(4)
  expect(after.pass[7][4]).toBe('.')
  expect(after.pass[7][8]).toBe('=')
  expect(readMapOutput(JSON.parse(JSON.stringify(after)), settings)).toEqual(after)
  expect(writeMapOutput({ ...after, props: before.props }, footprints)).toEqual(before)
  expect(readMapOutput({ ...after, version: 2 }, settings)).toBeNull()
  expect(readMapOutput({ ...after, props: [{ ...line, standLine: [14, 14, 7] }] }, settings)).toBeNull()
  const python = execFileSync('python3', ['-c', [
    'import json, sys',
    'from map_geometry import pass_rows, valid_layout',
    'm = json.load(sys.stdin)',
    'assert valid_layout({**m, "props": ["roof"]}, m, {t["id"] for t in m["terrains"]})',
    'print(json.dumps(pass_rows(m, {"roof": [1, 1]})))'
  ].join('\n')], { input: JSON.stringify(after), env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8' })
  expect(JSON.parse(python)).toEqual(after.pass)
})

it('ignores a narrow tip, reports both ends and projects the original pixels through a flip, scale and offset', () => {
  const data = new Uint8Array(16 * 16 * 4)
  data[(2 * 16 + 4) * 4 + 3] = 255
  data.fill(255, (5 * 16 + 4) * 4, (5 * 16 + 14) * 4)
  const art: RoomPropImage = { footprint: [1, 1], anchor: [8, 16], image: { data, width: 16, height: 16 } }
  expect(suggestedLine(art.image)).toEqual(line.standLine)
  expect(topGap(art.image, 4, 5, 2)).toBe(-6)
  expect(topGap(art.image, 13, 5, 2)).toBe(0)
  expect(standSurface(room, line, art)).toEqual([68, 78, 117])
  expect(standSurface(room, { ...line, facing: 'left', scale: 2, offset: [1, 2] }, art)).toEqual([61, 81, 108])
})
