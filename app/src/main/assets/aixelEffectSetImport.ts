import { readdirSync } from 'node:fs'
import { AIXEL_SET_PHASES, type AixelImportApply, type AixelImportChoice, type AixelImportPlan, type AixelImportResult, type AixelSetPhases, type AixelSource, type InstalledAixelEffectSet } from '../../shared/aixelImport'
import { PLAY_ID } from '../../shared/playAssets'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { aixelEdition, aixelEffectName, aixelUuid, type AixelBundle } from './aixelBundle'
import { buildKindPlan, persistKind } from './aixelKindImport'
import { buildValueEffectPlan, persistValueEffect } from './aixelValueImport'
import { registrationJson, registrationPath } from './registrationOutput'
import { validHash } from './registrationState'
import type { RegistrationCheckpoint } from './registrationTransaction'

type SetBundle = Extract<AixelBundle, { kind: 'effect-set' }>
const root = 'assets/effect-sets'
const labels = { cast: '시전', travel: '날아가는 그림', hit: '맞음', end: '사라짐' }

interface InstalledSet extends InstalledAixelEffectSet {
  source: AixelSource
  bundleHash: string
  importedAt: string
}

function readSet(game: string, id: string): InstalledSet | null {
  const raw = registrationJson(game, root + '/' + id + '/set.json')
  if (!isRecord(raw) || raw.version !== 1 || raw.id !== id || typeof raw.name !== 'string' || !raw.name.trim() ||
      !validHash(raw.bundleHash) || typeof raw.importedAt !== 'string' || !isRecord(raw.phases) || !isRecord(raw.source)) return null
  const { libraryId, assetId, exportVersion, type } = raw.source
  if (type !== 'asset-tool' || typeof libraryId !== 'string' || !libraryId || !aixelUuid(assetId) ||
      id !== aixelEffectName(assetId) || !aixelEdition(exportVersion)) return null
  const phases: AixelSetPhases = { cast: null, travel: null, hit: null, end: null }
  for (const phase of AIXEL_SET_PHASES) {
    const value = raw.phases[phase]
    if (value === null) continue
    if (typeof value !== 'string' || !PLAY_ID.test(value)) return null
    phases[phase] = value
  }
  return { id, name: raw.name, phases, source: { type, libraryId, assetId, exportVersion },
    importedAt: raw.importedAt, bundleHash: raw.bundleHash }
}

export function readImportedEffectSets(game: string): InstalledSet[] {
  const folder = registrationPath(game, root)
  if (!folder.stat?.isDirectory()) return []
  return readdirSync(folder.path, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory() || !PLAY_ID.test(entry.name)) return []
    try {
      const set = readSet(game, entry.name)
      return set ? [set] : []
    } catch { return [] }
  })
}

function memberChoice(id: string, choice: AixelImportChoice): AixelImportChoice {
  if (choice.kind === 'file') return { ...choice, id: id + ':' + choice.id, path: id + '/' + choice.path,
    related: choice.related?.map(path => id + '/' + path) }
  if (choice.kind === 'effect-sheet') return { ...choice, id: id + ':' + choice.id,
    withBundleOnly: choice.withBundleOnly?.map(choiceId => id + ':' + choiceId) ?? null }
  return { ...choice, id: id + ':' + choice.id }
}

