import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteSkill, listPlayAssets } from '../../src/main/assets/playAssets'
import { importSkillNames, previewSkillNamesImport, readSkillNames, setSkillNames } from '../../src/main/assets/skillNames'
import { sha256 } from '../../src/main/infra/jsonStore'
import { newSkill } from '../../src/shared/playAssets'

let game: string
const table = 'workbench-skills.json'
const source = 'data/assets.json'
const pathFor = (skill: string): string => `res://assets/skills/${skill}/skill.json`
const entry = (skill: string) => ({ skill, path: pathFor(skill) })

function put(file: string, contents: string): void {
  const absolute = join(game, file)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, contents)
}

function json(file: string, data: unknown): void { put(file, JSON.stringify(data)) }
function hash(file: string): string { return sha256(readFileSync(join(game, file))) }

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-skill-names-'))
  for (const id of ['skill-1', 'skill-2']) json(pathFor(id).slice(6), newSkill(id, id, 'hero', 'attack', 4, 1, 'melee'))
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

it('reads absence and external edits and reports the SHA of the exact file', () => {
  expect(readSkillNames(game)).toEqual({ table: { version: 1, skills: {} }, sha256: null, problems: [] })
  json(table, { version: 1, skills: { hero_attack_red: entry('skill-1') } })
  expect(readSkillNames(game)).toEqual({
    table: { version: 1, skills: { hero_attack_red: entry('skill-1') } }, sha256: hash(table), problems: []
  })
  json(table, { version: 1, skills: { hero_attack_blue: entry('skill-2') } })
  expect(readSkillNames(game).table.skills).toEqual({ hero_attack_blue: entry('skill-2') })
})

it.each(['{oops', '{"version":2,"skills":{}}', '{"version":1,"skills":[]}'])('rejects a malformed table %s', (bytes) => {
  put(table, bytes)
  expect(readSkillNames(game)).toMatchObject({ table: { version: 1, skills: {} }, sha256: hash(table), problems: [expect.any(String)] })
  expect(setSkillNames(game, 'skill-1', ['hero_attack'], hash(table))).toMatchObject({ ok: false })
  expect(readFileSync(join(game, table), 'utf8')).toBe(bytes)
})

it('shows invalid names, mismatched paths, and missing skills while keeping valid entries', () => {
  json(table, { version: 1, skills: {
    hero_attack: entry('skill-1'), BAD: entry('skill-2'),
    mismatched: { skill: 'skill-2', path: pathFor('skill-1') }, missing: entry('skill-3')
  } })
  const read = readSkillNames(game)
  expect(read.table.skills).toEqual({ hero_attack: entry('skill-1') })
  expect(read.problems).toEqual([expect.stringContaining('BAD'), expect.stringContaining('mismatched'), expect.stringContaining('missing')])
})

it('writes several names, rejects stale writes, and moves one name without editing the skills', () => {
  const original = ['skill-1', 'skill-2'].map((id) => hash(pathFor(id).slice(6)))
  expect(setSkillNames(game, 'skill-1', ['Invalid'], null)).toMatchObject({ ok: false })
  expect(setSkillNames(game, 'skill-1', ['attack', 'special'], null)).toEqual({ ok: true })
  expect(setSkillNames(game, 'skill-2', ['attack'], null)).toEqual({ ok: false, message: '다른 곳에서 바뀌었습니다. 다시 읽은 뒤 누르세요.' })
  expect(setSkillNames(game, 'skill-2', ['attack'], hash(table))).toEqual({ ok: true })
  expect(listPlayAssets(game).skills.map(({ id, gameNames }) => [id, gameNames])).toEqual([['skill-1', ['special']], ['skill-2', ['attack']]])
  expect(['skill-1', 'skill-2'].map((id) => hash(pathFor(id).slice(6)))).toEqual(original)
})

it('keeps invalid rows when names are edited and refuses to overwrite one', () => {
  const invalid = { Hero_Attack: entry('skill-1'), wrong_path: { skill: 'skill-1', path: pathFor('skill-2') } }
  json(table, { version: 1, skills: { ...invalid, old_attack: entry('skill-1') } })
  expect(setSkillNames(game, 'skill-1', ['new_attack'], hash(table))).toEqual({ ok: true })
  const before = hash(table)
  expect(setSkillNames(game, 'skill-2', ['wrong_path'], before)).toMatchObject({ ok: false })
  expect(hash(table)).toBe(before)
  expect(JSON.parse(readFileSync(join(game, table), 'utf8'))).toEqual({ version: 1, skills: { ...invalid, new_attack: entry('skill-1') } })
  expect(readSkillNames(game).problems).toHaveLength(2)
})

