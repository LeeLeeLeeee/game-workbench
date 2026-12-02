import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, expect, it } from 'vitest'
import { latestMarkupRevision, markupDraftPath, pinMarkup, rasterMark, readMarkup, saveMarkupDraft } from '../../src/main/assets/markup'
import { sha256 } from '../../src/main/infra/jsonStore'
import { compareMakerMarkup, openMakerMarkup, redoMakerMarkup, saveMakerMarkup } from '../../src/main/maker/makerMarkup'
import type { DecisionsFile, ManifestFile, StatusFile } from '../../src/shared/maker/files'
import type { Result } from '../../src/shared/maker/result'
import type { MarkupMark, MarkupSource } from '../../src/shared/markup'

const AT = '2026-11-03T05:12:00.000Z'
const FILE = '01-design/design-v2.main.png'
const BRUSH: MarkupMark = { tool: 'brush', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }], text: '이마 띠를 파란색으로' }
const LASSO: MarkupMark = { tool: 'lasso', points: [{ x: 2, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 3 }, { x: 2, y: 3 }], text: '오른쪽 부츠를 초록색으로' }

let dir = ''
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })

function png(value: number) {
  const image = new PNG({ width: 4, height: 3 })
  image.data.fill(value)
  return PNG.sync.write(image)
}

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.problems.map(problem => problem.message).join('\n'))
  return result.value
}

it('fills the lasso by pixel centers and connects a 1px brush without gaps', () => {
  expect([...rasterMark(LASSO, 4, 3)]).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1])
  expect([...rasterMark(BRUSH, 4, 3)]).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0])
  const diagonal: MarkupMark = { ...BRUSH, points: [{ x: 3, y: 0 }, { x: 1, y: 2 }] }
  expect([...rasterMark(diagonal, 4, 3)]).toEqual([0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0])
})

it('expands a design brush in source pixels and clips the footprint at the image edges', () => {
  const wider: MarkupMark = { ...BRUSH, points: [{ x: 0, y: 0 }, { x: 2, y: 2 }], brushSize: 3 }
  expect([...rasterMark(wider, 5, 4)]).toEqual([
    1, 1, 1, 0, 0,
    1, 1, 1, 1, 0,
    1, 1, 1, 1, 0,
    0, 1, 1, 1, 0
  ])
})

it('pins the selected revision, writes separate binary masks and keeps it after a failed save', () => {
  dir = mkdtempSync(join(tmpdir(), 'wb-markup-'))
  const root = join(dir, '.markup')
  const id = sha256(FILE)
  expect(latestMarkupRevision(root, id)).toBe(0)
  mkdirSync(root)
  const bytes = png(255)
  const source: MarkupSource = { kind: 'design', file: FILE, attempt: 1, width: 4, height: 3, sha256: sha256(bytes) }
  const ref = saveMarkupDraft(root, id, source, bytes, [BRUSH, LASSO])
  const saved = readMarkup(root, markupDraftPath(id, ref.revision), ref)
  const mask = (name: string) => {
    const decoded = PNG.sync.read(saved.files.get(name)!)
    expect([decoded.width, decoded.height, decoded.colorType]).toEqual([4, 3, 0])
    return [...decoded.data].filter((_n, i) => i % 4 === 0)
  }
  expect(mask('mask-1.png')).toEqual([0, 0, 0, 0, 0, 255, 255, 255, 0, 0, 0, 0])
  expect(mask('mask-2.png')).toEqual([0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255])
  expect(mask('mask.png')).toEqual([0, 0, 0, 0, 0, 255, 255, 255, 0, 0, 255, 255])
  pinMarkup(root, ref, saved.files)
  expect(() => saveMarkupDraft(root, id, source, bytes, [{ ...LASSO, points: [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }] }])).toThrow('칸이 없습니다')
  expect(latestMarkupRevision(root, id)).toBe(1)
  expect(saveMarkupDraft(root, id, source, bytes, [LASSO]).revision).toBe(2)
  const pinned = readMarkup(root, `sent/${ref.sha256}`, ref)
  expect(pinned.marks.map(mark => mark.text)).toEqual([BRUSH.text, LASSO.text])
  writeFileSync(join(root, `sent/${ref.sha256}`, 'mask-1.png'), 'broken')
  expect(() => readMarkup(root, `sent/${ref.sha256}`, ref)).toThrow('표시 파일을 읽을 수 없습니다')
})

