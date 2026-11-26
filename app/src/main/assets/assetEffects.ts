import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import {
  ASSET_EFFECTS_FILE,
  EMPTY_EFFECTS,
  parseEffectList,
  parseEffectsFile,
  validTargetKey,
  type AssetEffectsRead
} from '../../shared/assetEffects'
import type { ActionResult } from '../../shared/types'
import { writeJsonAtomic } from '../infra/jsonStore'
import { registeredAsset } from './scan'

// 에셋 효과 (docs/design/asset-effects/impl-plan.md F1): the one file this changes is <asset folder>/asset-effects.json,
// written whole to a temp file and renamed over it. Pictures, Aseprite files, asset.json and check results stay as they are.

const inside = (path: string, dir: string): boolean => {
  const rel = relative(dir, path)
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && !rel.includes(`..${sep}`)
}

/** The asset's effects; an empty list when it has none, the reason when the file is there but unreadable. */
export function readAssetEffects(gamePath: string, asset: string): AssetEffectsRead {
  const found = registeredAsset(gamePath, asset)
  if (found === null) return { file: EMPTY_EFFECTS, problem: '등록 에셋을 찾을 수 없습니다.' }
  const file = join(found.dir, ASSET_EFFECTS_FILE)
  if (!existsSync(file)) return { file: EMPTY_EFFECTS, problem: null }
  try {
    return { file: parseEffectsFile(JSON.parse(readFileSync(file, 'utf8'))), problem: null }
  } catch (error) {
    return { file: EMPTY_EFFECTS, problem: `${ASSET_EFFECTS_FILE}을 읽을 수 없어 효과를 저장하지 않습니다: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Saves one target's list, in order; the other targets stay as the file has them. An empty list removes the target. */
export function saveAssetEffects(gamePath: string, asset: string, target: string, effects: unknown): ActionResult {
  const found = registeredAsset(gamePath, asset)
  if (found === null) return { ok: false, message: '등록 에셋을 찾을 수 없습니다.' }
  // The target and the file written must both stay inside this asset's folder (symlinks followed).
  if (!validTargetKey(found.kind, target)) return { ok: false, message: `효과를 넣을 수 없는 대상입니다: ${target}` }
  const dir = realpathSync(found.dir)
  const picture = resolve(dir, target)
  if (!inside(picture, dir) || (existsSync(picture) && !inside(realpathSync(picture), dir))) return { ok: false, message: `에셋 폴더 밖의 대상입니다: ${target}` }
  const file = join(dir, ASSET_EFFECTS_FILE)
  const list = parseEffectList(effects)
  if (list === null) return { ok: false, message: '효과 값을 읽을 수 없습니다.' }
  const read = readAssetEffects(gamePath, asset)
  if (read.problem !== null) return { ok: false, message: read.problem }
  const targets = { ...read.file.targets }
  if (list.length > 0) targets[target] = list
  else delete targets[target]
  try {
    writeJsonAtomic(file, { ...read.file, targets })
    return { ok: true }
  } catch (error) {
    return { ok: false, message: `효과를 저장하지 못했습니다: ${error instanceof Error ? error.message : String(error)}` }
  }
}