it('reports malformed import JSON in Korean', () => {
  put(source, '{broken')
  expect(previewSkillNamesImport(game, source)).toEqual({ skills: {}, problems: ['JSON 형식이 올바르지 않습니다.'] })
})

it('imports only valid new skill paths and reports script references without rewriting the source', () => {
  json(table, { version: 1, skills: { existing: entry('skill-2') } })
  json(source, { skills: { hero_attack_red: pathFor('skill-1'), existing: pathFor('skill-1'), INVALID: pathFor('skill-1'),
    crab_slam: pathFor('skill-3'), wrong_path: 'res://elsewhere/skill.json' }, sounds: { dig: 'res://sounds/dig.ogg' } })
  const references = ['scripts/attacks.gd', 'scripts/enemy.gd', 'scripts/mine_hud.gd']
  for (const file of references) put(file, 'const ASSETS = "res://data/assets.json"\n')
  put('scripts/map.gd', 'const MAP = "res://data/map.json"\n')
  const originals = [source, ...references].map(hash)
  expect(previewSkillNamesImport(game, '../assets.json')).toMatchObject({ skills: {}, problems: [expect.any(String)] })
  expect(previewSkillNamesImport(game, source)).toMatchObject({
    count: 5, skills: { hero_attack_red: entry('skill-1') }, problems: ['existing', 'INVALID', 'crab_slam', 'wrong_path']
      .map((name) => expect.stringContaining(`가져오지 못함: ${name}`))
  })
  expect(importSkillNames(game, source, null)).toMatchObject({ ok: false })
  expect(importSkillNames(game, source, hash(table))).toEqual({ ok: true, references })
  expect(JSON.parse(readFileSync(join(game, table), 'utf8'))).toEqual({
    version: 1, skills: { existing: entry('skill-2'), hero_attack_red: entry('skill-1') }
  })
  expect([source, ...references].map(hash)).toEqual(originals)
  expect(readSkillNames(game, true).imports).toEqual([{ source, names: ['hero_attack_red'], references }])
})

it('remembers all imported paths, and shows only paths the game still reads while the table exists', () => {
  const custom = 'data/actions.json'
  const script = 'scripts/attacks.gd'
  const another = 'scripts/enemy.gd'
  json(source, { skills: { hero_attack: pathFor('skill-1') } })
  json(custom, { skills: { enemy_attack: pathFor('skill-2') } })
  put(script, 'const ASSETS = "res://data/assets.json"\n')
  expect(importSkillNames(game, './' + source, null)).toEqual({ ok: true, references: [script] })
  expect(importSkillNames(game, custom, hash(table))).toEqual({ ok: true, references: [] })
  expect(readSkillNames(game, true).imports).toEqual([{ source, names: ['hero_attack'], references: [script] }])

  put(script, 'const ASSETS = "res://data/assets.json.copy"\n')
  put(another, "const ASSETS = 'res://data/actions.json'\n")
  expect(readSkillNames(game, true).imports).toEqual([{ source: custom, names: ['enemy_attack'], references: [another] }])
  expect(JSON.parse(readFileSync(join(game, '.workbench/skill-name-imports.json'), 'utf8'))).toEqual([
    { source, names: ['hero_attack'] }, { source: custom, names: ['enemy_attack'] }
  ])
  rmSync(join(game, table))
  expect(readSkillNames(game, true).imports ?? []).toEqual([])
})

it('leaves the table unwritten if the import record cannot be read', () => {
  json(source, { skills: { hero_attack: pathFor('skill-1') } })
  put('.workbench/skill-name-imports.json', '{broken')
  expect(importSkillNames(game, source, null)).toMatchObject({ ok: false })
  expect(existsSync(join(game, table))).toBe(false)
})

it('checks whether deletion is allowed without deleting the skill', () => {
  expect(setSkillNames(game, 'skill-1', ['hero_attack_red'], null)).toEqual({ ok: true })
  const refused = {
    ok: false, message: '게임에서 hero_attack_red로 부르는 스킬입니다. 이름을 먼저 빼세요.'
  }
  expect(deleteSkill(game, 'skill-1', true)).toMatchObject(refused)
  expect(deleteSkill(game, 'skill-1')).toMatchObject(refused)
  expect(existsSync(join(game, pathFor('skill-1').slice(6)))).toBe(true)
  expect(setSkillNames(game, 'skill-1', [], hash(table))).toEqual({ ok: true })
  expect(deleteSkill(game, 'skill-1', true)).toEqual({ ok: true, id: 'skill-1' })
  expect(existsSync(join(game, pathFor('skill-1').slice(6)))).toBe(true)
  expect(deleteSkill(game, 'skill-1')).toMatchObject({ ok: true })
})
