import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { PlayAddonState } from '../../shared/gymPlayConnection'

const runtime = 'addons/workbench_play'
export const addonBackups = '.workbench/addon-backups'
const histories = new Map<string, Map<string, Set<string>>>()

/** Git blob ids of every committed version of each add-on file, by path inside the add-on; empty without git. */
function committedVersions(source: string): Map<string, Set<string>> {
  const cached = histories.get(source)
  if (cached) return cached
  const versions = new Map<string, Set<string>>()
  try {
    const log = execFileSync('git', ['-C', source, 'log', '-m', '--format=', '--raw', '--no-abbrev', '--relative', '--', '.'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    for (const line of log.split('\n')) {
      const match = /^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t([^\t]+)$/.exec(line)
      if (!match) continue
      versions.set(match[3], (versions.get(match[3]) ?? new Set()).add(match[1]).add(match[2]))
    }
  } catch { /* Without the history every file that differs from the app counts as edited by the game. */ }
  histories.set(source, versions)
  return versions
}

const blobId = (content: Buffer) => createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')

/** `const LIGHT_API := 1` style markers: an edited file whose marker is missing or lower is still older than the app. */
function olderMarkers(mine: string, app: string): boolean {
  return [...app.matchAll(/^const (\w+_API) := (\d+)\r?$/gm)].some(([, name, version]) =>
    Number(mine.match(new RegExp(`^const ${name} := (\\d+)\\r?$`, 'm'))?.[1] ?? 0) < Number(version))
}

function addonFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return []
    const file = prefix + entry.name
    if (entry.isDirectory()) return addonFiles(join(dir, entry.name), `${file}/`)
    return entry.isFile() ? [file] : []
  }).sort()
}

/** A game add-on file, or null when missing; refuses links so reading and copying never leave the game folder. */
function gameFile(path: string): Buffer | null {
  let stat
  try { stat = lstatSync(path) } catch { return null }
  if (!stat.isFile()) throw new Error(`일반 파일이 아닌 애드온 파일이 있습니다: ${path}`)
  return readFileSync(path)
}

function gameFolder(path: string): 'missing' | 'folder' | 'other' {
  try { return lstatSync(path).isDirectory() ? 'folder' : 'other' } catch { return 'missing' }
}

/** How the game's addons/workbench_play compares with the app's (`source`). */
export function readPlayAddon(game: string, source: string): PlayAddonState {
  const target = join(game, runtime)
  if (gameFolder(target) === 'missing') return { installed: false, old: addonFiles(source), edited: [] }
  const history = committedVersions(source)
  const old: string[] = []
  const edited: string[] = []
  for (const file of addonFiles(source)) {
    const mine = gameFile(join(target, file))
    const app = readFileSync(join(source, file))
    if (!mine) old.push(file)
    if (!mine || mine.equals(app)) continue
    if (history.get(file)?.has(blobId(mine))) {
      old.push(file)
      continue
    }
    edited.push(file)
    if (olderMarkers(mine.toString('utf8'), app.toString('utf8'))) old.push(file)
  }
  return { installed: true, old, edited }
}

/**
 * Makes the game's add-on the app's: files that differ are first copied to a hidden folder in the game (Godot skips
 * folders starting with a dot, so no script is defined twice), then overwritten. Files only the game has stay.
 * Returns the backup folder relative to the game, or undefined when nothing was replaced.
 */
export function updatePlayAddon(game: string, source: string): string | undefined {
  const target = join(game, runtime)
  if (gameFolder(target) === 'other') throw new Error('게임 안의 실제 addons/workbench_play 폴더가 필요합니다.')
  const changed = addonFiles(source).map((file) => ({ file, mine: gameFile(join(target, file)) }))
    .filter(({ file, mine }) => !mine?.equals(readFileSync(join(source, file))))
  const replaced = changed.flatMap(({ file, mine }) => mine ? [{ file, mine }] : [])
  const backup = `${addonBackups}/workbench_play-${new Date().toISOString().replace(/[:.]/g, '-')}`
  for (const { file, mine } of replaced) {
    const path = join(game, backup, file)
    mkdirSync(dirname(path), { recursive: true })
    copyFileSync(join(target, file), path)
    if (!readFileSync(path).equals(mine)) throw new Error(`보관하지 못해 애드온을 바꾸지 않았습니다: ${file}`)
  }
  for (const { file } of changed) {
    mkdirSync(dirname(join(target, file)), { recursive: true })
    copyFileSync(join(source, file), join(target, file))
  }
  return replaced.length ? backup : undefined
}
