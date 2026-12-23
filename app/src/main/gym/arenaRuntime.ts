import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deliveryOf, legacyArenaDelivery } from '../../shared/arena'
import { DEFAULT_COMBAT } from '../../shared/combat'
import type { SkillFile } from '../../shared/playAssets'
import { runGodotHeadless } from '../infra/godotRunner'
import { sha256 } from '../infra/jsonStore'

const runtimeFiles = [
  ['tools/gym/arena_view.gd', 'arena_view.gd'],
  ['godot/addons/workbench_play/combat.gd', 'combat.gd'],
  ['godot/addons/workbench_play/judgment_draw.gd', 'judgment_draw.gd'],
  ['godot/addons/workbench_play/status.gd', 'status.gd'],
  ['godot/addons/workbench_play/status_art.gd', 'status_art.gd'],
] as const
export { sha256 }
export function snapshotFiles(root: string, paths: string[]) {
  return [...new Set(paths)].sort().map((path) => ({ path, sha256: existsSync(join(root, path)) ? sha256(readFileSync(join(root, path))) : null }))
}

export function installArenaRuntime(repo: string, dir: string, engine: 'legacy' | 'modern' = 'modern') {
  const entry = engine === 'legacy' ? 'tools/gym/arena_legacy.gd' : 'tools/gym/arena_runtime.gd'
  const files = [[entry, 'runtime.gd'], ...runtimeFiles] as const
  const contents = files.map(([path, name]) => ({ name, path, bytes: readFileSync(join(repo, path)) }))
  for (const { name, bytes } of contents) writeFileSync(join(dir, name), bytes)
  return contents.map(({ path, bytes }) => ({ path, sha256: sha256(bytes) }))
}

export const runtimeSkill = (skill: SkillFile, modern: boolean) => ({
  ...skill, combat: { ...(skill.combat ?? DEFAULT_COMBAT), delivery: modern ? deliveryOf(skill) : legacyArenaDelivery(skill) }
})

/** Arena and play-connection checks: SIGTERM after 30 s, the last 30 000 characters of both streams as the log. */
export async function runHeadless(executable: string, cwd: string, args: string[], signal?: AbortSignal): Promise<{ code: number | null; log: string }> {
  const out = await runGodotHeadless({ executable, cwd, args: ['--headless', ...args], signal, timeoutMs: 30_000, killSignal: 'SIGTERM' })
  return { code: out.spawnError ? -1 : out.code, log: out.spawnError?.message ?? out.combinedTail }
}
