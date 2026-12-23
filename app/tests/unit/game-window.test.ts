import { expect, it } from 'vitest'
import { gameWindowSize } from '../../src/main/infra/gameWindow'
import { newGameProject, withScreenSize } from '../../src/main/config'

const retina = { width: 3456, height: 2100 }
const dotori = '[display]\n\nwindow/size/viewport_width=480\nwindow/size/viewport_height=288\nwindow/stretch/mode="viewport"\n'

it('opens a game at the largest whole multiple of its screen that fits', () => {
  expect(gameWindowSize(dotori, retina)).toEqual({ width: 2880, height: 1728 })
  expect(gameWindowSize(newGameProject('새 게임'), retina)).toEqual({ width: 2880, height: 1620 })
  expect(gameWindowSize(withScreenSize(newGameProject('새 게임'), [960, 540]), retina)).toEqual({ width: 2880, height: 1620 })
  expect(gameWindowSize(dotori, { width: 1920, height: 1040 })).toEqual({ width: 1440, height: 864 })
})

it('leaves a game alone when its picture would not grow with the window', () => {
  expect(gameWindowSize('config_version=5\n', retina)).toBeNull()
  expect(gameWindowSize(dotori.replace('window/stretch/mode="viewport"\n', ''), retina)).toBeNull()
  expect(gameWindowSize(dotori, { width: 400, height: 300 })).toBeNull()
})
