import { painted, trunkAt, trunkWidth, type BodySheet } from '../bodyBox'
import art from './art.json'
import { STATUS_END_MS, type SkillStatus, type StatusEffect, type StatusKind } from './status'

// Where every cell of a status goes on one cut of any character. status_look.gd has the same numbers and order, and its
// shader the same colours, so the app and the game show one picture. The same age always gives the same picture.
// Places are whole game px from the feet: +x right, +y down.

export type PieceName = keyof typeof art
export const STATUS_PIECES: Readonly<Record<PieceName, { kind: string; width: number; height: number; cuts: string[] }>> = art
export interface StatusPiece { name: PieceName; cut: number; x: number; y: number; flip: boolean }
/** `c`: which of the five colours, dark to light. */
export interface StatusDot { x: number; y: number; c: number }
export interface StatusLook { ground: StatusDot[]; back: StatusPiece[]; front: StatusPiece[]; burst: StatusDot[]; scatter: StatusDot[] }

const GROW_MS = 250

/** Numbers that look random and are the same in TypeScript, GDScript and the shader: 0 to just under 1. */
export function noise(a: number, b: number, c = 0): number {
  let n = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177) + 1013904223) >>> 0
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) >>> 0
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39) >>> 0
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296
}

export interface StatusFigure {
  /** The trunk, without a long weapon: its columns, `x1` not in it, and its first row. */
  x0: number; x1: number; top: number
  feet: number; width: number
  on: (x: number, y: number) => boolean
}

/** Null when nothing is drawn in this cut. */
export function statusFigure(sheet: BodySheet, frame: number): StatusFigure | null {
  const { frameWidth: width, frameHeight: height } = sheet, feet = Math.min(sheet.feet, height), at = painted(sheet, frame)
  const on = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && at(x, y)
  let left = width, right = -1, top = feet
  for (let y = 0; y < feet; y++) for (let x = 0; x < width; x++) if (on(x, y)) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y) }
  if (right < 0) return null
  const body = { ...sheet, feet }, wide = trunkWidth(body, right - left + 1 > feet - top, frame) ?? right - left + 1
  const trunk = trunkAt(body, frame, wide)
  return trunk && { x0: trunk.x, x1: trunk.x + wide, top: trunk.top, feet, width, on }
}

/** How high over the feet a status reaches, in px of the sheet. */
export function statusTop(sheet: BodySheet, frame: number, cover: number): number {
  const body = statusFigure(sheet, frame)
  return body ? (body.feet - body.top) * cover / 100 : 0
}

/** A whole body may not flash more than three times a second (WCAG 2.3.1): three of these are one flash. */
const SHOCK_MS = 120

/** Two ages with the same key colour the body the same, so a painted cut can be kept. */
export function bodyColourKey(body: StatusFigure, { kind: own, cover, effect }: Pick<SkillStatus, 'kind' | 'cover' | 'effect'>, age: number): string {
  const kind = effect ? effect.colour : own
  const grown = Math.min(1, age / GROW_MS), beat = kind === 'fire' ? Math.floor(age / 110) : kind === 'shock' ? Math.floor(age / SHOCK_MS) % 3 : 0
  return `${kind}:${cover}:${Math.ceil((body.feet - body.top) * cover / 100 * grown)}:${grown === 1}:${beat}`
}

/** The colour a painted cell of the body gets, or -1 to keep its own. `r`, `g`, `b`: 0–255. */
export function bodyColour(body: StatusFigure, status: Pick<SkillStatus, 'kind' | 'cover' | 'effect'>, age: number, x: number, y: number, r: number, g: number, b: number): number {
  const { kind, cover } = status, all = cover === 100 && age >= GROW_MS
  const reach = (body.feet - body.top) * cover / 100 * Math.min(1, age / GROW_MS)
  if (!all && body.feet - 1 - y >= reach - Math.floor(noise(x, 1) * 5)) return -1
  const light = r * 30 + g * 59 + b * 11, i = Math.min(4, Math.floor(light * 62 / 255000))
  if (kind === 'poison' || status.effect) return i
  if (kind === 'shock') {
    const beat = Math.floor(age / SHOCK_MS) % 3
    return beat === 2 ? -1 : beat === 1 ? 4 - i : Math.min(4, i + 1)
  }
  const edge = !body.on(x - 1, y) || !body.on(x + 1, y) || !body.on(x, y - 1)
  if (kind === 'ice') return Math.min(4, i + (edge && light > 3060 ? 1 : 0))
  const spark = noise(x, y, Math.floor(age / 110))
  return edge && spark > 0.35 ? 3 : Math.min(4, i + (spark > 0.93 ? 2 : 0))
}

