// Pure .tscn / .gd text parsing for gym items (spec §5). No I/O.
import { createHash } from 'node:crypto'

interface Section {
  tag: string
  attrs: Record<string, string>
  props: Record<string, string>
}

/** One instanced child scene of the item (an actor), e.g. `Hero` → `res://actors/hero.tscn`. */
export interface SceneActor {
  name: string
  /** res:// path of the instanced scene. */
  scene: string
  /** Marker2D the actor stands on: its parent when that is a marker, else the scene's first marker. */
  marker: string | null
}

export interface ItemScene {
  displayName: string | null
  expect: string
  usesInput: boolean
  maxFrames: number
  /** res:// path of the root script; null when the root has none. */
  scriptPath: string | null
  /** res:// path of the `Map` child instance; null when the item has no map yet. */
  mapPath: string | null
  actors: SceneActor[]
  markers: string[]
}

const HEADER_ATTR = /(\w+)=("(?:[^"\\]|\\.)*"|\w+\([^)]*\)|[^\s\]]+)/g
const PROP_LINE = /^([\w/:.]+) = (.*)$/
const EXT_REF = /ExtResource\(\s*"?([^")\s]+)"?\s*\)/

/** True when `raw` (starting with `"`) contains its closing unescaped quote. */
function stringClosed(raw: string): boolean {
  for (let i = 1; i < raw.length; i++) {
    if (raw[i] === '\\') {
      i++
      continue
    }
    if (raw[i] === '"') return true
  }
  return false
}

function parseSections(text: string): Section[] {
  const sections: Section[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let current: Section | null = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('[')) {
      const tag = /^\[(\w+)/.exec(line)?.[1] ?? ''
      const attrs: Record<string, string> = {}
      for (const m of line.matchAll(HEADER_ATTR)) attrs[m[1]] = m[2]
      current = { tag, attrs, props: {} }
      sections.push(current)
      continue
    }
    const m = PROP_LINE.exec(line)
    if (!m || !current) continue
    let raw = m[2]
    while (raw.startsWith('"') && !stringClosed(raw) && i + 1 < lines.length) {
      i++
      raw += '\n' + lines[i]
    }
    current.props[m[1]] = raw
  }
  return sections
}

/** Decodes a quoted Godot string value; returns null for non-strings. */
export function decodeString(raw: string | undefined): string | null {
  if (raw === undefined || !raw.startsWith('"')) return null
  let out = ''
  for (let i = 1; i < raw.length; i++) {
    const c = raw[i]
    if (c === '"') return out
    if (c !== '\\') {
      out += c
      continue
    }
    i++
    const e = raw[i]
    out += e === 'n' ? '\n' : e === 't' ? '\t' : e
  }
  return out
}

function extId(raw: string | undefined): string | null {
  if (!raw) return null
  return EXT_REF.exec(raw)?.[1] ?? null
}

/** Automatic screen alignment is safe for the generator's single room root and its standard script. */
export function isGeneratedRoomScene(text: string, scriptPath: string): boolean {
  const sections = parseSections(text.split('\n').map(line => line.trimStart()).join('\n'))
  if (sections.length !== 3) return false
  const [scene, script, root] = sections
  return scene.tag === 'gd_scene' && script.tag === 'ext_resource' && root.tag === 'node'
    && decodeString(script.attrs.type) === 'Script' && decodeString(script.attrs.path) === scriptPath
    && decodeString(root.attrs.type) === 'Node2D' && root.attrs.parent === undefined && root.attrs.instance === undefined
    && extId(root.props.script) !== null && extId(root.props.script) === (decodeString(script.attrs.id) ?? script.attrs.id)
    && Object.keys(root.props).every(key =>
      ['script', 'map_folder', 'map_json', 'outside_floor_copies', 'walk_speed', 'silhouettes', 'camera_mode'].includes(key))
}

/** Last `/` segment: file name of a res:// or relative path (`hero.tscn`), or the last name of a node path. */
export function baseName(path: string): string {
  const parts = path.split('/')
  return parts[parts.length - 1]
}

