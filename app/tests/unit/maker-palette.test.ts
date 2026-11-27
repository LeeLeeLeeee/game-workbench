// 기준 › 팔레트 파일 (makerReadPalette, makerPickPalette): .gpl or #rrggbb text, only inside the game folder; a picked file
// from outside is copied into palettes/ first.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createDefaultPalette, importPaletteFile, readPaletteFile } from '../../src/main/maker/palette'

const GPL = ['GIMP Palette', 'Name: squad', 'Columns: 0', '#', '  0   0   0\ttransparent', ' 30  13  10\toutline', '175 157 145\tsteel.3', ' 30  13  10\tdup', ''].join('\n')

let base = ''
let game = ''

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'wb-palette-'))
  game = join(base, 'game')
  mkdirSync(join(game, 'palettes'), { recursive: true })
  writeFileSync(join(game, 'palettes', 'squad.gpl'), GPL)
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

it('reads a .gpl in order without the transparent row or repeats', () => {
  expect(readPaletteFile(game, 'palettes/squad.gpl')).toEqual({ ok: true, colors: ['#1e0d0a', '#af9d91'] })
})

it('creates a reusable 24-color game palette without overwriting an existing palette', () => {
  const existing = join(game, 'palettes', 'workbench-24.gpl')
  writeFileSync(existing, GPL)
  const created = createDefaultPalette(game)
  expect(created).toMatchObject({ ok: true, file: 'palettes/workbench-24-2.gpl', copied: true })
  if (!created.ok) throw new Error(created.message)
  expect(created.colors).toHaveLength(24)
  expect(readPaletteFile(game, created.file)).toEqual({ ok: true, colors: created.colors })
  expect(createDefaultPalette(game)).toEqual({ ...created, copied: false })
  expect(readFileSync(existing, 'utf8')).toBe(GPL)
})

it('reads #rrggbb from any other text file', () => {
  writeFileSync(join(game, 'palettes', 'squad.txt'), '#1E0D0A, #af9d91\n#1e0d0a #12345 #abcdefg')
  expect(readPaletteFile(game, 'palettes/squad.txt')).toEqual({ ok: true, colors: ['#1e0d0a', '#af9d91'] })
})

it('says why a file gives no colours', () => {
  writeFileSync(join(game, 'palettes', 'empty.gpl'), 'GIMP Palette\n  0   0   0\ttransparent\n')
  expect(readPaletteFile(game, '')).toEqual({ ok: false, message: '팔레트 파일 경로를 적습니다.' })
  expect(readPaletteFile(game, 'palettes/missing.gpl')).toEqual({ ok: false, message: '파일을 찾을 수 없습니다.' })
  expect(readPaletteFile(game, 'palettes')).toEqual({ ok: false, message: '파일을 읽을 수 없습니다.' })
  expect(readPaletteFile(game, 'palettes/empty.gpl')).toEqual({ ok: false, message: '색이 없습니다.' })
})

it('refuses a path or link that leaves the game folder', () => {
  writeFileSync(join(base, 'outside.gpl'), GPL)
  symlinkSync(join(base, 'outside.gpl'), join(game, 'palettes', 'link.gpl'))
  const outside = { ok: false, message: '게임 폴더 안의 파일만 읽습니다.' }
  expect(readPaletteFile(game, '../outside.gpl')).toEqual(outside)
  expect(readPaletteFile(game, join(base, 'outside.gpl'))).toEqual(outside)
  expect(readPaletteFile(game, 'palettes/link.gpl')).toEqual(outside)
  expect(readPaletteFile(game, '.')).toEqual(outside)
})

it('파일 고르기: uses a file inside the game folder where it is', () => {
  expect(importPaletteFile(game, join(game, 'palettes', 'squad.gpl'))).toEqual({
    ok: true,
    file: 'palettes/squad.gpl',
    colors: ['#1e0d0a', '#af9d91'],
    copied: false
  })
})

