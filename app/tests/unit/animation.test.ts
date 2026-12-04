import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { animationRunLaunch, compareAnimationMarkup, createAnimation, listAnimationMarkup, openAnimationMarkup, saveAnimationMarkup, getAnimationReviewReference, getAnimationLiveFrames, getAnimationRevisionBaseline, listAnimations, publishAnimation, retryAnimation, revertAnimation, sameMotionRequests } from '../../src/main/assets/animation'
import { exportAnimationSheet } from '../../src/main/maker/asepriteBridge'
import { readRegisteredPoseRig } from '../../src/main/assets/animationAttachments'
import { savePath } from '../../src/main/assets/pathStore'
import { DEFAULT_PATH_PLACEMENT } from '../../src/shared/paths'
import { readAssetLayout } from '../../src/main/assets/layout'
import { animationTarget, animationTodoItems } from '../../src/main/assets/animationTarget'
import { createAgentRunner } from '../../src/main/agents/runner'
import { getCharacter } from '../../src/main/assets/scan'
import { writeSettings } from '../../src/main/workbench'
import type { AnimationPathEdit, AnimationRequest } from '../../src/shared/animation'
import type { PoseEditorDraft } from '../../src/shared/animationPose'
import { START_FAILED, agentTargetKey, type AgentRunView } from '../../src/shared/agents'
import { WEAPON_POSES, WEAPON_POSE_ANGLES, type MotionHand } from '../../src/shared/weapon'

vi.mock('../../src/main/config', async (original) => ({
  ...(await original<typeof import('../../src/main/config')>()), getGame: () => ({ path: game })
}))

vi.mock('../../src/main/maker/asepriteBridge', async (original) => ({
  ...(await original<typeof import('../../src/main/maker/asepriteBridge')>()), exportAnimationSheet: vi.fn()
}))

let game = ''
const asset = 'hero'
const base: AnimationRequest = { motion: 'attack', sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100,
  loop: false, route: 'sheet', direction: '기준 방향', brief: '예비 → 타격 → 회수 동작' }
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const registered = () => join(game, 'assets/characters', asset)
const jobs = () => listAnimations(game, asset, '/repo')
function make() {
  const r = createAnimation(game, asset, base)
  if (!r.ok) throw new Error(r.message)
  return jobs().find((j) => j.spec.id === r.id)!
}
function result(job = make()) {
  const dir = join(game, job.dir)
  const png = new PNG({ width: 8, height: 4 })
  png.data.set([48, 64, 80, 255], 1*4)
  png.data.set([48, 64, 80, 255], (4+2)*4)
  writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(png))
  writeFileSync(join(dir, 'draft.aseprite'), 'fixture for hash validation; actual editor tested separately')
  seal(dir)
  return { ...job, dir }
}
function seal(dir: string, handSha256?: string) {
  writeFileSync(join(dir, 'result.json'), JSON.stringify({ version: 1, requestSha256: sha(readFileSync(join(dir, 'request.json'))),
    pngSha256: sha(readFileSync(join(dir, 'sheet.png'))), asepriteSha256: sha(readFileSync(join(dir, 'draft.aseprite'))),
    durations: [80, 160], handSha256, review: '두 프레임에서 얼굴과 손, 접지 및 회수 동작을 실제로 확인했습니다.' }))
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, state: 'review' }))
}
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-animation-'))
  mkdirSync(registered(), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
  const png = new PNG({ width: 4, height: 4 })
  png.data.set([48, 64, 80, 255], 4*4)
  writeFileSync(join(registered(), 'base.png'), PNG.sync.write(png))
  writeFileSync(join(registered(), 'asset.json'), JSON.stringify({ version: 1, displayName: '기사', custom: 'keep',
    motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } }))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(game, { recursive: true, force: true })
})

it.each(['new seal', 'old seal', 'no seal', 'invalid seal'] as const)('counts only a new, valid animation seal as progress after a refused command (%s)', async (state) => {
  const job = result()
  const target = { kind: 'animation', gameId: 'g', asset, id: job.spec.id } as const
  const key = agentTargetKey(target)
  const file = join(job.dir, 'result.json')
  const saved = readFileSync(file, 'utf8')
  if (state !== 'old seal') rmSync(file)
  const reason = '대상 폴더가 이번 실행의 폴더가 아닙니다: --help'
  const steps: unknown[] = [{
    out: { type: 'item.completed', item: { type: 'command_execution', command: 'tools/agent/run tools/make/gen.sh --help',
      exit_code: 1, aggregated_output: `tools/agent/run: ${reason}` } }
  }, {
    write: [join(job.dir, 'status.json'), JSON.stringify({ version: 1, state: 'review', updatedAt: new Date().toISOString() })]
  }]
  if (state === 'new seal' || state === 'invalid seal') steps.push({ write: [file, state === 'new seal' ? saved : '{}'] })
  steps.push({ out: { type: 'turn.completed', usage: {} } })
  const script = join(game, 'agent-script.json')
  writeFileSync(script, JSON.stringify(steps))
  const runner = createAgentRunner({ dir: join(game, 'agent-runs'), onUpdate: () => {} })
  try {
    await runner.start({ target, agent: 'codex', executable: join(__dirname, 'fixtures', 'agents', 'fake-agent.mjs'), args: [], cwd: game,
      env: { ...process.env, FAKE_AGENT_SCRIPT: script }, progress: () => animationTarget.progress?.(target) })
    await vi.waitFor(() => expect(runner.get(key)?.endedAt).toEqual(expect.any(String)))
    const run = runner.get(key)
    if (state === 'new seal') expect(run).toMatchObject({ state: 'succeeded', advanced: true })
    else {
      expect(run).toMatchObject({ state: 'failed', blockedReason: reason })
      expect(run?.advanced).not.toBe(true)
    }
  } finally {
    await runner.stopAll('test end')
  }
})

it('snapshots the exact reference and exposes both agent commands without starting production', () => {
  const before = readFileSync(join(registered(), 'base.png'))
  const j = make()
  expect(j.state).toBe('requested')
  expect(j.canPublish).toBe(false)
  expect(readFileSync(join(game, j.dir, 'reference.png'))).toEqual(before)
  expect(j.commands.codex).toContain('codex exec')
  // The prompt comes before --add-dir, which would otherwise take it as another folder.
  expect(j.commands.claude.indexOf('tools/animate/RUNBOOK.md')).toBeLessThan(j.commands.claude.indexOf('--add-dir'))
  expect(j.commands.claude).toContain(' && claude ')
  expect(j.commands.prompt).toContain('tools/animate/RUNBOOK.md')
  expect(existsSync(join(game, j.dir, 'draft.aseprite'))).toBe(false)
  expect(j.spec).not.toHaveProperty('hand')
})

function swapWeapon() {
  const file = join(registered(), 'asset.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const at: MotionHand = { version: 1, source: 'rig', frames: [{ at: [1, 2], pose: 'held', layer: 'front' }] }
  raw.motions['기준그림'] = { ...raw.motions.base, hand: at }
  writeFileSync(file, JSON.stringify({ ...raw, swapWeapon: true }))
  writeFileSync(join(registered(), '기준그림.png'), readFileSync(join(registered(), 'base.png')))
  return at
}

it('enables hand tracking for a new weapon user and snapshots the registered base', () => {
  const at = swapWeapon()
  const job = make()
  expect(job.spec.hand).toBe(true)
  expect(job.commands.prompt).toContain('hand-check.png')
  expect(JSON.parse(readFileSync(join(game, job.dir, 'hand-reference.json'), 'utf8'))).toEqual(at)
  expect(readFileSync(join(game, job.dir, 'hand-reference.png'))).toEqual(readFileSync(join(registered(), '기준그림.png')))
})

it('carries the no-weapon choice through a retry', () => {
  swapWeapon()
  const made = createAnimation(game, asset, { ...base, hand: false })
  if (!made.ok) throw new Error(made.message)
  const retry = retryAnimation(game, asset, made.id, '동작을 다시 그려 주세요.')
  if (!retry.ok) throw new Error(retry.message)
  expect(jobs().find((job) => job.spec.id === retry.id)?.spec.hand).toBe(false)
})

it.each(['reviewed', 'edited', 'missing'])('registers hand information only from the reviewed bytes (%s)', (state) => {
  swapWeapon()
  const job = result()
  const hand: MotionHand = { version: 1, source: 'hold', frames: [{ at: [1, 2], pose: 'held', layer: 'front' }, null] }
  const bytes = Buffer.from(JSON.stringify(hand))
  if (state !== 'missing') writeFileSync(join(job.dir, 'hand.json'), state === 'edited' ? Buffer.concat([bytes, Buffer.from('\n')]) : bytes)
  seal(job.dir, sha(bytes))
  const poses = Object.fromEntries(WEAPON_POSES.map((pose, cell) =>
    [pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [0, 0], tip: [1, 1] }]))
  for (const [name, madeFor] of [['pick', asset], ['sword', 'other']]) {
    const dir = join(registered(), '..', name)
    mkdirSync(dir)
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'item' }))
    writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 16, poseSet: { version: 1, sheet: 'weapon.poses.png', poses, madeFor } }))
    writeFileSync(join(dir, 'weapon.poses.png'), PNG.sync.write(new PNG({ width: 64, height: 16 })))
  }
  const preview = () => jobs().find((view) => view.spec.id === job.spec.id)?.heldWeapon
  expect(preview()).toEqual(state === 'reviewed' ? { hand, item: expect.objectContaining({ name: 'pick' }) } : undefined)
  writeFileSync(join(game, '.workbench/equipment.json'), JSON.stringify({ version: 1, held: { [asset]: 'sword' } }))
  expect(preview()).toEqual(state === 'reviewed' ? { hand, item: expect.objectContaining({ name: 'sword' }) } : undefined)
  expect(publishAnimation(game, asset, job.spec.id, '/repo')).toEqual({ ok: true, id: job.spec.id })
  const motion = readAssetLayout(registered()).motions.attack
  expect(motion.hand).toEqual(state === 'reviewed' ? hand : undefined)
})