it('blocks old marks for replaced PNG bytes and sends the actual candidate filename and hash after redraw', () => {
  const char = 'goblin_sword'
  dir = mkdtempSync(join(tmpdir(), 'wb-markup-'))
  const asset = join(dir, 'art/make', char)
  cpSync(join(__dirname, 'fixtures/maker', char), asset, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(asset, 'requests/manifest.json'), 'utf8')) as ManifestFile
  manifest.specSha256 = sha256(readFileSync(join(asset, 'spec.json')))
  const manifestBytes = JSON.stringify(manifest)
  writeFileSync(join(asset, 'requests/manifest.json'), manifestBytes)
  const status = JSON.parse(readFileSync(join(asset, 'status.01-pick.json'), 'utf8')) as StatusFile
  status.manifestSha256 = sha256(manifestBytes)
  status.steps['01-design'].candidates = [FILE]
  writeFileSync(join(asset, 'status.json'), JSON.stringify(status))
  const decisions: DecisionsFile = { version: 1, char, decisions: [] }
  writeFileSync(join(asset, 'decisions.json'), JSON.stringify(decisions))
  mkdirSync(join(asset, '01-design'), { recursive: true })
  writeFileSync(join(asset, FILE), png(255))

  const original = value(openMakerMarkup(dir, char, FILE, AT))
  expect(original).toMatchObject({ attempt: 1, ref: null, marks: [], staleTexts: [] })
  const ref = value(saveMakerMarkup(dir, char, FILE, original, [BRUSH, LASSO], AT))
  expect(value(openMakerMarkup(dir, char, FILE, AT)).ref).toEqual(ref)
  expect(openMakerMarkup(dir, char, '01-design/unlisted.png', AT).ok).toBe(false)
  writeFileSync(join(asset, FILE), png(255).subarray(0, 33))
  expect(openMakerMarkup(dir, char, FILE, AT).ok).toBe(false)
  expect(saveMakerMarkup(dir, char, FILE, original, [BRUSH], AT).ok).toBe(false)
  expect(redoMakerMarkup(dir, char, FILE, ref, AT).ok).toBe(false)
  const newBytes = png(170)
  writeFileSync(join(asset, FILE), newBytes)
  expect(redoMakerMarkup(dir, char, FILE, ref, AT)).toMatchObject({ ok: false, problems: [{ message: expect.stringContaining('그림이 바뀌었습니다') }] })
  expect(JSON.parse(readFileSync(join(asset, 'decisions.json'), 'utf8'))).toEqual(decisions)
  const changed = value(openMakerMarkup(dir, char, FILE, AT))
  expect(changed).toMatchObject({ ref: null, marks: [], staleTexts: [BRUSH.text, LASSO.text] })
  const cleared = value(saveMakerMarkup(dir, char, FILE, changed, [], AT))
  expect(value(openMakerMarkup(dir, char, FILE, AT))).toMatchObject({ ref: cleared, marks: [], staleTexts: [] })
  expect(redoMakerMarkup(dir, char, FILE, cleared, AT).ok).toBe(false)
  const updated = value(saveMakerMarkup(dir, char, FILE, changed, [LASSO], AT))
  expect(redoMakerMarkup(dir, char, FILE, updated, AT).ok).toBe(true)
  expect(JSON.parse(readFileSync(join(asset, 'decisions.json'), 'utf8')).decisions).toMatchObject([
    { kind: 'redo', step: '01-design', markup: updated }
  ])
  const pinned = readMarkup(join(asset, '01-design/.markup'), `sent/${updated.sha256}`, updated)
  expect(pinned.sourceFile).toBe(FILE)
  expect(pinned.files.get('source.png')).toEqual(newBytes)
})

