import { readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { isDirectionId } from '../../shared/animation'
import { isRecord } from '../../shared/validators'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { aixelMaker } from './aixelIdentity'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { readImage, registrationBytes, registrationJson, registrationPath, safeRegistrationPath } from './registrationOutput'
import { REGISTRATION_JOURNALS, REGISTRATION_MARKER, registrationId, registrationWorkPath } from './registrationState'

// Only a completed import that actually removed this sheet counts. A missing picture by
// itself (including an old skill with no animation) is not evidence of a deletion.
export function removedMotions(game: string, character: string, names: string[]) {
  const found = new Map<string, { work: string; files: unknown[]; revision: number; player: boolean }>()
  if (!names.length) return found
  const dir = relative(game, registeredDirectoryForWrite(game, character)).split(sep).join('/')
  const layout = registrationJson(game, dir + '/asset.json')
  if (!isRecord(layout) || !isRecord(layout.motions)) return found
  const motions = layout.motions
  const missing = names.filter(name => name && !Object.hasOwn(motions, name) &&
    !Object.values(motions).some(row => isRecord(row) && row.of === name))
  if (!missing.length) return found
  const marker = registrationJson(game, dir + '/' + REGISTRATION_MARKER)
  if (!isRecord(marker) || !registrationId(marker.registrationId) || !registrationId(marker.sourceId)) return found
  const root = registrationPath(game, REGISTRATION_JOURNALS + '/' + marker.registrationId)
  if (!root.stat?.isDirectory()) return found
  for (const tx of readdirSync(root.path, { withFileTypes: true })) {
    if (!tx.isDirectory() || !registrationId(tx.name)) continue
    const work = registrationWorkPath(marker.registrationId, tx.name)
    const journal = registrationJson(game, work + '/journal')
    if (!isRecord(journal) || journal.state !== 'complete' || journal.kind !== 'character' || journal.dir !== dir ||
        journal.maker !== aixelMaker(marker.sourceId) || !Array.isArray(journal.files) || typeof journal.previousRevision !== 'number') continue
    for (const name of missing) {
      if ((found.get(name)?.revision ?? -1) >= journal.previousRevision) continue
      if (journal.files.some((row: unknown) => isRecord(row) && row.path === name + '.png' && row.before && row.after === null))
        found.set(name, { work, files: journal.files, revision: journal.previousRevision, player: layout.role === 'player' })
    }
  }
  return found
}

// Restore as game-owned art, exactly like keeping a motion absent from the new bundle.
// Never rewind the entire registration, the skill or another motion's edits.
export function restoreRemovedMotion(game: string, character: string, motion: string) {
  const backup = removedMotions(game, character, [motion]).get(motion)
  if (!backup) throw new Error('가져오기 기록을 다시 확인하세요.')
  const dir = relative(game, registeredDirectoryForWrite(game, character)).split(sep).join('/')
  const current = registrationJson(game, dir + '/asset.json')
  const original = (path: string) => {
    const index = backup.files.findIndex(row => isRecord(row) && row.path === path && (path === 'asset.json' || row.after === null))
    const row = backup.files[index]
    const bytes = registrationBytes(game, backup.work + '/originals/' + index)
    if (!isRecord(row) || !bytes || sha256(bytes) !== row.before) throw new Error(path + '의 이전 사본을 확인할 수 없습니다.')
    return bytes
  }
  const previous: unknown = JSON.parse(original('asset.json').toString('utf8'))
  if (!isRecord(previous) || !isRecord(previous.motions) || !Object.hasOwn(previous.motions, motion) ||
      !isRecord(current) || !isRecord(current.motions)) throw new Error('이전 동작 설정을 찾을 수 없습니다.')
  const motions = current.motions
  const sheets = Object.entries(previous.motions).filter(([name, row]) => name === motion ||
    (isRecord(row) && row.of === motion && isDirectionId(row.dir))).map(([name, row]) => {
    if (!isRecord(row) || !safeRegistrationPath(name) || name.includes('/') || Object.hasOwn(motions, name))
      throw new Error('복구할 동작 이름을 확인하세요.')
    const file = name + '.png'
    const dest = registrationPath(game, dir + '/' + file)
    if (dest.stat) throw new Error(file + ' 그림이 이미 있어 덮어쓰지 않았습니다.')
    const bytes = original(file)
    readImage(bytes, file)
    return { name, row, path: dest.path, bytes }
  })
  current.motions = { ...motions, ...Object.fromEntries(sheets.map(({ name, row }) => [name, row])) }
  const written: string[] = []
  try {
    for (const { path, bytes } of sheets) {
      writeFileSync(path, bytes, { flag: 'wx' })
      written.push(path)
    }
    writeJsonAtomic(registrationPath(game, dir + '/asset.json').path, current, false)
  } catch (error) {
    for (const path of written) unlinkSync(path)
    throw error
  }
}
