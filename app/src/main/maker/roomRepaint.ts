import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { isDesignBackground } from '../../shared/maker/map'
import type { RoomImage } from '../../shared/maker/roomGround'
import { scaleRoomSprite } from '../../shared/maker/roomLight'
import { repaintPrompt, repaintSource, repaintTooLong, repaintTooLongMessage, type RepaintJob, type RepaintRequest, type RepaintState } from '../../shared/maker/roomRepaint'
import { toolEnv } from '../agents/executable'
import { readRoomPicture } from '../assets/mapPictures'
import { registeredBasePicture } from '../assets/scan'
import { readJsonOptional, sha256, writeJsonAtomic } from '../infra/jsonStore'
import { currentRoomVersion, importRoomPicture, repaintRoomInput } from './roomEditor'

type Job = RepaintJob & { pid: number; at: number }
// A hung request, or another program given its PID after a restart, must not hold the room forever.
const LIMIT_MS = 20 * 60_000
const changed = '방이나 배경이 바뀌었습니다. 최신 방에서 다시 확인하세요.'

function heroBytes(game: string, player?: string) {
  const file = player && registeredBasePicture(game, player)
  return file ? readFileSync(file) : null
}

export function repaintHero(game: string, room: string) {
  const { map } = repaintRoomInput(game, room)
  const bytes = heroBytes(game, map.actors.find(a => a.tag === 'player')?.asset)
  return bytes && readRoomPicture(bytes, '주인공')
}

// Search only the narrow rim. Never propagate a borrowed colour across a large hole.
function nearestSolid(image: RoomImage, before: RoomImage, i: number) {
  const x = i / 4 % image.width, y = Math.floor(i / 4 / image.width)
  const radius = 8
  let nearest = -1, best = radius ** 2 + 1
  for (let v = Math.max(0, y - radius); v <= Math.min(image.height - 1, y + radius); v++) {
    for (let u = Math.max(0, x - radius); u <= Math.min(image.width - 1, x + radius); u++) {
      const j = (v * image.width + u) * 4
      const distance = (v - y) ** 2 + (u - x) ** 2
      if (distance >= best || image.data[j + 3] < 240 || before.data[j + 3] < 128) continue
      best = distance
      nearest = j
    }
  }
  return nearest
}

export function normalizeRepaint(bytes: Buffer, before: RoomImage) {
  const { width, height } = before
  const raw = readRoomPicture(bytes, '받은 배경').image
  if (Math.abs(raw.width * height / (raw.height * width) - 1) > 0.01) {
    throw new Error(`그림 비율이 달라요. 기존 ${width}×${height}, 받은 그림 ${raw.width}×${raw.height}. 배경을 그대로 뒀습니다.`)
  }
  const image = scaleRoomSprite(raw, width, height, 'smooth')
  const { data } = image
  let filled = 0, visible = 0
  for (let i = 0; i < data.length; i += 4) {
    const alpha = before.data[i + 3]
    if (!alpha) {
      data.fill(0, i, i + 4)
      continue
    }
    visible += alpha
    // PNG stores straight RGB. Keep translucent colours unless a dark fringe contrasts with the solid interior.
    const opacity = data[i + 3], peak = Math.max(data[i], data[i + 1], data[i + 2])
    if (opacity >= 240 || (opacity && peak > 24)) continue
    const j = nearestSolid(image, before, i)
    if (opacity && (j < 0 || Math.max(data[j], data[j + 1], data[j + 2]) <= peak * 2 + 24)) continue
    if (j >= 0) {
      data.set(data.subarray(j, j + 3), i)
      continue
    }
    data.set(before.data.subarray(i, i + 3), i)
    filled += alpha
  }
  for (let i = 3; i < data.length; i += 4) data[i] = before.data[i]
  const restoredPercent = visible && filled / visible >= 0.01 ? Math.round(filled * 100 / visible) : 0
  return { image, restoredPercent, size: [raw.width, raw.height] as [number, number] }
}

