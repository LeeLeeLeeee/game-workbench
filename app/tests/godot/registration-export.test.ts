import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it, vi } from 'vitest'
import { REGISTRATION_MARKER, readV2, registrationWorkPath } from '../../src/main/assets/registrationState'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { copyV1RegistrationGame } from '../fixtures/registration-game'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const games = [
  { name: 'ink-archive', material: 'archive_floor', assets: [
    'archive_floor', 'archive_hero', 'archive_room', 'archive_tiles', 'book_pile', 'ink_blob', 'paper_crane', 'stamp_icon'
  ] },
  { name: 'ember-miner', material: 'mine_rock', assets: [
    'coal_thrower', 'ember_icon', 'mine_rock', 'mine_room', 'mine_tiles16', 'ore_cart', 'rock_crab', 'wick_hero'
  ] }
]

function snapshot(game: string) {
  return new Map(readdirSync(game, { recursive: true, withFileTypes: true }).map(entry => {
    const path = join(entry.parentPath, entry.name)
    const stat = lstatSync(path, { bigint: true })
    const hash = entry.isFile() ? sha256(readFileSync(path)) : entry.isSymbolicLink() ? readlinkSync(path) : null
    return [relative(game, path).normalize('NFC'), { hash, inode: stat.ino, mtime: stat.mtimeNs, ctime: stat.ctimeNs }] as const
  }))
}

function runGodot(project: string, ...args: string[]) {
  const result = spawnSync(godot, ['--headless', '--path', project, ...args], {
    encoding: 'utf8', timeout: 45_000, maxBuffer: 16 * 1024 * 1024
  })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stdout + result.stderr).toBe(0)
  expect(result.stderr).not.toMatch(/(?:SCRIPT ERROR|Parse Error):/)
  return result.stdout
}

function packedHashes(probe: string, pack: string, paths: string[]) {
  mkdirSync(probe)
  writeFileSync(join(probe, 'project.godot'), 'config_version=5\n')
  writeFileSync(join(probe, 'read.gd'), `extends SceneTree

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if not ProjectSettings.load_resource_pack(args[0]):
		quit(2)
		return
	var checks := {}
	for path in args.slice(1):
		var file := "res://" + path
		checks[path] = FileAccess.get_sha256(file) if FileAccess.file_exists(file) else null
	print("RESULT=", JSON.stringify(checks))
	quit()
`)
  const output = runGodot(probe, '--script', 'read.gd', '--', pack, ...paths)
  const result = output.split('\n').find(line => line.startsWith('RESULT='))
  expect(result, output).toBeDefined()
  return JSON.parse(result!.slice('RESULT='.length)) as Record<string, string | null>
}