it('keeps touch marks on the exported basis, requires reflecting saved edits, and compares outside the union', () => {
  const char = 'goblin_sword'
  dir = mkdtempSync(join(tmpdir(), 'wb-touch-markup-'))
  const asset = join(dir, 'art/make', char)
  cpSync(join(__dirname, 'fixtures/maker', char), asset, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(asset, 'requests/manifest.json'), 'utf8')) as ManifestFile
  manifest.specSha256 = sha256(readFileSync(join(asset, 'spec.json')))
  const manifestBytes = JSON.stringify(manifest)
  writeFileSync(join(asset, 'requests/manifest.json'), manifestBytes)
  const status = JSON.parse(readFileSync(join(asset, 'status.gate1.json'), 'utf8')) as StatusFile
  status.manifestSha256 = sha256(manifestBytes)
  const baseFile = '04-touch/base.png'
  const bytes = png(255)
  const write = (file: string, data: Buffer | string) => writeFileSync(join(asset, file), data)
  for (const folder of ['03-clean', '04-touch']) mkdirSync(join(asset, folder), { recursive: true })
  write('03-clean/clean.png', bytes)
  write(baseFile, bytes)
  write('04-touch/base.aseprite', 'previous')
  write('04-touch/patches.json', '{"patches":[]}')
  write('04-touch/touch.json', JSON.stringify({ aseprite: sha256('previous') }))
  status.steps['04-touch'] = { ...status.steps['04-touch'], state: 'needs_review', attempt: 1,
    outputs: [{ file: baseFile, label: '손질' }], inputs: { '03-clean/clean.png': sha256(bytes) } }
  write('status.json', JSON.stringify(status))
  const initial = JSON.parse(readFileSync(join(asset, 'decisions.json'), 'utf8')) as DecisionsFile
  initial.decisions = initial.decisions.slice(0, 1)
  write('decisions.json', JSON.stringify(initial))

  const first = value(openMakerMarkup(dir, char, baseFile, AT, '04-touch'))
  const saved = value(saveMakerMarkup(dir, char, baseFile, first, [BRUSH, LASSO], AT, '04-touch'))
  write('04-touch/base.aseprite', 'changed')
  expect(value(openMakerMarkup(dir, char, baseFile, AT, '04-touch'))).toMatchObject({ reflectAttempt: 1 })
  expect(redoMakerMarkup(dir, char, baseFile, saved, AT, '04-touch').ok).toBe(false)
  write('04-touch/base.aseprite', 'previous')
  write('04-touch/patches.json', '{ "patches": [] }')
  expect(redoMakerMarkup(dir, char, baseFile, saved, AT, '04-touch').ok).toBe(false)
  write('04-touch/patches.json', '{"patches":[]}')
  expect(redoMakerMarkup(dir, char, baseFile, saved, AT, '04-touch').ok).toBe(true)
  const decisions = JSON.parse(readFileSync(join(asset, 'decisions.json'), 'utf8')) as DecisionsFile
  const redo = decisions.decisions.at(-1)!
  expect(redo).toMatchObject({ step: '04-touch', markup: saved })
  expect(redo.resumeTouch).toBeUndefined()
  status.steps['04-touch'] = { ...status.steps['04-touch']!, attempt: 2, handled: [redo.id] }
  write('status.json', JSON.stringify(status))
  const root = join(asset, '04-touch/.markup')
  cpSync(join(root, 'sent', saved.sha256), join(root, 'input'), { recursive: true })
  const result = PNG.sync.read(bytes)
  result.data[0] = 10 // Outside both masks.
  result.data[6 * 4] = 10 // In both masks.
  write(baseFile, PNG.sync.write(result))
  expect(value(compareMakerMarkup(dir, char, baseFile, AT, '04-touch')).outside).toMatchObject({ count: 1 })
})
