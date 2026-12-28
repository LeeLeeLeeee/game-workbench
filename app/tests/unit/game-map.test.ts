import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withRegistrationLock } from '../../src/main/assets/registrationTransaction'
import { withScreenSize } from '../../src/main/config'
import { sha256File } from '../../src/main/infra/jsonStore'
import { cutDoorReturns, editGameMap, readGameMap, stepDoorReturns } from '../../src/main/maker/gameMap'
import { playRooms } from '../../src/main/maker/playRooms'
import { copyRoom, createBlankRoom, openRoom, roomKeyItems } from '../../src/main/maker/roomEditor'
import { roomViewport } from '../../src/main/maker/projectScreen'
import { startSceneOf } from '../../src/main/maker/roomMainScene'
import { arrangeRooms, freePlace, lostEnds, returnsTo, screenStops, type GameMapEdit, type GameMapRoom } from '../../src/shared/maker/gameMap'
import { exitLinks } from '../../src/shared/maker/map'
import { copyRoomExample, readPlacement } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.'), getPath: () => tmpdir() }, dialog: {}, shell: {}, BrowserWindow: {}, ipcMain: {} }))

const scripts = resolve('../godot/addons/workbench_play')
let game: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-game-map-'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const blank = (door: 'left' | 'right'): string => {
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, door)
  if (!made.ok) throw new Error(made.message)
  return made.room
}
const files = (): Record<string, string> => Object.fromEntries(readdirSync(game, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => [join(entry.parentPath, entry.name), sha256File(join(entry.parentPath, entry.name))]))
const read = () => readGameMap(game, [480, 270])
const edit = (request: GameMapEdit) => {
  const result = editGameMap(game, request, [480, 270])
  if (!result.ok) throw new Error(result.message)
  return result.map
}
const hero = (room: string, at: [number, number]) => {
  const asset = join(game, 'assets/characters/hero')
  mkdirSync(asset, { recursive: true })
  writeFileSync(join(asset, '기준그림.png'), PNG.sync.write(new PNG({ width: 12, height: 12, fill: true })))
  writeFileSync(join(asset, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', role: 'player', motions: { 기준그림: { frameWidth: 12, frameHeight: 12, frames: 1, fps: 1, loop: false } } }))
  const file = join(game, 'art/make', room, '05-map/placement.json')
  const placement = JSON.parse(readFileSync(file, 'utf8'))
  placement.actors.push({ asset: 'hero', at, scale: 1, tag: 'player', order: placement.actors.length })
  placement.feet.hero = [6, 12]
  writeFileSync(file, JSON.stringify(placement, null, 2) + '\n')
}

it('reads the map without writing anything', () => {
  blank('right')
  const before = files()
  expect(read()).toMatchObject({ rooms: [{ name: 'room', title: '새 방', size: [480, 272], inGame: false,
    layout: { doors: [{ id: 'exit_1', at: [472, 240], links: [] }], heroes: [] } }], positions: {}, start: null, canUndo: false })
  expect(files()).toEqual(before)
})

it('refreshes a replaced room picture even when its modification time is preserved', () => {
  const file = join(game, 'art/make', blank('right'), 'map-preview.png')
  const png = new PNG({ width: 1, height: 1, fill: true })
  const replace = (red: number) => {
    png.data.set([red, 0, 0, 255])
    writeFileSync(file + '.new', PNG.sync.write(png))
    utimesSync(file + '.new', 100, 100)
    renameSync(file + '.new', file)
    return read().rooms[0].picture?.stamp
  }
  const first = replace(50)
  expect(first).toBeDefined()
  expect(read().rooms[0].picture?.stamp).toBe(first)
  expect(replace(80)).not.toBe(first)
})

it('draws a side room smooth once a smooth character stands in its picture', () => {
  const room = blank('right')
  hero(room, [40, 240])
  const made = join(game, 'art/make', room)
  writeFileSync(join(made, 'map-preview.png'), PNG.sync.write(new PNG({ width: 1, height: 1, fill: true })))
  writeFileSync(join(made, 'map.json'), readFileSync(join(made, '05-map/placement.json')))
  expect(read().rooms[0].picture).not.toHaveProperty('display')
  writeFileSync(join(game, 'assets/characters/hero/asset.json'), JSON.stringify({ version: 1, kind: 'character', role: 'player', display: 'smooth', motions: {} }))
  expect(read().rooms[0].picture?.display).toBe('smooth')
})

it('names the characters of a room as the app shows them, and by folder only without a name', () => {
  const room = blank('right')
  hero(room, [40, 240])
  const file = join(game, 'art/make', room, '05-map/placement.json')
  const placement = JSON.parse(readFileSync(file, 'utf8'))
  placement.actors[0].tag = 'enemy'
  writeFileSync(file, JSON.stringify(placement))
  const characters = () => read().rooms[0].layout?.characters
  expect(characters()).toEqual([{ name: 'hero', title: 'hero' }])
  const info = join(game, 'assets/characters/hero/asset.json')
  writeFileSync(info, JSON.stringify({ ...JSON.parse(readFileSync(info, 'utf8')), displayName: '창병' }))
  expect(characters()).toEqual([{ name: 'hero', title: '창병' }])
})

it('reads the rooms of an old game without writing anything', () => {
  rmSync(join(game, '.workbench'), { recursive: true })
  copyRoomExample(resolve('.'), game)
  const before = files()
  expect(read().rooms.length).toBeGreaterThan(0)
  expect(files()).toEqual(before)
})

it('joins two doors from both sides, and more ways after the first', () => {
  const [a, b, c] = [blank('right'), blank('left'), blank('left')]
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, exit: 'exit_1' } })
  const map = edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: c, exit: 'exit_1' } })
  expect(readPlacement(game, a).exits[0]).toMatchObject({ link: { room: b, exit: 'exit_1', roomTitle: '새 방 2' }, moreLinks: [{ room: c, exit: 'exit_1', roomTitle: '새 방 3' }] })
  expect(readPlacement(game, b).exits[0].link).toEqual({ room: a, exit: 'exit_1', roomTitle: '새 방' })
  expect(map.rooms.find(({ name }) => name === a)?.layout?.doors[0].links).toEqual([{ room: b, exit: 'exit_1' }, { room: c, exit: 'exit_1' }])
  // The same line again changes nothing, and the rooms still open and go into the game.
  const before = files()
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: c, exit: 'exit_1' } })
  expect(files()).toEqual(before)
  expect(openRoom(game, a).placement.exits[0].moreLinks).toHaveLength(1)
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [{ room: a }, { room: b }, { room: c }] })

  edit({ kind: 'unlink', from: { room: a, exit: 'exit_1' }, to: { room: b, exit: 'exit_1' } })
  expect(readPlacement(game, a).exits[0]).toEqual({ id: 'exit_1', cell: [29, 14], tall: true, link: { room: c, exit: 'exit_1', roomTitle: '새 방 3' } })
  expect(readPlacement(game, b).exits[0].link).toBeUndefined()
  edit({ kind: 'undo' })
  expect(readPlacement(game, a).exits[0].moreLinks).toHaveLength(1)
  expect(readPlacement(game, b).exits[0].link).toBeDefined()
  expect(edit({ kind: 'redo' })).toMatchObject({ canRedo: false, canUndo: true })
  expect(readPlacement(game, b).exits[0].link).toBeUndefined()
})

