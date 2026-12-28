import { tremorAt } from '../../../shared/screenFeel'
import type { CharacterPart, CharacterRoomGround, CharacterState } from '../../../shared/characterSettings'
import { COMBAT_FLOOR } from '../../../shared/play/types'
import { frameAt } from '../../../shared/play/combatPrimitives'
import { deliveryOf } from '../../../shared/arena'
import { warnShapes } from '../../../shared/arenaCombat'
import type { CutStep } from '../../../shared/motionSounds'
import { airCut, walkCut, walkPlace } from '../../../shared/stride'
import { getsNowhere, isStuck, swingOf, type StageBody, type StageWorld } from '../../../shared/stageFight'
import { drawWarning } from '../../gym/skillExtras'
import { previewShadow, type Art, type CharacterArt } from './characterArt'
import { smoothSheet, drawEquipped } from '../sprite'
import { drawWeapon, type Weapon } from './weapon'
import type { HandFrame } from '../../../shared/weapon'

/** `fall`: off a ledge, without having jumped. */
export type StatePictures = Record<CharacterState | 'fall', Art | null>
/** `step`: for the sounds on its cuts (soundsDue), counted as character_motion.gd does; pictureOf gives it. */
export interface Picture { state: CharacterState | null; art: Art; frame: number; alpha: number; step?: CutStep }
/** How long the picture on show has been up; it starts over when another takes its place. */
export interface PictureClock { name: string; since: number }

export interface StageLayout { flatShadows?: boolean; width: number; height: number; floor: number; zoom: number }

const lengthOf = (art: Art): number => art.ms.reduce((sum, ms) => sum + ms, 0)

/** What the body shows now, in character_motion.gd's order: fallen, hurt, attacking, landing, then how it travels. */
export function pictureOf(body: StageBody, art: CharacterArt, pictures: StatePictures, now: number, clock: PictureClock, side: boolean): Picture {
  /** Falling is not one of the states on the screen: it counts as the one whose picture it borrows. */
  const stateOf = (shown: Art): CharacterState | null => shown === pictures.move ? 'move' : shown === pictures.jump ? 'jump' : null
  const round = `walk:${body.walks}`
  const walk = body.walked === 0 ? {} : { walk: round }
  const event = body.event
  const held = (state: CharacterState, shown: Art, ms: number): Picture => {
    const frame = frameAt(Math.min(ms, lengthOf(shown) - 1), shown.ms)
    return { state, art: shown, frame, alpha: 1, step: { round: event, place: frame, ...walk } }
  }
  if (event?.kind === 'defeat') {
    if (pictures.defeat) return held('defeat', pictures.defeat, event.ms)
    return { state: 'defeat', art: pictures.idle ?? art.base, frame: 0, alpha: body.fighter.tag === 'player' ? 0.45 : Math.max(0, 1 - event.ms / 600), step: { round: null, place: null, ...walk } }
  }
  if (event?.kind === 'hit' && pictures.hit) return held('hit', pictures.hit, event.ms)
  const swing = swingOf(body)
  const attack = swing && art.all.get(swing.skill.motion)
  if (swing && attack) return { state: null, art: attack, frame: Math.min(swing.frame, attack.ms.length - 1), alpha: 1, step: { round: null, place: null, ...walk } }
  if (event?.kind === 'land' && pictures.land) return held('land', pictures.land, event.ms)
  const stands = (state: CharacterState | null, shown: Art): Picture => {
    const frame = shown.ms.length - 1
    return { state, art: shown, frame, alpha: 1, step: { round: event, place: frame, first: frame } }
  }
  if (event?.kind === 'settle' && pictures.jump) return stands('jump', pictures.jump)
  if (event?.kind === 'fell' && pictures.fall) return stands(stateOf(pictures.fall), pictures.fall)
  const airborne = side && !body.floored && body.fighter.tag === 'player'
  const going = airborne ? 'jump' : body.moving && !isStuck(body) ? 'move' : 'idle'
  const falls = airborne && !body.jumped
  const shown = airborne ? pictures[falls ? 'fall' : 'jump'] ?? art.base : pictures[going] ?? pictures.idle ?? art.base
  const state = falls ? stateOf(shown) : going
  if (clock.name !== shown.motion.name || body.news?.kind === 'jump') { clock.name = shown.motion.name; clock.since = now }
  const { strides, grounded } = shown.motion
  if (going !== 'idle' && strides) {
    const px = body.walked / art.scale
    return { state, art: shown, frame: walkCut(strides, px), alpha: 1, step: { round, place: px === 0 ? null : walkPlace(strides, px), ...walk } }
  }
  if (airborne && grounded) {
    const frame = airCut(grounded, body.vy, body.leap)
    return { state, art: shown, frame, alpha: 1, step: { round: `air:${clock.since}:${body.leaps}`, place: frame, ...(frame !== grounded.indexOf(false) && { first: frame }) } }
  }
  const ms = now - clock.since, length = lengthOf(shown), loops = shown.motion.loop !== false
  const frame = frameAt(loops ? ms % length : Math.min(ms, length - 1), shown.ms)
  // Without a picture of its own for the air it runs there, on no floor.
  const quiet = body.moving && !airborne && getsNowhere(body) || airborne && ['뛰기', pictures.move?.motion.name].includes(shown.motion.name)
  return { state, art: shown, frame, alpha: 1,
    step: { round: `time:${shown.motion.name}:${clock.since}`, place: loops && shown.ms.length > 1 ? Math.floor(ms / length) * shown.ms.length + frame : frame, quiet } }
}

