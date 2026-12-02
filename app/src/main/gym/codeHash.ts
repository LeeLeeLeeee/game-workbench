import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const ignored = new Set(['.godot', '.workbench', 'addons', 'node_modules'])

/** Stable across checkouts and independent of the saved input's scene and map fingerprint. */
export async function gymCodeHash(game: string): Promise<string> {
  const hash = createHash('sha256')
  async function visit(dir: string, prefix: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true })
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      const name = prefix + entry.name
      const path = join(dir, entry.name)
      if (entry.isDirectory() && !ignored.has(entry.name)) await visit(path, name + '/')
      if (entry.isFile() && entry.name.endsWith('.gd')) {
        hash.update(JSON.stringify(name) + '\0')
        hash.update(createHash('sha256').update(await readFile(path)).digest())
      }
    }
  }
  await visit(game, '')
  return hash.digest('hex')
}