it('파일 고르기: copies a file from outside into palettes/, reuses the same file and numbers another of that name', () => {
  mkdirSync(join(base, 'elsewhere'))
  const outside = join(base, 'elsewhere', 'goblins.gpl')
  writeFileSync(outside, GPL)
  expect(importPaletteFile(game, outside)).toEqual({ ok: true, file: 'palettes/goblins.gpl', colors: ['#1e0d0a', '#af9d91'], copied: true })
  expect(readFileSync(join(game, 'palettes', 'goblins.gpl'), 'utf8')).toBe(GPL)
  // The same file again: the copy there is used, nothing new.
  expect(importPaletteFile(game, outside)).toMatchObject({ ok: true, file: 'palettes/goblins.gpl', copied: false })
  // Another file of that name: -2.
  writeFileSync(outside, 'GIMP Palette\n255   0   0\tred\n')
  expect(importPaletteFile(game, outside)).toEqual({ ok: true, file: 'palettes/goblins-2.gpl', colors: ['#ff0000'], copied: true })
})

it('파일 고르기: copies nothing without colours, and says why a pick fails', () => {
  const outside = join(base, 'none.txt')
  writeFileSync(outside, 'no colours here')
  expect(importPaletteFile(game, outside)).toEqual({ ok: false, message: '색이 없습니다.' })
  expect(readdirSync(join(game, 'palettes'))).toEqual(['squad.gpl'])
  expect(importPaletteFile(game, join(base, 'missing.gpl'))).toEqual({ ok: false, message: '파일을 찾을 수 없습니다.' })
})

it('파일 고르기: refuses a file of more than 64 colours before copying it', () => {
  const many = join(base, 'many.hex')
  writeFileSync(many, Array.from({ length: 65 }, (_, i) => `#${(i * 997).toString(16).padStart(6, '0')}`).join('\n'))
  expect(importPaletteFile(game, many)).toEqual({ ok: false, message: '색이 65개라 너무 많습니다. 64색 이하 파일을 고릅니다.' })
  expect(readdirSync(join(game, 'palettes'))).toEqual(['squad.gpl'])
})

it('파일 고르기: reuses the same file under any numbered name, and steps over a folder or a link of that name', () => {
  const outside = join(base, 'set.gpl')
  writeFileSync(outside, GPL)
  writeFileSync(join(game, 'palettes', 'set.gpl'), 'GIMP Palette\n255 0 0\tred\n')
  writeFileSync(join(game, 'palettes', 'set-3.gpl'), GPL)
  expect(importPaletteFile(game, outside)).toMatchObject({ ok: true, file: 'palettes/set-3.gpl', copied: false })
  writeFileSync(outside, 'GIMP Palette\n0 255 0\tgreen\n')
  mkdirSync(join(game, 'palettes', 'set-2.gpl'))
  symlinkSync(join(base, 'nowhere.gpl'), join(game, 'palettes', 'set-4.gpl'))
  expect(importPaletteFile(game, outside)).toEqual({ ok: true, file: 'palettes/set-5.gpl', colors: ['#00ff00'], copied: true })
})

it('파일 고르기: a picked link keeps its own name and format, and palettes/ leading out of the game is not copied into', () => {
  writeFileSync(join(base, 'source.txt'), GPL)
  symlinkSync(join(base, 'source.txt'), join(base, 'chosen.gpl'))
  expect(importPaletteFile(game, join(base, 'chosen.gpl'))).toMatchObject({ ok: true, file: 'palettes/chosen.gpl', colors: ['#1e0d0a', '#af9d91'] })
  const other = join(base, 'other')
  mkdirSync(other)
  mkdirSync(join(base, 'away'))
  symlinkSync(join(base, 'away'), join(other, 'palettes'))
  expect(importPaletteFile(other, join(base, 'source.txt'))).toEqual({ ok: false, message: '색이 없습니다.' })
  expect(importPaletteFile(other, join(base, 'chosen.gpl'))).toEqual({ ok: false, message: '게임 폴더 안의 파일만 읽습니다.' })
  expect(readdirSync(join(base, 'away'))).toEqual([])
})

it('파일 고르기: keeps a name that starts with a space exactly', () => {
  writeFileSync(join(game, ' lead.gpl'), GPL)
  writeFileSync(join(game, 'lead.gpl'), 'GIMP Palette\n0 0 255\tblue\n')
  expect(importPaletteFile(game, join(game, ' lead.gpl'))).toEqual({ ok: true, file: ' lead.gpl', colors: ['#1e0d0a', '#af9d91'], copied: false })
})
