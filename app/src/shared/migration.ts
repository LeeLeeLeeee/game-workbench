/** JSON records for the migration coordinator, the library, and the cleanup preview.
 * See docs/contracts/m7a-migrate.md for the writers, paths, and recovery rules.
 */
import type { AixelAssetKind as KindId } from './aixelImport'
import type { DirectionId as Direction } from './contracts/assets'

/** NFC paths relative to the root named by the enclosing field, with SHA-256 of the exact file bytes. */
export type MigrationFileHashes = Record<string, string>

export interface MigrationLibrary {
  root: string
  libraryId: string
}

export type MigrationSource =
  | { mode: 'game'; root: string; gameId: string }
  | { mode: 'original'; root: string; gameId: string; confirmedAt: string }
  | { mode: 'rehearsal'; root: string }

export type MigrationReference = {
  /** File containing the reference, relative to the source copy. */
  file: string
  kind: 'production' | 'animation' | 'scene' | 'room' | 'skill' | 'asset'
  /** Original path, ID or key, as stored in the referring file. */
  value: string
}

export type MigrationInputPurpose = 'registered' | 'last-edit' | 'patch' | 'rig' | 'reference'

/** One check the survey decided applies, at one place. Every planned pair needs a `same` result to pass. */
export interface MigrationPlannedCheck {
  check: MigrationCheck
  site: MigrationCheckSite
}

export interface MigrationBasis {
  /** Checks to run on the prepared asset before adoption. */
  checks: MigrationPlannedCheck[]
  inputs: { purpose: MigrationInputPurpose; paths: string[]; reason: string }[]
  /** Files used as evidence for selection, for example status.json or an acceptance record. */
  evidence: string[]
}

export type MigrationDestination =
  | { mode: 'registered'; registeredDir: string; makerDir: string | null }
  | { mode: 'draft'; makerDir: string }
  | { mode: 'rehearsal' }

export interface MigrationEntrySource {
  /** A folder or file, relative to the source copy. */
  originalPath: string
  kind: KindId
  name: string
  references: MigrationReference[]
  files: MigrationFileHashes
  /** Relevant individual paths that were absent when the sources were inspected. */
  absentPaths: string[]
  basis: MigrationBasis
  destination: MigrationDestination
}

export type MigrationCheck =
  | 'canvas' | 'cut-count' | 'cut-order' | 'pixels' | 'editable-layers'
  | 'motion-names' | 'durations' | 'loop' | 'cut-offsets' | 'pivot'
  | 'rig-parts' | 'rig-poses' | 'rig-anchor-edit' | 'rig-order-edit' | 'rig-restore'
  | 'directions' | 'item-poses' | 'item-points' | 'prop-anchor' | 'collision' | 'effect-center'
  | 'material-repeat' | 'variants' | 'tileset-layout' | 'terrain-links'
  | 'wall-height' | 'wall-sheets' | 'tile-seams'
  | 'production-state' | 'path-references' | 'game-replay' | 'room-replay' | 'skill-replay'

export interface MigrationCheckSite {
  /** Original source-copy file or folder used for this check. */
  originalPath: string
  motion?: string
  /** One-based position in the original sheet. */
  cut?: number
  cutId?: string
  direction?: Direction
}

type ComparisonValue = null | boolean | number | string | ComparisonValue[] | { [key: string]: ComparisonValue }

export type MigrationCheckResult = MigrationCheckSite & {
  check: MigrationCheck
} & (
  | { result: 'same' }
  | { result: 'different'; message: string; changedCells?: number; expected?: ComparisonValue; actual?: ComparisonValue }
  | { result: 'unavailable'; message: string }
)

export interface MigrationComparison {
  checkedAt: string
  /** The prepared heads and bundle files this comparison read. A comparison is reused only for these exact bytes. */
  prepared: { heads: MigrationPreparedHead[]; bundleFiles: MigrationFileHashes | null }
  results: MigrationCheckResult[]
}

export type MigrationStep = 'prepare' | 'compare' | 'adopt' | 'ownership'

/** An owner the survey found before this plan. Such an entry is never prepared again. */
export interface MigrationExistingOwner {
  by: 'aixel-managed' | 'aixel-draft' | 'registration-source'
  /** The copy-relative file that says so. */
  path: string
  libraryId: string
  assetId: string
}

