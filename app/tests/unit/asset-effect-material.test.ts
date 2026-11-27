import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getEffectMaterial, makeEffectMaterial } from '../../src/main/assets/effectMaterial'
import { listCharacters, registeredAsset, registeredAssets } from '../../src/main/assets/scan'
import { writeSettings } from '../../src/main/workbench'
import { newEffect, type AssetEffect } from '../../src/shared/assetEffects'

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, renameSync: vi.fn(fs.renameSync) }
})

let game: string
let dir: string
const asset = 'bat'
const shake = newEffect('shake', 'a')
const glow = newEffect('glow', 'b')
function save(effects: AssetEffect[], key = 'walk') {
  writeFileSync(join(dir, 'asset-effects.json'), JSON.stringify({ version: 1, targets: { [key]: effects } }))
}
function png(white: boolean) {
  const image = new PNG({ width: 8, height: 4 })
  image.data.fill(white ? 255 : 0)
  return PNG.sync.write(image)
}
function manifest(kind: 'character' | 'map', width: number) {
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind, motions: { walk: { frameWidth: width, frameHeight: 4, frameCount: 8 / width } } }))
}

beforeEach(() => {
  game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-effect-material-')))
  dir = join(game, 'registered', asset)
  mkdirSync(dir, { recursive: true })
  writeSettings(game, { characterDir: 'registered', palette: null })
  manifest('character', 4)
  writeFileSync(join(dir, 'walk.png'), png(true))
  save([shake, glow])
})
afterEach(() => {
  vi.mocked(renameSync).mockReset()
  rmSync(game, { recursive: true, force: true })
})

