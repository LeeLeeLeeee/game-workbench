import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { MIGRATION_DRAFT_MARKER, type MigrationBundle, type MigrationCheckResult, type MigrationCommandResult,
  type MigrationComparison, type MigrationCopy, type MigrationDeferred, type MigrationDraftOwnership, type MigrationEntry,
  type MigrationEntryRequest, type MigrationPlan, type MigrationPlannedCheck, type MigrationPlanView, type MigrationPrepared, type MigrationPrepareRequest,
  type MigrationRecheck, type MigrationStep, type MigrationSurveyResult } from '../../shared/migration'
import { aixelAssetName, aixelEffectName, aixelMaker } from '../assets/aixelIdentity'
import { REGISTRATION_MARKER, registrationHash, registrationJson } from '../assets/registrationOutput'
import { RegistrationConflict, reverseMigrationRegistration, withRegistrationLock, type RegistrationCheckpoint } from '../assets/registrationTransaction'
import { isRecord, readSettings } from '../workbench'
import { toolEnv } from '../agents/executable'
import { readLibraryInfo } from './library'
import { writeProfile } from './profile'
import { requireStyleVersion, withStyleLock } from './styles'
import { migrationReplaySites } from './migrationReplay'
import { activeMigration, migrationPlans, saveMigrationPlan, withMigrationLock, writeMigrationMarker } from './migrationFiles'
import { adoptMigration, installedMigration, migrationBundle, recoverMigrationRegistration, sourceChange, targetConflict } from './migrationRegistration'

type Command = 'survey' | 'prepare' | 'compare' | 'publish' | 'release'
export type MigrationCli = <T>(command: Command, library: string, request: object) => Promise<MigrationCommandResult<T>>
export type MigrationReplay = (plan: MigrationPlan, entry: MigrationEntry, checks: MigrationPlannedCheck[]) => Promise<MigrationCheckResult[]>
/** Review b1 (W99 g1): an entry 「다시 조사」 queued for 「옮기기」, which can still be picked again or dropped. */
const queued = (entry: MigrationEntry): boolean => entry.status.state === 'pending' && entry.queuedFrom !== undefined
/** Puts a queued entry back to the 보류 it came from, before it is checked again or dropped. */
function unqueue(entry: MigrationEntry): void {
  const from = entry.status.state === 'pending' ? entry.queuedFrom : undefined
  if (!from) return
  entry.status = from
  delete entry.queuedFrom
}

type Entry = MigrationEntry & { releasePending?: 'deferred' | 'abandoned'; abandonedAt?: string; replayVerification?: MigrationComparison }
type Options = { cli?: MigrationCli; replay: MigrationReplay; checkpoint?: (where: 'compared' | RegistrationCheckpoint) => void }

const exec = promisify(execFile)
export const migrationCli = (program = process.env.AIXEL_CLI || 'aixel'): MigrationCli => async <T>(command: Command, library: string, request: object): Promise<MigrationCommandResult<T>> => {
  const dir = await mkdtemp(join(tmpdir(), 'aixel-migration-'))
  try {
    const file = join(dir, 'request.json')
    await writeFile(file, JSON.stringify(request), { mode: 0o600 })
    const args = ['migration', command, library, '--request', file]
    if (process.env.AIXEL_MIGRATION_PYTHON) args.push('--python', process.env.AIXEL_MIGRATION_PYTHON)
    if (process.env.AIXEL_MIGRATION_RESOURCES) args.push('--resources', process.env.AIXEL_MIGRATION_RESOURCES)
    const { stdout } = await exec(program, args, { maxBuffer: 32 * 1024 * 1024, env: await toolEnv() }).catch(error => {
      if (isRecord(error) && typeof error.stdout === 'string' && error.stdout.trim()) {
        let response: unknown
        try { response = JSON.parse(error.stdout) } catch { throw error }
        if (isRecord(response) && response.ok === false && typeof response.failed === 'string') throw new Error(response.failed)
      }
      throw error
    })
    const result: unknown = JSON.parse(stdout)
    if (!isRecord(result) || !(result.ok === true && 'value' in result ||
      result.ok === false && (typeof result.failed === 'string' || isRecord(result.deferred)))) {
      throw new Error('aixel 이전 명령의 응답을 읽을 수 없습니다.')
    }
    return result as MigrationCommandResult<T>
  } finally { await rm(dir, { recursive: true, force: true }) }
}

