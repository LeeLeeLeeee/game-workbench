import { DEFAULT_COMBAT } from '../../src/shared/combat'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startBridge, type Bridge, type ToolOutcome } from '../../src/main/mcp/bridge'
import { createToolHandler, type OpsDeps } from '../../src/main/mcp/ops'
import { callApp } from '../../src/mcp/bridgeClient'
import { MCP_NOT_SUPPORTED, MCP_TOOL_NAMES, type McpToolName } from '../../src/shared/mcpCatalog'
import { PARAM_SCHEMAS, parseToolArgs, TOOL_ARGS, TOOL_TEXT } from '../../src/shared/mcpSchemas'
import { PARAM_SPECS, parseEffect, parseSkill, TEMPLATES } from '../../src/shared/playAssets'
import type { AppControlCommand, AppControlReply, ScreenState } from '../../src/shared/types'

const REPO = join(__dirname, '..', '..', '..')
const CHARS = join(REPO, 'examples/sprite-lab/assets/characters')
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('one tool list', () => {
  it.each([
    ['save_effect', 'effect', parseEffect],
    ['save_skill', 'skill', parseSkill]
  ] as const)('%s documents a valid v2 example', (tool, field, parseFile) => {
    const example = JSON.parse(TOOL_TEXT[tool].description.split('\n예시 ')[1]) as Record<string, unknown>
    expect(example).toMatchObject({ version: 2 })
    expect(parseToolArgs(tool, { gameId: 'g1', [field]: example })).toMatchObject({ ok: true })
    expect(parseFile({ id: 'new', ...example })).toMatchObject({ ok: true })
  })

  it('the schemas, the README and the ranges come from the same catalog', () => {
    expect(Object.keys(TOOL_ARGS).sort()).toEqual([...MCP_TOOL_NAMES].sort())
    const readme = readFileSync(join(REPO, 'tools/workbench-mcp/README.md'), 'utf8')
    for (const name of MCP_TOOL_NAMES) expect(readme).toContain(`\`${name}\``)
    for (const line of MCP_NOT_SUPPORTED) expect(readme).toContain(line)
    for (const style of ['ring', 'dust', 'sparks', 'trail', 'slash', 'lines', 'orb', 'streak'] as const) {
      const numeric = Object.keys(PARAM_SCHEMAS[style].shape).filter((key) => !['color', 'core', 'tint', 'colorSource', 'colors', 'shape'].includes(key)).sort()
      expect(numeric).toEqual(PARAM_SPECS[style].map((spec) => spec.key).sort())
      expect(PARAM_SCHEMAS[style].safeParse(TEMPLATES[style].params).success).toBe(true)
    }
  })
})