describe('registered asset effect materials', () => {
  it('compares source pixels, frame layout and enabled effect order against the published files', () => {
    const status = () => getEffectMaterial(game, asset, 'walk')
    const { folder } = status()
    expect(status()).toEqual({ folder: join(game, 'generated/asset-effects/character/bat/walk'), state: 'missing', madeAt: null })
    expect(existsSync(folder)).toBe(false)
    const made = makeEffectMaterial(game, asset, 'walk')
    expect(status()).toEqual(made)
    const shader = readFileSync(join(folder, 'effect.gdshader'), 'utf8')
    expect(shader).toMatch(/source-sha256 [0-9a-f]{64}/)
    expect(shader).toMatch(/settings-sha256 [0-9a-f]{64}/)
    expect(readFileSync(join(folder, 'effect.tres'), 'utf8')).toContain('path="effect.gdshader"')

    save([glow, shake])
    expect(status().state).toBe('different')
    save([shake, glow, { ...glow, id: 'off', on: false }])
    expect(status().state).toBe('same')
    manifest('character', 8)
    expect(status().state).toBe('different')
    manifest('character', 4)
    writeFileSync(join(dir, 'walk.png'), png(false))
    expect(status().state).toBe('different')
    writeFileSync(join(dir, 'walk.png'), png(true))
    writeFileSync(join(folder, 'effect.gdshader'), shader + '// edited')
    expect(status().state).toBe('different')
  })

  it('leaves an existing export intact after a failed rebuild and succeeds on retry', async () => {
    const { folder } = makeEffectMaterial(game, asset, 'walk')
    const shader = join(folder, 'effect.gdshader')
    const tres = join(folder, 'effect.tres')
    const before = readFileSync(shader)
    writeFileSync(tres, 'previous resource bytes')
    save([])
    expect(getEffectMaterial(game, asset, 'walk').state).toBe('different')
    expect(() => makeEffectMaterial(game, asset, 'walk')).toThrow('켠 효과')
    save([glow])
    const fs = await vi.importActual<typeof import('node:fs')>('node:fs')
    vi.mocked(renameSync).mockImplementation((from, to) => {
      if (to === shader) throw new Error('simulated write failure')
      fs.renameSync(from, to)
    })
    expect(() => makeEffectMaterial(game, asset, 'walk')).toThrow('simulated write failure')
    expect(readFileSync(shader)).toEqual(before)
    expect(readFileSync(tres, 'utf8')).toBe('previous resource bytes')
    expect(readdirSync(folder).sort()).toEqual(['effect.gdshader', 'effect.tres'])
    vi.mocked(renameSync).mockImplementation(fs.renameSync)
    expect(makeEffectMaterial(game, asset, 'walk').state).toBe('same')
    expect(getEffectMaterial(game, asset, 'walk').state).toBe('same')
  })

  it('retains both original files and reports the backup location when rollback also fails', async () => {
    const { folder } = makeEffectMaterial(game, asset, 'walk')
    const shader = join(folder, 'effect.gdshader')
    const tres = join(folder, 'effect.tres')
    const originalShader = readFileSync(shader)
    writeFileSync(tres, 'original resource')
    save([glow])
    const fs = await vi.importActual<typeof import('node:fs')>('node:fs')
    vi.mocked(renameSync).mockImplementation((from, to) => {
      if (to === shader) throw new Error('publish failed')
      if (to === tres && basename(String(from)) === 'effect.tres') throw new Error('restore failed')
      fs.renameSync(from, to)
    })
    const publish = vi.fn(() => makeEffectMaterial(game, asset, 'walk'))
    expect(publish).toThrow(/publish failed.*restore failed/)
    const backups = readdirSync(folder).filter(name => name.startsWith('.effect-'))
    expect(backups).toHaveLength(1)
    const backup = join(folder, backups[0])
    expect(String(publish.mock.results[0].value)).toContain(backup)
    expect(readFileSync(join(backup, 'effect.tres'), 'utf8')).toBe('original resource')
    expect(readFileSync(join(backup, 'effect.gdshader'))).toEqual(originalShader)
  })

  it('preserves a registered map when its configured root overlaps the output', () => {
    const root = 'generated/asset-effects/map'
    mkdirSync(join(game, root), { recursive: true })
    renameSync(dir, join(game, root, asset))
    dir = join(game, root, asset)
    writeSettings(game, { characterDir: root, palette: null })
    manifest('map', 4)
    writeFileSync(join(dir, 'wall.png'), png(true))
    save([glow], 'wall.png')
    const folder = join(dir, 'wall')
    mkdirSync(folder)
    writeFileSync(join(folder, 'effect.tres'), 'registered material')
    expect(registeredAssets(game).assets).toEqual([])
    expect(() => makeEffectMaterial(game, asset, 'wall.png')).toThrow('효과를 넣을 수 없는 대상')
    expect(readFileSync(join(folder, 'effect.tres'), 'utf8')).toBe('registered material')
    expect(readdirSync(folder)).toEqual(['effect.tres'])
  })

  it('publishes and rebuilds beside assets registered directly in the game root', () => {
    renameSync(dir, join(game, asset))
    dir = join(game, asset)
    writeSettings(game, { characterDir: '.', palette: null })
    const names = () => registeredAssets(game).assets.map(row => row.name)
    const before = names()
    expect(before).toContain(asset)
    expect(getEffectMaterial(game, asset, 'walk').state).toBe('missing')
    expect(makeEffectMaterial(game, asset, 'walk').state).toBe('same')
    save([glow])
    expect(getEffectMaterial(game, asset, 'walk').state).toBe('different')
    expect(makeEffectMaterial(game, asset, 'walk').state).toBe('same')
    expect(getEffectMaterial(game, asset, 'walk').state).toBe('same')

    expect(names()).toEqual(before)
    expect(listCharacters(game).characters.map(row => row.name)).toEqual(before)
    expect(registeredAsset(game, 'generated')).toBeNull()

    // Keep any legacy pictures in the reserved folder safe too.
    writeFileSync(join(game, 'generated', 'idle.png'), png(true))
    expect(() => makeEffectMaterial(game, asset, 'walk')).toThrow('등록 폴더와 겹칩니다')
  })

  it('protects a v2-only asset whose maker ID differs from the game folder', () => {
    renameSync(dir, join(game, asset))
    writeSettings(game, { characterDir: '.', palette: null })
    mkdirSync(join(game, 'generated'))
    const maker = join(game, 'art/make/other-id')
    mkdirSync(maker, { recursive: true })
    writeFileSync(join(maker, 'registered-v2.json'), JSON.stringify({ version: 2, dir: 'generated' }))
    expect(() => makeEffectMaterial(game, asset, 'walk')).toThrow('등록 폴더와 겹칩니다')
    expect(readdirSync(join(game, 'generated'))).toEqual([])
  })

  it('preserves files when artwork appears in generated during a rebuild', () => {
    renameSync(dir, join(game, asset))
    dir = join(game, asset)
    writeSettings(game, { characterDir: '.', palette: null })
    const { folder } = makeEffectMaterial(game, asset, 'walk')
    const idle = png(true)
    const decode = PNG.sync.read
    const reader = vi.spyOn(PNG.sync, 'read').mockImplementationOnce((bytes, options) => {
      writeFileSync(join(game, 'generated/idle.png'), idle)
      writeFileSync(join(folder, 'effect.tres'), 'existing material')
      writeFileSync(join(folder, 'effect.gdshader'), 'existing shader')
      return decode(bytes, options)
    })
    try {
      expect(() => makeEffectMaterial(game, asset, 'walk')).toThrow('등록 폴더와 겹칩니다')
    } finally {
      reader.mockRestore()
    }
    expect(readFileSync(join(folder, 'effect.tres'), 'utf8')).toBe('existing material')
    expect(readFileSync(join(folder, 'effect.gdshader'), 'utf8')).toBe('existing shader')
    expect(readdirSync(folder).sort()).toEqual(['effect.gdshader', 'effect.tres'])
    writeSettings(game, { characterDir: 'generated', palette: null })
    mkdirSync(join(game, 'generated/sibling'))
    expect(registeredAssets(game).assets.map(row => row.name)).toEqual(['sibling'])
  })

  it('refuses output that contains a registered sound', () => {
    const { folder } = getEffectMaterial(game, asset, 'walk')
    const sounds = join(folder, 'sounds')
    mkdirSync(sounds, { recursive: true })
    mkdirSync(join(game, 'assets'))
    symlinkSync(sounds, join(game, 'assets/sounds'))
    expect(makeEffectMaterial(game, asset, 'walk').state).toBe('same')
    mkdirSync(join(sounds, 'bell'))
    expect(() => makeEffectMaterial(game, asset, 'walk')).toThrow('등록 폴더와 겹칩니다')
    expect(readdirSync(folder).sort()).toEqual(['effect.gdshader', 'effect.tres', 'sounds'])
  })

  it('uses a nested static target and refuses escaping source and output links', () => {
    manifest('map', 4)
    const key = 'layers/wall.png'
    mkdirSync(join(dir, 'layers'))
    writeFileSync(join(dir, key), png(true))
    save([newEffect('fog', 'c')], key)
    expect(makeEffectMaterial(game, asset, key).folder).toBe(join(game, 'generated/asset-effects/map/bat/layers/wall'))
    const outside = join(game, 'outside.png')
    writeFileSync(outside, png(false))
    rmSync(join(dir, key))
    symlinkSync(outside, join(dir, key))
    expect(() => makeEffectMaterial(game, asset, key)).toThrow('등록 폴더 밖')
    renameSync(join(game, 'generated'), join(game, 'old-generated'))
    symlinkSync(join(game, 'old-generated'), join(game, 'generated'))
    expect(() => makeEffectMaterial(game, asset, key)).toThrow('일반 폴더')
  })
})
