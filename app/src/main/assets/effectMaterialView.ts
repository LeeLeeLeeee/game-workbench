import { lstatSync, realpathSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { EFFECT_MATERIAL_FILES, type EffectMaterialMakeResult, type EffectMaterialView } from '../../shared/assetEffects'
import { getEffectMaterial, makeEffectMaterial, type EffectMaterialStatus } from './effectMaterial'

// The screen's side of a target's Godot material (F2): codex-a's effectMaterial.ts makes and compares the files; this
// says where they are the way Godot names them and turns a thrown reason into words for the screen.

const reason = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** Common file errors in plain words (lead, F3): the screen says these, the full error stays in `detail`. */
const PLAIN: Record<string, string> = { EACCES: '폴더에 쓸 수 없습니다', EPERM: '폴더에 쓸 수 없습니다', EROFS: '폴더에 쓸 수 없습니다', ENOSPC: '디스크 공간이 모자랍니다' }

/**
 * Why a make failed, for the screen: a common file error in plain words with the original kept as `detail`; any other
 * reason as it is, and so is one that names the backup folder (a failed restore), whose place must stay readable.
 */
export function makeFailure(error: unknown): { message: string; detail?: string } {
  const text = reason(error)
  if (text.includes('백업 폴더')) return { message: text }
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : null
  const found = code !== null && Object.hasOwn(PLAIN, code) ? code : /\b(EACCES|EPERM|EROFS|ENOSPC)\b/.exec(text)?.[1] ?? null
  return found === null ? { message: text } : { message: PLAIN[found], detail: text }
}

function view(game: string, status: EffectMaterialStatus): EffectMaterialView {
  const rel = relative(realpathSync(game), status.folder).split(sep).join('/')
  const files = EFFECT_MATERIAL_FILES.filter((name) => lstatSync(join(status.folder, name), { throwIfNoEntry: false })?.isFile() === true)
  return { state: status.state, resFolder: `res://${rel}/`, madeAt: status.madeAt, files, problem: null }
}

export function materialView(game: string, asset: string, target: string): EffectMaterialView {
  try {
    return view(game, getEffectMaterial(game, asset, target))
  } catch (error) {
    return { state: null, resFolder: null, madeAt: null, files: [], problem: reason(error) }
  }
}

export function makeMaterial(game: string, asset: string, target: string): EffectMaterialMakeResult {
  try {
    return { ok: true, material: view(game, makeEffectMaterial(game, asset, target)) }
  } catch (error) {
    return { ok: false, ...makeFailure(error) }
  }
}