describe('local bridge', () => {
  let userData = ''
  let bridge: Bridge | null = null
  const calls: string[] = []
  beforeEach(async () => {
    userData = mkdtempSync(join(tmpdir(), "wb-bridge user's-"))
    calls.length = 0
    bridge = await startBridge({ userData, appVersion: 'test', handle: async (tool, args) => ({ ok: true, result: { tool, args } }), onCall: (tool) => calls.push(tool) })
  })
  afterEach(async () => {
    await bridge?.close()
    rmSync(userData, { recursive: true, force: true })
  })
  const discovery = (): { port: number; token: string; pid: number } => JSON.parse(readFileSync(join(userData, 'workbench-mcp.json'), 'utf8')) as { port: number; token: string; pid: number }
  const post = (headers: Record<string, string>, body = '{"tool":"workbench_status","args":{}}', path = '/v1/call'): Promise<Response> =>
    fetch(`http://127.0.0.1:${discovery().port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })

  it('listens on loopback only with a private discovery file and refuses calls without the token or from a browser', async () => {
    expect(statSync(join(userData, 'workbench-mcp.json')).mode & 0o777).toBe(0o600)
    expect(discovery().pid).toBe(process.pid)
    expect(discovery().token).toMatch(/^[0-9a-f]{64}$/)
    const auth = { authorization: `Bearer ${discovery().token}` }
    expect((await post({})).status).toBe(401)
    expect((await post({ authorization: 'Bearer nope' })).status).toBe(401)
    expect((await post({ ...auth, origin: 'http://evil.test' })).status).toBe(403)
    expect((await post(auth, '{"tool":"run_shell","args":{}}')).status).toBe(404)
    expect((await post(auth, '{nope')).status).toBe(400)
    expect((await post(auth, undefined, '/v1/other')).status).toBe(404)
    const ok = await post(auth)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ ok: true, result: { tool: 'workbench_status', args: {} } })
    expect(calls).toEqual(['workbench_status'])
  })

  it('the client finds the app, and reports a closed or stale app as recoverable', async () => {
    const options = { userData, appDir: '/apps/work bench' }
    expect(await callApp(options, 'list_characters', { gameId: 'g' })).toEqual({ ok: true, result: { tool: 'list_characters', args: { gameId: 'g' } } })
    // A newer app wrote its own file: closing the old bridge must not delete it.
    const newer = { ...discovery(), token: 'f'.repeat(64) }
    await bridge?.close()
    bridge = null
    expect(existsSync(join(userData, 'workbench-mcp.json'))).toBe(false)
    const missing = await callApp(options, 'workbench_status', {})
    expect(missing).toMatchObject({ ok: false, code: 'app-not-running' })
    expect(missing.ok ? '' : missing.hint).toContain("cd '/apps/work bench' && npm run start")
    writeFileSync(join(userData, 'workbench-mcp.json'), JSON.stringify(newer))
    expect(await callApp(options, 'workbench_status', {})).toMatchObject({ ok: false, code: 'app-not-running' }) // port closed
    writeFileSync(join(userData, 'workbench-mcp.json'), JSON.stringify({ ...newer, pid: 2 ** 22 + 12345 }))
    const stale = await callApp(options, 'workbench_status', {})
    expect(stale.ok ? '' : stale.message).toContain('종료')
  })
})

describe('tool handler', () => {
  let game = ''
  const commands: AppControlCommand[] = []
  let unsaved: string[] = []
  let rendererReply: AppControlReply | null = null
  const screen = (): ScreenState => ({ tab: 'skills', gameId: 'g1', modal: null, gymMode: 'experiments', stage: null, unsaved })
  const deps = (): OpsDeps => ({
    games: () => [{ id: 'g1', path: game, name: 'Game', godotPath: null }],
    repo: REPO, python: 'python3', appVersion: 'test',
    renderer: async (command) => {
      commands.push(command)
      if (rendererReply) return rendererReply
      return { ok: true, screen: screen(), stage: null, timeline: null, png: null }
    },
    reveal: () => undefined,
    captureWindow: async () => null
  })
  const run = (tool: McpToolName, args: unknown): Promise<ToolOutcome> => createToolHandler(deps())(tool, args)
  const result = (outcome: ToolOutcome): Record<string, unknown> => {
    if (!outcome.ok) throw new Error(`${outcome.code}: ${outcome.message}`)
    return outcome.result as Record<string, unknown>
  }
  const ring = { name: '고리', style: 'ring', params: { color: '#ff8a2a', lifeMs: 220, startRadius: 2, endRadius: 14, thickness: 1, squash: 80 } }
  const skill = { name: '내려찍기', character: 'slime_lava', motion: 'attack', activeStart: 3, hitFrame: 4, activeEnd: 5, hitboxes: [{ id: 'attack', from: 3, to: 5, group: 1, box: { x: 8, y: -40, width: 24, height: 28 } }],
    combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' } },
    damage: 1, cooldownMs: 600, staging: { hitstop: 70, flash: 90, knockback: 8, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 },
    effects: [{ effect: 'ring-1', at: 'hit', when: 'hit', attach: 'contact' }] }

  beforeEach(() => {
    game = mkdtempSync(join(tmpdir(), 'wb-ops-'))
    for (const [name, motion] of [['bat_cave', 'idle'], ['slime_lava', 'attack']]) {
      mkdirSync(join(game, 'assets/characters', name), { recursive: true })
      for (const file of [`${motion}.png`, 'asset.json']) copyFileSync(join(CHARS, name, file), join(game, 'assets/characters', name, file))
    }
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    commands.length = 0
    unsaved = []
    rendererReply = null
  })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  it('checks arguments, games and the app’s file rules before writing anything', async () => {
    expect(await run('list_characters', { gameId: 'g1', extra: 1 })).toMatchObject({ ok: false, code: 'bad-arguments' })
    expect(await run('list_characters', { gameId: 'nope' })).toMatchObject({ ok: false, code: 'unknown-game' })
    expect(await run('save_effect', { gameId: 'g1', effect: { ...ring, params: { ...ring.params, lifeMs: 99999 } } })).toMatchObject({ ok: false, code: 'bad-arguments' })
    expect(await run('save_effect', { gameId: 'g1', effect: { ...ring, params: { ...ring.params, startRadius: 20, endRadius: 10 } } })).toMatchObject({ ok: false, code: 'invalid' })
    expect(existsSync(join(game, 'assets/effects'))).toBe(false)
    expect(result(await run('save_effect', { gameId: 'g1', effect: ring })).id).toBe('ring-1')
    expect(await run('save_skill', { gameId: 'g1', skill: { ...skill, effects: [{ effect: 'gone-1', at: 'hit', when: 'hit', attach: 'contact' }] } })).toMatchObject({ ok: false, code: 'invalid' })
    expect(result(await run('save_skill', { gameId: 'g1', skill })).id).toBe('skill-1')
    // The user is editing ring-1 in the app: no silent overwrite.
    unsaved = ['effect:ring-1 이펙트 ‘고리’ 저장 안 한 변경']
    expect(await run('save_effect', { gameId: 'g1', effect: { ...ring, id: 'ring-1', name: '바뀐 고리' } })).toMatchObject({ ok: false, code: 'user-editing' })
    unsaved = []
    // A style change must still fit the skills that reference it (a trail cannot sit on the contact point).
    const trail = { id: 'ring-1', name: '잔상', style: 'trail', params: TEMPLATES.trail.params }
    expect(await run('save_effect', { gameId: 'g1', effect: trail })).toMatchObject({ ok: false, code: 'breaks-skills' })
    expect(result(await run('save_effect', { gameId: 'g1', effect: { ...ring, id: 'ring-1', name: '바뀐 고리' } })).created).toBe(false)
  })

  it('round-trips a smooth sheet from list_effects_skills through save_effect', async () => {
    const dir = join(game, 'assets/effects/swipe')
    mkdirSync(dir, { recursive: true })
    const sheet = { file: 'sheet.png', frameWidth: 2048, frameHeight: 16, frameCount: 1, durations: [40],
      loop: false, anchor: { x: 0, y: 8 }, display: 'smooth', resolution: 2.5 }
    const layer = { id: 'layer-1', style: 'sheet', trigger: 'inherit', delayMs: 0, follow: 'world', order: 0, offsetX: 0, offsetY: 0, scale: 1, sheet }
    const effect = { id: 'swipe', version: 2, name: 'Swipe', description: '', layers: [layer] }
    const file = join(dir, 'effect.json')
    writeFileSync(file, JSON.stringify(effect))
    writeFileSync(join(dir, sheet.file), PNG.sync.write(new PNG({ width: sheet.frameWidth, height: sheet.frameHeight })))
    const list = result(await run('list_effects_skills', { gameId: 'g1' }))
    const definition = (list.effects as { definition: typeof effect }[])[0].definition
    expect(definition.layers[0].sheet).toEqual(sheet)
    expect(result(await run('save_effect', { gameId: 'g1', effect: definition }))).toMatchObject({ id: 'swipe', created: false })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ layers: [{ sheet }] })
    expect(await run('save_effect', { gameId: 'g1', effect: { ...definition, layers: [{ ...layer, sheet: { ...sheet, display: 'pixel', resolution: 1 } }] } }))
      .toMatchObject({ ok: false, code: 'invalid' })
  })

  it('attempt results go through gym.py once, after the app’s own checks; nothing adopts', async () => {
    result(await run('save_effect', { gameId: 'g1', effect: ring }))
    result(await run('save_skill', { gameId: 'g1', skill }))
    const created = result(await run('create_experiment', { gameId: 'g1', name: 'Slam', skillId: 'skill-1', target: { name: 'bat_cave' }, request: { want: '묵직하게' } }))
    const base = { gameId: 'g1', experimentId: String(created.experimentId), attemptId: 'a1' }
    const input = result(await run('get_attempt', base))
    const bundle = (input.input as { bundle: { skill: Record<string, unknown>; effects: unknown[] } }).bundle
    const attemptDir = String(input.dir)
    // No result yet: nothing to show, and the renderer is not even asked.
    expect(await run('capture_attempt', { ...base, show: 'result', moment: 'contact' })).toMatchObject({ ok: false, code: 'no-result' })
    expect(commands).toEqual([])
    const broken = { ...bundle, skill: { ...bundle.skill, effects: [{ effect: 'nope-1', at: 'hit', when: 'hit', attach: 'contact' }] } }
    expect(await run('save_attempt_result', { ...base, summary: 'x', bundle: broken })).toMatchObject({ ok: false, code: 'invalid' })
    expect(await run('save_attempt_result', { ...base, summary: 'x', bundle: { ...bundle, skill: { ...bundle.skill, character: 'bat_cave', motion: 'idle' } } })).toMatchObject({ ok: false, code: 'changed-actor' })
    expect(existsSync(join(attemptDir, 'result.json'))).toBe(false)
    expect(existsSync(join(attemptDir, 'work'))).toBe(false)
    const saved = result(await run('save_attempt_result', { ...base, summary: '정지 길게', changes: [{ animFrame: 5, text: '정지 140ms' }], bundle: { ...bundle, skill: { ...bundle.skill, staging: { ...(bundle.skill.staging as object), hitstop: 140 } } } }))
    expect(saved.state).toBe('review')
    expect(JSON.parse(readFileSync(join(attemptDir, 'result.json'), 'utf8')).changes).toEqual([{ frame: 5, text: '정지 140ms' }])
    expect(await run('save_attempt_result', { ...base, summary: '다시', bundle })).toMatchObject({ ok: false, code: 'already-saved' })
    expect(await run('mark_attempt', { ...base, status: 'failed', reason: '늦게' })).toMatchObject({ ok: false, code: 'gym-tool' })
    const experiment = JSON.parse(readFileSync(join(game, 'gym/experiments', String(created.experimentId), 'experiment.json'), 'utf8')) as { adopted: unknown }
    expect(experiment.adopted).toBeNull()
    // Renderer refusals come back as they are, never as success.
    rendererReply = { ok: false, code: 'user-editing', message: '편집 중', hint: '저장 후 다시' }
    expect(await run('open_attempt', { ...base, show: 'result' })).toMatchObject({ ok: false, code: 'user-editing', hint: '저장 후 다시' })
  })

  it('preserves omitted sound links in old saves and results, accepts explicit removal and rejects missing sounds', async () => {
    const dir = join(game, 'assets/sounds/sound-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'sound.json'), JSON.stringify({ version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }))
    writeFileSync(join(dir, 'source.wav'), Buffer.from('RIFF0000WAVE'))
    result(await run('save_effect', { gameId: 'g1', effect: ring }))
    const sounds = [{ sound: 'sound-1', at: 'hit', when: 'hit', frame: 0, volume: 100 }]
    result(await run('save_skill', { gameId: 'g1', skill: { ...skill, sounds } }))
    result(await run('save_skill', { gameId: 'g1', skill: { ...skill, id: 'skill-1' } }))
    const saved = (): { sounds: unknown[] } => JSON.parse(readFileSync(join(game, 'assets/skills/skill-1/skill.json'), 'utf8')) as { sounds: unknown[] }
    expect(saved().sounds).toEqual(sounds)
    expect(await run('save_skill', { gameId: 'g1', skill: { ...skill, id: 'skill-1', sounds: [{ ...sounds[0], sound: 'gone-1' }] } })).toMatchObject({ ok: false, code: 'invalid' })
    const created = result(await run('create_experiment', { gameId: 'g1', name: '소리 보존', skillId: 'skill-1', target: { name: 'bat_cave' }, request: { want: '정지' } }))
    const base = { gameId: 'g1', experimentId: String(created.experimentId), attemptId: 'a1' }
    const view = result(await run('get_attempt', base))
    const bundle = (view.input as { bundle: { skill: Record<string, unknown>; effects: unknown[] } }).bundle
    delete bundle.skill.sounds
    result(await run('save_attempt_result', { ...base, summary: '옛 도구', bundle }))
    const proposal = JSON.parse(readFileSync(join(String(view.dir), 'result.json'), 'utf8')) as { bundle: { skill: { sounds: unknown[] } } }
    expect(proposal.bundle.skill.sounds).toEqual(sounds)
    result(await run('save_skill', { gameId: 'g1', skill: { ...skill, id: 'skill-1', sounds: [] } }))
    expect(saved().sounds).toEqual([])
  })

  it('when the screen cannot be read, existing effects and skills are not overwritten; reads and new files still work', async () => {
    result(await run('save_effect', { gameId: 'g1', effect: ring }))
    result(await run('save_skill', { gameId: 'g1', skill }))
    const files = [join(game, 'assets/effects/ring-1/effect.json'), join(game, 'assets/skills/skill-1/skill.json')]
    const before = files.map((file) => readFileSync(file, 'utf8'))
    rendererReply = { ok: false, code: 'timeout', message: '앱 화면이 제때 응답하지 않았습니다.' }
    const effect = await run('save_effect', { gameId: 'g1', effect: { ...ring, id: 'ring-1', name: '바뀐 고리' } })
    expect(effect).toMatchObject({ ok: false, code: 'screen-unknown' })
    expect(effect.ok ? '' : effect.hint).toContain('새 이펙트 만들기와 조회는 지금도')
    expect(await run('save_skill', { gameId: 'g1', skill: { ...skill, id: 'skill-1', damage: 2 } })).toMatchObject({ ok: false, code: 'screen-unknown' })
    expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(before)
    expect(result(await run('save_effect', { gameId: 'g1', effect: { ...ring, name: '새 고리' } })).id).toBe('ring-2')
    expect(result(await run('save_skill', { gameId: 'g1', skill: { ...skill, name: '새 스킬' } })).id).toBe('skill-2')
    expect(result(await run('list_effects_skills', { gameId: 'g1' })).effects).toHaveLength(2)
    expect(result(await run('workbench_status', {})).screenProblem).toContain('제때')
    // A renderer that throws instead of answering does not let the overwrite through either.
    const throwing = createToolHandler({ ...deps(), renderer: async () => { throw new Error('창이 사라짐') } })
    expect(await throwing('save_effect', { gameId: 'g1', effect: { ...ring, id: 'ring-1', name: '바뀐 고리' } })).toMatchObject({ ok: false, code: 'internal' })
    expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(before)
  })

  it('through the bridge, calls run one at a time: each window capture shows its own target, parallel saves keep one whole result, a failed call does not block the rest', async () => {
    result(await run('save_effect', { gameId: 'g1', effect: ring }))
    result(await run('save_skill', { gameId: 'g1', skill }))
    const created = result(await run('create_experiment', { gameId: 'g1', name: 'Slam', skillId: 'skill-1', target: { name: 'bat_cave' }, request: { want: '묵직하게' } }))
    const base = { gameId: 'g1', experimentId: String(created.experimentId) }
    type Bundle = { skill: Record<string, unknown> & { staging: Record<string, number> }; effects: unknown[] }
    const bundle = (result(await run('get_attempt', { ...base, attemptId: 'a1' })).input as { bundle: Bundle }).bundle
    result(await run('save_attempt_result', { ...base, attemptId: 'a1', summary: '첫 결과', bundle }))
    expect(result(await run('request_attempt', { ...base, request: { want: '다시' }, fromAttempt: 'a1' })).attemptId).toBe('a2')
    const a2 = join(game, 'gym/experiments', base.experimentId, 'attempts/a2')
    mkdirSync(join(a2, 'work'))
    writeFileSync(join(a2, 'work/bundle.json'), '에이전트가 쓰던 초안')

    // A fake app window: showing a target takes a moment, and a window screenshot takes longer and shows whatever is on
    // screen when it finishes. Without one-call-at-a-time, the next call's target would end up in the earlier screenshot.
    let shown = '없음'
    const encode = (text: string): string => Buffer.from(text).toString('base64')
    const userData = mkdtempSync(join(tmpdir(), "wb-queue user's-"))
    const handler = createToolHandler({
      ...deps(),
      renderer: async (command) => {
        if (command.kind === 'state') throw new Error('화면 연결이 끊김')
        if (command.kind === 'capture') {
          await sleep(5)
          shown = `${command.target.attemptId} ${command.target.show} ${command.moment ?? ''}`
        }
        return { ok: true, screen: screen(), stage: null, timeline: null, png: command.kind === 'capture' ? encode(`무대 ${shown}`) : null }
      },
      captureWindow: async () => {
        await sleep(30)
        return encode(`창 ${shown}`)
      }
    })
    const served = await startBridge({ userData, appVersion: 'test', handle: handler, onCall: () => undefined })
    try {
      const options = { userData, appDir: '/apps/wb' }
      const window = (attemptId: string, show: string, moment: string): Promise<unknown> => callApp(options, 'capture_attempt', { ...base, attemptId, show, moment, area: 'window' })
      const save = (summary: string, hitstop: number): Promise<unknown> => callApp(options, 'save_attempt_result', { ...base, attemptId: 'a2', summary, bundle: { ...bundle, skill: { ...bundle.skill, staging: { ...bundle.skill.staging, hitstop } } } })
      const outcomes = await Promise.all([
        window('a1', 'result', 'contact'), save('정지 111', 111), window('a1', 'input', 'start'),
        callApp(options, 'save_effect', { gameId: 'g1', effect: { ...ring, id: 'ring-1', name: '바뀐 고리' } }),
        save('정지 177', 177), window('a1', 'result', 'end')
      ]) as ToolOutcome[]
      const [contact, first, start, failed, second, end] = outcomes
      const picture = (outcome: ToolOutcome): string => outcome.ok && outcome.image ? Buffer.from(outcome.image.data, 'base64').toString() : `${outcome.ok ? 'no image' : outcome.code}`
      expect([contact, start, end].map(picture)).toEqual(['창 a1 result contact', '창 a1 input start', '창 a1 result end'])
      // The call that failed (renderer gone) is answered as a failure, wrote nothing, and the calls queued after it ran.
      expect(failed).toMatchObject({ ok: false, code: 'internal' })
      expect(JSON.parse(readFileSync(join(game, 'assets/effects/ring-1/effect.json'), 'utf8')).name).toBe('고리')
      const saves = [first, second]
      expect(saves.filter((outcome) => outcome.ok)).toHaveLength(1)
      expect(saves.filter((outcome) => !outcome.ok).map((outcome) => outcome.ok ? '' : outcome.code)).toEqual(['already-saved'])
      const saved = JSON.parse(readFileSync(join(a2, 'result.json'), 'utf8')) as { summary: string; bundle: Bundle }
      expect(saved.summary).toBe(`정지 ${saved.bundle.skill.staging.hitstop}`)
      expect(JSON.parse(readFileSync(join(a2, 'agent.json'), 'utf8')).status).toBe('done')
      // The agent's own work file is never used for an MCP save; each save writes its own copy.
      expect(readFileSync(join(a2, 'work/bundle.json'), 'utf8')).toBe('에이전트가 쓰던 초안')
      expect(readdirSync(join(a2, 'work')).filter((name) => name.startsWith('mcp-result-'))).toHaveLength(1)
      // The queue keeps going after all of that.
      expect(picture(await callApp(options, 'capture_attempt', { ...base, attemptId: 'a2', show: 'result', moment: 'start', area: 'window' }) as ToolOutcome)).toBe('창 a2 result start')
    } finally {
      await served.close()
      rmSync(userData, { recursive: true, force: true })
    }
  })
})
