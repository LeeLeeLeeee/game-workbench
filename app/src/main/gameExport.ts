import { lstatSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { lstat, mkdtemp, readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import type { GameExportApproval, GameExportPhase, GameExportResult, GameExportState, GameExportUpdate } from '../shared/gameExport'
import { romanize } from '../shared/skillFeedback'
import { parseExportPresets } from './assets/exportExclusions'
import { writeGymProject } from './gym/projectFile'
import { runGodotHeadless, type HeadlessGodotResult } from './infra/godotRunner'
import { refreshInstalledRoomRuntime } from './maker/roomRuntime'

interface GameExportEntry {
  state: GameExportState
  stop?: () => void
  ended: Promise<void>
}

const runningExports = new Set<string>()
const gameExports = new Map<string, GameExportEntry>()
const NO_TEMPLATE = '실행 파일을 만드는 데 필요한 내보내기 템플릿이 없습니다. 아래에서 Godot 편집기를 열고 「편집기 → 내보내기 템플릿 관리」에서 설치한 뒤 다시 내보내세요.'
const rendering = /^[ \t]*\[rendering\][^\r\n]*([\s\S]*?)(?=^[ \t]*\[|(?![\s\S]))/m
const etc2 = /^([ \t]*textures\/vram_compression\/import_etc2_astc[ \t]*=[ \t]*)(true|false)(?=[ \t]*(?:;|\r?$))/m
const etc2Setting = 'textures/vram_compression/import_etc2_astc=true'

export function getGameExportState(gameId: string): GameExportState {
  return gameExports.get(gameId)?.state ?? null
}

export function cancelGameExport(gameId: string): void {
  gameExports.get(gameId)?.stop?.()
}

/** Those with something to stop: while the place is still being chosen, no Godot runs and no file is made. */
const working = (): GameExportEntry[] => [...gameExports.values()]
  .filter(({ state, stop }) => stop && !(state?.kind === 'running' && state.phase === 'choosing'))

export const runningGameExports = (): number => working().length

/** The app quits: resolves when their Godot processes and temporary folders are gone. */
export async function stopGameExports(): Promise<void> {
  const ending = working().map(({ ended }) => ended)
  for (const { stop } of gameExports.values()) stop?.()
  await Promise.all(ending)
}

export async function startGameExport(
  gameId: string,
  run: (progress: (phase: GameExportPhase) => void, signal: AbortSignal) => Promise<GameExportResult>,
  notify: (update: GameExportUpdate) => void
): Promise<GameExportResult> {
  if (gameExports.get(gameId)?.stop) return { kind: 'error', message: '이 게임을 내보내고 있습니다.' }
  const controller = new AbortController()
  let end = (): void => undefined
  const entry: GameExportEntry = {
    state: null,
    ended: new Promise((resolve) => { end = resolve }),
    stop() {
      if (controller.signal.aborted) return
      controller.abort()
      publish({ kind: 'running', phase: 'stopping' })
    }
  }
  function publish(state: GameExportState) {
    entry.state = state
    notify({ gameId, state })
  }
  gameExports.set(gameId, entry)
  publish({ kind: 'running', phase: 'checking' })
  let result: GameExportResult
  try {
    result = await run((phase) => {
      if (!controller.signal.aborted) publish({ kind: 'running', phase })
    }, controller.signal)
  } catch (error) {
    result = { kind: 'error', message: error instanceof Error ? error.message : String(error) }
  }
  entry.stop = undefined
  end()
  const state = result.kind === 'review' || result.kind === 'cancelled' ? null : result
  if (state === null) gameExports.delete(gameId)
  publish(state)
  return result
}

/** Godot reads this setting from [rendering]. Keep the rest of project.godot byte-for-byte. */
function withEtc2(text: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const section = rendering.exec(text)
  if (!section) return text + (text.endsWith('\n') ? '' : eol) + eol + '[rendering]' + eol + eol + etc2Setting + eol
  const body = section[1]
  const start = section.index + section[0].length - body.length
  const updated = etc2.test(body) ? body.replace(etc2, '$1true') : eol + etc2Setting + body
  return text.slice(0, start) + updated + text.slice(start + body.length)
}

function newPreset(game: string, name: string, output: string): string {
  const bundleName = romanize(name.normalize('NFKC')).replace(/_+/g, '-').replace(/^-|-$/g, '') || 'game'
  return `[preset.0]
name="macOS"
platform="macOS"
runnable=true
dedicated_server=false
custom_features=""
export_filter="all_resources"
include_filter="*.json"
exclude_filter=""
export_path=${JSON.stringify(relative(game, output))}
encryption_include_filters=""
encryption_exclude_filters=""
encrypt_pck=false
encrypt_directory=false

[preset.0.options]
export/distribution_type=1
binary_format/architecture="universal"
application/bundle_identifier="com.example.${bundleName}"
application/short_version="1.0"
application/version="1"
`
}

function failure(result: HeadlessGodotResult): string | undefined {
  return (result.spawnError?.message || result.combinedTail.trim()).slice(-4000) || undefined
}

/** Match the selected editor's template directory, including self-contained macOS editor bundles. */
async function hasTemplate(executable: string, signal?: AbortSignal): Promise<boolean> {
  const version = await runGodotHeadless({ executable, args: ['--headless', '--version'], timeoutMs: 10_000, signal, killSignal: 'SIGKILL' })
  signal?.throwIfAborted()
  if (version.code !== 0 || version.spawnError) {
    throw new Error(`Godot 버전을 읽지 못했습니다. ${failure(version) ?? ''}`.trim())
  }
  // --version includes a build tag and an optional commit hash. The template folder includes neither.
  const config = version.stdout.trim().replace(/\.[a-f0-9]{9}$/i, '').replace(/\.[^.]+$/, '')
  if (!/^4\.\d+(?:\.[\w-]+)+$/.test(config)) throw new Error('Godot 4 편집기의 버전을 읽지 못했습니다.')
  const bin = dirname(executable)
  const outsideApp = basename(bin) === 'MacOS' && basename(dirname(bin)) === 'Contents' ? resolve(bin, '../../..') : bin
  const portable = [outsideApp, bin].some((path) => ['._sc_', '_sc_'].some((marker) => statSync(join(path, marker), { throwIfNoEntry: false })?.isFile()))
  const data = portable ? join(outsideApp, 'editor_data') : join(homedir(), 'Library', 'Application Support', 'Godot')
  return statSync(join(data, 'export_templates', config, 'macos.zip'), { throwIfNoEntry: false })?.isFile() ?? false
}

async function bundleBytes(path: string, signal?: AbortSignal): Promise<number> {
  let bytes = 0
  for (const entry of await readdir(path, { withFileTypes: true })) {
    signal?.throwIfAborted()
    const child = join(path, entry.name)
    if (entry.isDirectory()) bytes += await bundleBytes(child, signal)
    else bytes += (await lstat(child)).size
  }
  return bytes
}

export async function exportMacGame(
  game: { path: string; name: string; godot: string | null; roomScripts: string },
  approval: GameExportApproval | undefined,
  choosePath: (defaultPath: string) => Promise<string | undefined>,
  progress: (phase: GameExportPhase) => void,
  signal?: AbortSignal
): Promise<GameExportResult> {
  if (!game.godot || !statSync(game.godot, { throwIfNoEntry: false })?.isFile()) {
    return { kind: 'error', message: '게임 설정에서 Godot 실행 파일을 고르세요.' }
  }
  const project = join(game.path, 'project.godot')
  if (!statSync(project, { throwIfNoEntry: false })?.isFile()) {
    return { kind: 'error', message: '게임 폴더에서 project.godot를 찾을 수 없습니다.' }
  }
  const root = realpathSync(game.path)
  if (runningExports.has(root)) return { kind: 'error', message: '이 게임을 내보내고 있습니다.' }
  runningExports.add(root)
  let staging: string | undefined
  try {
    signal?.throwIfAborted()
    const config = join(root, 'export_presets.cfg')
    const existing = lstatSync(config, { throwIfNoEntry: false }) ? readFileSync(config, 'utf8') : undefined
    const preset = existing === undefined ? undefined : parseExportPresets(existing).find(({ platform }) => platform === 'macOS')
    if (existing !== undefined && !preset) {
      return { kind: 'editor', message: 'Godot 편집기의 내보내기 설정에서 macOS 프리셋을 추가하세요.' }
    }
    const withoutJson = Boolean(preset && !preset.includeFilter.split(',').some((filter) => filter.trim().toLowerCase() === '*.json'))
    const executable = realpathSync(game.godot)
    if (preset?.releaseTemplate) {
      const path = resolve(root, preset.releaseTemplate.replace(/^res:\/\//, ''))
      if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
        return { kind: 'editor', message: 'macOS 프리셋에 지정된 내보내기 템플릿을 찾을 수 없습니다. Godot 편집기에서 프리셋을 확인하세요.', withoutJson }
      }
    } else if (!await hasTemplate(executable, signal)) {
      return { kind: 'editor', message: NO_TEMPLATE, withoutJson }
    }

    const initialProject = readFileSync(project, 'utf8')
    const enableEtc2 = withEtc2(initialProject) !== initialProject
    if ((enableEtc2 && approval?.enableEtc2 !== true) || (withoutJson && approval?.withoutJson !== true)) {
      return { kind: 'review', approval: { enableEtc2, withoutJson } }
    }

    const name = game.name.replace(/[/:\\\x00-\x1f]/g, '-').trim() || 'Game'
    const defaultPath = preset?.exportPath && extname(preset.exportPath) === '.app'
      ? resolve(root, preset.exportPath) : join(dirname(root), name + '.app')
    progress('choosing')
    const picked = await choosePath(defaultPath)
    signal?.throwIfAborted()
    if (!picked) return { kind: 'cancelled' }
    const output = extname(picked) === '.app' ? picked : picked + '.app'
    if (lstatSync(output, { throwIfNoEntry: false })) {
      return { kind: 'error', message: '그 위치에 같은 이름의 파일이 있습니다. 다른 이름이나 폴더를 고르세요.' }
    }

    // Stage beside the destination so cancellation or a failed Godot run leaves no incomplete .app at the chosen path.
    staging = await mkdtemp(join(dirname(output), '.workbench-export-'))
    signal?.throwIfAborted()
    const stagedApp = join(staging, basename(output))
    const latestConfig = lstatSync(config, { throwIfNoEntry: false }) ? readFileSync(config, 'utf8') : undefined
    if (latestConfig !== existing) return { kind: 'error', message: '내보내기 프리셋이 바뀌었습니다. 다시 눌러 확인하세요.' }
    const original = readFileSync(project)
    const current = original.toString('utf8')
    const updated = withEtc2(current)
    if (updated !== current && approval?.enableEtc2 !== true) {
      return { kind: 'review', approval: { enableEtc2: true, withoutJson } }
    }
    refreshInstalledRoomRuntime(root, game.roomScripts)
    if (updated !== current) writeGymProject(root, original, updated)
    if (existing === undefined) writeFileSync(config, newPreset(root, game.name, output), { flag: 'wx' })

    progress('exporting')
    const result = await runGodotHeadless({
      executable, cwd: root, args: ['--headless', '--path', root, '--export-release', preset?.name ?? 'macOS', stagedApp],
      timeoutMs: 600_000, signal, killSignal: 'SIGKILL'
    })
    signal?.throwIfAborted()
    if (result.timedOut || result.code !== 0 || result.spawnError) {
      const message = result.timedOut ? 'Godot 내보내기가 10분 안에 끝나지 않았습니다.' : 'Godot이 실행 파일을 만들지 못했습니다.'
      return { kind: 'error', message, details: failure(result) }
    }
    progress('finishing')
    if (!statSync(join(stagedApp, 'Contents', 'Info.plist'), { throwIfNoEntry: false })?.isFile()) {
      return { kind: 'error', message: 'Godot이 완성된 실행 파일을 남기지 않았습니다.', details: failure(result) }
    }
    const bytes = await bundleBytes(stagedApp, signal)
    signal?.throwIfAborted()
    if (lstatSync(output, { throwIfNoEntry: false })) {
      return { kind: 'error', message: '내보내는 동안 같은 이름의 파일이 생겼습니다. 다른 이름이나 폴더를 고르세요.' }
    }
    renameSync(stagedApp, output)
    return { kind: 'done', path: output, bytes }
  } catch (error) {
    if (signal?.aborted) return { kind: 'stopped' }
    return { kind: 'error', message: error instanceof Error ? error.message : String(error) }
  } finally {
    try {
      if (staging) await rm(staging, { force: true, recursive: true })
    } catch (error) {
      console.warn('내보내기 임시 폴더를 지우지 못했습니다.', error)
    } finally {
      runningExports.delete(root)
    }
  }
}
