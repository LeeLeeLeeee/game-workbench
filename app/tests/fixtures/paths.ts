import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PathSnapshot, TimedPath } from '../../src/shared/paths'

export function writePathFixture(game: string, path: TimedPath): PathSnapshot {
  const dir = join(game, 'art/make/.paths', path.id)
  const bytes = JSON.stringify(path)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `v${path.revision}.json`), bytes)
  return { path, sha256: createHash('sha256').update(bytes).digest('hex') }
}