it.each([
  ['right', 'left', 29, 0],
  ['left', 'right', 0, 29]
] as const)('connects a copy made to the %s via its %s side and leaves the far door free', (out, side, far, near) => {
  const a = blank(out)
  const copy = copyRoom(game, a)
  if (!copy.ok) throw new Error(copy.message)
  const b = copy.room
  const before = readPlacement(game, b).exits
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, side } })
  expect(readPlacement(game, a).exits[0].link).toMatchObject({ room: b, exit: 'exit_2' })
  expect(readPlacement(game, b).exits).toEqual([
    { id: 'exit_1', cell: [far, 14], tall: true },
    { id: 'exit_2', cell: [near, 14], tall: true, link: { room: a, exit: 'exit_1', roomTitle: '새 방' } }
  ])
  edit({ kind: 'undo' })
  expect(readPlacement(game, b).exits).toEqual(before)
  expect(readPlacement(game, a).exits[0].link).toBeUndefined()
})

it('leaves an opposite door for an explicit link when the requested side has no floor', () => {
  const [a, b] = [blank('right'), blank('right')]
  const file = join(game, 'art/make', b, '05-map/placement.json')
  const placement = readPlacement(game, b)
  placement.pass = placement.pass.map((row) => '.'.repeat(15) + row.slice(15))
  writeFileSync(file, JSON.stringify(placement))
  const before = files()
  const from = { room: a, exit: 'exit_1' }
  expect(editGameMap(game, { kind: 'link', from, to: { room: b, side: 'left' } }, [480, 270])).toMatchObject({ ok: false })
  expect(files()).toEqual(before)
  edit({ kind: 'link', from, to: { room: b, exit: 'exit_1' } })
  expect(readPlacement(game, b).exits[0].link).toMatchObject(from)
})

