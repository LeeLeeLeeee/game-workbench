import { isStandin, standinName } from './maker/standin'
// 게임 검사: what the app's own checks already say about a game, gathered as findings. It has no rules of its own: each
// finding repeats a check of an asset, the map, the rooms, the aixel notices or 게임에서 빼기.
import { aixelBundleLabel, type AixelNotices } from './aixelImport'
import type { AssetRole, CharacterView, CheckId, MotionView } from './contracts/assets'
import type { CharacterSizeReference } from './contracts/maker'
import { reachedRooms, type GameMap, type GameMapDoor } from './maker/gameMap'
import type { ReadyAssetKind } from './maker/kinds'
import type { Point } from './maker/projection'
import type { AssetOverview } from './overview'

export type CheckGroup = 'broken' | 'look' | 'old' | 'unused'
/** The most urgent first. */
export const CHECK_GROUPS: readonly { id: CheckGroup; label: string }[] = [
  { id: 'broken', label: '먼저 고칠 것' },
  { id: 'look', label: '그림이 어긋난 것' },
  { id: 'old', label: '새것으로 바꿀 것' },
  { id: 'unused', label: '게임에서 쓰지 않는 것' }
]

/** The screen that opens at the thing to fix. */
export type CheckPlace =
  | { view: 'asset'; name: string; motion?: string; frame?: number; gamePalette?: true }
  | { view: 'room'; name: string; registered: boolean }
  /** 게임 지도, on that room and door. */
  | { view: 'map'; room: string; door?: string }
  | { view: 'import'; assetId: string }
  | { view: 'effect'; id: string }
  | { view: 'sound'; id: string }
  | { view: 'palette' }

export type CheckPicture =
  /** `off`: these colours stay bright and the rest goes dark. */
  | { kind: 'asset'; name: string; motion: string; frame: number; off?: string[]; play?: true }
  | { kind: 'room'; room: string; spots?: Point[] }
  | { kind: 'effect'; id: string }
  | { kind: 'colors'; colors: string[] }

export interface CheckFinding {
  id: string
  /** What was found: 「그대로 둠」 holds only while this stays the same. */
  mark: string
  group: CheckGroup
  title: string
  /** One line: what is wrong. */
  says: string
  picture: CheckPicture | null
  /** Where these colours come from this asset too. */
  rooms?: string[]
  open: CheckPlace
}

/** What one asset's own checks said, without its pictures. */
export interface CheckedAsset {
  name: string
  title: string
  kind: ReadyAssetKind
  role?: AssetRole
  scale: number
  paletteName: string | null
  paletteIssue: string | null
  motions: { name: string; bad: { id: CheckId; label: string; detail: string }[]; off: string[]; productionOff?: string[]; frame: number; model: boolean }[]
}

function unpack(colors: string): string[] {
  return colors.match(/.{7}/g) ?? []
}

function outsideBaseline(motion: MotionView): string[] {
  return motion.checkColors ? unpack(motion.checkColors.off) : motion.offPalette.map(({ hex }) => hex)
}

export function outsideGamePalette(motion: MotionView, game: ReadonlySet<string>): string[] {
  if (!motion.gamePaletteDifference?.colors) return []
  if (motion.checkColors?.game) return unpack(motion.checkColors.game)
  return motion.colors.map(({ hex }) => hex).filter((hex) => !game.has(hex))
}

export function checkedAsset(view: CharacterView): CheckedAsset {
  const palette = view.gamePalette
  const game = new Set(palette?.swatches)
  return {
    name: view.name, title: view.displayName ?? view.name, kind: view.kind ?? 'character', ...(view.role ? { role: view.role } : {}), scale: view.gameScale ?? 1,
    paletteName: palette?.name ?? null, paletteIssue: palette?.issue ?? null,
    motions: view.motions.map((motion) => ({
      name: motion.name,
      bad: motion.checks.filter(({ id, status }) => id !== 'palette' && (status === 'fail' || status === 'warn')).map(({ id, label, detail }) => ({ id, label, detail })),
      off: view.paletteSource === 'production' ? outsideGamePalette(motion, game) : outsideBaseline(motion),
      productionOff: view.paletteSource === 'production' ? outsideBaseline(motion) : undefined,
      frame: (motion.offPalette[0]?.frames[0] ?? 1) - 1,
      model: !!motion.pictureSource
    }))
  }
}

