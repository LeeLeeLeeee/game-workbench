import type { RoomActorImage, RoomItemImage } from './room'

// @ is outside the names allowed for registered assets.
export const STANDIN_HERO = '@hero'
export const STANDIN_ENEMY = '@enemy'
export const STANDIN_ITEM = '@item'
export const isStandin = (id: unknown) => id === STANDIN_HERO || id === STANDIN_ENEMY
export const standinName = (id: string) => id === STANDIN_HERO ? '임시 주인공' : '임시 적'
export type StandinRect = [number, number, number, number, string]

/** The room and Godot paint the same rectangles. */
function drawing(width: number, height: number) {
  const data = new Uint8Array(width * height * 4)
  const rects: StandinRect[] = []
  function rect(x: number, y: number, w: number, h: number, fill: string) {
    rects.push([x, y, w, h, fill])
    const rgb = parseInt(fill.slice(1), 16)
    const pixel = [rgb >> 16, rgb >> 8 & 255, rgb & 255, 255]
    for (let row = y; row < y + h; row++)
      for (let col = x; col < x + w; col++) data.set(pixel, (row * width + col) * 4)
  }
  return { image: { width, height, data }, standin: rects, rect }
}

export function standinItem(): RoomItemImage {
  const { image, standin, rect } = drawing(16, 16)
  const rows = [1, 2, 2, 3, 8, 8, 7, 6, 5, 5, 6, 6, 6, 6, 5]
  rows.forEach((w, y) => {
    const gap = Math.max(0, y - 10)
    const fill = y < 6 ? '#fff59a' : '#ffcb35'
    for (const x of [8 - w, 8 + gap]) {
      rect(x, y, w - gap, 1, '#653448')
      if (w > gap + 1) rect(x + Number(x < 8), y, w - gap - 1, 1, fill)
    }
  })
  return { image, standin, displayName: '임시 아이템', anchor: [8, 16] }
}

export function standin(id: string, height: number): RoomActorImage {
  const hero = id === STANDIN_HERO
  const width = Math.max(2, Math.round(height * 0.3) * 2)
  const { image, standin, rect } = drawing(width, height)
  const ink = '#182234'
  const color = hero ? '#38e2ee' : '#ff7956'
  const actor: RoomActorImage = { image, standin, displayName: standinName(id), role: hero ? 'player' : 'enemy',
    anchor: [width / 2, height], visibleBounds: { left: 0, right: width, height }, file: `assets/characters/${id}/base.png` }
  if (height < 7) {
    rect(0, 0, width, height, color)
    return actor
  }
  const edge = Math.max(1, Math.round(height / 18))
  rect(0, 0, width, height, ink)
  rect(edge, edge, width - 2 * edge, height - 2 * edge, color)
  rect(width / 2 - edge, 3 * edge, width / 2 + edge, 3 * edge, ink)
  rect(width / 2, 4 * edge, width / 2 - edge, edge, '#ffffff')
  const y = Math.floor(height * 0.7)
  rect(width / 2 - 2 * edge, y, 4 * edge, edge, ink)
  if (hero) rect(width / 2 - edge, y - edge, 2 * edge, 3 * edge, ink)
  return actor
}
