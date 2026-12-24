import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseFightDraft, type FightList, type FightRecord, type FightValues } from '../../shared/fightRecord'
import type { ActionResult, PlaySaveResult } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import { playRoot } from '../assets/playAssets'
import { readJsonOptional, sha256File, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

const FIGHTS = join('gym', 'fights')

/** The pictures the fight is drawn with, by path in the game; one that cannot be read is left out. */
function pictureHashes(game: string, { attacker, target, item, effects }: FightValues): Record<string, string> {
  const files = [...Object.values(attacker.motions), ...Object.values(target.motions)].map(({ file }) => file)
  if (item) files.push(join(item.dir, item.poseSet.sheet))
  const root = playRoot(game, 'effects', false)
  for (const { id } of root ? effects : []) {
    const dir = join(root!, id)
    if (!existsSync(dir)) continue
    files.push(...readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.png')).map((name) => relative(game, join(dir, name))))
  }
  return Object.fromEntries([...new Set(files)].sort().flatMap((file) => {
    try { return [[file, sha256File(resolveInside(game, file, { mustBeFile: true }))]] } catch { return [] }
  }))
}

function parseRecord(value: unknown): FightRecord {
  const draft = parseFightDraft(value)
  if (!isRecord(value) || value.version !== 1 || typeof value.id !== 'string' || typeof value.savedAt !== 'string' || !isRecord(value.pictures)) throw new Error('싸움 기록의 형식이 아닙니다.')
  const pictures = Object.fromEntries(Object.entries(value.pictures).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  return { ...draft, version: 1, id: value.id, savedAt: value.savedAt, pictures }
}

/** gym/fights/*.json, oldest first. A file that cannot be read is named in `problems` and left as it is. */
export function listFights(game: string): FightList {
  const list: FightList = { fights: [], problems: [] }
  const dir = join(game, FIGHTS)
  if (!existsSync(dir)) return list
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.json') && !file.startsWith('.')).sort()) {
    try {
      const record = parseRecord(readJsonOptional(resolveInside(game, join(FIGHTS, name), { mustBeFile: true })))
      const now = pictureHashes(game, record.values), files = new Set([...Object.keys(now), ...Object.keys(record.pictures)])
      list.fights.push({ ...record, picturesChanged: [...files].some((file) => now[file] !== record.pictures[file]) })
    } catch (error) {
      list.problems.push(`${name} · ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  list.fights.sort((a, b) => a.savedAt.localeCompare(b.savedAt))
  return list
}

export function saveFight(game: string, draft: unknown): PlaySaveResult {
  try {
    const fight = parseFightDraft(draft)
    const stem = fight.name.normalize('NFC').replace(/[/\\:\u0000-\u001f]/g, '-').replace(/^\.+/, '').slice(0, 60).trim() || '싸움'
    let name = stem
    for (let n = 2; existsSync(join(game, FIGHTS, `${name}.json`)); n++) name = `${stem} ${n}`
    const record: FightRecord = { ...fight, name, version: 1, id: randomUUID(), savedAt: new Date().toISOString(), pictures: pictureHashes(game, fight.values) }
    writeJsonAtomic(resolveInside(game, join(FIGHTS, `${name}.json`)), record)
    return { ok: true, id: record.id }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** The file of the fight with this id, whatever it is called; one that is already gone is no failure. */
export async function deleteFight(game: string, id: string, trash: (path: string) => Promise<void>): Promise<ActionResult> {
  try {
    const dir = join(game, FIGHTS)
    const file = (existsSync(dir) ? readdirSync(dir) : []).filter((name) => name.endsWith('.json') && !name.startsWith('.')).map((name) => resolveInside(game, join(FIGHTS, name)))
      .find((path) => { try { return parseRecord(readJsonOptional(path)).id === id } catch { return false } })
    if (file) await trash(file)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