it('keeps empty attachment options equivalent to older requests', () => {
  const made = createAnimation(game, asset, { ...base, attachments: { markup: [] } })
  if (!made.ok) throw new Error(made.message)
  expect(jobs().find((job) => job.spec.id === made.id)!.spec).not.toHaveProperty('attachments')
  const retried = retryAnimation(game, asset, made.id, '설명 수정', { attachments: {} })
  if (!retried.ok) throw new Error(retried.message)
  expect(jobs().find((job) => job.spec.id === retried.id)!.spec).not.toHaveProperty('attachments')
  expect(retryAnimation(game, asset, made.id, '', { attachments: { markup: [] } }).ok).toBe(false)
})

function registeredPoses(): PoseEditorDraft {
  const root = join(registered(), '06-parts')
  mkdirSync(join(root, 'parts'), { recursive: true })
  writeFileSync(join(root, 'rig.json'), JSON.stringify({ canvas: [4, 4], bones: [{ name: 'root', pivot: [0, 0], parent: null }],
    slots: [{ name: 'body', part: 'body', bone: 'root' }] }))
  writeFileSync(join(root, 'parts', 'body.json'), '{"at":[0,0],"rows":["1"]}')
  return { canvas: [4, 4], sha256: readRegisteredPoseRig(game, asset)!.hash, tips: {},
    poses: { 1: { rot: { root: 1.5 }, note: '발 고정 유지' } } }
}

function savedBodyPath(): AnimationPathEdit {
  const saved = savePath(game, null, { kind: 'timed', name: '전진', view: 'side', meaning: '몸이 앞으로 이동하는 길',
    anchor: 'actorFeet', preset: 'bodyMotion', backdrop: { width: 4, height: 4 },
    points: [{ x: 0, y: 0, tMs: 0 }, { x: 2, y: -1, tMs: 100 }] })
  if (!saved.ok) throw new Error(saved.message)
  const { path, sha256 } = saved.value
  return { ref: { id: path.id, revision: path.revision }, sha256, startFrame: 1, endFrame: 2, placement: DEFAULT_PATH_PLACEMENT }
}

it('copies attachment snapshots into a partial request and preserves its baseline through a tool retry', () => {
  const poses = registeredPoses()
  const path = savedBodyPath()
  const made = createAnimation(game, asset, { ...base, attachments: { userPoses: poses, path } })
  if (!made.ok) throw new Error(made.message)
  const find = (id: string) => jobs().find((job) => job.spec.id === id)!
  const { dir } = result(find(made.id))
  const view = openAnimationMarkup(game, asset, made.id, 2)
  const pixel = { tool: 'brush' as const, points: [{ x: 2, y: 0 }], text: '검 끝 고치기' }
  const markup = saveAnimationMarkup(game, asset, made.id, 2, view, [pixel])
  const revision = `.markup/${markup.id}/rev-${markup.revision}`
  const source = Buffer.from(view.picture.src.split(',')[1], 'base64')
  expect([...PNG.sync.read(source).data.subarray(8, 12)]).toEqual([48, 64, 80, 255])
  expect(listAnimationMarkup(game, asset, made.id, view.basisSha256!)).toEqual([markup])
  expect(retryAnimation(game, asset, made.id, '', { targetFrames: [1], attachments: { markup: [markup] } }).ok).toBe(false)
  expect(existsSync(join(dir, 'superseded.json'))).toBe(false)
  const next = retryAnimation(game, asset, made.id, '', { attachments: { markup: [markup] } })
  if (!next.ok) throw new Error(next.message)
  expect(find(next.id).spec.targetFrames).toEqual([2])
  expect(readFileSync(join(game, find(next.id).dir, 'request.md'), 'utf8')).toContain(pixel.text)
  const nextDir = join(game, find(next.id).dir)
  expect(find(next.id).spec.attachments).toEqual({ markup: [{ ...markup, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) }],
    userPoses: { sha256: sha(readFileSync(join(dir, 'user-poses.json'))), rigSha256: poses.sha256 },
    path: { sha256: sha(readFileSync(join(dir, 'path.json'))) } })
  const posesFile = readFileSync(join(dir, 'user-poses.json'))
  const pathFile = readFileSync(join(dir, 'path.json'))
  expect(JSON.parse(posesFile.toString())).toMatchObject({ rigSha256: poses.sha256, canvas: [4, 4],
    source: { motion: 'base', frame: 0, sha256: sha(readFileSync(join(dir, 'reference.png'))) },
    poses: [{ ...poses.poses[1], frame: 1 }] })
  expect(JSON.parse(pathFile.toString())).toMatchObject({ intervals: [100], durationMs: 100, anchor: { x: 0.5, y: 2 },
    samples: [{ frame: 1, tMs: 0, x: 1, y: 2 }, { frame: 2, tMs: 100, x: 3, y: 1 }] })
  const expectCopies = (folder: string) => {
    expect(readFileSync(join(folder, 'user-poses.json'))).toEqual(posesFile)
    expect(readFileSync(join(folder, 'path.json'))).toEqual(pathFile)
    expect(readFileSync(join(folder, revision, 'source.png'))).toEqual(source)
    expect(PNG.sync.read(readFileSync(join(folder, revision, 'mask-1.png'))).data[8]).toBe(255)
  }
  rmSync(dir, { recursive: true })
  expectCopies(nextDir)
  expectCopies(join(nextDir, '.baseline'))
  writeFileSync(join(nextDir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', cause: 'tool' }))
  const retried = retryAnimation(game, asset, next.id, '')
  if (!retried.ok) throw new Error(retried.message)
  const retriedDir = join(game, find(retried.id).dir)
  expectCopies(retriedDir)
  expectCopies(join(retriedDir, '.baseline'))
})

it('keeps the approved attachment hashes outside the working request and rejects a deleted entry', () => {
  const made = createAnimation(game, asset, { ...base, attachments: { userPoses: registeredPoses(), path: savedBodyPath() } })
  if (!made.ok) throw new Error(made.message)
  const job = jobs().find((job) => job.spec.id === made.id)!
  const dir = join(game, job.dir)
  const approved = JSON.parse(readFileSync(`${dir}.attachments.json`, 'utf8'))
  expect(approved).toEqual({ version: 1, id: made.id, attachments: job.spec.attachments })
  const { userPoses, ...remaining } = job.spec.attachments!
  expect(userPoses?.sha256).toBe(sha(readFileSync(join(dir, 'user-poses.json'))))
  writeFileSync(join(dir, 'request.json'), JSON.stringify({ ...job.spec, attachments: remaining }))
  expect(() => animationRunLaunch(game, asset, made.id, '/repo')).toThrow(/user-poses\.json/)
})

it('restores text from a changed frame but refuses to send the old revision', () => {
  const { dir, spec } = result()
  const view = openAnimationMarkup(game, asset, spec.id, 1)
  const marks = [{ tool: 'brush' as const, points: [{ x: 1, y: 0 }], text: '눈 고치기' }]
  const ref = saveAnimationMarkup(game, asset, spec.id, 1, view, marks)
  writeFileSync(join(dir, 'draft.aseprite'), 'saved externally')
  expect(retryAnimation(game, asset, spec.id, '', { attachments: { markup: [ref] } }).ok).toBe(false)
  const picture = PNG.sync.read(readFileSync(join(dir, 'sheet.png')))
  picture.data.set([48, 64, 80, 255], 8)
  writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(picture))
  seal(dir)
  const current = openAnimationMarkup(game, asset, spec.id, 1)
  expect(current).toMatchObject({ ref: null, marks: [], staleTexts: ['눈 고치기'] })
  expect(() => saveAnimationMarkup(game, asset, spec.id, 1, view, marks)).toThrow(/바뀌/)
  expect(listAnimationMarkup(game, asset, spec.id, current.basisSha256!)).toEqual([])
  expect(retryAnimation(game, asset, spec.id, '', { attachments: { markup: [ref] } }).ok).toBe(false)
  expect(jobs()).toHaveLength(1)
})

it('compares the result with the sent frame outside the mask, ignoring hidden RGB', () => {
  const { dir, spec } = result()
  const view = openAnimationMarkup(game, asset, spec.id, 2)
  const ref = saveAnimationMarkup(game, asset, spec.id, 2, view, [
    { tool: 'brush', points: [{ x: 2, y: 0 }], text: '검 끝을 옮기기' }
  ])
  const next = retryAnimation(game, asset, spec.id, '', { attachments: { markup: [ref] } })
  if (!next.ok) throw new Error(next.message)
  const nextDir = join(game, jobs().find(job => job.spec.id === next.id)!.dir)
  const picture = PNG.sync.read(readFileSync(join(dir, 'sheet.png')))
  picture.data.fill(0, 6 * 4, 7 * 4)
  picture.data.set([48, 64, 80, 255], 7 * 4)
  picture.data.set([20, 50, 10, 0], 5 * 4)
  writeFileSync(join(nextDir, 'sheet.png'), PNG.sync.write(picture))
  seal(nextDir)
  rmSync(dir, { recursive: true })
  const compared = compareAnimationMarkup(game, asset, next.id, 2)
  expect(compared.outside?.count).toBe(1)
  expect(compared.marks.map(mark => mark.text)).toEqual(['검 끝을 옮기기'])
  expect(jobs().find(job => job.spec.id === next.id)?.canPublish).toBe(true)
})

