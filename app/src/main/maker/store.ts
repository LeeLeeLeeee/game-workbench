// MakeStore on files (architecture §4-1): <game>/art/make/<char>/ and _presets/. The app writes only its own files
// (spec.json, skeleton.json, skeleton-ref.png, style-ref.png, requests/, decisions.json, _presets/).
// The agent owns step results. The first design pick can refresh the status file's manifest hash before pixel work.
import { PNG } from 'pngjs'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync, type Dirent } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import {
  SKETCH_MAX_BYTES,
  SKETCH_REF_FILE,
  STYLE_REF_FILE,
  emptyDecisions,
  isSketchHash,
  parseDecisions,
  parseManifest,
  parseGameMake,
  parsePose,
  parsePresetShape,
  parseSpec,
  parseStatus,
  sketchPath,
  type CharacterSpecFile,
  type DecisionsFile,
  type ManifestFile,
  type PresetFile
} from '../../shared/maker/files'
import type { Result } from '../../shared/maker/result'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { CHAR_NAME } from '../../shared/maker/spec'
import { writeJsonAtomic } from '../workbench'
import { registrationBytes } from '../assets/registrationOutput'
import { registeredBasePicture, styleRefOptions } from '../assets/scan'
import { readAssetInfo } from '../assets/layout'
import { registeredDirectory } from '../assets/registeredDirectory'
import { characterPalette, readPaletteFile } from './palette'
import { stickFigurePng } from './stickFigurePng'
import { replaceMakerFiles, writeSkeletonChangeFiles } from './skeletonChangeFiles'
import { readWeaponScale } from './weaponScale'
import type { MakeStore } from './ports'
import { realInside, resolveInside, within } from '../infra/pathGuard'
import { jsonBytes, sha256 } from '../infra/jsonStore'

type MakeFileStore = MakeStore & {
  writeDesignPick(char: string, choice: string, decisions: DecisionsFile,
    renderPixel: (spec: CharacterSpecFile, manifest: ManifestFile) => string | undefined): string[] | null
}

export function makeDir(gamePath: string): string {
  return resolve(gamePath, 'art', 'make')
}

/** Parsed file, null when missing. Unreadable JSON or a wrong shape throws with `<name>: <reason>`. */
function readFile<T>(file: string, name: string, parse: (v: unknown) => Result<T>, onRead?: (bytes: Buffer) => void): T | null {
  if (!existsSync(file)) return null
  let raw: unknown
  let bytes: Buffer
  try {
    bytes = readFileSync(file)
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new Error(`${name}: JSON으로 읽을 수 없습니다.`)
  }
  const r = parse(raw)
  if (!r.ok) throw new Error(`${name}: ${r.problems.map((p) => p.message).join(' ')}`)
  onRead?.(bytes)
  return r.value
}

function subfolders(dir: string, entries: (dir: string) => Dirent[]): string[] {
  if (!existsSync(dir)) return []
  return entries(dir)
    .filter((entry) => entry.isDirectory() && CHAR_NAME.test(entry.name))
    .map((entry) => entry.name)
    .sort()
}

