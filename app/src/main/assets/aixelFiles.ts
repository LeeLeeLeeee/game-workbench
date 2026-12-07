import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { AixelFileState, AixelImageRef } from '../../shared/aixelImport'
import { readImage, safeRegistrationPath } from './registrationOutput'

export const picturePath = (maker: string, hash: string) => maker + '/pictures/' + hash + '.png'

export function existingPaths(root: string, prefix = ''): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    if (!safeRegistrationPath(entry.name) || entry.name.startsWith('.')) return []
    const path = prefix + entry.name.normalize('NFC')
    if (entry.isFile()) return [path]
    return entry.isDirectory() ? existingPaths(join(root, entry.name), path + '/') : []
  }).sort()
}

export function comparison(base: string | null, game: string | null, bundle: string | null, oldBundle = base): AixelFileState {
  if (bundle === null && (base !== null || oldBundle !== null)) return 'bundle-removed'
  if (game === bundle) return 'unchanged'
  if (bundle === oldBundle) return game === base ? 'unchanged' : 'game-changed'
  if (game !== base) return 'both-changed'
  return game === null && oldBundle === null ? 'bundle-added' : 'bundle-changed'
}

export function picture(bytes: Buffer | null | undefined, path: string, count: number | null) {
  if (!bytes) return null
  try {
    const png = readImage(bytes, path)
    const frameCount = count && png.width % count === 0 ? count : 1
    return { png, ref: { path, frameCount, frameWidth: png.width / frameCount, frameHeight: png.height } satisfies AixelImageRef }
  } catch { return null }
}

export function comparePixels(base: ReturnType<typeof picture>, game: ReturnType<typeof picture>, next: ReturnType<typeof picture>) {
  if (!base) return null
  const pictures = [base, game, next]
  const width = Math.max(...pictures.map(p => p?.png.width ?? 0))
  const height = Math.max(...pictures.map(p => p?.png.height ?? 0))
  const counts = { game: 0, bundle: 0, overlap: 0 }
  function cell(picture: (typeof pictures)[number], x: number, y: number) {
    const png = picture?.png
    return png && x < png.width && y < png.height ? png.data.readUInt32BE((y * png.width + x) * 4) : -1
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const original = cell(base, x, y)
      const local = original !== cell(game, x, y)
      const incoming = original !== cell(next, x, y)
      if (local) counts.game++
      if (incoming) counts.bundle++
      if (local && incoming) counts.overlap++
    }
  }
  return counts
}

export function samePixels(first: ReturnType<typeof picture>, second: ReturnType<typeof picture>) {
  return first && second && first.png.width === second.png.width && first.png.height === second.png.height &&
    first.png.data.equals(second.png.data)
}
