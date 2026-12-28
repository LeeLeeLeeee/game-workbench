import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { added, moved } from '../../src/renderer/assets/maker/roomEdits'
import { roomJumps } from '../../src/renderer/assets/maker/roomJumps'
import { lineOff, suggestedLine, topGap, withStandLine } from '../../src/renderer/assets/maker/standLine'
import { roomFootShadow } from '../../src/shared/maker/roomFootShadow'
import { roomSprites } from '../../src/shared/maker/room'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { readMapOutput, writeMapOutput, type MapSettings, type MapProp } from '../../src/shared/maker/map'
import { standSurface, type RoomPropImage, type RoomSnapshot } from '../../src/shared/maker/room'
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

function roof(): RoomPropImage {
  const data = new Uint8Array(16 * 16 * 4)
  data.fill(255, (5 * 16 + 4) * 4, 14 * 16 * 4)
  return { footprint: [1, 1], anchor: [8, 16], image: { data, width: 16, height: 16 } }
}
const floored = { ...room, terrains: room.terrains.map(t => ({ ...t, pass: 'walk' as const })),
  passEdits: Array.from({ length: 20 }, (_, x) => ({ x, y: 10, pass: 'block' as const })) }
const placed = (props: MapProp[], actors: typeof room.actors = []) => writeMapOutput({ ...floored, props, actors }, footprints)
const enemy = (at: [number, number]) => ({ asset: 'foe', at, scale: 1, tag: 'enemy', order: 0 })
const art = { roof: roof() }

it('puts people down on the line, not on the ground behind the roof, and leaves cells as they were', () => {
  const map = placed([line], [enemy([20, 160])])
  const to = (at: [number, number], props?: typeof art) => moved(map, { kind: 'actor', index: 0 }, at, null, false, footprints, props).actors[0].at
  expect(to([72, 100], art)).toEqual([72, 117])
  expect(to([72, 117], art)).toEqual([72, 117])
  expect(to([72, 118], art)).toEqual([72, 160])
  expect(to([78, 100], art)).toEqual([78, 160])
  expect(to([72, 100])).toEqual([72, 160])
  const assets = { props: art, actors: {} } as unknown as RoomSnapshot
  expect(added(map, { kind: 'actor', name: 'foe' } as Parameters<typeof added>[1], [72, 110], [4, 6], false, assets, footprints).next.actors[1].at).toEqual([72, 117])
  const cells = placed([prop], [enemy([20, 160])])
  expect(moved(cells, { kind: 'actor', index: 0 }, [72, 100], null, false, footprints, art).actors[0].at).toEqual([72, 112])
})

it('takes along only those who stood on the prop when its line is set and taken away', () => {
  const before = placed([prop], [enemy([72, 112]), enemy([72, 160]), enemy([65, 112])])
  const after = withStandLine(before, 0, art.roof, [4, 14, 5])
  expect(after.actors.map(a => a.at)).toEqual([[72, 117], [72, 160], [65, 112]])
  expect(withStandLine(after, 0, art.roof).actors[0].at).toEqual([72, 112])
})

it('draws the shadow of a person on the line and cuts it at the ends, as the game does', () => {
  const map = { ...placed([line], [enemy([76, 117])]), footShadows: true as const }
  const data = new Uint8Array(16 * 16 * 4).fill(255)
  const foe = { image: { data, width: 16, height: 16 }, anchor: [8, 16] }
  const snapshot = { props: art, actors: { foe } } as unknown as RoomSnapshot
  const ground = { width: 320, height: 192, data: new Uint8Array(320 * 192 * 4) }
  const sprite = roomSprites(map, snapshot.props, snapshot.actors).find(s => s.kind === 'actor')!
  const shadow = roomFootShadow(map, snapshot, sprite, ground)!
  expect(shadow.y).toBe(117)
  const drawn = Array.from({ length: shadow.width }, (_, x) => x).filter(x => shadow.image.data[x * 4 + 3])
  expect(shadow.x + Math.max(...drawn)).toBe(77)
})

it('jumps onto the line from below and on from it, and stands on nothing past its ends', () => {
  const hero = { ...enemy([40, 160]), tag: 'player' }
  const high = { ...line, x: 6, y: 5 }
  const lines = roomJumps(placed([line, high], [hero]), {}, art)!
  expect(lines.ledges.map(l => [l.y, l.reached])).toEqual([[160, true], [117, true], [85, true]])
  expect(roomJumps(placed([high], [hero]), { jump: { cells: 3 } }, art)!.ledges.at(-1)!.reached).toBe(false)
})

it('agrees with the game on where a turned, enlarged and moved prop is stood on (stand-line.gd)', () => {
  const big: MapProp = { name: 'roof', x: 10, y: 11, pass: 'platform', standLine: [2, 12, 5], scale: 4 }
  expect(standSurface(room, big, art.roof)).toEqual([144, 184, 148])
  expect(standSurface(room, { ...big, facing: 'left', offset: [3, 2] }, art.roof)).toEqual([155, 195, 150])
})

it('notices a line the redrawn picture no longer holds', () => {
  const { image } = art.roof
  expect(lineOff(image, [4, 14, 5], 4)).toBe(false)
  expect(lineOff(image, [4, 20, 5], 4)).toBe(true)
  expect(lineOff({ ...image, data: new Uint8Array(16 * 16 * 4) }, [4, 14, 5], 4)).toBe(true)
})