it('keeps locks outside an edited range and opens the conflict on the reported cuts', () => {
  const poses = registeredPoses()
  const made = createAnimation(game, asset, { ...base, frameCount: 3, attachments: { userPoses: poses } })
  if (!made.ok) throw new Error(made.message)
  const dir = join(game, jobs()[0].dir)
  writeFileSync(join(dir, 'draft.aseprite'), 'the prior draft')
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', cause: 'pose-conflict',
    poseConflict: { frames: [1, 2], reason: '발이 미끄러집니다.' } }))
  expect(jobs()[0].poseConflict).toEqual({ frames: [1, 2], reason: '발이 미끄러집니다.' })
  expect(() => animationRunLaunch(game, asset, made.id, '/repo')).toThrow('충돌한 고정 컷')
  expect(retryAnimation(game, asset, made.id, '', { targetFrames: [2], attachments: { userPoses: { ...poses, poses: {} } } }))
    .toMatchObject({ ok: false, message: expect.stringContaining('1번 고정 자세') })
  const modified = { ...poses, poses: { ...poses.poses, 2: { move: { root: [1, 0] as [number, number] } } } }
  const retried = retryAnimation(game, asset, made.id, '', { targetFrames: [2], attachments: { userPoses: modified } })
  if (!retried.ok) throw new Error(retried.message)
  expect(jobs().find((job) => job.spec.id === retried.id)?.poseDraft).toEqual(modified)
})

it('requires explicit path retiming and mirrors each Wave 15 pixel column once', () => {
  const path = savedBodyPath()
  const request = { ...base, direction: '왼쪽', durationMs: 150, attachments: { path } }
  expect(createAnimation(game, asset, request)).toMatchObject({ ok: false, message: expect.stringContaining('150ms') })
  const made = createAnimation(game, asset, { ...request, attachments: { path: { ...path, rescale: true } } })
  if (!made.ok) throw new Error(made.message)
  expect(jobs()[0].path).toMatchObject({ left: true, intervals: [150],
    samples: [{ frame: 1, tMs: 0, x: 0 }, { frame: 2, tMs: 150, x: -2 }] })
  rmSync(join(game, 'art', 'make', '.paths', path.ref.id), { recursive: true })
  const retried = retryAnimation(game, asset, made.id, '', { attachments: { path: { ...path, rescale: true } } })
  if (!retried.ok) throw new Error(retried.message)
  expect(jobs().find((job) => job.spec.id === retried.id)?.path?.sha256).toBe(path.sha256)
})

it('returns the picked raw PNG cell with the same grid rounding as import, for relative and legacy paths', () => {
  const made = createAnimation(game, asset, { ...base, frameCount: 4 })
  if (!made.ok) throw new Error(made.message)
  const dir = join(game, jobs()[0].dir)
  const png = new PNG({ width: 7, height: 7 })
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    png.data.set([x, y, 0, 255], (y * png.width + x) * 4)
  }
  const raw = join(dir, 'raw-v1.png')
  const bytes = PNG.sync.write(png)
  writeFileSync(raw, bytes)
  const record = join(dir, 'import.json')
  const source = { version: 1, rawSha256: sha(bytes), columns: 2, box: [1, 1, 5, 5] }
  const decode = vi.spyOn(PNG.sync, 'read')
  for (const path of ['raw-v1.png', raw]) {
    writeFileSync(record, JSON.stringify({ ...source, raw: path }))
    const reference = getAnimationReviewReference(game, asset, made.id, 4)
    expect(reference.base).toEqual({ kind: 'same' })
    expect(reference.cut?.kind).toBe('raw')
    const cut = PNG.sync.read(Buffer.from(reference.cut!.image.split(',')[1], 'base64'))
    expect([cut.width, cut.height, ...cut.data.subarray(0, 4)]).toEqual([3, 3, 3, 3, 0, 255])
  }
  expect(getAnimationReviewReference(game, asset, made.id, 2).cut?.kind).toBe('raw')
  expect(decode.mock.calls.filter(([data]) => data.equals(bytes))).toHaveLength(1)
  const replaced = PNG.sync.read(bytes)
  replaced.data[(3 * png.width + 3) * 4] = 255
  const replacement = PNG.sync.write(replaced)
  writeFileSync(raw, replacement)
  expect(getAnimationReviewReference(game, asset, made.id, 4).cut).toBeNull()
  writeFileSync(record, JSON.stringify({ ...source, raw, rawSha256: sha(replacement) }))
  const revalidated = getAnimationReviewReference(game, asset, made.id, 4).cut!
  expect(PNG.sync.read(Buffer.from(revalidated.image.split(',')[1], 'base64')).data[0]).toBe(255)
  expect(decode.mock.calls.filter(([data]) => data.equals(replacement))).toHaveLength(1)
  writeFileSync(join(dir, '..', 'raw-v1.png'), bytes)
  writeFileSync(record, JSON.stringify({ ...source, raw: '../raw-v1.png' }))
  expect(getAnimationReviewReference(game, asset, made.id, 4).cut).toBeNull()
  // Even if its bytes and the saved hash match, an external absolute path or symlink is not readable.
  const outside = mkdtempSync(join(tmpdir(), 'wb-animation-raw-'))
  try {
    const externalPng = join(outside, 'raw-v1.png')
    writeFileSync(externalPng, bytes)
    symlinkSync(outside, join(dir, 'alias'))
    for (const path of [externalPng, 'alias/raw-v1.png']) {
      writeFileSync(record, JSON.stringify({ ...source, raw: path }))
      expect(getAnimationReviewReference(game, asset, made.id, 4).cut).toBeNull()
    }
  } finally { rmSync(outside, { recursive: true, force: true }) }
  expect(() => getAnimationReviewReference(game, asset, made.id, 5)).toThrow('참고 프레임 번호')
})

it('labels the picked rig pose and distinguishes duplicate, changed and unavailable registered bases', () => {
  const job = make()
  const dir = join(game, job.dir)
  const reference = () => getAnimationReviewReference(game, asset, job.spec.id, 2)
  writeFileSync(join(dir, 'import.json'), JSON.stringify({ version: 1, rig: { plan: 'poses.json' } }))
  expect(reference()).toEqual({ base: { kind: 'same' }, cut: null })
  const poses = new PNG({ width: 8, height: 4 })
  poses.data.set([48, 64, 80, 255], 4 * 4)
  writeFileSync(join(dir, 'plan-poses.png'), PNG.sync.write(poses))
  expect(reference().cut?.kind).toBe('rig')
  const cut = PNG.sync.read(Buffer.from(reference().cut!.image.split(',')[1], 'base64'))
  expect([cut.width, cut.height, ...cut.data.subarray(0, 4)]).toEqual([4, 4, 48, 64, 80, 255])
  const file = join(registered(), 'base.png')
  const changed = PNG.sync.read(readFileSync(file))
  changed.data.set([48, 64, 80, 255], 0)
  writeFileSync(file, PNG.sync.write(changed))
  expect(reference().base.kind).toBe('different')
  rmSync(file)
  expect(reference().base).toEqual({ kind: 'missing' })
  expect(reference().cut?.kind).toBe('rig')
})

