import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { COMBAT_FLOOR, COMBAT_WIDTH, type CombatScene } from '../../../shared/play/types'
import type { CharacterView } from '../../../shared/types'
import { arrowKeys } from '../../assets/character/pointer'
import type { Camera } from './skillPicture'

// 한 번 맞히기 on the skill stage: one lane with a wall and a prop, where everyone is put by hand.

/** The scene the stage plays instead of its own open floor, and what else can be picked for it. */
export interface StageLane {
  scene: CombatScene; map: CharacterView | null; prop: CharacterView | null
  change: (patch: Partial<CombatScene>) => void
  /** What the pops of the skill, the map and the prop hold. */
  choices: Record<'skill' | 'map' | 'prop', (close: () => void) => ReactNode>
  /** Under the faces of the target's pop: the motions it plays when hit. */
  reactions: ReactNode
  show: { ranges: boolean; effects: boolean }
}
export type LaneChoice = keyof StageLane['choices'] | 'wall'

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
/** Where each thing on the lane may stand (combatSceneProblems). */
const LANE_ENDS = { attackerX: [8, 312], targetX: [8, 312], wallX: [16, 312], propX: [8, 312] } as const
export type LaneSpot = keyof typeof LANE_ENDS
export const onLane = (spot: LaneSpot, x: number): Partial<CombatScene> => ({ [spot]: clamp(Math.round(x), LANE_ENDS[spot][0], LANE_ENDS[spot][1]) })

const WALL = 46
const mapSheet = (map: CharacterView | null) => (map?.motions.find(({ name }) => name === 'map-preview') ?? map?.motions[0])?.sheet

/** The picture shown for a prop, its anchor on the floor. */
function propPicture(prop: CharacterView | null): { image: string; x: number; y: number; width: number; height: number } | null {
  const sheet = prop?.motions[0]?.sheet
  if (!sheet || prop.presentation?.kind !== 'prop') return null
  const [x, y] = prop.presentation.data.anchor
  return { image: sheet.image, x: -x, y: -y, width: sheet.frameWidth, height: sheet.frameHeight }
}
export const lanePictures = ({ map, prop }: Pick<StageLane, 'map' | 'prop'>): { map: string | null; prop: string | null } =>
  ({ map: mapSheet(map)?.image ?? null, prop: propPicture(prop)?.image ?? null })

export function drawLane(ctx: CanvasRenderingContext2D, scene: CombatScene, { map, prop }: Pick<StageLane, 'map' | 'prop'>, images: { map: ImageBitmap | null; prop: ImageBitmap | null }, { zoom, home, floor, origin }: Camera): void {
  ctx.save()
  ctx.translate(home, floor)
  ctx.scale(zoom, zoom)
  ctx.translate(-origin, 0)
  if (images.map) {
    ctx.imageSmoothingEnabled = mapSheet(map)?.display === 'smooth'
    const { width, height } = images.map, ratio = Math.min(COMBAT_WIDTH / width, 130 / height)
    ctx.globalAlpha = 0.65
    ctx.drawImage(images.map, (COMBAT_WIDTH - width * ratio) / 2, 8 - COMBAT_FLOOR, width * ratio, height * ratio)
    ctx.globalAlpha = 1
  }
  ctx.fillStyle = '#5c6d80'
  ctx.fillRect(scene.wallX, -WALL, 3, WALL)
  ctx.imageSmoothingEnabled = prop?.motions[0]?.sheet.display === 'smooth'
  const picture = propPicture(prop)
  if (picture && images.prop) ctx.drawImage(images.prop, scene.propX + picture.x, picture.y)
  ctx.restore()
}

/** The wall, the prop and the attacker are pulled along the lane. `at` is where an x of the lane is on screen. */
export function LaneHandles({ lane, scene, at, floor, zoom, tall, pull, onAttacker, onProp, onWall }: {
  lane: StageLane; scene: CombatScene; at: (x: number) => number; floor: number; zoom: number
  /** How tall the attacker is, in game px. */
  tall: number
  pull: (event: ReactPointerEvent, make: (from: CombatScene, dx: number) => Partial<CombatScene>, click?: () => void) => void
  onAttacker: (node: Element) => void; onProp: (node: Element) => void; onWall: (node: Element) => void
}) {
  const handle = (spot: LaneSpot, name: string, className: string, box: { left: number; top: number; width: number; height: number }, click: (node: Element) => void): ReactNode =>
    <button type="button" className={`ss-lane ${className}`} data-lane={spot} aria-label={`${name} ${scene[spot]}px`} style={box}
      onPointerDown={(event) => { const node = event.currentTarget; pull(event, (from, dx) => onLane(spot, from[spot] + dx), () => click(node)) }}
      onClick={(event) => { if (event.detail === 0) click(event.currentTarget) }}
      onKeyDown={arrowKeys((dx) => lane.change(onLane(spot, lane.scene[spot] + dx)))}><span>{name} {scene[spot]}px</span></button>
  const prop = propPicture(lane.prop)
  return <>
    {handle('attackerX', '공격하는 쪽', 'ss-lane-body', { left: at(scene.attackerX) - tall * 0.3 * zoom, top: floor - tall * zoom, width: tall * 0.6 * zoom, height: tall * zoom }, onAttacker)}
    {prop && handle('propX', '소품', '', { left: at(scene.propX + prop.x), top: floor + prop.y * zoom, width: prop.width * zoom, height: prop.height * zoom }, onProp)}
    {handle('wallX', '벽', 'ss-lane-wall', { left: at(scene.wallX) - 8, top: floor - WALL * zoom, width: 3 * zoom + 16, height: WALL * zoom }, onWall)}
  </>
}
