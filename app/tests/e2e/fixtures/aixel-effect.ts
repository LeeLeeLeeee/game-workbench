import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'

export function publishEffect(
  library: string, libraryId: string, assetId: string, name: string,
  exportVersion: number, frameWidth: number, frameCount: number
): string {
  const folder = join(library, 'exports', assetId)
  const frameHeight = 12
  const png = new PNG({ width: frameWidth * frameCount, height: frameHeight })
  for (let frame = 0; frame < frameCount; frame++) {
    for (let y = 2; y < 10; y++) {
      for (let x = 2; x < frameWidth - 2; x++) {
        if (Math.abs(x - frameWidth / 2) + Math.abs(y - 6) > 3 + frame) continue
        const center = Math.abs(x - frameWidth / 2) + Math.abs(y - 6) < 2
        png.data.set(center ? [170, 222, 255, 255] : [44, 99, 170, 255], (y * png.width + frame * frameWidth + x) * 4)
      }
    }
  }
  const files = {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'effect', palette: { file: null, colors: ['#2c63aa', '#aadeff'] } })),
    'effect.json': Buffer.from(JSON.stringify({ sheet: { file: 'sheet.png', frameWidth, frameHeight, frameCount,
      durations: Array.from({ length: frameCount }, (_, index) => 100 + index * 20), loop: true, anchor: { x: 0, y: 0 } } })),
    'sheet.png': PNG.sync.write(png)
  }
  mkdirSync(folder, { recursive: true })
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(folder, path), bytes)
  writeFileSync(join(folder, 'export.json'), JSON.stringify({
    version: 2, libraryId, assetId, exportVersion, kind: 'effect', name, profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, createHash('sha256').update(bytes).digest('hex')]))
  }))
  return folder
}

export function publishLayeredEffect(library: string, libraryId: string, assetId: string): string {
  const folder = join(library, 'exports', assetId)
  const name = '불기둥'
  const layer = (id: string, order: number, lasts: 'once' | { ms: number }, blend: 'normal' | 'add', x: number) => ({
    id, style: 'sheet', sheet: { file: `layers/${id}.png`, frameWidth: 8, frameHeight: 8, frameCount: 2,
      durations: [200, 280], loop: lasts !== 'once', anchor: { x, y: 15 } },
    order, lasts, ...(blend === 'add' && { blend }), trigger: 'inherit', delayMs: 0, follow: 'world', offsetX: 0, offsetY: 0, scale: 1
  })
  const layers = [layer('rune', -1, { ms: 3000 }, 'add', -12), layer('flash', 1, 'once', 'normal', 20)]
  const png = (rgba: number[]) => {
    const sheet = new PNG({ width: 16, height: 8 })
    for (let index = 0; index < sheet.data.length; index += 4) sheet.data.set(rgba, index)
    return PNG.sync.write(sheet)
  }
  const files = {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'effect', palette: { file: null, colors: ['#f000f2', '#00ff00'] } })),
    'effect.json': Buffer.from(JSON.stringify({ version: 2, id: 'pillar', name, layers })),
    'layers/rune.png': png([240, 0, 242, 255]),
    'layers/flash.png': png([0, 255, 0, 255])
  }
  mkdirSync(join(folder, 'layers'), { recursive: true })
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(folder, path), bytes)
  writeFileSync(join(folder, 'export.json'), JSON.stringify({
    version: 2, libraryId, assetId, exportVersion: 1, kind: 'effect', name, profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, createHash('sha256').update(bytes).digest('hex')]))
  }))
  return folder
}
