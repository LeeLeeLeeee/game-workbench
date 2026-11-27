import assert from 'node:assert/strict'
import { cpSync, lstatSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { registrationPath } from '../../src/main/assets/registrationOutput'

export const registrationGameMaterials = [
  ['ink-archive', 'archive_floor'],
  ['ember-miner', 'mine_rock']
] as const

export function copyV1RegistrationGame(
  source: string, copy: string, asset: string, paths = ['art/make', 'assets/characters']
) {
  for (const path of paths) cpSync(join(source, path), join(copy, path), { recursive: true })

  // Migration preserves registered.json and existing game files (ownership §3.2, item 5).
  for (const [root, name] of [
    ['art/make', 'registered-v2.json'],
    ['assets/characters', '.workbench-registration']
  ]) {
    const folder = registrationPath(copy, root).path
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const { path } = registrationPath(copy, `${root}/${entry.name}/${name}`)
      rmSync(path, { force: true })
      assert(!lstatSync(path, { throwIfNoEntry: false }), `Unexpected v2 metadata in fixture: ${path}`)
    }
  }
  for (const relative of ['.workbench/registration', '.workbench/registration-locks']) {
    const { path } = registrationPath(copy, relative)
    rmSync(path, { recursive: true, force: true })
    assert(!lstatSync(path, { throwIfNoEntry: false }), `Unexpected v2 metadata in fixture: ${path}`)
  }
  const v1 = registrationPath(copy, `art/make/${asset}/registered.json`)
  assert(v1.stat?.isFile(), `Missing v1 registration in fixture: ${v1.path}`)
}
