import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getSound, importSound, listSounds, saveSound } from '../../src/main/assets/sounds'
import { listCharacters } from '../../src/main/assets/scan'

let dir = ''
let game = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'wb-sounds-')); game = join(dir, 'game'); mkdirSync(game) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
function source(ext: string): string {
  const file = join(dir, `타격.${ext}`)
  const bytes = Buffer.alloc(44)
  bytes.write(ext === 'wav' ? 'RIFF' : 'OggS'); if (ext === 'wav') bytes.write('WAVE', 8)
  writeFileSync(file, bytes)
  return file
}
it('copies WAV and OGG unchanged and only edits name/loop metadata', () => {
  for (const ext of ['wav', 'ogg']) {
    const file = source(ext)
    const original = readFileSync(file)
    const imported = importSound(game, file)
    expect(imported).toMatchObject({ ok: true, godotImportRequired: true })
    if (!imported.ok) throw new Error(imported.message)
    const detail = getSound(game, imported.id)
    expect(detail.sound?.loop).toBe(false)
    expect(readFileSync(join(game, detail.dir, `source.${ext}`))).toEqual(original)
    expect(readFileSync(file)).toEqual(original)
    expect(detail.audio).toMatch(/^data:audio\//)
    if (!detail.sound) throw new Error('sound')
    expect(saveSound(game, { ...detail.sound, name: '새 이름', loop: true }).ok).toBe(true)
    expect(getSound(game, imported.id).sound).toMatchObject({ name: '새 이름', loop: true })
    expect(readFileSync(join(game, detail.dir, `source.${ext}`))).toEqual(original)
  }
})
it('does not create folders on reads, cancel or invalid headers', () => {
  expect(listSounds(game)).toEqual([])
  expect(existsSync(join(game, 'assets'))).toBe(false)
  expect(importSound(game, null)).toEqual({ ok: false, canceled: true, message: '' })
  const bad = join(dir, 'bad.wav'); writeFileSync(bad, 'bad')
  const invalid = importSound(game, bad)
  expect(invalid.ok).toBe(false)
  expect(invalid).not.toHaveProperty('godotImportRequired')
  expect(existsSync(join(game, 'assets'))).toBe(false)
})
it('isolates damaged entries and rejects ID/file traversal and directory symlinks', () => {
  const result = importSound(game, source('wav')); if (!result.ok) throw new Error(result.message)
  mkdirSync(join(game, 'assets/sounds/broken'))
  writeFileSync(join(game, 'assets/sounds/broken/sound.json'), '{')
  expect(listSounds(game)).toHaveLength(2)
  expect(listSounds(game).find((s) => s.id === 'broken')?.problem).toBeTruthy()
  expect(getSound(game, '../outside').audio).toBeNull()
  const sound = getSound(game, result.id).sound; if (!sound) throw new Error('sound')
  writeFileSync(join(game, 'assets/sounds', result.id, 'sound.json'), JSON.stringify({ ...sound, file: '../../outside.wav' }))
  expect(getSound(game, result.id).audio).toBeNull()
  const other = join(dir, 'other'); mkdirSync(other); symlinkSync(other, join(game, 'assets/sounds/link'))
  expect(getSound(game, 'link').audio).toBeNull()
})
it('never scans sounds as a character when characterDir is assets', async () => {
  importSound(game, source('wav'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets' }))
  expect((await listCharacters(game)).characters).toEqual([])
})
