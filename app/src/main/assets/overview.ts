// 에셋 목록 of one game: the made assets by the rules of 할 일, the assets in the game, and their sounds. main/index.ts
// hands this to the agent orchestrator, so todo.ts and agents/ read no asset folders themselves.
import { resolve } from 'node:path'
import type { AssetOverview, MakeOverviewRow, RegisteredOverviewRow, RoomOverview } from '../../shared/overview'
import { STANDIN_ITEM, isStandin } from '../../shared/maker/standin'
import { roomItemNames, type MapV2 } from '../../shared/maker/map'
import { latestRoomCheck, parseRoomChecks, roomChecksPath } from '../../shared/maker/roomChecks'
import type { TodoView } from '../../shared/todo'
import { partRigLabel } from '../../shared/assetsStatus'
import { installedAixel, readAixelRegistration } from '../aixel/library'
import { migrationPlans, readDraftOwnership } from '../aixel/migrationFiles'
import { readJsonOptional } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { createMakeStore } from '../maker/store'
import { makeEntries, type MakeEntry } from '../maker/agentTarget'
import { gameStartRoom } from '../maker/roomMainScene'
import { readRoomVersionsFile } from '../maker/roomVersionStore'
import { readMakeDisplayName } from '../maker/management'
import type { QueuedOf, RunOf } from '../todoItems'
import { isRecord } from '../workbench'
import { hasSavedSkill } from './playAssets'
import { readAssetLayout } from './layout'
import { readPresentation } from './metadata'
import { withRegistrationDirectoryListing } from './registrationOutput'
import { registeredAssets } from './scan'
import { listSounds } from './sounds'

/**
 * 에셋 목록: every made asset by the same rules as 할 일 (its group there, or 작성 중), and the assets in the game with
 * room information. Reads no pictures.
 */