it('saves a sorted proper subset; rejects invalid scopes and omits the scope for a full correction', () => {
  const made = createAnimation(game, asset, { ...base, frameCount: 6, ...{ targetFrames: [2] } })
  if (!made.ok) throw new Error(made.message)
  const find = (id: string) => jobs().find((j) => j.spec.id === id)!
  const dir = join(game, find(made.id).dir)
  expect(find(made.id).spec).not.toHaveProperty('targetFrames')
  expect(retryAnimation(game, asset, made.id, '3번 수정', [3]).ok).toBe(false)
  expect(existsSync(join(dir, 'superseded.json'))).toBe(false)
  writeFileSync(join(dir, 'draft.aseprite'), 'the reviewed draft')
  for (const invalid of [[], [0], [7], [3, 3], [1.5], [true], ['3'], null]) {
    expect(retryAnimation(game, asset, made.id, '컷 수정', invalid as number[])).toMatchObject({ ok: false })
  }
  const subset = retryAnimation(game, asset, made.id, '3, 6번 수정', [6, 3])
  if (!subset.ok) throw new Error(subset.message)
  const next = find(subset.id)
  expect(next.spec.targetFrames).toEqual([3, 6])
  const nextDir = join(game, next.dir)
  expect(readFileSync(join(nextDir, 'draft.aseprite'), 'utf8')).toBe('the reviewed draft')
  writeFileSync(join(nextDir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', cause: 'tool' }))
  const retry = retryAnimation(game, asset, subset.id, '')
  if (!retry.ok) throw new Error(retry.message)
  expect(find(retry.id).spec.targetFrames).toEqual([3, 6])
  const all = retryAnimation(game, asset, subset.id, '전체 수정', [6, 5, 4, 3, 2, 1])
  if (!all.ok) throw new Error(all.message)
  expect(find(all.id).spec).not.toHaveProperty('targetFrames')
  const whole = retryAnimation(game, asset, subset.id, '다른 전체 수정')
  if (!whole.ok) throw new Error(whole.message)
  expect(find(whole.id).spec).not.toHaveProperty('targetFrames')
  writeFileSync(join(nextDir, 'request.json'), JSON.stringify({ ...next.spec, targetFrames: [] }))
  expect(() => jobs()).toThrow('request.json 형식')
})

it('shows the saved scope and expands a failed revision from its baseline', () => {
  const made = createAnimation(game, asset, { ...base, frameCount: 4 })
  if (!made.ok) throw new Error(made.message)
  const dirOf = (id: string) => join(game, jobs().find((job) => job.spec.id === id)!.dir)
  const old = dirOf(made.id)
  writeFileSync(join(old, 'draft.aseprite'), 'reviewed')
  const selected = retryAnimation(game, asset, made.id, '3번을 고쳐 주세요.', [3])
  if (!selected.ok) throw new Error(selected.message)
  const partial = dirOf(selected.id)
  writeFileSync(join(partial, 'draft.aseprite'), 'interrupted')
  writeFileSync(join(partial, 'status.json'), JSON.stringify({
    version: 1, state: 'failed', cause: 'scope', affectedFrames: [2], suggestedTargetFrames: [2, 3]
  }))
  expect(animationTodoItems('g', game, () => null, () => null)[0].title).toContain('3번만 고침')
  expect(() => animationRunLaunch(game, asset, selected.id, '/repo')).toThrow('수정 범위')
  const expanded = retryAnimation(game, asset, selected.id, '', [2, 3])
  if (!expanded.ok) throw new Error(expanded.message)
  const next = dirOf(expanded.id)
  expect(readFileSync(join(next, 'draft.aseprite'), 'utf8')).toBe('reviewed')
  expect(readFileSync(join(next, '.baseline/draft.aseprite'), 'utf8')).toBe('reviewed')
  expect(readFileSync(join(next, 'request.md'), 'utf8')).toContain('--only 2 3')
  expect(readFileSync(join(partial, 'draft.aseprite'), 'utf8')).toBe('interrupted')
})

it('uses the verified prior draft for failed legacy partial requests and starts fresh when it is unavailable', () => {
  const made = make()
  const dirOf = (id: string) => join(game, jobs().find((job) => job.spec.id === id)!.dir)
  const old = join(game, made.dir)
  const original = join(old, 'draft.aseprite')
  writeFileSync(original, 'prior reviewed draft')
  const selected = retryAnimation(game, asset, made.spec.id, '2번 수정', [2])
  if (!selected.ok) throw new Error(selected.message)
  const partial = dirOf(selected.id)
  rmSync(join(partial, '.baseline'), { recursive: true })
  writeFileSync(join(partial, 'draft.aseprite'), 'interrupted partial')
  writeFileSync(join(partial, 'status.json'), JSON.stringify({ version: 1, state: 'failed' }))

  const recovered = retryAnimation(game, asset, selected.id, '2번 부분 재요청', [2])
  if (!recovered.ok) throw new Error(recovered.message)
  expect(readFileSync(join(dirOf(recovered.id), '.baseline/draft.aseprite'), 'utf8')).toBe('prior reviewed draft')

  writeFileSync(original, 'prior draft was changed')
  expect(retryAnimation(game, asset, selected.id, '2번 부분 재요청', [2])).toMatchObject({ ok: false })
  const complete = retryAnimation(game, asset, selected.id, '전체 동작에서 팔을 천천히 움직여 주세요.')
  if (!complete.ok) throw new Error(complete.message)
  const fresh = dirOf(complete.id)
  expect(jobs().find((job) => job.spec.id === complete.id)?.spec.targetFrames).toBeUndefined()
  expect(existsSync(join(fresh, 'draft.aseprite'))).toBe(false)
  expect(existsSync(join(fresh, 'previous.json'))).toBe(false)
  expect(readFileSync(join(partial, 'draft.aseprite'), 'utf8')).toBe('interrupted partial')
})

it('runs the agent on the request folder with the same instruction as the copied commands', () => {
  const j = make()
  const dir = join(game, j.dir)
  const launch = animationRunLaunch(game, asset, j.spec.id, '/repo')
  expect(launch).toEqual({
    cwd: '/repo',
    gameDir: game,
    prompt: expect.stringContaining(JSON.stringify(join(dir, 'request.md'))),
    dirs: [dir, join(game, 'art/make/.aseprite-bridge')],
    edit: [dir],
    bash: ['tools/agent/run python3 tools/animate/clip.py *', 'tools/agent/run python3 tools/make/aseprite_io.py *', 'tools/agent/run tools/make/gen.sh *'],
    // partrig's anim_* tools, rooted at the request folder: the agent fixes draft.aseprite through them.
    mcp: expect.objectContaining({ name: 'partrig', args: ['-m', 'partrig.mcp'], tools: expect.arrayContaining(['anim_read', 'anim_patch', 'anim_undo']),
      env: expect.objectContaining({ PYTHONPATH: '/repo/tools/partrig', PARTRIG_ROOT: dir }) })
  })
  expect(j.commands.codex).toContain(launch.prompt)
  expect(() => animationRunLaunch(game, asset, '00000000-0000-4000-8000-000000000000', '/repo')).toThrow()
  writeFileSync(join(dir, 'superseded.json'), '{}')
  expect(() => animationRunLaunch(game, asset, j.spec.id, '/repo')).toThrow('새 수정 요청으로 대체했습니다. 최신 요청을 실행하세요.')
})

it('decides an old working request by the app-launched agent run before the 20-minute guess', () => {
  const j = make()
  const old = new Date(Date.now() - 30 * 60_000).toISOString()
  writeFileSync(join(game, j.dir, 'status.json'), JSON.stringify({ version: 1, state: 'working', updatedAt: old, message: '손질 중' }))
  const run = (state: AgentRunView['state']): AgentRunView => ({ id: 'r', key: 'k', target: { kind: 'animation', gameId: 'g', asset, id: j.spec.id }, agent: 'claude', state,
    stopping: false, startedAt: old, endedAt: state === 'running' ? null : new Date().toISOString(), exitCode: null, activity: '', reason: null, denied: [] })
  const message = (r: AgentRunView | null) => listAnimations(game, asset, '/repo', () => r).find((x) => x.spec.id === j.spec.id)!.message
  expect(message(null)).toContain('20분 동안 갱신이 없습니다')
  expect(message(run('running'))).toBe('손질 중')
  const stopped = '멈췄습니다. 「실행」을 누르면 이어서 만듭니다.'
  expect(message(run('stopped'))).toBe(stopped)
  expect(animationTodoItems('g', game, () => run('stopped'), () => null)[0]).toMatchObject({ group: 'stopped', task: stopped })
  const failed = { ...run('failed'), reason: '프로세스가 종료 코드 1을 반환했습니다' }
  const failureMessage = '실행 실패: 프로세스가 종료 코드 1을 반환했습니다 · 작업 기록을 확인하고 「실행」을 눌러 다시 시도하세요.'
  expect(message(failed)).toBe(failureMessage)
  expect(animationTodoItems('g', game, () => failed, () => null)[0]).toMatchObject({ group: 'stopped', task: failureMessage })
  expect(listAnimations(game, asset, '/repo', () => failed)[0]).not.toHaveProperty('messageHasNextAction')
  writeFileSync(join(game, j.dir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', updatedAt: old, message: '외곽선 검사에 걸렸습니다.' }))
  expect(message(failed)).toBe('외곽선 검사에 걸렸습니다.')
  writeFileSync(join(game, j.dir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', updatedAt: old }))
  expect(message(failed)).toBe('실행 실패: 프로세스가 종료 코드 1을 반환했습니다 · 작업 기록을 확인하고 「실행」을 눌러 다시 시도하세요.')
})

it('uses PNG for new and retried requests while preserving readable legacy GIF history', () => {
  const created = createAnimation(game, asset, { ...base, route: 'gif' })
  if (!created.ok) throw new Error(created.message)
  const job = jobs().find((j) => j.spec.id === created.id)!
  expect(job.spec.route).toBe('sheet')
  const file = join(game, job.dir, 'request.json')
  const legacy = JSON.stringify({ ...job.spec, route: 'gif' })
  writeFileSync(file, legacy)
  expect(jobs()[0]).toMatchObject({ state: 'requested', spec: { route: 'gif' } })
  const retried = retryAnimation(game, asset, created.id, 'PNG 시트로 이어서 제작해 주세요.')
  if (!retried.ok) throw new Error(retried.message)
  expect(jobs().find((j) => j.spec.id === retried.id)?.spec.route).toBe('sheet')
  expect(readFileSync(file, 'utf8')).toBe(legacy)
})

it.each([
  { motion: '../attack' }, { frameCount: 17 }, { durationMs: 0 }, { sourceFrame: 1 }, { brief: '' }, { motion: 'base' }, { motion: 'BASE' }, { motion: 'attack_n' }
])('rejects invalid requests and reserved or existing motion names: %j', (patch) => {
  expect(createAnimation(game, asset, { ...base, ...patch }).ok).toBe(false)
})

it('preserves original clips and unrelated metadata while registering frame timing and non-looping intent', () => {
  const before = readFileSync(join(registered(), 'base.png'))
  const j = result()
  expect(jobs()[0].canPublish).toBe(true)
  expect(publishAnimation(game, asset, j.spec.id, '/repo')).toEqual({ ok: true, id: j.spec.id })
  expect(readFileSync(join(registered(), 'base.png'))).toEqual(before)
  expect(readFileSync(join(registered(), 'attack.png'))).toEqual(readFileSync(join(j.dir, 'sheet.png')))
  expect(JSON.parse(readFileSync(join(registered(), 'asset.json'), 'utf8'))).toMatchObject({ displayName: '기사', custom: 'keep', motions: {
    base: { frameWidth: 4, frameHeight: 4, frameCount: 1 },
    attack: { frameWidth: 4, frameHeight: 4, frameCount: 2, durations: [80, 160], loop: false }
  } })
  expect(getCharacter(game, asset)?.motions.find((m) => m.name === 'attack')).toMatchObject({ durations: [80, 160], loop: false })
  expect(jobs()[0].state).toBe('published')
  expect(publishAnimation(game, asset, j.spec.id, '/repo').ok).toBe(false)
})

it('blocks approval after any source, palette, or output edit', () => {
  const j = result()
  const checked = jobs()[0]
  const reviewedAt = new Date('2026-12-04T03:00:00Z')
  utimesSync(join(j.dir, 'result.json'), reviewedAt, reviewedAt)
  writeFileSync(join(j.dir, 'draft.aseprite'), 'new hand edits')
  expect(jobs()[0]).toMatchObject({ state: 'edited', canPublish: false, sheet: checked.sheet,
    durations: checked.durations, checks: checked.checks, review: checked.review })
  expect(animationTodoItems('g', game, () => null, () => null)).toMatchObject([
    { group: 'review', task: '손으로 고친 뒤 아직 검사하지 않음', updatedAt: reviewedAt.toISOString() }
  ])
  expect(publishAnimation(game, asset, j.spec.id, '/repo').ok).toBe(false)
  expect(retryAnimation(game, asset, j.spec.id, '그림 다시 요청').ok).toBe(false)
  expect(() => animationRunLaunch(game, asset, j.spec.id, '/repo')).toThrow('손으로 고친 그림')
  expect(readFileSync(join(j.dir, 'draft.aseprite'), 'utf8')).toBe('new hand edits')
  seal(j.dir)
  writeFileSync(join(registered(), 'base.png'), PNG.sync.write(new PNG({ width: 4, height: 4 })))
  expect(jobs()[0]).toMatchObject({ stale: true, canPublish: false })
  expect(publishAnimation(game, asset, j.spec.id, '/repo').ok).toBe(false)
  expect(existsSync(join(registered(), 'attack.png'))).toBe(false)
})

it('keeps retries separate and prevents publishing the superseded result', () => {
  const j = result()
  expect(retryAnimation(game, asset, j.spec.id, '').ok).toBe(false)
  const next = retryAnimation(game, asset, j.spec.id, '두 번째 프레임의 칼을 고쳐 주세요.')
  expect(next.ok).toBe(true)
  expect(jobs()).toHaveLength(2)
  expect(jobs().find((v) => v.spec.id === j.spec.id)).toMatchObject({ canPublish: false, stale: true })
  expect(jobs().find((v) => v.spec.parent === j.spec.id)?.spec.brief).toContain('칼을 고쳐')
  expect(readFileSync(join(j.dir, 'draft.aseprite'), 'utf8')).toContain('fixture')
  const nextJob = jobs().find((v) => v.spec.parent === j.spec.id)!
  expect(readFileSync(join(game, nextJob.dir, 'draft.aseprite'))).toEqual(readFileSync(join(j.dir, 'draft.aseprite')))
  expect(existsSync(join(game, nextJob.dir, 'result.json'))).toBe(false)
  expect(nextJob.canPublish).toBe(false)
})

it('explains an Aseprite tool failure in 할 일 and retries with the same draft and no correction', () => {
  const job = result()
  const status = join(job.dir, 'status.json')
  writeFileSync(status, JSON.stringify({ version: 1, state: 'failed', cause: 'tool', message: 'Aseprite exit=-15' }))
  expect(animationTodoItems('g', game, () => null, () => null)).toEqual([
    expect.objectContaining({ group: 'stopped', task: 'Aseprite 저장 또는 내보내기에 실패했습니다 · Aseprite를 확인한 뒤 다시 요청하세요' })
  ])
  expect(jobs()[0]).toMatchObject({ state: 'failed', toolFailure: true, canPublish: false })
  const next = retryAnimation(game, asset, job.spec.id, '')
  expect(next.ok).toBe(true)
  const nextJob = jobs().find((entry) => entry.spec.parent === job.spec.id)!
  expect(nextJob.spec.brief).toBe(job.spec.brief)
  expect(nextJob.commands.prompt).toContain('현재 작업 파일이 있으면 그대로 사용해 재시도하세요')
  expect(readFileSync(join(game, nextJob.dir, 'draft.aseprite'))).toEqual(readFileSync(join(job.dir, 'draft.aseprite')))
  expect(nextJob.state).toBe('requested')
})

it('hands a part-rig draft its plan, touched shapes and build record on retry', () => {
  const j = result()
  mkdirSync(join(j.dir, 'parts-rig/hero/parts'), { recursive: true })
  writeFileSync(join(j.dir, 'parts-rig/hero/parts/arm.base.json'), '{"rows": ["1.1"]}')
  writeFileSync(join(j.dir, 'poses.json'), '{"poses": []}')
  writeFileSync(join(j.dir, 'import.json'), JSON.stringify({ version: 1, rig: { plan: 'poses.json' }, draftSha256: 'x' }))
  const next = retryAnimation(game, asset, j.spec.id, '3번 주먹을 더 높이.')
  expect(next.ok).toBe(true)
  const nextDir = join(game, jobs().find((v) => v.spec.parent === j.spec.id)!.dir)
  for (const f of ['parts-rig/hero/parts/arm.base.json', 'poses.json', 'import.json']) {
    expect(readFileSync(join(nextDir, f))).toEqual(readFileSync(join(j.dir, f)))
  }
  // Parts made again after that request (rig/ differs): only the plan goes on, never the old shapes or record.
  const remade = result()
  mkdirSync(join(remade.dir, 'parts-rig/hero/parts'), { recursive: true })
  writeFileSync(join(remade.dir, 'parts-rig/hero/parts/arm.base.json'), '{"rows": ["1.1"]}')
  mkdirSync(join(remade.dir, 'rig'), { recursive: true })
  writeFileSync(join(remade.dir, 'rig/rig.json'), '{"old": true}')
  writeFileSync(join(remade.dir, 'poses.json'), '{"poses": []}')
  writeFileSync(join(remade.dir, 'import.json'), JSON.stringify({ version: 1, rig: { plan: 'poses.json' }, draftSha256: 'x' }))
  expect(retryAnimation(game, asset, remade.spec.id, '어깨를 고친 부위로.').ok).toBe(true)
  const remadeDir = join(game, jobs().find((v) => v.spec.parent === remade.spec.id)!.dir)
  expect(['poses.json', 'parts-rig', 'import.json'].map((f) => existsSync(join(remadeDir, f)))).toEqual([true, false, false])
  // A draft that was not built from the part rig hands on only the draft.
  const plain = result()
  writeFileSync(join(plain.dir, 'import.json'), JSON.stringify({ version: 1, durations: [100, 100] }))
  const again = retryAnimation(game, asset, plain.spec.id, '손을 고쳐 주세요.')
  expect(again.ok).toBe(true)
  const againDir = join(game, jobs().find((v) => v.spec.parent === plain.spec.id)!.dir)
  expect([existsSync(join(againDir, 'draft.aseprite')), existsSync(join(againDir, 'import.json'))]).toEqual([true, false])
})

it('starts a fresh retry when the approved source has changed', () => {
  const j = result()
  const png = PNG.sync.read(readFileSync(join(registered(), 'base.png')))
  png.data.set([48,64,80,255], 8*4)
  writeFileSync(join(registered(), 'base.png'), PNG.sync.write(png))
  const next = retryAnimation(game, asset, j.spec.id, '새 기준 그림을 사용해 주세요.')
  expect(next.ok).toBe(true)
  const nextJob = jobs().find((v) => v.spec.parent === j.spec.id)!
  expect(existsSync(join(game, nextJob.dir, 'draft.aseprite'))).toBe(false)
})

it.each(['same', 'empty', 'opaque', 'semi', 'off'])('refuses invalid exported pixels: %s', (kind) => {
  const j = result()
  const png = PNG.sync.read(readFileSync(join(j.dir, 'sheet.png')))
  if (kind === 'same') { png.data.fill(0); png.data.set([48,64,80,255], 0); png.data.set([48,64,80,255], 16) }
  if (kind === 'empty') png.data.fill(0)
  if (kind === 'opaque') for (let i=0;i<png.data.length;i+=4) png.data.set([48,64,80,255], i)
  if (kind === 'semi') png.data[7] = 128
  if (kind === 'off') png.data[4] = 255
  writeFileSync(join(j.dir, 'sheet.png'), PNG.sync.write(png)); seal(j.dir)
  expect(jobs()[0]).toMatchObject({ state: 'failed', canPublish: false })
})

it('does not overwrite a motion added while an agent was working', () => {
  const j = result()
  writeFileSync(join(registered(), 'attack.png'), 'user file')
  expect(publishAnimation(game, asset, j.spec.id, '/repo').ok).toBe(false)
  expect(readFileSync(join(registered(), 'attack.png'), 'utf8')).toBe('user file')
})

it('rejects a work-folder symlink outside the game', () => {
  const external = mkdtempSync(join(tmpdir(), 'wb-animation-external-'))
  try {
    mkdirSync(join(game, 'art'), { recursive: true })
    symlinkSync(external, join(game, 'art/make'))
    expect(createAnimation(game, asset, base).ok).toBe(false)
  } finally { rmSync(external, { recursive: true, force: true }) }
})

it('rejects malformed frame timings instead of guessing FPS', () => {
  writeFileSync(join(registered(), 'asset.json'), JSON.stringify({ version: 1, motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1, durations: [0], loop: false } } }))
  expect(readAssetLayout(registered()).issue).toBeTruthy()
})

it('preserves source colors even when the game comparison palette differs', () => {
  writeFileSync(join(game, 'compare.gpl'), 'GIMP Palette\n255 0 0 Red\n')
  writeSettings(game, { characterDir: 'assets/characters', palette: 'compare.gpl', defaultFps: 10 })
  expect(make().spec.source.palette).toEqual(['#304050'])
})

it('takes the asset and motion name as the same animation: every other request for it, retried or made anew', () => {
  // 2026-11-24 user: registering the final animation sends the rest to the trash; the asset holds a motion name once.
  const first = make()
  const retried = retryAnimation(game, asset, first.spec.id, '손을 더 높이 들기')
  const anew = createAnimation(game, asset, base)
  const walk = createAnimation(game, asset, { ...base, motion: 'walk' })
  if (!retried.ok || !anew.ok || !walk.ok) throw new Error('fixture')
  expect(sameMotionRequests(game, asset, first.spec.id).map((r) => r.id).sort()).toEqual([retried.id, anew.id].sort())
  expect(sameMotionRequests(game, asset, walk.id)).toEqual([])
})

it.each([{}, { asset: 'other-hero' }])('keeps valid Todo requests after a bad owner record: %j', (badRequest) => {
  const valid = make()
  const invalidId = '00000000-0000-0000-0000-000000000000'
  const invalid = join(game, valid.dir, '..', invalidId)
  mkdirSync(invalid)
  writeFileSync(join(invalid, 'request.json'), JSON.stringify(badRequest))

  expect(animationTodoItems('g', game, () => null, () => null)).toEqual(expect.arrayContaining([
    expect.objectContaining({ target: { kind: 'animation', gameId: 'g', asset, id: invalidId }, group: 'stopped' }),
    expect.objectContaining({ target: { kind: 'animation', gameId: 'g', asset, id: valid.spec.id }, group: 'idle', enqueueable: true })
  ]))
})

it('names a 할 일 line using the shown asset name and the animation preset title', () => {
  const created = createAnimation(game, asset, { ...base, motion: 'run' })
  if (!created.ok) throw new Error(created.message)
  const items = () => animationTodoItems('g', game, () => null, () => null)
  expect(items()).toMatchObject([{ title: '기사 · 달리기 (run)', animation: { motionTitle: '달리기 (run)' } }])
  writeFileSync(join(registered(), 'asset.json'), JSON.stringify({ version: 1, motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } }))
  expect(items()[0].title).toBe('hero · 달리기 (run)')
})

it('does not register a review while the agent that made it still runs (T7 review P2-2)', () => {
  const j = result()
  const run = (state: AgentRunView['state']): AgentRunView => ({ id: 'r', key: 'k', target: { kind: 'animation', gameId: 'g', asset, id: j.spec.id }, agent: 'claude', state,
    stopping: false, startedAt: new Date().toISOString(), endedAt: null, exitCode: null, activity: '', reason: null, denied: [] })
  const refused = publishAnimation(game, asset, j.spec.id, '/repo', run('running'))
  expect(refused).toEqual({ ok: false, message: expect.stringContaining('에이전트가 아직 마무리하는 중') })
  expect(existsSync(join(registered(), 'attack.png'))).toBe(false)
  expect(publishAnimation(game, asset, j.spec.id, '/repo', run('succeeded'))).toEqual({ ok: true, id: j.spec.id })
})

it('does not register while the request\'s agent is being started or waits in line (T7 re-review P2-2)', () => {
  const j = result()
  for (const waiting of ['starting', 'queued'] as const) {
    expect(publishAnimation(game, asset, j.spec.id, '/repo', null, waiting)).toEqual({ ok: false, message: expect.stringContaining('에이전트') })
  }
  expect(existsSync(join(registered(), 'attack.png'))).toBe(false)
  expect(publishAnimation(game, asset, j.spec.id, '/repo', null, null)).toEqual({ ok: true, id: j.spec.id })
})

it('keeps the selected registered or draft frame for a new motion in the side-view base direction', () => {
  const manifestFile = join(registered(), 'asset.json')
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
  manifest.directions = { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } }
  manifest.motions.walk = { ...manifest.motions.base, frameCount: 2 }
  writeFileSync(manifestFile, JSON.stringify(manifest))

  const draftRequest = createAnimation(game, asset, { ...base, motion: 'dash', direction: 'e' })
  if (!draftRequest.ok) throw new Error(draftRequest.message)
  const draft = result(jobs().find(j => j.spec.id === draftRequest.id)!)
  writeFileSync(join(registered(), 'walk.png'), readFileSync(join(draft.dir, 'sheet.png')))

  const stage = createAnimation(game, asset, { ...base, direction: 'e', sourceMotion: 'walk', sourceFrame: 1 })
  const unregistered = createAnimation(game, asset, { ...base, motion: 'idle', direction: 'e',
    sourceMotion: 'dash', sourceFrame: 1, sourceJob: draft.spec.id })
  if (!stage.ok) throw new Error(stage.message)
  if (!unregistered.ok) throw new Error(unregistered.message)
  const saved = jobs()
  expect(saved.find(j => j.spec.id === stage.id)?.spec).toMatchObject({ sourceMotion: 'walk', sourceFrame: 1 })
  expect(saved.find(j => j.spec.id === unregistered.id)?.spec).toMatchObject({ sourceMotion: 'dash', sourceFrame: 1, sourceJob: draft.spec.id })
})

it('uses registered direction art and base timing, then registers the variant and its hand together', () => {
  const hand = swapWeapon()
  const manifestFile = join(registered(), 'asset.json')
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
  const cell = manifest.motions.base
  const picture = new PNG({ width: 4, height: 4 })
  picture.data.set([48, 64, 80, 255], 0)
  const directionPng = PNG.sync.write(picture)
  for (const dir of ['e', 's'] as const) {
    manifest.motions[`기준그림-${dir}`] = { ...cell, of: '기준그림', dir, hand }
    writeFileSync(join(registered(), `기준그림-${dir}.png`), directionPng)
  }
  manifest.directions = { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } }
  const baseClip = new PNG({ width: 8, height: 4 })
  baseClip.data.set([48, 64, 80, 255], 0)
  baseClip.data.set([48, 64, 80, 255], 4 * 4)
  writeFileSync(join(registered(), 'idle.png'), PNG.sync.write(baseClip))
  manifest.motions.idle = { ...cell, frameCount: 2, durations: [80, 160], loop: true }
  writeFileSync(manifestFile, JSON.stringify(manifest))

  expect(createAnimation(game, asset, { ...base, direction: '모르는 방향' }).ok).toBe(false)
  const east = createAnimation(game, asset, { ...base, direction: 'e' })
  const south = createAnimation(game, asset, { ...base, motion: 'idle', direction: 's', frameCount: 4 })
  if (!east.ok) throw new Error(east.message)
  if (!south.ok) throw new Error(south.message)
  expect(jobs().find(j => j.spec.id === east.id)?.spec).toMatchObject({ motion: 'attack', sourceMotion: '기준그림-e' })
  const requested = jobs().find(j => j.spec.id === south.id)!
  expect(requested.spec).toMatchObject({ motion: 'idle-s', sourceMotion: '기준그림-s', sourceFrame: 0,
    of: 'idle', direction: 's', frameCount: 2, durationMs: 80, durations: [80, 160], loop: true, hand: true, rig: false })
  expect(readFileSync(join(game, requested.dir, 'reference.png'))).toEqual(directionPng)
  expect(readFileSync(join(game, requested.dir, 'request.md'), 'utf8')).toContain('80, 160ms')

  const retried = retryAnimation(game, asset, south.id, '손을 기준 그림에 맞춰 주세요.')
  if (!retried.ok) throw new Error(retried.message)
  const retry = jobs().find(j => j.spec.id === retried.id)!
  expect(retry.spec).toMatchObject({ motion: 'idle-s', of: 'idle', direction: 's', durations: [80, 160] })
  const draft = result(retry)
  const handBytes = Buffer.from(JSON.stringify({ ...hand, frames: [hand.frames[0], null] }))
  writeFileSync(join(draft.dir, 'hand.json'), handBytes)
  seal(draft.dir, sha(handBytes))
  expect(getAnimationReviewReference(game, asset, retry.spec.id, 1).base.kind).toBe('same')

  const changed = new PNG({ width: 12, height: 4 })
  changed.data.set(baseClip.data)
  writeFileSync(join(registered(), 'idle.png'), PNG.sync.write(changed))
  manifest.motions.idle = { ...cell, frameCount: 3, durations: [80, 160, 200], loop: true }
  writeFileSync(manifestFile, JSON.stringify(manifest))
  const viewed = jobs().find(j => j.spec.id === retry.spec.id)!
  expect(viewed).toMatchObject({ state: 'review', canPublish: true, facts: { warnings: expect.arrayContaining([
    expect.objectContaining({ text: expect.stringContaining('3컷이고 이 방향은 2컷') })
  ]) } })
  expect(publishAnimation(game, asset, retry.spec.id, '/repo')).toEqual({ ok: true, id: retry.spec.id })
  expect(readAssetLayout(registered()).motions['idle-s']).toMatchObject({
    of: 'idle', dir: 's', durations: [80, 160], hand: { ...hand, frames: [hand.frames[0], null] }
  })
})

describe('live animation frames', () => {
  const preview = (j: ReturnType<typeof make>) => getAnimationLiveFrames(game, asset, j.spec.id)
  const exportSheet = vi.mocked(exportAnimationSheet)

  beforeEach(() => exportSheet.mockReset())

  it('lists only the draft stat while the request is running without a review sheet', () => {
    const j = make()
    const dir = join(game, j.dir)
    const draft = join(dir, 'draft.aseprite')
    writeFileSync(draft, 'working')
    expect(jobs()[0].liveStamp).toBeUndefined()
    writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, state: 'working', updatedAt: new Date().toISOString() }))
    const first = jobs()[0]
    expect(first).toMatchObject({ running: true, state: 'working', liveStamp: expect.stringMatching(/^\d+,\d+,[\d.]+$/), sheet: null })
    writeFileSync(draft, 'new draft')
    expect(jobs()[0].liveStamp).not.toBe(first.liveStamp)
    result(j)
    expect(jobs()[0]).toMatchObject({ state: 'review', liveStamp: undefined })
    expect(exportSheet).not.toHaveBeenCalled()
  })

  it('ignores frame PNGs and linked drafts', async () => {
    const j = make()
    const dir = join(game, j.dir)
    const frame = join(dir, 'frame-0.png')
    writeFileSync(frame, readFileSync(join(dir, 'reference.png')))
    await expect(preview(j)).resolves.toEqual({ sheet: null, inherited: false })
    symlinkSync(frame, join(dir, 'draft.aseprite'))
    await expect(preview(j)).resolves.toEqual({ sheet: null, inherited: false })
    expect(exportSheet).not.toHaveBeenCalled()
  })

  it('serializes exports, caches the draft by hash and recognizes inherited work', async () => {
    const j = make()
    const dir = join(game, j.dir)
    const draft = join(dir, 'draft.aseprite')
    writeFileSync(draft, 'previous')
    writeFileSync(join(dir, 'previous.json'), JSON.stringify({ asepriteSha256: sha(Buffer.from('previous')) }))
    const exported = { bytes: Buffer.from('png'), width: 8, height: 4 }
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    exportSheet.mockImplementationOnce(async (source) => {
      expect(source).not.toBe(draft)
      expect(readFileSync(source, 'utf8')).toBe('previous')
      await gate
      return exported
    }).mockResolvedValue(exported)
    const first = preview(j)
    await vi.waitFor(() => expect(exportSheet).toHaveBeenCalledOnce())
    const second = preview(j)
    expect(exportSheet).toHaveBeenCalledOnce()
    release()
    for (const response of await Promise.all([first, second])) {
      expect(response).toMatchObject({ inherited: true, sheet: { frameCount: 2, sheetWidth: 8, sheetHeight: 4 } })
    }
    expect(exportSheet).toHaveBeenCalledOnce()
    writeFileSync(draft, 'edited')
    await expect(preview(j)).resolves.toMatchObject({ inherited: false, sheet: { frameCount: 2 } })
    expect(exportSheet).toHaveBeenCalledTimes(2)
  })

  it('keeps the preview empty when the export has the wrong dimensions', async () => {
    const j = make()
    writeFileSync(join(game, j.dir, 'draft.aseprite'), 'wrong dimensions')
    exportSheet.mockResolvedValue({ bytes: Buffer.from('png'), width: 4, height: 8 })
    await expect(preview(j)).resolves.toEqual({ sheet: null, inherited: false })
  })
})

