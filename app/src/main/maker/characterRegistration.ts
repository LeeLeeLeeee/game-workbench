import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { parseChecks, parseStatus } from '../../shared/maker/files'
import type { MakerActionResult, MakerView } from '../../shared/types'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import {
  CHARACTER_RIG, characterBasisProblem, characterMotionNames, characterMotionSheets, changedPngPixels,
  outputContract, registrationBytes, registrationHash, registrationJson, registrationPath, rigPartNames
} from '../assets/registrationOutput'
import { registeredDirectory } from '../assets/registeredDirectory'
import { attemptCandidates, readRegistration, REGISTRATION_MARKER } from '../assets/registrationState'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { createMakeStore, makeDir } from './store'
import { getMake } from './usecases'

type View = Omit<MakerView, 'runCommands'>

function inspect(game: string, view: View) {
  const final = view.job.steps.at(-1)
  if (view.job.kind !== 'character' || !final || view.fileProblem || view.stale || view.job.broken) return
  const source = final.id === '04-touch' ? 'base.png' : final.id === '06-parts' ? 'recompose.png' : null
  if (!source) return
  const dir = relative(game, registeredDirectory(game, view.char))
  const state = readRegistration(game, view.dir, view.char, dir)
  if (state.state !== 'v2' || state.record.kind !== 'character') return
  const motions = characterMotionNames(registrationJson(game, dir + '/asset.json'), characterMotionSheets(game, dir))
  const stage = `${view.dir}/${final.id}`
  const installed = state.record.files['기준그림.png']?.sha256 ?? null
  const next = final.canConfirm || final.state === 'done' ? registrationHash(game, `${stage}/${source}`) : null
  const current = installed === null && next !== null ? registrationHash(game, dir + '/기준그림.png') : null
  const reason = next !== null && next !== (installed ?? current) ? characterBasisProblem(motions) : undefined
  return { dir, motions, stage, source, installed, final, reason }
}

function matchingAttempt(game: string, view: View, info: NonNullable<ReturnType<typeof inspect>>) {
  const { final, source, installed } = info
  return attemptCandidates(game, view.dir, final.id, source, installed, final.attempt)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0]
}

