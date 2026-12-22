import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { sha256 } from '../../src/main/infra/jsonStore'
import { registrationGameFolder } from '../fixtures/registration-game'

it.each([
  // Godot rewrote these sidecars after registration, so the old records no longer match them.
  ['quarter', ['hall_hero/04-touch/base.png.import', 'stone_floor/05-material/tiles.png.import']],
  ['side', ['cliff_rock/05-material/tiles.png.import']]
] as const)('%s keeps eight v1 registrations whose recorded hashes match their files', (name, rewritten) => {
  const game = registrationGameFolder(name)
  const assets = readdirSync(join(game, 'art/make'))
  expect(assets).toHaveLength(8)
  const wrong = assets.flatMap(asset => {
    const maker = join(game, 'art/make', asset)
    const dest = join(game, 'assets/characters', asset)
    expect(existsSync(join(maker, 'registered-v2.json')), asset).toBe(false)
    expect(existsSync(join(dest, '.workbench-registration')), asset).toBe(false)
    const status = JSON.parse(readFileSync(join(maker, 'status.json'), 'utf8')) as { steps: Record<string, unknown> }
    const step = Object.keys(status.steps).at(-1)!
    const { files } = JSON.parse(readFileSync(join(maker, 'registered.json'), 'utf8')) as { files: Record<string, string> }
    return Object.entries(files)
      .filter(([file, hash]) => !existsSync(join(dest, step, file)) || sha256(readFileSync(join(dest, step, file))) !== hash)
      .map(([file]) => `${asset}/${step}/${file}`)
  })
  expect(wrong.sort()).toEqual(rewritten)
})
