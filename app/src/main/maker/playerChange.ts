// 주인공 바꾸기 (W179): puts another registered character where the hero stands, with the old hero's values. The room open
// in the editor changes itself; this changes the other rooms, workbench-characters.json and the skills, and takes it back.
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { CharacterSettings, SkillKey } from '../../shared/characterSettings'
import type { PlayerChange, PlayerChangeRequest, PlayerChangeResult } from '../../shared/contracts/maker'
import { findSkillMotion, type SkillFile } from '../../shared/playAssets'
import { deliveryOf } from '../../shared/play/combatPrimitives'
import { createSkill, deleteSkill, listPlayAssets, readSkill, saveSkill } from '../assets/playAssets'
import { getCharacter } from '../assets/scan'
import { characterSettingsOf, readCharacterGame, saveCharacterSettings } from '../characterSettings'
import { editMapRoom, mapRooms } from './roomEditor'

type Setting = keyof CharacterSettings
interface Done {
  request: PlayerChangeRequest
  /** Each hero as it stood, by its place in the drawing order. */
  rooms: { name: string; actors: { order: number; asset: string; scale: number }[] }[]
  /** Only what the new hero had no value for. */
  added: CharacterSettings
  skills: SkillFile[]
}
const done = new Map<string, Done>()
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

function settingsOf(game: string, character: string): CharacterSettings {
  const { settings, problem } = readCharacterGame(game, character)
  if (problem) throw new Error(problem)
  return settings
}

function saveSettings(game: string, character: string, settings: CharacterSettings): void {
  const saved = saveCharacterSettings(game, character, settings)
  if (!saved.ok) throw new Error(saved.message)
}

function dropSkills(game: string, skills: SkillFile[], character: string): void {
  const used = JSON.stringify(characterSettingsOf(game)[character] ?? {})
  for (const skill of skills) {
    // One changed or put on another key since then is the user's now.
    if (!used.includes(`"${skill.id}"`) && isDeepStrictEqual(readSkill(game, skill.id).skill, skill)) deleteSkill(game, skill.id)
  }
}

/** The old hero's skills for the new one: its own skill of the same motion, or a copy. */
function skillCarrier(game: string, to: string) {
  const all = listPlayAssets(game).skills.flatMap(({ skill }) => skill ? [skill] : [])
  const motions = getCharacter(game, to)?.motions
  const carried = new Map<string, string | null>()
  const made: SkillFile[] = []
  const lost: PlayerChange['lost'] = []
  const carry = (id: string): string | null => {
    const skill = all.find((entry) => entry.id === id)
    const lose = (why: string) => { lost.push({ name: skill?.name ?? id, why }); return null }
    if (!skill) return lose('스킬 파일 없음')
    if (!findSkillMotion(motions, skill.motion)) return lose(`‘${skill.motion}’ 동작 없음`)
    const taken = [...carried.values()]
    const own = all.filter((entry) => entry.version === 2 && entry.character === to && entry.motion === skill.motion && !taken.includes(entry.id) &&
      deliveryOf(entry)?.kind === deliveryOf(skill)?.kind)
    const same = own.find(({ name }) => name === skill.name) ?? own[0]
    if (same) return same.id
    const copy = createSkill(game, { ...skill, character: to })
    if (!copy.ok) return lose(copy.message)
    // The picture of a thrown skill is kept beside the skill, and saving it writes it there.
    if (deliveryOf(skill)?.bodyEffect) saveSkill(game, { ...skill, id: copy.id, character: to })
    const saved = readSkill(game, copy.id).skill
    if (saved) made.push(saved)
    return copy.id
  }
  return {
    made, lost,
    carry: (id: string): string | null => {
      if (!carried.has(id)) carried.set(id, carry(id))
      return carried.get(id) ?? null
    }
  }
}

