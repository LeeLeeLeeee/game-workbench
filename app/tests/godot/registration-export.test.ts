import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it, vi } from 'vitest'
import { diagnoseExportExclusions } from '../../src/main/assets/exportExclusions'
import { REGISTRATION_MARKER, readV2, registrationWorkPath } from '../../src/main/assets/registrationState'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { copyV1RegistrationGame, skipUnlessRegistrationGames, type RegistrationGame } from '../fixtures/registration-game'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const games = [
  { name: 'ink-archive', commit: '45b0e2be648a215130dff985ac481e7f730435d6', material: 'archive_floor', actor: 'archive_hero', room: 'archive_room', legacyJson: 16, legacyPng: 3, laterStageJson: 8, assets: [
    'archive_floor', 'archive_hero', 'archive_room', 'archive_tiles', 'book_pile', 'ink_blob', 'paper_crane', 'stamp_icon'
  ] },
  { name: 'ember-miner', commit: '3db87fe1738372e4d1e58e16cda5a73878c7d557', material: 'mine_rock', actor: 'coal_thrower', room: 'mine_room', legacyJson: 10, legacyPng: 2, laterStageJson: 38, assets: [
    'coal_thrower', 'ember_icon', 'mine_rock', 'mine_room', 'mine_tiles16', 'ore_cart', 'rock_crab', 'wick_hero'
  ] }
] satisfies { name: RegistrationGame; commit: string; material: string; actor: string; room: string; legacyJson: number; legacyPng: number; laterStageJson: number; assets: string[] }[]

function snapshot(game: string) {
  return new Map(readdirSync(game, { recursive: true, withFileTypes: true }).map(entry => {
    const path = join(entry.parentPath, entry.name)
    const stat = lstatSync(path, { bigint: true })
    const hash = entry.isFile() ? sha256(readFileSync(path)) : entry.isSymbolicLink() ? readlinkSync(path) : null
    return [relative(game, path).normalize('NFC'), { hash, inode: stat.ino, mtime: stat.mtimeNs, ctime: stat.ctimeNs }] as const
  }))
}

function runGodot(project: string, fixture: (typeof games)[number], ...args: string[]) {
  const result = spawnSync(godot, ['--headless', '--path', project, ...args], {
    encoding: 'utf8', timeout: 45_000, maxBuffer: 16 * 1024 * 1024
  })
  if (result.error || result.status !== 0 || /(?:SCRIPT ERROR|Parse Error):/.test(result.stderr)) {
    const version = spawnSync(godot, ['--version'], { encoding: 'utf8', timeout: 5_000 })
    throw new Error([
      'Godot: ' + (version.stdout?.trim() || version.error?.message || godot),
      '복사본: ' + fixture.name + ' ' + fixture.commit,
      '명령: ' + JSON.stringify([godot, '--headless', '--path', project, ...args]),
      '종료: ' + (result.signal ?? result.status ?? result.error?.message),
      'stdout:\n' + (result.stdout ?? ''), 'stderr:\n' + (result.stderr ?? '')
    ].join('\n'))
  }
  return result.stdout
}

function importedTexture(game: string, path: string) {
  const texture = readFileSync(join(game, path + '.import'), 'utf8').match(/^path="res:\/\/(.+\.ctex)"$/m)?.[1]
  expect(texture, path).toBeDefined()
  return texture!
}

