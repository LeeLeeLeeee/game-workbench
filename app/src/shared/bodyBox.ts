import { MAX_BOX, type CombatView, type FrameBox } from './play/types'

/** One sheet: RGBA pixels of equal cells side by side, and the row its character stands on. */
export interface BodySheet { data: Uint8Array | Uint8ClampedArray; frameWidth: number; frameHeight: number; frameCount: number; feet: number }

const BODY_BOX_ID = 'body'
/** The boxes made from the picture on a first import, also after they were pulled to another size. */
export const areBodyBoxes = (boxes: unknown): boxes is FrameBox[] => Array.isArray(boxes) && boxes.length > 0 &&
  boxes.every((box: { id?: unknown } | null) => typeof box?.id === 'string' && /^body(-\d+)?$/.test(box.id))

function runs(length: number, on: (index: number) => boolean): [number, number][] {
  const found: [number, number][] = []
  for (let i = 0, start = -1; i <= length; i++) {
    if (i < length && on(i)) { if (start < 0) start = i }
    else if (start >= 0) { found.push([start, i]); start = -1 }
  }
  return found
}

export const painted = (sheet: BodySheet, frame: number) => (x: number, y: number): boolean =>
  sheet.data[(y * sheet.frameWidth * sheet.frameCount + frame * sheet.frameWidth + x) * 4 + 3] !== 0

/** Painted pixels in each column above the feet. */
function columns(sheet: BodySheet, frame: number): number[] {
  const on = painted(sheet, frame)
  return Array.from({ length: sheet.frameWidth }, (_, x) => {
    let count = 0
    for (let y = 0; y < sheet.feet; y++) if (on(x, y)) count++
    return count
  })
}

/** How wide the trunk is: the full columns in the middle of the standing picture. A spear, a scarf or a hat's brim is a few thin or short columns. */
export function trunkWidth(sheet: BodySheet, long: boolean, frame = 0): number | null {
  const count = columns(sheet, frame), on = painted(sheet, frame)
  const top = Array.from({ length: sheet.feet }, (_, y) => y).find((y) => count.some((_, x) => on(x, y)))
  if (top === undefined) return null
  // Opening: what is narrower than a tenth of the height does not count.
  const half = Math.floor(Math.max(1, Math.round((sheet.feet - top) * 0.1)) / 2)
  const near = (list: number[], x: number): number[] => list.slice(Math.max(0, x - half), x + half + 1)
  const low = count.map((_, x) => Math.min(...near(count, x))), full = low.map((_, x) => Math.max(...near(low, x)))
  // A body on four legs or lying along the floor is thinner at its belly, neck and tail.
  const least = Math.max(1, Math.max(...full) * (long ? 0.3 : 0.5))
  const found = runs(full.length, (x) => full[x] >= least)
  if (!found.length) return null
  if (long) return found.at(-1)![1] - found[0][0]
  const total = full.reduce((sum, value) => sum + value, 0)
  let sum = 0
  const middle = full.findIndex((value) => (sum += value) >= total / 2)
  const [from, to] = found.find(([start, end]) => start <= middle && middle < end) ??
    found.reduce((a, b) => Math.min(...b.map((x) => Math.abs(x - middle))) < Math.min(...a.map((x) => Math.abs(x - middle))) ? b : a)
  return to - from
}

/** The trunk in one frame: where it stands, and the first row that is wider than a feather or a raised weapon. */
export function trunkAt(sheet: BodySheet, frame: number, width: number): { x: number; top: number } | null {
  const count = columns(sheet, frame), on = painted(sheet, frame)
  let x = 0, most = -1
  for (let from = 0, sum = count.slice(0, width).reduce((a, b) => a + b, 0); from + width <= sheet.frameWidth; sum += (count[from + width] ?? 0) - count[from], from++) {
    if (sum > most) { most = sum; x = from }
  }
  if (most <= 0) return null
  const widest = (y: number): number => Math.max(0, ...runs(width, (i) => on(x + i, y)).map(([from, to]) => to - from))
  for (const least of [width * 0.35, 1]) for (let y = 0; y < sheet.feet; y++) if (widest(y) >= least) return { x, top: y }
  return null
}

/**
 * Where each motion can be hit, in px of the picture around its feet. All share the width of the standing body; the height
 * goes from the feet to the head of what is drawn, so a body that crouches or falls gets lower.
 */
