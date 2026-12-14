import { lstat, readFile, readdir } from 'node:fs/promises'
import { basename, extname, join, posix } from 'node:path'
import type { ExportExclusionCandidate, ExportExclusions, ExportPresetExclusions } from '../../shared/exportExclusions'
import { sha256 } from '../infra/jsonStore'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registrationPath, safeRegistrationPath } from './registrationOutput'

const makerRoot = 'art/make'
const stage = '04-touch'
const legacyFiles = ['base.png', 'checks.json', 'hints.json', 'outline-patches.json', 'patches.json', 'references.json', 'touch.json']
const textResources = new Set(['.cfg', '.cs', '.csv', '.gd', '.gdextension', '.gdshader', '.gdshaderinc', '.godot', '.ini',
  '.js', '.json', '.jsonl', '.lua', '.po', '.py', '.toml', '.tres', '.tscn', '.txt', '.xml', '.yaml', '.yml'])
const opaqueResources = new Set(['.dll', '.dylib', '.gdc', '.res', '.scn', '.so'])

function missing(error: unknown) {
  return isRecord(error) && error.code === 'ENOENT'
}

async function optionalText(path: string) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (missing(error)) return undefined
    throw error
  }
}

interface GodotExportPreset extends Omit<ExportPresetExclusions, 'candidates'> {
  section: string
  includeFilter: string
  exportPath: string
  releaseTemplate: string
}

export function parseExportPresets(source: string): GodotExportPreset[] {
  const presets: GodotExportPreset[] = []
  let current: (typeof presets)[number] | undefined
  let options = false
  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith('[')) {
      const match = /^\[(preset\.\d+)\]$/.exec(trimmed)
      const optionSection = /^\[(preset\.\d+)\.options\]$/.exec(trimmed)
      options = optionSection !== null
      current = optionSection ? presets.find((preset) => preset.section === optionSection[1]) : undefined
      if (match) {
        current = { section: match[1], name: match[1], platform: '', excludeFilter: '', includeFilter: '', exportPath: '', releaseTemplate: '' }
        presets.push(current)
      }
      continue
    }
    if (!current) continue
    const pattern = options ? /^(custom_template\/release)\s*=\s*("(?:\\.|[^"\\])*")\s*(?:;.*)?$/ :
      /^(name|platform|exclude_filter|include_filter|export_path)\s*=\s*("(?:\\.|[^"\\])*")\s*(?:;.*)?$/
    const field = pattern.exec(trimmed)
    if (!field) {
      if (!options && /^exclude_filter\s*=/.test(trimmed)) throw new Error(current.section + '의 exclude_filter를 읽을 수 없습니다.')
      continue
    }
    const value: unknown = JSON.parse(field[2])
    if (typeof value !== 'string') continue
    if (field[1] === 'name') current.name = value
    if (field[1] === 'platform') current.platform = value
    if (field[1] === 'exclude_filter') current.excludeFilter = value
    if (field[1] === 'include_filter') current.includeFilter = value
    if (field[1] === 'export_path') current.exportPath = value
    if (field[1] === 'custom_template/release') current.releaseTemplate = value
  }
  return presets
}

function exclusionPatterns(filter: string) {
  return filter.split(',').map(value => value.trim().replace(/^res:\/\//, '')).filter(Boolean).map(pattern => {
    const source = [...pattern].map(char => {
      if (char === '*') return '.*'
      if (char === '?') return '.'
      return char.replace(/[\\^$.[\]()+{}|]/g, '\\$&')
    }).join('')
    return new RegExp('^' + source + '$', 'i')
  })
}

type LegacyFile = ExportExclusionCandidate & { aliases: string[] }

