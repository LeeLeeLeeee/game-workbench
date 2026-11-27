import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { classifyLegacyFiles, compareRegistration, outputContract } from '../../src/main/assets/registrationOutput'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { ReadyAssetKind } from '../../src/shared/maker/kinds'

let game: string
const maker = 'art/make/hero'
const dest = 'assets/characters/hero'
const put = (path: string, bytes: string) => {
  const file = join(game, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}
const contract = (kind: ReadyAssetKind, step: string, outputs = ['done']) =>
  outputContract(game, maker, 'hero', kind, { id: step, state: 'done', outputs: outputs.map(file => ({ file })) })

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-registration-output-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('E2 compares game root files, with no todo for an ordinary Godot import or review change', () => {
  for (const path of [maker, dest]) {
    put(path + '/tiles.png', 'old')
    put(path + '/material.json', 'meta')
  }
  put(dest + '/tiles.png.import', 'regenerated')
  put(maker + '/05-material/checks.json', 'new checks')
  const installed = { 'tiles.png': sha256('old'), 'material.json': sha256('meta') }
  expect(compareRegistration(game, dest, contract('material', '05-material'), installed).todo).toBe('current')
  put(maker + '/tiles.png', 'new')
  expect(compareRegistration(game, dest, contract('material', '05-material'), installed)).toMatchObject({
    todo: 'update', files: [{ path: 'tiles.png', state: 'replace', installed: sha256('old'), current: sha256('old'), next: sha256('new') },
      { path: 'material.json', state: 'same' }]
  })
  put(dest + '/tiles.png', 'new')
  expect(compareRegistration(game, dest, contract('material', '05-material'), installed)).toMatchObject({
    todo: 'blocked', files: [{ path: 'tiles.png', state: 'game-changed', installed: sha256('old'), current: sha256('new'), next: sha256('new') }, {}]
  })
})

it('E4 uses the declared slots and poses, and preserves layers still referenced by an existing motion', () => {
  for (const path of [maker, dest]) {
    put(path + '/06-parts/rig.json', '{"slots":[{"part":"patches"},{"part":null}]}')
    put(path + '/06-parts/parts/patches.json', 'part')
    put(path + '/06-parts/layers/patches.png', 'layer')
    put(path + '/06-parts/parts/extra.json', 'user')
    put(path + '/06-parts/hero.aseprite', 'art')
    put(path + '/references/portraits.import/_stale-walk.png', 'pose')
  }
  put(maker + '/asset.json', '{"motions":{"walk":{"keyPoses":{"file":"references/portraits.import/_stale-walk.png"}}}}')
  put(maker + '/06-parts/recompose.png', 'picture')
  put(dest + '/기준그림.png', 'picture')
  put(dest + '/asset.json', '{"motions":{"walk":{"keyPoses":{"file":"06-parts/layers/old_arm.png"}}}}')
  put(dest + '/06-parts/layers/old_arm.png', 'old arm')
  const output = contract('character', '06-parts')
  expect(output.issues).toEqual([])
  expect(output.files.map(file => file.path)).toEqual(['기준그림.png', '06-parts/rig.json', '06-parts/hero.aseprite',
    '06-parts/parts/patches.json', '06-parts/layers/patches.png', 'references/portraits.import/_stale-walk.png'])
  const installed = Object.fromEntries(output.files.map(file => [file.path, file.sha256!]))
  installed['06-parts/layers/old_arm.png'] = sha256('old arm')
  expect(compareRegistration(game, dest, output, installed)).toMatchObject({ todo: 'current', files: expect.arrayContaining([
    { path: '06-parts/layers/old_arm.png', installed: sha256('old arm'), current: sha256('old arm'), next: null, state: 'referenced' }
  ]) })
  put(maker + '/06-parts/rig.json', '{"slots":[{"part":"patches"},{"part":"extra"}]}')
  put(maker + '/06-parts/layers/extra.png', 'layer')
  const added = compareRegistration(game, dest, contract('character', '06-parts'), installed)
  expect(added.todo).toBe('blocked')
  expect(added.files).toContainEqual({ path: '06-parts/parts/extra.json', installed: null, current: sha256('user'), next: sha256('user'), state: 'unmanaged' })
})

it('R1–R3 reports missing stage, layer and root files by their full game paths', () => {
  put(maker + '/06-parts/recompose.png', 'picture')
  put(maker + '/06-parts/rig.json', '{"slots":[{"part":"arm"}]}')
  put(maker + '/06-parts/hero.aseprite', 'art')
  put(maker + '/06-parts/parts/arm.json', 'part')
  put(maker + '/06-parts/layers/arm.png', 'layer')
  put(dest + '/기준그림.png', 'picture')
  const output = contract('character', '06-parts')
  const installed = Object.fromEntries(output.files.map(file => [file.path, file.sha256!]))
  const absence = compareRegistration(game, dest, output, installed)
  expect(absence.todo).toBe('blocked')
  expect(absence.files.filter(file => file.state === 'missing').map(file => file.path)).toEqual([
    '06-parts/rig.json', '06-parts/hero.aseprite', '06-parts/parts/arm.json', '06-parts/layers/arm.png'
  ])
  for (const file of output.files.filter(file => file.path !== '06-parts/layers/arm.png')) {
    put(dest + '/' + file.path, readFileSync(join(game, maker, file.source), 'utf8'))
  }
  expect(compareRegistration(game, dest, output, installed).files.filter(file => file.state === 'missing')).toEqual([
    { path: '06-parts/layers/arm.png', installed: sha256('layer'), current: null, next: sha256('layer'), state: 'missing' }
  ])
  for (const name of ['tiles.png', 'lower.png', 'tileset.json', 'tiles.aseprite']) put(maker + '/' + name, name)
  for (const name of ['tiles.png', 'lower.png', 'tileset.json']) put(dest + '/' + name, name)
  const tiles = contract('tileset', '05-tileset')
  expect(compareRegistration(game, dest, tiles, Object.fromEntries(tiles.files.map(file => [file.path, file.sha256!])))).toMatchObject({
    todo: 'blocked', files: expect.arrayContaining([{ path: 'tiles.aseprite', installed: sha256('tiles.aseprite'), current: null, next: sha256('tiles.aseprite'), state: 'missing' }])
  })
})

it('R4–R5 keeps comparison read-only and grants no rights to an old root with no installed hash', () => {
  put(dest + '/tiles.png', 'old')
  put(maker + '/05-material/_attempt-1/tiles.png', 'old')
  put(maker + '/tiles.png', 'new')
  put(maker + '/material.json', 'meta')
  const preview = compareRegistration(game, dest, contract('material', '05-material'), {})
  expect(preview).toMatchObject({ todo: 'blocked', files: [
    { path: 'tiles.png', installed: null, current: sha256('old'), next: sha256('new'), state: 'unmanaged' },
    { path: 'material.json', installed: null, current: null, next: sha256('meta'), state: 'add' }
  ] })
  expect(readdirSync(join(game, dest))).toEqual(['tiles.png'])
  expect(contract('material', '05-material', []).issues).not.toHaveLength(0)
  rmSync(join(game, maker, 'material.json'))
  expect(compareRegistration(game, dest, contract('material', '05-material'), {}).files[1]).toMatchObject({
    path: 'material.json', next: null, state: 'source-missing'
  })
})

it.skipIf(!process.env.WB_REGISTRATION_GAMES)('classifies the 16 original v1 registrations without writing', () => {
  const counts = { stage: 0, duplicate: 0, work: 0, import: 0 }
  let assets = 0
  let root = 0
  let base = 0
  let matchingRoot = 0
  let matchingAnyStagePng = 0
  for (const name of ['ink-archive', 'ember-miner']) {
    const source = join(homedir(), 'agent-lab/games', name)
    const original = join(game, name)
    for (const folder of ['art/make', 'assets/characters']) cpSync(join(source, folder), join(original, folder), { recursive: true })
    expect(original.startsWith(game + '/')).toBe(true)
    for (const char of readdirSync(join(original, 'art/make'))) {
      const make = 'art/make/' + char
      let record: { dir: string; files: Record<string, string> }
      try { record = JSON.parse(readFileSync(join(original, make, 'registered.json'), 'utf8')) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') continue
        throw error
      }
      const spec = JSON.parse(readFileSync(join(original, make, 'spec.json'), 'utf8')) as { kind?: ReadyAssetKind }
      const status = JSON.parse(readFileSync(join(original, make, 'status.json'), 'utf8')) as { steps: Record<string, { state: string; outputs: { file: string }[] }> }
      const [id, final] = Object.entries(status.steps).at(-1)!
      const output = outputContract(original, make, char, spec.kind ?? 'character', { ...final, id })
      expect(output.issues, char).toEqual([])
      const classified = classifyLegacyFiles(original, record.dir, id, record.files, output)
      expect(classified).toHaveLength(Object.keys(record.files).length)
      for (const file of classified) {
        counts[file.role]++
        if (file.matchingRoot) matchingRoot++
      }
      const rootPngs = new Set(output.files.filter(file => !file.path.includes('/') && file.path.endsWith('.png')).map(file => file.path))
      for (const file of Object.keys(record.files)) {
        if (!file.endsWith('.png')) continue
        const rootFile = spec.kind && spec.kind !== 'character' ? basename(file) : '기준그림.png'
        if (rootPngs.has(rootFile) && readFileSync(join(original, record.dir, id, file)).equals(readFileSync(join(original, record.dir, rootFile)))) {
          matchingAnyStagePng++
        }
      }
      for (const file of output.files.filter(file => !file.path.includes('/'))) {
        expect(sha256(readFileSync(join(original, record.dir, file.path))), file.path).toBe(file.sha256)
        if (file.path === '기준그림.png') base++
        else root++
      }
      assets++
    }
  }
  expect({ assets, counts, root, base, matchingRoot, matchingAnyStagePng }).toEqual({ assets: 16, counts: { stage: 31, duplicate: 6, work: 96, import: 3 }, root: 28, base: 6, matchingRoot: 12, matchingAnyStagePng: 13 })
})
