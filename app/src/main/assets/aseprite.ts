import { execFile, spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { AIXEL_ASEPRITE_BLOCK } from '../../shared/assetsStatus'
import { directionInfo } from '../../shared/maker/directions'
import type { ActionResult, MakerView } from '../../shared/types'
import { readAixelManagement } from '../aixel/library'
import { makerMigrationReason, migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { homedir } from 'node:os'
import { createMakeStore } from '../maker/store'
import { getMake } from '../maker/usecases'
import { readAssetInfo } from './layout'
import { assetFile, registeredDirectory } from './transfer'

function asepriteBinary(): string {
  const candidates = [
    ...((process.env.PATH ?? '').split(':').map((p) => join(p, 'aseprite'))),
    '/opt/homebrew/bin/aseprite', '/usr/local/bin/aseprite',
    join(homedir(), 'Applications/Aseprite.app/Contents/MacOS/aseprite'),
    '/Applications/Aseprite.app/Contents/MacOS/aseprite'
  ]
  const binary = candidates.find((p) => existsSync(p) && statSync(p).isFile())
  if (!binary) throw new Error('Aseprite 실행 파일이 없습니다. Aseprite를 설치하세요.')
  return binary
}

export function makerAsepriteFile(gamePath: string, view: Pick<MakerView, 'job' | 'dir' | 'spec'>, motion?: string): string | null {
  let requested = motion === '06-parts' ? join(motion, `${basename(view.dir)}.aseprite`)
    : motion === '04-touch' ? '04-touch/base.aseprite' : undefined
  if (motion?.startsWith('07-directions')) {
    const draw = 'skeleton' in view.spec ? directionInfo(view.spec)?.draw : undefined
    const direction = draw?.find((id) => motion === `07-directions/${id}`)
    if (direction === undefined) throw new Error('방향 이름이 올바르지 않습니다.')
    requested = `07-directions/${direction}.aseprite`
  }
  const candidates = requested ? [requested] : view.job.steps.slice().reverse().flatMap((step) => {
    const outputs = [...step.outputs.map((o) => o.file), ...step.candidates].filter((file) => !file.includes('/review/'))
    return [
      ...outputs.filter((file) => /\.(aseprite|ase)$/i.test(file)),
      ...(step.id === '04-touch' ? ['04-touch/base.aseprite'] : []),
      ...outputs.filter((file) => file.endsWith('.png'))
    ]
  })
  const root = resolve(gamePath, view.dir)
  for (const file of candidates) {
    const candidate = resolve(root, file)
    if (!candidate.startsWith(root + sep)) throw new Error('제작 폴더 안의 파일만 열 수 있습니다.')
    const path = assetFile(gamePath, candidate)
    if (path) return path
  }
  return null
}

export function asepriteAssetFile(gamePath: string, name: string, source: 'maker' | 'registered', motion?: string): string {
  if (source === 'maker') {
    const view = getMake(createMakeStore(gamePath), name, new Date().toISOString())
    if (!view) throw new Error('없는 제작 에셋입니다.')
    const reason = makerMigrationReason(gamePath, view.dir)
    if (reason) throw new Error(reason === migrationBusyText ? reason : AIXEL_ASEPRITE_BLOCK)
    const file = makerAsepriteFile(gamePath, view, motion)
    if (file) return file
    throw new Error('아직 열 수 있는 작업 파일이나 그림이 없습니다.')
  }
  if (source !== 'registered') throw new Error('에셋 종류가 올바르지 않습니다.')
  const dir = registeredDirectory(gamePath, name)
  if (migrationReservation(gamePath, { dir: relative(gamePath, dir) })) throw new Error(migrationBusyText)
  if (readAixelManagement(gamePath, dir)) throw new Error(AIXEL_ASEPRITE_BLOCK)
  const names = readdirSync(dir)
  if (names.includes('wall.json') && assetFile(gamePath, join(dir, 'asset.json')) && readAssetInfo(dir).kind === 'wall') {
    const picture = motion ?? 'walls'
    if (/[\\/]/.test(picture)) throw new Error('그림 이름이 올바르지 않습니다.')
    const sheet = assetFile(gamePath, join(dir, `${picture}.png`))
    if (sheet) return sheet
    throw new Error(`게임에 등록된 PNG가 없습니다: ${picture}.png`)
  }
  const candidates = [
    ...(motion && !/[\\/]/.test(motion) ? [join(dir, `${motion}.aseprite`), join(dir, `${motion}.ase`)] : []),
    ...names.filter((file) => /\.(aseprite|ase)$/i.test(file)).map((file) => join(dir, file)),
    // A character with parts keeps its layered file in 06-parts; one without parts, its confirmed 04 picture's.
    join(dir, '06-parts', `${name}.aseprite`), join(dir, '04-touch', 'base.aseprite'),
    join(gamePath, 'art', `${name}.aseprite`),
    ...(motion && !/[\\/]/.test(motion) ? [join(dir, `${motion}.png`)] : []),
    ...names.filter((file) => file.endsWith('.png') && !file.endsWith('_n.png')).map((file) => join(dir, file))
  ]
  for (const file of candidates) {
    const path = assetFile(gamePath, file)
    if (path) return path
  }
  throw new Error('열 수 있는 Aseprite 파일이나 PNG가 없습니다.')
}

export function launchAseprite(file: string): Promise<void> {
  const binary = asepriteBinary()
  const bundle = binary.match(/^(.*\.app)\/Contents\/MacOS\/[^/]+$/)?.[1]
  if (process.platform === 'darwin' && bundle) {
    return new Promise((resolve, reject) => execFile('/usr/bin/open', ['-a', bundle, file], (error) => error ? reject(error) : resolve()))
  }
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [file], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

export async function openAssetInAseprite(gamePath: string, name: string, source: 'maker' | 'registered', motion?: string, open: (file: string) => Promise<void> = launchAseprite): Promise<ActionResult> {
  try {
    await open(asepriteAssetFile(gamePath, name, source, motion))
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
