import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getPath, getSkillPathLink, listPaths, savePath, saveSkillPathLink } from '../../src/main/assets/pathStore'
import { DEFAULT_PATH_PLACEMENT, pathValue, type PathDraft } from '../../src/shared/paths'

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

describe('skill path links', () => {
  it('keeps the chosen name, time and coordinates through a new revision, external edits and deletion', () => {
    const original = pathValue(savePath(game, null, draft))
    const edit = { ref: original.path, sha256: original.sha256, startFrame: 1, placement: DEFAULT_PATH_PLACEMENT }
    const skillFile = join(game, 'assets/skills/slash/skill.json')
    mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
    writeFileSync(skillFile, 'keep skill bytes')
    expect(pathValue(getSkillPathLink(game, 'slash'))).toBeNull()
    const link = pathValue(saveSkillPathLink(game, 'slash', edit))
    expect(link).toMatchObject({ original: true, link: { ...original, version: 1, startFrame: 1 } })
    pathValue(savePath(game, original.path, { ...draft, name: '새 이름' }))
    expect(pathValue(getSkillPathLink(game, 'slash'))).toEqual(link)
    const file = join(folder(), original.path.id, 'v1.json')
    writeFileSync(file, JSON.stringify({ ...original.path, name: '밖에서 바꾼 이름' }))
    expect(pathValue(getSkillPathLink(game, 'slash'))).toEqual({ ...link, original: false })
    expect(saveSkillPathLink(game, 'other', edit).ok).toBe(false)
    rmSync(file)
    expect(pathValue(saveSkillPathLink(game, 'slash', { ...edit, startFrame: 2 }))).toMatchObject({
      original: false, link: { ...original, startFrame: 2 }
    })
    expect(readFileSync(skillFile, 'utf8')).toBe('keep skill bytes')
  })

  it('rejects escaped skill IDs, symlink sidecars and incompatible paths', () => {
    const original = pathValue(savePath(game, null, draft))
    const edit = { ref: original.path, sha256: original.sha256, startFrame: 0, placement: DEFAULT_PATH_PLACEMENT }
    expect(saveSkillPathLink(game, '../outside', edit).ok).toBe(false)
    const top = pathValue(savePath(game, null, { ...draft, view: 'top-down' }))
    expect(saveSkillPathLink(game, 'slash', { ...edit, ref: top.path, sha256: top.sha256 }).ok).toBe(false)
    expect(saveSkillPathLink(game, 'slash', { ...edit, startFrame: -1 }).ok).toBe(false)
    mkdirSync(join(folder(), '.skill-links'), { recursive: true })
    const other = join(game, 'other.json')
    writeFileSync(other, 'outside')
    symlinkSync(other, join(folder(), '.skill-links/slash.json'))
    expect(saveSkillPathLink(game, 'slash', edit).ok).toBe(false)
    expect(getSkillPathLink(game, 'slash').ok).toBe(false)
    expect(readFileSync(other, 'utf8')).toBe('outside')
  })
})
