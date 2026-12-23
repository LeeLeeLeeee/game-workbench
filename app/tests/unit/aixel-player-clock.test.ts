import { expect, it } from 'vitest'
import { playerCuts } from '../../src/renderer/assets/aixel/playerClock'

it('shows both sides at the same time by their own cut times', () => {
  const bundle = [100, 100], game = [50, 150]
  expect(playerCuts(0, bundle, game, 2)).toEqual({ bundle: 0, game: 0, next: 50 })
  expect(playerCuts(50, bundle, game, 2)).toEqual({ bundle: 0, game: 1, next: 100 })
  expect(playerCuts(100, bundle, game, 2)).toEqual({ bundle: 1, game: 1, next: 200 })
  expect(playerCuts(200, bundle, game, 2)).toEqual({ bundle: 0, game: 0, next: 250 })
})

it('goes cut by cut when the game sheet has no cut times, also with another number of cuts', () => {
  const at = (time: number) => playerCuts(time, [100, 100], null, 3)
  expect([0, 100, 200, 300].map((time) => at(time).game)).toEqual([0, 1, 2, 0])
  expect(at(100)).toEqual({ bundle: 1, game: 1, next: 200 })
})
