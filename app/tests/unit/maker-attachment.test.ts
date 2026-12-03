import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, expect, it } from 'vitest'
import { registerMake } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { attachRegisteredDirections, directionAttachment } from '../../src/main/maker/registrationAttachment'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, saveCriteria, saveGameMake, sendToAgent } from '../../src/main/maker/usecases'
import type { CameraView } from '../../src/shared/maker/kinds'
import { emptyAseprite } from '../fixtures/aseprite'
import { newStatus } from './fixtures/maker/v3'

const copies: string[] = []
const now = '2026-12-04T10:00:00.000Z'

afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(view: CameraView = 'top-down') {
  const game = mkdtempSync(join(tmpdir(), 'wb-maker-attachment-'))
  copies.push(game)
  const store = createMakeStore(game)
  const char = 'direction_actor'
  const maker = join(game, 'art/make', char)
  const destination = join(game, 'assets/characters', char)
  const load = (file: string) => readFileSync(join(maker, file))
  const save = (file: string, data: unknown) => writeFileSync(join(maker, file), JSON.stringify(data))
  expect(saveGameMake(store, view, 32)).toEqual({ ok: true })
  expect(createAsset(store, char, { kind: 'template', template: 'human' }, now, { parts: false })).toEqual({ ok: true })
  expect(saveCriteria(store, char, { description: 'A keeper.', palette: { file: null, colors: ['#221e31', '#e8cb87'] } })).toEqual({ ok: true })
  expect(sendToAgent(store, char, now)).toEqual({ ok: true })
  mkdirSync(join(maker, '04-touch'))
  const image = new PNG({ width: 16, height: 16 })
  image.data.set([34, 30, 49, 255], 4 * 17)
  writeFileSync(join(maker, '04-touch/base.png'), PNG.sync.write(image))
  writeFileSync(join(maker, '04-touch/base.aseprite'), emptyAseprite())
  const status = newStatus('04-touch')
  const done = { ...status.steps['04-touch']!, state: 'done' as const }
  const manifest = store.readManifest(char)!
  const previousStatus = {
    ...status, char, manifestSha256: sha256(load('requests/manifest.json')),
    steps: Object.fromEntries(manifest.steps.map(({ id }) => [id, {
      ...done,
      outputs: id === '04-touch' ? ['04-touch/base.png', '04-touch/base.aseprite'].map(file => ({ file, label: '기준 그림' })) : [],
      original: 'preserve untouched step metadata'
    }]))
  }
  save('status.json', previousStatus)
  expect(registerMake(game, char)).toEqual({ ok: true })
  return {
    game, store, char, maker, destination, load, save, manifest, previousStatus,
    problem: (busy = false) => directionAttachment(game, char, now, busy),
    attach: (busy = false) => attachRegisteredDirections(game, char, now, () => busy)
  }
}

it('adds the final direction stage to a registered job and leaves its original inputs and registration intact', () => {
  const { store, char, maker, destination, load, manifest, previousStatus, problem, attach } = fixture()
  const files = ['skeleton.json', 'skeleton-ref.png', 'decisions.json', '04-touch/base.png', '04-touch/base.aseprite',
    ...manifest.steps.map(step => step.file)]
  const original = files.map(load)
  const listInstalled = () => readdirSync(destination, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort()
  const installedFiles = listInstalled()
  const installed = installedFiles.map(file => readFileSync(file))
  expect(problem()).toBeNull()
  expect(attach()).toEqual({ ok: true })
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
  expect(getMake(store, char, now)?.job).toMatchObject({ broken: null, current: '07-directions' })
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
  expect(side.problem()).toBe('옆모습 게임은 방향 세트를 쓰지 않습니다.')
  expect(saveGameMake(side.store, 'quarter', 32)).toEqual({ ok: true })
  expect(side.problem()).toBe('제작할 때와 게임 시점이 달라 방향 세트를 붙일 수 없습니다.')
  expect(side.attach()).toMatchObject({ ok: false })
  const quarter = fixture('quarter')
  expect(quarter.attach()).toEqual({ ok: true })
  expect(readdirSync(join(quarter.maker, '07-directions'))).toEqual(['ref-ne.png'])
  expect(quarter.store.readManifest(quarter.char)).toMatchObject({ view: 'quarter', tileSize: 32 })
})

it('registers attached directions, preserves an existing motion, and returns the receipt notice', () => {
  const { game, char, maker, destination, attach, load, save } = fixture()
  const layoutPath = join(destination, 'asset.json')
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
  layout.motions.walk = { frameWidth: 16, frameHeight: 16, frameCount: 2 }
  writeFileSync(layoutPath, JSON.stringify(layout))
  const walk = PNG.sync.write(new PNG({ width: 32, height: 16 }))
  writeFileSync(join(destination, 'walk.png'), walk)
  expect(attach()).toEqual({ ok: true })
  const files = ['04-touch/base.png', '04-touch/base.aseprite']
  for (const direction of ['n', 's']) {
    for (const extension of ['png', 'aseprite']) {
      const file = `07-directions/${direction}.${extension}`
      writeFileSync(join(maker, file), load(`04-touch/base.${extension}`))
      files.push(file)
    }
  }
  const status = JSON.parse(load('status.json').toString())
  status.steps['07-directions'] = {
    ...status.steps['07-directions'], state: 'done',
    inputs: Object.fromEntries(files.map(file => [file, sha256(load(file))])),
    outputs: files.slice(2).map(file => ({ file, label: file }))
  }
  save('status.json', status)
  expect(registerMake(game, char)).toEqual({
    ok: true,
    notice: '기존 동작 1개는 새 방향 그림이 없습니다. 게임은 기준 방향을 뒤집어 씁니다. 2–16프레임 동작은 동작 목록에서 빠진 방향을 요청할 수 있습니다.'
  })
  expect(readFileSync(join(destination, 'walk.png'))).toEqual(walk)
  expect(JSON.parse(readFileSync(layoutPath, 'utf8'))).toMatchObject({
    directions: { drawn: ['e', 's', 'n'] }, motions: { walk: { frameCount: 2 }, '기준그림-n': { of: '기준그림', dir: 'n' } }
  })
})