/** Cells of a room nobody can walk to, each by the spot where feet would stand. */
export interface CheckedRoom { room: string; cells: Point[]; start: string }
/** One thing standing in the size row, cropped to its painted pixels. */
export interface StandingAsset extends CharacterSizeReference { display?: 'smooth'; kind: ReadyAssetKind; role?: AssetRole; scale: number }
/** A room in the game that names motions its characters no longer have, or others than its working file. */
export interface OldMotionRoom { room: string; missing: string[]; differs: boolean }
export interface GameCheckBase { rooms: CheckedRoom[]; oldMotions: OldMotionRoom[]; kept: Record<string, string>; standing: StandingAsset[]; referenceHeight: number }

export interface CheckFacts {
  overview: AssetOverview | null
  map: GameMap | null
  notices: AixelNotices | null
  rooms: readonly CheckedRoom[]
  oldMotions?: readonly OldMotionRoom[]
  assets: readonly CheckedAsset[]
  /** Looked up everywhere and used nowhere. */
  unused: readonly { type: 'asset' | 'effect' | 'sound'; id: string; title: string }[]
}

const list = (names: readonly string[]): string => names.length > 3 ? `${names.slice(0, 3).join(', ')} 외 ${names.length - 3}개` : names.join(', ')

function doorProblem(map: GameMap, link: GameMapDoor['links'][number]): string | null {
  const to = map.rooms.find(({ name }) => name === link.room)
  if (!to) return `가는 방 「${link.room}」이 없습니다`
  if (link.exit === undefined) return `「${to.title}」의 어느 문으로 나오는지 정하지 않았습니다`
  return to.layout && !to.layout.doors.some(({ id }) => id === link.exit) ? `「${to.title}」에 도착할 문이 없습니다` : null
}

function roomFindings({ map, overview, rooms, oldMotions = [] }: CheckFacts): CheckFinding[] {
  const found: CheckFinding[] = []
  const registered = new Set(overview?.registered.map(({ name }) => name))
  const room = (name: string): CheckPlace => ({ view: 'room', name, registered: registered.has(name) })
  const reached = map ? reachedRooms(map) : null
  for (const { name, title, layout, problem } of map?.rooms ?? []) {
    const temporary = layout && [...new Set([...layout.heroes.map(({ asset }) => asset), ...layout.characters.map(({ name }) => name)].filter(isStandin))]
    if (temporary?.length) found.push({ id: `standin:${name}`, mark: temporary.join(), group: 'old', title: `${title} · 임시 캐릭터`,
      says: `방에서 ${temporary.map(standinName).join(', ')}을 골라 실제 캐릭터로 바꾸세요.`, picture: { kind: 'room', room: name }, open: room(name) })
    if (layout?.standinItem) found.push({ id: `standin-item:${name}`, mark: 'item', group: 'old', title: `${title} · 임시 아이템`,
      says: '방에서 임시 아이템을 골라 실제 아이템으로 바꾸세요.', picture: { kind: 'room', room: name }, open: room(name) })
    if (problem) found.push({ id: `room-read:${name}`, mark: problem, group: 'broken', title, says: problem, picture: { kind: 'room', room: name }, open: room(name) })
    for (const door of layout?.doors ?? []) {
      const why = door.links.flatMap((link) => doorProblem(map!, link) ?? [])
      if (why.length) found.push({ id: `door:${name}/${door.id}`, mark: why.join(), group: 'broken', title: `${title} · ${door.name}`, says: `${why.join(' · ')}.`,
        picture: { kind: 'room', room: name, spots: [door.at] }, open: { view: 'map', room: name, door: door.id } })
    }
    if (!reached || !layout || reached.has(name)) continue
    const ends = !!layout.ends?.length || layout.doors.some(({ end }) => end)
    found.push({ id: `room-reach:${name}`, mark: ends ? 'end' : '', group: 'broken', title, picture: { kind: 'room', room: name }, open: { view: 'map', room: name },
      says: ends ? '게임의 끝이 있지만 시작 방에서 갈 수 없습니다.' : '시작 방에서 문을 지나 갈 수 없습니다.' })
  }
  for (const { room: name, cells, start } of rooms) {
    const shown = map?.rooms.find((entry) => entry.name === name)
    if (cells.length) found.push({ id: `room-cells:${name}`, mark: cells.join(' '), group: 'broken', title: shown?.title ?? name, says: `${start}에서 갈 수 없는 칸이 ${cells.length}칸 있습니다.`,
      picture: { kind: 'room', room: name, spots: cells }, open: room(name) })
  }
  for (const { room: name, missing } of oldMotions) found.push({ id: `room-motions:${name}`, mark: missing.join(), group: missing.length ? 'broken' : 'old',
    title: map?.rooms.find((entry) => entry.name === name)?.title ?? name, picture: { kind: 'room', room: name }, open: room(name),
    says: missing.length ? `게임에 든 방이 지금 없는 동작을 씁니다: ${list(missing)}. 방에서 동작을 확인하고 게임에 다시 넣으세요.`
      : '게임에 든 방의 동작이 작업 중인 방과 다릅니다. 게임에 다시 넣으세요.' })
  for (const row of [...overview?.registered ?? [], ...overview?.makes ?? []]) {
    const name = 'name' in row ? row.name : row.char
    const { tried } = row.room?.check ?? {}
    if (tried?.result === 'problem') found.push({ id: `room-tried:${name}`, mark: tried.at, group: 'broken', title: row.title,
      says: tried.note ? `해 보고 적은 문제: ${tried.note}` : '해 보고 「문제 있음」으로 적은 방입니다.', picture: { kind: 'room', room: name }, open: room(name) })
    const { inGame, latest } = row.room ?? {}
    if (inGame && latest !== undefined && latest > inGame.version) found.push({ id: `room-old:${name}`, mark: `${inGame.version}/${latest}`, group: 'old', title: row.title,
      says: `게임에는 ${inGame.version}판이 있고 ${latest}판까지 저장했습니다.`, picture: { kind: 'room', room: name }, open: room(name) })
  }
  return found
}

