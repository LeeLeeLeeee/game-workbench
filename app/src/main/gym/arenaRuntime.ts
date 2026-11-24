import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deliveryOf, legacyArenaDelivery } from '../../shared/arena'
import { DEFAULT_COMBAT } from '../../shared/combat'
import type { SkillFile } from '../../shared/playAssets'

const runtimeFiles = [
  ['tools/gym/arena_runtime.gd', 'runtime.gd'],
  ['godot/addons/workbench_play/combat.gd', 'arena_combat.gd'],
  ['godot/addons/workbench_play/judgment_draw.gd', 'judgment_draw.gd'],
] as const
export const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')
export function snapshotFiles(root: string, paths: string[]) {
  return [...new Set(paths)].sort().map((path) => ({ path, sha256: existsSync(join(root, path)) ? sha256(readFileSync(join(root, path))) : null }))
}

export function installArenaRuntime(repo: string, dir: string) {
  const contents = runtimeFiles.map(([path, name]) => ({ name, path, bytes: readFileSync(join(repo, path)) }))
  for (const { name, bytes } of contents) writeFileSync(join(dir, name), bytes)
  return contents.map(({ path, bytes }) => ({ path, sha256: sha256(bytes) }))
}

export const runtimeSkill = (skill: SkillFile, modern: boolean) => ({
  ...skill, combat: { ...(skill.combat ?? DEFAULT_COMBAT), delivery: modern ? deliveryOf(skill) : legacyArenaDelivery(skill) }
})

export function runHeadless(executable: string, cwd: string, args: string[], signal?: AbortSignal): Promise<{ code: number | null; log: string }> {
  return new Promise((resolve) => {
    const child = spawn(executable, ['--headless', ...args], { cwd, signal })
    let log = ''
    const collect = (data: Buffer): void => { log = (log + data.toString()).slice(-30000) }
    child.stdout.on('data', collect); child.stderr.on('data', collect)
    const timer = setTimeout(() => child.kill(), 30000)
    let error: Error | null = null
    child.once('error', (e) => { error = e })
    child.once('close', (code) => { clearTimeout(timer); resolve({ code: error ? -1 : code, log: error?.message ?? log }) })
  })
}
