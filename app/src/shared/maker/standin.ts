import type { RoomActorImage } from './room'

// @ is outside the names allowed for registered assets.
export const STANDIN_HERO = '@hero'
export const STANDIN_ENEMY = '@enemy'
export const isStandin = (id: unknown) => id === STANDIN_HERO || id === STANDIN_ENEMY
export const standinName = (id: string) => id === STANDIN_HERO ? '임시 주인공' : '임시 적'
export type StandinRect = [number, number, number, number, string]

/** The room and Godot paint the same rectangles, including the outline and direction marker. */
export function standin(id: string, height: number): RoomActorImage {
  const hero = id === STANDIN_HERO
  const width = Math.round(height * 0.3) * 2
  const data = new Uint8Array(width * height * 4)
  const rects: StandinRect[] = []
  const ink = '#182234'
  const color = hero ? '#38e2ee' : '#ff7956'
  const edge = Math.max(1, Math.round(height / 18))
  function rect(x: number, y: number, w: number, h: number, fill: string) {
    rects.push([x, y, w, h, fill])
    const rgb = parseInt(fill.slice(1), 16)
    const pixel = [rgb >> 16, rgb >> 8 & 255, rgb & 255, 255]
    for (let row = y; row < y + h; row++)
      for (let col = x; col < x + w; col++) data.set(pixel, (row * width + col) * 4)
  }
  rect(0, 0, width, height, ink)
  rect(edge, edge, width - 2 * edge, height - 2 * edge, color)
  rect(width / 2 - edge, 3 * edge, width / 2 + edge, 3 * edge, ink)
  rect(width / 2, 4 * edge, width / 2 - edge, edge, '#ffffff')
  const y = Math.floor(height * 0.7)
  rect(width / 2 - 2 * edge, y, 4 * edge, edge, ink)
  if (hero) rect(width / 2 - edge, y - edge, 2 * edge, 3 * edge, ink)
  return { image: { width, height, data }, standin: rects, displayName: standinName(id), role: hero ? 'player' : 'enemy',
    anchor: [width / 2, height], visibleBounds: { left: 0, right: width, height }, file: `assets/characters/${id}/base.png` }
}
