import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { experimentTarget } from '../../src/main/gym/experimentTarget'
import { addFeedback, applyAttempt, attemptRunLaunch, createExperiment, deleteExperimentAttempt, getExperiment, listExperiments, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { createEffect, createSkill, listPlayAssets, saveSkill } from '../../src/main/assets/playAssets'
import { effectDefinition, newSkill, skillDefinition, TEMPLATES, withDelivery, type PlayBundle } from '../../src/shared/playAssets'
import type { GymFailure } from '../../src/shared/types'
import type { AttemptInput } from '../../src/shared/experiments'
import { DEFAULT_DELIVERY } from '../../src/shared/arena'
import { DEFAULT_COMBAT, DEFAULT_SCENE } from '../../src/shared/combat'

import { requestWiring } from '../../src/main/gym/wiring'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const REPO = join(__dirname, '..', '..', '..')
const CHARS = join(REPO, 'examples/sprite-lab/assets/characters')
const tool = (...args: string[]): string => execFileSync('python3', [join(REPO, 'tools/gym/gym.py'), ...args], { timeout: 30_000, killSignal: 'SIGKILL', encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

let game = ''
let bundle: PlayBundle
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-exp-'))
  for (const [name, motion] of [['bat_cave', 'attack'], ['slime_lava', 'idle']]) {
    mkdirSync(join(game, 'assets/characters', name), { recursive: true })
    copyFileSync(join(CHARS, name, `${motion}.png`), join(game, 'assets/characters', name, `${motion}.png`))
    copyFileSync(join(CHARS, name, 'asset.json'), join(game, 'assets/characters', name, 'asset.json'))
  }
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  const ring = createEffect(game, { version: 1, id: 'x', name: '고리', description: '', ...TEMPLATES.ring })
  if (!ring.ok) throw new Error(ring.message)
  const skill = createSkill(game, { ...newSkill('x', '물기', 'bat_cave', 'attack', 8, 4, 'melee'), effects: [{ effect: ring.id, at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }] })
  if (!skill.ok) throw new Error(skill.message)
  const list = listPlayAssets(game)
  const s = list.skills[0].skill
  if (!s) throw new Error('skill')
  bundle = { skill: s, effects: list.effects.flatMap((e) => e.effect ? [e.effect] : []) }
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

function start(): { id: string; dir: (attempt: string) => string } {
  const created = createExperiment(game, { name: 'Bite feels weak', kind: 'staging', targetLabel: '스킬 물기', scene: null, importedFrom: null,
    staging: { bundle, conditions: { target: { name: 'slime_lava', motion: 'idle', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 4172 } } })
  if (!created.ok) throw new Error(created.message)
  return { id: created.id, dir: (attempt) => join(game, 'gym/experiments', created.id, 'attempts', attempt) }
}

function result(dir: string, hitstop: number, summary: string): void {
  const work = join(dir, 'work')
  mkdirSync(work, { recursive: true })
  const input = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8')) as { staging: { bundle: PlayBundle } }
  const next = { ...input.staging.bundle, skill: { ...input.staging.bundle.skill, staging: { ...input.staging.bundle.skill.staging, hitstop } } }
  writeFileSync(join(work, 'bundle.json'), JSON.stringify(next))
  tool('start', dir)
  tool('result', dir, '--bundle', join(work, 'bundle.json'), '--summary', summary, '--change', '5:정지를 늘림')
}

describe('gym experiments', () => {
  it('can request again after an attempt could not be written, and says why an experiment cannot be made', () => {
    const { id, dir } = start()
    const request = { want: '더 늘리기', keep: '', problem: '' }
    const metadata = join(game, 'gym/experiments', id, 'experiment.json')
    // The attempt's files are written, then the experiment that lists it cannot be.
    mkdirSync(join(game, 'gym/experiments', id, 'attempts'), { recursive: true })
    chmodSync(join(game, 'gym/experiments', id), 0o500)
    try { expect(saveRequest(game, REPO, id, request, null)).toMatchObject({ ok: false }) } finally { chmodSync(join(game, 'gym/experiments', id), 0o700) }
    expect(existsSync(dir('a1'))).toBe(false)
    expect(JSON.parse(readFileSync(metadata, 'utf8')).attempts).toEqual([])
    expect(saveRequest(game, REPO, id, request, null)).toMatchObject({ ok: true, id: 'a1' })

    const root = join(game, 'gym/experiments')
    chmodSync(root, 0o500)
    try {
      const made = createExperiment(game, { name: 'x', kind: 'logic', targetLabel: 'x', scene: 'item', importedFrom: null, staging: null })
      expect(made).toMatchObject({ ok: false, message: expect.stringContaining('EACCES') })
    } finally { chmodSync(root, 0o700) }
  })

  it('keeps the rest of 할 일 when the experiments folder cannot be read', () => {
    mkdirSync(join(game, 'gym'), { recursive: true })
    writeFileSync(join(game, 'gym/experiments'), 'not a folder')
    const items = experimentTarget.collectTodoItems('g', game, { repo: REPO, runOf: () => null, queued: () => null } as unknown as Parameters<typeof experimentTarget.collectTodoItems>[2])
    expect(items).toMatchObject([{ title: '실험', short: '읽을 수 없음', task: expect.stringContaining('실험 폴더를 읽을 수 없습니다') }])
  })

  it('trashes only the latest attempt, restoring the earlier attempt and clearing adoption', async () => {
    const { id, dir } = start()
    const trash = async (path: string): Promise<void> => rmSync(path, { recursive: true })
    const request = { want: '더 늘리기', keep: '', problem: '' }
    expect(saveRequest(game, REPO, id, request, null)).toMatchObject({ ok: true, id: 'a1' })
    expect(saveRequest(game, REPO, id, request, null)).toMatchObject({ ok: true, id: 'a2' })
    const metadata = join(game, 'gym/experiments', id, 'experiment.json')
    writeFileSync(metadata, JSON.stringify({ ...getExperiment(game, REPO, id).experiment, adopted: 'a2' }))
    expect(await deleteExperimentAttempt(game, REPO, id, 'a1', trash)).toMatchObject({ ok: false })
    expect(await deleteExperimentAttempt(game, REPO, id, 'a2', async () => { throw new Error('휴지통 실패') })).toEqual({ ok: false, message: '휴지통 실패' })
    expect(getExperiment(game, REPO, id).experiment.adopted).toBe('a2')
    expect(existsSync(dir('a2'))).toBe(true)
    expect(await deleteExperimentAttempt(game, REPO, id, 'a2', trash)).toEqual({ ok: true })
    expect(getExperiment(game, REPO, id).experiment.adopted).toBeNull()
    expect(getExperiment(game, REPO, id).attempts.map((a) => a.record.id)).toEqual(['a1'])
    expect(existsSync(dir('a2'))).toBe(false)
    expect(await deleteExperimentAttempt(game, REPO, id, 'a1', trash)).toEqual({ ok: true })
    expect(existsSync(metadata)).toBe(false)
  })

  it('trashes an unreadable experiment only if it is still unreadable', async () => {
    const { id } = start()
    const metadata = join(game, 'gym/experiments', id, 'experiment.json')
    const trash = async (path: string): Promise<void> => rmSync(path, { recursive: true })
    expect(await deleteExperimentAttempt(game, REPO, id, '', trash)).toMatchObject({ ok: false })
    expect(existsSync(metadata)).toBe(true)
    writeFileSync(metadata, '{')
    expect(await deleteExperimentAttempt(game, REPO, id, '', trash)).toEqual({ ok: true })
    expect(existsSync(metadata)).toBe(false)
  })

  it('carries verified failure evidence to a retry unless a new run is selected', () => {
    const created = createExperiment(game, { name: 'Fix jump', kind: 'logic', targetLabel: 'Jump', scene: 'coyote_time', importedFrom: null, staging: null })
    if (!created.ok) throw new Error(created.message)
    const run: GymFailure = {
      game: 'Test', item: 'coyote_time', runId: 'r1', inputPath: 'gym/inputs/coyote_time-1.json',
      resultPath: '.workbench/runs/coyote_time/r1.json', failedFrame: 101, expected: null, actual: null, snapshotPath: null
    }
    const dir = (attempt: string): string => join(game, 'gym/experiments', created.id, 'attempts', attempt)
    const inputPath = (attempt: string): string => join(dir(attempt), 'input.json')
    const input = (attempt: string): AttemptInput => JSON.parse(readFileSync(inputPath(attempt), 'utf8'))
    const markdown = (attempt: string): string => readFileSync(join(dir(attempt), 'request.md'), 'utf8')
    const request = { want: '점프 고치기', problem: '', keep: '' }
    const save = (from: string | null, failure?: GymFailure) => saveRequest(game, REPO, created.id, request, from, failure)

    expect(save(null, run)).toEqual({ ok: true, id: 'a1' })
    expect(save('a1')).toEqual({ ok: true, id: 'a2' })
    expect(input('a2').logic?.run).toEqual(run)
    expect(markdown('a2')).toContain('## 고른 실패 실행\n- 실행 ID: r1')

    const replacement = { ...run, runId: 'r2', resultPath: '.workbench/runs/coyote_time/r2.json' }
    expect(save('a1', replacement)).toEqual({ ok: true, id: 'a3' })
    expect(input('a3').logic?.run).toEqual(replacement)
    expect(markdown('a3')).toContain('## 고른 실패 실행\n- 실행 ID: r2')

    writeFileSync(inputPath('a1'), JSON.stringify({ ...input('a1'), request: { ...request, want: '변경' } }))
    expect(save('a1')).toEqual({ ok: true, id: 'a4' })
    expect(save('a4')).toEqual({ ok: true, id: 'a5' })
    for (const id of ['a4', 'a5']) {
      expect(input(id).logic).not.toHaveProperty('run')
      expect(markdown(id)).not.toContain('고른 실패 실행')
    }
  })

  // V3 (audit-r2 60): a v2 skill's file keeps only hitboxes; the screens read the one-box preview, which a raw input
  // bundle lacked, so the diff of an experiment whose skill was deleted stopped the whole screen.
  it('reads an attempt input and the start of a v2 skill with its preview box derived, as results are', () => {
    // A bundle as a skill file or Workbench MCP writes it (skillDefinition): no preview box.
    const created = createExperiment(game, { name: 'Bite as written', kind: 'staging', targetLabel: '스킬 물기', scene: null, importedFrom: null,
      staging: { bundle: { ...bundle, skill: skillDefinition(bundle.skill) as PlayBundle['skill'] }, conditions: { target: { name: 'slime_lava', motion: 'idle', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 4172 } } })
    if (!created.ok) throw new Error(created.message)
    const id = created.id
    const dir = (attempt: string): string => join(game, 'gym/experiments', id, 'attempts', attempt)
    saveRequest(game, REPO, id, { want: '묵직하게', problem: '', keep: '' }, null)
    const written = (JSON.parse(readFileSync(join(dir('a1'), 'input.json'), 'utf8')) as { staging: { bundle: PlayBundle } }).staging.bundle.skill
    expect(written.version).toBe(2)
    expect(written.hitbox).toBeUndefined()
    const box = written.hitboxes?.[0]?.box
    expect(box).toBeDefined()
    // Read only (V3 review P3): the files are the same before and after the read.
    const files = [join(dir('a1'), 'input.json'), join(game, 'gym/experiments', id, 'experiment.json')]
    const before = files.map((file) => readFileSync(file, 'utf8'))
    const view = getExperiment(game, REPO, id)
    expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(before)
    expect(view.attempts[0].input?.staging?.bundle.skill.hitbox).toEqual(box)
    expect(view.experiment.start.staging?.bundle.skill.hitbox).toEqual(box)
  })

  it('keeps combat conditions, prop metadata and reaction images across agent revisions and detects changed inputs', () => {
    const prop = join(game, 'assets/characters/rock')
    mkdirSync(prop)
    writeFileSync(join(prop, 'prop.json'), JSON.stringify({ anchor: [8, 24], collision: { x: 3, y: 21, width: 10, height: 3 } }))
    copyFileSync(join(CHARS, 'slime_lava/idle.png'), join(prop, 'prop.png'))
    const combat = { ...DEFAULT_SCENE, prop: 'rock', reactions: { ...DEFAULT_SCENE.reactions, light: 'idle' } }
    const skillCombat = { ...DEFAULT_COMBAT, delivery: { kind: 'melee' as const } }
    const created = createExperiment(game, { name: '실제 피격', kind: 'staging', targetLabel: '피격', scene: null, importedFrom: null,
      staging: { bundle: { ...bundle, skill: { ...bundle.skill, combat: skillCombat } }, conditions: { target: { name: 'slime_lava', motion: 'idle', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 42, combat } } })
    if (!created.ok) throw new Error(created.message)
    const dir = join(game, 'gym/experiments', created.id, 'attempts/a1')
    saveRequest(game, REPO, created.id, { want: '더 오래 경직', problem: '', keep: '거리 고정' }, null)
    let view = getExperiment(game, REPO, created.id)
    expect(view.attempts[0].input?.staging?.conditions.combat).toEqual(combat)
    expect(view.attempts[0].input?.staging?.files.map((f) => f.path)).toContain('assets/characters/rock/prop.json')
    expect(readFileSync(join(dir, 'request.md'), 'utf8')).toContain('고정 비교 조건')
    result(dir, 100, '정지 변경')
    expect(getExperiment(game, REPO, created.id).attempts[0].result?.bundle?.skill.combat).toEqual(skillCombat)
    writeFileSync(join(prop, 'prop.json'), '{}')
    view = getExperiment(game, REPO, created.id)
    expect(view.attempts[0].adoptBlock).toContain('rock/prop.json')
  })
  it('request → agent result → review; agent completion is not adoption; a revision keeps the earlier attempt and adoption', () => {
    const { id, dir } = start()
    expect(readFileSync(join(game, 'gym/experiments/.gdignore'), 'utf8')).toBe('')
    const a1 = saveRequest(game, REPO, id, { want: '묵직하게', problem: '약함', keep: '모션 유지' }, null)
    expect(a1).toEqual({ ok: true, id: 'a1' })
    let view = getExperiment(game, REPO, id)
    expect(view.attempts[0].state).toBe('waiting')
    expect(view.attempts[0].adoptBlock).toContain('에이전트 결과 없음')
    expect(setVerdict(game, REPO, id, 'a1', { kind: 'adopt' }).ok).toBe(false)
    expect(view.attempts[0].commands.claude).toContain(dir('a1'))
    expect(attemptRunLaunch(game, REPO, id, 'a1')).toEqual({ cwd: REPO, gameDir: game, prompt: expect.stringContaining(`${dir('a1')}/request.md`), dirs: [dir('a1')], edit: [dir('a1')], bash: ['tools/agent/run python3 tools/gym/gym.py *'] })
    expect(() => attemptRunLaunch(game, REPO, id, 'a9')).toThrow('없는 시도입니다.')
    expect(readFileSync(join(dir('a1'), 'request.md'), 'utf8')).toContain('tools/gym/gym.py start')

    result(dir('a1'), 120, '정지 120ms')
    expect(() => attemptRunLaunch(game, REPO, id, 'a1')).toThrow('결과가 저장된 시도입니다.')
    view = getExperiment(game, REPO, id)
    expect(view.attempts[0].state).toBe('review') // agent done, user has not decided
    expect(view.experiment.adopted).toBeNull()
    expect(view.attempts[0].result?.bundle?.skill.staging.hitstop).toBe(120)
    expect(listExperiments(game)[0]).toMatchObject({ state: 'review', attempts: 1, adopted: null })

    expect(addFeedback(game, id, 'a1', { text: '발동 4프레임에 고리가 먼저 사라짐', frame: 4, timeMs: 380, phase: '발동' }).ok).toBe(true)
    expect(setVerdict(game, REPO, id, 'a1', { kind: 'adopt' })).toEqual({ ok: true, id: 'a1' })
    const a2 = saveRequest(game, REPO, id, { want: '고리를 더 오래', problem: '', keep: '정지 유지' }, 'a1')
    expect(a2).toEqual({ ok: true, id: 'a2' })
    view = getExperiment(game, REPO, id)
    const [first, second] = view.attempts
    expect(first.state).toBe('adopted')
    expect(first.result?.summary).toBe('정지 120ms')
    expect(second.input?.feedback.map((f) => f.text)).toEqual(['발동 4프레임에 고리가 먼저 사라짐'])
    expect(second.input?.staging?.bundle.skill.staging.hitstop).toBe(120) // starts from a1's result
    expect(view.experiment.adopted).toBe('a1') // a new attempt keeps the adopted version
    expect(readFileSync(join(dir('a2'), 'request.md'), 'utf8')).toContain('애니 4 · 발동')
  })

  it('a late result stays with its own attempt; a result for another input or attempt is refused', () => {
    const { id, dir } = start()
    saveRequest(game, REPO, id, { want: '1', problem: '', keep: '' }, null)
    saveRequest(game, REPO, id, { want: '2', problem: '', keep: '' }, 'a1')
    result(dir('a1'), 90, 'late a1') // arrives after a2 was made
    let view = getExperiment(game, REPO, id)
    expect(view.attempts[0].result?.summary).toBe('late a1')
    expect(view.attempts[1].state).toBe('waiting')
    // A result copied into another attempt's folder (different input hash/attempt) is not that attempt's.
    copyFileSync(join(dir('a1'), 'result.json'), join(dir('a2'), 'result.json'))
    view = getExperiment(game, REPO, id)
    expect(view.attempts[1].state).toBe('invalid')
    expect(view.attempts[1].adoptBlock).toContain('다른 실험/시도')
    // An edited input.json no longer matches its hash: not reproducible, cannot be adopted.
    const input = join(dir('a1'), 'input.json')
    writeFileSync(input, readFileSync(input, 'utf8').replace('"want": "1"', '"want": "edited"'))
    view = getExperiment(game, REPO, id)
    expect(view.attempts[0].state).toBe('invalid')
    expect(setVerdict(game, REPO, id, 'a1', { kind: 'adopt' }).ok).toBe(false)
  })

  it('rerunning an agent command cannot overwrite a completed, adopted attempt', () => {
    // A bundle as a skill file or Workbench MCP writes it (skillDefinition): no preview box.
    const created = createExperiment(game, { name: 'Bite as written', kind: 'staging', targetLabel: '스킬 물기', scene: null, importedFrom: null,
      staging: { bundle: { ...bundle, skill: skillDefinition(bundle.skill) as PlayBundle['skill'] }, conditions: { target: { name: 'slime_lava', motion: 'idle', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 4172 } } })
    if (!created.ok) throw new Error(created.message)
    const id = created.id
    const dir = (attempt: string): string => join(game, 'gym/experiments', id, 'attempts', attempt)
    saveRequest(game, REPO, id, { want: '묵직하게', problem: '', keep: '' }, null)
    result(dir('a1'), 120, '보존할 결과')
    expect(setVerdict(game, REPO, id, 'a1', { kind: 'adopt' }).ok).toBe(true)
    const savedResult = readFileSync(join(dir('a1'), 'result.json'), 'utf8')
    const savedStatus = readFileSync(join(dir('a1'), 'agent.json'), 'utf8')
    for (const command of ['start', 'fail', 'result']) {
      expect(() => tool(command, dir('a1'), '--bundle', join(dir('a1'), 'work/bundle.json'), '--summary', '덮어쓰기', '--reason', '다시 실행')).toThrow()
      expect(readFileSync(join(dir('a1'), 'result.json'), 'utf8')).toBe(savedResult)
      expect(readFileSync(join(dir('a1'), 'agent.json'), 'utf8')).toBe(savedStatus)
    }
    expect(getExperiment(game, REPO, id).experiment.adopted).toBe('a1')
  })

  it('a result that changes an effect definition is refused: experiments change skill values only (M35c)', () => {
    const { id, dir } = start()
    saveRequest(game, REPO, id, { want: 'x', problem: '', keep: '' }, null)
    const work = join(dir('a1'), 'work')
    mkdirSync(work)
    const changed = {
      ...bundle,
      effects: bundle.effects.map((entry) => {
        const effect = effectDefinition(entry)
        if (effect.version !== 2) return effect
        return {
          ...effect,
          layers: effect.layers.map((layer) => layer.style === 'ring' ? { ...layer, params: { ...layer.params, endRadius: 30 } } : layer)
        }
      })
    }
    writeFileSync(join(work, 'bundle.json'), JSON.stringify(changed))
    tool('result', dir('a1'), '--bundle', join(work, 'bundle.json'), '--summary', '큰 고리')
    const attempt = getExperiment(game, REPO, id).attempts[0]
    expect(attempt.state).toBe('invalid')
    expect(attempt.resultProblem).toContain('시작 입력과 다른 이펙트: ring-1')
    expect(applyAttempt(game, REPO, id, 'a1', 'skill', '').ok).toBe(false)
    expect(listPlayAssets(game).effects.map((e) => e.id)).toEqual(['ring-1'])
  })

  it('a changed sprite blocks adoption; applying writes the skill values and keeps the shared effect; the tool cannot adopt', () => {
    const { id, dir } = start()
    saveRequest(game, REPO, id, { want: 'x', problem: '', keep: '' }, null)
    const work = join(dir('a1'), 'work')
    mkdirSync(work)
    const changed = { skill: { ...bundle.skill, damage: 3 }, effects: bundle.effects.map(effectDefinition) }
    writeFileSync(join(work, 'bundle.json'), JSON.stringify(changed))
    tool('result', dir('a1'), '--bundle', join(work, 'bundle.json'), '--summary', '피해 3')
    expect(() => tool('adopt', dir('a1'))).toThrow()
    const sprite = join(game, 'assets/characters/bat_cave/attack.png')
    const original = readFileSync(sprite)
    writeFileSync(sprite, Buffer.concat([original, Buffer.from([0])]))
    expect(getExperiment(game, REPO, id).attempts[0].adoptBlock).toContain('bat_cave/attack.png')
    writeFileSync(sprite, original)
    expect(setVerdict(game, REPO, id, 'a1', { kind: 'adopt' }).ok).toBe(true)
    const applied = applyAttempt(game, REPO, id, 'a1', 'skill', '')
    expect(applied.ok).toBe(true)
    const assets = listPlayAssets(game)
    expect(assets.effects.map((e) => e.id)).toEqual(['ring-1'])
    expect(assets.effects[0].effect).toMatchObject({ params: { endRadius: 14 } })
    expect(assets.skills[0].skill).toMatchObject({ damage: 3, effects: [{ effect: 'ring-1' }] })
  })

  it.each(['melee', 'area', 'projectile'] as const)('applies projectile tuning after an edit to %s without mixing delivery fields', (kind) => {
    const delivery = { kind: 'projectile' as const, speed: 160, radius: 6, lifetimeMs: 1600, pierce: false }
    const projectile = { ...withDelivery(bundle.skill, 'projectile'), combat: { ...DEFAULT_COMBAT, delivery } }
    const melee = withDelivery(projectile, 'melee')
    bundle = { ...bundle, skill: projectile }
    expect(saveSkill(game, projectile).ok).toBe(true)
    const { id, dir } = start()
    expect(saveRequest(game, REPO, id, { want: '관통을 켜고 경직을 늘림', problem: '', keep: '' }, null).ok).toBe(true)

    const work = join(dir('a1'), 'work')
    mkdirSync(work)
    const proposal = { ...bundle, skill: { ...projectile, combat: { ...projectile.combat, stunMs: 400, delivery: { ...delivery, pierce: true, radius: 25 } } } }
    writeFileSync(join(work, 'bundle.json'), JSON.stringify(proposal))
    tool('result', dir('a1'), '--bundle', join(work, 'bundle.json'), '--summary', '관통과 경직을 바꿈')
    const current = kind === 'projectile'
      ? { ...projectile, combat: { ...projectile.combat, delivery: { ...delivery, speed: 210 } } }
      : withDelivery(melee, kind)
    expect(saveSkill(game, current).ok).toBe(true)

    expect(applyAttempt(game, REPO, id, 'a1', 'skill', '').ok).toBe(true)
    const written = listPlayAssets(game).skills[0].skill
    expect(written?.combat?.delivery).toEqual(kind === 'projectile' ? { ...delivery, speed: 210, pierce: true, radius: 25 }
      : kind === 'area' ? { kind, radius: DEFAULT_DELIVERY.radius, lifetimeMs: DEFAULT_DELIVERY.lifetimeMs } : { kind })
    expect(written?.combat?.stunMs).toBe(400)
  })

  it('keeps the attack kind changed after the start, with its boxes, when the proposal reshaped the old boxes', () => {
    // shared 1 (w26-poteto-shared.md): melee at the start, the person turns it into a projectile, the agent widens the
    // old melee box by 2px. Each is valid; merging field by field gave a projectile with a box, refused at 확정.
    const { id, dir } = start()
    expect(saveRequest(game, REPO, id, { want: '공격 상자를 넓힘', problem: '', keep: '' }, null).ok).toBe(true)
    const work = join(dir('a1'), 'work')
    mkdirSync(work)
    const boxes = bundle.skill.hitboxes ?? []
    const wider = { ...bundle, skill: { ...bundle.skill, hitboxes: boxes.map((entry) => ({ ...entry, box: { ...entry.box, width: entry.box.width + 2 } })),
      combat: { ...bundle.skill.combat!, stunMs: 333 } } }
    writeFileSync(join(work, 'bundle.json'), JSON.stringify(wider))
    tool('result', dir('a1'), '--bundle', join(work, 'bundle.json'), '--summary', '공격 상자 2px')
    const projectile = withDelivery(bundle.skill, 'projectile')
    expect(saveSkill(game, projectile).ok).toBe(true)

    const applied = applyAttempt(game, REPO, id, 'a1', 'skill', '')
    expect(applied).toMatchObject({ ok: true })
    const written = listPlayAssets(game).skills[0].skill
    expect(written?.combat?.delivery?.kind).toBe('projectile')
    expect(written?.hitboxes).toEqual([])
    expect(written?.combat?.stunMs).toBe(333)
  })

  it('refuses experiment folders that leave the game', () => {
    const outside = mkdtempSync(join(tmpdir(), 'wb-out-'))
    mkdirSync(join(game, 'gym'))
    symlinkSync(outside, join(game, 'gym/experiments'))
    expect(start).toThrow()
    rmSync(outside, { recursive: true, force: true })
  })

  it('blocks adoption when timing metadata changes or a result omits its replay files', () => {
    const { id, dir } = start()
    saveRequest(game, REPO, id, { want: '타이밍 수정', problem: '', keep: '' }, null)
    result(dir('a1'), 120, '새 타이밍')
    const metadata = join(game, 'assets/characters/bat_cave/asset.json')
    const original = readFileSync(metadata)
    writeFileSync(metadata, Buffer.concat([original, Buffer.from('\n')]))
    expect(getExperiment(game, REPO, id).attempts[0].adoptBlock).toContain('bat_cave/asset.json')
    writeFileSync(metadata, original)
    expect(getExperiment(game, REPO, id).attempts[0].adoptBlock).toBeNull()
    const file = join(dir('a1'), 'result.json')
    const data = JSON.parse(readFileSync(file, 'utf8')) as { files: unknown[] }
    writeFileSync(file, JSON.stringify({ ...data, files: [] }))
    expect(getExperiment(game, REPO, id).attempts[0].adoptBlock).toContain('재생 파일 기록이 빠졌습니다')
    expect(setVerdict(game, REPO, id, 'a1', { kind: 'adopt' }).ok).toBe(false)
    expect(applyAttempt(game, REPO, id, 'a1', 'skill', '').ok).toBe(false)
  })

  it('refuses an attempts directory symlink without writing outside the game', () => {
    const { id } = start()
    const outside = mkdtempSync(join(tmpdir(), 'wb-attempt-out-'))
    symlinkSync(outside, join(game, 'gym/experiments', id, 'attempts'))
    try {
      const saved = saveRequest(game, REPO, id, { want: 'x', problem: '', keep: '' }, null)
      expect(saved.ok).toBe(false)
      expect(() => readFileSync(join(outside, 'a1/input.json'))).toThrow()
    } finally { rmSync(outside, { recursive: true, force: true }) }
  })
})

it('preserves omitted sound references in Python results, hashes audio inputs and permits explicit removal', () => {
  const sounds = [{ sound: 'sound-1', at: 'hit' as const, frame: 0, when: 'hit' as const, volume: 100 }]
  mkdirSync(join(game, 'assets/sounds/sound-1'), { recursive: true })
  writeFileSync(join(game, 'assets/sounds/sound-1/sound.json'), JSON.stringify({ version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }))
  writeFileSync(join(game, 'assets/sounds/sound-1/source.wav'), Buffer.from('RIFF0000WAVE'))
  bundle = { ...bundle, skill: { ...bundle.skill, sounds } }
  const { id, dir } = start()
  saveRequest(game, REPO, id, { want: '정지', problem: '', keep: '' }, null)
  expect(getExperiment(game, REPO, id).attempts[0].input?.staging?.files.map((f) => f.path)).toContain('assets/sounds/sound-1/source.wav')
  const old = { ...bundle, skill: { ...bundle.skill } }; delete old.skill.sounds
  const work = join(dir('a1'), 'work'); mkdirSync(work)
  writeFileSync(join(work, 'bundle.json'), JSON.stringify(old))
  tool('result', dir('a1'), '--bundle', join(work, 'bundle.json'), '--summary', '이전 형식')
  expect(getExperiment(game, REPO, id).attempts[0].result?.bundle?.skill.sounds).toEqual(sounds)
  saveRequest(game, REPO, id, { want: '소리 빼기', problem: '', keep: '' }, 'a1')
  const next = join(dir('a2'), 'work'); mkdirSync(next)
  writeFileSync(join(next, 'bundle.json'), JSON.stringify({ ...bundle, skill: { ...bundle.skill, sounds: [] } }))
  tool('result', dir('a2'), '--bundle', join(next, 'bundle.json'), '--summary', '연결 제거')
  expect(getExperiment(game, REPO, id).attempts[1].result?.bundle?.skill.sounds).toEqual([])
})

it('saves an empty wiring request with its target, reports changes and requires a current passing check', () => {
  const scene = 'battle.tscn'
  writeFileSync(join(game, scene), '[gd_scene format=3]\n')
  writeFileSync(join(game, 'old.gd'), 'extends Node\n')
  const requested = requestWiring({ id: 'test', name: 'Test', path: game, godot: null }, REPO, { skill: bundle.skill.id, scene: null, want: '' })
  if (!requested.ok || !requested.experiment) throw new Error(JSON.stringify(requested))
  const id = requested.experiment
  const dir = join(game, 'gym/experiments', id, 'attempts/a1')
  const view = () => getExperiment(game, REPO, id).attempts[0]
  expect(listExperiments(game)).toEqual([expect.objectContaining({ id, kind: 'wiring' })])
  expect(view().input?.wiring).toMatchObject({ skill: bundle.skill.id, target: 'slime_lava', scene: null })
  expect(attemptRunLaunch(game, REPO, id, 'a1')).toMatchObject({ edit: [game], dirs: [game] })

  writeFileSync(join(game, scene), '[gd_scene format=3]\n[node name="Battle" type="Node2D"]\n')
  writeFileSync(join(game, 'new.gd'), 'extends Node2D\n')
  rmSync(join(game, 'old.gd'))
  tool('result', dir, '--summary', 'Connected', '--scene', scene)
  expect(view().result?.scene).toBe(scene)
  expect(view().wiringFiles).toEqual(expect.arrayContaining([
    { path: scene, change: 'changed' }, { path: 'new.gd', change: 'added' }, { path: 'old.gd', change: 'deleted' }
  ]))
  const adopt = () => setVerdict(game, REPO, id, 'a1', { kind: 'adopt' })
  expect(adopt()).toMatchObject({ ok: false, message: expect.stringContaining('검사 기록이 없습니다') })
  const check = { version: 1, scene, sceneProblem: null, runId: 'run-1', detail: '검사 실패' }
  const writeCheck = (at: string, passed: boolean) => writeFileSync(join(dir, 'wiring-check.json'), JSON.stringify({ ...check, at, passed }))
  writeCheck('2000-01-01T00:00:00.000Z', true)
  expect(adopt()).toMatchObject({ ok: false, message: expect.stringContaining('결과가 바뀌었습니다') })
  writeCheck('2099-01-01T00:00:00.000Z', false)
  expect(adopt()).toMatchObject({ ok: false, message: expect.stringContaining('검사 실패') })
  writeCheck('2099-01-01T00:00:00.000Z', true)
  expect(view().wiringCheck).toMatchObject({ scene, passed: true })
  expect(adopt()).toMatchObject({ ok: true })
})
