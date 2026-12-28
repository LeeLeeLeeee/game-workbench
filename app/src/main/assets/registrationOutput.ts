import { lstatSync, readFileSync, readdirSync, realpathSync, type Dirent } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { directionInfo } from '../../shared/maker/directions'
import { parseSpec } from '../../shared/maker/files'
import { KIND_POLICY, type ReadyAssetKind } from '../../shared/maker/kinds'
import { MAP_GROUND_MOTION, readMapPictures } from '../../shared/maker/map'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'

export const OUTPUT_CONTRACT_VERSION = 1
const staticRegistrationKinds = ['material', 'map', 'tileset', 'item', 'prop', 'wall'] as const satisfies readonly ReadyAssetKind[]
export const hasStaticRegistration = (kind: ReadyAssetKind | undefined): kind is typeof staticRegistrationKinds[number] =>
  staticRegistrationKinds.some(registered => registered === kind)
export const isStaticRegistrationStep = (step: string) => step === '06-poses' || step === '07-directions' || staticRegistrationKinds.some(kind => KIND_POLICY[kind].finishStepId === step)
export const hasV2Registration = (kind: ReadyAssetKind | undefined, step?: string): kind is ReadyAssetKind =>
  hasStaticRegistration(kind) || (kind === 'character' && (step === '04-touch' || step === '06-parts' || step === '07-directions'))
export const WALL_EXPORTS: readonly string[] = ['walls.png', 'walls-low.png', 'wall.json']
export const TILESET_VARIANTS = 'variants.png'
export const MAP_EXPORTS = ['map.json', 'map-ground.png', 'map-preview.png'] as const
export const REGISTRATION_MARKER = '.workbench-registration'
export const safeRegistrationPath = (value: unknown): value is string =>
  typeof value === 'string' && value.split('/').every(part => part !== '' && part !== '.' && part !== '..' && !/[\\:\u0000-\u001f]/.test(part))

const reservedContractNames = new Set([REGISTRATION_MARKER, '.workbench'])

export function contractPathProblem(path: string): string | undefined {
  if (path.split('/').some(part => reservedContractNames.has(part.normalize('NFC').toLowerCase()))) {
    return `앱 전용 이름이 등록 계약 경로에 있습니다: ${path}`
  }
}

function pathSpelling(name: string) {
  return name.normalize('NFC').toLowerCase()
}

type DirectoryListing = { entries: Dirent[]; names: Map<string, string[]> }
let directoryListing: { game: string; read: (path: string) => DirectoryListing } | undefined

/** Share directory listings during one synchronous query. Path stats and file contents are still read live. */
export function withRegistrationDirectoryListing<T>(game: string, inspect: (entries: (path: string) => Dirent[]) => T): T {
  const previous = directoryListing
  if (previous?.game === game) return inspect(path => previous.read(realpathSync(path)).entries)
  const listings = new Map<string, DirectoryListing>()
  function read(path: string) {
    const cached = listings.get(path)
    if (cached) return cached
    const entries = readdirSync(path, { withFileTypes: true })
    const names = new Map<string, string[]>()
    for (const { name } of entries) {
      const key = pathSpelling(name)
      const siblings = names.get(key)
      if (siblings) siblings.push(name)
      else names.set(key, [name])
    }
    const listing = { entries, names }
    listings.set(path, listing)
    return listing
  }
  try {
    directoryListing = { game, read }
    return inspect(path => read(realpathSync(path)).entries)
  } finally {
    directoryListing = previous
  }
}

/** Inspect from the game root, rejecting symlinks and alternate spellings on case-insensitive filesystems. */
export function registrationPath(game: string, relative: string) {
  if (!safeRegistrationPath(relative)) throw new Error(`등록 경로가 올바르지 않습니다: ${relative}`)
  let path = realpathSync(game)
  const listing = directoryListing?.game === game ? directoryListing : undefined
  let stat: ReturnType<typeof lstatSync> | undefined = lstatSync(path)
  for (const part of relative.split('/')) {
    const parent = path
    path = join(path, part)
    if (!stat) continue
    if (!stat.isDirectory()) throw new Error(`등록 경로의 부모가 폴더가 아닙니다: ${parent}`)
    const spelling = pathSpelling(part)
    const matches = listing ? listing.read(parent).names.get(spelling) ?? []
      : readdirSync(parent).filter(name => pathSpelling(name) === spelling)
    if (matches.some(name => name !== part)) {
      // macOS may decompose a name while storing it. NFC-equivalent names on that volume
      // are usable when there is exactly one and the requested path resolves to it.
      if (matches.length !== 1 || matches[0].normalize('NFC') !== part.normalize('NFC') ||
          !lstatSync(path, { throwIfNoEntry: false })) {
        throw new Error(`등록 경로와 이름이 겹칩니다: ${path}`)
      }
    }
    stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) throw new Error(`등록 경로에 바로가기가 있습니다: ${path}`)
  }
  return { path, stat }
}

