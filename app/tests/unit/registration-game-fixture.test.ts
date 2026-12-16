import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { missingRegistrationGame } from '../fixtures/registration-game'

vi.mock('node:child_process', async (original) => ({
  ...await original<typeof import('node:child_process')>(),
  spawnSync: vi.fn()
}))

const name = 'ink-archive'
const kit = join(homedir(), 'agent-lab/_lead/w69/kit/games', name)
const old = join(homedir(), 'agent-lab/games', name)
const result = (status: number) => ({ status }) as ReturnType<typeof spawnSync>

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

describe('registration game repository lookup', () => {
  it('prefers the configured repository when it has the required commit', () => {
    vi.stubEnv('WB_REGISTRATION_GAMES', '/test/preferred')
    vi.mocked(spawnSync).mockReturnValue(result(0))
    expect(missingRegistrationGame(name)).toBeUndefined()
    expect(vi.mocked(spawnSync).mock.calls.map(call => call[1]?.[1])).toEqual(['/test/preferred/ink-archive'])
  })

  it('falls back through kit and old location when earlier repositories lack the commit', () => {
    vi.stubEnv('WB_REGISTRATION_GAMES', '/test/fallback')
    vi.mocked(spawnSync).mockReturnValueOnce(result(1)).mockReturnValueOnce(result(1)).mockReturnValueOnce(result(0))
    expect(missingRegistrationGame(name)).toBeUndefined()
    expect(vi.mocked(spawnSync).mock.calls.map(call => call[1]?.[1])).toEqual(['/test/fallback/ink-archive', kit, old])
  })

  it('uses the kit when the configured repository lacks the commit', () => {
    vi.stubEnv('WB_REGISTRATION_GAMES', '/test/kit-fallback')
    vi.mocked(spawnSync).mockReturnValueOnce(result(1)).mockReturnValueOnce(result(0))
    expect(missingRegistrationGame(name)).toBeUndefined()
    expect(vi.mocked(spawnSync).mock.calls.map(call => call[1]?.[1])).toEqual(['/test/kit-fallback/ink-archive', kit])
  })

  it('lists all three locations and the required commit when none is usable', () => {
    vi.stubEnv('WB_REGISTRATION_GAMES', '/test/missing')
    vi.mocked(spawnSync).mockReturnValue(result(1))
    const message = missingRegistrationGame(name)
    expect(message).toContain('/test/missing/ink-archive')
    expect(message).toContain(kit)
    expect(message).toContain(old)
    expect(message).toContain('45b0e2be648a215130dff985ac481e7f730435d6')
  })

  it('mentions the environment variable even when it is unset', () => {
    vi.stubEnv('WB_REGISTRATION_GAMES', '')
    vi.mocked(spawnSync).mockReturnValue(result(1))
    expect(missingRegistrationGame(name)).toContain('$WB_REGISTRATION_GAMES/ink-archive (not set)')
  })
})
