import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect } from 'vitest'
import { createEffect } from '../../../src/main/assets/playAssets'
import type { ToolOutcome } from '../../../src/main/mcp/bridge'
import { createToolHandler, type OpsDeps } from '../../../src/main/mcp/ops'
import { DEFAULT_COMBAT } from '../../../src/shared/combat'
import type { McpToolName } from '../../../src/shared/mcpCatalog'
import { parseEffect } from '../../../src/shared/playAssets'
import type { AppControlCommand, AppControlReply, ScreenState } from '../../../src/shared/types'

const REPO = join(__dirname, '..', '..', '..', '..')
const CHARS = join(REPO, 'examples/sprite-lab/assets/characters')

export function setupToolHandlerTests() {
  const fixture = {
    game: '',
    commands: [] as AppControlCommand[],
    unsaved: [] as string[],
    rendererReply: null as AppControlReply | null
  }
  const screen = (): ScreenState => ({ tab: 'skills', gameId: 'g1', modal: null, gymMode: 'experiments', stage: null, unsaved: fixture.unsaved })
  const deps = (): OpsDeps => ({
    games: () => [{ id: 'g1', path: fixture.game, name: 'Game', godotPath: null }],
    repo: REPO, python: 'python3', appVersion: 'test',
    renderer: async (command) => {
      fixture.commands.push(command)
      if (fixture.rendererReply) return fixture.rendererReply
      return { ok: true, screen: screen(), stage: null, timeline: null, png: null }
    },
    reveal: () => undefined,
    captureWindow: async () => null
  })
  const run = (tool: McpToolName, args: unknown): Promise<ToolOutcome> => createToolHandler(deps())(tool, args)
  const result = (outcome: ToolOutcome): Record<string, unknown> => {
    if (!outcome.ok) throw new Error(`${outcome.code}: ${outcome.message}`)
    return outcome.result as Record<string, unknown>
  }
  const ring = { name: '고리', style: 'ring', params: { color: '#ff8a2a', lifeMs: 220, startRadius: 2, endRadius: 14, thickness: 1, squash: 80 } }
  // Effects come from aixel (M35c); this stands in for one it sent.
  const addRing = (): void => {
    const parsed = parseEffect({ version: 1, ...ring, id: 'new' })
    if (!parsed.ok) throw new Error(parsed.problems.join(' · '))
    expect(createEffect(fixture.game, parsed.value)).toEqual({ ok: true, id: 'ring-1' })
  }
  const skill = { name: '내려찍기', character: 'slime_lava', motion: 'attack', activeStart: 3, hitFrame: 4, activeEnd: 5, hitboxes: [{ id: 'attack', from: 3, to: 5, group: 1, box: { x: 8, y: -40, width: 24, height: 28 } }],
    combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' } },
    damage: 1, cooldownMs: 600, staging: { hitstop: 70, flash: 90, knockback: 8, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 },
    effects: [{ effect: 'ring-1', at: 'hit', when: 'hit', attach: 'contact' }] }

  beforeEach(() => {
    fixture.game = mkdtempSync(join(tmpdir(), 'wb-ops-'))
    for (const [name, motion] of [['bat_cave', 'idle'], ['slime_lava', 'attack']]) {
      mkdirSync(join(fixture.game, 'assets/characters', name), { recursive: true })
      for (const file of [`${motion}.png`, 'asset.json']) copyFileSync(join(CHARS, name, file), join(fixture.game, 'assets/characters', name, file))
    }
    mkdirSync(join(fixture.game, '.workbench'))
    writeFileSync(join(fixture.game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    fixture.commands.length = 0
    fixture.unsaved = []
    fixture.rendererReply = null
  })
  afterEach(() => rmSync(fixture.game, { recursive: true, force: true }))

  return { fixture, screen, deps, run, result, addRing, skill }
}
