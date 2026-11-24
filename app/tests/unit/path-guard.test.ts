// WP-1.4 (2026-11-25): game-folder containment in one place (main/infra/pathGuard). A path may not leave the game by
// `..`, by being absolute, or through a symlink — also when the path does not exist yet and a parent is the link.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertSafeSegment, realInside, resolveInside, within } from '../../src/main/infra/pathGuard'

let root = ''
let game = ''
let outside = ''
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-path-guard-')))
  game = join(root, 'game')
  outside = join(root, 'outside')
  mkdirSync(join(game, 'art'), { recursive: true })
  mkdirSync(outside)
  writeFileSync(join(game, 'art', 'a.json'), '{}')
  writeFileSync(join(outside, 'secret.json'), '{}')
})
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

describe('resolveInside', () => {
  it('returns a path under the game', () => {
    expect(resolveInside(game, 'art/a.json', { mustBeFile: true })).toBe(join(game, 'art', 'a.json'))
    expect(resolveInside(game, 'art/new/b.json')).toBe(join(game, 'art', 'new', 'b.json'))
  })

  it('refuses .. out of the game, an absolute path and the game itself', () => {
    expect(() => resolveInside(game, '../outside/secret.json')).toThrow('게임 폴더 안')
    expect(() => resolveInside(game, 'art/../../outside')).toThrow('게임 폴더 안')
    expect(() => resolveInside(game, join(outside, 'secret.json'))).toThrow('게임 폴더 안')
    expect(() => resolveInside(game, '.')).toThrow('게임 폴더 안')
  })

  it('refuses a symlink inside the game that leads out, and the link itself unless allowed', () => {
    symlinkSync(join(outside, 'secret.json'), join(game, 'art', 'link.json'))
    expect(() => resolveInside(game, 'art/link.json')).toThrow('바로가기')
    expect(() => resolveInside(game, 'art/link.json', { allowSymlink: true })).toThrow('게임 폴더 안')
    symlinkSync(join(game, 'art', 'a.json'), join(game, 'art', 'near.json'))
    expect(resolveInside(game, 'art/near.json', { allowSymlink: true })).toBe(join(game, 'art', 'near.json'))
  })

  it('judges a path not made yet by its nearest existing parent, so a linked parent cannot lead out', () => {
    symlinkSync(outside, join(game, 'escape'))
    expect(() => resolveInside(game, 'escape/new/file.json')).toThrow('게임 폴더 안')
    expect(() => resolveInside(game, 'art/missing.json', { mustExist: true })).toThrow('없습니다')
  })
})

describe('realInside and within', () => {
  it('follow symlinks and keep the root apart unless asked', () => {
    symlinkSync(outside, join(game, 'escape'))
    expect(realInside(join(game, 'art', 'a.json'), game)).toBe(true)
    expect(realInside(join(game, 'escape'), game)).toBe(false)
    expect(realInside(game, game)).toBe(false)
    expect(realInside(game, game, true)).toBe(true)
    expect(within(join(game, 'art'), game)).toBe(true)
    expect(within(game, game, false)).toBe(false)
    expect(within(`${game}-other`, game)).toBe(false)
  })
})

describe('assertSafeSegment', () => {
  it('takes one plain name only', () => {
    expect(assertSafeSegment('hero_1', /^[\w-]+$/, '이름')).toBe('hero_1')
    for (const bad of ['..', '.', 'a/b', 'a\\b', 'a b']) expect(() => assertSafeSegment(bad, /^[\w.-]+$/, '이름')).toThrow('이름')
  })
})
