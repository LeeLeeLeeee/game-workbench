import { execFile } from 'node:child_process'
import { constants, existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { readEffect, readSkill } from '../assets/playAssets'
import { registeredDirectory } from '../assets/registeredDirectory'
import { effectLayers } from '../../shared/playAssets'
import { registrationPath } from '../assets/registrationOutput'
import { getCharacter } from '../assets/scan'
import { inspectRoomLayout } from '../maker/roomEditor'
import { roomPropNames } from '../maker/roomMaterialRevisions'
import { roomItemNames } from '../../shared/maker/map'
import { usedWallNames } from '../../shared/maker/roomWalls'
import type { RoomSnapshot } from '../../shared/maker/room'
import type { MigrationEntry, MigrationPlan, MigrationPlannedCheck } from '../../shared/migration'
import { isRecord } from '../workbench'
import type { MigrationReplay } from './migration'

const exec = promisify(execFile)
const replayStarted = 'WORKBENCH_MIGRATION_REPLAY_STARTED'

const replayScript = `extends SceneTree

func _initialize():
    call_deferred("run")

func run():
    printerr("${replayStarted}")
    var request = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
    for file in request.pictures:
        if Image.load_from_file(file) == null:
            printerr("ERROR: 그림을 열 수 없습니다. ", file.get_file())
            quit(1)
            return
    if request.scene:
        # Check the scene resource without running actors that need the game world.
        var scene = load("res://" + request.scene)
        if not scene is PackedScene or not scene.can_instantiate():
            printerr("ERROR: 장면을 열 수 없습니다. ", request.scene)
            quit(1)
            return
    for row in request.motions:
        var image = Image.load_from_file(row.file)
        if image == null or image.get_width() != row.width * row.durations.size() or image.get_height() != row.height:
            printerr("ERROR: 동작 시트의 크기를 확인하세요. ", row.file.get_file())
            quit(1)
            return
        var texture = ImageTexture.create_from_image(image)
        var frames = SpriteFrames.new()
        frames.set_animation_speed("default", 1)
        frames.set_animation_loop("default", row.loop)
        for cut in range(row.durations.size()):
            var atlas = AtlasTexture.new()
            atlas.atlas = texture
            atlas.region = Rect2(cut * row.width, 0, row.width, row.height)
            frames.add_frame("default", atlas, row.durations[cut] / 1000.0)
        var sprite = AnimatedSprite2D.new()
        sprite.sprite_frames = frames
        root.add_child(sprite)
        sprite.play()
        var visited = {}
        var ticks = ceil(row.durations.reduce(func(total, ms): return total + ms, 0) / 1000.0 * 1000) + 2
        for tick in range(ticks):
            visited[sprite.frame] = true
            if visited.size() == row.durations.size():
                break
            await process_frame
        if visited.size() != row.durations.size():
            printerr("ERROR: 동작의 모든 컷을 재생할 수 없습니다. ", row.file.get_file())
            quit(1)
            return
        sprite.queue_free()
    quit()
`

/** Find the consumers of the paths being adopted in the copy. */
export function migrationReplaySites(plan: MigrationPlan, entry: MigrationEntry): MigrationPlannedCheck[] {
  const dest = entry.source.destination
  if (dest.mode !== 'registered') return []
  const game = plan.source.root
  const dir = dest.registeredDir
  const id = basename(dir)
  const checks: MigrationPlannedCheck[] = []
  const source = entry.assetId ? `aixel:${plan.library.libraryId}/${entry.assetId}` : null
  const references = (raw: unknown): boolean => {
    if (typeof raw === 'string') return raw === id || raw === `asset:${id}` || raw === source
    if (Array.isArray(raw)) return raw.some(references)
    return isRecord(raw) && Object.values(raw).some(references)
  }
  function walk(parent: string) {
    for (const file of readdirSync(join(game, parent), { withFileTypes: true })) {
      if (file.name.startsWith('.')) continue
      const path = parent ? parent + '/' + file.name : file.name
      if (file.isDirectory()) {
        if (file.name !== 'node_modules' && path !== dir) walk(path)
        continue
      }
      if (!file.isFile()) continue
      if (file.name.endsWith('.tscn') && readFileSync(join(game, path), 'utf8').normalize('NFC').includes(`"res://${dir.normalize('NFC')}/`)) {
        checks.push({ check: 'game-replay', site: { originalPath: path } })
      }
      if (file.name === 'skill.json' && path.startsWith('assets/skills/')) {
        const skill = readSkill(game, basename(parent)).skill
        if (skill && (entry.source.kind === 'character' && skill.character === id ||
          entry.source.kind === 'effect' && skill.effects.some(item => item.effect === id))) {
          checks.push({ check: 'skill-replay', site: { originalPath: path } })
        }
      }
      const placement = file.name === 'placement.json' && basename(parent) === '05-map'
      const installedMap = file.name === 'map.json' && Boolean(parent) && join(game, parent) === registeredDirectory(game, basename(parent))
      if (placement || installedMap) {
        let raw: unknown
        try { raw = JSON.parse(readFileSync(join(game, path), 'utf8')) } catch { continue }
        if (isRecord(raw) && [raw.terrain, raw.terrains, raw.props, raw.tilesets, raw.wallSets, raw.walls,
          raw.heightFaces, raw.exits, raw.actors, raw.items].some(references)) {
          checks.push({ check: 'room-replay', site: { originalPath: path } })
        }
      }
    }
  }
  walk('')
  return checks
}

function verifyRoomAsset(room: RoomSnapshot, plan: MigrationPlan, entry: MigrationEntry, name: string) {
  const { placement } = room
  const ids = new Set([`asset:${name}`, `aixel:${plan.library.libraryId}/${entry.assetId}`])
  const links = placement.tilesets.filter(({ name: tile, upper, lower }) =>
    entry.source.kind === 'tileset' ? tile === name : entry.source.kind === 'material' && (ids.has(upper) || (lower !== null && ids.has(lower))))
  // Room terrain IDs are validated on load and override the tileset defaults when rendered.
  for (const { name: tile } of links) {
    if (!Object.hasOwn(room.tiles, tile)) throw new Error(`방의 ${tile} 타일셋과 지형 연결을 읽을 수 없습니다.`)
  }
  const kind = entry.source.kind
  const missing =
    kind === 'material' && placement.terrains.some(terrain => terrain.material === name) && !room.materials?.[name] ||
    kind === 'prop' && roomPropNames(placement).has(name) && !room.props[name] ||
    kind === 'character' && placement.actors.some(actor => actor.asset === name) && !room.actors[name] ||
    kind === 'item' && roomItemNames(placement).has(name) && !room.items?.[name] ||
    kind === 'wall' && usedWallNames(placement.walls, 'heightFaces' in placement ? placement.heightFaces : undefined).has(name) && !room.wallSets[name]
  if (missing) throw new Error(`방의 배치에서 ${name} 에셋을 읽을 수 없습니다.`)
}

function replayProblem(stderr: string) {
  const start = stderr.indexOf(replayStarted)
  const lines = (start < 0 ? stderr : stderr.slice(start + replayStarted.length)).split(/\r?\n/).map(line => line.trim())
  const index = lines.findIndex(line => /^(SCRIPT ERROR|ERROR):/.test(line))
  if (index < 0) return null
  const end = lines.findIndex((line, position) => position > index && /^(SCRIPT ERROR|ERROR):/.test(line))
  const location = lines.slice(index + 1, end < 0 ? undefined : end).find(line => /^(at:|\[0\])/.test(line))
  return [lines[index], location].filter(Boolean).join(' ')
}

async function godotReplay(godot: string, args: string[], timeout: number): Promise<string> {
  try { return (await exec(godot, args, { timeout })).stderr } catch (error) {
    const stderr = isRecord(error) && typeof error.stderr === 'string' ? error.stderr : ''
    const message = replayProblem(stderr)
    throw new Error(message ?? 'Godot에서 에셋 검사를 마치지 못했습니다.')
  }
}

export function migrationReplay(godot: string | null): MigrationReplay {
  return async (plan, entry, checks) => {
    const game = plan.source.root
    const dest = entry.source.destination
    if (dest.mode !== 'registered') return []
    const installed = dest.registeredDir
    const temp = await mkdtemp(join(tmpdir(), 'workbench-migration-replay-'))
    try {
      const script = join(temp, 'check.gd')
      const request = join(temp, 'check.json')
      await writeFile(script, replayScript)
      await writeFile(join(temp, 'project.godot'), 'config_version=5\n')
      const results = []
      const sceneProject = join(temp, 'scene-project')
      let imported = false
      for (const { check, site } of checks) {
        const row = { check, ...site }
        try {
          if (!godot || !existsSync(join(game, 'project.godot'))) throw new Error('게임 사본과 Godot 실행 경로를 확인하세요.')
          let character = entry.source.kind === 'character' ? getCharacter(game, basename(installed)) : null
          const scene = /\.(tscn|scn)$/i.test(site.originalPath) ? site.originalPath : null
          let motion = site.motion
          const pictures = new Set(Object.keys(entry.registration?.state === 'installed' ? entry.registration.files : {})
            .filter(file => /\.png$/i.test(file)).map(file => installed + '/' + file))
          if (check === 'room-replay' && !scene) {
            const folder = /\.json$/i.test(site.originalPath) ? dirname(site.originalPath) : site.originalPath
            const roomName = basename(basename(folder) === '05-map' ? dirname(folder) : folder)
            const room = inspectRoomLayout(game, roomName, basename(site.originalPath) === 'map.json' ? 'installed' : 'work')
            verifyRoomAsset(room, plan, entry, basename(installed))
          }
          const effects = new Set<string>()
          if (entry.source.kind === 'effect') effects.add(basename(installed))
          if (check === 'skill-replay') {
            const id = basename(/\.json$/i.test(site.originalPath) ? dirname(site.originalPath) : site.originalPath)
            const skill = readSkill(game, id)
            if (!skill.skill) throw new Error(skill.problem ?? '스킬을 열 수 없습니다.')
            if (character && skill.skill.character !== character.name) throw new Error('스킬이 가리키는 캐릭터가 다릅니다.')
            character ??= getCharacter(game, skill.skill.character)
            motion ??= skill.skill.motion
            const frames = character?.motions.find(item => item.name === motion)?.sheet.frameCount ?? 0
            if (Math.max(skill.skill.activeStart, skill.skill.activeEnd, skill.skill.hitFrame) > frames) {
              throw new Error('스킬이 가리키는 컷을 재생할 수 없습니다.')
            }
            for (const effect of skill.skill.effects) effects.add(effect.effect)
          }
          if (entry.source.kind === 'character' && !character) throw new Error('등록한 캐릭터를 게임에서 찾을 수 없습니다.')
          const motions = character?.motions.filter(item => !motion || item.name === motion)
            .map(({ file, sheet, fps, durations, loop }) => ({ file, width: sheet.frameWidth, height: sheet.frameHeight,
              durations: durations ?? Array.from({ length: sheet.frameCount }, () => 1000 / fps), loop: loop !== false })) ?? []
          if (character && !motions.length) throw new Error('재생할 캐릭터 동작을 찾을 수 없습니다.')
          for (const effect of effects) {
            const loaded = readEffect(game, effect)
            if (!loaded.effect || loaded.problem) throw new Error(loaded.problem ?? '스킬 이펙트를 열 수 없습니다.')
            for (const layer of effectLayers(loaded.effect)) {
              if (layer.style !== 'sheet') continue
              const { file, frameWidth, frameHeight, durations, loop } = layer.sheet
              motions.push({ file: loaded.dir + '/' + file, width: frameWidth, height: frameHeight, durations, loop })
            }
          }
          if (!motions.length && !pictures.size && !scene) throw new Error('재생할 그림이나 장면을 찾을 수 없습니다.')
          if (scene) {
            registrationPath(game, scene)
            if (!imported) {
              // Godot writes imports and may run project autoloads. Keep those writes off the migration copy.
              await cp(game, sceneProject, {
                recursive: true, mode: constants.COPYFILE_FICLONE,
                filter: path => path === game || (!['.git', '.godot', 'node_modules'].includes(basename(path)) && !lstatSync(path).isSymbolicLink())
              })
              await godotReplay(godot, ['--headless', '--path', sceneProject, '--editor', '--import'], 60_000)
              imported = true
            }
          }
          const absolute = (path: string) => registrationPath(game, path).path
          await writeFile(request, JSON.stringify({
            pictures: [...pictures].map(absolute), motions: motions.map(row => ({ ...row, file: absolute(row.file) })), scene
          }))
          const stderr = await godotReplay(godot, [
            '--headless', '--fixed-fps', '1000', '--path', scene ? sceneProject : temp, '--script', script, '--', request
          ], 20_000)
          // Startup can report errors from unrelated project autoloads before the replay runs.
          const start = stderr.indexOf(replayStarted)
          const reason = replayProblem(stderr)
          if (reason || start < 0) throw new Error(reason ?? 'Godot에서 에셋 검사를 시작하지 못했습니다.')
          results.push({ ...row, result: 'same' as const })
        } catch (error) {
          results.push({ ...row, result: 'unavailable' as const, message: (error instanceof Error ? error.message : String(error)).split(/\r?\n/, 1)[0] })
        }
      }
      return results
    } finally { await rm(temp, { recursive: true, force: true }) }
  }
}
