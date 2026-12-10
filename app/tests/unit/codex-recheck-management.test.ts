import { legacyStaticSpec } from '../fixtures/maker'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, saveCriteria, sendToAgent } from '../../src/main/maker/usecases'
import { makeDisplayName } from '../../src/main/maker/management'
import { registerMakerIpc } from '../../src/main/maker/ipc'
import type { MakerActionResult } from '../../src/shared/types'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'

// No Electron, external agent, image editor or game process is started.
const ipc = vi.hoisted(() => ({ game: '', handlers: new Map<string, (...args: unknown[]) => unknown>(),
  trash: vi.fn(async (_path: string) => undefined), running: { state: 'running', pid: 12345 },
  agentRunOf: vi.fn(), agentWaiting: vi.fn(), continueAgent: vi.fn(), finishMake: vi.fn() }))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app' }, shell: { trashItem: ipc.trash }, BrowserWindow: {}, dialog: {} }))
vi.mock('../../src/main/config', () => ({ getGame: () => ({ path: ipc.game }) }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => ipc.handlers.set(name, fn) }))
vi.mock('../../src/main/maker/finish', () => ({ finishMake: ipc.finishMake }))

const NOW = '2026-11-15T00:00:00.000Z'
const store = () => createMakeStore(ipc.game)
const folder = (char = 'hero') => join(ipc.game, 'art/make', char)
/** An old item draft from before M35c: the app no longer starts one, so its spec is written as it was. */
const item = () => {
  const spec = legacyStaticSpec('hero', { kind: 'item', item: { size: 24, held: false } }, NOW)
  if (spec.ok) store().writeSpec('hero', spec.value)
  return spec
}
const room = () => createAsset(store(), 'hero', {
  kind: 'map', map: { view: 'side', size: [16, 12], tileSize: 16, description: '동굴', tilesets: [], props: [] }
}, NOW)
beforeEach(() => {
  ipc.game = mkdtempSync(join(tmpdir(), 'codex-final-management-'))
  vi.clearAllMocks(); ipc.handlers.clear(); ipc.agentRunOf.mockReturnValue(ipc.running); ipc.agentWaiting.mockReturnValue(null)
  // The orchestrator's part the maker IPC uses (main/index.ts hands it the real one).
  registerMakerIpc({ runOf: ipc.agentRunOf, waiting: ipc.agentWaiting, continueAfterDecision: ipc.continueAgent } as unknown as AgentOrchestrator)
})
afterEach(() => rmSync(ipc.game, { recursive: true, force: true }))

describe('recheck 3: deletion boundaries through actual main IPC', () => {
  it('leaves an old non-room production folder in place', () => {
    expect(item().ok).toBe(true)
    expect(() => ipc.handlers.get('makerDelete')!('g', 'hero')).toThrow('방 제작에만')
    expect(ipc.trash).not.toHaveBeenCalled()
    expect(existsSync(folder())).toBe(true)
  })
  it.each(['running', 'starting', 'queued'])('refuses deletion while %s', async (state) => {
    expect(room().ok).toBe(true)
    ipc.agentRunOf.mockReturnValue(state === 'running' ? ipc.running : null)
    ipc.agentWaiting.mockReturnValue(state === 'running' ? null : state)
    const result = await ipc.handlers.get('makerDelete')!('g', 'hero') as MakerActionResult
    expect(result.ok).toBe(false)
    expect(ipc.trash).not.toHaveBeenCalled()
    expect(existsSync(folder())).toBe(true)
  })
  it.each(['succeeded', 'failed', 'stopped', null])('permits deletion immediately after run state %s', async (state) => {
    expect(room().ok).toBe(true)
    ipc.agentRunOf.mockReturnValue(state ? { ...ipc.running, state } : null)
    const result = await ipc.handlers.get('makerDelete')!('g', 'hero') as MakerActionResult
    expect(result.ok).toBe(true)
    expect(ipc.trash).toHaveBeenCalledExactlyOnceWith(folder())
  })
  it('permits deletion immediately after waiting is cancelled', async () => {
    expect(room().ok).toBe(true); ipc.agentRunOf.mockReturnValue(null)
    ipc.agentWaiting.mockReturnValue('queued')
    expect((await ipc.handlers.get('makerDelete')!('g', 'hero') as MakerActionResult).ok).toBe(false)
    ipc.agentWaiting.mockReturnValue(null)
    expect((await ipc.handlers.get('makerDelete')!('g', 'hero') as MakerActionResult).ok).toBe(true)
  })
  it('another asset running does not block this asset deletion', async () => {
    expect(room().ok).toBe(true)
    ipc.agentRunOf.mockImplementation((target: { char: string }) => target.char === 'other' ? ipc.running : null)
    expect((await ipc.handlers.get('makerDelete')!('g', 'hero') as MakerActionResult).ok).toBe(true)
    expect(ipc.trash).toHaveBeenCalledExactlyOnceWith(folder())
  })
  it.each(['running', 'starting', 'queued'])('display rename during %s preserves request, folder and production files', async (state) => {
    expect(room().ok).toBe(true)
    const spec = getMake(store(), 'hero', NOW)!.spec
    expect(saveCriteria(store(), 'hero', { ...spec.criteria, description: '동굴', palette: { file: null, colors: ['#000000', '#ffffff'] } }).ok).toBe(true)
    expect(sendToAgent(store(), 'hero', NOW).ok).toBe(true)
    writeFileSync(join(folder(), 'status.json'), '{}')
    const files = ['spec.json', 'status.json', 'requests/manifest.json']
    const before = files.map((path) => readFileSync(join(folder(), path)))
    ipc.agentRunOf.mockReturnValue(state === 'running' ? ipc.running : null)
    ipc.agentWaiting.mockReturnValue(state === 'running' ? null : state)
    expect((await ipc.handlers.get('makerRename')!('g', 'hero', '새 표시 이름') as MakerActionResult).ok).toBe(true)
    expect(makeDisplayName(ipc.game, 'hero')).toBe('새 표시 이름')
    expect(files.map((path) => readFileSync(join(folder(), path)))).toEqual(before)
    expect(existsSync(folder())).toBe(true)
  })
})

