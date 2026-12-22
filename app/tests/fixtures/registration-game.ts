import assert from 'node:assert/strict'
import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { registrationPath } from '../../src/main/assets/registrationOutput'
import { copyFixtureTree } from './fixture-tree'

/**
 * Two small games whose assets are registered in the first (v1) format: a quarter-view one and a side-view one. Their
 * pictures are made-up patterns; the recorded hashes, attempts and file lists have the shape the old writer left.
 */
export type RegistrationGame = 'quarter' | 'side'

export const registrationGameMaterials = [
  ['quarter', 'stone_floor'],
  ['side', 'cliff_rock']
] as const

export const registrationGameFolder = (name: RegistrationGame): string => join(__dirname, 'registration-game', name)

/** Writable copies of the game's `paths` (files or folders; `.` is the whole game). */
export function copyRegistrationSnapshot(
  name: RegistrationGame, copy: string, paths = ['art/make', 'assets/characters']
) {
  for (const path of paths) {
    const source = join(registrationGameFolder(name), path)
    const target = join(copy, path)
    if (statSync(source).isDirectory()) {
      copyFixtureTree(source, target)
      continue
    }
    mkdirSync(dirname(target), { recursive: true })
    cpSync(source, target)
  }
}

export function copyV1RegistrationGame(
  name: RegistrationGame, copy: string, asset: string, paths?: string[]
) {
  copyRegistrationSnapshot(name, copy, paths)
  assertV1Record(copy, asset)
}

export function copyAsV1RegistrationGame(source: string, copy: string, asset: string) {
  cpSync(source, copy, { recursive: true })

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
  assertV1Record(copy, asset)
}

function assertV1Record(copy: string, asset: string) {
  const v1 = registrationPath(copy, `art/make/${asset}/registered.json`)
  assert(v1.stat?.isFile(), `Missing v1 registration in fixture: ${v1.path}`)
}
