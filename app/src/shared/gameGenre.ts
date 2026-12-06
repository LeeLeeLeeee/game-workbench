import type { CombatView } from './combat'
import type { CameraView } from './maker/kinds'

export interface GameScreen {
  width: number
  height: number
  scale: number
}

interface GenrePreset {
  label: string
  combat: CombatView
  view: CameraView
  tileSize: number
  characterHeightRatio: number
  screen: GameScreen
}

export const GAME_GENRES = {
  'quarter-action': {
    label: '쿼터뷰 방 액션', combat: 'top', view: 'quarter', tileSize: 32, characterHeightRatio: 1.5,
    screen: { width: 480, height: 270, scale: 2 }
  },
  'top-shooter': {
    label: '위에서 보는 방 슈터', combat: 'top', view: 'top-down', tileSize: 16, characterHeightRatio: 2,
    screen: { width: 480, height: 270, scale: 2 }
  },
  'side-action': {
    label: '옆모습 액션', combat: 'side', view: 'side', tileSize: 16, characterHeightRatio: 3,
    screen: { width: 384, height: 216, scale: 3 }
  }
} satisfies Record<string, GenrePreset>

export type GameGenre = keyof typeof GAME_GENRES

export function isGameGenre(value: unknown): value is GameGenre {
  return typeof value === 'string' && Object.hasOwn(GAME_GENRES, value)
}
