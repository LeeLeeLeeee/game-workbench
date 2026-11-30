import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { copyV1RegistrationGame } from '../fixtures/registration-game'
import { emptyAseprite } from '../fixtures/aseprite'

const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(source: string, asset: string) {
  const game = mkdtempSync(join(tmpdir(), 'wb-character-registration-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const destination = 'assets/characters/' + asset
  const dest = join(game, destination)
  const production = join(game, maker)
  copyV1RegistrationGame(join(homedir(), 'agent-lab/games', source), game, asset,
    [maker, destination, 'palettes', '.workbench/settings.json'])
  const preview = () => registrationPreview(game, asset)
  const register = (approval?: string) => registerMake(game, asset, { approval })
  const record = () => readV2(game, maker, asset)
  const todo = () => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === asset)
  const snapshot = () => Object.fromEntries(readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => {
      const path = join(file.parentPath, file.name)
      return [path.slice(dest.length + 1).normalize('NFC'), readFileSync(path)]
    }))
  const migrate = () => {
    expect(preview()).toMatchObject({ state: 'migrate', approval: expect.any(String) })
    expect(register(preview()?.approval)).toEqual({ ok: true })
  }
  return { game, dest, production, preview, register, record, todo, snapshot, migrate }
}

function changePixel(path: string) {
  const png = PNG.sync.read(readFileSync(path))
  png.data[0] ^= 16
  writeFileSync(path, PNG.sync.write(png))
}

describe.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')('archive_hero character registration', () => {
  const editor = '04-touch/base.aseprite'
  const basis = '04-touch/base.png'
  it('adopts the basis and editor, then republishes only the revised editor', () => {
    const f = fixture('ink-archive', 'archive_hero')
    const before = f.snapshot()
    const v1 = readFileSync(join(f.production, 'registered.json'))
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
    expect(f.register()).toMatchObject({ ok: false, nextAction: 'migrate-registration' })
    f.migrate()
    const { '.workbench-registration': marker, ...legacy } = f.snapshot()
    expect(marker).toBeDefined()
    expect(legacy).toEqual(before)
    expect(readFileSync(join(f.production, 'registered.json'))).toEqual(v1)
    expect(Object.keys(f.record()!.files).sort()).toEqual([editor, '기준그림.png'])
    expect(f.record()!.assetJsonFields).toEqual([])
    expect(f.preview()?.state).toBe('current')
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
    writeFileSync(join(f.production, editor), emptyAseprite())
    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker, [editor]: emptyAseprite() })
    expect(f.record()?.revision).toBe(2)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('names the impact in both the registration preview and To Do and rejects the write', () => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const snapshot = f.snapshot()
    const record = f.record()
    changePixel(join(f.production, basis))
    const reason = expect.stringMatching(/기준 그림.*attack, idle, walk/)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason })
    expect(f.todo()?.item).toMatchObject({ blockedReason: reason })
    expect(f.register()).toMatchObject({ ok: false, message: reason })
    expect(f.snapshot()).toEqual(snapshot)
    expect(f.record()).toEqual(record)
  })

  it('keeps a game-edited editor or backs it up according to the approved choice', () => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const gameEditor = emptyAseprite()
    gameEditor.writeUInt16LE(48, 8)
    writeFileSync(join(f.dest, editor), gameEditor)
    writeFileSync(join(f.production, editor), emptyAseprite())
    expect(f.preview()).toMatchObject({ state: 'update', choicePaths: [editor], keepApproval: expect.any(String) })
    expect(f.register(f.preview()?.keepApproval)).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, editor))).toEqual(gameEditor)
    expect(f.preview()?.state).toBe('current')
    const nextEditor = emptyAseprite()
    nextEditor.writeUInt16LE(64, 8)
    writeFileSync(join(f.production, editor), nextEditor)
    const result = f.register(f.preview()?.approval)
    expect(result).toMatchObject({ ok: true, backups: [{ path: editor }] })
    expect(readFileSync(join(f.dest, editor))).toEqual(nextEditor)
    const backup = result.ok && result.backups?.[0]?.backup
    expect(backup && readFileSync(join(f.game, backup))).toEqual(gameEditor)
  })
})