export type MigrationDeferred = {
  state: 'deferred'
  step: MigrationStep
  reason: MigrationDeferReason
  message: string
  /** What the person does to clear it, in plain words, e.g. 「손질본 둘 중 하나를 골라 다시 조사하세요」. */
  fix: string
  /** What the person picks from: source-copy paths (`ambiguous-source`) or `<stageId> v<version>` / `<stageId> 작업본` (`prepared-changed`). */
  candidates?: string[]
}

export type MigrationStatus =
  | { state: 'pending' }
  | { state: 'running'; step: MigrationStep }
  | { state: 'complete'; completedAt: string }
  /** aixel already manages it (found by the survey). Counted apart from this plan's work. */
  | { state: 'managed'; owner: MigrationExistingOwner }
  | MigrationDeferred
  | { state: 'failed'; step: MigrationStep; message: string }

export type MigrationDeferReason =
  | 'missing-source' | 'unreadable-source' | 'ambiguous-source' | 'missing-profile'
  | 'unsupported-data' | 'comparison-differs' | 'source-changed'
  | 'prepared-changed' | 'target-conflict' | 'registration-differs' | 'replay-differs'

export type MigrationPreparedHead =
  | { state: 'draft'; stageId: string; draftHash: string }
  | { state: 'confirmed'; stageId: string; version: number }

/** The comparison bundle: built at the reserved export version, published later byte for byte. */
export interface MigrationBundle {
  /** Library-relative folder, `assets/<assetId>/migration/bundle`. */
  dir: string
  exportVersion: number
  /** Bundle files, export.json included → SHA-256. Publication copies exactly these bytes. */
  files: MigrationFileHashes
}

export const migrationHandEditNote = '게임은 등록 PNG를 씁니다. aixel 1번째 묶음에는 고른 손질본이 들어 있습니다. 다음 묶음을 가져올 때 게임에 반영할 수 있습니다.'

export function isMigrationAseprite(path: string | undefined): boolean {
  return path !== undefined && /\.ase(?:prite)?$/i.test(path)
}

export interface MigrationPrepared {
  preparedAt: string
  heads: MigrationPreparedHead[]
  /** Registered entries only. */
  bundle: MigrationBundle | null
  /** The selected hand edit and the checks it replaces in the survey basis. */
  lastEdit?: string
  basis?: MigrationBasis
}

/**
 * The library asset's `meta.json` field `migration`, from the first write of `prepare` until `release`. Only the aixel
 * migration entry points write it. While it is there aixel refuses to export the asset. While `state` is not
 * `deferred` aixel also refuses edits, runs and confirms of it. The screens and CLI say why in words.
 */
export interface MigrationHold {
  planId: string
  entryId: string
  /** Absolute path of the source copy, for the reason shown in aixel. */
  sourceRoot: string
  state: 'preparing' | 'prepared' | 'deferred'
  heldAt: string
  /** Reserved at the first prepare by raising `lastExportVersion`. The comparison bundle and its publication use it. */
  exportVersion: number
}

export type MigrationRegistration =
  /** Durable before the journal exists. No journal for this transaction means the installation never started. */
  | { state: 'pending'; transactionId: string }
  /** The registration transaction committed. Game, room and skill replay are not judged yet. */
  | { state: 'installed'; transactionId: string; installedAt: string; registeredDir: string; files: MigrationFileHashes }
  | {
      state: 'adopted'
      transactionId: string
      adoptedAt: string
      registeredDir: string
      exportVersion: number
      /** Baseline registered files relative to registeredDir. */
      files: MigrationFileHashes
      verification: MigrationComparison
    }
  /** Replay differed after commit. A second transaction puts back what the first one wrote. */
  | { state: 'reverting'; transactionId: string; revertTransactionId: string; verification: MigrationComparison }

/** `art/make/<name>/aixel-draft.json`: the maker folder of an unregistered draft that is now edited in aixel. */
export const MIGRATION_DRAFT_MARKER = 'aixel-draft.json'

export interface MigrationDraftOwnership {
  version: 1
  managedBy: 'aixel'
  state: 'draft'
  planId: string
  entryId: string
  libraryId: string
  assetId: string
  name: string
  migratedAt: string
}

