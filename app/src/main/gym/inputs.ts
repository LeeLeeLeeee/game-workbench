import { createHash } from 'node:crypto'
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { projectSection } from '../infra/projectGodot'
import type { GymForkResult, GymInputResult } from '../../shared/gymInput'
import type { InputPress, InputTrack } from '../../shared/types'
import { loadItem } from './item'
import { isSavedInput, paths, writeSavedInput } from './store'
import type { SceneActor } from './tscn'

const fail = (message: string) => ({ ok: false as const, message })
export const validItemName = (name: string): boolean => typeof name === 'string' && !!name && name !== '.' && name !== '..' && !/[/\\\0]/.test(name)

export async function getInput(game: string, item: string, name: string): Promise<GymInputResult> {
  if (!validItemName(item) || typeof name !== 'string' || !name.startsWith(`${item}-`) || !/^\d+$/.test(name.slice(item.length + 1))) {
    return fail('저장한 입력 이름을 확인하세요.')
  }
  try {
    const file = paths.input(game, name)
    if (!(await lstat(file)).isFile() || !(await realpath(file)).startsWith(await realpath(game) + sep)) {
      return fail('저장한 입력은 게임 폴더 안의 파일이어야 합니다.')
    }
    const bytes = await readFile(file)
    const input: unknown = JSON.parse(bytes.toString('utf8'))
    if (!isSavedInput(input) || input.version !== 1 || input.item !== item || input.fps !== 60 || !Number.isInteger(input.seed) ||
      !Number.isSafeInteger(input.frames) || input.frames < 1 || !Array.isArray(input.actions) ||
      input.actions.some((a) => typeof a !== 'string')) return fail('저장한 입력 형식을 읽을 수 없습니다.')
    if (input.baseInput && (!Number.isSafeInteger(input.baseInput.frame) || input.baseInput.frame < 0 || input.baseInput.frame >= input.frames)) {
      return fail('갈라진 입력의 게임 프레임을 읽을 수 없습니다.')
    }
    checkedPresses(input, input.presses)
    const def = await loadItem(game, item)
    if (!def) return fail('장면을 찾을 수 없습니다.')
    const sourceHash = createHash('sha256').update(bytes).digest('hex')
    return { ok: true, input: { ...input, name }, sourceHash, sceneChanged: input.fingerprint !== def.fingerprint, maxFrames: def.maxFrames }
  } catch (error) {
    return fail(error instanceof Error && error.message.startsWith('입력 ') ? error.message : '저장한 입력을 읽을 수 없습니다.')
  }
}

function checkedPresses(input: InputTrack, presses: InputPress[]): InputPress[] {
  if (!Array.isArray(presses) || presses.some((p) => !Array.isArray(p) || p.length !== 3 || !input.actions.includes(p[0]) ||
    !Number.isSafeInteger(p[1]) || !Number.isSafeInteger(p[2]) || p[1] < 0 || p[1] >= p[2] || p[2] > input.frames)) {
    throw new Error('입력 버튼이나 프레임 범위가 기록과 맞지 않습니다.')
  }
  const sorted = [...presses].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1])
  if (sorted.some(([action, start], i) => i > 0 && sorted[i - 1][0] === action && sorted[i - 1][2] > start)) {
    throw new Error('입력 범위가 같은 버튼에서 겹칩니다.')
  }
  return sorted
}

export function checkInputEdit(source: Extract<GymInputResult, { ok: true }>, presses: InputPress[], hash: string, frame?: number): InputPress[] {
  if (hash !== source.sourceHash) throw new Error('저장한 입력이 바뀌었습니다. 기록을 다시 여세요.')
  if (frame !== undefined && (!Number.isSafeInteger(frame) || frame < 0 || frame >= source.input.frames)) {
    throw new Error('기록 안의 게임 프레임을 고르세요.')
  }
  return checkedPresses(source.input, presses)
}