it('makes a door on the side a line was dropped on when none is free', () => {
  const [a, b, c] = [blank('right'), blank('left'), blank('left')]
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, side: 'left' } })
  edit({ kind: 'link', from: { room: c, exit: 'exit_1' }, to: { room: b, side: 'right' } })
  expect(readPlacement(game, b).exits).toEqual([
    { id: 'exit_1', cell: [0, 14], tall: true, link: { room: a, exit: 'exit_1', roomTitle: '새 방' } },
    { id: 'exit_2', cell: [29, 14], tall: true, link: { room: c, exit: 'exit_1', roomTitle: '새 방 3' } }
  ])
})

it('changes neither room when one of the two cannot be joined', () => {
  const [a, b] = [blank('right'), blank('left')]
  const before = files()
  expect(editGameMap(game, { kind: 'link', from: { room: a, exit: 'gone' }, to: { room: b, exit: 'exit_1' } }, [480, 270])).toMatchObject({ ok: false })
  expect(editGameMap(game, { kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: a, exit: 'exit_1' } }, [480, 270])).toMatchObject({ ok: false })
  expect(files()).toEqual(before)
})

it('puts one campfire on the ground of a room and moves it to another', () => {
  const [a, b] = [blank('right'), blank('left')]
  edit({ kind: 'rest', room: a, at: [100, 20] })
  expect(readPlacement(game, a).rest).toEqual([100, 240])
  edit({ kind: 'rest', room: b, at: [200, 260], from: a })
  expect(readPlacement(game, a).rest).toBeUndefined()
  expect(readPlacement(game, b).rest).toEqual([200, 240])
  edit({ kind: 'rest', room: b, at: null })
  expect(readPlacement(game, b)).not.toHaveProperty('rest')
})

it('moves the start to another room, from the next 해 보기 on', () => {
  const [a, b] = [blank('right'), blank('left')]
  hero(a, [40, 240])
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, notes: [] })
  expect(read()).toMatchObject({ start: { room: a } })
  const project = readFileSync(join(game, 'project.godot'), 'utf8')
  expect(edit({ kind: 'start', room: b, at: [120, 30] })).toMatchObject({ start: { room: b, pending: true } })
  expect(readPlacement(game, a).actors).toEqual([])
  expect(readPlacement(game, b)).toMatchObject({ actors: [{ asset: 'hero', at: [120, 240], tag: 'player' }], feet: { hero: [6, 12] } })
  expect(readFileSync(join(game, 'project.godot'), 'utf8')).toBe(project)
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, scene: `res://generated/rooms/${b}/published.tscn` })
  expect(startSceneOf(game)).toBe(`res://generated/rooms/${b}/published.tscn`)
  expect(read().start).toEqual({ room: b })
  // Moved back before trying it: nothing waits.
  edit({ kind: 'start', room: a })
  expect(edit({ kind: 'undo' }).start).toEqual({ room: b })
})

it('asks before it replaces a main scene the user set', () => {
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\nrun/main_scene="res://main.tscn"\n')
  const room = blank('right')
  hero(room, [40, 240])
  expect(read()).toMatchObject({ start: null, ownScene: 'res://main.tscn' })
  const before = files()
  expect(editGameMap(game, { kind: 'start', room }, [480, 270])).toMatchObject({ ok: false, chosen: 'res://main.tscn' })
  expect(files()).toEqual(before)
  expect(edit({ kind: 'start', room, replaceChosen: true }).start).toEqual({ room, pending: true })
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, notes: [] })
  expect(startSceneOf(game)).toBe(`res://generated/rooms/${room}/published.tscn`)
})

