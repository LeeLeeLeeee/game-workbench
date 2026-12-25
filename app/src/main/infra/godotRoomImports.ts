import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs'
import { join, posix } from 'node:path'
import { resolveInside } from './pathGuard'

function readResource(game: string, resource: string): Buffer | undefined {
  if (!resource.startsWith('res://')) return
  try { return readFileSync(resolveInside(game, resource.slice(6), { mustBeFile: true })) }
  catch { return undefined }
}

function quotedResource(value: string): string {
  // Workbench scenes and Godot's import sidecars both quote the resource path.
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed === 'string' && parsed.startsWith('res://')) return parsed
  } catch { /* Unreadable paths have no usable import. */ }
  return ''
}

function hasStaleTexture(game: string, png: string): boolean {
  const settings = readResource(game, png + '.import')?.toString('utf8')
  if (!settings) return false
  for (const [, value] of settings.matchAll(/^path(?:\.\w+)?\s*=\s*(".*")\s*$/gm)) {
    const texture = quotedResource(value)
    const base = texture.match(/^(res:\/\/\.godot\/imported\/[^/]+-[a-f0-9]{32})(?:\.\w+)?\.ctex$/i)?.[1]
    if (!base) continue
    try { resolveInside(game, texture.slice(6), { mustBeFile: true }) } catch { continue }
    const imported = readResource(game, base + '.md5')?.toString('utf8').match(/^source_md5="([a-f0-9]{32})"/im)?.[1]
    const source = readResource(game, png)
    return source !== undefined && createHash('md5').update(source).digest('hex') !== imported?.toLowerCase()
  }
  return false
}

function roomPngs(game: string, folder: string): string[] {
  try {
    const files = readdirSync(resolveInside(game, folder.slice(6), { mustExist: true }), { withFileTypes: true })
    return files.filter(file => file.isFile() && /\.png$/i.test(file.name)).map(file => folder + '/' + file.name)
  } catch { return [] }
}

function roomScenePngs(game: string, scene: string): string[] {
  if (!/^res:\/\/generated\/rooms\/[^/]+\/(?:published|\d+\/room)\.tscn$/.test(scene)) return []
  const text = readResource(game, scene)?.toString('utf8')
  if (!text) return []
  const mapFolder = text.match(/^map_folder\s*=\s*(".*")\s*$/m)?.[1]
  const folder = mapFolder ? quotedResource(mapFolder) : posix.dirname(scene)
  return folder ? [...roomPngs(game, folder), ...roomPngs(game, folder + '/pictures')] : []
}

/** Check only images in the room's output, where a usable Godot import can hide a newer PNG. */
export function roomSceneHasStaleImport(game: string, scene: string): boolean {
  return roomScenePngs(game, scene).some(png => hasStaleTexture(game, png))
}

/** Godot has not seen a sound added since its last import, and plays the game without it. One it could not read has its `.import` too. */
export function hasNewSound(game: string): boolean {
  try {
    const root = resolveInside(game, 'assets/sounds', { mustExist: true })
    return readdirSync(root, { recursive: true, encoding: 'utf8' })
      .some(file => /\.(?:wav|ogg)$/i.test(file) && !/(?:^|[\\/])\./.test(file) && !existsSync(join(root, file + '.import')))
  } catch { return false }
}

/** Godot may skip the source digest when modification times match to the second. */
export function markStaleRoomImports(game: string, scenes: readonly string[]): void {
  for (const png of new Set(scenes.flatMap(scene => roomScenePngs(game, scene)))) {
    if (!hasStaleTexture(game, png)) continue
    try {
      const sidecar = resolveInside(game, png.slice(6) + '.import', { mustBeFile: true })
      const { atime, mtimeMs } = statSync(sidecar)
      const nextSecond = (Math.floor(mtimeMs / 1000) + 1) * 1000
      utimesSync(sidecar, atime, new Date(Math.max(Date.now(), nextSecond)))
    } catch { /* Still let Godot scan if the sidecar was moved or could not be touched. */ }
  }
}