export function buildSetPlan(folder: string, game: string, bundle: SetBundle) {
  if (!registrationPath(game, 'project.godot').stat?.isFile()) throw new Error('Godot 게임 폴더를 지정하세요.')
  const { source } = bundle
  const gameAsset = aixelEffectName(source.assetId)
  const dir = root + '/' + gameAsset
  const previous = readSet(game, gameAsset)
  if (previous?.source.libraryId !== undefined && previous.source.libraryId !== source.libraryId) {
    throw new Error('다른 라이브러리에서 들인 같은 묶음 ID입니다.')
  }
  if (!previous && registrationPath(game, dir + '/set.json').stat) throw new Error('같은 ID의 스킬 그림 묶음이 이미 있습니다. ' + dir)
  const version = previous?.source.exportVersion ?? 0
  if (version > source.exportVersion) throw new Error(`더 새 판(${version})이 이미 들어 있습니다.`)
  if (version === source.exportVersion && previous?.bundleHash !== bundle.hash) throw new Error('같은 판의 묶음 내용이 달라요.')
  const members = [...bundle.members.entries()].map(([id, member]) => {
    const { effect, folder: childFolder } = member
    if (effect.mode === 'values') return { id, kind: 'values' as const, context: buildValueEffectPlan(childFolder, game, effect) }
    return { id, kind: 'sheet' as const, context: buildKindPlan(childFolder, game, effect) }
  })
  const summary = AIXEL_SET_PHASES.flatMap(phase => {
    const id = bundle.phases[phase]
    const member = id ? bundle.members.get(id) : undefined
    return member ? [labels[phase] + ' ' + member.effect.name] : []
  })
  const same = version === source.exportVersion && members.every(member => member.context.plan.status === 'same')
  const plan = {
    status: same ? 'same' : previous ? 'update' : 'first-install',
    why: null, source, name: bundle.name, kind: bundle.kind, bundle: folder, exportedAt: bundle.exportedAt,
    installed: previous ? { asset: gameAsset, dir, exportVersion: version, importedAt: previous.importedAt,
      displayName: previous.name, base: 'import' } : null,
    bundleSummary: { base: null, motions: [], colors: 0, detail: summary.join(' · ') },
    files: same ? [] : members.flatMap(({ id, context }) => context.plan.files.map(file => ({ ...file, path: id + '/' + file.path }))),
    motions: [], choices: same ? [] : members.flatMap(({ id, context }) => context.plan.choices.map(choice => memberChoice(id, choice))),
    gameKeeps: null, suggested: null
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, previous, members: members.map(member => member.context.plan.planHash), plan }))
  return { plan: { ...plan, planHash }, bundle, previous, dir, gameAsset, members, summary }
}

export function persistSet(game: string, context: ReturnType<typeof buildSetPlan>,
  answers: AixelImportApply['answers'], checkpoint?: (point: RegistrationCheckpoint) => void): AixelImportResult {
  const { dir, bundle, gameAsset, previous } = context
  const phases: AixelSetPhases = { cast: null, travel: null, hit: null, end: null }
  let installed = 0
  try {
    for (const member of context.members) {
      const { id, context: child } = member
      const childAnswers = Object.fromEntries(child.plan.choices.flatMap(choice => {
        const answer = answers[id + ':' + choice.id]
        return answer ? [[choice.id, answer]] : []
      }))
      for (const phase of AIXEL_SET_PHASES) if (bundle.phases[phase] === id) phases[phase] = child.gameAsset
      if (child.plan.status === 'same') continue
      const result = member.kind === 'values' ? persistValueEffect(game, member.context, childAnswers, checkpoint)
        : persistKind(game, member.context, childAnswers, checkpoint)
      if ('why' in result) throw new Error(result.why)
      installed++
    }
    writeJsonAtomic(registrationPath(game, dir + '/set.json').path, { version: 1, id: gameAsset, name: bundle.name,
      phases, source: bundle.source, bundleHash: bundle.hash, importedAt: new Date().toISOString() })
  } catch (error) {
    if (checkpoint || !installed) throw error
    const why = error instanceof Error ? error.message : String(error)
    return { status: 'failed', why: `이펙트 ${installed}개까지 설치했습니다. 다시 가져오면 이어서 설치합니다. ${why}`, unchanged: false }
  }
  return { status: previous ? 'updated' : 'installed', asset: gameAsset, dir, from: previous?.source.exportVersion ?? null,
    to: bundle.source.exportVersion, received: context.summary, kept: [] }
}
