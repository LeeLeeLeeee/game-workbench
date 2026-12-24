import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { sha256 } from '../../src/main/infra/jsonStore'
import { liveGameView } from '../../src/main/liveGame'
import { LIVE_FILE, type LiveGame } from '../../src/shared/liveGame'

const PID = 4242, SKILL = 'assets/skills/slash/skill.json', OTHER = 'assets/skills/poke/skill.json', PEOPLE = 'workbench-characters.json', STATUSES = 'workbench-statuses.json'
let game = ''
const skill = { version: 1, id: 'slash', name: '베기', character: 'hunter', damage: 3, combat: { status: 'burn' } }
const people = { version: 1, characters: { hunter: { hp: 12 }, spear: { speed: 80 } } }

const put = (path: string, value: unknown): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  mkdirSync(dirname(join(game, path)), { recursive: true })
  writeFileSync(join(game, path), text)
  return text
}
const used = (value: unknown): { sha256: string; data: unknown } => ({ sha256: sha256(JSON.stringify(value)), data: value })
function live(patch: Partial<LiveGame> = {}): void {
  put(LIVE_FILE, { version: 1, pid: PID, at: '2026-12-24T05:00:00Z', reopen: [], failed: null,
    files: { [SKILL]: used(skill), [PEOPLE]: used(people), [STATUSES]: used({ version: 1, statuses: { burn: { ms: 900 }, chill: { ms: 500 } } }) }, ...patch })
}
const ofSkill = () => liveGameView(game, PID, { skill: 'slash' })
const ofHunter = () => liveGameView(game, PID, { character: 'hunter' })

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-live-'))
  put('.workbench/settings.json', { characterDir: 'assets/characters' })
  put('assets/characters/hunter/asset.json', { version: 1, kind: 'character' })
  put(SKILL, skill)
  put(PEOPLE, people)
  put(STATUSES, { version: 1, statuses: { burn: { ms: 900 }, chill: { ms: 500 } } })
  live()
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('앱이 켠 창이 없거나, 닫힌 게임이 남긴 파일이거나, 파일이 없으면 아무것도 보이지 않는다', () => {
  expect(liveGameView(game, undefined, { skill: 'slash' })).toBeNull()
  expect(liveGameView(game, PID + 1, { skill: 'slash' })).toBeNull()
  put(LIVE_FILE, '{"version": 1, "pid"')
  expect(ofSkill()).toBeNull()
  rmSync(join(game, LIVE_FILE))
  expect(ofSkill()).toBeNull()
})

it('저장한 값이 게임이 읽은 값과 다르면 앞의 값이고, 이 화면이 쓰지 않는 값은 따지지 않는다', () => {
  expect(ofSkill()).toMatchObject({ state: 'same', damage: { game: 3, now: 3 } })
  expect(ofHunter()).toMatchObject({ state: 'same' })
  // Another character and another status: nothing of this screen.
  put(PEOPLE, { ...people, characters: { ...people.characters, spear: { speed: 10 } } })
  put(STATUSES, { version: 1, statuses: { burn: { ms: 900 }, chill: { ms: 10 } } })
  expect(ofSkill()?.state).toBe('same')
  expect(ofHunter()?.state).toBe('same')

  put(SKILL, { ...skill, damage: 4 })
  expect(ofSkill()).toMatchObject({ state: 'old', damage: { game: 3, now: 4 } })
  expect(ofHunter()?.state).toBe('old')
  put(SKILL, skill)
  put(STATUSES, { version: 1, statuses: { burn: { ms: 10 } } })
  expect(ofSkill()?.state).toBe('old')
})

it('게임이 켜진 뒤 만든 스킬은 아직 없고, 방이 아직 쓰지 않은 캐릭터 그림은 앞의 값이 아니다', () => {
  put(OTHER, { ...skill, id: 'poke', name: '찌르기', combat: undefined })
  expect(liveGameView(game, PID, { skill: 'poke' })?.state).toBe('old')
  rmSync(join(game, OTHER), { recursive: true })
  const asset = 'assets/characters/hunter/asset.json', files = { [SKILL]: used(skill), [PEOPLE]: used(people), [STATUSES]: used({ version: 1, statuses: { burn: { ms: 900 }, chill: { ms: 500 } } }) }
  live({ files: { ...files, [asset]: { sha256: 'before' } } })
  expect(ofHunter()?.state).toBe('old')
  live({ files: { ...files, [asset]: { sha256: 'before' } }, reopen: [asset] })
  expect(ofHunter()?.state).toBe('reopen')
  expect(ofSkill()?.state).toBe('reopen')
})

it('못 읽었으면 어느 파일이 왜 그런지 말한다', () => {
  live({ failed: { at: '2026-12-24T05:01:00Z', files: [{ path: SKILL, why: '파일이 중간에서 끊겼습니다.' }, { path: PEOPLE, why: '빈 파일입니다.' }] } })
  put(SKILL, '{"version": 1, "dam')
  expect(ofSkill()).toMatchObject({ state: 'failed', damage: { game: 3 }, failed: [{ name: '「베기」', why: '파일이 중간에서 끊겼습니다.' }, { name: PEOPLE }] })
})
