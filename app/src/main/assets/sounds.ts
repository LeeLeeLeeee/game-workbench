import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative, sep } from 'node:path'
import { PLAY_ID } from '../../shared/playAssets'
import { DEFAULT_PITCH, MAX_SOUND_FILES, parseSound, soundSources, withSources, type DroppedSound, type SoundDetail, type SoundEntry, type SoundFile, type SoundImport } from '../../shared/sounds'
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

export function checkHeader(data: Buffer, file: string): void {
  const valid = file.endsWith('.wav')
    ? data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE'
    : data.length >= 27 && data.toString('ascii', 0, 4) === 'OggS' && data[4] === 0
  if (!valid) throw new Error('WAV 또는 OGG 파일로 읽을 수 없습니다.')
}

export function getSound(game: string, id: string): SoundDetail {
  const base: SoundDetail = { id, dir: `assets/sounds/${id}`, sound: null, problem: null, audio: null, audios: [] }
  try {
    const dir = directory(game, id)
    const parsed = parseSound(JSON.parse(bytes(join(dir, 'sound.json')).toString('utf8')))
    if (!parsed.ok) throw new Error(parsed.problems.join(' · '))
    if (parsed.value.id !== id) throw new Error('소리 ID와 폴더 이름이 다릅니다.')
    base.sound = parsed.value
    const audios = soundSources(parsed.value).map((file) => {
      const data = bytes(join(dir, file))
      checkHeader(data, file)
      return `data:audio/${file.endsWith('.wav') ? 'wav' : 'ogg'};base64,${data.toString('base64')}`
    })
    return { ...base, dir: relative(game, dir).split(sep).join('/'), audio: audios[0], audios }
  } catch (error) {
    return { ...base, problem: error instanceof Error ? error.message : String(error) }
  }
}

/** Broken entries remain visible. Listing an old game never creates a folder. */
export function listSounds(game: string): SoundEntry[] {
  const parent = root(game, false)
  if (!parent) return []
  return readdirSync(parent, { withFileTypes: true }).filter((e) => e.isDirectory() && PLAY_ID.test(e.name)).sort((a, b) => a.name.localeCompare(b.name)).map((e) => {
    const { audio: _audio, audios: _audios, ...entry } = getSound(game, e.name)
    return entry
  })
}

const readSources = (paths: readonly string[]): DroppedSound[] => paths.map((path) => ({ name: basename(path), bytes: bytes(path) }))

/** Checked before anything is written. */
function checked(files: readonly DroppedSound[]): { ext: string; data: Buffer }[] {
  return files.map(({ name, bytes: content }) => {
    const ext = extname(name).toLowerCase()
    if (ext !== '.wav' && ext !== '.ogg') throw new Error('WAV 또는 OGG 파일을 고르세요.')
    const data = Buffer.from(content)
    checkHeader(data, ext)
    return { ext, data }
  })
}

const canceled: SoundImport = { ok: false, canceled: true, message: '' }

/** Several files become one sound. The chosen files stay untouched; imports are independent of PNG/Aseprite processing. */
export function importSound(game: string, source: string | readonly string[] | null): SoundImport {
  if (source === null) return canceled
  try {
    return importSoundFiles(game, readSources(typeof source === 'string' ? [source] : source))
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}

export function importSoundFiles(game: string, files: readonly DroppedSound[]): SoundImport {
  let claimed: string | null = null
  try {
    if (!files.length || files.length > MAX_SOUND_FILES) throw new Error(`소리 파일을 1–${MAX_SOUND_FILES}개 고르세요.`)
    const sources = checked(files)
    const parent = root(game, true)
    if (!parent) throw new Error('소리 폴더가 없습니다.')
    for (let n = 1; n < 10000; n++) {
      const id = `sound-${n}`
      const dir = join(parent, id)
      if (existsSync(dir)) continue
      mkdirSync(dir)
      claimed = dir
      const names = sources.map(({ ext }, index) => `source${index ? `-${index + 1}` : ''}${ext}`)
      for (const [index, { data }] of sources.entries()) writeFileSync(join(dir, names[index]), data, { flag: 'wx' })
      const name = basename(files[0].name, extname(files[0].name)).slice(0, 40) || '소리'
      writeJsonAtomic(join(dir, 'sound.json'), withSources({ version: 1, id, name, file: names[0], loop: false }, names, names.length > 1 ? DEFAULT_PITCH : 0))
      return { ok: true, id, godotImportRequired: true }
    }
    throw new Error('새 소리 ID를 만들 수 없습니다.')
  } catch (error) {
    if (claimed) rmSync(claimed, { recursive: true, force: true })
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export function addSoundFiles(game: string, id: string, source: readonly string[] | readonly DroppedSound[] | null, replace?: string): SoundImport {
  if (source === null) return canceled
  const written: string[] = []
  try {
    const { sound, problem } = getSound(game, id)
    if (!sound) throw new Error(problem ?? '소리 파일이 없습니다')
    const sources = checked(source.flatMap((entry: string | DroppedSound) => typeof entry === 'string' ? readSources([entry]) : [entry]))
    const before = soundSources(sound)
    if (replace !== undefined && (sources.length !== 1 || !before.includes(replace))) throw new Error('바꿀 소리 파일을 다시 골라 주세요.')
    if (!sources.length || (replace === undefined && before.length + sources.length > MAX_SOUND_FILES)) throw new Error(`소리 하나에 파일을 ${MAX_SOUND_FILES}개까지 넣을 수 있습니다.`)
    const dir = directory(game, id)
    // Files taken out stay in the folder, so their numbers are not used again.
    const numbers = readdirSync(dir).map((name) => Number(/^source-(\d+)\./.exec(name)?.[1] ?? 1))
    const next = Math.max(1, ...numbers) + 1
    const names = sources.map(({ ext }, index) => `source-${next + index}${ext}`)
    for (const [index, { data }] of sources.entries()) {
      const file = join(dir, names[index])
      writeFileSync(file, data, { flag: 'wx' })
      written.push(file)
    }
    const after = replace === undefined
      ? withSources(sound, [...before, ...names], sound.pitch ?? (before.length === 1 ? DEFAULT_PITCH : 0))
      : withSources(sound, before.map((file) => file === replace ? names[0] : file))
    writeJsonAtomic(join(dir, 'sound.json'), after)
    return { ok: true, id, godotImportRequired: true }
  } catch (error) {
    for (const file of written) rmSync(file, { force: true })
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export function saveSound(game: string, sound: SoundFile): PlaySaveResult {
  try {
    const parsed = parseSound(sound)
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const current = getSound(game, sound.id)
    if (!current.sound) return { ok: false, message: current.problem ?? '소리 파일이 없습니다' }
    const dir = directory(game, sound.id)
    for (const file of soundSources(parsed.value)) {
      if (!existsSync(join(dir, file))) return { ok: false, message: `소리 폴더에 없는 파일입니다: ${file}` }
      checkHeader(bytes(join(dir, file)), file)
    }
    writeJsonAtomic(join(dir, 'sound.json'), parsed.value)
    return { ok: true, id: sound.id }
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}

export function soundFiles(game: string, ids: readonly string[]): string[] {
  return [...new Set(ids)].flatMap((id) => {
    const entry = getSound(game, id)
    if (!entry.sound || entry.problem) return []
    return ['sound.json', ...soundSources(entry.sound)].map((file) => `${entry.dir}/${file}`)
  })
}