async function legacyFilesFromRecords(game: string): Promise<LegacyFile[]> {
  const root = registrationPath(game, makerRoot)
  if (!root.stat?.isDirectory()) return []
  const candidates: LegacyFile[] = []
  for (const maker of await readdir(root.path, { withFileTypes: true })) {
    if (!maker.isDirectory() || !ASSET_NAME.test(maker.name)) continue
    const record = registrationPath(game, makerRoot + '/' + maker.name + '/registered.json')
    if (!record.stat?.isFile()) continue
    const raw: unknown = JSON.parse(await readFile(record.path, 'utf8'))
    if (!isRecord(raw) || raw.version !== 1 || raw.asset !== maker.name || !isRecord(raw.files) ||
        !safeRegistrationPath(raw.dir) || !/^[a-z\d_./-]+$/i.test(raw.dir) || basename(raw.dir) !== maker.name) continue
    for (const name of legacyFiles) {
      const hash = raw.files[name]
      if (typeof hash !== 'string') continue
      const path = raw.dir + '/' + stage + '/' + name
      const file = registrationPath(game, path)
      if (!file.stat?.isFile() || sha256(await readFile(file.path)) !== hash) continue
      const aliases: string[] = []
      if (name.endsWith('.png')) {
        const imported = registrationPath(game, path + '.import')
        if (imported.stat?.isFile()) {
          const text = await readFile(imported.path, 'utf8')
          aliases.push(...(text.match(/uid:\/\/[a-z\d]+|res:\/\/\.godot\/imported\/[^"\s]+/g) ?? []))
        }
      }
      candidates.push({ path, aliases, reason: '1판 등록 기록과 내용이 같은 손질 작업 파일' })
    }
  }
  return candidates.sort((a, b) => a.path.localeCompare(b.path))
}

function referenceText(path: string, source: string) {
  if (extname(path).toLowerCase() !== '.json') return source
  let data: unknown
  try { data = JSON.parse(source) }
  catch { return source }
  // The rig reader opens only this field relative to 06-parts/rig.json.
  if (path.endsWith('/06-parts/rig.json') && isRecord(data) && typeof data.base === 'string' &&
      !data.base.includes('://') && !data.base.startsWith('/') && /^[a-z\d_./-]+$/i.test(data.base)) {
    data.base = 'res://' + posix.join(posix.dirname(path), data.base)
  }
  return JSON.stringify(data)
}

async function checkReferences(game: string, candidates: LegacyFile[]) {
  const paths = new Set(candidates.map(file => file.path))
  const used = new Set<string>()
  const names = new Map(legacyFiles.map(name => [name, new RegExp('(?<![a-z0-9_.-])' + name.replace('.', '\\.') + '(?![a-z0-9_.-])')]))
  let unreadable = false

  async function inspect(path: string) {
    const text = referenceText(path, await readFile(join(game, path), 'utf8')).toLowerCase()
    const scoped = new Set<string>()
    const remember = (ref: string) => {
      const target = posix.normalize(ref.slice(6)).replace(/\/$/, '')
      if (target.includes('/' + stage + '/') && !/\.(?:png|json)$/.test(target)) return target
      scoped.add(target)
      return ''
    }
    const quoted = text.replace(/(["'])(res:\/\/[a-z\d_./-]+)\1/g,
      (_literal: string, _quote: string, ref: string) => remember(ref))
    const unresolved = extname(path).toLowerCase() === '.csv'
      ? quoted.replace(/(?<=^|[,\r\n])[ \t]*(res:\/\/[a-z\d_./-]+)[ \t]*(?=$|[,\r\n])/g,
        (_field: string, ref: string) => remember(ref))
      : quoted
    // A complete stage filename still matters when its base is unknown. An incomplete
    // stage path can be joined to any filename, so keep every candidate it may name.
    const unknownStage = unresolved.replace(/04-touch\/[a-z\d_-]+\.(?:png|json)(?![a-z\d_.-])/g, '')
    const referencesStage = unknownStage.includes(stage) || (unknownStage.includes('04-') && unknownStage.includes('touch'))
    for (const file of candidates) {
      const relative = file.path.toLowerCase()
      if (referencesStage || scoped.has(relative) || scoped.has(posix.dirname(relative)) ||
          names.get(basename(relative))?.test(unresolved) ||
          file.aliases.some(alias => text.includes(alias.toLowerCase()))) used.add(file.path)
    }
  }

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(join(game, dir), { withFileTypes: true })
    if (entries.some(entry => entry.name === '.gdignore')) return
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const path = dir ? dir + '/' + entry.name : entry.name
      if (path === makerRoot || path === 'export_presets.cfg' || paths.has(path)) continue
      const extension = extname(entry.name).toLowerCase()
      if (entry.isSymbolicLink() || opaqueResources.has(extension)) {
        unreadable = true
        continue
      }
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile() && textResources.has(extension)) await inspect(path)
    }
  }
  await walk('')
  if (unreadable) return null
  // Set iteration also visits dependencies discovered while reading a retained candidate.
  for (const path of used) if (extname(path) === '.json') await inspect(path)
  return candidates.filter(file => !used.has(file.path))
}

export async function diagnoseExportExclusions(game: string): Promise<ExportExclusions> {
  const file = join(game, 'export_presets.cfg')
  const stat = await lstat(file).catch(error => {
    if (!missing(error)) throw error
  })
  if (!stat) return { status: 'complete', presets: [] }
  if (!stat.isFile()) throw new Error('export_presets.cfg를 일반 파일로 읽을 수 없습니다.')
  const presets = parseExportPresets(await optionalText(file) ?? '')
  if (presets.length === 0) return { status: 'complete', presets: [] }
  const files = await legacyFilesFromRecords(game)
  const candidates = files.length ? await checkReferences(game, files) : []
  if (candidates === null) return { status: 'incomplete', presets: [] }
  return {
    status: 'complete',
    presets: presets.map(({ name, platform, excludeFilter }) => {
      const patterns = exclusionPatterns(excludeFilter)
      const additions = candidates.filter(file => !patterns.some(pattern => pattern.test(file.path)))
        .map(({ path, reason }) => ({ path, reason }))
      return { name, platform, candidates: additions,
        excludeFilter: [excludeFilter, ...additions.map(file => file.path)].filter(Boolean).join(',') }
    })
  }
}
