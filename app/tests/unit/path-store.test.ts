import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getPath, getSkillPathLink, listPaths, savePath, saveSkillPathLink } from '../../src/main/assets/pathStore'
import { exportPathEffect } from '../../src/main/assets/pathEffect'
import { deleteSkill, readEffect } from '../../src/main/assets/playAssets'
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

  it('appends an edited old revision only with the latest known revision and skips an identical draft', () => {
    const first = pathValue(savePath(game, null, draft))
    const second = pathValue(savePath(game, first.path, { ...draft, name: '둘째 판' }))
    const base = { id: first.path.id, revision: 1, latestRevision: 2 }

    expect(savePath(game, base, { ...draft, meaning: '  ' + draft.meaning + '\n' })).toMatchObject({
      ok: false, message: '저장할 변경이 없습니다.'
    })
    const third = pathValue(savePath(game, base, { ...draft, meaning: '첫 판을 고친 뜻' }))
    expect(third.path).toMatchObject({ revision: 3, name: draft.name, meaning: '첫 판을 고친 뜻' })
    expect(savePath(game, base, { ...draft, name: '동시에 저장한 판' }).ok).toBe(false)
    expect(pathValue(listPaths(game)).revisions.map(({ revision }) => revision)).toEqual([3, 2, 1])
    expect(pathValue(getPath(game, first.path))).toEqual(first)
    expect(pathValue(getPath(game, second.path))).toEqual(second)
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

describe('path application', () => {
  const editFor = ({ path, sha256 }: ReturnType<typeof saveSnapshot>) => ({
    ref: path, sha256, startFrame: 0, placement: DEFAULT_PATH_PLACEMENT
  })

  function saveSnapshot() {
    return pathValue(savePath(game, null, draft))
  }

  it.each(['quarter', 'top-down'])('refuses to apply side paths with a %s production view', (view) => {
    const source = saveSnapshot()
    mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
    writeFileSync(join(game, 'assets/skills/slash/skill.json'), '{}')
    writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view }))
    expect(exportPathEffect(game, source.path, source.sha256, DEFAULT_PATH_PLACEMENT)).toMatchObject({ ok: false })
    expect(saveSkillPathLink(game, 'slash', editFor(source))).toMatchObject({ ok: false })
    expect(existsSync(join(game, 'assets/effects'))).toBe(false)
    expect(pathValue(getSkillPathLink(game, 'slash'))).toBeNull()
  })

  it('removes the guide copy with its skill, keeping the source for other skills', () => {
    const source = saveSnapshot()
    for (const id of ['slash', 'other']) {
      const dir = join(game, 'assets/skills', id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'skill.json'), '{}')
      pathValue(saveSkillPathLink(game, id, editFor(source)))
    }
    expect(deleteSkill(game, 'slash')).toEqual({ ok: true, id: 'slash' })
    const reusedDir = join(game, 'assets/skills/slash')
    mkdirSync(reusedDir)
    writeFileSync(join(reusedDir, 'skill.json'), JSON.stringify({ name: '새 스킬' }))
    expect(pathValue(getSkillPathLink(game, 'slash'))).toBeNull()
    expect(pathValue(getSkillPathLink(game, 'other'))?.link.path).toEqual(source.path)
    expect(pathValue(getPath(game, source.path))).toEqual(source)
  })

  it('publishes an effect whose name and description contain supplementary Unicode characters', () => {
    const name = '🌙'.repeat(40)
    const meaning = '🌙'.repeat(300)
    const source = pathValue(savePath(game, null, { ...draft, name, meaning }))
    const result = exportPathEffect(game, source.path, source.sha256, DEFAULT_PATH_PLACEMENT)
    if (!result.ok) throw new Error(result.message)
    expect(readEffect(game, result.id).effect).toMatchObject({ name, description: meaning })
    expect(savePath(game, null, { ...draft, name: name + '🌙' }).ok).toBe(false)
  })
})