it('keeps unknown names in workbench-rooms.json and leaves a broken one alone', () => {
  const room = blank('right')
  const file = join(game, 'workbench-rooms.json')
  writeFileSync(file, JSON.stringify({ version: 1, rooms: { gone: [5, 6] }, note: 'mine' }))
  expect(edit({ kind: 'place', rooms: { [room]: [10, -20] } }).positions).toEqual({ gone: [5, 6], [room]: [10, -20] })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, rooms: { gone: [5, 6], [room]: [10, -20] }, note: 'mine' })
  writeFileSync(file, '{ broken')
  expect(read()).toMatchObject({ positions: {}, problem: expect.stringContaining('workbench-rooms.json') })
  expect(editGameMap(game, { kind: 'place', rooms: { [room]: [0, 0] } }, [480, 270])).toMatchObject({ ok: false })
  expect(readFileSync(file, 'utf8')).toBe('{ broken')
})

it('does not undo over a change made elsewhere', () => {
  const room = blank('right')
  edit({ kind: 'opens', room, exit: 'exit_1', opens: 'key' })
  hero(room, [40, 240])
  const before = files()
  expect(editGameMap(game, { kind: 'undo' }, [480, 270])).toMatchObject({ ok: false, message: '그 사이 방이 바뀌어 되돌릴 수 없습니다.' })
  expect(files()).toEqual(before)
})

describe('where rooms stand', () => {
  const room = (name: string, to: string[] = [], rest?: [number, number]): GameMapRoom => ({ name, title: name, size: [480, 270], view: 'side', inGame: true,
    layout: { doors: to.map((target, index) => ({ id: `d${index}`, name: `d${index}`, at: [0, 0], links: [{ room: target, exit: 'x' }] })), heroes: [], characters: [], pass: [], ...(rest && { rest }) } })
  const start = { room: 'a' }

  it('follows the doors to the right and keeps rooms apart', () => {
    const rooms = [room('d'), room('b', ['a']), room('c', ['a']), room('a', ['b', 'c'])]
    const at = arrangeRooms({ rooms, positions: {}, start })
    expect(at).toEqual({ a: [0, 0], b: [640, 0], c: [640, 470], d: [0, 940] })
    // Rooms no door joins fill rows about as wide as a window instead of one long column.
    const many = arrangeRooms({ rooms: Array.from({ length: 20 }, (_, i) => room(`r${i}`)), positions: {}, start: null })
    const [columns, lines] = [0, 1].map((axis) => new Set(Object.values(many).map((at) => at[axis])).size)
    expect(columns * lines).toBeGreaterThanOrEqual(20)
    expect(columns).toBeGreaterThanOrEqual(4)
    expect(lines).toBeGreaterThanOrEqual(3)
    // Saved places stay, and a room without one goes to a free place.
    expect(arrangeRooms({ rooms, positions: { a: [10, 10], b: [20, 900] }, start })).toMatchObject({ a: [10, 10], b: [20, 900], c: [650, 10] })
    expect(freePlace([30, 30], [100, 100], [{ at: [0, 0], size: [480, 270] }])).toEqual([30, 470])
  })

  it('moves the rooms a grown room lies over further on, and only those (W181)', () => {
    const wide = { ...room('a', ['b']), size: [900, 270] as [number, number] }
    const rooms = [wide, room('b', ['c']), room('c'), room('d'), room('e')]
    const positions = { a: [0, 0], b: [640, 0], c: [1200, 0], d: [100, 200], e: [0, 2000] } as Record<string, [number, number]>
    const at = arrangeRooms({ rooms, positions, start })
    expect(at.a).toEqual([0, 0])
    expect(at.e).toEqual([0, 2000])
    expect(at.b[0]).toBeGreaterThanOrEqual(900)
    expect(at.d[1]).toBeGreaterThanOrEqual(270)
    const over = rooms.flatMap((one, index) => rooms.slice(index + 1).filter((other) => [0, 1].every((axis) =>
      at[one.name][axis] < at[other.name][axis] + other.size[axis] && at[other.name][axis] < at[one.name][axis] + one.size[axis])).map((other) => [one.name, other.name]))
    expect(over).toEqual([])
    // Rooms that only touch, or stand close, stay.
    expect(arrangeRooms({ rooms: [room('a'), room('b')], positions: { a: [0, 0], b: [480, 0] }, start })).toEqual({ a: [0, 0], b: [480, 0] })
  })

  it('says where a fall starts again', () => {
    expect(returnsTo({ rooms: [room('a', ['b']), room('b')], start }, 'b')).toBe('door')
    const rooms = [room('a', ['b']), room('b', ['c'], [5, 5]), room('c'), room('e')]
    expect(['a', 'b', 'c', 'e'].map((name) => returnsTo({ rooms, start }, name))).toEqual(['start', { room: 'b' }, { room: 'b' }, null])
  })

  it('stops the screen frame at the usual sizes and the own one', () => {
    expect(screenStops([480, 270])).toEqual([[384, 216], [480, 270], [640, 360], [640, 400], [960, 540], [1280, 720], [1920, 1080]])
    expect(screenStops([512, 288])).toContainEqual([512, 288])
  })
})