/** A room of the game behind the stage. Its floor line meets the stage's under `home`; the fight does not know its walls. */
export interface Backdrop { flatShadows?: boolean; display?: 'smooth'; bitmap: ImageBitmap; at: [number, number]; edge: Rgb; ground?: CharacterRoomGround }
export type Rgb = [number, number, number]

const NIGHT: Rgb = [11, 15, 21]
const ROOM_ALPHA = 0.42
const EDGE_ALPHA = 0.22
/** How far the picture fades into the color around it, in cells. */
const FADE = 2

/** The color around a room's picture: the average of its outermost pixels, darker than the picture is drawn. */
export function edgeColor({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>): Rgb {
  const sum = [0, 0, 0]
  let count = 0
  const add = (x: number, y: number): void => {
    const at = (y * width + x) * 4
    if (data[at + 3] === 0) return
    for (const channel of [0, 1, 2]) sum[channel] += data[at + channel]
    count++
  }
  for (let x = 0; x < width; x++) { add(x, 0); add(x, height - 1) }
  for (let y = 1; y < height - 1; y++) { add(0, y); add(width - 1, y) }
  if (count === 0) return NIGHT
  const mix = (channel: 0 | 1 | 2): number => Math.round(NIGHT[channel] * (1 - EDGE_ALPHA) + sum[channel] / count * EDGE_ALPHA)
  return [mix(0), mix(1), mix(2)]
}

function drawRoom(ctx: CanvasRenderingContext2D, { width, height, floor, zoom }: StageLayout, cell: number, camera: number, room: Backdrop, home: number): void {
  const x = Math.round((home - room.at[0]) * zoom - camera), y = Math.round(floor - room.at[1] * zoom)
  const w = room.bitmap.width * zoom, h = room.bitmap.height * zoom
  const [r, g, b] = room.edge
  ctx.fillStyle = `rgb(${NIGHT.join(',')})`
  ctx.fillRect(x, y, w, h)
  ctx.globalAlpha = ROOM_ALPHA
  ctx.imageSmoothingEnabled = zoom < 1
  smoothSheet(ctx, room)
  ctx.drawImage(room.bitmap, x, y, w, h)
  ctx.globalAlpha = 1
  const fade = Math.min(FADE * cell * zoom, w / 2, h / 2)
  for (const [fromX, fromY, toX, toY] of [[x, y, x + fade, y], [x + w, y, x + w - fade, y], [x, y, x, y + fade], [x, y + h, x, y + h - fade]]) {
    const shade = ctx.createLinearGradient(fromX, fromY, toX, toY)
    shade.addColorStop(0, `rgb(${r},${g},${b})`)
    shade.addColorStop(1, `rgba(${r},${g},${b},0)`)
    ctx.fillStyle = shade
    if (fromY === toY) ctx.fillRect(Math.min(fromX, toX), y, fade, h)
    else ctx.fillRect(x, Math.min(fromY, toY), w, fade)
  }
  ctx.fillStyle = `rgb(${r},${g},${b})`
  ctx.fillRect(0, 0, width, Math.max(0, y))
  ctx.fillRect(0, y + h, width, Math.max(0, height - y - h))
  ctx.fillRect(0, y, Math.max(0, x), h)
  ctx.fillRect(x + w, y, Math.max(0, width - x - w), h)
  // The values below the floor stay readable.
  ctx.fillStyle = 'rgba(16, 21, 28, 0.6)'
  ctx.fillRect(0, floor, width, height - floor)
}

function drawGrid(ctx: CanvasRenderingContext2D, { width, height, floor, zoom }: StageLayout, cell: number, camera: number): void {
  ctx.fillStyle = `rgb(${NIGHT.join(',')})`
  ctx.fillRect(0, 0, width, height)
  const step = cell * zoom
  ctx.strokeStyle = '#18212d'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = -(((camera % step) + step) % step); x < width; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, floor) }
  for (let y = floor - step; y > 0; y -= step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(width, Math.round(y) + 0.5) }
  ctx.stroke()
  ctx.fillStyle = '#1a222c'
  ctx.fillRect(0, floor, width, height - floor)
}