describe('reverting hand edits to the verified animation', () => {
  it('restores the latest seal, archives the edit and keeps the sealed review', () => {
    const job = result()
    const draft = join(job.dir, 'draft.aseprite')
    const sealed = join(job.dir, '.sealed')
    const first = readFileSync(draft)
    mkdirSync(sealed)
    writeFileSync(join(sealed, sha(first) + '.aseprite'), first)
    const last = Buffer.from('last successful recheck')
    writeFileSync(draft, last)
    seal(job.dir)
    writeFileSync(join(sealed, sha(last) + '.aseprite'), last)
    const files = ['result.json', 'sheet.png'].map(file => join(job.dir, file))
    const before = files.map(file => readFileSync(file))
    const status = join(job.dir, 'status.json')
    writeFileSync(status, JSON.stringify({ version: 1, state: 'review', cause: 'recheck-scope',
      affectedFrames: [2], suggestedTargetFrames: [1, 2], message: '수정 범위 밖의 컷이 바뀌었습니다.' }))

    const edit = Buffer.from('new hand edit')
    writeFileSync(draft, edit)
    expect(jobs()[0]).toMatchObject({ state: 'edited', revertable: true, canPublish: false })
    expect(revertAnimation(game, asset, job.spec.id)).toEqual({ ok: true })
    expect(jobs()[0]).toMatchObject({ state: 'review', canPublish: true })
    expect(readFileSync(draft)).toEqual(last)
    expect(files.map(file => readFileSync(file))).toEqual(before)
    const record = JSON.parse(readFileSync(status, 'utf8'))
    expect(record.state).toBe('review')
    for (const key of ['cause', 'affectedFrames', 'suggestedTargetFrames']) expect(record).not.toHaveProperty(key)
    const undone = readdirSync(sealed).filter(file => file.startsWith('undone-'))
    expect(undone).toHaveLength(1)
    expect(readFileSync(join(sealed, undone[0]))).toEqual(edit)
  })

  it.each(['legacy', 'corrupted', 'stale', 'linked'])('leaves the edit alone when the restore is %s', (reason) => {
    const job = result()
    const draft = join(job.dir, 'draft.aseprite')
    const content = readFileSync(draft)
    const sealed = join(job.dir, '.sealed')
    if (reason !== 'legacy') {
      const folder = reason === 'linked' ? join(job.dir, 'linked') : sealed
      mkdirSync(folder)
      writeFileSync(join(folder, sha(content) + '.aseprite'), reason === 'corrupted' ? 'changed snapshot' : content)
      if (reason === 'linked') symlinkSync(folder, sealed)
    }
    if (reason === 'stale') writeFileSync(join(registered(), 'base.png'), PNG.sync.write(new PNG({ width: 4, height: 4 })))
    writeFileSync(draft, 'new hand edit')
    const view = jobs()[0]
    expect(view.state).toBe('edited')
    if (reason === 'legacy' || reason === 'linked') expect(view.revertable).toBe(false)
    expect(revertAnimation(game, asset, job.spec.id).ok).toBe(false)
    expect(readFileSync(draft, 'utf8')).toBe('new hand edit')
    if (reason !== 'legacy') expect(readdirSync(sealed).filter(file => file.startsWith('undone-'))).toHaveLength(0)
  })
})

