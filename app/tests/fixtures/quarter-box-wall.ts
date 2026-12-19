import { wall } from './quarter-box-wall.json'
import { fixturePng } from './png'

/** A diagnostic set for import and crop tests. Red identifies the column, green the row. */
export function quarterBoxWallFiles() {
  const { tileSize, tileHeight, highHeight, columns, variants, shade } = wall
  function sheet(cols: number, rows: number, height: number) {
    const width = cols * tileSize
    return fixturePng(width, rows * height, data => {
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const at = ((row + 1) * height - tileHeight / 2) * width + col * tileSize + tileSize / 2
          data.set([col + 1, row + 1, 0, 255], 4 * at)
        }
      }
    })
  }
  return new Map([
    ['wall.json', Buffer.from(JSON.stringify(wall))],
    [wall.file, sheet(columns, variants.count * 2, highHeight + tileHeight)],
    [shade.file, sheet(shade.pieces.length, 1, tileHeight)]
  ])
}
