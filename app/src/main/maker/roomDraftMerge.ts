// 다른 창이 그사이 저장한 방에 초안의 편집을 합칩니다. 파일은 읽거나 쓰지 않습니다.
import { readTerrainDetailEdits, type DetailSite, type PinnedDetail } from '../../shared/maker/terrainDetail'
import { duplicateExitCells, mapCellKey, type MapPicture, type MapProp, type RoomArrival } from '../../shared/maker/map'
import { PROP_STATE_NAMES } from '../../shared/maker/prop'
import { roomDoodleSourceID } from '../../shared/maker/roomDoodleImport'
import type { Point } from '../../shared/maker/projection'
import { pinPropOrders, roomNextOrder, type RoomConflict, type RoomPlacement, type RoomRecoveryChoice } from '../../shared/maker/room'
import { usedWallNames } from '../../shared/maker/roomWalls'
import type { RoomMusic } from '../../shared/motionSounds'

export const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Reapply only the entries changed by the draft, leaving other changes on disk intact. */
function reapply<T>(base: T[], draft: T[], current: T[], key: (value: T) => string): T[] {
  const before = new Map(base.map((value) => [key(value), value]))
  const after = new Map(draft.map((value) => [key(value), value]))
  const result = new Map(current.map((value) => [key(value), value]))
  for (const id of before.keys()) if (!after.has(id)) result.delete(id)
  for (const [id, value] of after) if (!equal(before.get(id), value)) result.set(id, value)
  return [...result.values()]
}

type TerrainDetailEntry = { kind: 'hidden'; value: DetailSite } | { kind: 'pinned'; value: PinnedDetail }
function terrainDetails({ terrainDetailEdits: edits }: RoomPlacement): [string, TerrainDetailEntry][] {
  return [
    ...(edits?.hidden ?? []).map((value) => ({ kind: 'hidden' as const, value })),
    ...(edits?.pinned ?? []).map((value) => ({ kind: 'pinned' as const, value }))
  ].map((entry) => [JSON.stringify([entry.kind, entry.value.tileset, entry.value.terrain,
    entry.kind === 'hidden' ? entry.value.place : entry.value.piece, ...entry.value.at]), entry])
}

/** Match unchanged instances first, then use an asset name only when one unmatched pair remains. */
function matchRoomProps(base: MapProp[], current: MapProp[]): Map<number, number> {
  const remaining = new Set(current.keys())
  const matches = new Map<number, number>()
  for (const [index, prop] of base.entries()) {
    const match = [...remaining].find((i) => equal(prop, current[i]))
    if (match === undefined) continue
    matches.set(index, match)
    remaining.delete(match)
  }
  for (const [index, prop] of base.entries()) {
    if (matches.has(index) || prop.order === undefined) continue
    const match = [...remaining].find((i) => current[i].order === prop.order && current[i].name === prop.name)
    if (match === undefined) continue
    matches.set(index, match)
    remaining.delete(match)
  }
  for (const [index, prop] of base.entries()) {
    if (matches.has(index) || prop.order !== undefined || base.some((other, i) => other.name === prop.name && i !== index && !matches.has(i))) continue
    const candidates = [...remaining].filter((i) => current[i].name === prop.name && current[i].order === undefined)
    if (candidates.length !== 1) continue
    matches.set(index, candidates[0])
    remaining.delete(candidates[0])
  }
  return matches
}

