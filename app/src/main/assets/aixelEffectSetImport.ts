import { AIXEL_SET_PHASES, aixelBundleLabel, type AixelImportApply, type AixelImportChoice, type AixelImportPlan, type AixelSetPhases, type AixelSource } from '../../shared/aixelImport'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { aixelEffectName, type AixelBundle } from './aixelBundle'
import type { AixelInstallResult } from './aixelFiles'
import { effectSetRoot, readSet } from './aixelEffectSetStore'
import { buildKindPlan, persistKind } from './aixelKindImport'
import { buildValueEffectPlan, persistValueEffect } from './aixelValueImport'
import { registrationBytes, registrationPath } from './registrationOutput'
import type { RegistrationCheckpoint } from './registrationTransaction'

type SetBundle = Extract<AixelBundle, { kind: 'effect-set' }>
const labels = { cast: '시전', travel: '날아가는 그림', hit: '맞음', end: '사라짐' }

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
  const dir = effectSetRoot + '/' + gameAsset
  const setPath = dir + '/set.json'
  const setBytes = registrationBytes(game, setPath)
  const previous = readSet(game, gameAsset, setBytes)
  const setCheck = { path: setPath, hash: setBytes === null ? null : sha256(setBytes) }
  if (previous?.source.libraryId !== undefined && previous.source.libraryId !== source.libraryId) {
    throw new Error('다른 라이브러리에서 들인 같은 묶음 ID입니다.')
  }
  if (!previous && setBytes !== null) throw new Error('같은 ID의 스킬 그림 묶음이 이미 있습니다. ' + dir)
  const version = previous?.source.exportVersion ?? 0
  if (version > source.exportVersion) throw new Error(`게임에 ${aixelBundleLabel(version)}이 이미 들어 있습니다.`)
  if (version === source.exportVersion && previous?.bundleHash !== bundle.hash) throw new Error('같은 묶음에 다른 내용이 들어 있습니다.')
  const members = [...bundle.members.entries()].map(([id, member]) => {
    const { effect, folder: childFolder } = member
    if (effect.mode !== 'sheet') return { id, kind: 'values' as const, context: buildValueEffectPlan(childFolder, game, effect) }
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
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, setCheck, members: members.map(member => member.context.plan.planHash), plan }))
  return { plan: { ...plan, planHash }, bundle, previous, dir, gameAsset, members, summary, setCheck }
}

export function persistSet(game: string, context: ReturnType<typeof buildSetPlan>,
  answers: AixelImportApply['answers'], checkpoint?: (point: RegistrationCheckpoint) => void): AixelInstallResult {
  const { dir, bundle, gameAsset, previous } = context
  const phases: AixelSetPhases = { cast: null, travel: null, hit: null, end: null }
  const installedEffects: string[] = []
  let picturesChanged = false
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
      picturesChanged ||= result.picturesChanged === true
      if ('why' in result) throw new Error(result.why)
      if (result.status === 'installed' || result.status === 'updated') installedEffects.push(id)
    }
    writeJsonAtomic(registrationPath(game, dir + '/set.json').path, { version: 1, id: gameAsset, name: bundle.name,
      phases, source: bundle.source, bundleHash: bundle.hash, importedAt: new Date().toISOString() })
  } catch (error) {
    if (checkpoint || !installedEffects.length) throw error
    const why = error instanceof Error ? error.message : String(error)
    return { status: 'failed', why: `이펙트 ${installedEffects.length}개까지 설치했습니다. 다시 가져오면 이어서 설치합니다. ${why}`, unchanged: false, picturesChanged }
  }
  return { status: previous ? 'updated' : 'installed', asset: gameAsset, dir, from: previous?.source.exportVersion ?? null,
    to: bundle.source.exportVersion, received: context.summary, kept: [], installedEffects, picturesChanged }
}
