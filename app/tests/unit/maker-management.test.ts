import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteMake, makeDisplayName, renameMake } from '../../src/main/maker/management'

let game = ''
const dir = () => join(game, 'art/make/test_hero')

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-manage-'))
  mkdirSync(dir(), { recursive: true })
  writeFileSync(join(dir(), 'spec.json'), '{"char":"test_hero"}\n')
  writeFileSync(join(dir(), 'status.json'), '{"running":true}\n')
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('maker asset management', () => {
  it('persists a Korean display name without changing production files or the folder ID', () => {
    const before = ['spec.json', 'status.json'].map((file) => readFileSync(join(dir(), file), 'utf8'))
    expect(makeDisplayName(game, 'test_hero')).toBe('test_hero')
    expect(renameMake(game, 'test_hero', '  숲의 기사  ')).toEqual({ ok: true })
    expect(makeDisplayName(game, 'test_hero')).toBe('숲의 기사')
    expect(['spec.json', 'status.json'].map((file) => readFileSync(join(dir(), file), 'utf8'))).toEqual(before)
  })

  it.each([' ', 'a'.repeat(81), '두\n줄', '\u0000'])('refuses invalid display names: %j', (name) => {
    expect(renameMake(game, 'test_hero', name).ok).toBe(false)
    expect(existsSync(join(dir(), '_display.json'))).toBe(false)
  })

  it('moves the whole asset to trash and leaves other assets intact', async () => {
    mkdirSync(join(dir(), '01-design'))
    writeFileSync(join(dir(), '01-design/design.png'), 'picture')
    mkdirSync(join(game, 'art/make/other_hero'))
    const trash = join(game, 'test-trash')
    expect(await deleteMake(game, 'test_hero', async (path) => renameSync(path, trash))).toEqual({ ok: true })
    expect(existsSync(dir())).toBe(false)
    expect(readFileSync(join(trash, '01-design/design.png'), 'utf8')).toBe('picture')
    expect(existsSync(join(game, 'art/make/other_hero'))).toBe(true)
    expect(renameMake(game, 'test_hero', '지워진 이름').ok).toBe(false)
    expect(existsSync(dir())).toBe(false)
  })

  it('keeps files and returns the error when OS trash fails', async () => {
    const result = await deleteMake(game, 'test_hero', async () => { throw new Error('휴지통 이동 실패') })
    expect(result).toMatchObject({ ok: false, problems: [{ message: '휴지통 이동 실패' }] })
    expect(existsSync(join(dir(), 'spec.json'))).toBe(true)
  })

  it('preserves a linked name file and falls back to the folder ID', () => {
    const file = join(game, 'external-name.json')
    writeFileSync(file, JSON.stringify({ name: 'External name' }))
    symlinkSync(file, join(dir(), '_display.json'))
    expect(makeDisplayName(game, 'test_hero')).toBe('test_hero')
    expect(renameMake(game, 'test_hero', 'New name').ok).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ name: 'External name' })
  })

  it('rejects traversal and linked asset folders without invoking trash', async () => {
    const trash = vi.fn(async () => {})
    mkdirSync(join(game, 'elsewhere'))
    symlinkSync(join(game, 'elsewhere'), join(game, 'art/make/linked_hero'))
    for (const char of ['../test_hero', '_presets', 'missing_hero', 'linked_hero']) {
      expect(renameMake(game, char, '새 이름').ok).toBe(false)
      expect((await deleteMake(game, char, trash)).ok).toBe(false)
    }
    expect(trash).not.toHaveBeenCalled()
  })
})