export async function forkInput(game: string, item: string, name: string, frame: number, presses: InputPress[], hash: string): Promise<GymForkResult> {
  const source = await getInput(game, item, name)
  if (!source.ok) return source
  try {
    if (frame === undefined) return fail('갈라질 게임 프레임을 고르세요.')
    const edited = checkInputEdit(source, presses, hash, frame)
    const saved = await writeSavedInput(game, item, {
      ...source.input, presses: branchPresses(source.input, edited, frame), savedAt: new Date().toISOString(), baseInput: { name, sha256: hash, frame }
    })
    return { ok: true, name: saved.name }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}

function branchPresses(source: InputTrack, edited: InputPress[], frame: number): InputPress[] {
  const prefix = source.presses.filter(([, start]) => start < frame)
    .map(([action, start, end]): InputPress => [action, start, Math.min(end, frame)])
  const crossing = new Map(prefix.filter(([, , end]) => end === frame).map((press) => [press[0], press]))
  for (const [action, start, end] of edited) {
    if (end <= frame) continue
    const held = crossing.get(action)
    if (start < frame && held) held[2] = end
    else prefix.push([action, Math.max(start, frame), end])
  }
  return prefix
}

export async function saveAgentInput(game: string, args: {
  item: string; seed: number; presses: InputPress[]; baseInput?: { name: string; sha256: string; frame?: number }; placement?: SceneActor[]
}) {
  const { item, seed, presses, baseInput, placement } = args
  if (!validItemName(item)) throw new Error('장면 이름을 확인하세요.')
  const def = await loadItem(game, item)
  if (!def?.usesInput) throw new Error('입력을 받는 검사 장면을 고르세요.')
  if (placement && (placement.length !== def.placement.length || placement.some((actor, i) => {
    const placed = def.placement[i]
    return actor.name !== placed.name || actor.scene !== placed.scene || actor.marker !== placed.marker
  }))) throw new Error('현재 장면의 배치와 다릅니다. 장면을 다시 읽으세요.')
  const project = await readFile(join(game, 'project.godot'), 'utf8')
  const inputSection = projectSection(project, 'input').join('\n')
  const actions = [...inputSection.matchAll(/^[ \t]*(?:"([^"]+)"|([^=\s;]+))[ \t]*=/gm)]
    .map((match) => match[1] ?? match[2]).filter((action) => !action.startsWith('ui_'))
  const source = baseInput ? await getInput(game, item, baseInput.name) : null
  if (source && !source.ok) throw new Error(source.message)
  const frame = baseInput?.frame ?? 0
  if (source && (source.sceneChanged || source.input.seed !== seed)) throw new Error('원본 입력의 장면과 시드를 유지하세요.')
  if (source) checkInputEdit(source, [], baseInput!.sha256, frame)
  const track: InputTrack = { version: 1, item, fps: 60, seed,
    frames: presses.reduce((last, press) => Math.max(last, press[2]), source?.input.frames ?? 1), actions, presses: [] }
  if (track.frames > def.maxFrames) throw new Error(`입력은 게임 프레임 ${def.maxFrames - 1}까지만 저장할 수 있습니다.`)
  const edited = checkedPresses(track, presses)
  const saved = await writeSavedInput(game, item, {
    ...track, presses: source ? checkedPresses(track, branchPresses(source.input, edited, frame)) : edited,
    savedFrom: { session: 'agent', attempt: 0 }, savedAt: new Date().toISOString(), fingerprint: def.fingerprint,
    ...(baseInput ? { baseInput: { ...baseInput, frame } } : {})
  })
  const file = paths.input(game, saved.name)
  return { item, input: saved.name, path: relative(game, file), sha256: createHash('sha256').update(await readFile(file)).digest('hex'), fingerprint: def.fingerprint }
}

/** Edits for a one-off run live outside the game's saved inputs. */
export async function temporaryInput(input: InputTrack, presses: InputPress[]): Promise<{ file: string; out: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'wb-gym-input-'))
  const file = join(dir, 'input.json')
  const cleanup = () => rm(dir, { recursive: true, force: true })
  try {
    await writeFile(file, JSON.stringify({ ...input, presses }))
    return { file, out: join(dir, 'result.json'), cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}