function assetFindings(asset: CheckedAsset, rooms: readonly CheckedAsset[], managed: string | undefined): CheckFinding[] {
  const { name, title, motions } = asset
  const found: CheckFinding[] = []
  const at = (motion: string, frame = 0): CheckPlace => asset.kind === 'map' ? { view: 'room', name, registered: true } : { view: 'asset', name, motion, frame }
  if (!motions.length) return [{ id: `empty:${name}`, mark: '', group: 'broken', title, says: '게임에 그림이 없습니다.', picture: null, open: { view: 'asset', name } }]
  for (const id of ['size', 'frameCount', 'transparency', 'normal'] as const) {
    const bad = motions.flatMap((motion) => motion.bad.filter((check) => check.id === id).map((check) => ({ ...check, motion: motion.name })))
    if (!bad.length) continue
    const [first] = bad
    found.push({ id: `${id}:${name}`, mark: bad.map(({ motion, detail }) => `${motion} ${detail}`).join('/'), group: id === 'size' || id === 'frameCount' ? 'broken' : 'look', title,
      says: `${first.label} · ${first.detail}${bad.length > 1 ? ` · 그림 ${bad.length}장` : ''}`,
      picture: { kind: 'asset', name, motion: first.motion, frame: 0 }, open: at(first.motion) })
  }
  for (const source of ['off', 'productionOff'] as const) {
    const game = source === 'off'
    const unique = new Set(motions.flatMap((motion) => motion[source] ?? []))
    const off = [...unique].sort()
    if (!off.length) continue
    const most = motions.reduce((a, b) => (b[source]?.length ?? 0) > (a[source]?.length ?? 0) ? b : a)
    const frame = game && most.productionOff ? 0 : most.frame
    const also = game ? rooms.filter((room) => room.name !== name && room.motions.some((motion) => motion.off.some((hex) => unique.has(hex)))).map((room) => room.title) : []
    const open = at(most.name, frame)
    if (game && open.view === 'asset') open.gamePalette = true
    found.push({ id: `${game ? 'palette' : 'productionPalette'}:${name}`, mark: off.join(), group: 'look', title,
      says: `${game ? '게임' : '제작'} 팔레트에 없는 색 ${off.length}가지`,
      picture: { kind: 'asset', name, motion: most.name, frame, off: most[source] }, ...(also.length ? { rooms: also } : {}), open })
  }
  if (!Number.isInteger(asset.scale)) found.push({ id: `scale:${name}`, mark: `${asset.scale}`, group: 'look', title,
    says: `게임에서 ${Math.round(asset.scale * 100) / 100}배로 보입니다. 정수배가 아니라 도트가 고르지 않게 보일 수 있습니다.`,
    picture: { kind: 'asset', name, motion: motions[0].name, frame: 0 }, open: managed ? { view: 'import', assetId: managed } : at(motions[0].name) })
  return found
}