describe('direction request duplicates', () => {
  const walk: AnimationRequest = { ...base, motion: 'walk', direction: 's' }

  beforeEach(() => {
    const picture = new PNG({ width: 4, height: 4 })
    const strip = new PNG({ width: 8, height: 4 })
    picture.data.set([48, 64, 80, 255], 0)
    strip.data.set([48, 64, 80, 255], 0)
    strip.data.set([48, 64, 80, 255], 4 * 4)
    const cell = { frameWidth: 4, frameHeight: 4, frameCount: 1 }
    for (const dir of ['s', 'n']) writeFileSync(join(registered(), `기준그림-${dir}.png`), PNG.sync.write(picture))
    for (const motion of ['walk', 'run']) writeFileSync(join(registered(), `${motion}.png`), PNG.sync.write(strip))
    writeFileSync(join(registered(), 'asset.json'), JSON.stringify({ version: 1,
      directions: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } },
      motions: { base: cell, '기준그림-s': { ...cell, of: '기준그림', dir: 's' }, '기준그림-n': { ...cell, of: '기준그림', dir: 'n' },
        walk: { ...cell, frameCount: 2 }, run: { ...cell, frameCount: 2 } } }))
  })

  it('refuses a second request for the same motion and direction, even after failure', () => {
    const first = createAnimation(game, asset, walk)
    if (!first.ok) throw new Error(first.message)
    const expected = { ok: false, message: '아래 걷기 요청이 이미 있습니다.' }
    expect(createAnimation(game, asset, walk)).toEqual(expected)
    const dir = jobs().find(job => job.spec.id === first.id)!.dir
    writeFileSync(join(game, dir, 'status.json'), JSON.stringify({ version: 1, state: 'failed' }))
    expect(createAnimation(game, asset, walk)).toEqual(expected)
    expect(createAnimation(game, asset, { ...walk, direction: 'n' }).ok).toBe(true)
    expect(createAnimation(game, asset, { ...walk, motion: 'run' }).ok).toBe(true)
  })

  it('allows retry and ignores replaced or published requests when the direction is absent', () => {
    const first = createAnimation(game, asset, walk)
    if (!first.ok) throw new Error(first.message)
    const retry = retryAnimation(game, asset, first.id, '한 발씩 천천히 움직여 주세요.')
    if (!retry.ok) throw new Error(retry.message)
    expect(createAnimation(game, asset, walk)).toMatchObject({ ok: false })
    const dir = jobs().find(job => job.spec.id === retry.id)!.dir
    writeFileSync(join(game, dir, 'published.json'), JSON.stringify({ motion: 'walk-s' }))
    expect(createAnimation(game, asset, walk).ok).toBe(true)
  })
})

