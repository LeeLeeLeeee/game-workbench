import type { RoomImage } from '../../../shared/maker/roomGround'
import { talkRows, type MapTalk } from '../../../shared/maker/map'

/** Writes one line of what a character says. An emptied line goes; with none left it says nothing. The same talk when nothing changed. */
export function withLine(talk: MapTalk | undefined, at: number, text: string): MapTalk | undefined {
  const line = text.trim(), lines = talk?.lines ?? []
  if (line === (lines[at] ?? '')) return talk
  const next = line ? [...lines.slice(0, at), line, ...lines.slice(at + 1)] : lines.filter((_, index) => index !== at)
  if (!next.length) return
  if (!talk?.lineMotions) return { ...talk, lines: next }
  const lineMotions = talkRows(talk)
  lineMotions.splice(at, 1, ...line ? [{ ...lineMotions[at], line, motion: lineMotions[at]?.motion ?? null }] : [])
  return { ...talk, lines: next, lineMotions }
}

/** As _face in room_talk.gd: a square from the top of the painted picture, centred on its head. */
export function talkFace(image: RoomImage): RoomImage | null {
  const painted = (top: number, bottom: number) => {
    let [x0, y0, x1, y1] = [image.width, bottom, 0, top]
    for (let y = top; y < bottom; y++) for (let x = 0; x < image.width; x++) {
      if (!image.data[(y * image.width + x) * 4 + 3]) continue
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1)
    }
    return { x0, y0, x1, y1 }
  }
  const body = painted(0, image.height)
  if (body.x1 <= body.x0) return null
  const [width, height] = [body.x1 - body.x0, body.y1 - body.y0]
  const head = painted(body.y0, body.y0 + Math.ceil(height / 4))
  const side = Math.min(width, height, 56)
  const middle = head.x0 + Math.floor((head.x1 - head.x0) / 2)
  const left = Math.max(body.x0, Math.min(middle - Math.floor(side / 2), body.x1 - side))
  const data = new Uint8Array(side * side * 4)
  for (let y = 0; y < side; y++) {
    const from = ((body.y0 + y) * image.width + left) * 4
    data.set(image.data.subarray(from, from + side * 4), y * side * 4)
  }
  return { width: side, height: side, data }
}

export type AfterSlot = 'idle' | 'move' | 'speakerIdle'

/** Only the changed slots carry over. A different player may have motions with identical names. */
export function afterLine(talk: MapTalk, at: number, player: string | undefined, slot: AfterSlot, value: string): MapTalk {
  const list = talkRows(talk)
  const row = { ...list[at] }
  const after = { ...row.after }
  if (slot === 'speakerIdle') {
    if (value) after.speakerIdle = value
    else delete after.speakerIdle
  } else if (player) {
    const hero = after.hero?.asset === player ? { ...after.hero } : { asset: player }
    if (value) hero[slot] = value
    else delete hero[slot]
    if (hero.idle || hero.move) after.hero = hero
    else delete after.hero
  }
  if (after.hero || after.speakerIdle) row.after = after
  else delete row.after
  list[at] = row
  if (list.some(r => r.motion || r.bubble || r.heroMotion || r.speakerMotion || r.after)) return { ...talk, lineMotions: list }
  const { lineMotions, ...plain } = talk
  return plain
}