/** Every finding, the most urgent first. A room whose stray colours all come from an asset is told on that asset. */
export function gameFindings(facts: CheckFacts): CheckFinding[] {
  const { overview, notices, assets, unused } = facts
  const maps = assets.filter(({ kind }) => kind === 'map')
  const from = new Set(assets.filter(({ kind }) => kind !== 'map').flatMap(({ motions }) => motions.flatMap(({ off }) => off)))
  const issue = assets.find(({ paletteIssue }) => paletteIssue !== null)
  const found: CheckFinding[] = [
    ...issue ? [{ id: 'palette-file', mark: issue.paletteIssue!, group: 'broken' as const, title: `게임 팔레트 ${issue.paletteName ?? ''}`.trim(), says: `팔레트를 쓸 수 없습니다: ${issue.paletteIssue}.`,
      picture: null, open: { view: 'palette' as const } }] : [],
    ...roomFindings(facts)
  ]
  const ids = new Map(notices?.newVersions.map(({ asset, assetId }) => [asset, assetId]))
  for (const asset of assets) {
    const explained = asset.kind === 'map' && asset.motions.every(({ off }) => off.every((hex) => from.has(hex)))
    found.push(...assetFindings(asset, maps, ids.get(asset.name)).filter(({ id }) => !explained || !id.startsWith('palette:')))
  }
  const base = (name: string): CheckPicture | null => {
    const motion = assets.find((asset) => asset.name === name)?.motions[0]
    return motion ? { kind: 'asset', name, motion: motion.name, frame: 0 } : null
  }
  for (const { asset, displayName, assetId, installedVersion, latestVersion, libraryLabel } of notices?.newVersions ?? []) found.push({ id: `version:${asset}`, mark: `${latestVersion}`, group: 'old', title: displayName,
    says: `게임에는 ${aixelBundleLabel(installedVersion)}, ${libraryLabel ?? 'aixel'}에는 ${aixelBundleLabel(latestVersion)}이 있습니다.`, picture: base(asset), open: { view: 'import', assetId } })
  const palette = notices?.palette
  if (palette) found.push({ id: 'palette-version', mark: `${palette.latest}`, group: 'old', title: `게임 팔레트 「${palette.name}」`,
    says: `게임에는 ${palette.version}판, aixel에는 ${palette.latest}판이 있습니다.`, picture: null, open: { view: 'palette' } })
  for (const { name, title, models } of overview?.registered ?? []) {
    if (!models) continue
    const motion = assets.find((asset) => asset.name === name)?.motions.find(({ model }) => model)
    found.push({ id: `model:${name}`, mark: models.join(), group: 'old', title, says: `아직 모형으로 움직이는 동작: ${list(models)}`,
      picture: motion ? { kind: 'asset', name, motion: motion.name, frame: 0, play: true } : null, open: { view: 'asset', name, motion: motion?.name ?? models[0], frame: 0 } })
  }
  for (const { type, id, title } of unused) found.push({ id: `unused:${type}/${id}`, mark: '', group: 'unused', title, says: type === 'sound' ? '쓰는 곳이 없는 소리입니다.' : '방, 캐릭터, 스킬, 게임 코드에서 쓰지 않습니다.',
    picture: type === 'asset' ? base(id) : type === 'effect' ? { kind: 'effect', id } : null,
    open: type === 'asset' ? { view: 'asset', name: id } : { view: type, id } })
  const order = (group: CheckGroup) => CHECK_GROUPS.findIndex(({ id }) => id === group)
  return found.map((finding, index) => ({ finding, index })).sort((a, b) => order(a.finding.group) - order(b.finding.group) || a.index - b.index).map(({ finding }) => finding)
}

export const isKept = (kept: Record<string, string>, { id, mark }: CheckFinding): boolean => Object.hasOwn(kept, id) && kept[id] === mark
