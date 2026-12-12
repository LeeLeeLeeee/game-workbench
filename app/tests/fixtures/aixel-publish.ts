import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Writes an aixel export and its file hashes. */
export function publishAixelBundle(
  folder: string, libraryId: string, manifest: Record<string, unknown>, files: Record<string, Buffer>
): void {
  for (const [path, bytes] of Object.entries(files)) {
    const target = join(folder, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  writeFileSync(join(folder, 'export.json'), JSON.stringify({
    version: 2, libraryId, exportVersion: 1, profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false }, ...manifest,
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, createHash('sha256').update(bytes).digest('hex')]))
  }))
}
