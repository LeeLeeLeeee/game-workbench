import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { arenaScripts, playAddonDir, playRuntimeScripts, previewScripts } from '../../src/main/gym/addonFiles'

const addon = playAddonDir(resolve('..'))

it.each([['arena', arenaScripts], ['room', previewScripts], ['play', playRuntimeScripts]])('lists every script its %s scripts load', (_, scripts) => {
  const loaded = scripts.flatMap((file) => [...readFileSync(join(addon, file), 'utf8').matchAll(/\b(?:pre)?load\("([\w/]+\.gd)"\)/g)].map(([, name]) => name))
  expect(scripts.filter((file) => !existsSync(join(addon, file)))).toEqual([])
  expect(loaded.length).toBeGreaterThan(0)
  expect([...new Set(loaded)].filter((file) => !scripts.includes(file))).toEqual([])
})
