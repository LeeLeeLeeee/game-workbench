// File MakeStore round trip in a temp game folder (architecture §4-1).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { saveOptions, type MakeStore } from '../../src/main/maker/usecases'
import { type CharacterSpecFile } from '../../src/shared/maker/files'

const hook = vi.hoisted(() => ({ beforeRename: undefined as ((file: string) => void) | undefined }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync(from: string, to: string) {
    hook.beforeRename?.(to)
    fs.renameSync(from, to)
  } }
})

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const CHAR = 'goblin_sword'

let game = ''
let store: MakeStore
const dir = () => join(game, 'art', 'make', CHAR)
const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')) as T

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-make-'))
  store = createMakeStore(game)
})

afterEach(() => {
  hook.beforeRename = undefined
  rmSync(game, { recursive: true, force: true })
})

describe('file MakeStore', () => {

  it('refuses invalid, oversized or blank drawings and locks a started character', () => {
    const spec = fixture<CharacterSpecFile>('spec.json')
    store.writeSpec(CHAR, spec)
    const asPng = (bytes: Buffer) => 'data:image/png;base64,' + bytes.toString('base64')
    const wide = new PNG({ width: 513, height: 1 })
    wide.data.fill(255)
    for (const sketch of ['data:image/jpeg;base64,abcd', asPng(Buffer.from('bad png')), asPng(Buffer.alloc(1024 * 1024 + 1)),
      asPng(PNG.sync.write(wide)), asPng(PNG.sync.write(new PNG({ width: 1, height: 1 })))]) {
      expect(saveOptions(store, CHAR, { sketch }).ok).toBe(false)
    }
    expect(existsSync(join(dir(), '.sketch'))).toBe(false)
    const item = { ...spec, kind: 'item' as const, item: { size: 16 as const, held: false } }
    store.writeSpec(CHAR, item)
    expect(saveOptions(store, CHAR, { sketch: null }).ok).toBe(false)
    store.writeSpec(CHAR, spec)
    copyFileSync(join(FIXTURE, 'status.01-pick.json'), join(dir(), 'status.json'))
    expect(saveOptions(store, CHAR, { sketch: null }).ok).toBe(false)
  })

  it('reads JSON only within the real character folder, including symlink checks', () => {
    mkdirSync(join(dir(), '05-joints'), { recursive: true })
    const fit = { pivots: { head: [12, 8] } }
    writeFileSync(join(dir(), '05-joints/fit.json'), JSON.stringify(fit))
    writeFileSync(join(game, 'outside.json'), '{"secret":true}')
    symlinkSync(join(game, 'outside.json'), join(dir(), 'linked.json'))
    symlinkSync(game, join(dir(), 'linked-dir'))
    writeFileSync(join(dir(), 'broken.json'), '{')
    expect(store.readJson(CHAR, '05-joints/fit.json')).toEqual(fit)
    for (const file of ['../../outside.json', join(game, 'outside.json'), 'linked.json', 'linked-dir/outside.json', 'broken.json', 'missing.json', 'spec.png']) {
      expect(store.readJson(CHAR, file)).toBeNull()
    }
    expect(readdirSync(join(dir(), '05-joints'))).toEqual(['fit.json'])
  })

  it('writes spec.json byte for byte as the fixture and fingerprints it', () => {
    store.writeSpec(CHAR, fixture<CharacterSpecFile>('spec.json'))
    expect(readFileSync(join(dir(), 'spec.json'), 'utf8')).toBe(readFileSync(join(FIXTURE, 'spec.json'), 'utf8'))
    expect(store.readSpec(CHAR)).toEqual(fixture('spec.json'))
    expect(store.specSha256(CHAR)).toBe(fixture<{ specSha256: string }>('requests/manifest.json').specSha256)
  })

  it('lists files and reads a diagnosis inside the character folder only, cut to the length asked', () => {
    mkdirSync(join(dir(), '02-pixel', 'review'), { recursive: true })
    writeFileSync(join(dir(), '02-pixel', 'pixel.png'), 'png')
    writeFileSync(join(dir(), '02-pixel', 'diagnosis.md'), '# 진단\n키가 작습니다.')
    writeFileSync(join(game, 'art', 'make', 'outside.md'), 'secret')
    symlinkSync(join(game, 'art', 'make', 'outside.md'), join(dir(), 'linked.md'))
    expect(store.listFiles(CHAR, '02-pixel')).toEqual(['02-pixel/diagnosis.md', '02-pixel/pixel.png'])
    expect(store.listFiles(CHAR, 'missing')).toEqual([])
    expect(store.listFiles(CHAR, '..')).toEqual([])
    expect(store.readText(CHAR, '02-pixel/diagnosis.md', 100)).toEqual({ text: '# 진단\n키가 작습니다.', truncated: false })
    expect(store.readText(CHAR, '02-pixel/diagnosis.md', 4)).toEqual({ text: '# 진단', truncated: true })
    for (const file of ['linked.md', '../outside.md', '02-pixel/pixel.png', '02-pixel/missing.md']) expect(store.readText(CHAR, file, 100)).toBeNull()
  })

  it('reads the agent status and refuses a newer format', () => {
    mkdirSync(dir(), { recursive: true })
    copyFileSync(join(FIXTURE, 'status.gate1.json'), join(dir(), 'status.json'))
    expect(store.readStatus(CHAR)).toEqual(fixture('status.gate1.json'))
    writeFileSync(join(dir(), 'status.json'), JSON.stringify({ ...fixture('status.gate1.json'), version: 2 }))
    expect(() => store.readStatus(CHAR)).toThrow('status.json: 이 앱보다 새 형식입니다.')
    writeFileSync(join(dir(), 'status.json'), '{')
    expect(() => store.readStatus(CHAR)).toThrow('status.json: JSON으로 읽을 수 없습니다.')
  })

  it('reads PNGs inside the character folder only', () => {
    mkdirSync(join(dir(), '01-design'), { recursive: true })
    writeFileSync(join(dir(), '01-design', 'design-v1.png'), 'png')
    writeFileSync(join(game, 'art', 'make', 'outside.png'), 'png')
    symlinkSync(join(dir(), '01-design', 'design-v1.png'), join(dir(), 'inside.png'))
    symlinkSync(join(game, 'art', 'make', 'outside.png'), join(dir(), 'linked.png'))
    symlinkSync(join(game, 'art', 'make'), join(dir(), 'linked-images'))
    expect(store.readImage(CHAR, '01-design/design-v1.png')).toBe(`data:image/png;base64,${Buffer.from('png').toString('base64')}`)
    expect(store.readImage(CHAR, 'inside.png')).toBe(store.readImage(CHAR, '01-design/design-v1.png'))
    expect(store.readImage(CHAR, 'linked.png')).toBeNull()
    expect(store.readImage(CHAR, 'linked-images/outside.png')).toBeNull()
    expect(store.readImage(CHAR, '../outside.png')).toBeNull()
    expect(store.readImage(CHAR, '01-design/missing.png')).toBeNull()
    expect(() => store.readSpec('../x')).toThrow('에셋 이름이 규칙에 맞지 않습니다.')
  })
})
