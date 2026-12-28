import { expect, it } from 'vitest'
import { duplicateGameLabels } from '../../src/shared/gameLabels'

it('only distinguishes repeated display names and keeps the original names intact', () => {
  const games = [
    { id: 'a', name: 'game', path: '/games/겨울/' },
    { id: 'b', name: '작업', displayName: 'game', path: 'C:\\games\\여름' },
    { id: 'c', name: 'game', displayName: '몽치', path: '/games/전투' }
  ]
  const before = structuredClone(games)
  expect(Object.fromEntries(duplicateGameLabels(games))).toEqual({ a: 'game · 겨울', b: 'game · 여름' })
  expect(duplicateGameLabels(games.slice(1)).size).toBe(0)
  expect(games).toEqual(before)
})

it('includes parents only for repeated folder names', () => {
  const games = ['/winter/game', '/summer/game', '/demo'].map(path => ({ id: path, name: '몽치', path }))
  expect([...duplicateGameLabels(games).values()]).toEqual(['몽치 · winter/game', '몽치 · summer/game', '몽치 · demo'])
})