it('changes only the two size lines of project.godot, and marks the size as the game\'s own', () => {
  const text = '; mine\r\n[display]\r\n\r\nwindow/size/viewport_width = 480 ; wide\r\nwindow/size/window_width_override=1440\r\n\r\n[rendering]\r\nx=1\r\n'
  expect(withScreenSize(text, [640, 360])).toBe('; mine\r\n[display]\r\n\r\nwindow/size/viewport_width =640 ; wide\r\nwindow/size/window_width_override=1440\r\nwindow/size/viewport_height=360\r\n\r\n[rendering]\r\nx=1\r\n')
  expect(withScreenSize('[workbench_pixel_screen]\nenabled=true\n', [640, 360])).toBe('[workbench_pixel_screen]\nenabled=true\nown_size=true\n\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n')
  const marked = withScreenSize('[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n\n[workbench_pixel_screen]\nenabled=true\n\n[rendering]\nx=1\n', [960, 540])
  expect(marked).toBe('[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540\n\n[workbench_pixel_screen]\nenabled=true\nown_size=true\n\n[rendering]\nx=1\n')
  expect(withScreenSize(marked, [960, 540])).toBe(marked)
  const file = join(game, 'project.godot')
  for (const [body, size] of [
    ['[display]\nwindow/size/viewport_width=1920\nwindow/size/viewport_height=1080\n[workbench_pixel_screen]\nenabled=true\n', [480, 270]],
    ['[display]\nwindow/size/viewport_width=1920\nwindow/size/viewport_height=1080\n', [1920, 1080]],
    ['[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n[workbench_pixel_screen]\nenabled=true\n', [640, 360]],
    // 960×540 is a window for 480×270 in a game made before the size could be chosen, and the game's own once it is.
    ['[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540\n[workbench_pixel_screen]\nenabled=true\n', [480, 270]],
    [marked, [960, 540]]
  ] as const) {
    writeFileSync(file, body)
    expect(roomViewport(game)).toEqual(size)
  }
})

it('knows the items a room uses as a key, placed or given (W171)', () => {
  const room = blank('left')
  expect(roomKeyItems(game)).toEqual([])
  const path = join(game, 'art/make', room, '05-map/placement.json')
  const map = JSON.parse(readFileSync(path, 'utf8'))
  const items = [{ asset: 'coin', at: [40, 40], order: 0 }, { asset: 'gold_key', at: [60, 40], order: 1, role: 'key' }]
  const exits = map.exits.map((exit: object) => ({ ...exit, reward: { asset: 'silver_key', role: 'key' } }))
  writeFileSync(path, JSON.stringify({ ...map, items, exits }))
  expect(roomKeyItems(game).sort()).toEqual(['gold_key', 'silver_key'])
})

