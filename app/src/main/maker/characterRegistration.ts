import { cpSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { parseChecks, parseStatus } from '../../shared/maker/files'
import type { MakerActionResult, MakerView } from '../../shared/types'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import {
  CHARACTER_RIG, characterBasisProblem, characterMotionNames, characterMotionSheets, changedPngPixels,
  outputContract, registrationBytes, registrationHash, registrationJson, registrationPath, rigPartNames
} from '../assets/registrationOutput'
import { registeredDirectory, registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { attemptCandidates, pendingRegistration, readRegistration, REGISTRATION_MARKER } from '../assets/registrationState'
import { withRegistrationLock } from '../assets/registrationTransaction'
import {
  changedCharacterInputs, characterArchiveInputs, characterAttempt, characterEditRecoveryNotice,
  parseCharacterInputs, prepareCharacterEdit, publishCharacterRestore, recoverCharacterEdit, touchEditorUnexported,
  type CharacterEditCheckpoint, type CharacterStep
} from './characterEditTransaction'
import { createMakeStore, makeDir } from './store'
import { getMake } from './usecases'
import { readCharacterCopy, readMakeDisplayName } from './management'
import { readAssetInfo } from '../assets/layout'

type View = Omit<MakerView, 'runCommands'>

function inspect(game: string, view: View) {
  const final = view.job.steps.at(-1)
  if (view.job.kind !== 'character' || !final || view.fileProblem || view.stale || view.job.broken) return
  const step = final.id
  if (step !== '04-touch' && step !== '06-parts') return
  const source = step === '04-touch' ? 'base.png' : 'recompose.png'
  const dir = relative(game, registeredDirectory(game, view.char))
  const state = readRegistration(game, view.dir, view.char, dir)
  if (state.state !== 'v2' || state.record.kind !== 'character') return
  const motions = characterMotionNames(registrationJson(game, dir + '/asset.json'), characterMotionSheets(game, dir))
  const stage = `${view.dir}/${final.id}`
  const installed = state.record.files['기준그림.png']?.sha256 ?? null
  const next = final.canConfirm || final.state === 'done' ? registrationHash(game, `${stage}/${source}`) : null
  const current = installed === null && next !== null ? registrationHash(game, dir + '/기준그림.png') : null
  const reason = next !== null && next !== (installed ?? current) ? characterBasisProblem(motions) : undefined
  return { dir, motions, stage, step, source, installed, next, final, record: state.record, reason }
}

type RegistrationInfo = NonNullable<ReturnType<typeof inspect>>

function registeredStepFiles({ record, step }: RegistrationInfo) {
  return Object.entries(record.files).filter(([, file]) => file.state === 'active' && file.source.startsWith(step + '/'))
}

function archivedOutputProblem(game: string, view: View, info: RegistrationInfo, archive: string) {
  const { step, source, record } = info
  const final = { id: step, state: 'done', outputs: [{ file: step + '/' + source }] }
  const archiveHash = (path: string) => registrationHash(game, archive + '/' + path.slice(step.length + 1))
  const { files, issues } = outputContract(game, view.dir, view.char, 'character', final, () => undefined, false,
    () => {
      try { return registrationJson(game, archive + '/rig.json') }
      catch { throw new Error(`이전 시도의 리그를 읽을 수 없습니다. ${archive}/rig.json`) }
    }, archiveHash)
  const unmatched = files.filter(file => {
    const original = record.files[file.path]
    return !original || original.state !== 'active' || original.role !== file.role ||
      original.source !== file.source || original.sha256 !== file.sha256
  }).map(file => file.source)
  for (const [path, file] of registeredStepFiles(info)) {
    const matches = file.role === 'reference' ? archiveHash(file.source) === file.sha256
      : files.some(output => output.path === path)
    if (!matches) unmatched.push(file.source)
  }
  const problems = [...unmatched, ...issues]
  if (problems.length) return `등록할 때와 다른 제작 파일이 있습니다. ${problems.join(' · ')}`
}

function archivedInputs(game: string, view: View, step: CharacterStep, archive: string) {
  const raw = registrationJson(game, archive + '/' + characterArchiveInputs)
  const inputs = isRecord(raw) && raw.version === 1 ? parseCharacterInputs(raw.inputs) : undefined
  const required = step === '04-touch' ? ['03-clean/clean.png'] : ['04-touch/base.png', 'skeleton.json', '05-joints/fit.json']
  if (!inputs || !required.every(path => Object.hasOwn(inputs, path))) {
    throw new Error('이전 시도의 기준 입력 기록이 없어 되돌릴 수 없습니다. 바뀐 그림을 새 이름으로 복사할 수 있습니다.')
  }
  const changed = changedCharacterInputs(game, view.dir, inputs)
  if (step === '06-parts' && touchEditorUnexported(game, view.dir)) {
    throw new Error('04-touch/base.aseprite에 PNG로 내보내지 않은 수정이 있습니다. 부위를 되돌리기 전에 픽셀 손질 단계에서 다시 내보내세요.')
  }
  if (changed.some(path => /^0[1-3]-/.test(path))) {
    throw new Error(`디자인이나 픽셀 그림을 다시 만들어 앞 단계 그림이 등록할 때와 다릅니다(${changed.join(' · ')}). 그래서 등록할 때 그림으로 되돌릴 수 없습니다. 바뀐 그림은 새 이름으로 복사하세요.`)
  }
  if (changed.length) throw new Error(`이전 시도와 기준 입력이 다릅니다. ${changed.join(' · ')} 파일을 등록할 때로 되돌리거나 새 이름으로 복사하세요.`)
  return inputs
}

function matchingAttempt(game: string, view: View, info: RegistrationInfo) {
  const { step, final, source, installed } = info
  const candidates = attemptCandidates(game, view.dir, step, source, installed, final.attempt)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  let problem: string | undefined
  for (const candidate of candidates) {
    const archive = view.dir + '/' + dirname(candidate)
    try {
      const different = archivedOutputProblem(game, view, info, archive)
      if (different) throw new Error(different)
      return { archive, inputs: archivedInputs(game, view, step, archive) }
    } catch (error) {
      problem ??= error instanceof Error ? error.message : String(error)
    }
  }
  return { problem: problem ?? '이전 시도에서 등록할 때 그림과 같은 파일을 찾지 못했습니다.' }
}

/** The copy (새 이름으로 복사) that took this make's current 기준 그림; the make itself then waits for nothing. */
function copiedTo(game: string, char: string, next: string | null): string | undefined {
  if (next === null) return
  let names: string[]
  try { names = readdirSync(makeDir(game)) } catch { return }
  return names.find(name => {
    if (name === char) return false
    const copy = readCharacterCopy(game, name)
    return copy?.from === char && copy.basis === next
  })
}

export function characterCopiedTo(game: string, view: View): string | undefined {
  try {
    const info = inspect(game, view)
    return info?.reason ? copiedTo(game, view.char, info.next) : undefined
  } catch {
    return undefined
  }
}

export function characterRegistrationReview(game: string, view: View): MakerView['characterRegistration'] {
  const recoveryNotice = view.job.kind === 'character' ? characterEditRecoveryNotice(game, view.dir) : undefined
  try {
    const info = inspect(game, view)
    if (!info) return recoveryNotice ? { motions: [], recoveryNotice } : undefined
    const { dir, motions, final, reason } = info
    const candidate = reason ? matchingAttempt(game, view, info) : undefined
    const role = reason ? readAssetInfo(registrationPath(game, dir).path).role : undefined
    const copy = reason ? copiedTo(game, view.char, info.next) : undefined
    const basis = reason ? { reason, canRestore: !!candidate?.archive, restoreProblem: candidate?.problem,
      ...(role ? { role } : {}), ...(copy ? { copiedTo: copy } : {}) } : undefined
    if (final.id !== '06-parts' || !final.canConfirm) return { motions, basis, recoveryNotice }
    const rig = registrationJson(game, view.dir + '/' + CHARACTER_RIG)
    const partChanges = Object.fromEntries(rigPartNames(rig).flatMap(part => {
      const path = `06-parts/layers/${part}.png`
      const current = registrationBytes(game, dir + '/' + path)
      const next = registrationBytes(game, view.dir + '/' + path)
      if (!next) return []
      if (!current) return [[part, '새 부위']]
      const changed = changedPngPixels(current, next)
      return changed === undefined ? [] : [[part, changed === null ? '크기 바뀜' : changed === 0 ? '그대로' : `바뀜(${changed}칸)`]]
    }))
    return { motions, basis, partChanges, recoveryNotice }
  } catch {
    // Unreadable work files are reported by the step or registration preview.
    return recoveryNotice ? { motions: [], recoveryNotice } : undefined
  }
}

function currentView(game: string, char: string): View {
  const view = getMake(createMakeStore(game), char, new Date().toISOString())
  if (!view || view.job.kind !== 'character' || view.fileProblem || view.stale || view.job.broken ||
      view.job.steps.some(step => step.waiting !== null) || !view.job.steps.slice(0, -1).every(step => step.state === 'done')) {
    throw new Error('제작 기록을 다시 열고 보낸 작업이 끝난 뒤 시도하세요.')
  }
  return view
}

function copyFiles(from: string, to: string, skip: (path: string) => boolean = () => false) {
  cpSync(from, to, { recursive: true, force: false, errorOnExist: true, filter: path => {
    if (skip(path)) return false
    const stat = lstatSync(path)
    if (!stat.isFile() && !stat.isDirectory()) throw new Error(`일반 제작 파일이나 폴더가 아닙니다: ${path}`)
    return true
  } })
}

function changeBasis(game: string, char: string, action: (view: View, info: RegistrationInfo) => MakerActionResult): MakerActionResult {
  try {
    if (typeof char !== 'string' || !ASSET_NAME.test(char)) throw new Error('제작 이름을 확인하세요.')
    const maker = relative(game, join(makeDir(game), char))
    const dir = relative(game, registeredDirectoryForWrite(game, char))
    return withRegistrationLock(game, maker, dir, () => {
      recoverCharacterEdit(game, maker, char)
      const latest = currentView(game, char)
      const info = inspect(game, latest)
      if (!info?.reason) throw new Error('등록을 막는 기준 그림 변경이 있는지 제작 화면에서 다시 확인하세요.')
      return action(latest, info)
    })
  } catch (error) {
    return { ok: false, problems: [{ field: 'character', message: error instanceof Error ? error.message : String(error) }] }
  }
}

export function restoreCharacterBasis(game: string, char: string, checkpoint?: CharacterEditCheckpoint): MakerActionResult {
  return changeBasis(game, char, (view, info) => {
    const candidate = matchingAttempt(game, view, info)
    if (!candidate.archive) throw new Error(candidate.problem)
    const { stage, final, step, source } = info
    const statusBytes = registrationBytes(game, view.dir + '/status.json')
    const status = parseStatus(statusBytes && JSON.parse(statusBytes.toString('utf8')))
    if (!status.ok || !statusBytes) throw new Error('제작 상태 기록을 읽을 수 없습니다.')
    const work = prepareCharacterEdit(game, char)
    const archive = registrationPath(game, candidate.archive).path
    const restored = work + '/staged/' + step
    copyFiles(archive, registrationPath(game, restored).path, path =>
      dirname(path) === archive && basename(path).startsWith('_attempt-'))
    const different = archivedOutputProblem(game, view, info, restored)
    if (different) throw new Error(different)

    const folder = registrationPath(game, stage).path
    const names = new Set(readdirSync(folder))
    let attempt = final.attempt
    while (names.has(`_attempt-${attempt}`)) attempt++
    const checks = parseChecks(registrationJson(game, restored + '/checks.json'))
    const record = status.value.steps[step]
    const outputs = record.outputs.filter(output => output.file.startsWith(step + '/') &&
      registrationPath(game, restored + '/' + output.file.slice(step.length + 1)).stat?.isFile())
    if (!outputs.some(output => output.file === step + '/' + source)) {
      outputs.unshift({ file: step + '/' + source, label: '기준 그림' })
    }
    const stamp = new Date().toISOString()
    status.value.updatedAt = stamp
    status.value.steps[step] = { ...record, attempt: attempt + 1, state: 'done', endedAt: stamp,
      outputs, checks, message: null, inputs: candidate.inputs }
    writeJsonAtomic(registrationPath(game, work + '/status.next').path, status.value)
    if (record.inputs) writeJsonAtomic(registrationPath(game, work + '/archive-inputs.json').path, { version: 1, inputs: record.inputs })

    const expectedOutputs = Object.fromEntries(registeredStepFiles(info)
      .map(([, file]) => [file.source.slice(step.length + 1), file.sha256]))
    publishCharacterRestore(game, view.dir, work,
      { step, archive: `_attempt-${attempt}`, beforeStatus: sha256(statusBytes), inputs: candidate.inputs, outputs: expectedOutputs }, checkpoint)
    return { ok: true, notice: '등록할 때 그림을 제작 결과로 되살렸습니다. 방금 그림은 이전 시도에 보관했습니다.' }
  })
}

/**
 * 새 이름으로 복사: the revised character under a new name, with its shown name. `_copy.json` records the source and the
 * 기준 그림 it took (the source then leaves 할 일) and, with moveRole, the source's role and registered folder: the role moves at
 * the copy's first registration only from that folder.
 */
export function copyCharacterForRegistration(game: string, char: string, name: string, checkpoint?: CharacterEditCheckpoint,
  options: { moveRole?: boolean } = {}): MakerActionResult {
  return changeBasis(game, char, (view, info) => {
    if (typeof name !== 'string' || !ASSET_NAME.test(name)) throw new Error('새 이름은 영문 소문자로 시작하고 영문 소문자, 숫자, 밑줄을 써서 2~32자로 입력하세요.')
    if (name === char) throw new Error('제작이나 게임에서 이미 쓰는 이름입니다. 다른 이름을 입력하세요.')
    const maker = relative(game, join(makeDir(game), name))
    const dir = relative(game, registeredDirectoryForWrite(game, name))
    return withRegistrationLock(game, maker, dir, () => {
      recoverCharacterEdit(game, maker, name)
      if (pendingRegistration(game, maker, dir)) throw new Error('이 이름의 중단된 등록을 복구한 뒤 시도하세요.')
      const destination = registrationPath(game, maker)
      if (destination.stat || registrationPath(game, dir).stat) throw new Error('제작이나 게임에서 이미 쓰는 이름입니다. 다른 이름을 입력하세요.')
      const source = registrationPath(game, view.dir).path
      const work = prepareCharacterEdit(game, name)
      writeJsonAtomic(registrationPath(game, work + '/journal').path, { version: 1, kind: 'copy' })
      const copied = registrationPath(game, work + '/staged').path
      const skip = new Set(['_display.json', '_copy.json', 'registered.json', 'registered-v2.json', REGISTRATION_MARKER])
      let topLevel = 0
      copyFiles(source, copied, path => {
        if (dirname(path) !== source) return false
        if (skip.has(basename(path))) return true
        if (checkpoint && ++topLevel === 2) checkpoint('during-copy')
        return false
      })
      renameCharacterCopy(copied, char, name, source, destination.path, view.dir, maker)
      const shown = readMakeDisplayName(game, char)
      if (shown) writeJsonAtomic(join(copied, '_display.json'), { name: shown })
      const role = options.moveRole ? readAssetInfo(registrationPath(game, info.dir).path).role : undefined
      writeJsonAtomic(join(copied, '_copy.json'), { version: 1, from: char, basis: info.next, ...(role ? { role, fromDir: info.dir } : {}) })
      if (registrationPath(game, maker).stat || registrationPath(game, dir).stat) throw new Error('새 이름의 경로가 이미 사용 중입니다.')
      renameSync(copied, destination.path)
      rmSync(registrationPath(game, work).path, { recursive: true })
      return { ok: true }
    })
  })
}

function renameCharacterCopy(copied: string, char: string, name: string, source: string, destination: string, originalMaker: string, maker: string) {
  const editor = `${char}.aseprite`
  const replacePath = (path: string) => path.replaceAll(`${source}/`, `${destination}/`)
    .replaceAll(`${originalMaker}/`, `${maker}/`).replaceAll(`06-parts/${editor}`, `06-parts/${name}.aseprite`)
  const exists = (path: string) => lstatSync(join(copied, path), { throwIfNoEntry: false })
  const read = (path: string): unknown => JSON.parse(readFileSync(join(copied, path), 'utf8'))
  const rewrite = (path: string, extra: Record<string, unknown> = {}) => {
    const raw = read(path)
    if (!isRecord(raw) || raw.char !== char) throw new Error(`제작 기록의 이름을 확인하세요. ${path}`)
    writeJsonAtomic(join(copied, path), { ...raw, char: name, ...extra })
    return sha256(readFileSync(join(copied, path)))
  }
  const skeleton = 'skeleton.json'
  const skeletonBefore = exists(skeleton) ? sha256(readFileSync(join(copied, skeleton))) : undefined
  const skeletonAfter = skeletonBefore ? rewrite(skeleton) : undefined
  const remapInputs = (inputs: Record<string, string>) => Object.fromEntries(Object.entries(inputs)
    .map(([path, hash]) => [replacePath(path), path === skeleton && skeletonAfter && hash === skeletonBefore ? skeletonAfter : hash]))

  for (const step of ['04-touch', '06-parts'] as const) {
    if (!exists(step)?.isDirectory()) continue
    const archives = readdirSync(join(copied, step), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && characterAttempt.test(entry.name)).map(entry => step + '/' + entry.name)
    for (const folder of [step, ...archives]) {
      if (step === '06-parts') {
        if (exists(folder + '/' + editor)?.isFile()) renameSync(join(copied, folder, editor), join(copied, folder, `${name}.aseprite`))
        const path = folder + '/rig.json'
        if (exists(path)?.isFile()) {
          let rig: unknown
          try { rig = read(path) }
          catch (error) { if (folder === step || !(error instanceof SyntaxError)) throw error }
          if (isRecord(rig)) writeJsonAtomic(join(copied, path), { ...rig, char: name })
          else if (folder === step) throw new Error(`제작 기록을 읽을 수 없습니다. ${path}`)
        }
      }
      const meta = folder + '/' + characterArchiveInputs
      if (!exists(meta)?.isFile()) continue
      const raw = read(meta)
      const inputs = isRecord(raw) && raw.version === 1 ? parseCharacterInputs(raw.inputs) : undefined
      if (inputs) writeJsonAtomic(join(copied, meta), { version: 1, inputs: remapInputs(inputs) })
    }
  }
  const specSha256 = rewrite('spec.json')
  const manifestSha256 = rewrite('requests/manifest.json', { specSha256 })
  const status = parseStatus(read('status.json'))
  if (!status.ok) throw new Error('제작 상태 기록을 읽을 수 없습니다.')
  for (const step of Object.values(status.value.steps)) {
    for (const output of step.outputs) output.file = replacePath(output.file)
    if (step.inputs) step.inputs = remapInputs(step.inputs)
  }
  rewrite('status.json', { manifestSha256, steps: status.value.steps })
  if (exists('decisions.json')) rewrite('decisions.json')
  for (const entry of readdirSync(join(copied, 'requests'), { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    const path = join(copied, 'requests', entry.name)
    const text = readFileSync(path, 'utf8')
    const next = replacePath(text).replace(` · ${char}\n`, ` · ${name}\n`)
    if (next !== text) writeFileSync(path, next)
  }
}