function change(game: string, id: string, request: PlayerChangeRequest): PlayerChange {
  const { room, from, to, everyRoom } = request
  const next = getCharacter(game, to)
  if (next?.role !== 'player' || !from.length || from.includes(to)) throw new Error('바꿀 주인공을 다시 고르세요.')
  const old = settingsOf(game, from[0]), own = settingsOf(game, to)

  const added: CharacterSettings = {}
  const fill = <K extends Setting>(key: K, value: CharacterSettings[K]) => {
    if (value !== undefined && own[key] === undefined) added[key] = value
  }
  for (const key of ['hp', 'speed', 'sight', 'shadow', 'fly', 'weapon'] as const) fill(key, old[key])
  const motions = Object.entries(old.motions ?? {}).filter(([, name]) => findSkillMotion(next.motions, name))
  if (motions.length) fill('motions', Object.fromEntries(motions))
  const { carry, made, lost } = skillCarrier(game, to)
  try {
    if (old.keys && !own.keys) {
      const keys = Object.entries(old.keys).flatMap(([key, skill]) => {
        const moved = carry(skill)
        return moved === null ? [] : [[key as SkillKey, moved] as const]
      })
      // With none left on a key, the first attack stays on Z.
      if (keys.length || !Object.keys(old.keys).length) fill('keys', Object.fromEntries(keys))
    }
    if (old.auto && !own.auto) fill('auto', carry(old.auto) ?? undefined)
    if (Object.keys(added).length) saveSettings(game, to, { ...own, ...added })
  } catch (error) {
    dropSkills(game, made, to)
    throw error
  }

  const rooms: Done['rooms'] = []
  const skipped: PlayerChange['skipped'] = []
  for (const { name, title, layout, problem } of everyRoom ? mapRooms(game) : []) {
    if (name === room) continue
    if (problem) skipped.push({ title, why: problem })
    if (!layout?.actors.some(({ tag, asset }) => tag === 'player' && from.includes(asset))) continue
    try {
      const actors: Done['rooms'][number]['actors'] = []
      editMapRoom(game, name, (placement) => {
        placement.actors = placement.actors.map((actor) => {
          if (actor.tag !== 'player' || !from.includes(actor.asset)) return actor
          actors.push({ order: actor.order, asset: actor.asset, scale: actor.scale })
          return { ...actor, asset: to, scale: next.gameScale ?? actor.scale }
        })
      })
      rooms.push({ name, actors })
    } catch (error) { skipped.push({ title, why: errorMessage(error) }) }
  }
  done.set(id, { request, rooms, added, skills: made })
  return { id, rooms: rooms.length, skipped, lost, copied: made.map(({ name }) => name) }
}

function takeBack(game: string, id: string, { request: { to }, rooms, added, skills }: Done): PlayerChange {
  const settings = { ...settingsOf(game, to) }
  for (const key of Object.keys(added) as Setting[]) {
    if (isDeepStrictEqual(settings[key], added[key])) delete settings[key]
  }
  saveSettings(game, to, settings)
  dropSkills(game, skills, to)
  const skipped: PlayerChange['skipped'] = []
  const now = new Map(mapRooms(game).map(({ name, title }) => [name, title]))
  for (const { name, actors } of rooms) {
    const title = now.get(name)
    if (title === undefined) continue
    try {
      editMapRoom(game, name, (placement) => {
        placement.actors = placement.actors.map((actor) => {
          const before = actor.asset === to && actors.find(({ order }) => order === actor.order)
          return before ? { ...actor, asset: before.asset, scale: before.scale } : actor
        })
      })
    } catch (error) { skipped.push({ title, why: errorMessage(error) }) }
  }
  return { id, rooms: rooms.length - skipped.length, skipped, lost: [], copied: [] }
}

export function changePlayer(game: string, request: PlayerChangeRequest): PlayerChangeResult {
  try { return { ok: true, ...change(game, randomUUID(), request) } } catch (error) { return { ok: false, message: errorMessage(error) } }
}

export function stepPlayerChange(game: string, id: string, direction: 'undo' | 'redo'): PlayerChangeResult {
  try {
    const entry = done.get(id)
    if (!entry) throw new Error('주인공을 바꾼 기록이 없어 되돌릴 수 없습니다.')
    return { ok: true, ...(direction === 'undo' ? takeBack(game, id, entry) : change(game, id, entry.request)) }
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}