it('ends the game at a door in place of its ways and reward, and brings both rooms back in one step', () => {
  const [a, b, c] = [blank('right'), blank('left'), blank('left')]
  hero(a, [40, 240])
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, exit: 'exit_1' } })
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: c, exit: 'exit_1' } })
  edit({ kind: 'opens', room: a, exit: 'exit_1', opens: 'enemy-clear' })
  const before = [a, b, c].map((room) => readPlacement(game, room))
  const map = edit({ kind: 'end', room: a, exit: 'exit_1', end: true })
  expect(readPlacement(game, a).exits[0]).toEqual({ id: 'exit_1', cell: [29, 14], tall: true, opens: 'enemy-clear', end: true })
  expect([b, c].map((room) => readPlacement(game, room).exits[0].link)).toEqual([undefined, undefined])
  expect(map.rooms.find(({ name }) => name === a)?.layout?.doors[0]).toMatchObject({ end: true, links: [] })
  cpSync(scripts, join(game, 'addons/workbench_play'), { recursive: true }) // `opens` needs the add-on, as before.
  expect(playRooms(game, scripts)).toMatchObject({ ok: true })
  edit({ kind: 'undo' })
  expect([a, b, c].map((room) => readPlacement(game, room))).toEqual(before)
  edit({ kind: 'redo' })
  // A line dropped on the room does not take the door the game ends at; one dropped on that door does.
  edit({ kind: 'link', from: { room: b, exit: 'exit_1' }, to: { room: a, side: 'right' } })
  expect(readPlacement(game, a).exits).toMatchObject([{ id: 'exit_1', end: true }, { id: 'exit_2', link: { room: b } }])
  edit({ kind: 'link', from: { room: c, exit: 'exit_1' }, to: { room: a, exit: 'exit_1' } })
  expect(readPlacement(game, a).exits[0]).not.toHaveProperty('end')
  edit({ kind: 'end', room: a, exit: 'exit_1', end: true })
  expect(edit({ kind: 'end', room: a, exit: 'exit_1', end: false }).rooms.find(({ name }) => name === a)?.layout?.doors[0].end).toBeUndefined()
})

it('takes the ways back to a door off other rooms and puts them back', () => {
  const [a, b, c] = [blank('right'), blank('left'), blank('left')]
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, exit: 'exit_1' } })
  edit({ kind: 'link', from: { room: b, exit: 'exit_1' }, to: { room: c, exit: 'exit_1' } })
  const before = [a, b, c].map((room) => readPlacement(game, room))
  const cut = cutDoorReturns(game, { room: a, exit: 'exit_1' }, exitLinks(before[0].exits[0]))
  if (!cut.ok) throw new Error(cut.message)
  expect(cut).toMatchObject({ rooms: 1, skipped: [] })
  expect(readPlacement(game, a)).toEqual(before[0])
  expect(exitLinks(readPlacement(game, b).exits[0]).map(({ room }) => room)).toEqual([c])
  expect(stepDoorReturns(game, cut.id, 'undo')).toMatchObject({ ok: true, rooms: 1, skipped: [] })
  expect([a, b, c].map((room) => readPlacement(game, room))).toEqual(before)
  expect(stepDoorReturns(game, cut.id, 'redo')).toMatchObject({ ok: true, rooms: 1 })
  expect(exitLinks(readPlacement(game, b).exits[0]).map(({ room }) => room)).toEqual([c])
})

it('finds the ends no door leads to from the start', () => {
  const [a, b] = [blank('right'), blank('left')]
  hero(a, [40, 240])
  hero(b, [80, 240])
  const file = join(game, 'art/make', b, '05-map/placement.json')
  const placement = JSON.parse(readFileSync(file, 'utf8'))
  Object.assign(placement.actors[0], { tag: 'boss', end: true })
  writeFileSync(file, JSON.stringify(placement))
  const map = { ...read(), start: { room: a } }
  expect(map.rooms.find(({ name }) => name === b)?.layout?.ends).toEqual([{ title: 'hero', at: [80, 240] }])
  expect(lostEnds(map).map(({ name }) => name)).toEqual([b])
  const joined = edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, exit: 'exit_1' } })
  expect(lostEnds({ ...joined, start: { room: a } })).toEqual([])
  // A copy is another room: the game does not end there too.
  const copy = copyRoom(game, b)
  if (!copy.ok) throw new Error(copy.message)
  expect(readPlacement(game, copy.room).actors[0]).not.toHaveProperty('end')
})

it('undoes whole files or nothing, and waits for a registration of a room', () => {
  const [a, b] = [blank('right'), blank('left')]
  edit({ kind: 'link', from: { room: a, exit: 'exit_1' }, to: { room: b, exit: 'exit_1' } })
  const linked = files()
  const placement = join(game, 'art/make', b, '05-map/placement.json')
  const inode = statSync(placement).ino
  const busy = withRegistrationLock(game, `art/make/${b}`, `assets/characters/${b}`, () => editGameMap(game, { kind: 'undo' }, [480, 270]))
  expect(busy.ok).toBe(false)
  expect(files()).toEqual(linked)
  edit({ kind: 'undo' })
  expect(readPlacement(game, a).exits[0].link).toBeUndefined()
  expect(readPlacement(game, b).exits[0].link).toBeUndefined()
  // Renamed over, never cut short in place.
  expect(statSync(placement).ino).not.toBe(inode)
})