export function characterRegistrationReview(game: string, view: View): MakerView['characterRegistration'] {
  try {
    const info = inspect(game, view)
    if (!info) return
    const { dir, motions, final, reason } = info
    const basis = reason && { reason, canRestore: matchingAttempt(game, view, info) !== undefined }
    if (final.id !== '06-parts' || !final.canConfirm) return { motions, basis: basis || undefined }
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
    return { motions, basis: basis || undefined, partChanges }
  } catch {
    // Unreadable work files are reported by the step or registration preview.
    return undefined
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

function changeBasis(game: string, char: string, action: (view: View, info: NonNullable<ReturnType<typeof inspect>>) => MakerActionResult): MakerActionResult {
  try {
    const view = currentView(game, char)
    const dir = relative(game, registeredDirectory(game, char))
    return withRegistrationLock(game, view.dir, dir, () => {
      const latest = currentView(game, char)
      const info = inspect(game, latest)
      if (!info?.reason) throw new Error('등록을 막는 기준 그림 변경이 있는지 제작 화면에서 다시 확인하세요.')
      return action(latest, info)
    })
  } catch (error) {
    return { ok: false, problems: [{ field: 'character', message: error instanceof Error ? error.message : String(error) }] }
  }
}

export function restoreCharacterBasis(game: string, char: string): MakerActionResult {
  return changeBasis(game, char, (view, info) => {
    const candidate = matchingAttempt(game, view, info)
    if (!candidate) throw new Error('이전 시도에서 등록할 때 그림과 같은 파일을 찾지 못했습니다.')
    const { stage, final, source, installed } = info
    const folder = registrationPath(game, stage).path
    const archive = dirname(registrationPath(game, view.dir + '/' + candidate).path)
    const statusPath = registrationPath(game, view.dir + '/status.json').path
    const status = parseStatus(registrationJson(game, view.dir + '/status.json'))
    if (!status.ok) throw new Error('제작 상태 기록을 읽을 수 없습니다.')
    const temporary = mkdtempSync(join(dirname(folder), '.basis-'))
    const restored = join(temporary, final.id)
    const previous = join(temporary, 'previous')
    let movedOriginal = false
    try {
      copyFiles(archive, restored)
      for (const entry of readdirSync(folder).filter(name => name.startsWith('_attempt-'))) {
        copyFiles(join(folder, entry), join(restored, entry))
      }
      const names = new Set(readdirSync(restored))
      let attempt = final.attempt
      while (names.has(`_attempt-${attempt}`)) attempt++
      const archiveCurrent = join(restored, `_attempt-${attempt}`)
      mkdirSync(archiveCurrent)
      for (const entry of readdirSync(folder).filter(name => !name.startsWith('_attempt-'))) {
        copyFiles(join(folder, entry), join(archiveCurrent, entry))
      }
      const stagingPath = view.dir + '/' + basename(temporary)
      const restoredPath = stagingPath + '/' + final.id
      if (registrationHash(game, restoredPath + '/' + source) !== installed) {
        throw new Error('이전 시도의 그림이 바뀌었습니다. 제작 화면을 다시 열어 확인하세요.')
      }
      const checks = parseChecks(registrationJson(game, restoredPath + '/checks.json'))
      const record = status.value.steps[final.id]
      const outputs = record.outputs.filter(output => output.file.startsWith(final.id + '/') &&
        registrationPath(game, restoredPath + '/' + output.file.slice(final.id.length + 1)).stat?.isFile())
      if (!outputs.some(output => output.file === final.id + '/' + source)) {
        outputs.unshift({ file: final.id + '/' + source, label: '기준 그림' })
      }
      const { issues } = outputContract(game, stagingPath, view.char, 'character', { id: final.id, state: 'done', outputs })
      if (issues.length) throw new Error(`이전 시도의 제작 파일을 확인하세요. ${issues.join(' · ')}`)
      const stamp = new Date().toISOString()
      status.value.updatedAt = stamp
      status.value.steps[final.id] = { ...record, attempt: attempt + 1, state: 'done', endedAt: stamp,
        outputs, checks, message: null, inputs: undefined }
      renameSync(folder, previous)
      movedOriginal = true
      try {
        renameSync(restored, folder)
        writeJsonAtomic(statusPath, status.value)
        movedOriginal = false
      } catch (error) {
        if (lstatSync(folder, { throwIfNoEntry: false })) renameSync(folder, restored)
        renameSync(previous, folder)
        movedOriginal = false
        throw error
      }
      return { ok: true, notice: '등록할 때 그림을 제작 결과로 되살렸습니다. 방금 그림은 이전 시도에 보관했습니다.' }
    } finally {
      // If rollback itself fails, leave the original folder available in the temporary directory.
      if (!movedOriginal) rmSync(temporary, { recursive: true, force: true })
    }
  })
}

export function copyCharacterForRegistration(game: string, char: string, name: string): MakerActionResult {
  return changeBasis(game, char, view => {
    if (typeof name !== 'string' || !ASSET_NAME.test(name)) throw new Error('새 이름은 영문 소문자로 시작하고 영문 소문자, 숫자, 밑줄을 써서 2~32자로 입력하세요.')
    if (name === char) throw new Error('제작이나 게임에서 이미 쓰는 이름입니다. 다른 이름을 입력하세요.')
    const maker = relative(game, join(makeDir(game), name))
    const dir = relative(game, registeredDirectory(game, name))
    return withRegistrationLock(game, maker, dir, () => {
      const destination = registrationPath(game, maker)
      if (destination.stat || registrationPath(game, dir).stat) throw new Error('제작이나 게임에서 이미 쓰는 이름입니다. 다른 이름을 입력하세요.')
      const source = registrationPath(game, view.dir).path
      const temporary = mkdtempSync(join(dirname(destination.path), '.character-'))
      const copied = join(temporary, name)
      try {
        const skip = new Set(['_display.json', 'registered.json', 'registered-v2.json', REGISTRATION_MARKER])
        copyFiles(source, copied, path => dirname(path) === source && skip.has(basename(path)))
        const editor = `${char}.aseprite`
        const parts = join(copied, '06-parts')
        if (lstatSync(parts, { throwIfNoEntry: false })?.isDirectory()) {
          for (const folder of [parts, ...readdirSync(parts, { withFileTypes: true })
            .filter(entry => entry.isDirectory() && entry.name.startsWith('_attempt-')).map(entry => join(parts, entry.name))]) {
            if (lstatSync(join(folder, editor), { throwIfNoEntry: false })?.isFile()) renameSync(join(folder, editor), join(folder, `${name}.aseprite`))
          }
        }
        const replacePath = (path: string) => path.replaceAll(`${source}/`, `${destination.path}/`)
          .replaceAll(`${view.dir}/`, `${maker}/`).replaceAll(`06-parts/${editor}`, `06-parts/${name}.aseprite`)
        const rewrite = (path: string, extra: Record<string, unknown> = {}) => {
          const file = join(copied, path)
          const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
          if (!isRecord(raw) || raw.char !== char) throw new Error(`제작 기록의 이름을 확인하세요. ${path}`)
          writeJsonAtomic(file, { ...raw, char: name, ...extra })
          return sha256(readFileSync(file))
        }
        const specSha256 = rewrite('spec.json')
        const manifestSha256 = rewrite('requests/manifest.json', { specSha256 })
        const status = parseStatus(JSON.parse(readFileSync(join(copied, 'status.json'), 'utf8')))
        if (!status.ok) throw new Error('제작 상태 기록을 읽을 수 없습니다.')
        for (const step of Object.values(status.value.steps)) {
          for (const output of step.outputs) output.file = replacePath(output.file)
          if (step.inputs) step.inputs = Object.fromEntries(Object.entries(step.inputs).map(([path, hash]) => [replacePath(path), hash]))
        }
        rewrite('status.json', { manifestSha256, steps: status.value.steps })
        if (lstatSync(join(copied, 'decisions.json'), { throwIfNoEntry: false })) rewrite('decisions.json')
        for (const entry of readdirSync(join(copied, 'requests'), { withFileTypes: true })) {
          if (!entry.isFile() || !entry.name.endsWith('.md')) continue
          const path = join(copied, 'requests', entry.name)
          const text = readFileSync(path, 'utf8')
          const next = replacePath(text).replace(` · ${char}\n`, ` · ${name}\n`)
          if (next !== text) writeFileSync(path, next)
        }
        if (registrationPath(game, maker).stat || registrationPath(game, dir).stat) throw new Error('새 이름의 경로가 이미 사용 중입니다.')
        renameSync(copied, destination.path)
        return { ok: true }
      } finally {
        rmSync(temporary, { recursive: true, force: true })
      }
    })
  })
}
