import { readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { WeaponItem } from '../../shared/contracts/assets'
import type { ActionResult } from '../../shared/types'
import { CHARACTER_SETTINGS_FILE, readCharacterSettingsFile } from '../../shared/characterSettings'
import { isItemCombat, isItemHold, isWeaponPoseSet, type Equipment, type HeldWeapons } from '../../shared/weapon'
import { readJsonOptional } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'
import { readImage, registrationBytes, registrationJson } from './registrationOutput'

const equipmentPath = '.workbench/equipment.json'
const plain = (name: unknown): name is string => typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && !/[\\/\u0000]/.test(name)

function equipmentFile(file: string): Equipment {
  const value = readJsonOptional(file)
  if (value === undefined) return { version: 1, held: {} }
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.held) ||
      !Object.entries(value.held).every(([character, item]) => plain(character) && plain(item))) {
    throw new Error('equipment.json의 장비 정보를 읽을 수 없습니다.')
  }
  return { version: 1, held: value.held as Equipment['held'] }
}

function previewOnly(game: string): Equipment['held'] {
  try { return equipmentFile(resolveInside(game, equipmentPath)).held } catch { return {} }
}

function startWeapons(game: string): Equipment['held'] {
  try {
    return Object.fromEntries(Object.entries(readCharacterSettingsFile(registrationJson(game, CHARACTER_SETTINGS_FILE)))
      .flatMap(([character, { weapon }]) => weapon === undefined ? [] : [[character, weapon]]))
  } catch { return {} }
}

export function equipment(game: string): HeldWeapons {
  const preview = previewOnly(game)
  return { held: { ...preview, ...startWeapons(game) }, previewOnly: preview }
}

function registeredRoot(game: string): string | null {
  const { characterDir } = readSettings(game)
  if (characterDir === null) return null
  const root = resolve(game, characterDir)
  const path = relative(game, root)
  return path === '' ? root : resolveInside(game, path, { mustExist: true })
}

export function weaponItem(game: string, name: string): WeaponItem | null {
  if (!plain(name)) return null
  try {
    const root = registeredRoot(game)
    if (root === null) return null
    const dir = relative(game, join(root, name)).replaceAll('\\', '/')
    const manifest = registrationJson(game, dir + '/asset.json')
    if (!isRecord(manifest) || manifest.version !== 1 || manifest.kind !== 'item') return null
    const item = registrationJson(game, dir + '/item.json')
    if (!isRecord(item) || !Number.isSafeInteger(item.size) || typeof item.size !== 'number' ||
        item.size <= 0 || !isWeaponPoseSet(item.poseSet, item.size)) return null
    const sheetPath = dir + '/' + item.poseSet.sheet
    const sheet = readImage(registrationBytes(game, sheetPath), sheetPath)
    if (sheet.width !== item.size * 4 || sheet.height !== item.size) return null
    const displayName = typeof manifest.displayName === 'string' && manifest.displayName.trim() ? manifest.displayName : undefined
    return { name, dir, size: item.size, poseSet: item.poseSet, ...(isItemHold(item.hold) && { hold: item.hold }), ...(displayName && { displayName }),
      ...(isItemCombat(item.combat) ? { combat: item.combat } : {}) }
  } catch {
    return null
  }
}

export function weaponItems(game: string): WeaponItem[] {
  try {
    const root = registeredRoot(game)
    if (root === null) return []
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => weaponItem(game, entry.name))
      .filter((item) => item !== null)
      .sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    return []
  }
}

export function equippedWeapon(game: string, character: string): WeaponItem | null {
  const { held } = equipment(game)
  return Object.hasOwn(held, character) ? weaponItem(game, held[character]) : null
}

export function saveEquipment(game: string, character: string, item: string | null): ActionResult {
  try {
    if (!plain(character)) throw new Error('캐릭터 이름을 확인해 주세요.')
    const root = registeredRoot(game)
    const manifest = root && registrationJson(game, relative(game, join(root, character, 'asset.json')).replaceAll('\\', '/'))
    // Older characters can have hand information without a kind field.
    if (!isRecord(manifest) || manifest.version !== 1 || (manifest.kind !== undefined && manifest.kind !== 'character')) {
      throw new Error('등록된 캐릭터를 찾을 수 없습니다.')
    }
    if (item !== null && !weaponItem(game, item)) throw new Error('자세 그림이 등록된 무기를 골라 주세요.')
    const file = resolveInside(game, equipmentPath)
    const current = equipmentFile(file)
    if (item === null && !Object.hasOwn(current.held, character)) return { ok: true }
    if (item === null) delete current.held[character]
    else current.held = { ...current.held, [character]: item }
    writeJsonAtomic(file, current)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
