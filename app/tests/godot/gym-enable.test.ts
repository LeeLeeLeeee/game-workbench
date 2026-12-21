import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { enableGym } from '../../src/main/gym/playConnection'
import { runHeadless } from '../../src/main/gym/runner'
import { requirePrereqs } from '../fixtures/test-prereqs'

const repo = join(__dirname, '../../..')
const knights = join(repo, 'examples/pixel-knights')
const godot = requirePrereqs('godot').godot ?? ''

it.skipIf(!existsSync(godot))('installs and imports Gym in a game copy, then passes its existing headless check', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-gym-enable-'))
  const game = join(root, 'game')
  try {
    const skip = ['addons/gym', '.godot', '.workbench'].map((path) => join(knights, path))
    cpSync(knights, game, { recursive: true, filter: (path) => !skip.includes(path) })
    const project = join(game, 'project.godot')
    writeFileSync(project, readFileSync(project, 'utf8')
      .replace(/^Gym="\*res:\/\/addons\/gym\/gym.gd"\r?\n/m, '')
      .replace(/^enabled=PackedStringArray\("res:\/\/addons\/gym\/plugin.cfg"\)\r?\n/m, ''))
    expect(existsSync(join(game, 'addons/gym'))).toBe(false)
    expect(existsSync(join(game, '.godot'))).toBe(false)

    const stages: string[] = []
    const enabled = await enableGym({ id: 'test', name: 'Pixel Knights', path: game, godot },
      join(repo, 'godot/addons/gym'), undefined, (stage) => stages.push(stage))
    expect(enabled).toMatchObject({ ok: true, connection: { gym: { copied: true, enabled: true } } })
    expect(stages).toEqual(['files', 'enable', 'import'])
    const imported = readFileSync(join(game, '.godot/global_script_class_cache.cfg'), 'utf8')
    expect(imported).toContain('"class": &"GymItem"')
    expect(imported).toContain('"class": &"GymJudge"')

    const result = await runHeadless({ gamePath: game, item: 'enemy_chase', inputPath: null, godot, outPath: join(root, 'enemy-chase.json') })
    expect(result, JSON.stringify({ log: result.log, error: result.error })).toMatchObject({
      outcome: 'pass', result: { verdict: 'pass', frames: 307 }
    })
  } finally { rmSync(root, { recursive: true, force: true }) }
})