const now = () => new Date().toISOString()
const why = (error: unknown) => error instanceof Error ? error.message : String(error)
/** Materials and the entries another entry links to (an item's holder, a tileset's material) run first: aixel waits for them. */
const linkOrder = (entries: MigrationEntry[]) => {
  const linked = new Set(entries.flatMap(entry => entry.source.references.filter(ref => ref.kind === 'asset').map(ref => ref.value)))
  return (entry: MigrationEntry) => entry.source.kind === 'material' || linked.has(entry.source.name) ? 0 : 1
}
const canPickSource = (status: MigrationDeferred) => status.reason === 'ambiguous-source' || status.reason === 'comparison-differs'
const replayChecks = new Set(['game-replay', 'room-replay', 'skill-replay'])
const sameSite = (check: MigrationPlannedCheck, row: MigrationCheckResult) => check.check === row.check &&
  (['originalPath', 'motion', 'cut', 'cutId', 'direction'] as const).every(key => check.site[key] === row[key])

class Deferred extends Error {
  constructor(readonly status: MigrationDeferred) { super(status.message) }
}

function defer(step: MigrationStep, reason: MigrationDeferred['reason'], message: string, fix: string): never {
  throw new Deferred({ state: 'deferred', step, reason, message, fix })
}

function requireMatches(checks: MigrationPlannedCheck[], results: MigrationCheckResult[]) {
  return results.find(result => result.result !== 'same') ??
    checks.find(check => !results.some(result => result.result === 'same' && sameSite(check, result)))
}

export function migrationView(plan: MigrationPlan, busy: boolean): MigrationPlanView {
  const n = (state: MigrationEntry['status']['state']) => plan.entries.filter(entry => entry.status.state === state).length
  return { plan, busy, counts: { total: plan.entries.length - n('managed'), complete: n('complete'), deferred: n('deferred'), failed: n('failed'), managed: n('managed') } }
}