it.skipIf(process.env.WB_REGISTRATION_GAMES !== '1').each(games)(
  '$name migrates eight v1 registrations, publishes a changed texture and exports its macOS PCK', ({ name, assets, material }) => {
    const scratch = mkdtempSync(join(tmpdir(), `wb-registration-${name}-`))
    try {
      const source = join(homedir(), 'agent-lab/games', name)
      const game = join(scratch, name)
      cpSync(source, game, { recursive: true, filter: path => !['.git', '.godot', 'build'].includes(relative(source, path).split(sep)[0]) })
      copyV1RegistrationGame(source, game, material, [])
      const before = snapshot(game)
      expect([...before.keys()].filter(path => /^art\/make\/[^/]+\/registered\.json$/.test(path)).sort())
        .toEqual(assets.map(asset => `art/make/${asset}/registered.json`))

      for (const asset of assets) {
        const preview = registrationPreview(game, asset)
        expect(preview, asset).toMatchObject({ state: 'migrate', approval: expect.any(String) })
        expect(registerMake(game, asset, { approval: preview!.approval }), asset).toEqual({ ok: true })
        expect(readV2(game, `art/make/${asset}`, asset), asset).toMatchObject({ revision: 1 })
      }

      const markers = assets.map(asset => `assets/characters/${asset}/${REGISTRATION_MARKER}`)
      const records = assets.map(asset => `art/make/${asset}/registered-v2.json`)
      const migrated = snapshot(game)
      for (const [path, { hash }] of before) expect(migrated.get(path)?.hash, path).toBe(hash)
      expect([...migrated].filter(([path, file]) => file.hash !== null && !before.has(path) && !path.startsWith('.workbench/'))
        .map(([path]) => path).sort()).toEqual([...markers, ...records].sort())

      const beforeWrite = vi.fn()
      for (const asset of assets) {
        expect(registrationPreview(game, asset), asset).toMatchObject({ state: 'current' })
        expect(registerMake(game, asset, { beforeWrite }), asset).toEqual({ ok: true })
      }
      expect(beforeWrite).not.toHaveBeenCalled()
      expect(snapshot(game)).toEqual(migrated)

      const maker = `art/make/${material}`
      const installed = `assets/characters/${material}`
      const target = `${installed}/tiles.png`
      const sourcePNG = join(game, maker, 'tiles.png')
      const image = PNG.sync.read(readFileSync(sourcePNG))
      const alpha = image.data.findIndex((value, index) => index % 4 === 3 && value === 255)
      expect(alpha).toBeGreaterThan(0)
      image.data[alpha - 3] ^= 64
      const edited = PNG.sync.write(image)
      writeFileSync(sourcePNG, edited)
      expect(registrationPreview(game, material)).toMatchObject({ state: 'update' })
      expect(registerMake(game, material)).toEqual({ ok: true })
      expect(readFileSync(join(game, target))).toEqual(edited)
      const updated = snapshot(game)
      const assetPaths = [...new Set([...migrated.keys(), ...updated.keys()])].filter(path => path.startsWith('assets/'))
      expect(assetPaths.filter(path => migrated.get(path)?.hash !== updated.get(path)?.hash)).toEqual([target])
      const record = readV2(game, maker, material)!
      expect(record).toMatchObject({ revision: 2, files: { 'tiles.png': { sha256: sha256(edited) } } })
      const work = registrationWorkPath(record.registrationId, record.transactionId)
      const backup = `${work}/originals/0`
      expect(updated.get(backup)?.hash).toBe(migrated.get(target)?.hash)
      expect(updated.get(`${work}/staged/0`)?.hash).toBe(sha256(edited))

      // Keep a JSON probe in each private directory to exercise presets that explicitly include JSON.
      const probes = [`${work}/staged/export-probe.json`, `${work}/originals/export-probe.json`]
      for (const path of probes) writeFileSync(join(game, path), '{}')
      const privatePaths = [...updated].filter(([path, file]) => path.startsWith('.workbench/registration/') && file.hash !== null)
        .map(([path]) => path)
      const absent = [...markers, ...records, ...privatePaths, ...probes,
        `${maker}/status.json`, `${maker}/registered.json`]
      for (const path of absent) expect(existsSync(join(game, path)), path).toBe(true)

      const pack = join(scratch, `${name}.pck`)
      runGodot(game, '--import')
      runGodot(game, '--export-pack', 'macOS', pack)
      const texture = readFileSync(join(game, `${target}.import`), 'utf8').match(/^path="res:\/\/(.+\.ctex)"$/m)?.[1]
      expect(texture).toBeDefined()
      const runtime = [...assets.map(asset => `assets/characters/${asset}/asset.json`), `${installed}/material.json`, texture!]
      const legacy = [...before.keys()].filter(path => /^assets\/characters\/[^/]+\/0[456]-[^/]+\/.+\.json$/.test(path)).sort()
      expect(legacy.some(path => path.includes('/04-touch/'))).toBe(true)
      expect(legacy.some(path => /\/0[56]-/.test(path))).toBe(true)
      const packed = packedHashes(join(scratch, 'probe'), pack, [...runtime, ...absent, ...legacy])
      for (const path of runtime) expect(packed[path], path).toBe(sha256(readFileSync(join(game, path))))
      for (const path of absent) expect(packed[path], path).toBeNull()
      for (const path of legacy) expect(packed[path], path).toBe(path.includes('/04-touch/') ? before.get(path)!.hash : null)
      console.info(`${name}: ${[...before.values()].filter(file => file.hash !== null).length} files, ${absent.length} private files excluded`)
      console.info(`${name}: legacy JSON in pack: ${legacy.filter(path => packed[path]).join(', ')}`)
      console.info(`${name}: legacy JSON excluded: ${legacy.filter(path => !packed[path]).join(', ')}`)
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }
)
