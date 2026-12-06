// 기준 › 팔레트 파일: the colours of a .gpl (a row named transparent is skipped, as tools/make/material.py does) or of
// a text file of #rrggbb, read only from inside the game folder.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { PNG } from 'pngjs'
import type { PalettePickResult, PaletteReadResult } from '../../shared/types'
import { parseGpl } from '../assets/checks'
import { realInside, within } from '../infra/pathGuard'

export const FIRST_CHARACTER_PALETTE = '.workbench/first-character-palette.gpl'

const OUTSIDE = '게임 폴더 안의 파일만 읽습니다.'

/** The failure both results share. */
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message })

const isTransparentRow = (line: string): boolean => line.trim().split(/\s+/).slice(3).join(' ') === 'transparent'

const gplColors = (text: string): string[] => parseGpl(text.split(/\r?\n/).filter((line) => !isTransparentRow(line)).join('\n'))

/** Lowercase #rrggbb in file order, no duplicates. */
const hexColors = (text: string): string[] => [...new Set((text.match(/#[0-9a-f]{6}\b/gi) ?? []).map((c) => c.toLowerCase()))]

/** setCriteria takes 2–64 colours: a file with more is refused before anything is copied. */
const MAX_COLORS = 64

// RGB rows from examples/pixel-knights/palettes/pixel-knights-24.gpl.
const DEFAULT_GPL = `GIMP Palette
Name: Workbench 24
Columns: 8
#
26 28 44
34 32 52
41 54 111
51 60 87
93 39 93
177 62 83
208 70 72
27 27 42
78 84 112
139 147 175
199 207 221
148 176 194
232 176 75
90 58 41
106 190 48
153 229 80
69 40 60
118 66 138
239 125 87
255 205 117
59 93 201
65 166 246
115 239 247
244 244 244
`

/** The colours of a file named `name` (its extension decides .gpl or #rrggbb text), or why it cannot be a palette. */
function paletteColors(name: string, text: string): PaletteReadResult {
  const colors = extname(name).toLowerCase() === '.gpl' ? gplColors(text) : hexColors(text)
  if (colors.length === 0) return fail('색이 없습니다.')
  if (colors.length > MAX_COLORS) return fail(`색이 ${colors.length}개라 너무 많습니다. 64색 이하 파일을 고릅니다.`)
  return { ok: true, colors }
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Something is at this path: a file, a folder or a link (even a broken one, which a copy would write through). */
function occupied(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * 파일 고르기: a palette file picked anywhere; its own name and extension (not a link's target) decide the format and the
 * copy's name. One inside the game folder is used where it is. One outside is copied into <game>/palettes/: the same
 * file already there under its name or a numbered one (`-2`, `-3` …) is reused, else it takes the first free name. The
 * spec keeps the path relative to the game folder. Nothing is copied for a file that is not a palette.
 */
export function importPaletteFile(gamePath: string, picked: string, forGame = false): PalettePickResult {
  const root = realpathSync(resolve(gamePath))
  const chosen = resolve(picked)
  if (forGame && extname(chosen).toLowerCase() !== '.gpl') return fail('게임 팔레트는 .gpl 파일을 고르세요.')
  let bytes: Buffer
  try {
    if (!statSync(chosen).isFile()) return fail('파일을 읽을 수 없습니다.')
    bytes = readFileSync(chosen)
  } catch {
    return fail('파일을 찾을 수 없습니다.')
  }
  const base = [resolve(gamePath), root].find((r) => within(chosen, r, false))
  const file = base === undefined ? null : relative(base, chosen).split(sep).join('/')
  const read = file === null ? paletteColors(chosen, bytes.toString('utf8')) : readPaletteFile(gamePath, file)
  if (!read.ok) return read
  if (forGame && read.colors.length < 2) return fail('게임 팔레트는 2색 이상이어야 합니다.')
  if (file !== null) return { ...read, file: forGame && file.startsWith(' ') ? `./${file}` : file, copied: false }
  return writePaletteFile(root, basename(chosen), bytes, read.colors)
}

export function createDefaultPalette(gamePath: string): PalettePickResult {
  return writePaletteFile(realpathSync(resolve(gamePath)), 'workbench-24.gpl', Buffer.from(DEFAULT_GPL), gplColors(DEFAULT_GPL))
}

export function defaultPaletteColors(): string[] {
  return gplColors(DEFAULT_GPL)
}

/** Group neighbouring RGB colours so near-identical shades do not take every slot. */
export function characterPalette(design: string): string[] {
  const { data } = PNG.sync.read(Buffer.from(design.slice(design.indexOf(',') + 1), 'base64'))
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, count: 0 }
    bucket.r += r
    bucket.g += g
    bucket.b += b
    bucket.count++
    buckets.set(key, bucket)
  }
  const colors = [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, 32)
    .map(({ r, g, b, count }) => '#' + Buffer.from([r, g, b].map(sum => Math.round(sum / count))).toString('hex'))
  if (colors.length === 1) colors.push(colors[0] === '#000000' ? '#ffffff' : '#000000')
  return colors
}

export function suggestCharacterPalette(gamePath: string, colors: string[]): boolean {
  const path = join(gamePath, FIRST_CHARACTER_PALETTE)
  if (colors.length < 2 || occupied(path)) return false
  const rows = colors.map(color => [...Buffer.from(color.slice(1), 'hex')].join(' '))
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true })
  if (!realInside(dir, gamePath)) return false
  writeFileSync(path, ['GIMP Palette', 'Name: First character', 'Columns: 8', '#', ...rows, ''].join('\n'), { flag: 'wx' })
  return true
}

function writePaletteFile(root: string, name: string, bytes: Buffer, colors: string[]): PalettePickResult {
  const dir = join(root, 'palettes')
  mkdirSync(dir, { recursive: true })
  // palettes/ itself may be a link out of the game: then nothing is copied there.
  if (!within(realpathSync(dir), root, false)) return fail(OUTSIDE)
  const ext = extname(name)
  const stem = basename(name, ext)
  const numbered = new RegExp(`^${escapeRe(stem)}(-\\d+)?${escapeRe(ext)}$`)
  const same = readdirSync(dir)
    .filter((name) => numbered.test(name))
    .find((name) => {
      const path = join(dir, name)
      return !lstatSync(path).isSymbolicLink() && statSync(path).isFile() && readFileSync(path).equals(bytes)
    })
  if (same !== undefined) return { ok: true, colors, file: `palettes/${same}`, copied: false }
  let n = 1
  const nameOf = (k: number): string => (k === 1 ? `${stem}${ext}` : `${stem}-${k}${ext}`)
  while (occupied(join(dir, nameOf(n)))) n++
  writeFileSync(join(dir, nameOf(n)), bytes, { flag: 'wx' })
  return { ok: true, colors, file: `palettes/${nameOf(n)}`, copied: true }
}

/** `file` is relative to the game folder (`palettes/squad.gpl`), exactly as picked (a name may start with a space). */
export function readPaletteFile(gamePath: string, file: string): PaletteReadResult {
  if (file.trim() === '') return fail('팔레트 파일 경로를 적습니다.')
  const root = resolve(gamePath)
  const path = resolve(root, file)
  if (!within(path, root, false)) return fail(OUTSIDE)
  if (!existsSync(path)) return fail('파일을 찾을 수 없습니다.')
  let text: string
  try {
    // A link inside the folder may still point outside it.
    if (!realInside(path, root)) return fail(OUTSIDE)
    text = readFileSync(path, 'utf8')
  } catch {
    return fail('파일을 읽을 수 없습니다.')
  }
  return paletteColors(path, text)
}