function readPack(probe: string, fixture: (typeof games)[number], pack: string, paths: string[]) {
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
	var textures := {}
	for path in ["assets/characters/${fixture.actor}/idle.png", "assets/runtime/parts/base.png"]:
		var texture := load("res://" + path) as Texture2D
		textures[path] = texture != null and texture.get_width() > 0
	var loader = load("res://export-probe.gd")
	var dynamic_texture = loader.new().part("base")
	print("RESULT=", JSON.stringify({ "hashes": checks, "textures": textures, "dynamic": dynamic_texture is Texture2D }))
	quit()
`)
  const output = runGodot(probe, fixture, '--script', 'read.gd', '--', pack, ...paths)
  const result = output.split('\n').find(line => line.startsWith('RESULT='))
  expect(result, output).toBeDefined()
  return JSON.parse(result!.slice('RESULT='.length)) as { hashes: Record<string, string | null>; textures: Record<string, boolean>; dynamic: boolean }
}

for (const fixture of games) {
  const { name, assets, material, actor, room, legacyJson, legacyPng } = fixture
  it.skipIf(skipUnlessRegistrationGames(name))(`${name} migrates eight v1 registrations, publishes a changed texture and verifies exact exclusions in two macOS PCKs`, async () => {
    const scratch = mkdtempSync(join(tmpdir(), `wb-registration-${name}-`))
    try {
      const game = join(scratch, name)
      copyV1RegistrationGame(name, game, material, ['.'])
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

      const part = 'assets/runtime/parts/base.png'
      mkdirSync(join(game, 'assets/runtime/parts'), { recursive: true })
      cpSync(join(game, `assets/characters/${actor}/idle.png`), join(game, part))
      writeFileSync(join(game, 'export-probe.gd'), 'extends RefCounted\n\nfunc part(name: String) -> Texture2D:\n\treturn load("res://assets/runtime/parts/" + name + ".png")\n')

      const override = join(game, 'override.cfg')
      const beforeImport = snapshot(game)
      expect(beforeImport.has('override.cfg')).toBe(false)
      writeFileSync(override, '[editor]\nimport/use_multiple_threads=false\n', { flag: 'wx' })
      try {
        runGodot(game, fixture, '--import')
      } finally {
        rmSync(override)
      }
      expect(existsSync(override)).toBe(false)

      const afterImport = snapshot(game)
      const presetPath = join(game, 'export_presets.cfg')
      const originalPreset = readFileSync(presetPath, 'utf8')
      const { presets } = await diagnoseExportExclusions(game)
      const macOS = presets.find(preset => preset.name === 'macOS' && preset.platform === 'macOS')!
      const legacy = [...before.keys()].filter(path => /^assets\/characters\/[^/]+\/04-touch\/[^/]+\.json$/.test(path)).sort()
      const legacyImages = [...before.keys()].filter(path => /^assets\/characters\/[^/]+\/04-touch\/base\.png$/.test(path)).sort()
      expect(legacy).toHaveLength(legacyJson)
      expect(legacyImages).toHaveLength(legacyPng)
      expect(macOS?.candidates.map(file => file.path).sort()).toEqual([...legacy, ...legacyImages].sort())
      const legacyTextures = legacyImages.map(path => importedTexture(game, path))
      const runtime = [...assets.map(asset => `assets/characters/${asset}/asset.json`), `${installed}/material.json`,
        `assets/characters/${room}/map.json`, importedTexture(game, target), importedTexture(game, part)]
      const laterStageJson = [...before.keys()].filter(path => /^assets\/characters\/[^/]+\/(?:05-[^/]+|06-parts)\/.+\.json$/.test(path))
      expect(laterStageJson).toHaveLength(fixture.laterStageJson)
      const excluded = [...absent, ...laterStageJson]
      const paths = [...runtime, ...excluded, ...legacy, ...legacyTextures]
      const pack = join(scratch, name + '.pck')
      runGodot(game, fixture, '--export-pack', 'macOS', pack)
      const baseline = readPack(join(scratch, 'probe'), fixture, pack, paths)
      for (const path of [...runtime, ...legacy, ...legacyTextures]) {
        expect(baseline.hashes[path], path).toBe(sha256(readFileSync(join(game, path))))
      }
      for (const path of excluded) expect(baseline.hashes[path], path).toBeNull()
      expect(baseline.dynamic).toBe(true)
      expect(Object.values(baseline.textures)).toEqual([true, true])

      // Applying the diagnosed value is a separate action by the game's owner.
      const applied = originalPreset.replace(/^exclude_filter=.*$/m, 'exclude_filter=' + JSON.stringify(macOS.excludeFilter))
      expect(applied).not.toBe(originalPreset)
      writeFileSync(presetPath, applied)
      const revised = join(scratch, name + '-revised.pck')
      runGodot(game, fixture, '--export-pack', 'macOS', revised)
      const packed = readPack(join(scratch, 'probe-revised'), fixture, revised, paths)
      for (const path of runtime) expect(packed.hashes[path], path).toBe(baseline.hashes[path])
      for (const path of [...excluded, ...legacy, ...legacyTextures]) expect(packed.hashes[path], path).toBeNull()
      expect(packed.dynamic).toBe(true)
      expect(packed.textures).toEqual(baseline.textures)

      const after = snapshot(game)
      for (const [path, { hash }] of afterImport) {
        if (path.startsWith('assets/') || path.startsWith('art/make/')) expect(after.get(path)?.hash, path).toBe(hash)
      }
      console.info(`${name}: ${legacyJson} legacy JSON files and ${legacyPng} imported touch textures excluded, ${absent.length} private files absent`)
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })
}
