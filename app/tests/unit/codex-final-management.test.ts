import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, requestRedo, saveCriteria, sendToAgent } from '../../src/main/maker/usecases'
import { makeDisplayName, renameMake } from '../../src/main/maker/management'
import { registerMakerIpc } from '../../src/main/maker/ipc'
import type { MakerActionResult } from '../../src/shared/types'
import { newStatus } from './fixtures/maker/v3'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'

// No Electron, external agent, image editor or game process is started.
const ipc = vi.hoisted(() => ({ game: '', handlers: new Map<string, (...args: unknown[]) => unknown>(),
  trash: vi.fn(async (_path: string) => undefined), running: { state: 'running', pid: 12345 },
  agentRunOf: vi.fn(), continueAgent: vi.fn(), finishMake: vi.fn() }))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app' }, shell: { trashItem: ipc.trash }, BrowserWindow: {}, dialog: {} }))
vi.mock('../../src/main/config', () => ({ getGame: () => ({ path: ipc.game }) }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => ipc.handlers.set(name, fn) }))
vi.mock('../../src/main/maker/finish', () => ({ finishMake: ipc.finishMake }))

const NOW = '2026-11-15T00:00:00.000Z'
const store = () => createMakeStore(ipc.game)
const folder = (char = 'hero') => join(ipc.game, 'art/make', char)
const item = () => createAsset(store(), 'hero', { kind: 'item', item: { size: 24, held: false } }, NOW)
beforeEach(() => {
  ipc.game = mkdtempSync(join(tmpdir(), 'codex-final-management-'))
  vi.clearAllMocks(); ipc.handlers.clear(); ipc.agentRunOf.mockReturnValue(ipc.running)
  // The orchestrator's part the maker IPC uses (main/index.ts hands it the real one).
  registerMakerIpc({ runOf: ipc.agentRunOf, continueAfterDecision: ipc.continueAgent } as unknown as AgentOrchestrator)
})
afterEach(() => rmSync(ipc.game, { recursive: true, force: true }))

describe('final asset creation and management boundaries', () => {
  it('refuses a duplicate draft ID without changing its spec', () => {
    expect(item().ok).toBe(true)
    const before = readFileSync(join(folder(), 'spec.json'))
    expect(item().ok).toBe(false)
    expect(readFileSync(join(folder(), 'spec.json'))).toEqual(before)
  })
  it.each(['', ' ', '한글', 'two words', 'a-b', '../escape'])('refuses unsafe or invalid creation ID %j', (char) => {
    expect(createAsset(store(), char, { kind: 'item', item: { size: 24, held: false } }, NOW).ok).toBe(false)
    expect(existsSync(join(ipc.game, 'art/make/hero'))).toBe(false)
  })
  it.each(['한글 이름', '  여러 단어  ', '특수문자 !@#$()[]'])('renames display text %j without changing request identity', (name) => {
    expect(item().ok).toBe(true)
    const before = readFileSync(join(folder(), 'spec.json'))
    expect(renameMake(ipc.game, 'hero', name).ok).toBe(true)
    expect(makeDisplayName(ipc.game, 'hero')).toBe(name.trim())
    expect(readFileSync(join(folder(), 'spec.json'))).toEqual(before)
  })
  it.each(['', ' ', '\n', 'bad\nname'])('refuses invalid display text %j', (name) => {
    expect(item().ok).toBe(true)
    expect(renameMake(ipc.game, 'hero', name).ok).toBe(false)
  })
  it('permits a new make of an already registered ID without touching registered files', () => {
    const registered = join(ipc.game, 'assets/characters/hero')
    mkdirSync(registered, { recursive: true }); writeFileSync(join(registered, 'hero.png'), 'registered original')
    expect(item().ok).toBe(true)
    expect(readFileSync(join(registered, 'hero.png'), 'utf8')).toBe('registered original')
  })
  it('renames display metadata while an agent runs without changing its folder or spec', async () => {
    expect(item().ok).toBe(true)
    const before = readFileSync(join(folder(), 'spec.json'))
    const result = await ipc.handlers.get('makerRename')!('g', 'hero', '실행 중 이름') as MakerActionResult
    expect(result.ok).toBe(true)
    expect(makeDisplayName(ipc.game, 'hero')).toBe('실행 중 이름')
    expect(readFileSync(join(folder(), 'spec.json'))).toEqual(before)
  })
  it('must not trash a room folder while its agent is still running', async () => {
    expect(createAsset(store(), 'hero', {
      kind: 'map', map: { view: 'side', size: [16, 12], tileSize: 16, description: '동굴', tilesets: [], props: [] }
    }, NOW).ok).toBe(true)
    const result = await ipc.handlers.get('makerDelete')!('g', 'hero') as MakerActionResult
    expect(ipc.trash, 'the run must be refused or stopped before trashing its write directory').not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
  })
  it('past-design redo appends a decision, preserves downstream status and never rewrites approved/manual art', () => {
    const s = store()
    expect(createAsset(s, 'hero', { kind: 'template', template: 'human' }, NOW).ok).toBe(true)
    expect(saveCriteria(s, 'hero', { description: '검수 캐릭터', palette: { file: null, colors: ['#000000', '#ffffff'] } }).ok).toBe(true)
    expect(sendToAgent(s, 'hero', NOW).ok).toBe(true)
    const manifest = readFileSync(join(folder(), 'requests/manifest.json'))
    const status = { ...newStatus('05-joints'), char: 'hero', manifestSha256: createHash('sha256').update(manifest).digest('hex') }
    writeFileSync(join(folder(), 'status.json'), JSON.stringify(status))
    mkdirSync(join(folder(), '04-touch'), { recursive: true })
    writeFileSync(join(folder(), '04-touch/pixel.png'), 'approved pixels')
    writeFileSync(join(folder(), '04-touch/work.aseprite'), 'manual edits')
    const paths = ['spec.json', 'status.json', 'skeleton-ref.png', '04-touch/pixel.png', '04-touch/work.aseprite']
    const before = paths.map((path) => readFileSync(join(folder(), path)))
    const result = requestRedo(s, 'hero', '01-design', '첫 디자인만 다시 요청', NOW)
    expect(result).toEqual({ ok: true })
    expect(paths.map((path) => readFileSync(join(folder(), path)))).toEqual(before)
    const decisions = s.readDecisions('hero').decisions
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({ kind: 'redo', step: '01-design', reason: '첫 디자인만 다시 요청' })
    expect(getMake(s, 'hero', NOW)!.job.steps.find((step) => step.id === '01-design')!.waiting?.kind).toBe('redo')
  })
})
