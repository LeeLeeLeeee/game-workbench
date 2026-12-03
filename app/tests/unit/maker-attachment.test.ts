import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, expect, it } from 'vitest'
import { registerMake } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { attachRegisteredDirections, attachRegisteredWeaponPoses, directionAttachment, registeredAttachment } from '../../src/main/maker/registrationAttachment'
import { getMake, saveGameMake } from '../../src/main/maker/usecases'
import type { CameraView } from '../../src/shared/maker/kinds'
import { currentStage, makerStages } from '../../src/shared/maker/stages'
import { emptyAseprite } from '../fixtures/aseprite'
import { WEAPON_POSE_ANGLES, WEAPON_POSES } from '../../src/shared/weapon'
import { addAttachmentWalk, attachmentTime as now, finishAttachedDirections, finishAttachedStage,
  makeRegisteredCharacter, makeRegisteredItem } from '../fixtures/maker-attachment'

const copies: string[] = []

afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function gameCopy() {
  const game = mkdtempSync(join(tmpdir(), 'wb-maker-attachment-'))
  copies.push(game)
  return game
}

function fixture(view: CameraView = 'top-down') {
  const source = makeRegisteredCharacter(gameCopy(), view)
  const { game, char } = source
  return {
    ...source,
    problem: (busy = false) => directionAttachment(game, char, now, busy),
    attach: (busy = false) => attachRegisteredDirections(game, char, now, () => busy)
  }
}