export function emptyRegistrationDirectory({ path, stat }: ReturnType<typeof registrationPath>) {
  const empty = (folder: string): boolean => readdirSync(folder, { withFileTypes: true })
    .every(entry => entry.isDirectory() && empty(join(folder, entry.name)))
  return !stat || (stat.isDirectory() && empty(path))
}

export function registrationBytes(game: string, relative: string): Buffer | null {
  const { path, stat } = registrationPath(game, relative)
  if (!stat) return null
  if (!stat.isFile()) throw new Error(`일반 파일이 아닙니다: ${path}`)
  return readFileSync(path)
}

export function readImage(bytes: Buffer | null | undefined, path: string) {
  if (!bytes) throw new Error(`PNG를 찾을 수 없습니다: ${path}`)
  try { return PNG.sync.read(bytes) }
  catch { throw new Error(`PNG를 읽을 수 없습니다: ${path}`) }
}

export function registrationHash(game: string, relative: string): string | null {
  const bytes = registrationBytes(game, relative)
  return bytes === null ? null : sha256(bytes)
}

export function registrationJson(game: string, relative: string): unknown {
  const bytes = registrationBytes(game, relative)
  return bytes === null ? undefined : JSON.parse(bytes.toString('utf8'))
}

export function hasTilesetVariants(metadata: unknown): metadata is Record<string, unknown> {
  return isRecord(metadata) && Object.hasOwn(metadata, 'variants')
}

export function validateTilesetVariants(metadata: unknown, read: () => { width: number; height: number }) {
  if (!hasTilesetVariants(metadata)) return
  const { variants, tileWidth, tileHeight } = metadata
  const validCount = (count: unknown): count is number =>
    typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= 5
  if (!isRecord(variants) || variants.file !== TILESET_VARIANTS ||
      !validCount(variants.upper) || !validCount(variants.lower) || variants.upper + variants.lower === 0 ||
      typeof tileWidth !== 'number' || typeof tileHeight !== 'number') {
    throw new Error('tileset.json의 variants에 variants.png와 위·아래 타일 수를 확인하세요.')
  }
  const width = tileWidth * (variants.upper + variants.lower)
  const image = read()
  if (image.width !== width || image.height !== tileHeight) {
    throw new Error(`variants.png의 크기가 tileset.json과 다릅니다. 필요: ${width}×${tileHeight}, 실제: ${image.width}×${image.height}`)
  }
}

export type OutputRole = 'output' | 'editor' | 'rig' | 'part' | 'layer' | 'reference'
type ContractPath = { path: string; source: string; role: OutputRole }
export type RegistrationOutput = ContractPath & { sha256: string | null }
export type RegistrationContract = { files: RegistrationOutput[]; issues: string[] }

function motionPosePaths(motion: unknown): string[] {
  if (!isRecord(motion) || motion.keyPoses === undefined) return []
  const pose = motion.keyPoses
  if (!isRecord(pose) || !safeRegistrationPath(pose.file) || !/\.png$/i.test(pose.file)) {
    throw new Error('asset.json의 keyPoses.file에 일반 PNG 경로가 필요합니다.')
  }
  return [pose.file]
}

export function posePaths(manifest: unknown): string[] {
  if (!isRecord(manifest) || !isRecord(manifest.motions)) return []
  return Object.values(manifest.motions).flatMap(motionPosePaths)
}

export function otherMotionSheets(manifest: unknown, makeMotions: readonly string[]) {
  if (!isRecord(manifest) || !isRecord(manifest.motions)) return new Set<string>()
  return new Set(Object.entries(manifest.motions).filter(([name]) => !makeMotions.includes(name))
    .flatMap(([name, motion]) => [`${name}.png`, ...motionPosePaths(motion)])
    .map(path => path.normalize('NFC').toLowerCase()))
}

