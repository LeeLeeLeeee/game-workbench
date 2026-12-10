import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset } from '../../src/main/maker/usecases'
import { makeDisplayName, renameMake } from '../../src/main/maker/management'
import { registerMakerIpc } from '../../src/main/maker/ipc'
import type { MakerActionResult } from '../../src/shared/types'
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
const item = () => createAsset(store(), 'hero', { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '숲길' } }, NOW)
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
    expect(createAsset(store(), char, { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '숲길' } }, NOW).ok).toBe(false)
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
})