export function assetOverview(gameId: string, game: string, runOf: RunOf, now = new Date().toISOString(), auto = false, queued: QueuedOf = () => null, collected?: MakeEntry[]): AssetOverview {
  return withRegistrationDirectoryListing(game, directoryEntries => {
    const found = registeredAssets(game)
    const makeStore = createMakeStore(game, undefined, directoryEntries)
    const startRoom = gameStartRoom(game)
    const room = (name: string, registered: boolean): RoomOverview => {
      let setup: RoomOverview['setup'] = null
      let check: RoomOverview['check'] = null
      let inGame: RoomOverview['inGame']
      let latest: number | undefined
      try {
        const spec = makeStore.readSpec(name)
        if (spec?.kind === 'map') setup = { view: spec.map.view, size: spec.map.size }
      } catch { /* This room can still be listed when its request cannot be read. */ }
      if (registered && found.characterDir !== null) {
        const saved = readPresentation(resolve(game, found.characterDir, name), 'map')
        if (saved?.kind === 'map') setup = { view: saved.data.view, size: saved.data.size }
      }
      try {
        const file = resolveInside(game, roomChecksPath(name), { label: 'Godot에서 확인한 판 기록' })
        const checks = parseRoomChecks(readJsonOptional(file))
        check = latestRoomCheck(checks)
        const versions = madeHere.get(name)?.roomVersions ?? readRoomVersionsFile(game, name)
        latest = versions.versions.at(-1)?.version
        const version = versions.inGame
        if (version !== undefined) inGame = { version, check: checks.checks.find((entry) => entry.version === version) ?? null }
      } catch { /* A damaged record leaves the room visible without a recorded check. */ }
      const tried = startRoom?.room === name ? startRoom.version : undefined
      const standin = [found.characterDir !== null && `${found.characterDir}/${name}/map.json`, tried !== undefined && `generated/rooms/${name}/${tried}/map.json`].some((file) => {
        try {
          const map = file && readJsonOptional(resolveInside(game, file))
          return isRecord(map) && (Array.isArray(map.actors) && map.actors.some((actor) => isRecord(actor) && isStandin(actor.asset)) ||
            roomItemNames(map as Partial<MapV2>).has(STANDIN_ITEM))
        } catch { return false } // A room that cannot be read is told about elsewhere.
      })
      const pending = madeHere.get(name)?.pending
      const shown = { setup, check, ...(pending ? { pending } : {}), ...(inGame ? { inGame } : {}), ...(latest !== undefined ? { latest } : {}), ...(standin ? { standin: true as const } : {}) }
      if (startRoom?.room !== name) return shown
      return { ...shown, start: startRoom.version === undefined ? {} : { tried: startRoom.version } }
    }
    const inGame = new Set(found.assets.map((asset) => asset.name))
    const installed = installedAixel(game, directoryEntries)
    const installedDirs = new Set(installed.map(({ dir }) => resolve(game, dir).normalize('NFC')))
    const migrationWarnings: { id: string; reason: string }[] = []
    const plans = migrationPlans(game, (id, reason) => migrationWarnings.push({ id, reason }))
    const entries = collected ?? makeEntries(gameId, game, runOf, now, auto, queued, installedDirs, plans)
    const managed = new Set(found.assets.filter(({ name }) => found.characterDir !== null &&
      installedDirs.has(resolve(game, found.characterDir, name).normalize('NFC'))).map(({ name }) => name))
    // Registered from a make of this game: its make page opens from the asset (고쳐서 다시 만들기).
    const madeHere = new Map(entries.filter((entry) => entry.place === 'registered').map((entry) => [entry.char, entry]))
    const makes = entries.flatMap((entry): MakeOverviewRow[] => {
      if (entry.place === 'registered' && (entry.kind !== 'map' || inGame.has(entry.char))) return []
      const base = { char: entry.char, title: entry.title, kind: entry.kind, stage: entry.stage, updatedAt: entry.updatedAt, inGame: inGame.has(entry.char),
        ...(entry.registeredRoom ? { registeredRoom: true } : {}),
        ...(entry.kind === 'map' ? { room: room(entry.char, false) } : {}) }
      if (entry.place === 'registered') return [{ ...base, state: 'review', task: '등록본이 게임에서 빠졌습니다', queued: null }]
      if (entry.item === null) return [{ ...base, state: 'draft', task: '요청을 아직 저장하지 않았습니다', queued: null }]
      if (entry.item.group === 'notice') return []
      const state = entry.item.queued !== undefined ? 'queued' : entry.item.group
      return [{ ...base, state, task: entry.item.task, ...(entry.item.next ? { next: entry.item.next } : {}), queued: entry.item.queued ?? null }]
    })
    // One asset, one card: a made asset that is still listed (unfinished, damaged record, name taken) carries the
    // registered one of its name (inGame) instead of a second card.
    const made = new Set(makes.map((row) => row.char))
    const registered = found.assets.filter((asset) => !made.has(asset.name)).map((asset): RegisteredOverviewRow => {
      const rig = asset.kind === 'character' && found.characterDir !== null
        ? readAixelRegistration(resolve(game, found.characterDir, asset.name))?.rig : undefined
      const models = asset.kind === 'character' && found.characterDir !== null
        ? Object.entries(readAssetLayout(resolve(game, found.characterDir, asset.name)).motions).filter(([, motion]) => motion.pictureSource) : []
      return {
        ...asset, reviews: 0, working: 0, made: !asset.aixelManaged && !managed.has(asset.name) && madeHere.has(asset.name),
        ...(managed.has(asset.name) ? { aixelManaged: true } : {}),
        ...(rig ? { rigLabel: partRigLabel(rig) } : {}),
        ...(models.length ? { models: [...new Set(models.map(([name, { of }]) => of ?? name))] } : {}),
        ...(asset.kind === 'map' ? { room: room(asset.name, true) } : {}),
        ...(asset.kind === 'map' && madeHere.get(asset.name)?.mapDesign ? { mapDesign: true } : {}),
      }
    })
    const installedIds = new Set(installed.map(({ source }) => `${source.libraryId}/${source.assetId}`))
    for (const char of makeStore.listChars()) {
      const lock = readDraftOwnership(game, `art/make/${char}`)
      if (!lock || installedIds.has(`${lock.libraryId}/${lock.assetId}`)) continue
      let kind: MakeOverviewRow['kind'] = null
      try { kind = makeStore.readSpec(char)?.kind ?? null } catch { /* The ownership marker still names the draft. */ }
      makes.push({ char, title: readMakeDisplayName(game, char) ?? lock.name, kind, stage: null, state: 'moved', task: 'aixel 라이브러리에서 이어서 작업하세요',
        updatedAt: lock.migratedAt, inGame: false, queued: null })
    }
    const sounds = listSounds(game)
    return { gameId, makes, registered, ...(sounds.length ? { sounds } : {}),
      ...(migrationWarnings.length ? { migrationWarnings } : {}), characterDir: found.characterDir, dirExists: found.dirExists }
  })
}

export type AssetOverviewOf = typeof assetOverview

/** 할 일's 제작 진행: whether the game has a player, a tileset, a room and a skill that can be seen or played. */
export function productionProgress(game: string): TodoView['production'] {
  try {
    const { characterDir, assets } = registeredAssets(game)
    const withPictures = assets.filter((asset) => asset.hasPictures)
    const player = characterDir !== null && withPictures.some(({ kind, name }) => {
      if (kind !== 'character') return false
      try {
        const manifest = readJsonOptional(resolve(game, characterDir, name, 'asset.json'))
        return !isRecord(manifest) || manifest.role === undefined || manifest.role === 'player'
      } catch {
        return false
      }
    })
    return { player, tileset: withPictures.some(({ kind }) => kind === 'tileset'),
      room: withPictures.some(({ kind }) => kind === 'map'), skill: hasSavedSkill(game) }
  } catch {
    return undefined
  }
}
