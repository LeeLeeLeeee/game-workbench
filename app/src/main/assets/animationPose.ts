import { spawn } from 'node:child_process'
import { relative, join } from 'node:path'
import { app, ipcMain, type WebContents } from 'electron'
import { PNG } from 'pngjs'
import { IPC, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../../shared/ipc'
import type { PoseRig, PosePoint, PoseSession, WeaponTips } from '../../shared/animationPose'
import { getGame } from '../config'
import { toolEnv } from '../agents/executable'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { makeDir } from '../maker/store'
import { isRecord } from '../workbench'
import { registeredDirectory, registeredDirectoryForWrite } from './registeredDirectory'
import { CHARACTER_RIG, registrationBytes, registrationPath, rigPartNames } from './registrationOutput'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'
import { PoseWorker } from './poseWorker'

const TIP_FILE = 'weapon-tips.json'

export function readRegisteredPoseRig(game: string, asset: string) {
  const folder = relative(game, registeredDirectory(game, asset))
  const rigFile = registrationBytes(game, `${folder}/${CHARACTER_RIG}`)
  if (!rigFile) return null
  const rig: unknown = JSON.parse(rigFile.toString('utf8'))
  const parts = rigPartNames(rig).sort().map((name) => {
    const path = `${folder}/06-parts/parts/${name}.json`
    const bytes = registrationBytes(game, path)
    if (!bytes) throw new Error(`등록된 리그의 부위 파일이 없습니다. ${path}`)
    return { name, bytes }
  })
  const hash = sha256(JSON.stringify([sha256(rigFile), parts.map(({ name, bytes }) => [name, sha256(bytes)])]))
  return { folder, hash, rig, parts: Object.fromEntries(parts.map(({ name, bytes }) => [name, JSON.parse(bytes.toString('utf8')) as unknown])) }
}

const point = (at: unknown): at is PosePoint =>
  Array.isArray(at) && at.length === 2 && at.every((n) => typeof n === 'number' && Number.isInteger(n))

function readTips(game: string, folder: string, hash: string, rig: PoseRig): WeaponTips {
  const bytes = registrationBytes(game, `${folder}/${TIP_FILE}`)
  if (!bytes) return {}
  const data: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(data) || data.version !== 1 || data.rigSha256 !== hash || !isRecord(data.tips)) return {}
  const tips = data.tips
  return Object.fromEntries(rig.weapons.flatMap(({ slot, size }) => {
    const at = tips[slot]
    return point(at) && at.every((value, axis) => value >= 0 && value < size[axis]) ? [[slot, at]] : []
  }))
}

type Session = {
  id: string
  gameId: string
  game: string
  asset: string
  folder: string
  hash: string
  worker?: PoseWorker
  rig?: PoseRig
  tips: WeaponTips
  dispose: () => void
}

export function registerAnimationPoseIpc(repo: string): (gameId: string | null) => void {
  const sessions = new Map<number, Session>()
  const script = join(repo, 'tools/animate/pose_preview.py')

  function handle<M extends InvokeMethod>(
    method: M,
    fn: (sender: WebContents, ...args: InvokeArgs<M>) => InvokeResult<M> | Promise<InvokeResult<M>>
  ): void {
    ipcMain.handle(IPC[method], (event, ...args: unknown[]) => fn(event.sender, ...(args as InvokeArgs<M>)))
  }

  const current = (sender: WebContents, id: string): Session | undefined => {
    const session = sessions.get(sender.id)
    return session?.id === id ? session : undefined
  }

  function requireCurrent(session: Session): void {
    const now = readRegisteredPoseRig(session.game, session.asset)
    if (getGame(session.gameId).path === session.game && now?.hash === session.hash && now.folder === session.folder) return
    session.dispose()
    throw new Error('등록된 부위가 바뀌었습니다. 자세 편집을 닫고 다시 열어 확인해 주세요.')
  }

  handle('animationPoseOpen', async (sender, id, gameId, asset, canvas): Promise<PoseSession | null> => {
    sessions.get(sender.id)?.dispose()
    const game = getGame(gameId).path
    const snapshot = readRegisteredPoseRig(game, asset)
    if (!snapshot) return null
    const key = sender.id
    const dispose = (): void => {
      if (sessions.get(key) !== session) return
      sessions.delete(key)
      sender.off('destroyed', dispose)
      sender.off('render-process-gone', dispose)
      session.worker?.close()
    }
    const session: Session = { id, gameId, game, asset, folder: snapshot.folder, hash: snapshot.hash, tips: {}, dispose }
    sessions.set(key, session)
    sender.once('destroyed', dispose)
    sender.once('render-process-gone', dispose)
    try {
      const env = await toolEnv()
      if (sessions.get(key) !== session) return null
      const worker = new PoseWorker(() => spawn('python3', ['-u', script], { cwd: repo, env }),
        { sha: snapshot.hash, rig: snapshot.rig, parts: snapshot.parts })
      session.worker = worker
      const rig = await worker.open()
      if (rig.canvas[0] !== canvas[0] || rig.canvas[1] !== canvas[1]) {
        throw new Error('선택한 기준 프레임과 등록 부위의 그림 크기가 다릅니다.')
      }
      session.rig = rig
      session.tips = readTips(game, snapshot.folder, snapshot.hash, rig)
      return { id, sha256: snapshot.hash, rig, tips: session.tips }
    } catch (error) {
      dispose()
      throw error
    }
  })

  handle('animationPoseClose', (sender, id) => { current(sender, id)?.dispose() })
  handle('animationPoseRender', (sender, id, request) => {
    const session = current(sender, id)
    if (!session?.rig || !session.worker) return null
    if (!Number.isInteger(request.frame) || request.frame < 1 || request.frame > 16) throw new Error('자세의 프레임 번호를 확인해 주세요.')
    return session.worker.render(request, session.tips)
  })
  handle('animationPoseCheck', (sender, id) => {
    const session = current(sender, id)
    if (!session?.rig) throw new Error('자세 편집을 다시 열어 주세요.')
    requireCurrent(session)
  })
  handle('animationPoseSaveTip', (sender, id, slot, at) => {
    const session = current(sender, id)
    const rig = session?.rig
    const weapon = rig?.weapons.find((item) => item.slot === slot)
    if (!session || !rig || !weapon) throw new Error('등록된 무기 부위를 다시 골라 주세요.')
    const [width, height] = weapon.size
    if (!point(at) || at[0] < 0 || at[0] >= width || at[1] < 0 || at[1] >= height ||
      !PNG.sync.read(Buffer.from(weapon.image.split(',')[1], 'base64')).data[(at[1] * width + at[0]) * 4 + 3]) {
      throw new Error('무기 그림에서 색이 있는 칸을 찍어 주세요.')
    }
    const { game, asset, folder, hash } = session
    const maker = relative(game, join(makeDir(game), asset))
    return withRegistrationLock(game, maker, folder, () => {
      requireCurrent(session)
      registeredDirectoryForWrite(game, asset)
      if (pendingRegistration(game, maker, folder)) throw new Error('중단된 에셋 등록을 먼저 복구하세요.')
      const tips = { ...readTips(game, folder, hash, rig), [slot]: at }
      const file = registrationPath(game, `${folder}/${TIP_FILE}`)
      writeJsonAtomic(file.path, { version: 1, rigSha256: hash, tips }, false)
      session.tips = tips
      return tips
    })
  })

  app.on('will-quit', () => { for (const session of sessions.values()) session.dispose() })
  return (gameId) => {
    for (const session of sessions.values()) if (session.gameId !== gameId) session.dispose()
  }
}