/** Compose the edits from both windows without writing the work or draft. */
export function mergeRoomDraft(base: RoomPlacement, current: RoomPlacement, placement: RoomPlacement, recoveredIDs: string[],
  decision: (id: string) => RoomRecoveryChoice['use'] | undefined, chosenID?: string) {
  // Linking in one window pins the old prop indices. Compare all three rooms with those same identities.
  if ([base, current, placement].some(room => room.effects?.some(e => e.when === 'prop') || room.goal?.prop !== undefined ||
    room.exits.some(({ arrival }) => arrival?.prop !== undefined))) {
    base = pinPropOrders(base)
    current = pinPropOrders(current)
    placement = pinPropOrders(placement)
  }
  const recovered = new Set(recoveredIDs)
  const conflicts: RoomConflict[] = []
  let chosen = false
  function apply(entry: RoomConflict, changedOnDisk: boolean): boolean {
    if (recovered.has(entry.id)) return false
    const use = decision(entry.id)
    if (use && changedOnDisk) {
      if (chosenID === entry.id) chosen = true
      recovered.add(entry.id)
      return use === 'mine'
    }
    if (changedOnDisk) {
      conflicts.push(entry)
      return false
    }
    recovered.add(entry.id)
    return true
  }

  const cellMap = <T extends { x: number; y: number }>(cells: T[]) => new Map(cells.map((cell) => [mapCellKey(cell), cell]))
  const oldPaint = cellMap(base.terrainEdits ?? [])
  const draftPaint = cellMap(placement.terrainEdits ?? [])
  const paint = cellMap(current.terrainEdits ?? [])
  const terrain = current.terrain.map((row, y) => row.map((saved, x) => {
    const key = mapCellKey({ x, y })
    const before = base.terrain[y][x]
    const edited = placement.terrain[y][x]
    const beforePaint = oldPaint.get(key)?.terrain
    const savedPaint = paint.get(key)?.terrain
    const explicit = draftPaint.get(key)?.terrain
    const paintChanged = beforePaint !== explicit
    if (before === edited && !paintChanged) return saved
    const mine = paintChanged && explicit !== undefined ? explicit : edited
    if (saved === mine && savedPaint === explicit) return saved
    if (!apply({ kind: 'terrain', id: `terrain:${key}`, x, y, saved, mine }, before !== saved || beforePaint !== savedPaint)) return saved
    if (explicit === undefined) paint.delete(key)
    else paint.set(key, { x, y, terrain: explicit })
    return mine
  }))

  const oldDoodle = base.doodleApplied
  const savedDoodle = current.doodleApplied
  const draftDoodle = placement.doodleApplied
  const oldDoodleID = roomDoodleSourceID(oldDoodle)
  const savedDoodleID = roomDoodleSourceID(savedDoodle)
  const draftDoodleID = roomDoodleSourceID(draftDoodle)
  if (savedDoodleID !== draftDoodleID && savedDoodleID !== oldDoodleID && draftDoodleID !== oldDoodleID) {
    throw new Error('저장한 방과 초안이 다른 낙서 판을 사용합니다. 방을 다시 열어 확인하세요.')
  }
  const doodle = savedDoodleID === oldDoodleID ? draftDoodle : savedDoodle
  const doodleID = roomDoodleSourceID(doodle)
  const doodlePass = cellMap(savedDoodleID === doodleID ? savedDoodle?.pass ?? [] : [])
  const doodleExits = new Map(savedDoodleID === doodleID ? savedDoodle?.exits.map((exit) => [exit.id, exit]) : [])
  const savedDoodlePass = cellMap(savedDoodle?.pass ?? [])
  const savedDoodleExits = new Set(savedDoodle?.exits.map(({ id }) => id))
  const oldDoodlePass = cellMap(oldDoodle?.pass ?? [])
  const draftDoodlePass = cellMap(draftDoodle?.pass ?? [])
  const oldDoodleExits = new Map(oldDoodle?.exits.map(({ id }) => [id, oldDoodleID]))
  const draftDoodleExits = new Map(draftDoodle?.exits.map((exit) => [exit.id, exit]))

  const oldPass = cellMap(base.passEdits)
  const draftPass = cellMap(placement.passEdits)
  const passEdits = cellMap(current.passEdits)
  for (const [key, { x, y }] of new Map([...oldPass, ...draftPass])) {
    const before = oldPass.get(key)?.pass ?? null
    const saved = passEdits.get(key)?.pass ?? null
    const mine = draftPass.get(key)?.pass ?? null
    const beforeSource = oldDoodlePass.has(key) ? oldDoodleID : undefined
    const savedSource = savedDoodlePass.has(key) ? savedDoodleID : undefined
    const mineSource = draftDoodlePass.has(key) ? draftDoodleID : undefined
    if ((before === mine && beforeSource === mineSource) || (saved === mine && savedSource === mineSource) ||
        !apply({ kind: 'pass', id: `pass:${key}`, x, y, saved, mine }, before !== saved || beforeSource !== savedSource)) continue
    if (mine === null) passEdits.delete(key)
    else passEdits.set(key, { x, y, pass: mine })
    if (mineSource && mineSource === doodleID) doodlePass.set(key, { x, y })
    else doodlePass.delete(key)
  }

  const props = [...current.props]
  const actors = [...current.actors]
  let order = roomNextOrder(current)
  const added: { originalOrder: number; save: (order: number) => void }[] = []
  /** The order a prop only the draft has gets here, by the one it had there. */
  const newPropOrders = new Map<number, number>()
  const addProp = (prop: MapProp, originalOrder: number) => added.push({ originalOrder, save: (order) => {
    newPropOrders.set(originalOrder, order)
    props.push({ ...prop, order })
  } })
  function mergeItem<T>(id: string, label: string, before: T | undefined, saved: T | undefined, mine: T | undefined,
    describe: (value: T, other: T | undefined) => string, change: (value: T | undefined) => void) {
    if (equal(before, mine) || equal(saved, mine)) return
    const changedOnDisk = !equal(before, saved)
    const savedText = saved === undefined ? '빠짐' : describe(saved, mine)
    const mineText = mine === undefined ? '빠짐' : describe(mine, saved)
    if (apply({ kind: 'placement', id, name: label, saved: savedText, mine: mineText }, changedOnDisk)) change(mine)
  }
  const matches = matchRoomProps(base.props, props)
  const position = ({ x, y }: MapProp): Point => [x, y]
  const passLabels = { walk: '걸음', block: '막힘', platform: '발판', hazard: '위험' }
  const describeTurn = ({ timedChange, change = timedChange }: MapProp) => !change ? '바뀌지 않음' :
    [`${PROP_STATE_NAMES[change.to]} 그림`, change.seconds !== undefined && `${change.seconds}초 뒤`, change.pass && `바뀐 뒤 ${passLabels[change.pass]}`].filter(Boolean).join(' ')
  const describeProp = (prop: MapProp, other: MapProp | undefined) => [
    prop.name, `칸 ${position(prop).join(', ')}`,
    !equal(prop.offset, other?.offset) && `칸 안 위치 ${(prop.offset ?? [0, 0]).join(', ')}`,
    prop.scale !== other?.scale && `배율 ${prop.scale ?? 1}`,
    prop.pass !== other?.pass && `통행 ${prop.pass ? passLabels[prop.pass] : '기본값'}`,
    other && describeTurn(prop) !== describeTurn(other) && describeTurn(prop),
    prop.front !== other?.front && (prop.front ? '캐릭터 앞' : '캐릭터 뒤'),
    !prop.swapFootprint !== !other?.swapFootprint && (prop.swapFootprint ? '막는 칸 그림에 맞춤' : '막는 칸 원래대로')
  ].filter(Boolean).join(' · ')
  const draftMatches = matchRoomProps(base.props, placement.props)
  const usedDraft = new Set(draftMatches.values())
  const removed = new Set<number>()
  for (const [index, original] of base.props.entries()) {
    const draftIndex = draftMatches.get(index)
    const prop = draftIndex === undefined ? undefined : placement.props[draftIndex]
    const match = matches.get(index)
    const saved = match === undefined ? undefined : props[match]
    const change = (value: MapProp | undefined) => {
      if (match === undefined && value) addProp(value, value.order ?? index)
      if (match === undefined) return
      if (value) props[match] = value
      else removed.add(match)
    }
    if (prop && equal({ ...original, x: prop.x, y: prop.y }, prop) && !equal(position(original), position(prop))) {
      if (apply({ kind: 'prop', id: `prop:${index}`, name: prop.name, base: position(original),
        saved: saved ? position(saved) : null, mine: position(prop) }, !saved || !equal(position(original), position(saved)))) {
        change(saved ? { ...saved, x: prop.x, y: prop.y } : prop)
      }
    } else mergeItem(`prop:${index}`, original.name, original, saved, prop, describeProp, change)
  }
  for (const [index, prop] of placement.props.entries()) {
    const id = `new-prop:${index}`
    if (usedDraft.has(index) || recovered.has(id)) continue
    if (!props.some((saved, i) => ![...matches.values()].includes(i) && equal(saved, prop))) {
      addProp(prop, prop.order ?? index)
    }
    recovered.add(id)
  }
  const actorKey = ({ order, asset }: RoomPlacement['actors'][number]) => `${order}:${asset}`
  const oldActors = new Map(base.actors.map((actor) => [actorKey(actor), actor]))
  const draftActors = new Map(placement.actors.map((actor) => [actorKey(actor), actor]))
  const savedActors = new Map(current.actors.map((actor, index) => [actorKey(actor), index]))
  const describeActor = (actor: RoomPlacement['actors'][number], other: typeof actor | undefined) => [
    actor.asset, actor.at.join(', '),
    actor.scale !== other?.scale && `배율 ${actor.scale}`,
    actor.tag !== other?.tag && `꼬리표 ${actor.tag || '없음'}`,
    actor.noLaunch !== other?.noLaunch && (actor.noLaunch ? '날아가지 않음' : '날아감'),
    actor.end !== other?.end && (actor.end ? '쓰러뜨리면 게임 끝' : '게임 끝 아님'),
    actor.trailCells !== other?.trailCells && (actor.trailCells ? `지나온 길 따라 ${actor.trailCells}칸 간격` : '바로 쫓아오기'),
    actor.lunge?.turnMs !== other?.lunge?.turnMs && (actor.lunge?.turnMs ? `한 마리씩 돌진 ${actor.lunge.turnMs}ms` : '각자 돌진'),
    !equal(actor.lunge, other?.lunge) && (actor.lunge ? `덮치기 예고 ${actor.lunge.warnMs}ms, ${actor.lunge.cells}칸` : '덮치기 끔')
  ].filter(Boolean).join(' · ')
  const removedActors = new Set<number>()
  for (const [key, before] of oldActors) {
    const index = savedActors.get(key)
    const mine = draftActors.get(key)
    mergeItem(`actor:${before.order}`, before.asset, before, index === undefined ? undefined : actors[index], mine, describeActor, (value) => {
      if (index === undefined && value) added.push({ originalOrder: before.order, save: (order) => actors.push({ ...value, order }) })
      if (index === undefined) return
      if (value) actors[index] = value
      else removedActors.add(index)
    })
  }
  for (const [key, actor] of draftActors) {
    const id = `new-actor:${actor.order}`
    if (oldActors.has(key) || recovered.has(id)) continue
    if (!actors.some((saved) => equal(saved, actor))) added.push({ originalOrder: actor.order, save: (order) => actors.push({ ...actor, order }) })
    recovered.add(id)
  }
  const items = new Map((current.items ?? []).map((item) => [item.order, item]))
  const draftItems = new Map((placement.items ?? []).map((item) => [item.order, item]))
  for (const before of base.items ?? []) {
    const mine = draftItems.get(before.order)
    draftItems.delete(before.order)
    mergeItem(`item:${before.order}`, before.asset, before, items.get(before.order), mine,
      ({ asset, at, role, pickup, still }) => [asset, at.join(', '), role === 'key' && '열쇠', pickup === false && '못 주움', still && '정지 그림'].filter(Boolean).join(' · '), (value) => {
        if (!value) items.delete(before.order)
        else if (items.has(before.order)) items.set(before.order, value)
        else added.push({ originalOrder: before.order, save: (order) => items.set(order, { ...value, order }) })
      })
  }
  for (const item of draftItems.values()) {
    const id = `new-item:${item.order}`
    if (recovered.has(id)) continue
    if (!equal(items.get(item.order), item)) {
      added.push({ originalOrder: item.order, save: (order) => items.set(order, { ...item, order }) })
    }
    recovered.add(id)
  }
  const effects = new Map((current.effects ?? []).map(effect => [effect.order, effect]))
  const draftEffects = new Map((placement.effects ?? []).map(effect => [effect.order, effect]))
  const mineEffects = new Set<number>()
  for (const before of base.effects ?? []) {
    const mine = draftEffects.get(before.order)
    draftEffects.delete(before.order)
    mergeItem(`effect:${before.order}`, '이펙트', before, effects.get(before.order), mine,
      e => [e.asset, e.at.join(', '), e.when === 'near' ? `반경 ${e.radius}px` : e.when === 'prop' ? `소품 ${e.prop}` : '늘',
        e.repeat ? '반복' : '한 번', e.front ? '앞' : '뒤'].join(' · '), value => {
        if (!value) { effects.delete(before.order); return }
        if (!effects.has(before.order)) { draftEffects.set(before.order, value); return }
        effects.set(before.order, value)
        mineEffects.add(before.order)
      })
  }
  for (const effect of draftEffects.values()) {
    const id = `new-effect:${effect.order}`
    if (recovered.has(id)) continue
    // Two identical links may point at different props added with the same order.
    const newLink = effect.when === 'prop' && added.some(item => item.originalOrder === effect.prop)
    if (newLink || !equal(effects.get(effect.order), effect)) added.push({ originalOrder: effect.order, save: order => {
      effects.set(order, { ...effect, order })
      mineEffects.add(order)
    } })
    recovered.add(id)
  }
  for (const item of added.sort((a, b) => a.originalOrder - b.originalOrder)) item.save(order++)
  const feet = { ...current.feet }
  for (const asset of new Set([...Object.keys(base.feet), ...Object.keys(placement.feet)])) {
    mergeItem(`feet:${asset}`, asset, base.feet[asset], current.feet[asset], placement.feet[asset],
      (at) => `발밑 · ${at.join(', ')}`, (value) => {
        if (value) feet[asset] = value
        else delete feet[asset]
      })
  }
  const oldExits = new Map(base.exits.map((exit) => [exit.id, exit]))
  const draftExits = new Map(placement.exits.map((exit) => [exit.id, exit]))
  const exits = new Map(current.exits.map((exit) => [exit.id, exit]))
  const describeArrival = ({ prop, state, sound, effect, hide, hideMs }: RoomArrival) =>
    [prop !== undefined && `소품 ${prop}`, state && `${PROP_STATE_NAMES[state]} 그림`, sound && `소리 ${sound}`, effect && `이펙트 ${effect}`, hide && (hideMs ? `주인공 사라짐 ${hideMs / 1000}초` : '주인공 사라짐')]
      .filter(Boolean).join(' · ')
  /** Points an arrival at the order its prop got here. */
  const arriving = <T extends RoomArrival>(arrival: T): T =>
    arrival.prop === undefined ? arrival : { ...arrival, prop: newPropOrders.get(arrival.prop) ?? arrival.prop }
  const putExit = (exit: RoomPlacement['exits'][number]) => exits.set(exit.id, exit.arrival ? { ...exit, arrival: arriving(exit.arrival) } : exit)
  const describeExit = (exit: RoomPlacement['exits'][number], other: typeof exit | undefined) => [
    exit.id, `칸 ${exit.cell.join(', ')}`,
    exit.frame !== other?.frame && `닫힌 문틀 ${exit.frame ?? '없음'}`,
    exit.openFrame !== other?.openFrame && `열린 문틀 ${exit.openFrame ?? '없음'}`,
    exit.lockedFrame !== other?.lockedFrame && `잠긴 문틀 ${exit.lockedFrame ?? '없음'}`,
    exit.opens !== other?.opens && (exit.opens === 'key' ? '열쇠' : exit.opens === 'switch' ? '스위치를 누르면'
      : exit.opens === 'task' ? '방 목표를 이루면' : exit.opens === 'enemy-clear' ? '적을 다 잡으면' : '늘 열림'),
    !equal(exit.moreLinks, other?.moreLinks) && `다른 길 ${exit.moreLinks?.length ?? 0}개`,
    exit.end !== other?.end && (exit.end ? '여기서 게임 끝' : '게임 끝 아님'),
    !equal(exit.reward, other?.reward) && `보상 ${exit.reward?.asset ?? '없음'}`,
    exit.markerEffect !== other?.markerEffect && `바닥 이펙트 ${exit.markerEffect ?? '없음'}`,
    !equal(exit.arrival, other?.arrival) && `도착 연출 ${exit.arrival ? describeArrival(exit.arrival) : '없음'}`,
    exit.framePosition !== other?.framePosition && `그림 위치 ${exit.framePosition === 'cell' ? '칸에 맞춤' : '예전 자리'}`
  ].filter(Boolean).join(' · ')
  const repairedExits = new Set<string>()
  for (const group of duplicateExitCells(base.exits)) {
    const cell = group[0].cell
    const key = cell.join()
    const savedGroup = group.flatMap(({ id }) => exits.get(id) ?? [])
    const mineGroup = group.flatMap(({ id }) => draftExits.get(id) ?? [])
    if (savedGroup.length !== 1 || mineGroup.length !== 1) continue
    const [saved] = savedGroup
    const [mine] = mineGroup
    if (saved.id === mine.id || saved.cell.join() !== key) continue
    const moved = mine.cell.join() !== key
    const [x, y] = mine.cell
    const blocker = moved ? [...exits.values()].find(({ cell }) => cell[0] === x && cell[1] === y) : undefined
    const wall = current.walls[y][x]
    const changedWall = moved && wall && wall !== base.walls[y][x] ? `벽 ${wall} · 칸 ${x}, ${y}` : null
    // Resolving the same old overlap is one choice, even though each draft removed different IDs.
    if (apply({ kind: 'placement', id: `exit-cell:${key}`, name: `겹친 출입구 · ${cell.join(', ')}`,
      saved: [saved.id, blocker && describeExit(blocker, undefined), changedWall].filter(Boolean).join(' · '),
      mine: moved ? describeExit(mine, saved) : mine.id }, true)) {
      exits.delete(saved.id)
      if (blocker) exits.delete(blocker.id)
      putExit(mine)
    }
    for (const { id } of group) repairedExits.add(id)
  }
  const occupied = new Map([...exits.values()].map((exit) => [exit.cell.join(), exit]))
  const exitEdits = new Map<string, RoomPlacement['exits'][number] | undefined>()
  const exitConflicts = new Map<string, RoomConflict>()
  const displaced = new Map<string, string>()
  for (const id of new Set([...oldExits.keys(), ...draftExits.keys()])) {
    if (repairedExits.has(id)) continue
    const before = oldExits.get(id)
    const mine = draftExits.get(id)
    const saved = exits.get(id)
    const beforeSource = oldDoodleExits.get(id)
    const savedSource = savedDoodleExits.has(id) ? savedDoodleID : undefined
    const mineSource = draftDoodleExits.has(id) ? draftDoodleID : undefined
    if (recovered.has(`exit:${id}`) || (equal(before, mine) && beforeSource === mineSource) ||
        (equal(saved, mine) && savedSource === mineSource)) continue
    const wall = mine && current.walls[mine.cell[1]][mine.cell[0]]
    const changedWall = mine && wall && wall !== base.walls[mine.cell[1]][mine.cell[0]] ? `벽 ${wall}` : null
    if (changedWall || !equal(before, saved) || beforeSource !== savedSource) {
      exitConflicts.set(id, { kind: 'placement', id: `exit:${id}`, name: id,
        saved: [saved && describeExit(saved, mine), changedWall].filter(Boolean).join(' · ') || '빠짐',
        mine: mine ? describeExit(mine, saved) : '빠짐' })
    }
    exitEdits.set(id, mine)
  }
  const acceptsMine = (id: string) => decision(`exit:${id}`) === 'mine'
  const applicable = new Set([...exitEdits.keys()].filter((id) => !exitConflicts.has(id) || acceptsMine(id)))
  // A move can use a cell freed by another accepted move, including swaps.
  let removedExitEdit: boolean
  do {
    removedExitEdit = false
    for (const [id, mine] of exitEdits) {
      if (!mine) continue
      const blocker = occupied.get(mine.cell.join())
      if (!blocker || blocker.id === id || applicable.has(blocker.id) || displaced.has(id)) continue
      const entry = exitConflicts.get(id)
      const blockedBy = describeExit(blocker, undefined)
      exitConflicts.set(id, { kind: 'placement', id: `exit:${id}`, name: id,
        saved: entry && entry.saved !== '빠짐' ? `${entry.saved} · ${blockedBy}` : blockedBy,
        mine: describeExit(mine, exits.get(id)) })
      displaced.set(id, blocker.id)
      if (!acceptsMine(id) && applicable.delete(id)) removedExitEdit = true
    }
  } while (removedExitEdit)
  for (const [id, mine] of exitEdits) {
    const entry = exitConflicts.get(id)
    if (entry && !apply(entry, true)) continue
    recovered.add(`exit:${id}`)
    const blocker = displaced.get(id)
    if (blocker) exits.delete(blocker)
    if (mine) putExit(mine)
    else exits.delete(id)
    const source = draftDoodleExits.get(id)
    if (source && draftDoodleID === doodleID) doodleExits.set(id, source)
    else doodleExits.delete(id)
  }

  const wallPieces = current.wallPieces.map((row) => row.slice())
  const draftExitCells = new Set(placement.exits.map(({ cell: [x, y] }) => mapCellKey({ x, y })))
  const walls = current.walls.map((row, y) => row.map((saved, x) => {
    const before = base.walls[y][x]
    const mine = placement.walls[y][x]
    if (before === mine || saved === mine) return saved
    // Removing a wall for an exit follows the exit's own recovery choice.
    if (mine === null && draftExitCells.has(mapCellKey({ x, y }))) return saved
    const blockingExits = mine === null ? [] : [...exits.values()].filter(({ cell }) => cell[0] === x && cell[1] === y)
    const entry: RoomConflict = blockingExits.length
      ? { kind: 'placement', id: `wall:${x},${y}`, name: `벽 · ${x}, ${y}`, saved: `출입구 ${blockingExits.map(({ id }) => id).join(', ')}`, mine: mine ?? '벽 없음' }
      : { kind: 'wall', id: `wall:${x},${y}`, x, y, saved, mine }
    if (!apply(entry, before !== saved || blockingExits.length > 0)) return saved
    for (const { id } of blockingExits) exits.delete(id)
    wallPieces[y][x] = placement.wallPieces[y][x]
    return mine
  }))

  // Room brightness merges like the other single values; a missing field is 100%.
  const level = (room: RoomPlacement): number => room.brightness ?? 100
  let brightness = level(current)
  if (level(placement) !== level(base)) {
    if (level(placement) === brightness) recovered.add('brightness')
    else if (apply({ kind: 'placement', id: 'brightness', name: '방 밝기', saved: `${brightness}%`, mine: `${level(placement)}%` },
      level(base) !== brightness)) brightness = level(placement)
  }
  let rest = current.rest
  mergeItem('rest', '모닥불', base.rest, current.rest, placement.rest, (at) => at.join(', '), (value) => { rest = value })
  const describeSound = ({ sound, volume, rising }: RoomMusic) => `${sound} · 음량 ${volume}${rising ? ' · 주울수록 음 높이기' : ''}`
  let music = current.music
  mergeItem('music', '음악', base.music, current.music, placement.music, describeSound, (value) => { music = value })
  let ambience = current.ambience
  mergeItem('ambience', '환경음', base.ambience, current.ambience, placement.ambience, describeSound, (value) => { ambience = value })
  let pickupSound = current.pickupSound
  mergeItem('pickupSound', '줍는 소리', base.pickupSound, current.pickupSound, placement.pickupSound, describeSound, (value) => { pickupSound = value })
  let goal = current.goal
  mergeItem('goal', '목표', base.goal, current.goal, placement.goal, ({ item, count, area, showMs, collectedSound, ...arrival }) =>
    [item === null ? '모을 것 없음' : `${item} ${count}개`, `도착 칸 ${area.join(', ')}`, describeArrival(arrival),
      showMs && `완료 모습 ${showMs / 1000}초`, collectedSound && `다 모으면 ${describeSound(collectedSound)}`].filter(Boolean).join(' · '), (value) => {
    goal = value && arriving(value)
  })
  let backdrop = current.backdrop
  mergeItem('backdrop', '빈 곳의 색', base.backdrop, current.backdrop, placement.backdrop, (color) => color, (value) => { backdrop = value })
  let waits = current.waveWaitMs
  mergeItem('waveWaitMs', '무리별 쉬는 시간', base.waveWaitMs, waits, placement.waveWaitMs,
    (value) => value?.map(ms => ms / 1000 + '초').join(', ') ?? '위치마다',
    (value) => { waits = value })
  let task = current.task
  mergeItem('task', '쓰러뜨리기 · 시간', base.task, task, placement.task,
    ({ fell, seconds, end }) => [fell && `${fell}마리`, seconds && `${seconds}초 ${end === 'win' ? '버티기' : '안에 끝내기'}`].filter(Boolean).join(' · '),
    (value) => { task = value })
  let hazard = current.hazard
  mergeItem('hazard', '위험 칸', base.hazard, hazard, placement.hazard,
    (value) => value ? `적이 빠짐 · 주인공 하트 ${value.hero}개 잃음${value.effect ? ` · 이펙트 ${value.effect}` : ''}${value.sound ? ` · 소리 ${value.sound}` : ''}` : '주인공만 돌아옴', (value) => { hazard = value })
  let footShadows = current.footShadows
  mergeItem('footShadows', '발밑 그림자', base.footShadows, footShadows, placement.footShadows,
    (on) => on === undefined ? '캐릭터 설정' : on ? '켬' : '끔', (value) => { footShadows = value })
  let flatShadows = current.flatShadows
  mergeItem('flatShadows', '매끈한 그림자 납작하게', base.flatShadows, flatShadows, placement.flatShadows,
    (on) => on ? '켬' : '끔', (value) => { flatShadows = value })
  let touchPickup = current.touchPickup
  mergeItem('touchPickup', '그림이 닿으면 줍기', base.touchPickup, touchPickup, placement.touchPickup,
    (on) => on ? '켬' : '끔', (value) => { touchPickup = value })
  let shadowLift = current.shadowLift
  mergeItem('shadowLift', '높이에 따라 줄이기', base.shadowLift, shadowLift, placement.shadowLift,
    (on) => on ? '켬' : '끔', (value) => { shadowLift = value })
  let brightOutside = !!current.brightOutside
  mergeItem('brightOutside', '방 밖', !!base.brightOutside, brightOutside, !!placement.brightOutside,
    (bright) => bright ? '밝게' : '어둡게', (value) => { brightOutside = !!value })
  let lowFrontWalls = !!current.lowFrontWalls
  mergeItem('lowFrontWalls', '앞벽', !!base.lowFrontWalls, lowFrontWalls, !!placement.lowFrontWalls,
    (low) => low ? '낮게' : '높게', (value) => { lowFrontWalls = !!value })
  // Each hidden or pinned piece is its own edit. One whose cell another window painted goes with the old terrain, as painting does.
  const details = new Map(terrainDetails(current).filter(([, { value: { at: [x, y] } }]) => terrain[y][x] === current.terrain[y][x]))
  const [oldDetails, draftDetails] = [new Map(terrainDetails(base)), new Map(terrainDetails(placement))]
  for (const [key, entry] of new Map([...oldDetails, ...draftDetails])) {
    const id = `detail:${key}`
    const [x, y] = entry.value.at
    if (oldDetails.has(key) === draftDetails.has(key) || recovered.has(id) ||
        conflicts.some((open) => open.id === `terrain:${mapCellKey({ x, y })}`)) continue
    if (!draftDetails.has(key)) details.delete(key)
    else if (terrain[y][x] === placement.terrain[y][x]) details.set(key, entry)
    recovered.add(id)
  }
  function pictureGroups(room: RoomPlacement) {
    const groups = new Map<string, MapPicture[]>()
    for (const picture of room.pictures ?? []) {
      const key = picture.background ? 'background:' + picture.background.assetId : picture.singleBackground?.slot ?? picture.id
      const rows = groups.get(key) ?? []
      rows.push(picture)
      groups.set(key, rows)
    }
    return groups
  }
  const pictures = pictureGroups(current)
  const currentOrder = [...pictures.keys()]
  const draftPictures = pictureGroups(placement)
  const basePictures = pictureGroups(base)
  const describePicture = (picture: MapPicture | undefined) => picture
    ? `${picture.singleBackground ? `${picture.singleBackground.name} ${picture.singleBackground.exportVersion}판 · ` : ''}${picture.layer === 'back' ? '배경' : '전경'} · (${picture.at.join(', ')}) · ${picture.display === 'smooth' ? '매끄러움' : '픽셀'} · ${picture.resolution ?? 1} · 순서 ${picture.order} · 패럴랙스 ${picture.parallax ?? 1}${picture.brightness === undefined ? '' : ` · 밝기 ${picture.brightness}%`}${picture.lit === undefined ? '' : picture.lit ? ' · 빛 받기' : ' · 빛 안 받기'}${picture.repeat ? ' · 옆으로 이어 그리기' : ''}${picture.crop ? ` · 자르기 (${picture.crop.join(', ')})` : ''}${picture.prop ? ` · 흐르는 그림 ${picture.prop}` : ''}`
    : '그림 없음'
  for (const id of new Set([...basePictures.keys(), ...draftPictures.keys()])) {
    const before = basePictures.get(id)
    const mine = draftPictures.get(id)
    const saved = pictures.get(id)
    const plain = (rows?: MapPicture[]) => rows?.map(({ singleBackground: _, ...row }) => row)
    if (equal(plain(before), plain(mine)) || equal(plain(saved), plain(mine))) continue
    if (!apply({ kind: 'placement', id: `picture:${id}`, name: `방 그림 · ${id}`, saved: saved?.map(describePicture).join(' / ') ?? '그림 없음',
      mine: mine?.map(describePicture).join(' / ') ?? '그림 없음' },
      !equal(plain(before), plain(saved)))) continue
    if (mine) pictures.set(id, mine)
    else pictures.delete(id)
  }

  // Apply a deliberate reorder of surviving groups, otherwise keep the order on disk.
  const savedOrder = currentOrder.filter(id => pictures.has(id))
  const draftOrder = [...draftPictures.keys()].filter(id => pictures.has(id))
  const shared = (id: string) => basePictures.has(id) && savedOrder.includes(id) && draftPictures.has(id)
  const moved = draftOrder.filter(shared)
  const reordered = !equal(moved, [...basePictures.keys()].filter(shared))
  let cursor = 0
  const pictureOrder = savedOrder.map(id => reordered && shared(id) ? moved[cursor++] : id)
  // A new background starts behind even concurrently added pictures when its anchor disappeared.
  let nextIndex = pictureOrder.length
  for (const id of [...draftOrder].reverse()) {
    const at = pictureOrder.indexOf(id)
    if (at >= 0) {
      nextIndex = at
      continue
    }
    if (id.startsWith('background:') && !draftOrder.slice(0, draftOrder.indexOf(id)).some(key => savedOrder.includes(key))) nextIndex = 0
    pictureOrder.splice(nextIndex, 0, id)
  }

  const wallSets = new Map(reapply(base.wallSets, placement.wallSets, current.wallSets, ({ name }) => name)
    .map((set) => [set.name, set]))
  const declarations = new Map([...base.wallSets, ...placement.wallSets, ...current.wallSets].map((set) => [set.name, set]))
  for (const name of usedWallNames(walls)) {
    const declaration = declarations.get(name)
    if (declaration && !wallSets.has(name)) wallSets.set(name, declaration)
  }
  const next: RoomPlacement = {
    ...current, terrain, props: props.filter((_, i) => !removed.has(i)), passEdits: [...passEdits.values()],
    actors: actors.filter((_, i) => !removedActors.has(i)), feet, exits: [...exits.values()],
    ...((current.items || items.size) && { items: [...items.values()] }),
    walls, wallPieces, wallSets: [...wallSets.values()],
    ...(current.terrainEdits || paint.size > 0 ? { terrainEdits: [...paint.values()] } : {})
  }
  if (effects.size) next.effects = [...effects.values()].map(effect => {
    if (effect.when !== 'prop' || !mineEffects.has(effect.order)) return effect
    return { ...effect, prop: newPropOrders.get(effect.prop) ?? effect.prop }
  })
  else delete next.effects
  if (doodle) next.doodleApplied = { ...doodle, pass: [...doodlePass.values()], exits: [...doodleExits.values()] }
  else delete next.doodleApplied
  if (pictures.size) next.pictures = pictureOrder.flatMap(id => pictures.get(id) ?? [])
  else delete next.pictures
  if (brightness !== level(current)) {
    if (brightness === 100) delete next.brightness
    else next.brightness = brightness
  }
  if (backdrop) next.backdrop = backdrop
  else delete next.backdrop
  if (rest) next.rest = rest
  else delete next.rest
  if (music) next.music = music
  else delete next.music
  if (ambience) next.ambience = ambience
  else delete next.ambience
  if (pickupSound) next.pickupSound = pickupSound
  else delete next.pickupSound
  if (goal) next.goal = goal
  else delete next.goal
  // One window took the goal away while another tied a door to it. Such a door is not valid without the goal.
  if (next.exits.some(({ opens }) => opens === 'task')) task ??= placement.task ?? base.task
  if (waits) next.waveWaitMs = waits
  else delete next.waveWaitMs
  if (task) next.task = task
  else delete next.task
  if (hazard) next.hazard = hazard
  else delete next.hazard
  if (footShadows === undefined) delete next.footShadows
  else next.footShadows = footShadows
  if (flatShadows === undefined) delete next.flatShadows
  else next.flatShadows = flatShadows
  if (touchPickup === undefined) delete next.touchPickup
  else next.touchPickup = touchPickup
  if (shadowLift === undefined) delete next.shadowLift
  else next.shadowLift = shadowLift
  if (brightOutside !== !!current.brightOutside) {
    if (brightOutside) next.brightOutside = true
    else delete next.brightOutside
  }
  if (lowFrontWalls !== !!current.lowFrontWalls) {
    if (lowFrontWalls) next.lowFrontWalls = true
    else delete next.lowFrontWalls
  }
  const detailEdits = readTerrainDetailEdits({
    hidden: [...details.values()].flatMap((entry) => entry.kind === 'hidden' ? [entry.value] : []),
    pinned: [...details.values()].flatMap((entry) => entry.kind === 'pinned' ? [entry.value] : [])
  }, next.size)
  if (detailEdits) next.terrainDetailEdits = detailEdits
  else delete next.terrainDetailEdits
  if (!recovered.has('settings')) {
    const before = new Map(base.terrains.map((entry) => [entry.id, entry]))
    const edited = new Map(placement.terrains.map((entry) => [entry.id, entry]))
    next.terrains = current.terrains.map((entry) => {
      const draft = edited.get(entry.id)
      if (!draft) return entry
      const original = before.get(entry.id)
      return {
        ...entry,
        ...(draft.pass !== original?.pass && { pass: draft.pass }),
        ...(draft.slip !== original?.slip && { slip: draft.slip }),
        ...((draft.draw === false) !== (original?.draw === false) && { draw: draft.draw }),
        ...(draft.label !== original?.label && { label: draft.label })
      }
    })
    const tileUses = (room: RoomPlacement) => [
      ...room.tilesets.map((link) => ({ name: link.name, link })),
      ...(room.unusedTilesets ?? []).map((name) => ({ name, link: null }))
    ]
    const tileChoices = reapply(tileUses(base), tileUses(placement), tileUses(current), ({ name }) => name)
    next.tilesets = tileChoices.flatMap(({ link }) => link ? [link] : [])
    const draftTerrainIDs = new Set([
      ...(placement.terrainOrder ?? []),
      ...next.tilesets.flatMap(({ upper, lower }) => lower === null ? [upper] : [upper, lower])
    ])
    const savedTerrainIDs = new Set(current.terrains.map(({ id }) => id))
    next.terrains.push(...placement.terrains.filter(({ id }) =>
      draftTerrainIDs.has(id) && !savedTerrainIDs.has(id)))
    if (current.unusedTilesets || placement.unusedTilesets) next.unusedTilesets = tileChoices.filter(({ link }) => !link).map(({ name }) => name)
    if (current.unusedWallSets || placement.unusedWallSets) {
      next.unusedWallSets = reapply(base.unusedWallSets ?? [], placement.unusedWallSets ?? [], current.unusedWallSets ?? [], (name) => name)
    }
    if (base.passCheck && !placement.passCheck) delete next.passCheck
    if (base.seed !== placement.seed) next.seed = placement.seed
    recovered.add('settings')
  }
  if (base.terrainOrder || current.terrainOrder || placement.terrainOrder) {
    const terrainNames = new Map(next.terrains.map(({ id, label, name }) => [id, label ?? name]))
    mergeItem('terrainOrder', '지형 순서', base.terrainOrder, current.terrainOrder, placement.terrainOrder,
      (ids) => ids.map((id) => terrainNames.get(id) ?? id).join(' → '), (value) => {
        if (value) next.terrainOrder = value
        else delete next.terrainOrder
      })
  }
  if (next.terrainOrder) {
    const ids = new Set(next.terrainOrder)
    const terrains = new Map(next.terrains.map(({ id, draw }) => [id, draw]))
    const ordered = [...next.terrainOrder.filter((id) => terrains.has(id)), ...[...terrains.keys()].filter((id) => !ids.has(id))]
    next.terrainOrder = [...ordered.filter((id) => terrains.get(id) === false), ...ordered.filter((id) => terrains.get(id) !== false)]
  }
  return { next, recovered, conflicts, chosen }
}
