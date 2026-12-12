import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let cache: Map<string, string> | undefined

export function startFixtureCache(): () => void {
  const sources = new Map<string, string>()
  cache = sources
  return () => {
    cache = undefined
    for (const source of sources.values()) rmSync(source, { recursive: true, force: true })
  }
}

export function copyPreparedFixture(
  key: readonly unknown[], destination: string, prepare: (path: string) => void
): void {
  if (!cache) {
    prepare(destination)
    return
  }
  const id = JSON.stringify(key)
  let source = cache.get(id)
  if (source === undefined) {
    source = mkdtempSync(join(tmpdir(), 'wb-fixture-'))
    cache.set(id, source)
    try {
      prepare(source)
    } catch (error) {
      cache.delete(id)
      rmSync(source, { recursive: true, force: true })
      throw error
    }
  }
  copyFixtureTree(source, destination)
}

/** Each test gets writable copies of files from the prepared tree. */
export function copyFixtureTree(source: string, destination: string): void {
  mkdirSync(destination, { recursive: true })
  const entries = readdirSync(source)
  if (entries.length === 0) return
  if (process.platform === 'darwin') {
    execFileSync('/bin/cp', ['-cRp', ...entries.map(entry => join(source, entry)), destination])
    return
  }
  for (const entry of entries) {
    cpSync(join(source, entry), join(destination, entry), {
      recursive: true, preserveTimestamps: true, verbatimSymlinks: true
    })
  }
}
