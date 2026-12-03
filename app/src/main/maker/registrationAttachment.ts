import { linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { MakerActionResult } from '../../shared/contracts/maker'
import { emptyDecisions, parseDecisions, parseManifest, parseSpec, parseStatus, type StepRecord } from '../../shared/maker/files'
import { mergeJob } from '../../shared/maker/job'
import { buildManifest } from '../../shared/maker/requests'
import { CHAR_NAME } from '../../shared/maker/spec'
import { isRecord } from '../../shared/validators'
import { registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { registrationBytes, registrationJson, registrationPath } from '../assets/registrationOutput'
import { readRegistration } from '../assets/registrationState'
import { registrationJsonBytes as json, withRegistrationLock } from '../assets/registrationTransaction'
import { registeredAsset } from '../assets/scan'
import { sha256 } from '../infra/jsonStore'
import { stickFigurePng } from './stickFigurePng'
import { createMakeStore } from './store'
import { attachDirections, directionAttachmentProblem } from './usecases'

const busyMessage = '에이전트가 작업 중입니다.'
const incomplete = '제작 단계와 확인을 모두 마친 뒤 붙일 수 있습니다.'
const missing = '이 에셋의 제작 등록 기록을 확인할 수 없습니다.'
const damaged = '제작 기록을 읽을 수 없어 붙일 수 없습니다.'
const occupied = '붙이려는 단계에 이미 작업 파일이 있습니다.'
class AttachmentRefusal extends Error {}

const pathOf = (char: string) => 'art/make/' + char

const pending: StepRecord = {
  state: 'pending', attempt: 1, startedAt: null, endedAt: null, handled: [], outputs: [],
  candidates: [], checks: [], message: null
}

function readCompleted(game: string, char: string, now: string) {
  const maker = pathOf(char)
  const specBytes = registrationBytes(game, maker + '/spec.json')
  const manifestBytes = registrationBytes(game, maker + '/requests/manifest.json')
  const statusBytes = registrationBytes(game, maker + '/status.json')
  if (!specBytes || !manifestBytes || !statusBytes) throw new AttachmentRefusal(incomplete)
  const spec = parseSpec(JSON.parse(specBytes.toString('utf8')))
  const manifest = parseManifest(JSON.parse(manifestBytes.toString('utf8')))
  const statusRaw: unknown = JSON.parse(statusBytes.toString('utf8'))
  const status = parseStatus(statusRaw)
  const decisionsRaw = registrationJson(game, maker + '/decisions.json')
  const decisions = parseDecisions(decisionsRaw === undefined ? emptyDecisions(char) : decisionsRaw)
  if (!spec.ok || !manifest.ok || !status.ok || !decisions.ok || !isRecord(statusRaw) || !isRecord(statusRaw.steps)) {
    throw new AttachmentRefusal(damaged)
  }
  if ([spec.value, manifest.value, status.value, decisions.value].some(file => file.char !== char) ||
      manifest.value.specSha256 !== sha256(specBytes) || status.value.manifestSha256 !== sha256(manifestBytes) ||
      Object.keys(status.value.steps).length !== manifest.value.steps.length) throw new AttachmentRefusal(damaged)
  const job = mergeJob(manifest.value, status.value, decisions.value, now, spec.value)
  const handled = new Set(Object.values(status.value.steps).flatMap(step => step.handled))
  if (job.broken || job.current !== null || decisions.value.decisions.some(decision => !handled.has(decision.id))) {
    throw new AttachmentRefusal(incomplete)
  }
  return { spec: spec.value, manifest: manifest.value, status: { ...statusRaw, steps: statusRaw.steps } }
}

function checkRegistration(game: string, char: string, dir: string) {
  const maker = pathOf(char)
  const registered = registeredAsset(game, char)
  if (!registered || relative(game, registered.dir) !== dir) throw new AttachmentRefusal(missing)
  const state = readRegistration(game, maker, char, dir)
  if (state.state === 'v2' && state.record.kind === registered.kind) return registered
  if (state.state !== 'v1') throw new AttachmentRefusal(missing)
  const legacy = registrationJson(game, maker + '/registered.json')
  if (!isRecord(legacy) || legacy.version !== 1 || legacy.asset !== char || legacy.dir !== dir) throw new AttachmentRefusal(missing)
  return registered
}

function directionSources(game: string, char: string, dir: string, now: string, busy: boolean) {
  const registered = checkRegistration(game, char, dir)
  if (registered.kind !== 'character') throw new AttachmentRefusal('캐릭터에만 방향 세트를 붙일 수 있습니다.')
  if (busy) throw new AttachmentRefusal(busyMessage)
  const source = readCompleted(game, char, now)
  if (!('skeleton' in source.spec)) throw new AttachmentRefusal(damaged)
  const store = createMakeStore(game)
  const problem = directionAttachmentProblem(store, source.spec, source.manifest)
  if (problem) throw new AttachmentRefusal(problem)
  const layout = registrationJson(game, dir + '/asset.json')
  if (isRecord(layout) && layout.directions !== undefined) throw new AttachmentRefusal('이미 방향 세트가 있습니다.')
  checkNewFiles(game, pathOf(char), '07-directions', ['requests/07-directions.md', 'requests/directions.json'])
  return { ...source, spec: source.spec, store }
}

function checkNewFiles(game: string, maker: string, step: string, requests: readonly string[]) {
  if ([step, ...requests].some(file => registrationPath(game, maker + '/' + file).stat)) throw new AttachmentRefusal(occupied)
}

/** Stage new bytes and keep the old inodes until the last rename succeeds. */
function publish(game: string, maker: string, step: string, files: Readonly<Record<string, Buffer | string>>) {
  const existing = ['spec.json', 'requests/manifest.json', 'status.json']
  checkNewFiles(game, maker, step, Object.keys(files).filter(file => file.startsWith('requests/') && !existing.includes(file)))
  const path = (file: string) => registrationPath(game, maker + '/' + file).path
  const destinations = Object.keys(files).map((file, index) => ({
    file, index, path: path(file), replace: existing.includes(file)
  }))
  const staging = mkdtempSync(join(registrationPath(game, maker).path, '.attach-'))
  const written: typeof destinations = []
  let created = false
  let keepStaging = false
  try {
    for (const item of destinations) {
      const next = join(staging, 'new-' + item.index)
      writeFileSync(next, files[item.file], { flag: 'wx' })
      if (item.replace) linkSync(item.path, join(staging, 'old-' + item.index))
    }
    mkdirSync(path(step))
    created = true
    for (const item of destinations) {
      const next = join(staging, 'new-' + item.index)
      if (item.replace) renameSync(next, item.path)
      else linkSync(next, item.path)
      written.push(item)
    }
  } catch (error) {
    keepStaging = true
    for (const item of written.reverse()) {
      if (item.replace) renameSync(join(staging, 'old-' + item.index), item.path)
      else rmSync(item.path)
    }
    if (created) rmdirSync(path(step))
    keepStaging = false
    throw error
  } finally {
    if (!keepStaging) {
      try { rmSync(staging, { recursive: true, force: true }) } catch (error) { console.warn('단계 추가 임시 파일을 지우지 못했습니다.', error) }
    }
  }
}

export function directionAttachment(game: string, char: string, now: string, busy: boolean): string | null {
  try {
    if (!CHAR_NAME.test(char)) return missing
    directionSources(game, char, relative(game, registeredDirectoryForWrite(game, char)), now, busy)
    return null
  } catch (error) { return attachmentMessage(error) }
}

function attachmentMessage(error: unknown) {
  return error instanceof AttachmentRefusal ? error.message : damaged
}

export function attachRegisteredDirections(game: string, char: string, now: string, busy: () => boolean): MakerActionResult {
  try {
    if (!CHAR_NAME.test(char)) throw new AttachmentRefusal(missing)
    const maker = pathOf(char)
    const dir = relative(game, registeredDirectoryForWrite(game, char))
    return withRegistrationLock(game, maker, dir, () => {
      if (relative(game, registeredDirectoryForWrite(game, char)) !== dir) throw new AttachmentRefusal('등록 폴더 설정이 바뀌었습니다.')
      const { spec, manifest, status, store } = directionSources(game, char, dir, now, busy())
      const next = attachDirections(store, spec, manifest)
      const specBytes = json(next.spec)
      const step = buildManifest(next.request, now, sha256(specBytes)).steps[0]
      const manifestBytes = json({ ...manifest, specSha256: sha256(specBytes), steps: [...manifest.steps, step] })
      publish(game, maker, step.id, {
        ...Object.fromEntries(next.references.map(ref => [ref.path, stickFigurePng(ref.figure, next.scale)])),
        [step.file]: next.request.steps[0].markdown,
        'requests/directions.json': json(next.prompts),
        'spec.json': specBytes,
        'requests/manifest.json': manifestBytes,
        'status.json': json({ ...status, manifestSha256: sha256(manifestBytes), updatedAt: now, steps: { ...status.steps, [step.id]: pending } })
      })
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, problems: [{ field: 'directions', message: attachmentMessage(error) }] }
  }
}
