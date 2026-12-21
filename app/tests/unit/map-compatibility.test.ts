import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { readMapCompatibility, writeMapCompatibility } from '../../src/main/maker/mapCompatibility'
import { mapCompatibilityWarning } from '../../src/shared/maker/mapCompatibility'

const games: string[] = []
afterEach(() => {
  for (const game of games.splice(0)) rmSync(game, { recursive: true, force: true })
})

function gameWithMarker(contents?: string) {
  const game = mkdtempSync(join(tmpdir(), 'wb-map-compatibility-'))
  games.push(game)
  if (contents !== undefined) writeFileSync(join(game, 'workbench-map.json'), contents)
  return game
}

it('uses the map versions declared in each game root', () => {
  const compatibility = readMapCompatibility(gameWithMarker('{"version":1,"maps":[2,3]}'))
  expect(mapCompatibilityWarning(2, compatibility)).toBeUndefined()
  expect(mapCompatibilityWarning(3, compatibility)).toBeUndefined()
  const otherGame = readMapCompatibility(gameWithMarker('{"version":1,"maps":[3]}'))
  expect(mapCompatibilityWarning(2, otherGame)).toContain('벽·빛·통행')
})

it('warns about undeclared versions 2 and 3 and leaves legacy maps alone', () => {
  const compatibility = readMapCompatibility(gameWithMarker())
  expect(compatibility).toEqual({ maps: [], missing: true })
  expect(readMapCompatibility(gameWithMarker('{"version":1,"maps":[]}'))).toEqual({ maps: [] })
  expect(mapCompatibilityWarning(1, compatibility)).toBeUndefined()
  expect(mapCompatibilityWarning(2, compatibility)).toContain('벽·빛·통행')
  expect(mapCompatibilityWarning(3, compatibility)).toContain('벽·빛·통행')
})

it.each(['{', '{"version":2,"maps":[3]}', '{"version":1,"maps":[2,"3"]}'])('explains malformed marker %s', (contents) => {
  const compatibility = readMapCompatibility(gameWithMarker(contents))
  expect(compatibility.maps).toEqual([])
  expect(mapCompatibilityWarning(3, compatibility)).toContain('workbench-map.json')
  expect(mapCompatibilityWarning(1, compatibility)).toBeUndefined()
})

it('reads a game with the app add-on and no marker as opening the app rooms (W60d)', () => {
  const game = gameWithMarker()
  mkdirSync(join(game, 'addons/workbench_play'), { recursive: true })
  writeFileSync(join(game, 'addons/workbench_play/map.gd'), '')
  const compatibility = readMapCompatibility(game)
  expect(compatibility).toEqual({ maps: [], missing: true, roomLoader: true })
  expect(mapCompatibilityWarning(2, compatibility)).toBeUndefined()
  expect(mapCompatibilityWarning(3, compatibility)).toBeUndefined()
})

it('marks a new game once and keeps a marker the game already has (W60d)', () => {
  const game = gameWithMarker()
  expect(writeMapCompatibility(game)).toBe(true)
  expect(JSON.parse(readFileSync(join(game, 'workbench-map.json'), 'utf8'))).toEqual({ version: 1, maps: [2, 3] })
  const own = gameWithMarker('{"version":1,"maps":[2]}')
  expect(writeMapCompatibility(own)).toBe(false)
  expect(readFileSync(join(own, 'workbench-map.json'), 'utf8')).toBe('{"version":1,"maps":[2]}')
  // An existing game the app added: the add-on is in, but its own code still has to open the rooms (W60d review 1).
  const existing = gameWithMarker()
  mkdirSync(join(existing, 'addons/workbench_play'), { recursive: true })
  writeFileSync(join(existing, 'addons/workbench_play/map.gd'), '')
  expect(writeMapCompatibility(existing, [])).toBe(true)
  expect(mapCompatibilityWarning(2, readMapCompatibility(existing))).toContain('벽·빛·통행이 실제 게임에 나오지 않습니다')
})

it('recognizes the declared loader when Godot autoloads its script', () => {
  const game = gameWithMarker(JSON.stringify({
    version: 1, maps: [2], loader: { script: 'res://room_loader.gd', features: ['groundMotion'] }
  }))
  writeFileSync(join(game, 'project.godot'), '[autoload]\n\nRoomLoader="*res://room_loader.gd"\n\n[rendering]\n')
  expect(readMapCompatibility(game)).toEqual({ maps: [2] })
  writeFileSync(join(game, 'room_loader.gd'), 'extends Node\n')
  const evidence = new Map<string, string>()
  expect(readMapCompatibility(game, evidence)).toEqual({ maps: [2], ownRoomLoader: { features: ['groundMotion'] } })
  expect([...evidence.keys()].sort()).toEqual(['project.godot', 'room_loader.gd', 'workbench-map.json'])
})