export function registrationMotionPaths(game: string, dir: string, motions: readonly string[], ...manifests: unknown[]) {
  const names = new Set(motions.map(pathSpelling))
  const poses = new Set<string>()
  for (const manifest of manifests) {
    if (!isRecord(manifest) || !isRecord(manifest.motions)) continue
    for (const name of Object.keys(manifest.motions)) names.add(pathSpelling(name))
    for (const path of posePaths(manifest)) poses.add(pathSpelling(path))
  }
  const { path, stat } = registrationPath(game, dir)
  const pngs = stat?.isDirectory() ? readdirSync(path, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.png$/i.test(entry.name))
    .map(entry => pathSpelling(entry.name.slice(0, -4))) : []
  const possibleBases = new Set([...names, ...pngs])
  for (const name of pngs) {
    const base = name.replace(/_(?:n|albedo)$/, '')
    if (base !== name && possibleBases.has(base)) continue
    if (!poses.has(name + '.png')) names.add(name)
  }
  const reserved = new Map<string, string>()
  for (const name of names) {
    for (const suffix of ['', '_n', '_albedo']) reserved.set(name + suffix + '.png', name)
  }
  return reserved
}

export function referenceMotionConflict(game: string, maker: string, dir: string, path: string, motions: ReadonlyMap<string, string>) {
  const motion = motions.get(pathSpelling(path))
  if (motion === undefined) return
  const leaf = path.split('/').at(-1)!
  for (let i = 1; i <= 10; i++) {
    const example = `references/${motion}${i === 1 ? '' : '-' + i}/${leaf}`
    try {
      if ([maker, dir].every(root => !registrationPath(game, root + '/' + example).stat)) {
        return `다른 동작의 PNG와 경로가 겹칩니다: ${dir}/${path}. 선택 자세를 ${example}에 저장하고 asset.json의 keyPoses.file을 바꾸세요.`
      }
    } catch {
      // An existing link or differently spelled path occupies the suggested name.
    }
  }
  return `다른 동작의 PNG와 경로가 겹칩니다: ${dir}/${path}. 비어 있는 references/ 하위 경로에 선택 자세를 저장하세요.`
}