/** Parses an item scene (`gym/<item>.tscn`). Missing exports fall back to the GymItem defaults. */
export function parseItemScene(text: string): ItemScene {
  const sections = parseSections(text)
  const ext = new Map<string, { type: string; path: string }>()
  for (const s of sections) {
    if (s.tag !== 'ext_resource') continue
    const id = decodeString(s.attrs.id) ?? s.attrs.id
    if (!id) continue
    ext.set(id, { type: decodeString(s.attrs.type) ?? '', path: decodeString(s.attrs.path) ?? '' })
  }
  const nodes = sections.filter((s) => s.tag === 'node')
  const root = nodes.find((n) => n.attrs.parent === undefined)
  const rootProps = root?.props ?? {}

  const scriptId = extId(rootProps.script)
  const script = scriptId ? ext.get(scriptId) : undefined
  const maxFrames = Number(rootProps.max_frames)

  let mapPath: string | null = null
  const markers: string[] = []
  const instanced: { name: string; parent: string; scene: string }[] = []
  for (const n of nodes) {
    if (n === root) continue
    const name = decodeString(n.attrs.name) ?? ''
    const parent = decodeString(n.attrs.parent) ?? '.'
    if (decodeString(n.attrs.type) === 'Marker2D') markers.push(name)
    const instId = extId(n.attrs.instance)
    const scene = instId ? ext.get(instId)?.path : undefined
    if (!scene) continue
    if (name === 'Map' && parent === '.') {
      mapPath = scene
      continue
    }
    instanced.push({ name, parent, scene })
  }
  const actors = instanced.map((a) => {
    const parentName = baseName(a.parent)
    return { name: a.name, scene: a.scene, marker: markers.includes(parentName) ? parentName : (markers[0] ?? null) }
  })

  return {
    displayName: decodeString(rootProps['metadata/display_name'])?.trim() || null,
    expect: decodeString(rootProps.expect) ?? '',
    usesInput: rootProps.uses_input !== 'false',
    maxFrames: Number.isFinite(maxFrames) && rootProps.max_frames !== undefined ? maxFrames : 600,
    scriptPath: script && script.type === 'Script' ? script.path : null,
    mapPath,
    actors,
    markers
  }
}

export function withSceneDisplayName(text: string, displayName: string): string {
  return text.replace(/^(\[node [^\r\n]+\])(\r?\n|$)/m, (_match, root: string, newline: string) => {
    const eol = newline || '\n'
    return `${root}${eol}metadata/display_name = ${JSON.stringify(displayName)}${eol}`
  })
}

/** Root `editor_description` of a map scene (shown after the map name), or null. */
export function sceneDescription(text: string): string | null {
  const root = parseSections(text).find((s) => s.tag === 'node' && s.attrs.parent === undefined)
  const desc = decodeString(root?.props.editor_description)
  return desc ? desc.trim() || null : null
}

