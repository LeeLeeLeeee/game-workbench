import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  ASSET_EFFECTS_FILE,
  EMPTY_EFFECTS,
  effectTargetFile,
  ownTargets,
  parseEffectList,
  parseEffectsFile,
  validTargetKey,
  FOLDER_CHANGED,
  type AssetEffectsRead,
  type EffectSaveResult
} from '../../shared/assetEffects'
import { writeJsonAtomic } from '../infra/jsonStore'
import { registeredAsset } from './scan'

// 에셋 효과 (docs/design/asset-effects/impl-plan.md F1): the one file this changes is <asset folder>/asset-effects.json,
// written whole to a new temp file and renamed over it. Pictures, Aseprite files, asset.json and check results stay as
// they are. A link in place of the file is never read or written through.

/** `path` is below `dir`, judged by path parts (`..walk.png` is inside, `../walk.png` is not). */
const inside = (path: string, dir: string): boolean => {
  const rel = relative(dir, path)
  return rel !== '' && !isAbsolute(rel) && rel.split(sep)[0] !== '..'
}

/** The real path (links followed) is below `dir`; a broken link is not. */
const realInside = (path: string, dir: string): boolean => {
  try { return inside(realpathSync(path), dir) } catch { return false }
}

/** What is at `path` without following a link: a link (even a broken one) is reported as such. */
const kindAt = (path: string): 'none' | 'file' | 'link' | 'other' => {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  return !stat ? 'none' : stat.isSymbolicLink() ? 'link' : stat.isFile() ? 'file' : 'other'
}

/** The asset's effects; an empty list when it has none, the reason when the file is there but cannot be read. */
export function readAssetEffects(gamePath: string, asset: string): AssetEffectsRead {
  const found = registeredAsset(gamePath, asset)
  if (found === null) return { file: EMPTY_EFFECTS, problem: '등록 에셋을 찾을 수 없습니다.', folder: null }
  const folder = realpathSync(found.dir)
  const file = join(found.dir, ASSET_EFFECTS_FILE)
  const unreadable = (why: string): AssetEffectsRead => ({ file: EMPTY_EFFECTS, problem: `${ASSET_EFFECTS_FILE}을 읽을 수 없어 효과를 저장하지 않습니다: ${why}`, folder })
  const at = kindAt(file)
  if (at === 'none') return { file: EMPTY_EFFECTS, problem: null, folder }
  if (at === 'link') return unreadable('파일 대신 링크가 있습니다.')
  if (at === 'other') return unreadable('일반 파일이 아닙니다.')
  try {
    return { file: parseEffectsFile(JSON.parse(readFileSync(file, 'utf8'))), problem: null, folder }
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : String(error))
  }
}

/**
 * Saves one target's list, in order; the other targets stay as the file has them. An empty list removes the target.
 * `folder` is the asset folder the edit was made in (AssetEffectsRead.folder): another folder now means no save.
 */
export function saveAssetEffects(gamePath: string, asset: string, target: string, effects: unknown, folder: unknown): EffectSaveResult {
  const found = registeredAsset(gamePath, asset)
  if (found === null) return { ok: false, message: '등록 에셋을 찾을 수 없습니다.' }
  if (!validTargetKey(found.kind, target)) return { ok: false, message: `효과를 넣을 수 없는 대상입니다: ${target}` }
  const dir = realpathSync(found.dir)
  if (folder !== dir) return { ok: false, message: FOLDER_CHANGED, folderChanged: true }
  // The picture the target stands for (walk → walk.png) stays inside this asset's folder, links followed.
  const picture = resolve(dir, effectTargetFile(found.kind, target))
  if (!inside(picture, dir) || (kindAt(picture) !== 'none' && !realInside(picture, dir))) return { ok: false, message: `에셋 폴더 밖의 대상입니다: ${target}` }
  const list = parseEffectList(effects)
  if (list === null) return { ok: false, message: '효과 값을 읽을 수 없습니다.' }
  const read = readAssetEffects(gamePath, asset)
  if (read.problem !== null) return { ok: false, message: read.problem }
  const targets = ownTargets(read.file.targets)
  if (list.length > 0) targets[target] = list
  else delete targets[target]
  try {
    writeJsonAtomic(join(dir, ASSET_EFFECTS_FILE), { ...read.file, targets }, false)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: `효과를 저장하지 못했습니다: ${error instanceof Error ? error.message : String(error)}` }
  }
}