/** Half of the places are for 100%, the other half for what is over it. They never move while the strength is pulled. */
const shown = (k: number, seed: number, strength: number): boolean => noise(k, seed, 7) * 100 < strength - (k % 2 ? 100 : 0)
const round = (value: number): number => Math.floor(value + 0.5)
const part = (value: number): number => value - Math.floor(value)
const wrap = (value: number, by: number): number => (value % by + by) % by

const ICE_ORDER = [1, 3, 0, 2, 3, 1, 2, 0, 3, 1]
const ICE_HIGH = [34, 26, 21, 12]
/** Bodies lower than this would be lost under the pieces, so they get fewer in front. The usual hero is 84 high. */
const LITTLE = 45
const USUAL = 84

/** How the character stands, in px of the sheet from its feet, not turned. It keeps the ice and the ground still while the cuts change. */
export interface StatusStand { middle: number; wide: number; tall: number }
export const standOf = (body: StatusFigure, left: number): StatusStand =>
  ({ middle: left + (body.x0 + body.x1) / 2, wide: body.x1 - body.x0, tall: body.feet - body.top })

/** Where the effect of a status is put, in whole game px from the feet. */
export const statusEffectSpot = ({ middle, tall }: StatusStand, flip: boolean, scale: number, at: StatusEffect['at']): { x: number; y: number } =>
  ({ x: round((flip ? -middle : middle) * scale), y: at === 'feet' ? 0 : round(-tall * scale / 2) })

export interface StatusPlace {
  /** Where the feet are in the sheet: its left edge from them, in px of the sheet. */
  left: number
  flip: boolean
  scale: number
  age: number
  /** Since it was over. */
  ended?: number
  /** Without it the cut on show counts as standing. */
  stand?: StatusStand
}

