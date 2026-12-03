import { DIRECTION_LABELS } from '../animation'
import type { CharacterDirections, DirectionId } from '../contracts/assets'
import type { CharacterSpecFile } from './files'
import { projectSide, turnedSkeleton, type Point } from './projection'
import { characterReference, quarterCharacterReference } from './stickFigure'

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
      return { layout: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } },
        draw: spec.parts === false && spec.view === 'three-quarter' ? ['e', 's', 'n'] : ['s', 'n'] }
    case 'quarter':
      return { layout: { set: 'quarter', base: 'se', drawn: ['se', 'ne'], flip: { sw: 'se', nw: 'ne' } }, draw: ['ne'] }
    default:
      return null
  }
}

export function directionGuide(spec: CharacterSpecFile, id: DrawDirection, tile: number) {
  const view = VIEWS[id]
  const skeleton = turnedSkeleton(spec.skeleton, view.yaw)
  const side = projectSide(skeleton)
  const quarter = id === 'ne'
  const figure = quarter ? quarterCharacterReference(skeleton, side, tile, 'ne').figure
    : characterReference(skeleton, side, 'side', tile)
  return { ...figure, marker: { text: view.marker, arrow: view.arrow } }
}

/** Use the original near arm's identity even when the turn moves it behind the torso. */
export function directionWeaponSide(spec: CharacterSpecFile, id: DrawDirection): string | null {
  if (spec.weapon === 'none') return null
  const original = spec.skeleton.bones
  const weapon = original.find(bone => bone.group === 'weapon')
  if (spec.weapon === undefined && weapon === undefined) return null
  const near = original.filter(bone => bone.group === 'arm' && bone.side === 'near').at(-1)
  const turned = turnedSkeleton(spec.skeleton, VIEWS[id].yaw)
  const hand = turned.bones.find(bone => bone.name === near?.name)?.tail
    ?? turned.bones.find(bone => bone.name === weapon?.name)?.head
  if (hand === undefined) return null
  const x = id === 'ne' ? (hand[0] - hand[2]) / Math.SQRT2 : hand[0]
  return x < -0.5 ? 'screen left' : x > 0.5 ? 'screen right' : 'near the screen center'
}

export const directionView = (id: DrawDirection) => VIEWS[id]

export function directionPictureLabel(id: DirectionId): string {
  return id === 'e' || id === 's' || id === 'n' || id === 'ne' ? VIEWS[id].label : DIRECTION_LABELS[id]
}
