import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGymService, type GymGame } from '../../src/main/gym/service'
import { paths } from '../../src/main/gym/store'
import { loadItemData } from '../../src/main/gym/view'
import { writeJsonAtomic } from '../../src/main/workbench'
import type { Attempt, SavedInput } from '../../src/shared/types'

const fixtures = join(__dirname, 'fixtures', 'gym')
let dir = ''
let game: GymGame
let channels: string[] = []
const gym = createGymService({
  emit: (channel) => {
    channels.push(channel)
  }
})

function put(rel: string, text: string): void {
  mkdirSync(join(game.path, rel, '..'), { recursive: true })
  writeFileSync(join(game.path, rel), text)
}

function runCalls(): number {
  return readFileSync(join(dir, 'argv.log'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('--gym-mode=run')).length
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wb-gymservice-'))
  game = { id: 'g1', path: join(dir, 'game'), name: 'Pixel Knights', godot: join(fixtures, 'fake-godot.mjs') }
  put('gym/coyote_time.tscn', readFileSync(join(fixtures, 'coyote_time.tscn'), 'utf8'))
  put('gym/coyote_time.gd', readFileSync(join(fixtures, 'coyote_time.gd'), 'utf8'))
  put('maps/ledge_small.tscn', readFileSync(join(fixtures, 'ledge_small.tscn'), 'utf8'))
  mkdirSync(join(game.path, '.godot'))
  const a = JSON.parse(readFileSync(join(fixtures, 'attempt-2.json'), 'utf8')) as Attempt
  const input: SavedInput = {
    version: 1, item: 'coyote_time', fps: 60, seed: 1234, frames: 108, actions: a.actions, presses: a.presses,
    name: 'coyote_time-1', savedFrom: { session: '20261031-140200', attempt: 2 },
    fingerprint: (await loadItemData(game.path, 'coyote_time'))?.def.fingerprint ?? '', savedAt: new Date(2026, 9, 31, 14, 4).toISOString()
  }
  writeJsonAtomic(paths.input(game.path, 'coyote_time-1'), input)
  process.env.FAKE_GODOT_LOG = join(dir, 'argv.log')
  channels = []
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('gym service', () => {
  it('drops 시도가 없습니다 once R ran after an empty play window', async () => {
    process.env.FAKE_GODOT_MODE = 'none'
    expect(await gym.play(game, 'coyote_time')).toEqual({ ok: true })
    await vi.waitFor(() => expect(channels).toContain('wb:gym-play-ended'))
    expect((await gym.getGymItem(game, 'coyote_time', null))?.statusLine.sentence).toBe('시도가 없습니다. 직접 해 보기를 다시 누릅니다.')

    process.env.FAKE_GODOT_MODE = 'result'
    expect(await gym.run(game, 'coyote_time')).toEqual({ ok: true })
    expect((await gym.getGymItem(game, 'coyote_time', null))?.statusLine.sentence).toBe(
      '저장한 입력 1개 중 1개가 실패합니다. 아래 ‘에이전트에게 고쳐 달라고 하기’로 맡기고, 결과가 오면 R로 다시 검사합니다.'
    )
  })

  it('starts R once when it is pressed twice quickly', async () => {
    process.env.FAKE_GODOT_MODE = 'result'
    const results = await Promise.all([gym.run(game, 'coyote_time'), gym.run(game, 'coyote_time')])
    expect(results).toEqual([{ ok: true }, { ok: false, message: '확인하는 중입니다.' }])
    expect(runCalls()).toBe(1)
  })
})
