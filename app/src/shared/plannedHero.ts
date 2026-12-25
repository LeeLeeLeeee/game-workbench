// 기획이 정한 주인공의 키를 게임이 쓸 수 있는 키에 맞춘다. 키는 한 칸의 0.25배 단위로만 정할 수 있다.
import { GAME_GENRES } from './gameGenre'
import { characterHeightProblem, DEFAULT_TILE_SIZE, gameReferenceHeight, MAX_HUMAN_HEIGHT } from './maker/kinds'
import type { NewGameRequest } from './openRequest'

/** `height` is what the game settings, the room editor and the aixel profile all show for this ratio. */
export interface HeroHeight { ratio: number; height: number }

export const plannedTileSize = ({ genre }: Pick<NewGameRequest, 'genre'>): number => genre ? GAME_GENRES[genre].tileSize : DEFAULT_TILE_SIZE

/** Every height a game of this tile size can take, smallest first. */
export function heroHeights(tileSize: number): HeroHeight[] {
  const ratios = Array.from({ length: Math.floor(MAX_HUMAN_HEIGHT / tileSize * 4) }, (_, index) => (index + 1) / 4)
  return ratios.filter((ratio) => characterHeightProblem(tileSize, ratio) === null)
    .map((characterHeightRatio) => ({ ratio: characterHeightRatio, height: gameReferenceHeight({ tileSize, characterHeightRatio }) }))
}

/** The nearest one; of two as near, the taller. */
export const nearestHeroHeight = (heights: readonly HeroHeight[], planned: number): HeroHeight =>
  heights.reduce((best, next) => Math.abs(next.height - planned) <= Math.abs(best.height - planned) ? next : best)
