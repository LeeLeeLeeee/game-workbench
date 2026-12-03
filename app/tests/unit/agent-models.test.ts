// 2026-11-17: 설정's model lists. Codex's catalog (`codex debug models`, or its models_cache.json when that fails) and
// the aliases `claude --help` quotes for --model; kept in userData/agent-models.json. No real claude / codex runs:
// small shell scripts stand in for them.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentModelList } from '../../src/shared/agents'
import { CLAUDE_FALLBACK, listAgyModels, listClaudeModels, listCodexModels, NO_MODEL_LISTS, parseClaudeAliases, parseCodexModels, readModelLists, refreshModelLists } from '../../src/main/agents/models'

// The login shell is not asked in tests.
vi.mock('../../src/main/agents/executable', () => ({ agentEnv: async () => ({ ...process.env }) }))

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'agent-models-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** An executable that prints `out` and exits with `code` (stderr `err`). */
function program(name: string, out: string, code = 0, err = ''): string {
  const file = join(dir, name)
  writeFileSync(file, `#!/bin/sh\ncat <<'WB_EOF'\n${out}\nWB_EOF\n${err ? `echo '${err}' >&2\n` : ''}exit ${code}\n`)
  chmodSync(file, 0o755)
  return file
}

const CATALOG = JSON.stringify({ models: [
  { slug: 'gpt-6.1-sol', display_name: 'GPT-6.1-Sol', visibility: 'list', supported_reasoning_levels: [{ effort: 'low', description: 'Fast' }] },
  { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide' },
  { slug: 'gpt-6.1-terra', display_name: 'GPT-6.1 Terra', visibility: 'list' },
  { slug: 'bad name', display_name: 'Two words', visibility: 'list' },
  { slug: 'gpt-plain', visibility: 'list' },
  'not a model',
  { slug: 'codex-auto-review', display_name: 'Codex Auto Review', visibility: 'hide' }
] })

const HELP = `Usage: claude [options] [command] [prompt]

Options:
  --effort <level>                      Effort level for the current session
                                        (e.g. 'low', 'high')
  --model <model>                       Model for the current session. Use an
                                        alias for the latest model (e.g.
                                        'fable', 'opus', or 'sonnet') or a
                                        model's full name.
  -p, --print                           Print response and exit (useful for
                                        pipes). 'quoted'
`

describe('the Codex catalog', () => {
  it('offers the listed models in catalog order as "name (slug)"; hidden ones and names that are not one argument are left out', () => {
    expect(parseCodexModels(CATALOG)).toEqual([
      { value: 'gpt-6.1-sol', label: 'GPT-6.1-Sol (gpt-6.1-sol)' },
      { value: 'gpt-6.1-terra', label: 'GPT-6.1 Terra (gpt-6.1-terra)' },
      { value: 'gpt-plain', label: 'gpt-plain' }
    ])
  })

  it('is not one when the text is not JSON or has no models', () => {
    expect(parseCodexModels('error: unknown command')).toBeNull()
    expect(parseCodexModels('{"fetched_at":"x"}')).toBeNull()
    expect(parseCodexModels('null')).toBeNull()
  })
})

describe('Claude Code --help', () => {
  it('gives the aliases quoted for --model only, in order', () => {
    expect(parseClaudeAliases(HELP)).toEqual(['fable', 'opus', 'sonnet'])
  })

  it('gives none when --model quotes no alias or is missing', () => {
    expect(parseClaudeAliases('Options:\n  --model <model>   Model for the current session.\n  --effort <level>  Effort (e.g. \'low\')\n')).toEqual([])
    expect(parseClaudeAliases('Usage: claude\n  --print  Print (e.g. \'json\')\n')).toEqual([])
    expect(parseClaudeAliases('')).toEqual([])
  })
})

describe('one agent\'s list', () => {
  it('comes from the CLI when it answers', async () => {
    const claude = program('claude', HELP)
    const codex = program('codex', CATALOG)
    expect(await listClaudeModels({ path: claude, problem: null })).toEqual({
      models: [{ value: 'fable', label: 'fable' }, { value: 'opus', label: 'opus' }, { value: 'sonnet', label: 'sonnet' }], problem: null })
    const listed = await listCodexModels({ path: codex, problem: null }, join(dir, 'none.json'))
    expect(listed.problem).toBeNull()
    expect(listed.models.map((m) => m.value)).toEqual(['gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-plain'])
  })

  it('reads the agy TSV catalog in order and reports unreadable output', async () => {
    const agy = program('agy', 'gemini-4\tGemini 4\ninvalid row\ngemini-4\tduplicate\nclaude-test\tClaude Test')
    expect(await listAgyModels({ path: agy, problem: null })).toEqual({ models: [
      { value: 'gemini-4', label: 'Gemini 4 (gemini-4)' },
      { value: 'claude-test', label: 'Claude Test (claude-test)' }
    ], problem: null })
    const garbled = program('agy2', 'not TSV')
    expect(await listAgyModels({ path: garbled, problem: null })).toEqual({ models: [], problem: 'agy에서 모델 목록을 읽지 못했습니다.' })
  })

  it('Claude Code: opus and sonnet with why, when the help names no alias or it cannot run', async () => {
    const quiet = program('claude', 'Options:\n  --model <model>  Model for the current session.')
    const fallback = CLAUDE_FALLBACK.map((value) => ({ value, label: value }))
    expect(await listClaudeModels({ path: quiet, problem: null })).toEqual({ models: fallback, problem: 'Claude Code 도움말에서 모델 이름을 찾지 못해 opus, sonnet만 보여 줍니다.' })
    const missing = await listClaudeModels({ path: null, problem: 'Claude Code(claude)를 찾지 못했습니다.' })
    expect(missing).toEqual({ models: fallback, problem: 'Claude Code 도움말에서 모델 이름을 찾지 못해 opus, sonnet만 보여 줍니다: Claude Code(claude)를 찾지 못했습니다.' })
  })

  it('Codex: its own models_cache.json when the command fails, else none with why', async () => {
    const failing = program('codex', '', 2, 'error: unrecognized subcommand debug')
    const cache = join(dir, 'models_cache.json')
    writeFileSync(cache, JSON.stringify({ fetched_at: '2026-11-17T00:00:00Z', etag: 'x', ...JSON.parse(CATALOG) }))
    const cached = await listCodexModels({ path: failing, problem: null }, cache)
    expect(cached.models.map((m) => m.value)).toEqual(['gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-plain'])
    expect(cached.problem).toBe('Codex 목록을 불러오지 못해 Codex가 저장해 둔 목록을 보여 줍니다: error: unrecognized subcommand debug')
    expect(await listCodexModels({ path: failing, problem: null }, join(dir, 'none.json'))).toEqual({ models: [], problem: 'Codex 목록을 불러오지 못했습니다: error: unrecognized subcommand debug' })
    const garbled = program('codex2', 'not json')
    expect(await listCodexModels({ path: garbled, problem: null }, join(dir, 'none.json'))).toEqual({ models: [], problem: 'Codex 목록을 불러오지 못했습니다: 목록을 읽을 수 없습니다.' })
  })
})

describe('the kept lists', () => {
  it('are written by 목록 새로 받기 and read back as they were', async () => {
    const file = join(dir, 'agent-models.json')
    expect(readModelLists(file)).toBeNull()
    const lists: Record<string, AgentModelList> = {
      claude: { models: [{ value: 'opus', label: 'opus' }], problem: null },
      codex: { models: [], problem: 'Codex 목록을 불러오지 못했습니다: x' },
      agy: { models: [], problem: null }
    }
    const view = await refreshModelLists(file, async (agent) => lists[agent])
    expect(view).toEqual({ fetchedAt: expect.any(String), lists })
    expect(Number.isNaN(Date.parse(view.fetchedAt!))).toBe(false)
    expect(readModelLists(file)).toEqual(view)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(view)
  })

  it('are none when the file is not theirs (written again on the next 목록 새로 받기)', () => {
    const file = join(dir, 'agent-models.json')
    for (const text of ['{', '[]', JSON.stringify(NO_MODEL_LISTS), JSON.stringify({ fetchedAt: 'x', lists: { claude: { models: [], problem: null } } }),
      JSON.stringify({ fetchedAt: 'x', lists: { claude: { models: [{ value: 1 }], problem: null }, codex: { models: [], problem: null } } })]) {
      writeFileSync(file, text)
      expect(readModelLists(file)).toBeNull()
    }
  })
})
