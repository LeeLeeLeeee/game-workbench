import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SoundGenerationRequest, SoundGenerationResult } from '../../shared/sounds'
import { MAX_TAKES, SOUND_KINDS, soundRequestProblem, soundRequestText } from '../../shared/soundRequest'
import { isRecord } from '../../shared/validators'
import { agentSettings, modelChoice } from '../config'
import { runAccountEnv } from '../agents/accounts'
import { agentEnv, findAgent } from '../agents/executable'
import { codexChoice } from '../agents/launch'
import { checkHeader } from './sounds'

let busy = false
/** The game is not a working directory. Only the takes the user picks will go through importSoundFiles. */
export async function generateSound(downloads: string, request: SoundGenerationRequest): Promise<SoundGenerationResult> {
  const { kind, description, takes } = request
  if (!SOUND_KINDS.some(k => k.id === kind) || typeof description !== 'string' || soundRequestProblem(request) ||
      !Number.isInteger(takes) || takes < 1 || takes > MAX_TAKES) {
    return { ok: false, message: '소리 설명과 길이(0.1~180초), 개수(1~3개)를 확인해 주세요.' }
  }
  if (busy) return { ok: false, message: '이미 소리를 만들고 있습니다. 끝나면 다시 시도해 주세요.' }
  busy = true
  try {
    const settings = agentSettings()
    const { path, problem } = await findAgent('codex', settings.codexPath)
    if (!path) return { ok: false, message: problem ?? '설정에서 Codex 위치를 확인해 주세요.' }
    const env = await runAccountEnv('codex', settings, await agentEnv(path))
    const parent = join(downloads, 'workbench-sounds')
    await mkdir(parent, { recursive: true })
    const cwd = await mkdtemp(join(parent, kind + '-'))
    const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', ...codexChoice(modelChoice('codex')), '-s', 'read-only', '-C', cwd, '-']
    const output = await new Promise<string>((resolve, reject) => {
      const child = execFile(path, args, { cwd, env, timeout: 1_200_000 * takes, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
        if (error && !stdout) reject(error)
        else resolve(stdout)
      })
      child.stdin?.on('error', reject).end(soundRequestText(request, 'app'))
    })
    const results = await Promise.allSettled(soundResults(output).slice(0, takes).map(async ([wav, data], index) => {
      const stem = kind + '-' + (index + 1)
      const name = stem + '.wav'
      const bytes = await download(wav)
      checkHeader(bytes, name)
      await writeFile(join(cwd, name), bytes, { flag: 'wx', mode: 0o600 })
      // A failed continuation download must not discard a playable take.
      if (data) await download(data).then(b => writeFile(join(cwd, stem + '.dat'), b, { flag: 'wx', mode: 0o600 })).catch(() => undefined)
      return { name, bytes }
    }))
    const files = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
    if (!files.length) return { ok: false, message: 'WAV 파일을 받지 못했습니다. Codex의 Sound 연결과 다운로드 권한을 확인해 주세요.' }
    return { ok: true, files }
  } catch {
    return { ok: false, message: 'Codex 실행을 마치지 못했습니다. 설정에서 Codex 경로와 로그인을 확인해 주세요. 만들어진 파일은 다운로드 폴더의 workbench-sounds에서 확인할 수 있습니다.' }
  } finally { busy = false }
}

interface SoundLink { url: string; size: number }

// Only consume the Sound tool's resource links. Never log the signed URLs or send them to the renderer.
function soundResults(output: string): [SoundLink, SoundLink | undefined][] {
  const wav = new Map<string, SoundLink>()
  const data = new Map<string, SoundLink>()
  for (const line of output.split('\n')) {
    let event: unknown
    try { event = JSON.parse(line) } catch { continue }
    if (!isRecord(event) || event.type !== 'item.completed' || !isRecord(event.item)) continue
    const item = event.item
    if (item.type !== 'mcp_tool_call' || item.server !== 'codex_apps' ||
        (item.tool !== 'sound.generate_audio' && item.tool !== 'sound.get_audio_result') ||
        !isRecord(item.result) || !Array.isArray(item.result.content)) continue
    for (const link of item.result.content) {
      if (!isRecord(link) || link.type !== 'resource_link' || !isRecord(link._meta) ||
          typeof link.uri !== 'string' || !link.uri.startsWith('sediment://') || typeof link.name !== 'string') continue
      const match = /^((?:sound|music)-\d{1,3}(?:\.\d{1,2})?s-[0-9a-f]{12})\.(wav|dat|latents)$/.exec(link.name)
      const url = link._meta['openai/downloadUrl']
      if (!match || typeof url !== 'string' || !/^https:\/\/sdmnt[a-z0-9]+\.oaiusercontent\.com\//.test(url)) continue
      const audio = match[2] === 'wav'
      if (link.mimeType !== (audio ? 'audio/wav' : 'application/octet-stream')) continue
      const size = link.size
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > (audio ? 116_000_000 : 10_485_760)) continue
      const target = audio ? wav : data
      target.set(match[1], { url, size })
    }
  }
  return [...wav].map(([key, file]) => [file, data.get(key)])
}

async function download({ url, size }: SoundLink): Promise<Buffer> {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) })
  if (response.status !== 200 || !response.body) throw new Error('Missing Sound download')
  const bytes = Buffer.alloc(size)
  let offset = 0
  const reader = response.body.getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (value.length > size - offset) {
      await reader.cancel()
      throw new Error('Oversized Sound download')
    }
    bytes.set(value, offset)
    offset += value.length
  }
  if (offset !== size) throw new Error('Incomplete Sound download')
  return bytes
}
