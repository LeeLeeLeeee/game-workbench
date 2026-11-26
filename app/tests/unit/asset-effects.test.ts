import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAssetEffects, saveAssetEffects } from '../../src/main/assets/assetEffects'
import { effectSummary, newEffect, parseEffectsFile, validTargetKey, type AssetEffect } from '../../src/shared/assetEffects'

// A fixed temp-file name, so a test can put a link where the save's temp file goes.
vi.mock('node:crypto', async (original) => ({ ...await original<typeof import('node:crypto')>(), randomBytes: (n: number) => Buffer.alloc(n) }))
// A write that stops short (a full disk): the test decides how many bytes each write takes.
const writes = vi.hoisted(() => ({ limit: null as ((wanted: number) => number) | null }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  const writeSync = ((fd: number, buffer: Buffer, offset: number, length: number) =>
    fs.writeSync(fd, buffer, offset, writes.limit ? writes.limit(length) : length)) as typeof fs.writeSync
  return { ...fs, default: { ...fs, writeSync }, writeSync }
})

let game = ''
const chars = (): string => join(game, 'assets/characters')

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-asset-effects-'))
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
  mkdirSync(join(chars(), 'bat'), { recursive: true })
  writeFileSync(join(chars(), 'bat/walk.png'), 'png')
  mkdirSync(join(chars(), 'arena'), { recursive: true })
  writeFileSync(join(chars(), 'arena/asset.json'), JSON.stringify({ version: 1, kind: 'map', motions: {} }))
  writeFileSync(join(chars(), 'arena/map-preview.png'), 'png')
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

const shake = (id = 'fx-a'): AssetEffect => newEffect('shake', id)
/** A save made in the asset's folder as it is now (what the screen read). */
const save = (asset: string, target: string, effects: unknown) =>
  saveAssetEffects(game, asset, target, effects, existsSync(join(chars(), asset)) ? realpathSync(join(chars(), asset)) : '')
const file = (asset: string): unknown => JSON.parse(readFileSync(join(chars(), asset, 'asset-effects.json'), 'utf8'))

describe('asset-effects.json', () => {
  it('reads as an empty list when the asset has no file, and creates nothing', () => {
    expect(readAssetEffects(game, 'bat')).toEqual({ file: { version: 1, targets: {} }, problem: null, folder: realpathSync(join(chars(), 'bat')) })
    expect(readdirSync(join(chars(), 'bat'))).toEqual(['walk.png'])
  })

  it('saves one target in order, keeps the others, and removes a target saved empty', () => {
    const glow = newEffect('glow', 'fx-b')
    expect(save('bat', 'walk', [shake(), glow])).toEqual({ ok: true })
    expect(save('bat', 'idle', [shake('fx-c')])).toEqual({ ok: true })
    expect(file('bat')).toEqual({ version: 1, targets: { walk: [shake(), glow], idle: [shake('fx-c')] } })
    expect(save('bat', 'idle', [])).toEqual({ ok: true })
    expect(readAssetEffects(game, 'bat').file.targets).toEqual({ walk: [shake(), glow] })
    // Only the effects file is written; no temp file is left beside it and the picture is untouched.
    expect(readdirSync(join(chars(), 'bat')).sort()).toEqual(['asset-effects.json', 'walk.png'])
    expect(readFileSync(join(chars(), 'bat/walk.png'), 'utf8')).toBe('png')
  })

  it('keys a picture by its path in the asset folder and refuses targets outside it', () => {
    expect(save('arena', 'map-preview.png', [newEffect('fog', 'fx-a')])).toEqual({ ok: true })
    expect(Object.keys(readAssetEffects(game, 'arena').file.targets)).toEqual(['map-preview.png'])
    for (const target of ['../bat/walk.png', '/etc/x.png', 'map-preview', 'a/../../x.png', '']) {
      expect(save('arena', target, []).ok).toBe(false)
    }
    for (const target of ['../walk', 'a/walk', '..']) expect(save('bat', target, []).ok).toBe(false)
    expect(save('../bat', 'walk', []).ok).toBe(false)
    expect(save('nobody', 'walk', []).ok).toBe(false)
  })

  it('refuses a picture reached through a link that leads outside the asset folder', () => {
    mkdirSync(join(game, 'outside'))
    writeFileSync(join(game, 'outside/x.png'), 'png')
    symlinkSync(join(game, 'outside'), join(chars(), 'arena/linked'))
    expect(save('arena', 'linked/x.png', [newEffect('fog', 'fx-a')]).ok).toBe(false)
    expect(readdirSync(join(game, 'outside'))).toEqual(['x.png'])
  })

  it('never saves over a file it cannot read', () => {
    writeFileSync(join(chars(), 'bat/asset-effects.json'), '{ broken')
    expect(readAssetEffects(game, 'bat').problem).toMatch(/읽을 수 없어/)
    expect(save('bat', 'walk', [shake()]).ok).toBe(false)
    expect(readFileSync(join(chars(), 'bat/asset-effects.json'), 'utf8')).toBe('{ broken')
  })

  it('refuses values that are not effects and duplicate ids, and keeps values inside their ranges', () => {
    expect(save('bat', 'walk', [{ id: 'x', kind: 'wobble', on: true, values: {} }]).ok).toBe(false)
    expect(save('bat', 'walk', [shake(), shake()]).ok).toBe(false)
    expect(save('bat', 'walk', [{ ...shake(), values: { axis: 'y', amount: 99, rate: -3 } }]).ok).toBe(true)
    expect(readAssetEffects(game, 'bat').file.targets.walk[0].values).toEqual({ axis: 'y', amount: 8, rate: 0 })
  })
})