// A detached request survives closing the editor. Only a completed gen.sh receipt permits preview or import.
export async function roomRepaint(game: string, room: string, request: RepaintRequest, root: string, repo: string): Promise<RepaintState> {
  const folder = join(root, sha256(JSON.stringify([game, room])))
  const record = join(folder, 'job.json')
  const env = request.action === 'start' ? await toolEnv() : undefined
  const job = readJsonOptional(record) as Job | null
  if (job && !/^[a-f0-9-]{36}$/.test(job.token)) throw new Error('배경 요청 기록을 읽을 수 없습니다.')
  if (request.action === 'start') {
    if (job) throw new Error('먼저 이전 배경 요청을 확인하세요.')
    const { map, revision, bytes } = repaintRoomInput(game, room)
    const picture = repaintSource(map)
    if (!picture || picture === 'paint' || revision !== request.revision) throw new Error(changed)
    const source = bytes(picture)
    if (!source || sha256(source) !== request.hash) throw new Error(changed)
    const hero = request.heroHash && heroBytes(game, map.actors.find(a => a.tag === 'player')?.asset)
    if (request.heroHash && (!hero || sha256(hero) !== request.heroHash)) throw new Error(changed)
    if (!request.prompt.trim() || request.prompt.length > 2000) throw new Error('부탁 글을 1~2000자로 적어 주세요.')
    const { width, height } = readRoomPicture(source, picture.file).image
    if (repaintTooLong(width, height)) throw new Error(repaintTooLongMessage)
    const token = randomUUID(), dir = join(folder, token)
    const prompt = repaintPrompt(request.prompt, width, height, !!hero, !!picture.repeat)
    mkdirSync(join(dir, '05-repaint'), { recursive: true })
    writeJsonAtomic(join(dir, 'spec.json'), { kind: 'map' })
    writeFileSync(join(dir, 'source.png'), source)
    if (hero) writeFileSync(join(dir, 'style-ref.png'), hero)
    writeFileSync(join(dir, '05-repaint/background-v1.prompt.txt'), prompt)
    const child = spawn('zsh', [join(repo, 'tools/map/gen.sh'), dir, '05-repaint/background-v1', join(dir, 'source.png')],
      { cwd: dir, env, detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
    const started = { token, revision, hash: request.hash, picture, prompt }
    writeJsonAtomic(record, { ...started, pid: child.pid ?? 0, at: Date.now() })
    return { ...started, status: 'running' }
  }
  if (!job) return { status: 'idle' }
  const { token, pid, at, ...details } = job
  if (request.action !== 'status' && request.token !== token) throw new Error(changed)
  const dir = join(folder, token), base = join(dir, '05-repaint/background-v1')
  if (!existsSync(base + '.json') && pid > 0 && Date.now() - at < LIMIT_MS) {
    try {
      process.kill(pid, 0)
      return { ...details, token, status: 'running' }
    } catch { /* The process may have finished between checking the receipt and checking its PID. */ }
  }
  if (request.action === 'discard') {
    rmSync(dir, { recursive: true, force: true })
    rmSync(record)
    return { status: 'idle' }
  }
  try {
    if (!existsSync(base + '.json') || !existsSync(base + '.png') || !lstatSync(base + '.png').isFile()) {
      throw new Error('배경을 받지 못했습니다. 원래 배경은 그대로입니다. Codex 연결을 확인하세요.')
    }
    const before = readRoomPicture(readFileSync(join(dir, 'source.png')), '보낸 배경')
    if (before.hash !== job.hash) throw new Error('보낸 배경을 확인할 수 없습니다.')
    const result = normalizeRepaint(readFileSync(base + '.png'), before.image)
    if (request.action === 'status') return { ...details, token, status: 'ready', ...result }
    const { revision, map, bytes } = repaintRoomInput(game, room)
    const source = repaintSource(map)
    if (!source || source === 'paint' || revision !== request.revision || source.id !== job.picture.id ||
        sha256(bytes(source) ?? '') !== job.hash) throw new Error(changed)
    currentRoomVersion(game, room, revision)
    const png = new PNG({ width: result.image.width, height: result.image.height })
    png.data = Buffer.from(result.image.data)
    return { status: 'applied', result: importRoomPicture(game, room, {
      bytes: PNG.sync.write(png), ...(isDesignBackground(source.id) && { repaintDesign: true })
    }) }
  } catch (error) {
    if (request.action === 'apply') throw error
    return { status: 'failed', token, message: error instanceof Error ? error.message : '그림을 읽을 수 없습니다.' }
  }
}
