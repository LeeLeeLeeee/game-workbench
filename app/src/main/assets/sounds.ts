import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { basename, extname, join, relative, sep } from 'node:path'
import { PLAY_ID } from '../../shared/playAssets'
import { parseSound, type SoundDetail, type SoundEntry, type SoundFile, type SoundImport } from '../../shared/sounds'
import type { PlaySaveResult } from '../../shared/types'
import { writeJsonAtomic } from '../workbench'
import { within } from '../infra/pathGuard'

function root(game: string, create: boolean): string | null {
  const realGame = realpathSync(game)
  let dir = game
  for (const part of ['assets', 'sounds']) {
    dir = join(dir, part)
    const missing = !existsSync(dir)
    if (missing && !create) return null
    if (missing) mkdirSync(dir)
    const stat = lstatSync(dir)
    if (!stat.isDirectory() || stat.isSymbolicLink() || !within(realpathSync(dir), realGame, false)) throw new Error('소리 폴더는 게임 안의 일반 폴더여야 합니다.')
  }
  return dir
}

function directory(game: string, id: string): string {
  if (!PLAY_ID.test(id)) throw new Error('소리 ID가 올바르지 않습니다.')
  const parent = root(game, false)
  if (!parent) throw new Error('소리 파일이 없습니다')
  const dir = join(parent, id)
  const stat = lstatSync(dir)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('소리 폴더가 올바르지 않습니다.')
  return dir
}

function bytes(file: string): Buffer {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('일반 소리 파일이어야 합니다.')
  return readFileSync(file)
}

function checkHeader(data: Buffer, format: SoundFile['file']): void {
  const valid = format === 'source.wav'
    ? data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE'
    : data.length >= 27 && data.toString('ascii', 0, 4) === 'OggS' && data[4] === 0
  if (!valid) throw new Error('WAV 또는 OGG 파일로 읽을 수 없습니다.')
}

export function getSound(game: string, id: string): SoundDetail {
  const base: SoundDetail = { id, dir: `assets/sounds/${id}`, sound: null, problem: null, audio: null }
  try {
    const dir = directory(game, id)
    const parsed = parseSound(JSON.parse(bytes(join(dir, 'sound.json')).toString('utf8')))
    if (!parsed.ok) throw new Error(parsed.problems.join(' · '))
    if (parsed.value.id !== id) throw new Error('소리 ID와 폴더 이름이 다릅니다.')
    base.sound = parsed.value
    const data = bytes(join(dir, parsed.value.file))
    checkHeader(data, parsed.value.file)
    return { ...base, dir: relative(game, dir).split(sep).join('/'), audio: `data:audio/${parsed.value.file === 'source.wav' ? 'wav' : 'ogg'};base64,${data.toString('base64')}` }
  } catch (error) {
    return { ...base, problem: error instanceof Error ? error.message : String(error) }
  }
}

/** Broken entries remain visible. Listing an old game never creates a folder. */
export function listSounds(game: string): SoundEntry[] {
  const parent = root(game, false)
  if (!parent) return []
  return readdirSync(parent, { withFileTypes: true }).filter((e) => e.isDirectory() && PLAY_ID.test(e.name)).sort((a, b) => a.name.localeCompare(b.name)).map((e) => {
    const { audio: _audio, ...entry } = getSound(game, e.name)
    return entry
  })
}

/** The selected source stays untouched; imports are independent of PNG/Aseprite processing. */
export function importSound(game: string, source: string | null): SoundImport {
  if (source === null) return { ok: false, canceled: true, message: '' }
  let claimed: string | null = null
  try {
    const ext = extname(source).toLowerCase()
    if (ext !== '.wav' && ext !== '.ogg') throw new Error('WAV 또는 OGG 파일을 고르세요.')
    const file: SoundFile['file'] = ext === '.wav' ? 'source.wav' : 'source.ogg'
    checkHeader(bytes(source), file)
    const parent = root(game, true)
    if (!parent) throw new Error('소리 폴더가 없습니다.')
    for (let n = 1; n < 10000; n++) {
      const id = `sound-${n}`
      const dir = join(parent, id)
      if (existsSync(dir)) continue
      mkdirSync(dir)
      claimed = dir
      copyFileSync(source, join(dir, file))
      writeJsonAtomic(join(dir, 'sound.json'), { version: 1, id, name: basename(source, extname(source)).slice(0, 40) || '소리', file, loop: false } satisfies SoundFile)
      return { ok: true, id, godotImportRequired: true }
    }
    throw new Error('새 소리 ID를 만들 수 없습니다.')
  } catch (error) {
    if (claimed) rmSync(claimed, { recursive: true, force: true })
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export function saveSound(game: string, sound: SoundFile): PlaySaveResult {
  try {
    const parsed = parseSound(sound)
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const current = getSound(game, sound.id)
    if (!current.sound) return { ok: false, message: current.problem ?? '소리 파일이 없습니다' }
    if (sound.file !== current.sound.file) return { ok: false, message: '원본 소리 파일은 바꿀 수 없습니다.' }
    writeJsonAtomic(join(directory(game, sound.id), 'sound.json'), parsed.value)
    return { ok: true, id: sound.id }
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}

export function soundFiles(game: string, ids: readonly string[]): string[] {
  return [...new Set(ids)].flatMap((id) => {
    const entry = getSound(game, id)
    if (!entry.sound || entry.problem) return []
    return [`${entry.dir}/sound.json`, `${entry.dir}/${entry.sound.file}`]
  })
}