describe('live partial animation comparison', () => {
  const exportSheet = vi.mocked(exportAnimationSheet)
  beforeEach(() => { exportSheet.mockReset() })

  function partial(baseline: string) {
    const old = result()
    writeFileSync(join(old.dir, 'draft.aseprite'), baseline)
    seal(old.dir)
    const next = retryAnimation(game, asset, old.spec.id, '첫 컷 수정', [1])
    if (!next.ok) throw new Error(next.message)
    const dir = join(game, jobs().find(job => job.spec.id === next.id)!.dir)
    const original = { bytes: readFileSync(join(old.dir, 'sheet.png')), width: 8, height: 4 }
    const png = PNG.sync.read(original.bytes)
    // A pixel's RGB still counts when its alpha is zero, as in scope.py.
    png.data[4 * 4] = 255
    const edited = { ...original, bytes: PNG.sync.write(png) }
    return { dir, original, edited, preview: () => getAnimationLiveFrames(game, asset, next.id) }
  }

  it('warms the baseline from the inherited draft and caches actual 1-based changes', async () => {
    const { dir, original, edited, preview } = partial('baseline viewed before editing')
    exportSheet.mockResolvedValueOnce(original).mockResolvedValueOnce(edited).mockResolvedValueOnce(original)
    await expect(preview()).resolves.toMatchObject({ inherited: true, changed: [] })
    expect(exportSheet).toHaveBeenCalledOnce()
    writeFileSync(join(dir, 'draft.aseprite'), 'pixels edited')
    await expect(preview()).resolves.toMatchObject({ inherited: false, changed: [2] })
    await expect(preview()).resolves.toMatchObject({ inherited: false, changed: [2] })
    expect(exportSheet).toHaveBeenCalledTimes(2)
    writeFileSync(join(dir, 'draft.aseprite'), 'timing edited only')
    await expect(preview()).resolves.toMatchObject({ inherited: false, changed: [] })
    expect(exportSheet).toHaveBeenCalledTimes(3)
  })

  it('exports the saved draft after the work, then retries a failed baseline after a pause', async () => {
    const saved = 'baseline viewed after editing'
    const { dir, original, edited, preview } = partial(saved)
    const sources: string[] = []
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    writeFileSync(join(dir, 'draft.aseprite'), 'edited before opening')
    exportSheet.mockImplementationOnce(async source => {
      sources.push(readFileSync(source, 'utf8'))
      return edited
    }).mockImplementationOnce(async source => {
      sources.push(readFileSync(source, 'utf8'))
      throw new Error('Aseprite timed out')
    }).mockResolvedValueOnce(original)
    const first = await preview()
    expect(first.sheet).not.toBeNull()
    expect(first).not.toHaveProperty('changed')
    await expect(preview()).resolves.toEqual(first)
    expect(exportSheet).toHaveBeenCalledTimes(2)
    expect(sources).toEqual(['edited before opening', saved])
    now.mockReturnValue(Date.now() + 60_001)
    await expect(preview()).resolves.toEqual({ ...first, changed: [2] })
    await expect(preview()).resolves.toEqual({ ...first, changed: [2] })
    expect(exportSheet).toHaveBeenCalledTimes(3)
  })

  it.each(['missing baseline', 'broken PNG', 'failed export'])('omits changes when comparison is unavailable (%s)', async reason => {
    const { dir, original, preview } = partial(reason)
    if (reason === 'missing baseline') rmSync(join(dir, 'previous.json'))
    if (reason === 'failed export') exportSheet.mockRejectedValueOnce(new Error('Aseprite timed out'))
    else exportSheet.mockResolvedValueOnce(reason === 'broken PNG' ? { ...original, bytes: Buffer.from('broken PNG') } : original)
    expect(await preview()).not.toHaveProperty('changed')
    expect(exportSheet).toHaveBeenCalledOnce()
  })
})

