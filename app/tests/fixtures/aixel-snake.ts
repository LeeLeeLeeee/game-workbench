// W219: a v4 character bundle as aixel writes it, over the `aixel-bundle` fixture's basis picture.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { MovementTrail, SnakeTrail, WalkTrail } from '../../src/shared/snakeTrail'
import fixture from './aixel-bundle/export.json'
import layout from './aixel-bundle/asset.json'

export const SNAKE_PARTS = ['head', 'body', 'tail'] as const
export type SnakePart = typeof SNAKE_PARTS[number]
export const SNAKE: SnakeTrail = { kind: 'snake', count: 9, head: { width: 32, height: 32, back: [2, 16] },
  body: { width: 20, height: 16, front: [18, 8], back: [2, 8] }, tail: { width: 20, height: 16, front: [18, 8] } }
/** Thighs in the head slot, shins in the tail slot. */
export const WALK: WalkTrail = { kind: 'walk', count: 4, stride: 24, body: { width: 32, height: 24 },
  head: { width: 16, height: 8, front: [1, 4], back: [14, 4] }, tail: { width: 18, height: 6, front: [1, 3], back: [16, 3] },
  legs: [{ hip: [24, 4], foot: [36, -14], bend: 1 }, { hip: [24, 19], foot: [36, 37], bend: -1 },
    { hip: [7, 4], foot: [-5, -14], bend: -1 }, { hip: [7, 19], foot: [-5, 37], bend: 1 }] }
export const SNAKE_ID = fixture.assetId
export const SNAKE_LIBRARY = fixture.libraryId

/** An oval; every pixel keeps `red`, so the first one tells the pictures apart. */
export function snakePicture(width: number, height: number, red: number, alpha = 255): Buffer {
  const png = new PNG({ width, height })
  for (let i = 0; i < width * height; i++) {
    const x = (i % width + 0.5) / width * 2 - 1, y = (Math.floor(i / width) + 0.5) / height * 2 - 1
    png.data.set([red, 150, 90, x * x + y * y <= 1 ? alpha : 0], i * 4)
  }
  return PNG.sync.write(png)
}

export interface SentSnake {
  /** null: 「기본 동작만 보내기」, an ordinary v2 character. */
  trail?: unknown
  red?: Partial<Record<SnakePart, number>>
  files?: Record<string, Buffer | null>
  version?: number
  motions?: Record<string, unknown>
  name?: string
  /** More of export.json, e.g. the game it was sent to. */
  manifest?: Record<string, unknown>
}

export function sendSnake(folder: string, basis: Buffer, exportVersion: number,
  { trail = SNAKE, red = {}, files = {}, version = trail === null ? 2 : 4, motions = {}, name = fixture.name, manifest = {} }: SentSnake = {}): void {
  const sizes = trail as MovementTrail | null
  const all: Record<string, Buffer | null> = { '기준그림.png': basis,
    'asset.json': Buffer.from(JSON.stringify({ ...layout, motions: { ...layout.motions, ...motions }, ...(trail === null ? {} : { trail }) })),
    ...(sizes ? Object.fromEntries(SNAKE_PARTS.map(part => [`trail-${part}.png`, snakePicture(sizes[part].width, sizes[part].height, red[part] ?? 10)])) : {}), ...files }
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const hashes: Record<string, string> = {}
  for (const [path, bytes] of Object.entries(all)) {
    if (!bytes) continue
    writeFileSync(join(folder, path), bytes)
    hashes[path] = sha256(bytes)
  }
  writeFileSync(join(folder, 'export.json'), JSON.stringify({ ...fixture, version, exportVersion, name, files: hashes,
    motions: { 기준그림: { ...fixture.motions.기준그림, ...(version === 1 ? {} : { cutIds: ['base'] }) },
      ...Object.fromEntries(Object.keys(motions).map(name => [name, { motionId: '11111111-2222-4333-8444-555555555555', cutIds: ['a'] }])) }, ...manifest }))
}

export const snakeRed = (file: string): number => PNG.sync.read(readFileSync(file)).data[0]
