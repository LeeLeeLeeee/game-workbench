import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { readMapCompatibility } from '../../src/main/maker/mapCompatibility'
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