export function characterMotionSheets(game: string, dir: string) {
  const { path, stat } = registrationPath(game, dir)
  if (!stat) return []
  return readdirSync(path, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.png') && !entry.name.endsWith('_n.png'))
    .map(entry => entry.name.slice(0, -4).normalize('NFC'))
    .filter(motion => motion !== '기준그림').sort()
}

export function characterMotionNames(layout: unknown, sheets: readonly string[]) {
  const motions = isRecord(layout) && layout.version === 1 && isRecord(layout.motions) ? Object.keys(layout.motions) : []
  return [...new Set([...motions, ...sheets])].filter(name => name !== '기준그림').sort()
}

export function characterBasisProblem(motions: readonly string[]) {
  return motions.length ? `기준 그림이 바뀌어 다시 넣을 수 없습니다. 영향받는 동작은 ${motions.join(', ')}입니다.` : undefined
}

export function changedPngPixels(current: Buffer, next: Buffer): number | null | undefined {
  try {
    const before = PNG.sync.read(current)
    const after = PNG.sync.read(next)
    if (before.width !== after.width || before.height !== after.height) return null
    let changed = 0
    for (let offset = 0; offset < before.data.length; offset += 4) {
      if (before.data.readUInt32LE(offset) !== after.data.readUInt32LE(offset)) changed++
    }
    return changed
  } catch {
    return undefined
  }
}

export const CHARACTER_RIG = '06-parts/rig.json'

export function rigPartNames(rig: unknown) {
  if (!isRecord(rig) || !Array.isArray(rig.slots) || !rig.slots.length) {
    throw new Error(`${CHARACTER_RIG}에서 슬롯을 읽을 수 없습니다.`)
  }
  const parts = new Set<string>()
  for (const slot of rig.slots) {
    if (isRecord(slot) && slot.part === null) continue
    if (!isRecord(slot) || !safeRegistrationPath(slot.part) || slot.part.includes('/') || contractPathProblem(slot.part)) {
      throw new Error(`${CHARACTER_RIG}의 slots[].part를 확인하세요.`)
    }
    parts.add(slot.part)
  }
  return [...parts]
}

export function outputContract(
  game: string, maker: string, asset: string, kind: ReadyAssetKind,
  final: { id: string; state: string; outputs: readonly { file: string }[] },
  readManifest: () => unknown = () => registrationJson(game, `${maker}/asset.json`),
  mapGround = final.outputs.some(output => output.file === 'map-ground.png'),
  readRig: () => unknown = () => registrationJson(game, `${maker}/${CHARACTER_RIG}`),
  readHash: (source: string) => string | null = source => registrationHash(game, `${maker}/${source}`)
): RegistrationContract {
  const paths = new Map<string, ContractPath>()
  const issues: string[] = []
  const add = (path: string, role: OutputRole = 'output', source = path) => {
    if (!paths.has(path)) paths.set(path, { path, source, role })
  }
  const { id } = final
  if (final.state !== 'done' || !final.outputs.length) issues.push(`확정한 출력 목록이 없습니다: ${id}`)
  try {
    let characterStep = id
    if (kind === 'character' && id === '07-directions') {
      const parsed = parseSpec(registrationJson(game, maker + '/spec.json'))
      const spec = parsed.ok && parsed.value.kind === 'character' ? parsed.value : null
      const directions = spec && directionInfo(spec)
      if (!spec || !directions) throw new Error('방향 그림 제작 설정을 확인하세요.')
      characterStep = spec.parts === false ? '04-touch' : '06-parts'
      const confirmed = new Set(final.outputs.map(output => output.file))
      for (const dir of directions.draw) {
        const png = `07-directions/${dir}.png`
        const editor = `07-directions/${dir}.aseprite`
        for (const file of [png, editor]) {
          if (!confirmed.has(file)) issues.push(`${id}에서 다시 확정할 파일: ${file}`)
        }
        add(`기준그림-${dir}.png`, 'output', png)
        add(editor, 'editor')
      }
    }
    if (kind === 'character' && characterStep === '04-touch') {
      add('기준그림.png', 'output', '04-touch/base.png')
      add('04-touch/base.aseprite', 'editor')
    } else if (kind === 'character' && characterStep === '06-parts') {
      add('기준그림.png', 'output', '06-parts/recompose.png')
      add(CHARACTER_RIG, 'rig')
      add(`06-parts/${asset}.aseprite`, 'editor')
      for (const part of rigPartNames(readRig())) {
        add(`06-parts/parts/${part}.json`, 'part')
        add(`06-parts/layers/${part}.png`, 'layer')
      }
    } else if (kind === 'item' && id === '06-poses') {
      add(`${asset}.png`)
      add(`${asset}.aseprite`, 'editor')
      for (const file of ['item.json', `${asset}.poses.png`, `${asset}-poses.aseprite`]) {
        const source = `06-poses/${file}`
        if (!final.outputs.some(output => output.file === source)) issues.push(`${id}에서 다시 확정할 파일: ${source}`)
        add(file, file.endsWith('.aseprite') ? 'editor' : 'output', source)
      }
    } else if (kind === 'character' || id !== KIND_POLICY[kind].finishStepId) {
      throw new Error(`종류와 마지막 제작 단계가 일치하지 않습니다: ${kind}, ${id}`)
    } else if (kind === 'item' || kind === 'prop') {
      add(`${asset}.png`)
      add(`${kind}.json`)
      add(`${asset}.aseprite`, 'editor')
    } else if (kind === 'material' || kind === 'tileset') {
      add('tiles.png')
      if (kind === 'tileset') add('lower.png')
      add(`${kind}.json`)
      if (kind === 'tileset') {
        add('tiles.aseprite', 'editor')
        if (hasTilesetVariants(registrationJson(game, maker + '/tileset.json'))) add(TILESET_VARIANTS)
      }
    } else if (kind === 'wall') {
      const confirmed = new Set(final.outputs.map(output => output.file))
      for (const file of WALL_EXPORTS) {
        if (!confirmed.has(file)) issues.push(`${id}에서 다시 확정할 파일: ${file}`)
        add(file)
      }
    } else if (kind === 'map') {
      for (const file of MAP_EXPORTS) {
        if (file !== 'map-ground.png' || mapGround) add(file)
      }
      const map = registrationJson(game, maker + '/map.json')
      // The water blocks travel only with the map that places them.
      if (isRecord(map) && isRecord(map.ground) && map.ground.motion !== undefined) add(MAP_GROUND_MOTION)
      if (isRecord(map) && (map.version === 2 || map.version === 3 || map.version === 4)) {
        const pictures = readMapPictures(map.pictures)
        if (!pictures) throw new Error('map.json의 방 그림 배치를 읽을 수 없습니다.')
        for (const { file } of pictures) add(file, 'output', '05-map/' + file)
      }
    }
    if (kind !== 'map' && kind !== 'wall') for (const file of posePaths(readManifest())) add(file, 'reference')
  } catch (error) {
    issues.push(String(error))
  }
  const files = [...paths.values()].map(file => {
    let hash: string | null = null
    const problem = contractPathProblem(file.path) ?? contractPathProblem(file.source)
    if (problem) {
      issues.push(problem)
      return { ...file, sha256: hash }
    }
    try {
      hash = readHash(file.source)
      if (hash !== null) return { ...file, sha256: hash }
      if (kind === 'character' && file.role === 'editor') {
        const instruction = file.source.startsWith('07-directions/') ? '‘방향 그림’ 단계에서 그림을 다시 검사한'
          : file.source.startsWith('06-parts/') ? '‘부위’ 단계에서 편집본을 다시 내보낸' : '‘픽셀 그림’ 단계에서 편집본을 다시 저장한'
        issues.push(`Aseprite 편집본이 없습니다 (${file.source}). ${instruction} 뒤 게임에 넣으세요.`)
      } else {
        issues.push(`제작 파일이 없습니다: ${file.source}`)
      }
    } catch (error) {
      issues.push(String(error))
    }
    return { ...file, sha256: hash }
  })
  return { files, issues }
}

export type LegacyFileRole = 'stage' | 'duplicate' | 'work' | 'import'

export function classifyLegacyFiles(game: string, dest: string, step: string, files: Readonly<Record<string, string>>, contract: RegistrationContract) {
  const paths = new Set(contract.files.map(file => file.path))
  const rootPictures = new Map(contract.files.filter(file => !file.path.includes('/') && file.path.endsWith('.png'))
    .map(file => [file.source.startsWith(step + '/') ? file.source : `${step}/${file.source}`, file]))
  return Object.entries(files).map(([file, sha256]) => {
    const path = `${step}/${file}`
    const rootPicture = rootPictures.get(path)
    // The contract classifies the old static step exports as work files. Only
    // the character step picture was the source copied to a different name.
    const role: LegacyFileRole = paths.has(path) ? 'stage' : rootPicture?.source === path ? 'duplicate'
      : file.endsWith('.import') && registrationPath(game, `${dest}/${path}`).stat?.isFile() ? 'import' : 'work'
    const matchingRoot = rootPicture && registrationHash(game, `${dest}/${rootPicture.path}`) === sha256
      ? rootPicture.path : null
    return { path, sha256, role, matchingRoot }
  })
}

export type FileState = 'same' | 'add' | 'replace' | 'missing' | 'game-changed' | 'unmanaged' |
  'source-missing' | 'preserve' | 'referenced' | 'reference-conflict'
export type FileComparison = { path: string; installed: string | null; current: string | null; next: string | null; state: FileState }

function compareFile(installed: string | null, current: string | null, file: RegistrationOutput | undefined, referenced: boolean): FileState {
  if (!file) return referenced ? 'referenced' : 'preserve'
  if (file.sha256 === null) return 'source-missing'
  if (installed === null) return current === null ? 'add' : 'unmanaged'
  if (current === null) return 'missing'
  if (current !== installed) return 'game-changed'
  if (file.sha256 === current) return 'same'
  return referenced ? 'reference-conflict' : 'replace'
}

export function compareRegistration(game: string, dest: string, contract: RegistrationContract, installedHashes: Readonly<Record<string, string>>) {
  const issues = [...contract.issues]
  let referenced = new Set<string>()
  try {
    referenced = new Set(posePaths(registrationJson(game, `${dest}/asset.json`)))
  } catch (error) {
    issues.push(String(error))
  }
  const nextFiles = new Map(contract.files.map(file => [file.path, file]))
  const paths = new Set([...nextFiles.keys(), ...Object.keys(installedHashes), ...referenced])
  const files: FileComparison[] = []
  for (const path of paths) {
    try {
      const installed = Object.hasOwn(installedHashes, path) ? installedHashes[path] : null
      const current = registrationHash(game, `${dest}/${path}`)
      const file = nextFiles.get(path)
      files.push({ path, installed, current, next: file?.sha256 ?? null, state: compareFile(installed, current, file, referenced.has(path)) })
    } catch (error) {
      issues.push(String(error))
    }
  }
  const todo = issues.length || files.some(file => ['missing', 'game-changed', 'unmanaged', 'source-missing', 'reference-conflict'].includes(file.state))
    ? 'blocked' : files.some(file => file.state === 'add' || file.state === 'replace') ? 'update' : 'current'
  return { files, issues, todo }
}
