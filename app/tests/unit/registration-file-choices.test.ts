import { mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { copyV1RegistrationGame, skipUnlessRegistrationGames } from '../fixtures/registration-game'

const material = it.skipIf(skipUnlessRegistrationGames('ink-archive'))

material('lets a material retain metadata and adopt matching tiles independently', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-registration-file-choices-'))
  const asset = 'archive_floor'
  const maker = `art/make/${asset}`
  const dest = `assets/characters/${asset}`
  const makerPath = (file: string) => join(game, maker, file)
  const gamePath = (file: string) => join(game, dest, file)
  const preview = () => registrationPreview(game, asset)
  const record = () => readV2(game, maker, asset)
  const approval = (files: Record<string, 'keep' | 'replace'>) => JSON.stringify({ token: preview()?.fileChoices?.token, files })
  try {
    copyV1RegistrationGame('ink-archive', game, asset, [maker, dest, '.workbench/settings.json', 'palettes'])
    expect(preview()?.state).toBe('migrate')
    expect(registerMake(game, asset, { approval: preview()?.approval })).toEqual({ ok: true })
    const previous = record()!
    const originalMetadata = JSON.parse(readFileSync(makerPath('material.json'), 'utf8'))
    const metadata = JSON.stringify({ ...originalMetadata, note: 'hand edited' })
    const png = PNG.sync.read(readFileSync(makerPath('tiles.png')))
    png.data[0] ^= 1
    const tiles = PNG.sync.write(png)
    for (const path of [makerPath, gamePath]) {
      writeFileSync(path('material.json'), metadata)
      writeFileSync(path('tiles.png'), tiles)
    }
    const inodes = ['material.json', 'tiles.png'].map(file => statSync(gamePath(file)).ino)
    expect(preview()?.fileChoices?.files).toEqual(expect.arrayContaining([
      { path: 'material.json', keep: true, replace: true }, { path: 'tiles.png', keep: true, replace: true }
    ]))
    expect(registerMake(game, asset, { approval: approval({ 'material.json': 'keep', 'tiles.png': 'replace' }) })).toEqual({ ok: true })
    expect(['material.json', 'tiles.png'].map(file => statSync(gamePath(file)).ino)).toEqual(inodes)
    const adopted = record()!
    const hash = sha256(metadata)
    expect(adopted.retainedFileHashes).toEqual({ 'material.json': { maker: hash, game: hash } })
    expect(adopted.files['material.json']).toEqual(previous.files['material.json'])
    expect(adopted.files['tiles.png'].sha256).toBe(sha256(tiles))
    expect(preview()?.state).toBe('current')

    const invalid = JSON.stringify({ ...originalMetadata, variants: originalMetadata.variants + 1 })
    writeFileSync(gamePath('material.json'), invalid)
    expect(registerMake(game, asset, { approval: approval({ 'material.json': 'keep' }) })).toMatchObject({
      ok: false, message: expect.stringContaining('material.json')
    })
    expect(record()).toEqual(adopted)
    expect(readFileSync(gamePath('material.json'), 'utf8')).toBe(invalid)
    expect(readFileSync(gamePath('tiles.png'))).toEqual(tiles)

    const stale = approval({ 'material.json': 'replace' })
    unlinkSync(gamePath('material.json'))
    expect(preview()?.fileChoices?.files).toEqual([{ path: 'material.json', keep: false, replace: true }])
    expect(registerMake(game, asset, { approval: stale }).ok).toBe(false)
    expect(record()).toEqual(adopted)
    expect(registerMake(game, asset, { approval: approval({ 'material.json': 'replace' }) })).toEqual({ ok: true })
    expect(readFileSync(gamePath('material.json'), 'utf8')).toBe(metadata)
    expect(record()?.retainedFileHashes).toBeUndefined()

    const edited = metadata + '\n'
    for (const path of [makerPath, gamePath]) writeFileSync(path('material.json'), edited)
    unlinkSync(gamePath('tiles.png'))
    expect(preview()?.fileChoices?.files).toEqual([{ path: 'material.json', keep: true, replace: true }])
    expect(registerMake(game, asset, { approval: approval({ 'material.json': 'keep' }) })).toEqual({ ok: true })
    expect(readFileSync(gamePath('tiles.png'))).toEqual(tiles)
    expect(record()?.retainedFileHashes).toEqual({
      'material.json': { maker: sha256(edited), game: sha256(edited) }
    })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
