import { linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { validHash } from './registrationState'

const staging = (destination: string) => join(destination, '.workbench-animation-publish')
const journalName = 'journal.json'
const manifestName = 'asset.json'
const outputs = [['sheet', '.png', 'pngHash'], ['draft', '.aseprite', 'aseHash']] as const

interface Publication {
  id: string
  motion: string
  at: string
  requestHash: string
  manifestHash: string
  pngHash: string
  aseHash: string
}

function stat(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })
}

function fileHash(path: string): string | null {
  const entry = stat(path)
  if (!entry) return null
  if (!entry.isFile()) throw new Error(`동작 등록에 일반 파일이 필요합니다: ${path}`)
  return sha256(readFileSync(path))
}

export function hasAnimationPublication(destination: string): boolean {
  return stat(staging(destination)) !== undefined
}

function readJournal(file: string): Publication | null {
  const entry = stat(file)
  if (!entry) return null
  if (!entry.isFile()) throw new Error('동작 등록 일지가 일반 파일이 아닙니다.')
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(raw) || raw.version !== 1 || typeof raw.id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw.id) ||
      typeof raw.motion !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(raw.motion) ||
      typeof raw.at !== 'string' || !Number.isFinite(Date.parse(raw.at)) || !validHash(raw.requestHash) ||
      !validHash(raw.manifestHash) || !validHash(raw.pngHash) || !validHash(raw.aseHash)) {
    throw new Error('중단된 동작 등록의 일지를 읽을 수 없습니다.')
  }
  return { id: raw.id, motion: raw.motion, at: raw.at, requestHash: raw.requestHash,
    manifestHash: raw.manifestHash, pngHash: raw.pngHash, aseHash: raw.aseHash }
}

function writeReceipt(dir: string, publication: Publication) {
  const file = join(dir, 'published.json')
  if (!stat(file)) writeJsonAtomic(file, { version: 1, at: publication.at, motion: publication.motion })
}

/** Called under the same registration lock as publication. */
export function recoverAnimationPublication(destination: string, requestDir: (id: string) => string): void {
  const folder = staging(destination)
  const staged = stat(folder)
  if (!staged) return
  if (!staged.isDirectory()) throw new Error('동작 등록 일지 경로가 일반 폴더가 아닙니다.')
  const publication = readJournal(join(folder, journalName))
  if (publication && stat(join(folder, manifestName))) {
    // The manifest was not renamed. Only undo links to the staged bytes; keep editor saves.
    for (const [name, extension, digest] of outputs) {
      const source = stat(join(folder, name))
      const target = join(destination, publication.motion + extension)
      const current = stat(target)
      if (source?.isFile() && current?.isFile() && source.dev === current.dev && source.ino === current.ino &&
          fileHash(target) === publication[digest]) rmSync(target)
    }
  } else if (publication && fileHash(join(destination, manifestName)) === publication.manifestHash) {
    const dir = requestDir(publication.id)
    if (fileHash(join(dir, 'request.json')) === publication.requestHash) writeReceipt(dir, publication)
  }
  rmSync(folder, { recursive: true })
}

export function commitAnimationPublication(destination: string, dir: string, before: string | null,
  publication: Publication, manifest: Buffer, sheet: Buffer, draft: Buffer): void {
  const folder = staging(destination)
  mkdirSync(folder)
  try {
    writeFileSync(join(folder, '.gitignore'), '*\n')
    writeFileSync(join(folder, 'sheet'), sheet)
    writeFileSync(join(folder, 'draft'), draft)
    writeFileSync(join(folder, manifestName), manifest)
    writeJsonAtomic(join(folder, journalName), { version: 1, ...publication })
    for (const [name, extension] of outputs) linkSync(join(folder, name), join(destination, publication.motion + extension))
    const target = join(destination, manifestName)
    if (fileHash(target) !== before) throw new Error('등록하는 동안 asset.json이 바뀌었습니다. 다시 검토해 주세요.')
    // Renaming the prepared manifest both commits the motion and records that the links are live.
    renameSync(join(folder, manifestName), target)
  } catch (error) {
    recoverAnimationPublication(destination, () => dir)
    throw error
  }
  try {
    writeReceipt(dir, publication)
    rmSync(folder, { recursive: true })
  } catch (error) {
    // Published already. The next read can finish the receipt without writing any game files.
    console.warn('동작 등록 영수증을 마치지 못했습니다.', error)
  }
}