export function bodyBoxes(standing: BodySheet, motions: ReadonlyMap<string, BodySheet>, long: boolean): Record<string, FrameBox[]> {
  const width = trunkWidth(standing, long)
  if (width === null) return {}
  return Object.fromEntries([...motions].flatMap(([name, sheet]) => {
    const boxes: FrameBox[] = []
    for (let frame = 0; frame < sheet.frameCount; frame++) {
      const own = Math.min(width, sheet.frameWidth), at = trunkAt(sheet, frame, own)
      if (!at) continue
      const x = Math.round(at.x - sheet.frameWidth / 2), y = at.top - sheet.feet, last = boxes.at(-1)
      // Frames that hardly differ share a box: fewer to pull by hand.
      if (last && last.to === frame - 1 && Math.abs(last.box.y - y) <= last.box.height * 0.1 && Math.abs(last.box.x - x) <= own * 0.15) { last.to = frame; continue }
      boxes.push({ id: boxes.length ? `${BODY_BOX_ID}-${boxes.length + 1}` : BODY_BOX_ID, from: frame, to: frame, box: { x, y, width: own, height: -y, groundY: sheet.feet } })
    }
    return boxes.length ? [[name, boxes]] : []
  }))
}

/** The box a character without one has from above (combat.gd `default-top`): 16px around the feet. */
const LEAST_ON_FLOOR = 16

/**
 * The same boxes in the game: at its scale, and for a hero a little smaller than the body, so a near miss is a miss. From above
 * hits are judged on the floor, so there it is the floor under the body: as wide as the trunk and half as deep, behind the feet's front.
 */
export function fitBodyBoxes(boxes: readonly FrameBox[], role: string | null, scale: number, view: CombatView): FrameBox[] {
  const part = role === 'player' ? 0.8 : 1
  if (view === 'top') {
    const { box, ...rest } = boxes[0], width = Math.max(LEAST_ON_FLOOR, Math.round(box.width * scale * part)), height = Math.max(LEAST_ON_FLOOR, Math.round(width / 2))
    return [{ ...rest, from: 0, to: boxes[boxes.length - 1].to, box: { ...box, x: -Math.round(width / 2), y: LEAST_ON_FLOOR / 2 - height, width, height, turn: false } }]
  }
  return boxes.map(({ box, ...rest }) => {
    const width = Math.max(1, Math.round(box.width * scale * part)), height = Math.max(1, Math.round(box.height * scale * part))
    return { ...rest, box: { ...box, x: Math.round((box.x + box.width / 2) * scale - width / 2), y: -height, width, height } }
  })
}

/** The boxes on a new sheet: each stays on its cuts, and a cut no box was made for takes the one before it, so no cut is missed. */
export function moveBodyBoxes(boxes: readonly FrameBox[], at: (frame: number) => number | null, frameCount: number): FrameBox[] {
  const of: (FrameBox | undefined)[] = Array.from({ length: frameCount })
  for (const box of boxes) for (let frame = box.from; frame <= box.to; frame++) {
    const next = at(frame)
    if (next !== null && next < frameCount) of[next] = box
  }
  let box = of.find((found) => found) ?? boxes[0]
  const moved: { source: FrameBox; from: number; to: number }[] = []
  for (let frame = 0; frame < frameCount; frame++) {
    box = of[frame] ?? box
    const last = moved.at(-1)
    if (last?.source === box) last.to = frame
    else moved.push({ source: box, from: frame, to: frame })
  }
  return moved.map(({ source, from, to }, index) => ({ ...source, id: index ? `${BODY_BOX_ID}-${index + 1}` : BODY_BOX_ID, from, to }))
}

/** With the row the character stands on, when its motion names one: otherwise it is the bottom of the cell, however tall that gets. */
export const standBodyBoxes = (boxes: readonly FrameBox[], groundY: number | undefined): FrameBox[] =>
  boxes.map(({ box: { groundY: _old, ...box }, ...rest }) => ({ ...rest, box: { ...box, ...(groundY !== undefined && { groundY }) } }))

/** Hurt boxes, the filled ones and a person's own, for a character whose game scale changes: they grow and shrink with the picture. */
export function scaleHurtboxes(boxes: readonly FrameBox[], ratio: number): FrameBox[] {
  const px = (value: number, least: number): number => Math.max(least, Math.min(MAX_BOX, Math.round(value * ratio)))
  return boxes.map(({ box, ...rest }) => ({ ...rest, box: { ...box, x: px(box.x, -MAX_BOX), y: px(box.y, -MAX_BOX), width: px(box.width, 1), height: px(box.height, 1) } }))
}
