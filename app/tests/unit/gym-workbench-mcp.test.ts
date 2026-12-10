import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { setupToolHandlerTests } from './fixtures/workbench-mcp'

describe('tool handler', () => {
  const { fixture, run, result, addRing, skill } = setupToolHandlerTests()

  it('attempt results go through gym.py once, after the app’s own checks; nothing adopts', async () => {
    addRing()
    result(await run('save_skill', { gameId: 'g1', skill }))
    const created = result(await run('create_experiment', { gameId: 'g1', name: 'Slam', skillId: 'skill-1', target: { name: 'bat_cave' }, request: { want: '묵직하게' } }))
    const base = { gameId: 'g1', experimentId: String(created.experimentId), attemptId: 'a1' }
    const input = result(await run('get_attempt', base))
    const bundle = (input.input as { bundle: { skill: Record<string, unknown>; effects: unknown[] } }).bundle
    const attemptDir = String(input.dir)
    // No result yet: nothing to show, and the renderer is not even asked.
    expect(await run('capture_attempt', { ...base, show: 'result', moment: 'contact' })).toMatchObject({ ok: false, code: 'no-result' })
    expect(fixture.commands).toEqual([])
    const broken = { ...bundle, skill: { ...bundle.skill, effects: [{ effect: 'nope-1', at: 'hit', when: 'hit', attach: 'contact' }] } }
    expect(await run('save_attempt_result', { ...base, summary: 'x', bundle: broken })).toMatchObject({ ok: false, code: 'invalid' })
    expect(await run('save_attempt_result', { ...base, summary: 'x', bundle: { ...bundle, skill: { ...bundle.skill, character: 'bat_cave', motion: 'idle' } } })).toMatchObject({ ok: false, code: 'changed-actor' })
    // Experiments change skill values only (M35c): an effect that differs from the start input is refused.
    const louder = (bundle.effects as Record<string, unknown>[]).map((effect) => ({ ...effect, name: '바뀐 고리' }))
    expect(await run('save_attempt_result', { ...base, summary: 'x', bundle: { ...bundle, effects: louder } })).toMatchObject({ ok: false, code: 'changed-effects' })
    expect(existsSync(join(attemptDir, 'result.json'))).toBe(false)
    expect(existsSync(join(attemptDir, 'work'))).toBe(false)
    const saved = result(await run('save_attempt_result', { ...base, summary: '정지 길게', changes: [{ animFrame: 5, text: '정지 140ms' }], bundle: { ...bundle, skill: { ...bundle.skill, staging: { ...(bundle.skill.staging as object), hitstop: 140 } } } }))
    expect(saved.state).toBe('review')
    expect(JSON.parse(readFileSync(join(attemptDir, 'result.json'), 'utf8')).changes).toEqual([{ frame: 5, text: '정지 140ms' }])
    expect(await run('save_attempt_result', { ...base, summary: '다시', bundle })).toMatchObject({ ok: false, code: 'already-saved' })
    expect(await run('mark_attempt', { ...base, status: 'failed', reason: '늦게' })).toMatchObject({ ok: false, code: 'gym-tool' })
    const experiment = JSON.parse(readFileSync(join(fixture.game, 'gym/experiments', String(created.experimentId), 'experiment.json'), 'utf8')) as { adopted: unknown }
    expect(experiment.adopted).toBeNull()
    // Renderer refusals come back as they are, never as success.
    fixture.rendererReply = { ok: false, code: 'user-editing', message: '편집 중', hint: '저장 후 다시' }
    expect(await run('open_attempt', { ...base, show: 'result' })).toMatchObject({ ok: false, code: 'user-editing', hint: '저장 후 다시' })
  })
})
