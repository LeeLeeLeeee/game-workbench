import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { arenaScripts, playAddonDir, playRuntimeScripts, previewScripts } from '../../src/main/gym/addonFiles'

const addon = playAddonDir(resolve('..'))

it.each([['arena', arenaScripts], ['room', previewScripts], ['play', playRuntimeScripts]])('lists every script its %s scripts load', (_, scripts) => {
  let count = 0
  for (const file of scripts) {
    const path = join(addon, file)
    expect(existsSync(path), file).toBe(true)
    for (const [, dependency] of readFileSync(path, 'utf8').matchAll(/\b(?:pre)?load\(\s*["']([\w/-]+\.gd)["']\s*\)/g)) {
      expect(scripts, file).toContain(dependency)
      count++
    }
  }
  expect(count).toBeGreaterThan(0)
})