export function statusLook(body: StatusFigure, status: SkillStatus, { left, flip, scale, age, ended, stand }: StatusPlace): StatusLook {
  const look: StatusLook = { ground: [], back: [], front: [], burst: [], scatter: [] }
  const { kind, layers } = status
  const atX = (x: number): number => (flip ? left + body.width - x - 0.5 : left + x + 0.5) * scale
  const middle = (atX(body.x0) + atX(body.x1 - 1)) / 2, wide = (body.x1 - body.x0) * scale, tall = (body.feet - body.top) * scale
  if (ended !== undefined) {
    if (layers.attach.on && ended < STATUS_END_MS) burst(look, kind, layers.attach.strength, middle, wide, tall, ended)
    return look
  }
  const reach = tall * status.cover / 100 * Math.min(1, age / GROW_MS)
  const base = stand ? { middle: (flip ? -stand.middle : stand.middle) * scale, wide: stand.wide * scale, tall: stand.tall * scale } : { middle, wide, tall }
  const little = base.tall < LITTLE, size = Math.min(2.5, Math.max(0.4, base.tall / USUAL))
  if (layers.ground.on) ground(look, kind, layers.ground.strength, base.middle, base.wide, age)
  if (layers.scatter.on) scatter(look, kind, layers.scatter.strength * size, base.middle, base.wide, base.tall, age)
  if (!layers.attach.on) return look

  const { strength } = layers.attach
  const row = (high: number): number => body.feet - 1 - Math.floor(high / scale)
  /** The outermost painted cell of the trunk in this row; `side` is on the sheet. */
  const edge = (side: number, y: number): number => {
    for (let i = 0; i < body.x1 - body.x0; i++) {
      const x = side < 0 ? body.x0 + i : body.x1 - 1 - i
      if (body.on(x, y)) return x
    }
    return -1
  }
  const column = (offset: number): number => Math.floor((body.x0 + body.x1) / 2 + offset / scale)
  const outward = (side: number): number => flip ? -side : side

  if (kind === 'fire') {
    const cut = (k: number, seed: number): number => Math.floor((age + noise(k, seed, 2) * 480) / 80) % 6
    const put = (k: number, seed: number, x: number, high: number): void => {
      // The root is in the body and two of three are behind it, so it is the body that burns.
      (!little && wrap(k >> 1, 3) === 0 ? look.front : look.back).push({ name: 'flame', cut: cut(k, seed), x: x - 8, y: round(-high) - 19, flip: noise(k, seed, 3) < 0.5 })
    }
    for (const side of [-1, 1]) for (let k = 0; ; k++) {
      const high = 2 + k * 3.5 + noise(k, side, 1) * 4
      if (high >= reach) break
      const x = shown(k, side, strength) ? edge(side, row(high)) : -1
      if (x >= 0) put(k, side, round(atX(x)) + outward(side) * -2, high)
    }
    for (let k = -Math.floor(wide / 7); k <= Math.floor(wide / 7); k++) {
      const x = column(k * 3.5)
      if (x < body.x0 || x >= body.x1 || !shown(k, 5, strength)) continue
      let y = 0
      while (y < body.feet && !body.on(x, y)) y++
      const high = (body.feet - y) * scale
      if (y < body.feet && high < reach) put(k, 5, round(atX(x)), high)
    }
  }
  if (kind === 'ice') {
    const most = Math.floor((base.wide / 2 + 6) / 3.5)
    for (let k = -most; k <= most; k++) {
      if (!shown(k, 11, strength) || age < 40 + noise(k, 11, 1) * 160) continue
      const want = ICE_ORDER[wrap(k >> 1, 10)], cut = ICE_HIGH[want] > base.tall * Math.min(50, status.cover) / 100 ? 3 : want
      const piece: StatusPiece = { name: 'ice', cut, x: round(base.middle + k * 3.5) - 7, y: 2 - wrap(k, 2) - 36, flip: k < 0 && (cut === 1 || cut === 2) }
      ;(cut === 0 || little && wrap(k >> 1, 2) === 1 ? look.back : look.front).push(piece)
    }
    for (let k = -Math.floor(wide / 10); k <= Math.floor(wide / 10); k++) {
      const x = column(k * 5)
      if (x < body.x0 || x >= body.x1 || !shown(k, 12, strength) || age < 150 + noise(k, 12, 1) * 100) continue
      const last = body.feet - Math.floor((body.feet - body.top) * 0.32)
      for (let y = body.feet - Math.floor((body.feet - body.top) * 0.9); y < last; y++) {
        // Only under a part five cells wide with nothing right below it; elsewhere it seems to hang in the air.
        if (![-2, -1, 0, 1, 2].every((i) => body.on(x + i, y)) || [1, 2, 3].some((i) => body.on(x, y + i))) continue
        const high = (body.feet - y) * scale
        if (high < reach && high >= 16) look.front.push({ name: 'icicle', cut: wrap(k, 3), x: round(atX(x)) - 6, y: round(-high) - 1, flip: wrap(k, 4) < 2 })
        break
      }
    }
  }
  if (kind === 'poison') {
    for (const side of [-1, 1]) for (let k = 0; ; k++) {
      const high = tall * 0.2 + k * 6.5 + noise(k, side, 21) * 4
      if (high >= reach) break
      const x = high >= 18 && shown(k, side + 20, strength) ? edge(side, row(high)) : -1
      if (x >= 0) look.front.push({ name: 'drip', cut: Math.floor((age + noise(k, side, 22) * 660) / 110) % 6, x: round(atX(x)) - outward(side) * 2 - 5, y: round(-high) - 1, flip: noise(k, side, 23) < 0.5 })
    }
    for (let i = 0; i < Math.max(1, round(wide * tall * strength / 57800)); i++) {
      const time = age + noise(i, 24) * 1200, cut = Math.floor(time / 100) % 12, turn = Math.floor(time / 1200)
      const x = body.x0 + Math.floor((body.x1 - body.x0) * noise(i, 25, turn)), high = tall * (0.15 + 0.5 * noise(i, 26, turn))
      if (cut < 5 && high < reach && body.on(x, row(high))) look.front.push({ name: 'bubble', cut, x: round(atX(x)) - 5, y: round(-high) - 6, flip: false })
    }
  }
  if (kind === 'shock') {
    const beat = Math.floor(age / 70)
    for (let i = 0; i < Math.max(1, round(strength * 0.03 * (little ? 0.4 : Math.max(1, size)))); i++) {
      const high = noise(i, 31, beat) * reach, x = noise(i, 32, beat) < 0.25 ? -1 : edge(noise(i, 33, beat) < 0.5 ? -1 : 1, row(high))
      if (x < 0) continue
      const cut = little ? 3 : Math.floor(noise(i, 34, beat) * 4), box = drawnBox('bolt', cut)
      look.front.push({ name: 'bolt', cut, x: round(atX(x)) - Math.floor((box.x0 + box.x1) / 2), y: Math.min(-box.y1, round(-high) - Math.floor((box.y0 + box.y1) / 2)), flip: noise(i, 35, beat) < 0.5 })
    }
  }
  return look
}