/** An item "has judge code" iff its script defines `func judge(` on a line that is not a comment. */
export function hasJudgeCode(script: string): boolean {
  return /^[ \t]*func\s+judge\s*\(/m.test(script)
}

/** A script defines `func gym_state(` (확인 값 fallback when no run has series yet). */
export function hasGymState(script: string): boolean {
  return /^[ \t]*func\s+gym_state\s*\(/m.test(script)
}

/**
 * Keys of the dictionary literals in a script's `gym_state()` body, in order: `return {"velocity_y": …}` → `velocity_y`.
 * The body ends at the next unindented line.
 */
export function gymStateKeys(script: string): string[] {
  const body = /^func\s+gym_state\s*\([^\n]*\n((?:[ \t]+[^\n]*\n?|[ \t]*\n)*)/m.exec(script)?.[1] ?? ''
  return [...body.matchAll(/["']([A-Za-z_]\w*)["']\s*:/g)].map((m) => m[1])
}

/** sha1 over the item and map, excluding the item's display-only metadata. */
export function fingerprint(itemText: string, mapText: string): string {
  const scene = itemText.replace(/^metadata\/display_name = "(?:[^"\\\r\n]|\\.)*"\r?(?:\n|$)/m, '')
  return createHash('sha1').update(scene).update(mapText).digest('hex')
}

/** `res://gym/x.tscn` → `gym/x.tscn`. */
export function resToRel(res: string): string {
  return res.replace(/^res:\/\//, '')
}

/** `res://maps/ledge_small.tscn` → `ledge_small`. */
export function sceneName(path: string): string {
  return baseName(path).replace(/\.tscn$/, '')
}

function projectSection(projectGodot: string, name: string): RegExpExecArray | null {
  return new RegExp(`^(\\[${name}\\][^\\r\\n]*)([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm').exec(projectGodot)
}

const gymAutoload = 'Gym="*res://addons/gym/gym.gd"'
const gymPlugin = '"res://addons/gym/plugin.cfg"'
const gymEntry = /^[ \t]*Gym[ \t]*=[ \t]*([^;\r\n]*)/m
const enabledPlugins = /^([ \t]*enabled[ \t]*=[ \t]*PackedStringArray\()((?:"(?:[^"\\\r\n]|\\.)*"|[\s,])*)(\)[ \t]*(?:;[^\r\n]*)?)\r?$/m

export function hasGymAutoload(projectGodot: string): boolean {
  return gymEntry.exec(projectSection(projectGodot, 'autoload')?.[2] ?? '')?.[1].trim() === '"*res://addons/gym/gym.gd"'
}

export function hasEnabledGym(projectGodot: string): boolean {
  if (!hasGymAutoload(projectGodot)) return false
  return hasGymPlugin(projectSection(projectGodot, 'editor_plugins')?.[2] ?? '')
}

function hasGymPlugin(section: string): boolean {
  return enabledPlugins.exec(section)?.[2].match(/"(?:[^"\\]|\\.)*"/g)?.includes(gymPlugin) ?? false
}

export function enableGymInProject(original: string): { text: string; changed: boolean } | { problem: string } {
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  let text = original
  const insert = (name: string, line: string): void => {
    const section = projectSection(text, name)
    if (!section) {
      text += (text && !text.endsWith('\n') ? eol : '') + (text ? eol : '') + `[${name}]${eol}${line}${eol}`
      return
    }
    const trailingBlankLines = section[0].search(/\r?\n[ \t\r\n]*$/)
    const after = section.index + (trailingBlankLines === -1 ? section[0].length : trailingBlankLines)
    const tail = text.slice(after)
    text = text.slice(0, after) + eol + line + (tail.startsWith(eol) ? tail : eol + tail)
  }
  const autoload = projectSection(text, 'autoload')?.[2] ?? ''
  const hasAutoload = hasGymAutoload(text)
  if (gymEntry.test(autoload) && !hasAutoload) return { problem: 'project.godot의 Gym 자동 로드가 다른 파일을 가리킵니다.' }
  if (!hasAutoload) insert('autoload', gymAutoload)
  const plugins = projectSection(text, 'editor_plugins')
  const section = plugins?.[2] ?? ''
  if (hasGymPlugin(section)) return { text, changed: text !== original }
  const enabled = enabledPlugins.exec(section)
  if (plugins && enabled) {
    const trimmed = enabled[2].trimEnd()
    const index = plugins.index + plugins[1].length + enabled.index + enabled[1].length + trimmed.length
    text = text.slice(0, index) + (trimmed.endsWith(',') ? ' ' : trimmed ? ', ' : '') + gymPlugin + text.slice(index)
    return { text, changed: true }
  }
  if (/^[ \t]*enabled[ \t]*=/m.test(section)) return { problem: 'project.godot의 플러그인 목록을 읽을 수 없습니다.' }
  insert('editor_plugins', `enabled=PackedStringArray(${gymPlugin})`)
  return { text, changed: true }
}

/** `const VERSION := "0.1.0"` in addons/gym/gym.gd. */
export function addonVersion(gymGd: string): string | null {
  return /const\s+VERSION\s*:?=\s*"([^"]+)"/.exec(gymGd)?.[1] ?? null
}
