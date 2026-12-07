import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type {
  AixelImportApply, AixelImportPlan, AixelImportResult, ApplyAixelImport, PlanAixelImport
} from '../../shared/aixelImport'
import { sha256 } from '../infra/jsonStore'
import { readAssetInfo } from '../assets/layout'
import { isRecord } from '../workbench'
import * as mergeCore from '../assets/aixelImport'
import { importAixelBundle } from '../assets/aixelImport'
import { setRegisteredAssetMetadata } from '../assets/transfer'
import { renameRegisteredAsset } from '../maker/management'
import { installedAixel, readBundles } from './library'

// The screen calls planAixelImport / applyAixelImport from M3-merge (import-contract.md). Until that branch is merged,
// those exports are missing here and the M0 command path stands in: first install, same version, and fast-forward
// without choices. The lookup goes through a plain object so the build never names an export that may be absent.
const core: Record<string, unknown> = { ...mergeCore }
const mergedPlan = core.planAixelImport as PlanAixelImport | undefined
const mergedApply = core.applyAixelImport as ApplyAixelImport | undefined

export const planImport: PlanAixelImport = (bundle, game) => mergedPlan ? mergedPlan(bundle, game) : fallbackPlan(bundle, game)

export const applyImport: ApplyAixelImport = (game, request) => mergedApply ? mergedApply(game, request) : fallbackApply(game, request)

/** Whether the merge core is linked (tests and the report say which path ran). */
export const mergeCoreLinked = (): boolean => mergedPlan !== undefined && mergedApply !== undefined

function fallbackPlan(bundle: string, game: string): AixelImportPlan {
  const library = join(bundle, '..', '..')
  const found = readBundles(library).find((entry) => entry.folder === bundle)
  if (!found) throw new Error(`aixel 묶음을 읽을 수 없습니다: ${bundle}`)
  const installed = installedAixel(game).find((entry) => entry.source.assetId === found.source.assetId)
  const from = installed?.source.exportVersion ?? null
  const to = found.source.exportVersion
  let status: AixelImportPlan['status'] = installed ? to > (from ?? 0) ? 'update' : to === from ? 'same' : 'blocked' : 'first-install'
  let why: string | null = status === 'blocked' ? `게임에 더 새 판(v${from})이 들어 있습니다.` : null
  if (installed && installed.source.libraryId !== found.source.libraryId) {
    status = 'blocked'
    why = '같은 에셋 ID를 다른 라이브러리에서 이미 들였습니다.'
  }
  let manifest = ''
  try { manifest = readFileSync(join(bundle, 'export.json'), 'utf8') } catch { /* hashed as empty */ }
  return {
    planHash: sha256(JSON.stringify([manifest, installed ?? null])), status, why, source: found.source, name: found.name, kind: found.kind,
    bundle, exportedAt: found.exportedAt,
    installed: installed ? { asset: installed.asset, dir: installed.dir, exportVersion: installed.source.exportVersion, importedAt: installed.importedAt, displayName: installed.displayName, base: installed.base } : null,
    bundleSummary: bundleSummary(bundle), files: [], motions: [], choices: [],
    gameKeeps: installed ? gameKeeps(game, installed.dir, installed.displayName) : null,
    suggested: installed ? null : { displayName: found.name, role: 'enemy', gameScale: 1 }
  }
}

function fallbackApply(game: string, request: AixelImportApply): AixelImportResult {
  const plan = fallbackPlan(request.bundle, game)
  if (plan.planHash !== request.planHash) return { status: 'stale', why: '가져오기를 본 뒤 게임이나 aixel 묶음이 바뀌었습니다. 다시 읽었습니다.' }
  if (plan.status === 'blocked') return { status: 'failed', why: plan.why ?? '가져올 수 없는 묶음입니다.', unchanged: true }
  if (plan.status === 'first-install' && !request.gameValues?.displayName.trim()) {
    return { status: 'needs-choices', missing: [], why: '이름을 적어야 가져올 수 있습니다.' }
  }
  try {
    const result = importAixelBundle(request.bundle, game)
    const asset = result.dir.split('/').at(-1) ?? result.dir
    const values = request.gameValues
    if (result.status === 'installed' && values) {
      const renamed = renameRegisteredAsset(game, asset, values.displayName)
      if (!renamed.ok) console.warn('가져온 에셋의 이름을 바꾸지 못했습니다.', renamed)
      const meta = setRegisteredAssetMetadata(game, asset, { gameScale: values.gameScale, ...(values.role ? { role: values.role } : {}) })
      if (!meta.ok) console.warn('가져온 에셋의 역할과 배율을 쓰지 못했습니다.', meta.message)
    }
    return {
      status: result.status, asset, dir: result.dir, from: result.status === 'updated' ? result.from : plan.installed?.exportVersion ?? null,
      to: plan.source.exportVersion, received: [`aixel v${plan.source.exportVersion}의 그림과 제작 정보`], kept: ['이름, 역할, 게임 배율']
    }
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : String(error), unchanged: true }
  }
}

function bundleSummary(bundle: string): AixelImportPlan['bundleSummary'] {
  let raw: unknown
  try { raw = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8')) } catch { raw = undefined }
  const motions = isRecord(raw) && isRecord(raw.motions) ? Object.entries(raw.motions).flatMap(([name, motion]) =>
    isRecord(motion) && typeof motion.frameCount === 'number' ? [{ name, frames: motion.frameCount, motion }] : []) : []
  const base = motions.find((m) => m.name === '기준그림')?.motion
  const palette = isRecord(raw) && isRecord(raw.palette) && Array.isArray(raw.palette.colors) ? raw.palette.colors.length : 0
  return {
    base: base && typeof base.frameWidth === 'number' && typeof base.frameHeight === 'number'
      ? { path: join(bundle, '기준그림.png'), frameWidth: base.frameWidth, frameHeight: base.frameHeight, frameCount: 1 } : null,
    motions: motions.map(({ name, frames }) => ({ name, frames })), colors: palette
  }
}

function gameKeeps(game: string, dir: string, displayName: string): NonNullable<AixelImportPlan['gameKeeps']> {
  const info = readAssetInfo(resolve(game, dir))
  return { displayName: info.displayName ?? displayName, role: info.role ?? null, gameScale: info.gameScale ?? 1, rooms: { rooms: 0, placements: 0 } }
}