describe('revision baseline for the review stage', () => {
  const exportSheet = vi.mocked(exportAnimationSheet)
  beforeEach(() => { exportSheet.mockReset() })

  function reviewed(baseline: string, revision: unknown = { redrawn: [1], retimed: [] }) {
    const old = result()
    writeFileSync(join(old.dir, 'draft.aseprite'), baseline)
    seal(old.dir)
    const original = { bytes: readFileSync(join(old.dir, 'sheet.png')), width: 8, height: 4 }
    const next = retryAnimation(game, asset, old.spec.id, '첫 컷 수정', [1])
    if (!next.ok) throw new Error(next.message)
    const dir = join(game, jobs().find(job => job.spec.id === next.id)!.dir)
    const png = PNG.sync.read(original.bytes)
    png.data.set([48, 64, 80, 255], 2 * 4)
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(png))
    writeFileSync(join(dir, 'draft.aseprite'), 'first cut redrawn')
    seal(dir)
    const sealed = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'))
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ ...sealed, revision }))
    const sheet = sha(readFileSync(join(dir, 'sheet.png')))
    return { old, dir, original, sheet, read: (sheetSha = sheet, id = next.id, owner = asset) => getAnimationRevisionBaseline(game, owner, id, sheetSha) }
  }

  it('exports the preserved draft once and reuses it while its hash stays the same', async () => {
    const { original, read } = reviewed('baseline reused')
    const sources: string[] = []
    exportSheet.mockImplementation(async source => {
      sources.push(readFileSync(source, 'utf8'))
      return original
    })
    const first = await read()
    expect(first).toMatchObject({ frameWidth: 4, frameHeight: 4, frameCount: 2, image: `data:image/png;base64,${original.bytes.toString('base64')}` })
    await expect(read()).resolves.toEqual(first)
    expect(sources).toEqual(['baseline reused'])
  })

  it('refuses when only this request\'s copy changed, though the earlier draft still matches', async () => {
    const { old, dir, read } = reviewed('earlier draft kept')
    exportSheet.mockResolvedValue({ bytes: Buffer.from(''), width: 8, height: 4 })
    writeFileSync(join(dir, '.baseline', 'draft.aseprite'), 'changed later')
    expect(readFileSync(join(old.dir, 'draft.aseprite'), 'utf8')).toBe('earlier draft kept')
    await expect(read()).rejects.toThrow('보존 사본이 없거나 기록과 다릅니다')
    expect(exportSheet).not.toHaveBeenCalled()
  })

  it.each([
    ['another asset', 'no such file'], ['sheet changed', '검토 그림이 바뀌었습니다'], ['not partial', '부분 수정 요청이 아닙니다'],
    ['no redrawn cut', '새로 그린 컷 기록이 없습니다'], ['baseline changed', '보존 사본이 없거나 기록과 다릅니다']
  ])('refuses before exporting (%s)', async (reason, message) => {
    const { old, dir, read } = reviewed(`refused: ${reason}`, reason === 'no redrawn cut' ? { redrawn: [], retimed: [1] } : undefined)
    exportSheet.mockResolvedValue({ bytes: Buffer.from(''), width: 8, height: 4 })
    if (reason === 'baseline changed') for (const folder of [join(dir, '.baseline'), old.dir]) writeFileSync(join(folder, 'draft.aseprite'), 'changed later')
    const attempt = reason === 'another asset' ? read(undefined, undefined, 'villain')
      : reason === 'sheet changed' ? read('0'.repeat(64))
      : reason === 'not partial' ? read(sha(readFileSync(join(old.dir, 'sheet.png'))), old.spec.id)
      : read()
    await expect(attempt).rejects.toThrow(message)
    expect(exportSheet).not.toHaveBeenCalled()
  })

  it('offers the undo of a restored cut only while its kept files stay and the draft is the checked one', () => {
    const { dir } = reviewed('restored cut', { redrawn: [], retimed: [] })
    const sealed = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'))
    const restore = (restoredCut: unknown) => writeFileSync(join(dir, 'result.json'), JSON.stringify({ ...sealed, restoredCut }))
    const view = () => jobs().find(job => join(game, job.dir) === dir)!
    restore({ frame: 1, fromAsepriteSha256: 'a'.repeat(64) })
    expect(view()).toMatchObject({ state: 'review' })
    expect(view().restoredCut).toBeUndefined()
    mkdirSync(join(dir, '.restore-cut'))
    expect(view().restoredCut).toBe(1)
    for (const outside of [{ frame: 2, fromAsepriteSha256: 'a'.repeat(64) }, { frame: 1 }]) {
      restore(outside)
      expect(view().restoredCut).toBeUndefined()
    }
    restore({ frame: 1, fromAsepriteSha256: 'a'.repeat(64) })
    writeFileSync(join(dir, 'draft.aseprite'), 'saved after the restore')
    expect(view()).toMatchObject({ state: 'edited' })
    expect(view().restoredCut).toBeUndefined()
    rmSync(join(dir, '.restore-cut'), { recursive: true })
    symlinkSync(join(dir, '.baseline'), join(dir, '.restore-cut'))
    writeFileSync(join(dir, 'draft.aseprite'), 'first cut redrawn')
    expect(view()).toMatchObject({ state: 'review' })
    expect(view().restoredCut).toBeUndefined()
  })
})

describe('animation request run state', () => {
  it('distinguishes requests without a run from stopped and failed runs', () => {
    const job = make()
    expect(job.lastRun).toBeUndefined()
    const target = { kind: 'animation', gameId: 'g', asset, id: job.spec.id } as const
    const stopped: AgentRunView = { id: 'r', key: agentTargetKey(target), target, agent: 'claude', state: 'stopped', stopping: false,
      startedAt: '', endedAt: '', exitCode: null, activity: '', reason: null, denied: [] }
    const read = (run: AgentRunView) => listAnimations(game, asset, '/repo', () => run)[0]
    expect(read(stopped)).toMatchObject({ state: 'requested', running: false, lastRun: 'stopped',
      message: '멈췄습니다. 「실행」을 누르면 이어서 만듭니다.' })
    const failed = { ...stopped, state: 'failed' as const, reason: '종료 코드 1' }
    expect(read(failed)).toMatchObject({ state: 'requested', running: false, lastRun: 'failed',
      message: '실행 실패: 종료 코드 1 · 작업 기록을 확인하고 「실행」을 눌러 다시 시도하세요.' })
    expect(read({ ...failed, activity: START_FAILED, reason: '에이전트를 시작하지 못했습니다: 실행 파일 없음' }).message)
      .toBe('에이전트를 시작하지 못했습니다: 실행 파일 없음 · 이유를 확인한 뒤 「실행」을 눌러 다시 시도하세요.')
  })
})
