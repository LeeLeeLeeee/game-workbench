// 기준 › 팔레트 파일: the colours of a .gpl (a row named transparent is skipped, as tools/make/material.py does) or of
// a text file of #rrggbb, read only from inside the game folder.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import type { PalettePickResult, PaletteReadResult } from '../../shared/types'
import { parseGpl } from '../assets/checks'
import { realInside, within } from '../infra/pathGuard'

const OUTSIDE = '게임 폴더 안의 파일만 읽습니다.'

/** The failure both results share. */
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message })

const isTransparentRow = (line: string): boolean => line.trim().split(/\s+/).slice(3).join(' ') === 'transparent'

const gplColors = (text: string): string[] => parseGpl(text.split(/\r?\n/).filter((line) => !isTransparentRow(line)).join('\n'))

/** Lowercase #rrggbb in file order, no duplicates. */
const hexColors = (text: string): string[] => [...new Set((text.match(/#[0-9a-f]{6}\b/gi) ?? []).map((c) => c.toLowerCase()))]

/** setCriteria takes 2–64 colours: a file with more is refused before anything is copied. */
const MAX_COLORS = 64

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
export function importPaletteFile(gamePath: string, picked: string): PalettePickResult {
  const root = realpathSync(resolve(gamePath))
  const chosen = resolve(picked)
  let bytes: Buffer
  try {
    if (!statSync(chosen).isFile()) return fail('파일을 읽을 수 없습니다.')
    bytes = readFileSync(chosen)
  } catch {
    return fail('파일을 찾을 수 없습니다.')
  }
  const base = [resolve(gamePath), root].find((r) => within(chosen, r, false))
  if (base !== undefined) {
    const file = relative(base, chosen).split(sep).join('/')
    const read = readPaletteFile(gamePath, file)
    return read.ok ? { ...read, file, copied: false } : read
  }
  const read = paletteColors(chosen, bytes.toString('utf8'))
  if (!read.ok) return read
  const dir = join(root, 'palettes')
  mkdirSync(dir, { recursive: true })
  // palettes/ itself may be a link out of the game: then nothing is copied there.
  if (!within(realpathSync(dir), root, false)) return fail(OUTSIDE)
  const ext = extname(chosen)
  const stem = basename(chosen, ext)
  const numbered = new RegExp(`^${escapeRe(stem)}(-\\d+)?${escapeRe(ext)}$`)
  const same = readdirSync(dir)
    .filter((name) => numbered.test(name))
    .find((name) => {
      const path = join(dir, name)
      return !lstatSync(path).isSymbolicLink() && statSync(path).isFile() && readFileSync(path).equals(bytes)
    })
  if (same !== undefined) return { ...read, file: `palettes/${same}`, copied: false }
  let n = 1
  const nameOf = (k: number): string => (k === 1 ? `${stem}${ext}` : `${stem}-${k}${ext}`)
  while (occupied(join(dir, nameOf(n)))) n++
  copyFileSync(chosen, join(dir, nameOf(n)))
  return { ...read, file: `palettes/${nameOf(n)}`, copied: true }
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