export function createMigration({ cli = migrationCli(), replay, checkpoint }: Options) {
  const checkLibrary = (library: MigrationPlan['library']) => {
    const result = readLibraryInfo(library.root)
    if ('why' in result) throw new Error(result.why)
    if (result.libraryId !== library.libraryId) throw new Error('선택한 aixel 라이브러리의 ID가 바뀌었습니다.')
  }
  const ensureProfile = async ({ source, library, withoutStyle }: MigrationCopy) => {
    if (source.mode === 'rehearsal') return
    checkLibrary(library)
    await withStyleLock(library.root, () => {
      checkLibrary(library)
      const settings = readSettings(source.root)
      const isCopy = source.mode === 'game'
      if (isCopy && withoutStyle === true) settings.aixelStyle = null
      if (settings.aixelStyle) requireStyleVersion(library.root, settings.aixelStyle, isCopy)
      const result = writeProfile(source.root, source.gameId, library.root, undefined, settings)
      if (result.status === 'failed') throw new Error(`이전할 게임 프로필을 쓰지 못했습니다. ${result.why}`)
    })
  }
  async function call<T>(command: Command, library: MigrationPlan['library'], request: object): Promise<T> {
    checkLibrary(library)
    const result = await cli<T>(command, library.root, request)
    if (result.ok) return result.value
    if ('deferred' in result) throw new Deferred(result.deferred)
    throw new Error(result.failed)
  }
  const otherPlan = (plans: MigrationPlan[], except?: string) => {
    const other = plans.find(plan => plan.planId !== except && plan.entries.some(activeMigration))
    if (other) throw new Error(`다른 계획 ${other.planId}이 이 사본을 옮기는 중입니다.`)
  }
  const surveyCopy = async (copy: MigrationCopy, others: MigrationPlan[]) => {
    await ensureProfile(copy)
    return call<MigrationSurveyResult>('survey', copy.library, {
      // Workbench owns the approval. aixel inventories originals and copies with the same game survey.
      source: copy.source.mode === 'original'
        ? { mode: 'game', root: copy.source.root, gameId: copy.source.gameId }
        : copy.source,
      library: copy.library,
      reservedElsewhere: others.flatMap(plan => plan.entries.flatMap((entry: Entry) =>
        entry.assetId && !entry.abandonedAt && !['complete', 'managed'].includes(entry.status.state) ? [entry.assetId] : []))
    })
  }
  const request = (plan: MigrationPlan, entry: MigrationEntry): MigrationEntryRequest => {
    if (!entry.assetId) throw new Error('이전할 에셋 ID가 없습니다.')
    return { library: plan.library, sourceRoot: plan.source.root, planId: plan.planId, entryId: entry.entryId,
      assetId: entry.assetId, source: entry.source }
  }
  const release = (plan: MigrationPlan, entry: Entry, outcome: 'complete' | 'deferred' | 'abandoned') =>
    call<null>('release', plan.library, { ...request(plan, entry), outcome })
  const ownHold = (plan: MigrationPlan, entry: Entry) => {
    if (!entry.assetId) return undefined
    const meta = registrationJson(plan.library.root, `assets/${entry.assetId}/meta.json`)
    if (isRecord(meta) && isRecord(meta.migration) && meta.migration.planId === plan.planId && meta.migration.entryId === entry.entryId) return meta.migration
    return undefined
  }
  const finishRelease = async (plan: MigrationPlan, entry: Entry) => {
    if (!entry.releasePending) return
    const outcome = entry.releasePending
    if (ownHold(plan, entry)) await release(plan, entry, outcome)
    delete entry.releasePending
    if (outcome === 'abandoned') entry.abandonedAt = now()
    saveMigrationPlan(plan)
  }
  const step = (plan: MigrationPlan, entry: Entry, next: MigrationStep) => {
    entry.status = { state: 'running', step: next }
    saveMigrationPlan(plan)
  }
  const changed = (plan: MigrationPlan, entry: Entry, at: MigrationStep, except?: string[]) => {
    const path = sourceChange(plan.source.root, entry, except)
    if (path) defer(at, 'source-changed', `조사한 뒤 원본이 바뀌었습니다. ${path}`, '바뀐 자료를 확인한 뒤 다시 조사하세요.')
  }
  function revert(plan: MigrationPlan, entry: Entry) {
    if (entry.registration?.state !== 'reverting') throw new Error('되돌릴 거래를 찾을 수 없습니다.')
    const { assetId, source, entryId } = entry
    if (source.destination.mode !== 'registered' || !assetId) throw new Error('되돌릴 등록 경로를 찾을 수 없습니다.')
    const record = entry.registration
    reverseMigrationRegistration(plan.source.root, { planId: plan.planId, entryId, makerDir: source.destination.makerDir },
      aixelMaker(assetId), source.kind === 'effect' ? aixelEffectName(assetId) : aixelAssetName(assetId),
      record.transactionId, record.revertTransactionId)
    entry.registration = null
    // Persist the deferral with the restored records in the same plan update.
    const detail = record.verification.results.find(result => result.result !== 'same')
    const message = detail?.message ?? '등록 파일의 실제 재생 확인을 통과하지 못했습니다.'
    entry.status = { state: 'deferred', step: 'adopt', reason: 'replay-differs', message, fix: '재생 경로와 자료를 고친 뒤 다시 조사하세요.' }
    entry.releasePending = 'deferred'
    entry.replayVerification = record.verification
    saveMigrationPlan(plan)
    throw new Deferred(entry.status)
  }

  async function adopt(plan: MigrationPlan, entry: Entry) {
    if (entry.registration?.state === 'reverting') revert(plan, entry)
    if (entry.registration?.state === 'adopted') return
    step(plan, entry, 'adopt')
    const dest = entry.source.destination
    if (dest.mode !== 'registered' || !entry.prepared?.bundle || !entry.comparison) throw new Error('비교한 등록 묶음이 없습니다.')
    let installed = entry.registration && recoverMigrationRegistration(plan, entry, entry.registration.transactionId)
    if (installed === 'restored') {
      entry.registration = null
      saveMigrationPlan(plan)
      return false
    }
    if (!installed) {
      if (!entry.registration) {
        entry.registration = { state: 'pending', transactionId: randomUUID() }
        saveMigrationPlan(plan)
      }
      installed = adoptMigration(plan, entry, entry.registration.transactionId, checkpoint)
    }
    const installedAt = entry.registration?.state === 'installed' ? entry.registration.installedAt : now()
    const transactionId = installed.record.transactionId
    entry.registration = { state: 'installed', transactionId, installedAt, registeredDir: dest.registeredDir, files: installed.files }
    saveMigrationPlan(plan)
    const checks = entry.source.basis.checks.filter(check => replayChecks.has(check.check))
    for (const check of migrationReplaySites(plan, entry)) {
      if (!checks.some(item => item.check === check.check && isDeepStrictEqual(item.site, check.site))) checks.push(check)
    }
    if (!checks.some(check => check.check === 'game-replay' && check.site.originalPath === dest.registeredDir)) checks.push({ check: 'game-replay', site: { originalPath: dest.registeredDir } })
    const results = await replay(plan, entry, checks)
    const verification = { checkedAt: now(), prepared: entry.comparison.prepared, results }
    installedMigration(plan, entry, transactionId)
    if (requireMatches(checks, results)) {
      entry.registration = { state: 'reverting', transactionId, revertTransactionId: randomUUID(), verification }
      saveMigrationPlan(plan)
      revert(plan, entry)
    }
    entry.registration = { state: 'adopted', transactionId, adoptedAt: now(), registeredDir: dest.registeredDir,
      exportVersion: entry.prepared.bundle.exportVersion, files: installed.files, verification }
    saveMigrationPlan(plan)
    return true
  }

  async function ownership(plan: MigrationPlan, entry: Entry) {
    step(plan, entry, 'ownership')
    const dest = entry.source.destination
    const root = plan.source.root
    const data = request(plan, entry)
    const registered = dest.mode === 'registered' ? entry.registration : null
    const marker = dest.mode === 'rehearsal' ? null : dest.makerDir
      ? `${dest.makerDir}/${dest.mode === 'draft' ? MIGRATION_DRAFT_MARKER : 'aixel-managed.json'}`
      : dest.mode === 'registered' ? `${dest.registeredDir}/${REGISTRATION_MARKER}` : null
    const writtenAt = entry.ownership?.writtenAt ?? now()
    const old = marker ? registrationJson(root, marker) : undefined
    const ownMarker = isRecord(old) && old.assetId === data.assetId && old.libraryId === plan.library.libraryId
    if (dest.mode === 'registered') {
      if (registered?.state !== 'adopted' || !entry.prepared?.bundle) throw new Error('아직 채택 확인을 마치지 않았습니다.')
      const bundle = entry.prepared.bundle
      const published = entry.published
      if (!published) {
        installedMigration(plan, entry, registered.transactionId)
        const returned = await call<MigrationBundle>('publish', plan.library, { ...data, bundle })
        if (!isDeepStrictEqual({ ...bundle, dir: `exports/${data.assetId}` }, returned)) throw targetConflict(bundle.dir)
        migrationBundle(plan, entry, bundle, true)
        entry.published = { exportVersion: returned.exportVersion, publishedAt: now() }
        saveMigrationPlan(plan)
      } else if (published.exportVersion !== bundle.exportVersion) throw targetConflict(bundle.dir)
    }
    const paths = marker ? [marker] : []
    const verify = () => {
      changed(plan, entry, 'ownership', [...(dest.mode === 'registered' ? [`${dest.registeredDir}/${REGISTRATION_MARKER}`] : []),
        ...(ownMarker || entry.ownership ? paths : [])])
      if (dest.mode === 'registered' && registered?.state === 'adopted' && entry.prepared?.bundle) {
        migrationBundle(plan, entry, entry.prepared.bundle, true)
        const installed = installedMigration(plan, { ...entry, ownership: { paths, writtenAt } }, registered.transactionId)
        if (!installed || !isDeepStrictEqual(installed.files, registered.files)) throw targetConflict(dest.registeredDir)
        return installed.record
      }
    }
    const mark = () => {
      const record = verify()
      if (marker && dest.mode === 'draft') {
        const value: MigrationDraftOwnership = { version: 1, managedBy: 'aixel', state: 'draft', planId: plan.planId,
          entryId: entry.entryId, libraryId: plan.library.libraryId, assetId: data.assetId, name: entry.source.name, migratedAt: writtenAt }
        writeMigrationMarker(root, marker, { ...value })
      } else if (marker && dest.mode === 'registered' && dest.makerDir && record && registered?.state === 'adopted') {
        const motions = isRecord(record.aixelMotions) ? Object.fromEntries(Object.entries(record.aixelMotions)
          .flatMap(([name, motion]) => isRecord(motion) && typeof motion.motionId === 'string' ? [[name, motion.motionId]] : [])) : {}
        writeMigrationMarker(root, marker, { version: 1, managedBy: 'aixel', libraryId: plan.library.libraryId,
          assetId: data.assetId, name: basename(dest.makerDir), registeredDir: dest.registeredDir, migratedAt: writtenAt,
          exportVersion: registered.exportVersion, motions, gameFiles: registered.files, bundleFiles: entry.prepared!.bundle!.files })
      }
    }
    const underLock = () => withRegistrationLock(root, dest.mode === 'rehearsal' ? undefined : dest.makerDir ?? undefined,
      dest.mode === 'registered' ? dest.registeredDir : undefined, mark)
    if (dest.mode !== 'rehearsal') underLock()
    if (!entry.ownership && paths.length) {
      entry.ownership = { paths, writtenAt }
      saveMigrationPlan(plan)
    }
    await release(plan, entry, 'complete')
    if (dest.mode !== 'rehearsal') underLock()
    else changed(plan, entry, 'ownership')
    entry.status = { state: 'complete', completedAt: now() }
    saveMigrationPlan(plan)
  }

  async function work(plan: MigrationPlan, entry: Entry): Promise<void> {
    if (!entry.assetId) {
      entry.assetId = randomUUID()
      saveMigrationPlan(plan)
    }
    const data = request(plan, entry)
    if (entry.registration?.state === 'reverting') revert(plan, entry)
    if (entry.registration?.state === 'pending' || entry.registration?.state === 'installed') {
      const existing = recoverMigrationRegistration(plan, entry, entry.registration.transactionId)
      if (existing === 'restored') {
        entry.registration = null
        saveMigrationPlan(plan)
      } else if (existing) await adopt(plan, entry)
    }
    if (entry.registration?.state === 'adopted' || entry.ownership) return ownership(plan, entry)
    if (!entry.prepared || entry.recheck) {
      step(plan, entry, 'prepare')
      changed(plan, entry, 'prepare')
      const prepareRequest: MigrationPrepareRequest = { ...data, recheck: entry.recheck,
        ...(plan.source.mode === 'rehearsal' ? {} : { gameId: plan.source.gameId }) }
      const prepared = await call<MigrationPrepared>('prepare', plan.library, prepareRequest)
      if (prepared.lastEdit && prepared.basis) entry.source = { ...entry.source, basis: prepared.basis }
      entry.prepared = prepared
      delete entry.recheck
      saveMigrationPlan(plan)
    }
    step(plan, entry, 'compare')
    changed(plan, entry, 'compare')
    const comparison = await call<MigrationComparison>('compare', plan.library, { ...request(plan, entry), prepared: entry.prepared })
    if (!isDeepStrictEqual(comparison.prepared, { heads: entry.prepared.heads, bundleFiles: entry.prepared.bundle?.files ?? null })) {
      defer('compare', 'prepared-changed', '준비한 판과 비교한 판이 다릅니다.', 'aixel의 준비본을 확인한 뒤 다시 조사하세요.')
    }
    entry.comparison = comparison
    saveMigrationPlan(plan)
    const difference = requireMatches(entry.source.basis.checks.filter(check => !replayChecks.has(check.check)), comparison.results)
    if (difference) defer('compare', 'comparison-differs', 'message' in difference ? difference.message : '준비본 비교에서 확인하지 못한 항목이 있습니다.',
      '비교 기록에서 어긋난 그림과 값을 확인한 뒤 다시 조사하세요.')
    checkpoint?.('compared')
    if (entry.source.destination.mode === 'registered' && await adopt(plan, entry) === false) return work(plan, entry)
    return ownership(plan, entry)
  }

  async function processEntry(plan: MigrationPlan, entry: Entry) {
    try { await work(plan, entry) }
    catch (error) {
      const at = entry.status.state === 'running' ? entry.status.step : 'prepare'
      if (error instanceof Deferred || error instanceof RegistrationConflict) {
        entry.status = error instanceof Deferred ? error.status : {
          state: 'deferred', step: at, reason: 'target-conflict', message: why(error),
          fix: '다른 파일을 덮어쓰지 않았습니다. 등록 폴더와 이전 기록을 확인한 뒤 다시 조사하세요.'
        }
        entry.releasePending = 'deferred'
        saveMigrationPlan(plan)
        await finishRelease(plan, entry)
      } else {
        entry.status = { state: 'failed', step: at, message: why(error) }
        saveMigrationPlan(plan)
      }
    }
  }
  return {
    survey: (copy: MigrationCopy) => withMigrationLock(copy.source.root, async () => {
      const source = { ...copy.source, root: await realpath(copy.source.root) }
      const others = migrationPlans(source.root)
      otherPlan(others)
      const survey = await surveyCopy({ ...copy, source }, others)
      const plan: MigrationPlan = { version: 1, ...copy, source, planId: randomUUID(), createdAt: now(), retained: survey.retained,
        entries: survey.entries.map(entry => ({ ...entry, entryId: randomUUID(), assetId: null, prepared: null, comparison: null,
          registration: null, ownership: null, published: null })) }
      saveMigrationPlan(plan)
      return plan
    }),
    run: (root: string, planId: string, action: 'execute' | 'resume' | 'retry-failed' | 'recheck' | 'abandon',
      selections: MigrationRecheck[] = [], abandon?: string) => withMigrationLock(root, async () => {
      const plans = migrationPlans(root)
      const plan = plans.find(item => item.planId === planId)
      if (!plan) throw new Error('사본에서 이 이전 계획을 찾을 수 없습니다.')
      otherPlan(plans, planId)
      checkLibrary(plan.library)
      const entries = plan.entries as Entry[]
      for (const entry of entries) await finishRelease(plan, entry)
      if (action === 'abandon') {
        const entry = entries.find(item => item.entryId === abandon && !item.abandonedAt && (item.status.state === 'deferred' || queued(item)))
        if (!entry || entry.registration || entry.published || entry.ownership) throw new Error('등록이나 관리 기록이 남아 있는 항목은 먼저 복구하세요.')
        unqueue(entry)
        entry.releasePending = 'abandoned'
        saveMigrationPlan(plan)
        await finishRelease(plan, entry)
        return plan
      }
      const order = linkOrder(entries)
      const ordered = [...entries].sort((a, b) => order(a) - order(b))
      if (action === 'recheck') {
        const survey = await surveyCopy(plan, plans.filter(item => item !== plan))
        for (const entry of ordered) {
          const selection = selections.find(item => item.entryId === entry.entryId)
          if (!selection || entry.abandonedAt) continue
          // Review b1: a queued entry is checked again as the 보류 it came from, with the new pick.
          unqueue(entry)
          if (entry.status.state !== 'deferred') continue
          const held = entry.status
          if (entry.registration || entry.ownership) {
            entry.status = { state: 'pending' }
            entry.queuedFrom = held
          } else {
            const fresh = survey.entries.find(item => item.source.originalPath === entry.source.originalPath)
            if (!fresh) {
              entry.status = { state: 'deferred', step: 'prepare', reason: 'missing-source', message: '사본에서 같은 경로를 찾지 못했습니다.',
                fix: '원본 경로를 확인한 뒤 다시 조사하세요.' }
              saveMigrationPlan(plan)
              continue
            }
            if (selection.lastEdit && (!canPickSource(entry.status) || !entry.status.candidates?.includes(selection.lastEdit))) {
              throw new Error('다시 조사할 손질본을 후보에서 고르세요.')
            }
            if (fresh.status.state === 'managed' && ownHold(plan, entry)) throw new Error('이전 중인 에셋에 새 관리 표식이 생겼습니다.')
            if (fresh.status.state === 'pending' || fresh.status.state === 'deferred' &&
                canPickSource(fresh.status) && selection.lastEdit) {
              if (entry.status.reason === 'target-conflict' && !ownHold(plan, entry)) entry.assetId = null
              entry.source = fresh.source
              entry.status = { state: 'pending' }
              entry.recheck = selection
              entry.queuedFrom = held
              entry.comparison = null
            } else entry.status = fresh.status
          }
          saveMigrationPlan(plan)
        }
        // s2-F12 (W99): 「다시 조사」 surveys and queues only; 「옮기기」 moves it, after the profile check below.
        return plan
      }
      await ensureProfile(plan)
      for (const entry of ordered) {
        if (action !== 'retry-failed' && entry.status.state === 'pending') delete entry.queuedFrom
        const { state } = entry.status
        if (action === 'retry-failed' ? state === 'failed' : state === 'pending' || state === 'running') await processEntry(plan, entry)
      }
      return plan
    })
  }
}
