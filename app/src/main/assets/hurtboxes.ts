import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { FrameBox } from '../../shared/combat'
import type { ActionResult } from '../../shared/types'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'

const plain = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name)
const int = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

/** S2: replaces motions.<motion>.hurtboxes in <characterDir>/<character>/asset.json, keeping every other field. */
export function saveHurtboxes(gamePath: string, character: string, motion: string, hurtboxes: FrameBox[]): ActionResult {
  if (!plain(character) || !motion) return { ok: false, message: '캐릭터나 동작 이름이 올바르지 않습니다.' }
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return { ok: false, message: '게임 설정에 캐릭터 폴더가 없습니다.' }
  const file = join(resolve(gamePath, settings.characterDir), character, 'asset.json')
  if (!existsSync(file)) return { ok: false, message: `${character}의 asset.json이 없습니다.` }
  try {
    if (!realpathSync(file).startsWith(realpathSync(gamePath) + sep)) return { ok: false, message: '게임 폴더 밖의 파일은 고치지 않습니다.' }
  } catch {
    return { ok: false, message: `${character}의 asset.json을 찾을 수 없습니다.` }
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return { ok: false, message: `${character}/asset.json을 읽을 수 없어 고치지 않았습니다.` }
  }
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions) || !Object.hasOwn(raw.motions, motion)) return { ok: false, message: `asset.json에 ${motion} 동작이 없습니다.` }
  const entry = raw.motions[motion]
  if (!isRecord(entry) || !int(entry.frameCount, 1, 4096)) return { ok: false, message: `${motion} 동작의 프레임 수를 읽을 수 없습니다.` }
  const count = entry.frameCount
  const ids = new Set<string>()
  for (const [index, box] of hurtboxes.entries()) {
    const path = `hurtboxes[${index}]`
    if (!isRecord(box) || typeof box.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(box.id) || ids.has(box.id)) return { ok: false, message: `${path}: ID가 비었거나 겹칩니다.` }
    if (!int(box.from, 0, count - 1) || !int(box.to, box.from, count - 1)) return { ok: false, message: `${path}: 프레임 범위가 동작(${count}프레임) 밖입니다.` }
    const b = box.box
    if (!isRecord(b) || !int(b.x, -256, 256) || !int(b.y, -256, 256) || !int(b.width, 1, 256) || !int(b.height, 1, 256)) return { ok: false, message: `${path}.box: 정수 좌표와 양수 크기가 필요합니다.` }
    ids.add(box.id)
  }
  const clean = hurtboxes.map(({ id, from, to, box }) => ({ id, from, to, box: { x: box.x, y: box.y, width: box.width, height: box.height } }))
  writeJsonAtomic(file, { ...raw, motions: { ...raw.motions, [motion]: { ...entry, hurtboxes: clean } } })
  return { ok: true }
}
