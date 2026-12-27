import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { addSoundFiles, getSound, importSound, importSoundFiles, listSounds, saveSound, soundFiles } from '../../src/main/assets/sounds'
import { withSources } from '../../src/shared/sounds'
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
it('makes one sound of several files, adds and takes out files, and puts one back', () => {
  const [wav, ogg] = [source('wav'), source('ogg')]
  const dropped = [wav, ogg].map((path, index) => ({ name: `발소리 ${index}${path.slice(-4)}`, bytes: new Uint8Array(readFileSync(path)) }))
  const made = importSoundFiles(game, dropped); if (!made.ok) throw new Error(made.message)
  const dir = join(game, 'assets/sounds', made.id)
  const two = getSound(game, made.id).sound; if (!two) throw new Error('sound')
  expect(two).toEqual({ version: 2, id: made.id, name: '발소리 0', file: 'source.wav', more: ['source-2.ogg'], pitch: 8, loop: false })
  expect(getSound(game, made.id).audios).toHaveLength(2)
  expect(soundFiles(game, [made.id])).toEqual(['sound.json', 'source.wav', 'source-2.ogg'].map((file) => `assets/sounds/${made.id}/${file}`))

  expect(saveSound(game, withSources(two, ['source.wav'])).ok).toBe(true)
  expect(existsSync(join(dir, 'source-2.ogg'))).toBe(true)
  // The number of a file taken out is not used again, so taking it out can still be undone.
  expect(addSoundFiles(game, made.id, [wav]).ok).toBe(true)
  expect(getSound(game, made.id).sound?.more).toEqual(['source-3.wav'])
  expect(saveSound(game, two).ok).toBe(true)
  expect(getSound(game, made.id).sound).toEqual(two)

  const before = readFileSync(join(dir, 'sound.json'))
  expect(addSoundFiles(game, made.id, null)).toEqual({ ok: false, canceled: true, message: '' })
  expect(addSoundFiles(game, made.id, [dropped[0], { name: 'bad.wav', bytes: new Uint8Array(4) }]).ok).toBe(false)
  expect(addSoundFiles(game, made.id, Array(11).fill(wav)).ok).toBe(false)
  expect(saveSound(game, withSources(two, ['source.wav', 'source-9.wav'])).ok).toBe(false)
  expect(readFileSync(join(dir, 'sound.json'))).toEqual(before)
  expect(importSoundFiles(game, []).ok).toBe(false)
})
it('gives a sound of one file a pitch when it gets a second', () => {
  const made = importSound(game, source('wav')); if (!made.ok) throw new Error(made.message)
  expect(getSound(game, made.id).sound).not.toHaveProperty('pitch')
  addSoundFiles(game, made.id, [source('wav')])
  expect(getSound(game, made.id).sound).toMatchObject({ version: 2, more: ['source-2.wav'], pitch: 8 })
})
it('never scans sounds as a character when characterDir is assets', async () => {
  importSound(game, source('wav'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets' }))
  expect((await listCharacters(game)).characters).toEqual([])
})
it('replaces the selected take even at the file limit and keeps the original for undo', () => {
  const ogg = source('ogg'), wav = source('wav')
  const made = importSound(game, Array(12).fill(ogg)); if (!made.ok) throw new Error(made.message)
  const { sound, dir } = getSound(game, made.id)
  if (!sound) throw new Error('sound')
  const second = 'source-2.ogg'
  expect(addSoundFiles(game, made.id, [wav], 'source-99.ogg').ok).toBe(false)
  expect(addSoundFiles(game, made.id, [wav, wav], second).ok).toBe(false)
  expect(getSound(game, made.id).sound).toEqual(sound)
  expect(addSoundFiles(game, made.id, [wav], second).ok).toBe(true)
  expect(getSound(game, made.id).sound).toEqual({ ...sound, more: ['source-13.wav', ...sound.more!.slice(1)] })
  expect(readFileSync(join(game, dir, second))).toEqual(readFileSync(ogg))
  expect(saveSound(game, sound).ok).toBe(true)
  expect(getSound(game, made.id).sound).toEqual(sound)
})