export function drawGround(ctx: CanvasRenderingContext2D, layout: StageLayout, cell: number, camera: number, room: Backdrop | null, home: number): void {
  if (room) drawRoom(ctx, layout, cell, camera, room, home)
  else drawGrid(ctx, layout, cell, camera)
  ctx.fillStyle = '#2b3746'
  ctx.fillRect(0, layout.floor, layout.width, 2)
}

/** The hands on a body, each in front of the one before. They are as large as the body is drawn, and turn with it. */
export function drawHands(ctx: CanvasRenderingContext2D, body: StageBody, scale: number, parts: readonly CharacterPart[], arts: ReadonlyMap<string, CharacterArt>, alpha: number, layout: StageLayout, camera: number): void {
  for (const { character, at: [x, y], facing } of parts) {
    const art = arts.get(character)
    if (!art) continue
    drawBody(ctx, { ...body, x: body.x + x * scale * body.facing, y: body.y + y * scale, facing: facing ? body.facing === 1 ? -1 : 1 : body.facing,
      fighter: { ...body.fighter, settings: {} } }, { ...art, scale }, { state: null, art: art.base, frame: 0, alpha }, layout, camera)
  }
}

/** What a body holds in the cut on show; `alpha` under 1 when the game itself does not show it. */
export interface InHand { weapon: Weapon; hand: HandFrame | null | undefined; alpha: number }

export function drawBody(ctx: CanvasRenderingContext2D, body: StageBody, art: CharacterArt, picture: Picture, { floor, zoom, flatShadows }: StageLayout, camera: number, held?: InHand | null): void {
  const x = Math.round(body.x * zoom - camera)
  if (body.fighter.settings.shadow && picture.alpha > 0) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
    ctx.beginPath()
    const { rx, ry } = previewShadow(art, flatShadows)
    ctx.ellipse(x, floor, rx * zoom, ry * zoom, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const { motion, bitmap, feet } = picture.art
  const { frameWidth, frameHeight } = motion.sheet
  const scale = zoom * art.scale
  ctx.save()
  const t = body.tremor
  ctx.translate(x + (t ? tremorAt(t.amount, t.age, t.duration) * zoom : 0), Math.round(floor + body.y * zoom))
  ctx.scale(body.facing * scale, scale)
  ctx.globalAlpha = picture.alpha
  ctx.imageSmoothingEnabled = scale < 1
  smoothSheet(ctx, motion.sheet)
  if (body.flashMs > 0) ctx.filter = 'brightness(1.3) sepia(1) saturate(6) hue-rotate(-40deg)'
  ctx.translate(-Math.floor(frameWidth / 2), -feet)
  const drawHeld = (): void => {
    if (!held?.hand) return
    ctx.globalAlpha = picture.alpha * held.alpha
    drawWeapon(ctx, held.weapon, held.hand)
    ctx.globalAlpha = picture.alpha
  }
  drawEquipped(bitmap, !!held, held?.hand?.layer,
    image => ctx.drawImage(image, picture.frame * frameWidth, 0, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight), drawHeld)
  ctx.restore()
}

/** Where attacks hit right now, and shots in the air. */
export function drawAttacks(ctx: CanvasRenderingContext2D, world: StageWorld, { floor, zoom }: StageLayout, camera: number): void {
  const px = (x: number): number => x * zoom - camera, py = (y: number): number => floor + (y - COMBAT_FLOOR) * zoom
  ctx.fillStyle = 'rgba(255, 179, 92, 0.28)'
  ctx.strokeStyle = 'rgba(255, 179, 92, 0.8)'
  ctx.lineWidth = 1.5
  const circle = (x: number, y: number, radius: number): void => { ctx.beginPath(); ctx.arc(px(x), py(y), radius * zoom, 0, Math.PI * 2); ctx.fill(); ctx.stroke() }
  for (const { state, skill, scene, durations } of [...world.hero.casts, ...world.enemy.casts]) {
    for (const shape of state.attackShapes ?? []) {
      if (shape.kind === 'circle') continue
      ctx.beginPath()
      shape.corners.forEach((corner, index) => { if (index === 0) ctx.moveTo(px(corner.x), py(corner.y)); else ctx.lineTo(px(corner.x), py(corner.y)) })
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    const radius = deliveryOf(skill)?.radius ?? 4, height = world.view === 'top' ? skill.combat?.shotHeight ?? 0 : 0
    for (const shot of state.shots) circle(shot.x, shot.y - height, radius)
    ctx.save()
    ctx.translate(-camera, floor - COMBAT_FLOOR * zoom)
    ctx.scale(zoom, zoom)
    drawWarning(ctx, warnShapes(state, scene, skill, durations, world.view), state.time)
    ctx.restore()
  }
}
