import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { diagnoseExportExclusions } from '../../src/main/assets/exportExclusions'
import { sha256 } from '../../src/main/infra/jsonStore'

let game: string
const stage = 'assets/characters/hero/04-touch'
const selected = stage + '/base.png'
const checks = stage + '/checks.json'
const presetFile = 'export_presets.cfg'

function write(path: string, text: string) {
  mkdirSync(dirname(join(game, path)), { recursive: true })
  writeFileSync(join(game, path), text)
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-export-exclusions-'))
  write('project.godot', 'config_version=5\n')
  const files: Record<string, string> = {}
  for (const name of ['base.png', 'checks.json', 'unknown.json']) {
    const content = 'legacy ' + name
    write(stage + '/' + name, content)
    files[name] = sha256(Buffer.from(content))
  }
  write('art/make/hero/registered.json', JSON.stringify({
    version: 1, asset: 'hero', dir: 'assets/characters/hero', files
  }))
  write('assets/runtime/base.png', 'running texture')
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

it('proposes exact original paths for each preset and preserves existing filters and game files', async () => {
  const text = `[preset.0]
name="Desktop"
platform="macOS"
exclude_filter="art/*,data/private.json"
[preset.0.options]
exclude_filter="ignored"
[preset.2]
name="Web preview"
platform="Web"
exclude_filter="art/*,assets/characters/*/04-touch/*.json"
`
  write(presetFile, text)
  write('game.gd', 'func load_image(name): return load("res://assets/runtime/" + name + ".png")')
  const result = await diagnoseExportExclusions(game)
  expect(result.presets).toEqual([
    { name: 'Desktop', platform: 'macOS', candidates: [
      { path: selected, reason: expect.any(String) }, { path: checks, reason: expect.any(String) }
    ], excludeFilter: `art/*,data/private.json,${selected},${checks}` },
    { name: 'Web preview', platform: 'Web', candidates: [
      { path: selected, reason: expect.any(String) }
    ], excludeFilter: `art/*,assets/characters/*/04-touch/*.json,${selected}` }
  ])
  expect(readFileSync(join(game, presetFile), 'utf8')).toBe(text)
  expect(readFileSync(join(game, selected), 'utf8')).toBe('legacy base.png')
})

it.each([
  ['a direct path', 'load("res://' + selected + '")'],
  ['a constructed stage path', 'load("res://assets/characters/" + actor + "/04-" + "touch/" + name)'],
  ['a resource UID', 'load("uid://testtexture")'],
  ['a relative path in the stage', null]
])('keeps a texture referenced through %s and edited authoring JSON', async (_name, source) => {
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\n')
  write(checks, 'edited in the game')
  write(selected + '.import', '[remap]\nuid="uid://testtexture"\npath="res://.godot/imported/example.ctex"\n')
  if (source === null) write(stage + '/runtime.gd', 'preload("base.png")')
  else write('script.gd', source)
  expect((await diagnoseExportExclusions(game)).presets[0]).toMatchObject({ candidates: [], excludeFilter: '' })
})

it('keeps a relative resource reference scoped to its own character', async () => {
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\n')
  write('assets/characters/other/06-parts/rig.json', '{"base":"../04-touch/base.png"}')
  const { presets } = await diagnoseExportExclusions(game)
  expect(presets[0].candidates.map(file => file.path)).toEqual([selected, checks])
  write('assets/characters/hero/06-parts/rig.json', '{"base":"../04-touch/base.png"}')
  const own = await diagnoseExportExclusions(game)
  expect(own.presets[0].candidates.map(file => file.path)).toEqual([checks])
})

it('keeps a texture when the base of a script-relative path is unknown', async () => {
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\n')
  write('scripts/game.gd', 'func image(parts): return load(parts.path_join("../04-touch/base.png"))')
  const { presets } = await diagnoseExportExclusions(game)
  expect(presets[0].candidates.map(file => file.path)).toEqual([checks])
})

it.each([
  '"res://' + stage + '".path_join(name)',
  '"res://' + stage + '/base" + extension'
])('keeps stage files when a script completes a stage path at runtime (%s)', async expression => {
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\n')
  write('scripts/game.gd', 'func image(name, extension): return load(' + expression + ')')
  expect((await diagnoseExportExclusions(game)).presets[0].candidates).toEqual([])
})

it('follows references through retained exclusion candidates', async () => {
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\n')
  const hints = stage + '/hints.json'
  const first = JSON.stringify({ inputs: ['res://' + hints] })
  const second = JSON.stringify({ inputs: ['res://' + checks, 'res://' + selected] })
  write(checks, first)
  write(hints, second)
  write('art/make/hero/registered.json', JSON.stringify({
    version: 1, asset: 'hero', dir: 'assets/characters/hero',
    files: {
      'base.png': sha256(Buffer.from('legacy base.png')),
      'checks.json': sha256(Buffer.from(first)),
      'hints.json': sha256(Buffer.from(second))
    }
  }))
  expect((await diagnoseExportExclusions(game)).presets[0].candidates.map(file => file.path))
    .toEqual([selected, checks, hints])
  write('scripts/game.gd', 'func data(): return FileAccess.get_file_as_string("res://' + checks + '")')
  expect((await diagnoseExportExclusions(game)).presets[0].candidates).toEqual([])
})

it.each(['res://' + selected, selected, '../04-touch/base.png', 'base.png'])(
  'keeps a texture named in a runtime CSV field (%s)', async ref => {
    write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\n')
    write('data/textures.csv', 'actor,texture\nhero,' + ref + '\n')
    expect((await diagnoseExportExclusions(game)).presets[0].candidates.map(file => file.path)).toEqual([checks])
  }
)

it.each(['symbolic link', 'binary resource'])('reports an incomplete scan for a %s', async (obstacle) => {
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\nexclude_filter="art/*"\n')
  if (obstacle === 'symbolic link') symlinkSync('assets/runtime/base.png', join(game, 'runtime-link.png'))
  else write('runtime.res', 'binary resource')
  expect(await diagnoseExportExclusions(game)).toEqual({ status: 'incomplete', presets: [] })
})

it('reports missing presets and refuses malformed filters', async () => {
  expect((await diagnoseExportExclusions(game)).presets).toEqual([])
  write(presetFile, '[preset.0]\nname="Default"\nplatform="macOS"\nexclude_filter=123\n')
  await expect(diagnoseExportExclusions(game)).rejects.toThrow('exclude_filter')
})