it('adds the final direction stage to a registered job and leaves its original inputs and registration intact', () => {
  const { game, store, char, maker, destination, load, manifest, previousStatus, problem, attach } = fixture()
  const files = ['skeleton.json', 'skeleton-ref.png', 'decisions.json', '04-touch/base.png', '04-touch/base.aseprite',
    ...manifest.steps.map(step => step.file)]
  const original = files.map(load)
  const listInstalled = () => readdirSync(destination, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort()
  const installedFiles = listInstalled()
  const installed = installedFiles.map(file => readFileSync(file))
  expect(problem()).toBeNull()
  expect(attach()).toEqual({ ok: true })
  expect(registeredAttachment(game, char, now, true)).toBeNull()
  expect(store.readSpec(char)).toMatchObject({ directions: { set: 'top-down' } })
  expect(store.readManifest(char)).toMatchObject({
    ...manifest, specSha256: sha256(load('spec.json')),
    steps: [...manifest.steps, { id: '07-directions', gate: true }]
  })
  expect(JSON.parse(load('status.json').toString())).toMatchObject({
    manifestSha256: sha256(load('requests/manifest.json')),
    steps: { ...previousStatus.steps, '07-directions': { state: 'pending', attempt: 1, handled: [], checks: [] } }
  })
  expect(readdirSync(join(maker, '07-directions')).sort()).toEqual(['ref-n.png', 'ref-s.png'])
  expect(Object.keys(JSON.parse(load('requests/directions.json').toString())).sort()).toEqual(['n', 's'])
  expect(files.map(load)).toEqual(original)
  expect(listInstalled()).toEqual(installedFiles)
  expect(installedFiles.map(file => readFileSync(file))).toEqual(installed)
  const job = getMake(store, char, now)!.job
  expect(job).toMatchObject({ broken: null, current: '07-directions' })
  expect(currentStage(makerStages(job, now)).state).toBe('agent_turn')
  expect(currentStage(makerStages(job, now, 'alive')).state).toBe('running')
  expect(attach()).toMatchObject({ ok: false })
  const prepared = spawnSync('python3', [resolve('../tools/make/status.py'), 'prepare', maker], { encoding: 'utf8' })
  expect(prepared.status, prepared.stderr).toBe(0)
  expect(prepared.stderr + prepared.stdout).toContain('07-directions')
})

it('refuses to attach while working, waiting for a decision, or when the new stage holds work', () => {
  const { char, maker, load, save, problem, attach } = fixture()
  const before = ['spec.json', 'requests/manifest.json', 'status.json'].map(load)
  expect(problem(true)).toBe('에이전트가 작업 중입니다.')
  expect(attach(true)).toMatchObject({ ok: false })
  save('decisions.json', { version: 1, char, decisions: [{ id: 'redo_1', step: '04-touch', at: now, kind: 'redo', reason: '다시 그리기', choice: null }] })
  expect(problem()).toBe('제작 단계와 확인을 모두 마친 뒤 붙일 수 있습니다.')
  save('decisions.json', { version: 1, char, decisions: [] })
  mkdirSync(join(maker, '07-directions'))
  const reference = join(maker, '07-directions/hand-edit.png')
  writeFileSync(reference, 'edit')
  expect(attach()).toMatchObject({ ok: false })
  expect(readFileSync(reference, 'utf8')).toBe('edit')
  expect(['spec.json', 'requests/manifest.json', 'status.json'].map(load)).toEqual(before)
})

it('checks the saved camera and uses the registered quarter-view basis', () => {
  const side = fixture('side')
  expect(registeredAttachment(side.game, side.char, now, false)).toBeNull()
  expect(registeredAttachment(side.game, side.char, now, true)).toBeNull()
  expect(saveGameMake(side.store, 'quarter', 32)).toEqual({ ok: true })
  expect(side.problem()).toBe('제작할 때와 게임 시점이 달라 방향 세트를 붙일 수 없습니다.')
  expect(side.attach()).toMatchObject({ ok: false })
  const quarter = fixture('quarter')
  expect(saveGameMake(quarter.store, 'top-down', 32)).toEqual({ ok: true })
  expect(registeredAttachment(quarter.game, quarter.char, now, false)).toEqual({
    kind: 'directions', reason: '제작할 때와 게임 시점이 달라 방향 세트를 붙일 수 없습니다.'
  })
  expect(saveGameMake(quarter.store, 'quarter', 32)).toEqual({ ok: true })
  expect(quarter.attach()).toEqual({ ok: true })
  expect(readdirSync(join(quarter.maker, '07-directions'))).toEqual(['ref-ne.png'])
  expect(quarter.store.readManifest(quarter.char)).toMatchObject({ view: 'quarter', tileSize: 32 })
})

it('registers attached directions, preserves an existing motion, and returns the receipt notice', () => {
  const { game, char, maker, destination, attach } = fixture()
  const layoutPath = join(destination, 'asset.json')
  const walk = addAttachmentWalk(destination)
  expect(attach()).toEqual({ ok: true })
  finishAttachedDirections(maker)
  expect(registerMake(game, char)).toEqual({
    ok: true,
    notice: '기존 동작 1개는 새 방향 그림이 없습니다. 게임은 기준 방향을 뒤집어 씁니다. 2–16프레임 동작은 동작 목록에서 빠진 방향을 요청할 수 있습니다.'
  })
  expect(readFileSync(join(destination, 'walk.png'))).toEqual(walk)
  expect(JSON.parse(readFileSync(layoutPath, 'utf8'))).toMatchObject({
    directions: { drawn: ['e', 's', 'n'] }, motions: { walk: { frameCount: 2 }, '기준그림-n': { of: '기준그림', dir: 'n' } }
  })
})

it('attaches and registers weapon poses without changing the confirmed icon or grip', () => {
  const game = gameCopy()
  const { char: actor } = makeRegisteredCharacter(game)
  const { char, maker, store, destination, manifest, load, save, previousStatus } = makeRegisteredItem(game)
  const oldFiles = ['04-touch/base.png', char + '.png', char + '.aseprite', 'item.json', ...manifest.steps.map(step => step.file)]
  const original = oldFiles.map(load)
  const attach = (name: string) => attachRegisteredWeaponPoses(game, char, name, now, () => false)
  expect(registeredAttachment(game, char, now, false)).toEqual({
    kind: 'poses', reason: null, characters: [{ name: actor, title: '숲의 기사' }]
  })
  expect(attach(char)).toMatchObject({ ok: false })
  expect(attach(actor)).toEqual({ ok: true })
  expect(registeredAttachment(game, char, now, true)).toBeNull()
  expect(store.readSpec(char)).toMatchObject({ item: { size: 16, held: true, madeFor: actor } })
  expect(store.readManifest(char)).toMatchObject({
    ...manifest, specSha256: sha256(load('spec.json')), weaponTargetLength: 5,
    steps: [...manifest.steps, { id: '06-poses', gate: true }]
  })
  expect(JSON.parse(load('status.json').toString())).toMatchObject({
    manifestSha256: sha256(load('requests/manifest.json')),
    steps: { ...previousStatus.steps, '06-poses': { state: 'pending', attempt: 1 } }
  })
  expect(readdirSync(join(maker, '06-poses')).sort()).toEqual([
    'poses-ref.png', ...WEAPON_POSES.map(pose => 'ref-' + pose + '.png')
  ].sort())
  expect(oldFiles.map(load)).toEqual(original)
  expect(readFileSync(join(destination, 'item.json'))).toEqual(load('item.json'))
  const prepared = spawnSync('python3', [resolve('../tools/make/status.py'), 'prepare', maker], { encoding: 'utf8' })
  expect(prepared.status, prepared.stderr).toBe(0)
  expect(prepared.stderr + prepared.stdout).toContain('06-poses')

  const sheet = char + '.poses.png'
  const poseSet = {
    version: 1, sheet, madeFor: actor,
    poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) => [pose, { cell, grip: [3, 8], tip: [8, 8], angle: WEAPON_POSE_ANGLES[pose] }]))
  }
  writeFileSync(join(maker, '06-poses', sheet), PNG.sync.write(new PNG({ width: 64, height: 16 })))
  writeFileSync(join(maker, '06-poses', char + '-poses.aseprite'), emptyAseprite())
  save('06-poses/item.json', { ...JSON.parse(load('item.json').toString()), poseSet })
  finishAttachedStage(maker, '06-poses', ['04-touch/base.png', 'item.json'],
    ['06-poses/item.json', '06-poses/' + sheet, '06-poses/' + char + '-poses.aseprite'])
  expect(registerMake(game, char)).toEqual({ ok: true })
  expect(readFileSync(join(destination, char + '.png'))).toEqual(load(char + '.png'))
  expect(readFileSync(join(destination, char + '.aseprite'))).toEqual(load(char + '.aseprite'))
  expect(readFileSync(join(destination, sheet))).toEqual(load('06-poses/' + sheet))
  expect(JSON.parse(readFileSync(join(destination, 'item.json'), 'utf8'))).toEqual({ size: 16, grip: [3, 8], poseSet })
  expect(oldFiles.map(load)).toEqual(original)
  expect(registeredAttachment(game, char, now, false)).toBeNull()
})

it('explains why a registered item without a grip has no attachment button', () => {
  const game = gameCopy()
  const { char, destination, load } = makeRegisteredItem(game)
  writeFileSync(join(destination, 'item.json'), JSON.stringify({ size: 16, grip: null }))
  const spec = load('spec.json')
  const reason = '잡는 점이 없는 아이템입니다. 고쳐서 다시 만들기에서 손에 드는 아이템으로 만드세요.'
  expect(registeredAttachment(game, char, now, false)).toEqual({ kind: 'poses', characters: [], reason })
  expect(attachRegisteredWeaponPoses(game, char, 'direction_actor', now, () => false)).toMatchObject({
    ok: false, problems: [{ message: reason }]
  })
  expect(load('spec.json')).toEqual(spec)
})

it('omits attachment for a registered item that is not held', () => {
  const game = gameCopy()
  const { char } = makeRegisteredItem(game, false)
  expect(registeredAttachment(game, char, now, false)).toBeNull()
})