export interface MigrationEntry {
  entryId: string
  source: MigrationEntrySource
  status: MigrationStatus
  /** Reserve this ID in the plan before the first write to the library. */
  assetId: string | null
  prepared: MigrationPrepared | null
  comparison: MigrationComparison | null
  /** Registered entries only. The transaction ID is durable before starting installation. */
  registration: MigrationRegistration | null
  /** Copy-relative final marker paths. Rehearsal entries have no ownership record. */
  ownership: { paths: string[]; writtenAt: string } | null
  /** The bundle is in `exports/<assetId>` (ownership step, registered entries). */
  published: { exportVersion: number; publishedAt: string } | null
  abandonedAt?: string
  /** The pick 「다시 조사」 made (손질본, 판), used when the entry is prepared again. */
  recheck?: MigrationRecheck
  /**
   * Review b1 (W99 g1): 「다시 조사」 queued this entry from 보류 for 「옮기기」. While it waits, its pick can be changed and
   * the entry dropped as from 보류; cleared when 「옮기기」 takes it.
   */
  queuedFrom?: Extract<MigrationStatus, { state: 'deferred' }>
}

export interface MigrationPlan {
  version: 1
  planId: string
  createdAt: string
  source: MigrationSource
  library: MigrationLibrary
  withoutStyle?: true
  entries: MigrationEntry[]
  retained: {
    originalPath: string
    kind: 'code-effect' | 'map' | 'skill' | 'archive'
    references: MigrationReference[]
    reason: string
  }[]
}

export interface MigrationCounts {
  /** Entries this plan migrates, waiting and running ones included. `managed` entries are not in it. */
  total: number
  complete: number
  deferred: number
  failed: number
  managed: number
}

/** The person's pick for a deferred entry. */
export interface MigrationRecheck {
  entryId: string
  /** One of the deferral's `candidates`, for the last hand edit. */
  lastEdit?: string
  /** The prepared heads to compare next, after the person edited the prepared asset. */
  prepared?: MigrationPreparedHead[]
}

export type MigrationAction = { planId: string } & (
  | { action: 'execute' | 'resume' | 'retry-failed' }
  | { action: 'recheck'; entries: MigrationRecheck[] }
)

// ── aixel entry points: `aixel migration <command> <library> --request <file.json>`, a MigrationCommandResult on stdout ──

export interface MigrationSurveyRequest {
  source: MigrationSource
  library: MigrationLibrary
  /** Asset IDs reserved by unfinished entries of other plans of this copy. Such entries come back `target-conflict`. */
  reservedElsewhere: string[]
}

export interface MigrationSurveyResult {
  entries: { source: MigrationEntrySource; status: { state: 'pending' } | Extract<MigrationStatus, { state: 'managed' }> | MigrationDeferred }[]
  retained: MigrationPlan['retained']
}

export interface MigrationEntryRequest {
  library: MigrationLibrary
  sourceRoot: string
  planId: string
  entryId: string
  /** The ID reserved in the plan. */
  assetId: string
  source: MigrationEntrySource
}

export type MigrationPrepareRequest = MigrationEntryRequest & {
  /** The approved game ID, absent for rehearsals. */
  gameId?: string
  /** The person's picks on recheck. Absent on the first prepare. */
  recheck?: MigrationRecheck
}

export type MigrationCompareRequest = MigrationEntryRequest & { prepared: MigrationPrepared }

/** Moves the comparison bundle to `exports/<assetId>` byte for byte. Repeating it after success returns the same result. */
export type MigrationPublishRequest = MigrationEntryRequest & { bundle: MigrationBundle }

export type MigrationReleaseRequest = MigrationEntryRequest & {
  /** complete: remove the hold. deferred: allow edits and keep export refused. abandoned: remove the hold and keep the asset. */
  outcome: 'complete' | 'deferred' | 'abandoned'
}

export type MigrationCommandResult<T> =
  | { ok: true; value: T }
  | { ok: false; deferred: MigrationDeferred }
  | { ok: false; failed: string }

export type MigrationCopy = { source: MigrationSource; library: MigrationLibrary; withoutStyle?: true }

export interface MigrationPlanView {
  plan: MigrationPlan
  counts: MigrationCounts
  busy: boolean
}

export type MigrationBatchCommand =
  | { action: 'survey'; copies: MigrationCopy[] }
  | { action: 'execute' | 'resume' | 'retry-failed'; plans: { root: string; planId: string }[] }
  | { action: 'recheck'; root: string; planId: string; entries: MigrationRecheck[] }
  | { action: 'abandon'; root: string; planId: string; entryId: string }

export type MigrationMakerLock = import('./aixelImport').AixelManagedLock | MigrationDraftOwnership | { state: 'migrating' }

export type MigrationApprovedCopy = { source: MigrationSource; library: MigrationLibrary | null; backupConfirmed?: true }
export interface MigrationScreenData {
  copies: MigrationApprovedCopy[]
  plans: MigrationPlanView[]
}
export type MigrationBatchResult = { root: string; why: string | null }[]
