import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { generateSound } from '../../src/main/assets/generateSound'

let root: string
vi.mock('../../src/main/config', () => ({ agentSettings: () => ({ codexPath: join(root, 'codex') }), modelChoice: () => ({ model: null, effort: null }) }))
const request = { kind: 'effect', seconds: '1', takes: 1, description: '딸깍 $(exit 42)' } as const
function program(code: string): void {
  writeFileSync(join(root, 'codex'), '#!/bin/sh\n' + code, { mode: 0o700 })
}
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'wb-sound-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

const wav = 'RIFF1234WAVEdata'
function link(id: string, ext = 'wav') {
  return { type: 'resource_link', uri: 'sediment://' + id + '.' + ext, name: 'sound-1s-' + id + '.' + ext,
    mimeType: ext === 'wav' ? 'audio/wav' : 'application/octet-stream', size: wav.length,
    _meta: { 'openai/downloadUrl': 'https://sdmnttest.oaiusercontent.com/' + id + '.' + ext } }
}
function event(content: ReturnType<typeof link>[], server = 'codex_apps') {
  return JSON.stringify({ type: 'item.completed', item: { type: 'mcp_tool_call', server, tool: 'sound.get_audio_result', result: { content } } })
}
function respond(...lines: string[]) {
  program(`case "$*" in *딸깍*|*network_access=true*) exit 1;; esac
case "$*" in *--json*read-only*) ;; *) exit 1;; esac
text=$(cat)
for word in '딸깍' '30ms' '1 dBFS'; do echo "$text" | grep -q "$word" || exit 1; done
cat <<'RESULT'
${lines.join('\n')}
RESULT`)
}
const first = link('123456789abc')
const second = link('223456789abc')
const download = vi.fn(async () => new Response(wav))
beforeEach(() => { download.mockClear(); vi.stubGlobal('fetch', download) })
afterEach(() => vi.unstubAllGlobals())

it('saves Sound files from the private pipe once, without giving Codex write access or sending the prompt as an argument', async () => {
  const done = event([first, link('123456789abc', 'dat')])
  respond(done, done, event([second]))
  const result = await generateSound(root, { ...request, takes: 2 })
  expect(result.ok && result.files.map(f => f.name)).toEqual(['effect-1.wav', 'effect-2.wav'])
  expect(download).toHaveBeenCalledTimes(3)
  const parent = join(root, 'workbench-sounds')
  const folder = join(parent, readdirSync(parent)[0])
  expect(readdirSync(folder).sort()).toEqual(['effect-1.dat', 'effect-1.wav', 'effect-2.wav'])
})
it('keeps valid takes when another is missing or broken', async () => {
  respond(event([first]), event([second]))
  download.mockResolvedValueOnce(new Response('bad'))
  const result = await generateSound(root, { ...request, takes: 3 })
  expect(result.ok && result.files.map(f => f.name)).toEqual(['effect-2.wav'])
})
it('ignores other servers, message text, oversized results and untrusted download locations', async () => {
  respond(event([first], 'other'), JSON.stringify({ type: 'agent_message', content: [first] }),
    event([{ ...first, size: 500_000_000 }, { ...second, _meta: { 'openai/downloadUrl': 'https://sdmnttest.oaiusercontent.com.example.org/' } }]))
  expect((await generateSound(root, request)).ok).toBe(false)
  expect(download).not.toHaveBeenCalled()
})
it.each(['exit 1', 'true', 'echo broken', 'ln -s /etc/hosts effect-1.wav'])('rejects failed or invalid output (%s)', async code => {
  program(code)
  expect((await generateSound(root, request)).ok).toBe(false)
})
it.each([{ takes: 0 }, { takes: 4 }, { seconds: '181' }, { description: ' ' }])('validates before launching (%j)', async bad => {
  program('printf RIFF1234WAVEdata > effect-1.wav')
  expect((await generateSound(root, { ...request, ...bad })).ok).toBe(false)
})

it('accepts a ready generate_audio result and rejects an invalid WAV or extra bytes', async () => {
  respond(event([first, second, link('323456789abc')]).replace('sound.get_audio_result', 'sound.generate_audio'))
  download.mockResolvedValueOnce(new Response('broken'.padEnd(wav.length)))
    .mockResolvedValueOnce(new Response(wav + 'x'))
  const result = await generateSound(root, { ...request, takes: 3 })
  expect(result.ok && result.files.map(f => f.name)).toEqual(['effect-3.wav'])
})
