import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getPath, listPaths, savePath } from '../../src/main/assets/pathStore'
import { pathValue, type PathDraft } from '../../src/shared/paths'

let game: string
beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-paths-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

const draft: PathDraft = {
  name: '반달', meaning: '무기 끝이 가는 길', view: 'side', anchor: 'actorFeet', kind: 'timed',
  backdrop: { width: 96, height: 80 }, points: [{ x: 4, y: -42, tMs: 0 }, { x: 17, y: -2, tMs: 180 }]
}
const folder = () => join(game, 'art/make/.paths')

describe('path store', () => {
  it('reopens the identical immutable revision and gives it the original-byte hash', () => {
    expect(pathValue(listPaths(game)).revisions).toEqual([])
    const first = pathValue(savePath(game, null, { ...draft, meaning: '  칼끝\n움직임  ' }))
    const file = join(folder(), first.path.id, 'v1.json')
    const bytes = readFileSync(file)
    expect(first.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(first.path.meaning).toBe('칼끝 움직임')
    expect(pathValue(getPath(game, first.path))).toEqual(first)

    const second = pathValue(savePath(game, first.path, { ...draft, name: '새 이름' }))
    expect(second.path).toMatchObject({ id: first.path.id, revision: 2, name: '새 이름' })
    expect(savePath(game, first.path, { ...draft, name: '다른 창의 이름' })).toMatchObject({ ok: false, message: expect.stringContaining('최신 판') })
    expect(readFileSync(file)).toEqual(bytes)
    expect(pathValue(getPath(game, second.path))).toEqual(second)
    expect(pathValue(listPaths(game)).revisions.map(({ name }) => name)).toEqual(['새 이름', '반달'])
  })

  it('rejects escapes and links at the directory and file levels', () => {
    expect(getPath(game, { id: '../outside', revision: 1 }).ok).toBe(false)
    mkdirSync(join(game, 'art'), { recursive: true })
    symlinkSync(game, join(game, 'art/make'))
    expect(savePath(game, null, draft).ok).toBe(false)
    rmSync(join(game, 'art/make'))
    const first = pathValue(savePath(game, null, draft))
    const file = join(folder(), first.path.id, 'v1.json')
    const other = join(game, 'other.json')
    writeFileSync(other, readFileSync(file))
    rmSync(file)
    symlinkSync(other, file)
    expect(getPath(game, first.path).ok).toBe(false)
    expect(pathValue(listPaths(game)).problems[0]).toContain('일반 파일')
  })

  it('reports invalid complete files and ignores temporary writes', () => {
    const { path } = pathValue(savePath(game, null, draft))
    const dir = join(folder(), path.id)
    writeFileSync(join(dir, 'v2.json'), JSON.stringify(path))
    writeFileSync(join(dir, 'v3.json'), '{broken')
    writeFileSync(join(dir, '.v4.tmp'), JSON.stringify(path))
    const list = pathValue(listPaths(game))
    expect(list.revisions.map(({ revision }) => revision)).toEqual([1])
    expect(list.problems).toHaveLength(2)
    expect(list.problems).toContainEqual(expect.stringContaining('파일 이름'))
    expect(getPath(game, { id: path.id, revision: 3 }).ok).toBe(false)
  })
})
