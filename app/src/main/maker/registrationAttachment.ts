import { linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { MakerActionResult, MakerAttachment } from '../../shared/contracts/maker'
import { emptyDecisions, parseDecisions, parseManifest, parseSpec, parseStatus, type SpecFile, type StepRecord } from '../../shared/maker/files'
import { mergeJob } from '../../shared/maker/job'
import { buildManifest, buildRequests, weaponTargetLength, type RequestSet } from '../../shared/maker/requests'
import { stepById } from '../../shared/maker/steps'
import { CHAR_NAME } from '../../shared/maker/spec'
import { isRecord } from '../../shared/validators'
import { registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { registrationBytes, registrationJson, registrationPath } from '../assets/registrationOutput'
import { readRegistration } from '../assets/registrationState'
import { registrationJsonBytes as json, withRegistrationLock } from '../assets/registrationTransaction'
import { registeredAsset, registeredAssets } from '../assets/scan'
import { sha256 } from '../infra/jsonStore'
import { stickFigurePng } from './stickFigurePng'
import { createMakeStore } from './store'
import { attachDirections, directionAttachmentProblem, getGameMake } from './usecases'
import { itemGrip, weaponPoseReferenceFiles } from './weaponPoses'
import { readWeaponScale } from './weaponScale'

const busyMessage = '에이전트가 작업 중입니다.'
const incomplete = '제작 단계와 확인을 모두 마친 뒤 붙일 수 있습니다.'
const missing = '이 에셋의 제작 등록 기록을 확인할 수 없습니다.'
const damaged = '제작 기록을 읽을 수 없어 붙일 수 없습니다.'
const noGrip = '잡는 점이 없는 아이템입니다. 고쳐서 다시 만들기에서 손에 드는 아이템으로 만드세요.'
const noCharacters = '무기를 들 캐릭터를 먼저 게임에 넣으세요.'
const occupied = '붙이려는 단계에 이미 작업 파일이 있습니다.'
class AttachmentRefusal extends Error {}

const pathOf = (char: string) => 'art/make/' + char

const pending: StepRecord = {
  state: 'pending', attempt: 1, attached: true, startedAt: null, endedAt: null, handled: [], outputs: [],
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

const hasPoseSet = (item: unknown) => isRecord(item) && item.poseSet !== undefined

function weaponSources(game: string, char: string, dir: string, now: string, busy: boolean) {
  const registered = checkRegistration(game, char, dir)
  if (registered.kind !== 'item') throw new AttachmentRefusal('손에 드는 아이템에만 무기 자세를 붙일 수 있습니다.')
  if (busy) throw new AttachmentRefusal(busyMessage)
  const source = readCompleted(game, char, now)
  const { spec } = source
  if (spec.kind !== 'item') throw new AttachmentRefusal(damaged)
  const installed = registrationJson(game, dir + '/item.json')
  const production = registrationJson(game, pathOf(char) + '/item.json')
  if (spec.item.madeFor || [installed, production].some(hasPoseSet)) {
    throw new AttachmentRefusal('이미 무기 자세가 있습니다.')
  }
  if (!spec.item.held || !itemGrip(installed, spec.item.size) || !itemGrip(production, spec.item.size)) {
    throw new AttachmentRefusal(noGrip)
  }
  checkNewFiles(game, pathOf(char), '06-poses', ['requests/06-poses.md'])
  return { ...source, spec }
}

export function registeredAttachment(game: string, char: string, now: string, busy: boolean): MakerAttachment | null {
  if (!CHAR_NAME.test(char)) return null
  const registered = registeredAsset(game, char)
  if (registered?.kind !== 'character' && registered?.kind !== 'item') return null
  try {
    if (registered.kind === 'character' && getGameMake(createMakeStore(game)).view === 'side') return null
    const maker = pathOf(char)
    const dir = relative(game, registered.dir)
    const parsed = parseSpec(registrationJson(game, maker + '/spec.json'))
    const spec = parsed.ok ? parsed.value : null
    if (registered.kind === 'character') {
      if (spec?.kind === 'character' && spec.directions !== undefined) return null
      const layout = registrationJson(game, dir + '/asset.json')
      if (isRecord(layout) && layout.directions !== undefined) return null
      return { kind: 'directions', reason: directionAttachment(game, char, now, busy) }
    }
    if (spec?.kind === 'item' && (spec.item.held === false || spec.item.madeFor)) return null
    if (hasPoseSet(registrationJson(game, dir + '/item.json')) ||
        hasPoseSet(registrationJson(game, maker + '/item.json'))) return null
    weaponSources(game, char, relative(game, registeredDirectoryForWrite(game, char)), now, busy)
    const characters = registeredAssets(game).assets.flatMap(({ kind, name, title }) =>
      kind === 'character' && readWeaponScale(game, name) ? [{ name, title }] : [])
    return { kind: 'poses', characters, reason: characters.length ? null : noCharacters }
  } catch (error) {
    const reason = attachmentMessage(error)
    return registered.kind === 'character' ? { kind: 'directions', reason } : { kind: 'poses', characters: [], reason }
  }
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

function appendStep(
  game: string, maker: string, now: string, source: ReturnType<typeof readCompleted>,
  spec: SpecFile, request: RequestSet, files: Record<string, Buffer | string>, length?: number
) {
  const specBytes = json(spec)
  const specSha256 = sha256(specBytes)
  const step = buildManifest(request, now, specSha256).steps[0]
  const manifestBytes = json({ ...source.manifest, specSha256, steps: [...source.manifest.steps, step],
    ...(length === undefined ? {} : { weaponTargetLength: length }) })
  publish(game, maker, step.id, {
    ...files,
    [step.file]: request.steps[0].markdown,
    'spec.json': specBytes,
    'requests/manifest.json': manifestBytes,
    'status.json': json({ ...source.status, manifestSha256: sha256(manifestBytes), updatedAt: now,
      steps: { ...source.status.steps, [step.id]: pending } })
  })
}

export function attachRegisteredDirections(game: string, char: string, now: string, busy: () => boolean): MakerActionResult {
  return attachRegisteredStep(game, char, 'directions', (maker, dir) => {
    const source = directionSources(game, char, dir, now, busy())
    const next = attachDirections(source.store, source.spec, source.manifest)
    appendStep(game, maker, now, source, next.spec, next.request, {
      ...Object.fromEntries(next.references.map(ref => [ref.path, stickFigurePng(ref.figure, next.scale)])),
      'requests/directions.json': json(next.prompts),
    })
  })
}

export function attachRegisteredWeaponPoses(game: string, char: string, madeFor: string, now: string, busy: () => boolean): MakerActionResult {
  return attachRegisteredStep(game, char, 'madeFor', (maker, dir) => {
    const source = weaponSources(game, char, dir, now, busy())
    const scale = CHAR_NAME.test(madeFor) && registeredAsset(game, madeFor)?.kind === 'character' && readWeaponScale(game, madeFor)
    if (!scale) throw new AttachmentRefusal('무기를 들 캐릭터의 기준 그림을 읽을 수 없습니다.')
    const spec = { ...source.spec, item: { ...source.spec.item, madeFor } }
    const request = buildRequests(spec, null, [stepById('06-poses')], source.manifest.view ?? 'side', undefined, undefined, undefined, scale)
    appendStep(game, maker, now, source, spec, request, weaponPoseReferenceFiles(game, char, spec.item.size), weaponTargetLength(spec, scale))
  })
}

function attachRegisteredStep(game: string, char: string, field: string, attach: (maker: string, dir: string) => void): MakerActionResult {
  try {
    if (!CHAR_NAME.test(char)) throw new AttachmentRefusal(missing)
    const maker = pathOf(char)
    const dir = relative(game, registeredDirectoryForWrite(game, char))
    return withRegistrationLock(game, maker, dir, () => {
      if (relative(game, registeredDirectoryForWrite(game, char)) !== dir) throw new AttachmentRefusal('등록 폴더 설정이 바뀌었습니다.')
      attach(maker, dir)
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, problems: [{ field, message: attachmentMessage(error) }] }
  }
}