const boxes = new Map<string, { x0: number; y0: number; x1: number; y1: number }>()
function drawnBox(name: PieceName, cut: number): { x0: number; y0: number; x1: number; y1: number } {
  const key = `${name}:${cut}`, known = boxes.get(key)
  if (known) return known
  const { width, height, cuts } = STATUS_PIECES[name], box = { x0: width, y0: height, x1: 0, y1: 0 }
  for (let i = 0; i < width * height; i++) {
    if (cuts[cut][i] === '.') continue
    const x = i % width, y = Math.floor(i / width)
    box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x + 1); box.y1 = Math.max(box.y1, y + 1)
  }
  boxes.set(key, box)
  return box
}

const GROUND: Record<StatusKind, [number, number, number]> = { ice: [3, 2, 1], fire: [3, 2, 2], poison: [2, 1, 1], shock: [2, 1, 1] }

function ground(look: StatusLook, kind: StatusKind, strength: number, middle: number, wide: number, age: number): void {
  const across = (wide / 2 + 9) * strength / 100 * Math.min(1, age / GROW_MS), to = Math.floor(across), centre = round(middle)
  for (let y = -3; y <= 3; y++) for (let x = -to; x <= to; x++) {
    const far = x * x / (across * across) + y * y / 12
    if (far < 0.6 || far < 1 && wrap(x + y, 2) === 1) look.ground.push({ x: centre + x, y, c: GROUND[kind][far < 0.3 ? 0 : far < 0.7 ? 1 : 2] })
  }
}

function scatter(look: StatusLook, kind: StatusKind, strength: number, middle: number, wide: number, tall: number, age: number): void {
  const put = (x: number, y: number, c: number): void => { look.scatter.push({ x, y, c }) }
  for (let i = 0; i < round(16 * strength / 100); i++) {
    const p = part(age / 1000 * (0.3 + noise(i, 40) * 0.4) + noise(i, 41))
    const sway = (Math.abs(part(age / 3140 + noise(i, 43)) * 2 - 1) * 2 - 1) * 4
    const x = round(middle + (noise(i, 42) - 0.5) * (wide + 44) + sway)
    if (kind === 'ice') {
      const y = round(-tall - 12 + p * (tall + 10)), c = p < 0.5 ? 4 : 3
      put(x, y, c)
      if (i % 3 === 0) { put(x - 1, y, c); put(x + 1, y, c); put(x, y - 1, c); put(x, y + 1, c) }
    } else if (kind === 'fire') {
      const y = round(-10 - p * (tall + 34))
      put(x, y, p < 0.4 ? 4 : p < 0.75 ? 3 : 1)
      if (p < 0.5) put(x, y + 1, 2)
    } else if (kind === 'poison') {
      const y = round(-p * (tall + 16))
      if (p < 0.9) { put(x - 1, y, 3); put(x + 1, y, 3); put(x, y - 1, 4); put(x, y + 1, 2) }
    } else if (noise(i, 45, Math.floor(age / 70)) > 0.4) {
      const y = round(-tall * noise(i, 44, Math.floor(age / 100)))
      put(x, y, 4); put(x + 1, y, 2)
    }
  }
}

function burst(look: StatusLook, kind: StatusKind, strength: number, middle: number, wide: number, tall: number, ended: number): void {
  const e = ended / 1000
  for (let i = 0; i < round(60 * strength / 100); i++) {
    if (noise(i, 50) <= ended / STATUS_END_MS) continue
    const x = round(middle + wide * (noise(i, 51) - 0.5) + (noise(i, 52) - 0.5) * 110 * e)
    const y = Math.min(0, round(-tall * noise(i, 53) - (kind === 'fire' || kind === 'poison' ? 50 : 34) * e + (kind === 'ice' ? 170 * e * e : 0)))
    const c = kind === 'fire' ? i % 2 : 1 + i % 4
    look.burst.push({ x, y, c }, { x: x + 1, y, c }, { x, y: y - 1, c })
    if (kind === 'ice') look.burst.push({ x: x + 1, y: y - 1, c: 4 })
  }
}
