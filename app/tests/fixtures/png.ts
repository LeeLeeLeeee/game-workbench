import { PNG } from 'pngjs'

export function fixturePng(width: number, height: number, draw: (data: Buffer) => void): Buffer {
  const png = new PNG({ width, height })
  draw(png.data)
  return PNG.sync.write(png)
}
