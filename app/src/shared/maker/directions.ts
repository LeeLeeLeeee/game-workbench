import type { CharacterDirections } from '../contracts/assets'
import type { CharacterSpecFile } from './files'
import type { Point } from './projection'

const VIEWS = {
  e: { label: '오른쪽', marker: 'EAST / SIDE VIEW', words: 'east, strict right-facing side profile', yaw: 0, arrow: [1, 0] },
  s: { label: '아래 · 앞모습', marker: 'SOUTH / FRONT VIEW', words: 'south, facing the viewer in a front view', yaw: -90, arrow: [0, 1] },
  n: { label: '위 · 뒷모습', marker: 'NORTH / REAR VIEW', words: 'north, facing directly away in a rear view', yaw: 90, arrow: [0, -1] },
  ne: { label: '오른쪽 위 · 뒷모습', marker: 'NORTHEAST / REAR VIEW', words: 'northeast, facing screen upper right in a rear three-quarter view', yaw: 90, arrow: [2, -1] }
} satisfies Record<string, { label: string; marker: string; words: string; yaw: number; arrow: Point }>

export type DrawDirection = keyof typeof VIEWS

export function directionInfo(spec: CharacterSpecFile): { layout: CharacterDirections; draw: readonly DrawDirection[] } | null {
  switch (spec.directions?.set) {
    case 'top-down':
      if (spec.parts === false && spec.view === 'front') {
        return { layout: { set: 'top-down', base: 's', drawn: ['e', 's', 'n'], flip: { w: 'e' } }, draw: ['e', 'n'] }
      }
      return { layout: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } },
        draw: spec.parts === false && spec.view === 'three-quarter' ? ['e', 's', 'n'] : ['s', 'n'] }
    case 'quarter':
      return { layout: { set: 'quarter', base: 'se', drawn: ['se', 'ne'], flip: { sw: 'se', nw: 'ne' } }, draw: ['ne'] }
    default:
      return null
  }
}

export const directionView = (id: DrawDirection) => VIEWS[id]