describe('F1 re-review 2: the folder an edit was made in', () => {
  it('reads the asset folder\'s real path and refuses a save made in another folder', () => {
    const read = readAssetEffects(game, 'bat')
    expect(read.folder).toBe(realpathSync(join(chars(), 'bat')))
    // The game's asset folder moves; a same-named asset there is not written by the old edit.
    mkdirSync(join(game, 'moved/bat'), { recursive: true })
    writeFileSync(join(game, 'moved/bat/walk.png'), 'png')
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'moved', palette: null, defaultFps: 12 }))
    expect(saveAssetEffects(game, 'bat', 'walk', [shake()], read.folder)).toEqual({ ok: false, message: '에셋 폴더가 바뀌어 저장하지 않았습니다.', folderChanged: true })
    expect(existsSync(join(game, 'moved/bat/asset-effects.json'))).toBe(false)
    expect(readAssetEffects(game, 'bat').folder).toBe(realpathSync(join(game, 'moved/bat')))
  })
})

describe('F1 review: paths, links and names', () => {
  it('judges "outside the folder" by path parts: ..walk is a motion inside it', () => {
    writeFileSync(join(chars(), 'bat/..walk.png'), 'png')
    expect(save('bat', '..walk', [shake()])).toEqual({ ok: true })
    expect(Object.keys(readAssetEffects(game, 'bat').file.targets)).toEqual(['..walk'])
  })

  it('treats asset-effects.json as unreadable when it is a link, broken or not, and never writes through it', () => {
    mkdirSync(join(game, 'outside'))
    writeFileSync(join(game, 'outside/effects.json'), JSON.stringify({ version: 1, targets: {} }))
    symlinkSync(join(game, 'outside/effects.json'), join(chars(), 'bat/asset-effects.json'))
    expect(readAssetEffects(game, 'bat').problem).toMatch(/링크/)
    expect(save('bat', 'walk', [shake()]).ok).toBe(false)
    expect(readFileSync(join(game, 'outside/effects.json'), 'utf8')).toBe(JSON.stringify({ version: 1, targets: {} }))
    symlinkSync(join(game, 'outside/gone.json'), join(chars(), 'arena/asset-effects.json'))
    expect(save('arena', 'map-preview.png', [newEffect('fog', 'fx-a')]).ok).toBe(false)
    expect(lstatSync(join(chars(), 'arena/asset-effects.json')).isSymbolicLink()).toBe(true)
    expect(existsSync(join(game, 'outside/gone.json'))).toBe(false)
  })

  it('checks the motion\'s real picture: walk.png linked outside the folder is refused', () => {
    mkdirSync(join(game, 'outside'))
    writeFileSync(join(game, 'outside/run.png'), 'png')
    symlinkSync(join(game, 'outside/run.png'), join(chars(), 'bat/run.png'))
    expect(save('bat', 'run', [shake()]).ok).toBe(false)
    symlinkSync(join(game, 'outside/none.png'), join(chars(), 'bat/fly.png'))
    expect(save('bat', 'fly', [shake()]).ok).toBe(false)
  })

  it('makes its temp file new: a link already at that name fails the save and nothing is written through it', () => {
    mkdirSync(join(game, 'outside'))
    const tmp = join(chars(), `bat/asset-effects.json.${process.pid}.000000000000.tmp`)
    symlinkSync(join(game, 'outside/written.json'), tmp)
    expect(save('bat', 'walk', [shake()]).ok).toBe(false)
    expect(existsSync(join(game, 'outside/written.json'))).toBe(false)
    expect(existsSync(join(chars(), 'bat/asset-effects.json'))).toBe(false)
  })

  it('reads and writes constructor, __proto__ and toString as plain target names', () => {
    for (const name of ['constructor', '__proto__', 'toString']) expect(save('bat', name, [shake(`fx-${name.replace(/_/g, '')}`)])).toEqual({ ok: true })
    const raw = JSON.parse(readFileSync(join(chars(), 'bat/asset-effects.json'), 'utf8')) as { targets: object }
    expect(Object.keys(raw.targets)).toEqual(['constructor', '__proto__', 'toString'])
    const read = readAssetEffects(game, 'bat').file.targets
    expect(Object.keys(read)).toEqual(['constructor', '__proto__', 'toString'])
    expect(Object.hasOwn(read, '__proto__') && read['__proto__'][0].id).toBe('fx-proto')
    // Saving another target keeps them.
    expect(save('bat', 'walk', [shake()])).toEqual({ ok: true })
    expect(Object.keys(readAssetEffects(game, 'bat').file.targets)).toEqual(['constructor', '__proto__', 'toString', 'walk'])
    expect(save('bat', '__proto__', [])).toEqual({ ok: true })
    expect(Object.keys(readAssetEffects(game, 'bat').file.targets)).toEqual(['constructor', 'toString', 'walk'])
  })

  it('replaces the file only with a temp file that has the whole JSON in it', () => {
    expect(save('bat', 'walk', [shake()])).toEqual({ ok: true })
    const before = readFileSync(join(chars(), 'bat/asset-effects.json'), 'utf8')
    // The disk takes 12 bytes, then nothing: the save fails, the file stays whole, no temp file is left.
    let first = true
    writes.limit = (wanted) => { const n = first ? Math.min(12, wanted) : 0; first = false; return n }
    try {
      const result = save('bat', 'idle', [shake('fx-b')])
      expect(result.ok).toBe(false)
    } finally {
      writes.limit = null
    }
    expect(readFileSync(join(chars(), 'bat/asset-effects.json'), 'utf8')).toBe(before)
    expect(readdirSync(join(chars(), 'bat')).sort()).toEqual(['asset-effects.json', 'walk.png'])
    // Writes that each take part of it still make the whole file.
    writes.limit = (wanted) => Math.min(7, wanted)
    try {
      expect(save('bat', 'idle', [shake('fx-b')])).toEqual({ ok: true })
    } finally {
      writes.limit = null
    }
    expect(Object.keys(readAssetEffects(game, 'bat').file.targets)).toEqual(['walk', 'idle'])
  })

  it('puts values from the file on their field steps', () => {
    const read = parseEffectsFile({ version: 1, targets: { 'map-preview.png': [{ id: 'f', kind: 'fog', on: true, values: { density: 35.4, color: '#bdd3df', direction: 'right', speed: 15.05 } }] } })
    expect(read.targets['map-preview.png'][0].values).toEqual({ density: 35, color: '#BDD3DF', direction: 'right', speed: 15 })
  })
})

describe('the effects contract', () => {
  it('reads only version 1 with effect lists', () => {
    expect(() => parseEffectsFile({ version: 2, targets: {} })).toThrow(/형식 버전/)
    expect(() => parseEffectsFile({ version: 1, targets: { walk: [{}] } })).toThrow(/walk/)
  })

  it('says each effect in one line, off ones starting with 끔', () => {
    expect(effectSummary(newEffect('shake', 'a'))).toBe('좌우 1px · 4회/초')
    expect(effectSummary(newEffect('fog', 'a'))).toBe('35% · 오른쪽 2px/초')
    expect(effectSummary({ ...newEffect('glow', 'a'), on: false })).toBe('끔 · 기준 70% · 3px')
  })

  it('takes motion names for characters and relative png paths for pictures', () => {
    expect(validTargetKey('character', 'walk')).toBe(true)
    expect(validTargetKey('character', 'a/b')).toBe(false)
    expect(validTargetKey('prop', 'rock.png')).toBe(true)
    expect(validTargetKey('prop', 'sub/rock.png')).toBe(true)
    expect(validTargetKey('prop', 'rock')).toBe(false)
  })
})