export function writeBytesAtomic(file: string, png: Buffer): void {
  const tmp = `${file}.${randomBytes(12).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, png, { flag: 'wx' })
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, { force: true })
  }
}

export function createMakeStore(gamePath: string, onStatusRead?: (char: string, bytes: Buffer) => void,
  entries = (dir: string) => readdirSync(dir, { withFileTypes: true })): MakeFileStore {
  const root = makeDir(gamePath)
  const presets = join(root, '_presets')
  /** Only a valid name becomes a path, so nothing can leave art/make. */
  const dir = (char: string): string => {
    if (!CHAR_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
    return join(root, char)
  }
  /** An existing path inside the character folder, symlinks resolved; null otherwise. */
  const inside = (char: string, relPath: string): string | null => {
    const base = dir(char)
    const file = resolve(base, relPath)
    if (!within(file, base, false) || !existsSync(file)) return null
    return realInside(file, base) ? file : null
  }

  const roomFile = (char: string, file: string, mustBeFile = false): string => {
    const base = dir(char)
    if (!realInside(base, gamePath)) throw new Error('낙서 파일은 게임 폴더 안에 있어야 합니다.')
    return resolveInside(base, file, { mustBeFile, label: '낙서 파일' })
  }

  const store: MakeFileStore = {
    readRoomDoodleFile: (char, file) => readFileSync(roomFile(char, file, true)),
    writeRoomDoodleFile(char, file, bytes) {
      const path = roomFile(char, file)
      mkdirSync(dirname(path), { recursive: true })
      writeBytesAtomic(path, bytes)
    },
    nextRoomDoodleRevision(char) {
      const folder = roomFile(char, '.room-doodle')
      if (!existsSync(folder)) return 1
      let revision = 0
      for (const file of readdirSync(folder)) {
        const match = /^rev-(\d+)\.json$/.exec(file)
        if (match && Number.isSafeInteger(Number(match[1]))) revision = Math.max(revision, Number(match[1]))
      }
      if (revision === Number.MAX_SAFE_INTEGER) throw new Error('낙서 판 번호를 더 늘릴 수 없습니다.')
      return revision + 1
    },
    listChars: () => subfolders(root, entries),
    listRegisteredMapMaterials: () => subfolders(dirname(registeredDirectory(gamePath, 'room')), entries),
    // The registered folders the room editor lists (roomResources): a prop is one with prop.json.
    listRegisteredProps() {
      const root = dirname(registeredDirectory(gamePath, 'room'))
      if (!existsSync(root)) return []
      return readdirSync(resolveInside(gamePath, relative(gamePath, root), { allowSymlink: true }), { withFileTypes: true }).flatMap((entry) => {
        if (!entry.isDirectory() || !ASSET_NAME.test(entry.name) || !existsSync(join(root, entry.name, 'prop.json'))) return []
        return [{ name: entry.name, title: readAssetInfo(join(root, entry.name)).displayName ?? entry.name }]
      })
    },
    readRegisteredMapMaterial(name, file) {
      const source = join(registeredDirectory(gamePath, name), file)
      return registrationBytes(gamePath, relative(gamePath, source).split(sep).join('/'))
    },
    readSpec: (char) => readFile(join(dir(char), 'spec.json'), 'spec.json', parseSpec),
    writeSpec: (char, spec) => writeJsonAtomic(join(dir(char), 'spec.json'), spec),
    specSha256: (char) => createHash('sha256').update(readFileSync(join(dir(char), 'spec.json'))).digest('hex'),
    writeSketch(char, sha256, png) {
      if (!isSketchHash(sha256)) throw new Error('내 그림의 내용 지문이 올바르지 않습니다.')
      const base = dir(char)
      if (!realInside(base, gamePath)) throw new Error('캐릭터 폴더는 게임 폴더 안에 있어야 합니다.')
      const folder = resolveInside(base, '.sketch', { label: '내 그림 폴더' })
      mkdirSync(folder, { recursive: true })
      const file = resolveInside(base, sketchPath(sha256), { label: '내 그림 파일' })
      writeBytesAtomic(file, png)
    },
    readSketch(char, draftHash) {
      if (draftHash !== undefined && !isSketchHash(draftHash)) return null
      try {
        const base = dir(char)
        if (!realInside(base, gamePath)) return null
        const file = resolveInside(base, draftHash === undefined ? SKETCH_REF_FILE : sketchPath(draftHash), {
          mustBeFile: true, label: '내 그림 파일'
        })
        const bytes = Buffer.alloc(SKETCH_MAX_BYTES + 1)
        const fd = openSync(file, 'r')
        try {
          let read = 0
          while (read < bytes.length) {
            const count = readSync(fd, bytes, read, bytes.length - read, null)
            if (count === 0) break
            read += count
          }
          return read > 0 && read <= SKETCH_MAX_BYTES ? bytes.subarray(0, read) : null
        } finally {
          closeSync(fd)
        }
      } catch {
        return null
      }
    },
    writeSkeleton(char, skeleton, ref, scale) {
      writeJsonAtomic(join(dir(char), 'skeleton.json'), skeleton)
      writeFileSync(join(dir(char), 'skeleton-ref.png'), stickFigurePng(ref, scale))
    },
    readManifest: (char) => readFile(join(dir(char), 'requests', 'manifest.json'), 'requests/manifest.json', parseManifest),
    writeSkeletonChange(char, files) {
      const base = dir(char)
      if (!realInside(base, gamePath)) throw new Error('캐릭터 폴더는 게임 폴더 안에 있어야 합니다.')
      writeSkeletonChangeFiles(base, files)
    },
    writeDesignPick(char, choice, decisions, renderPixel) {
      const spec = store.readSpec(char)
      if (!spec || (spec.kind !== undefined && spec.kind !== 'character') || !spec.criteria.palette.fromDesign) {
        store.writeDecisions(char, decisions)
        return null
      }
      const base = dir(char)
      if (!realInside(base, gamePath)) throw new Error('캐릭터 폴더는 게임 폴더 안에 있어야 합니다.')
      const expected = new Map<string, Buffer>()
      const read = <T>(file: string, parse: (value: unknown) => Result<T>): T | null =>
        readFile(resolveInside(base, file, { label: '디자인 확정 파일' }), file, parse, bytes => expected.set(file, bytes))
      const status = read('status.json', parseStatus)
      const pixel = status?.steps['02-pixel']
      const previous = read('decisions.json', parseDecisions)
      if (!previous || decisions.decisions.length !== previous.decisions.length + 1
        || !previous.decisions.every((decision, i) => decision.id === decisions.decisions[i].id)) {
        throw new Error('확정 기록이 바뀌었습니다. 후보를 다시 확인하세요.')
      }
      if (!pixel || pixel.state !== 'pending' || pixel.attempt !== 1 || pixel.startedAt !== null
        || previous.decisions.some(decision => decision.step === '01-design' && decision.kind === 'pick')) {
        store.writeDecisions(char, decisions)
        return null
      }
      const currentSpec = read('spec.json', parseSpec)
      const manifest = read('requests/manifest.json', parseManifest)
      const specBytes = expected.get('spec.json')
      const manifestBytes = expected.get('requests/manifest.json')
      const rawStatus: unknown = JSON.parse(expected.get('status.json')?.toString('utf8') ?? 'null')
      if (!currentSpec || (currentSpec.kind !== undefined && currentSpec.kind !== 'character')
        || !currentSpec.criteria.palette.fromDesign || !manifest || !specBytes || !manifestBytes || !isRecord(rawStatus)
        || manifest.specSha256 !== sha256(specBytes) || status?.manifestSha256 !== sha256(manifestBytes)) {
        throw new Error('캐릭터 기준이나 요청이 바뀌었습니다. 다시 열고 시도하세요.')
      }
      const design = store.readImage(char, choice)
      const colors = design ? characterPalette(design) : []
      if (!colors.length) throw new Error('후보에서 팔레트 색을 읽지 못했습니다. 다른 디자인을 고르세요.')
      const nextSpec = { ...currentSpec, criteria: { ...currentSpec.criteria, palette: { file: null, colors } } }
      const nextSpecBytes = jsonBytes(nextSpec)
      const nextManifest = { ...manifest, specSha256: sha256(nextSpecBytes) }
      const nextManifestBytes = jsonBytes(nextManifest)
      const request = manifest.steps.find(step => step.id === '02-pixel')
      const markdown = renderPixel(nextSpec, nextManifest)
      if (!request || markdown === undefined) throw new Error('02 픽셀 요청을 찾지 못했습니다.')
      replaceMakerFiles(base, [
        ['spec.json', nextSpecBytes],
        [request.file, Buffer.from(markdown)],
        ['requests/manifest.json', nextManifestBytes],
        ['status.json', jsonBytes({ ...rawStatus, manifestSha256: sha256(nextManifestBytes) })],
        ['decisions.json', jsonBytes(decisions)]
      ], expected)
      return colors
    },
    writeRequests(char, manifest, markdown, sketch) {
      const base = dir(char)
      if (sketch !== undefined && !realInside(base, gamePath)) throw new Error('내 그림 폴더는 게임 폴더 안에 있어야 합니다.')
      const requests = join(base, 'requests')
      const manifestFile = join(requests, 'manifest.json')
      mkdirSync(requests, { recursive: true })
      for (const [file, text] of Object.entries(markdown)) writeFileSync(join(base, file), text, 'utf8')
      if (sketch === undefined) {
        writeJsonAtomic(manifestFile, manifest)
        return
      }

      const file = join(base, SKETCH_REF_FILE)
      const previous = lstatSync(file, { throwIfNoEntry: false })
      if (previous && !previous.isFile() && !previous.isSymbolicLink()) throw new Error('내 그림 첨부 경로가 파일이 아닙니다.')
      const backup = previous ? `${file}.${randomBytes(12).toString('hex')}.tmp` : null
      // Keep the old attachment until the manifest commits, so rollback also works when the disk is full.
      if (backup !== null) renameSync(file, backup)
      let attached = false
      try {
        if (sketch !== null) {
          writeBytesAtomic(file, sketch)
          attached = true
        }
        writeJsonAtomic(manifestFile, manifest)
      } catch (error) {
        if (backup !== null) renameSync(backup, file)
        else if (attached) rmSync(file, { force: true })
        throw error
      }
      if (backup !== null) {
        try { rmSync(backup) } catch (error) { console.warn('이전 내 그림 첨부를 지우지 못했습니다.', error) }
      }
    },
    writeDirectionRefs(char, refs, scale) {
      for (const { file, ref } of refs) {
        mkdirSync(dirname(join(dir(char), file)), { recursive: true })
        writeFileSync(join(dir(char), file), stickFigurePng(ref, scale))
      }
    },
    readMaterialTile(char, tileSize) {
      const image = store.readImage(char, 'tiles.png')
      if (!image) return null
      try {
        const source = PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'))
        if (source.height !== tileSize || source.width < tileSize || source.width % tileSize !== 0) return null
        const tile = new PNG({ width: tileSize, height: tileSize })
        PNG.bitblt(source, tile, 0, 0, tileSize, tileSize, 0, 0)
        return `data:image/png;base64,${PNG.sync.write(tile).toString('base64')}`
      } catch { return null }
    },
    writeTileReferences(char, refs, scale) {
      for (const file of ['upper-ref.png', 'lower-ref.png']) {
        if (!refs.some((ref) => ref.file === file)) rmSync(join(dir(char), file), { force: true })
      }
      for (const { file, image } of refs) {
        const source = PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'))
        const result = new PNG({ width: source.width * scale, height: source.height * scale })
        for (let y = 0; y < result.height; y++) {
          for (let x = 0; x < result.width; x++) {
            const from = (Math.floor(y / scale) * source.width + Math.floor(x / scale)) * 4
            source.data.copy(result.data, (y * result.width + x) * 4, from, from + 4)
          }
        }
        writeFileSync(join(dir(char), file), PNG.sync.write(result))
      }
    },
    readStatus: (char) => readFile(join(dir(char), 'status.json'), 'status.json', parseStatus, bytes => onStatusRead?.(char, bytes)),
    readDecisions: (char) => readFile(join(dir(char), 'decisions.json'), 'decisions.json', parseDecisions) ?? emptyDecisions(char),
    writeDecisions(char, file) {
      const path = join(dir(char), 'decisions.json')
      if (store.readSpec(char)?.kind !== 'map') {
        writeJsonAtomic(path, file)
        return
      }
      const latest = readFile(path, 'decisions.json', parseDecisions)
      if (latest === null) {
        writeJsonAtomic(path, file)
        return
      }
      if (!latest.decisions.every((decision, i) => decision.id === file.decisions[i]?.id)
          || file.decisions.length > latest.decisions.length + 1) {
        throw new Error('다른 곳에서 결정이 저장되었습니다. 작업을 다시 열고 시도하세요.')
      }
      if (file.decisions.length === latest.decisions.length) {
        if (JSON.stringify(file.decisions) === JSON.stringify(latest.decisions)) return
        throw new Error('다른 곳에서 결정이 저장되었습니다. 작업을 다시 열고 시도하세요.')
      }
      const added = file.decisions[latest.decisions.length]
      writeJsonAtomic(path, { ...latest, decisions: [...latest.decisions, added] })
    },
    listPresets(): PresetFile[] {
      if (!existsSync(presets)) return []
      return readdirSync(presets)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .flatMap((f) => {
          try {
            const preset = readFile(join(presets, f), f, parsePresetShape)
            return preset === null ? [] : [preset]
          } catch {
            return []
          }
        })
    },
    writePreset: (preset) => writeJsonAtomic(join(presets, `${preset.name}.json`), preset),
    readGame: () => readFile(join(root, '_game.json'), '_game.json', parseGameMake),
    writeGame: (file) => writeJsonAtomic(join(root, '_game.json'), file),
    listPoses() {
      const dir = join(presets, 'poses')
      if (!existsSync(dir)) return []
      return readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .flatMap((f) => {
          try {
            const pose = readFile(join(dir, f), f, parsePose)
            return pose === null ? [] : [pose]
          } catch {
            return []
          }
        })
    },
    writePose: (pose) => writeJsonAtomic(join(presets, 'poses', `${pose.name}.json`), pose),
    readImage(char, relPath) {
      const base = dir(char)
      const file = resolve(base, relPath)
      if (dirname(file) === join(base, '.sketch')) {
        const hash = basename(file, '.png')
        if (!isSketchHash(hash) || file !== join(base, sketchPath(hash))) return null
        const png = store.readSketch(char, hash)
        return png !== null && sha256(png) === hash ? `data:image/png;base64,${png.toString('base64')}` : null
      }
      if (!within(file, base, false) || !file.toLowerCase().endsWith('.png') || !existsSync(file)) return null
      if (!realInside(file, base)) return null
      return `data:image/png;base64,${readFileSync(file).toString('base64')}`
    },
    readJson(char, relPath) {
      const base = dir(char)
      const file = resolve(base, relPath)
      if (!within(file, base, false) || !file.toLowerCase().endsWith('.json') || !existsSync(file)) return null
      if (!realInside(file, base)) return null
      try {
        return JSON.parse(readFileSync(file, 'utf8')) as unknown
      } catch {
        return null
      }
    },
    readPalette: (file) => readPaletteFile(gamePath, file),
    listFiles(char, relDir) {
      const folder = inside(char, relDir)
      if (folder === null) return []
      try {
        const base = dir(char)
        return readdirSync(folder, { withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => relative(base, join(folder, entry.name)).split(sep).join('/'))
          .sort()
      } catch {
        return []
      }
    },
    readText(char, relPath, max) {
      if (!relPath.toLowerCase().endsWith('.md')) return null
      const file = inside(char, relPath)
      if (file === null) return null
      // Only the first bytes are read: a diagnosis can be long, and the screen shows a part of it.
      const fd = openSync(file, 'r')
      try {
        const bytes = Buffer.alloc(max * 4 + 4)
        const read = readSync(fd, bytes, 0, bytes.length, 0)
        const text = bytes.subarray(0, read).toString('utf8')
        const chars = [...text]
        return chars.length > max ? { text: chars.slice(0, max).join(''), truncated: true } : { text, truncated: false }
      } finally {
        closeSync(fd)
      }
    },
    readWeaponScale: (name) => readWeaponScale(gamePath, name),
    listStyleRefs: () => styleRefOptions(gamePath),
    readStyleRef(name) {
      const file = registeredBasePicture(gamePath, name)
      return file === null ? null : `data:image/png;base64,${readFileSync(file).toString('base64')}`
    },
    writeStyleRef(char, image) {
      const file = join(dir(char), STYLE_REF_FILE)
      if (image === null) {
        rmSync(file, { force: true })
        return
      }
      writeFileSync(file, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))
    }
  }
  return store
}
