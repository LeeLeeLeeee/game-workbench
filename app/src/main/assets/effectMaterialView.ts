import { realpathSync } from 'node:fs'
import { relative, sep } from 'node:path'
import type { EffectMaterialView } from '../../shared/assetEffects'
import { getEffectMaterial, makeEffectMaterial, type EffectMaterialStatus } from './effectMaterial'

// The screen's side of a target's Godot material (F2): codex-a's effectMaterial.ts makes and compares the files; this
// says where they are the way Godot names them and turns a thrown reason into words for the screen.

const reason = (error: unknown): string => error instanceof Error ? error.message : String(error)

function view(game: string, status: EffectMaterialStatus): EffectMaterialView {
  const rel = relative(realpathSync(game), status.folder).split(sep).join('/')
  return { state: status.state, resFolder: `res://${rel}/`, madeAt: status.madeAt, problem: null }
}

export function materialView(game: string, asset: string, target: string): EffectMaterialView {
  try {
    return view(game, getEffectMaterial(game, asset, target))
  } catch (error) {
    return { state: null, resFolder: null, madeAt: null, problem: reason(error) }
  }
}

export function makeMaterial(game: string, asset: string, target: string): { ok: true; material: EffectMaterialView } | { ok: false; message: string } {
  try {
    return { ok: true, material: view(game, makeEffectMaterial(game, asset, target)) }
  } catch (error) {
    return { ok: false, message: reason(error) }
  }
}
