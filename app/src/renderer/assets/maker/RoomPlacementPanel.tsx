import { StandLineControl } from './StandLineControl'
import { withStandLine } from './standLine'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { blocking } from './RoomPropBlocks'
import { StandinHero } from './StandinHero'
import { FIGHTER_DEFAULTS } from '../../../shared/characterSettings'
import { isFighter } from './RoomFighterControls'
import { StageValue } from './RoomStageParts'
import { RoomBitmap } from './RoomPictures'
import { flatProp, setRoomEffect } from './roomEdits'
import { RoomPicks, type RoomPick } from './RoomPicks'
import { RoomTalk } from './RoomTalk'
import { RoomSpawnLine } from './RoomSpawnLine'
import { roomAssetName, RoomThumb, type RoomAsset } from './RoomThumb'
import { newSpawn, withActorTag, withSpawn } from './spawnEdit'
import { changeBy, changedBy, changeTo, looksAlike, withChangeLight, withHits, withPropChange, withPropChanges } from './propChangeEdit'
import { PROP_STATE_NAMES, propSizeLabel, type PropChange, type PropState } from '../../../shared/maker/prop'
import { newlyImportedActor } from './RoomVersionsPanel'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { actorEndsGame, canEndGame, canTalk, endsGame, exitLinks, type MapExit, type MapFacing, type MapPass, type RoomExitLink } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { STANDIN_ITEM } from '../../../shared/maker/standin'
import { replaceStandinItem, withItemUse } from '../../../shared/maker/roomGoal'
import { isEditorExitName, roomActorFoot, roomPropFoot, roomExitArrivalGone, roomExitDestination, roomExitRoomMissing, type RoomExitPicture, type RoomItem, type RoomLinkRoom, type RoomPlacement, type RoomPropImage, type RoomSnapshot } from '../../../shared/maker/room'
import { Button } from '../../ui'
import { formatGameScale } from '../assetScale'
import { exitPictureFits, exitPicturesNote } from '../../../shared/maker/roomWalls'
import type { CameraView } from '../../../shared/maker/kinds'

export const roomAssetDrag = 'application/x-workbench-room-asset'

const passes: Record<MapPass, string> = { walk: '다닐 수 있음', block: '막힘', platform: '발판', hazard: '위험' }
const kindNames = { actor: '캐릭터', prop: '소품', item: '아이템', effect: '이펙트' } as const

/** 「키 52px · 기준의 1.18배」 for a character at a scale, or nothing when its drawn height is unknown. */
export function roomActorHeight(room: Pick<RoomSnapshot, 'actors' | 'characterReferenceHeight'>, asset: string, scale: number): { height: number; label: string } | null {
  const bounds = Object.hasOwn(room.actors, asset) ? room.actors[asset].visibleBounds : null
  if (!bounds) return null
  const height = Math.round(bounds.height * scale)
  const reference = room.characterReferenceHeight
  const ratio = reference ? ` · 기준의 ${Number((height / reference).toFixed(2))}배` : ''
  return { height, label: `키 ${height}px${ratio}` }
}

function PropStrip({ map, prop }: { map: RoomPlacement; prop: RoomPropImage }) {
  const { image, footprint } = prop
  const [x, y] = roomPropFoot(map, [0, 0], footprint)
  const pieces = Array.from({ length: 5 }, (_, i): Point => {
    const [px, py] = roomPropFoot(map, [i * footprint[0], 0], footprint)
    return [px - x, py - y]
  })
  const width = pieces[4][0] + image.width, height = pieces[4][1] + image.height
  const zoom = Math.min(200 / width, 74 / height)
  return <div className="room-prop-strip">
    <div style={{ position: 'relative', width: width * zoom, height: height * zoom }}>
      {pieces.map((at, i) => <RoomBitmap key={i} image={image} at={at} zoom={zoom} display={prop.display} joined />)}
    </div>
    <span>5개 이은 모습 · 다닐 수 있음</span>
  </div>
}

/** 「놓을 것」: what the game has registered, one kind at a time. */
export function RoomPalette({ room, map, savedAt, acknowledged, selected, disabled, sound, onSelect, onDragEnd }: {
  room: Pick<RoomSnapshot, 'props' | 'items' | 'effects' | 'actors' | 'characterReferenceHeight' | 'unusableProps'>
  map: RoomPlacement; savedAt?: string; acknowledged?: Record<string, string>; selected: RoomAsset | null; disabled: boolean
  /** 「소리」 is for the whole room, so it has a list of its own. */
  sound?: { count: number; list: ReactNode; onShown: (shown: boolean) => void }
  onSelect: (asset: RoomAsset) => void; onDragEnd: () => void
}) {
  const [shown, setShown] = useState<RoomItem['kind']>(selected?.kind ?? 'actor')
  const [soundShown, setSoundShown] = useState(false)
  const showSound = (on: boolean) => { setSoundShown(on); sound?.onShown(on) }
  // A tab shows another kind even while something is being placed; picking a card shows its own kind.
  useEffect(() => { if (selected) { setShown(selected.kind); showSound(false) } }, [selected])
  const kind = shown
  const prop = !soundShown && kind === 'prop' && selected?.kind === 'prop' && room.props[selected.name]
  const actors = Object.keys(room.actors).filter(name => room.actors[name].role !== 'portrait')
  const registered = actors.filter(name => !room.actors[name].standin)
  const names = {
    actor: registered.length ? registered.sort() : actors,
    prop: Object.keys(room.props).filter((name) => room.props[name].folder).sort(),
    effect: Object.keys(room.effects ?? {}).sort(),
    item: Object.keys(room.items ?? {}).sort()
  }
  const placed = (name: string) => kind === 'prop' ? map.props.filter((entry) => entry.name === name).length
    : (kind === 'actor' ? map.actors : (kind === 'effect' ? map.effects : map.items) ?? []).filter((entry) => entry.asset === name).length
  return <section className="room-palette" aria-label="놓을 것">
    <div className="room-seg room-palette-tabs" role="group" aria-label="놓을 것의 종류">
      {(['actor', 'prop', 'item', 'effect'] as const).map((id) => <button key={id} type="button" aria-pressed={kind === id && !soundShown}
        onClick={() => { setShown(id); showSound(false) }}>{kindNames[id]} {names[id].length}</button>)}
      {sound && <button type="button" aria-pressed={soundShown} onClick={() => showSound(true)}>소리 {sound.count}</button>}
    </div>
    {soundShown && sound ? sound.list : <div className="room-palette-list">
      {names[kind].length === 0 && <p className="room-tool-hint">가져온 {kindNames[kind]} 없음</p>}
      {names[kind].map((name) => {
        const source = kind === 'prop' ? room.props[name] : kind === 'actor' ? room.actors[name] : kind === 'effect' ? room.effects?.[name] : room.items?.[name]
        const image = source?.image
        const count = placed(name)
        const actor = kind === 'actor' ? room.actors[name] : undefined
        const newlyImported = count > 0 && newlyImportedActor(actor, savedAt, acknowledged?.[name])
        const height = kind === 'actor' ? roomActorHeight(room, name, room.actors[name].gameScale ?? 1) : null
        const footprint = kind === 'prop' ? room.props[name].footprint : null
        return <button key={name} type="button" className="room-palette-card" disabled={disabled} draggable={!disabled}
          aria-pressed={selected?.kind === kind && selected.name === name}
          aria-label={roomAssetName(room, { kind, name })}
          title={[height?.label, footprint && image && propSizeLabel(footprint, [image.width, image.height]), (kind === 'prop' && room.props[name].animated || kind === 'item' && room.items?.[name]?.layers) && '움직임 있음', actor?.aixel && `aixel ${actor.aixel.exportVersion}번째 묶음`].filter(Boolean).join(' · ') || undefined}
          onClick={() => onSelect({ kind, name })}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'copy'
            event.dataTransfer.setData(roomAssetDrag, name)
            onSelect({ kind, name })
          }} onDragEnd={onDragEnd}>
          {image && <RoomThumb display={source?.display} image={image} size={48} />}
          <span className="room-palette-text">
            <strong>{roomAssetName(room, { kind, name })}</strong>
            <span>{newlyImported && <><span className="room-chip">새로 가져옴</span>{' '}</>}{count ? `방에 ${count}개` : '아직 안 놓음'}</span>
          </span>
        </button>
      })}
      {kind === 'prop' && Object.entries(room.unusableProps ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([name, { displayName, why, image }]) =>
        <button key={`unusable:${name}`} type="button" className="room-palette-card" disabled aria-label={`${displayName ?? name} · ${why}`} title={why}>
          <RoomThumb image={image} size={48} />
          <span className="room-palette-text"><strong>{displayName ?? name}</strong><span className="room-palette-why">{why}</span></span>
        </button>)}
    </div>}
    {prop && flatProp(map, prop) && <PropStrip map={map} prop={prop} />}
  </section>
}

/** What a chest or a jar turns into, by what, and what comes out of it. */
/** What a chest or a jar changes to, and what is in it: the part changed often, in the bar. */
type ChangePreview = { showing: boolean; toggle: () => void }

function PropChangeBar({ now, states, room, disabled, change, preview }: {
  preview?: ChangePreview
  now: PropChange | undefined; states: readonly PropState[]; room: RoomSnapshot; disabled: boolean; change: (next: PropChange | undefined) => void
}) {
  const held = now?.drop && room.items?.[now.drop.asset], name = now?.drop && roomAssetName(room, { kind: 'item', name: now.drop.asset })
  return <>
    <span className="room-seg" role="group" aria-label="바뀌는 모습">
      <button type="button" disabled={disabled} aria-pressed={!now} onClick={() => change(undefined)}>그대로</button>
      {states.map((state) => <button key={state} type="button" disabled={disabled} aria-pressed={now?.to === state}
        onClick={() => { if (now?.to !== state) change(changeTo(now, state)) }}>{PROP_STATE_NAMES[state]}</button>)}
    </span>
    {now && preview && states.includes(now.to) && <>
      <label>빛 <select aria-label="바뀌는 빛" disabled={disabled} value={now.light ?? ''} onChange={event => {
        const value = event.currentTarget.value
        change(withChangeLight(now, value === 'on' || value === 'off' ? value : undefined))
      }}>
        <option value="">그대로</option>
        <option value="off">바뀌면 꺼짐</option>
        <option value="on">바뀌면 켜짐</option>
      </select></label>
      <Button aria-pressed={preview.showing} disabled={disabled} onClick={preview.toggle}>{preview.showing ? '원래 모습 보기' : '바뀐 모습 보기'}</Button>
    </>}
    {now && (now.drop ? <span className="room-held" role="group" aria-label="안에 든 것" title={`안에 든 것 · ${name}`}>
      {held?.image ? <RoomThumb image={held.image} display={held.display} size={22} /> : name}
      <Button disabled={disabled} onClick={() => { const { drop: _, ...rest } = now; change(rest) }}>꺼내기</Button>
    </span> : <span className="room-reason" title="아이템을 위에 놓으면 안에 듭니다">비어 있음</span>)}
  </>
}

function common<T>(values: T[]) {
  return values.every(v => v === values[0]) ? values[0] : undefined
}

function PropChanges({ map, room, indexes, disabled, change }: {
  map: RoomPlacement; room: RoomSnapshot; indexes: Set<number>; disabled: boolean; change: (next: RoomPlacement) => void
}) {
  const selected = [...indexes].map(i => map.props[i])
  const group = selected.length > 1
  const states = (room.props[selected[0].name]?.states ?? []).filter(state => selected.every(p => room.props[p.name]?.states?.includes(state)))
  const changes = selected.map(p => p.change ?? p.timedChange)
  const update = (edit: (now: PropChange | undefined) => PropChange | undefined) => change(withPropChanges(map, indexes, edit))
  const apply = (edit: (now: PropChange) => PropChange) => update(now => now && edit(now))
  const to = common(changes.map(c => c?.to ?? ''))
  const by = common(changes.map(c => c && changeBy(c)))
  const seconds = common(changes.map(c => c?.seconds))
  const pass = common(changes.map(c => c?.pass ?? ''))
  const overrides = new Map(map.passEdits.map(edit => [[edit.x, edit.y].join(), edit.pass]))
  const exits = new Set(map.exits.map(exit => exit.cell.join()))
  const conflicts = new Set<string>()
  for (const prop of selected) {
    const next = prop.change ?? prop.timedChange
    const after = next?.pass ?? (next?.to === 'broken' ? 'walk' : undefined)
    if (!after) continue
    const [w, h] = placedFootprint(prop, room.props[prop.name]?.footprint)
    for (let y = prop.y; y < prop.y + h; y++) {
      for (let x = prop.x; x < prop.x + w; x++) {
        const cell = [x, y].join()
        const forced = exits.has(cell) ? 'walk' : map.walls[y]?.[x] ? 'block' : overrides.get(cell)
        if (forced && forced !== after) conflicts.add(cell)
      }
    }
  }
  // Each prop on its own: the picked ones may change to different looks, and not all into a hazard.
  const flooded = new Map(selected.flatMap(p => {
    const next = p.change ?? p.timedChange
    return next?.pass === 'hazard' && p.pass !== 'hazard' ? [[`${p.name}/${next.to}`, { before: room.props[p.name]?.image, after: room.props[p.name]?.stateImages?.[next.to] }] as const] : []
  }))
  const similar = [...flooded.values()].find(({ before, after }) => after && looksAlike(before, after))
  const unavailable = selected.find(p => !room.props[p.name]?.states?.length)
  const first = changes[0]
  return <dl className="room-picked-rows">
    {selected.some(p => p.change && p.timedChange) && <><dt>조건 겹침</dt><dd>기존 조건을 씁니다. 바뀌는 때를 다시 고르세요.</dd></>}
    {group && <><dt>함께 바꾸기</dt><dd className="room-choices">
      {!states.length ? <span>{unavailable ? roomAssetName(room, { kind: 'prop', name: unavailable.name }) : [...new Set(selected.map(p => p.name))].join(', ')} · 공통으로 바꿀 그림이 없습니다.</span> :
        <select aria-label="바뀌는 모습" value={to ?? 'mixed'} disabled={disabled} onChange={event => {
          const state = states.find(s => s === event.currentTarget.value)
          update(now => state ? now?.to === state ? now : changeTo(now, state) : undefined)
        }}>
          {to === undefined && <option value="mixed" disabled>각각 다름</option>}
          <option value="">그대로</option>
          {states.map(state => <option key={state} value={state}>{PROP_STATE_NAMES[state]}</option>)}
        </select>}
    </dd></>}
    {first && changes.every(Boolean) && (!group || !!states.length) && <>
      <dt>바뀌는 때</dt>
      <dd className="room-choices">
        {by === undefined && '각각 다름'}
        <span className="room-seg" role="group" aria-label="바뀌는 때">
          {(['use', 'hit', 'time'] as const).map(mode => <button key={mode} type="button" disabled={disabled} aria-pressed={by === mode}
            onClick={() => { if (by !== mode) apply(now => changedBy(now, mode)) }}>{mode === 'use' ? '앞에서 ↑나 Z' : mode === 'time' ? '몇 초 뒤' : '때리면'}</button>)}
        </span>
        {!group && by === 'hit' && <StageValue label="맞는 횟수" value={first.hp ?? 1} text={`${first.hp ?? 1}번 맞으면`} disabled={disabled}
          onChange={value => apply(now => withHits(now, value))} />}
      </dd>
      {by === 'time' && <><dt>방 시작 후</dt><dd className="room-choices">
        <input aria-label="바뀌는 시각" key={seconds ?? 'mixed'} type="number" min={2} step={1} style={{ width: 80 }} placeholder="각각 다름" disabled={disabled} defaultValue={seconds}
          onKeyDown={event => {
            event.stopPropagation()
            if (event.key === 'Escape') event.currentTarget.value = String(seconds ?? '')
            if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
          }} onBlur={event => {
            const input = event.currentTarget
            const value = Number.isSafeInteger(input.valueAsNumber) ? Math.max(2, input.valueAsNumber) : seconds
            input.value = String(value ?? '')
            if (value !== undefined && value !== seconds) apply(now => ({ ...now, seconds: value }))
          }} />초 · {seconds ? `${seconds - 1.5}초부터 예고` : '1.5초 전 예고'}
      </dd></>}
      <dt>바뀐 뒤 통행</dt>
      <dd className="room-choices">
        <select aria-label="바뀐 뒤 통행" disabled={disabled} value={pass ?? 'mixed'} onChange={event => {
          const value = event.currentTarget.value as MapPass | ''
          apply(({ pass: _, ...rest }) => value ? { ...rest, pass: value } : rest)
        }}>
          {pass === undefined && <option value="mixed" disabled>각각 다름</option>}
          <option value="">{to === undefined ? '각 그림의 기본값' : to === 'broken' ? '기본 · 다닐 수 있음' : '기본 · 그대로'}</option>
          {(Object.keys(passes) as MapPass[]).filter(p => map.view === 'side' || p !== 'platform')
            .map(p => <option key={p} value={p}>{passes[p]}</option>)}
        </select>
      </dd>
      {conflicts.size > 0 && <dd className="room-pass-warning">{conflicts.size}칸은 직접 칠한 통행이나 벽, 출입구가 우선합니다.</dd>}
      {similar?.after && <dd className="room-pass-warning">
        <span title="바뀌기 전"><RoomThumb image={similar.before} size={64} /></span>→
        <span title="바뀐 뒤"><RoomThumb image={similar.after} size={64} /></span>
        <span>위험한 칸이 잘 안 보여요. aixel에서 물이 보이게 그려 보세요.</span>
      </dd>}
    </>}
  </dl>
}

/** 「장식으로 놓기」, and its two halves on their own, for one item or several picked together. */
function RoomItemUse({ map, room, indexes, disabled, change }: {
  map: RoomPlacement; room: Pick<RoomSnapshot, 'items'>; indexes: readonly number[]; disabled: boolean; change: (next: RoomPlacement) => void
}) {
  const entries = indexes.flatMap((index) => map.items?.[index] ?? [])
  const all = (test: (entry: typeof entries[number]) => boolean) => entries.every(test)
  const gathered = all(({ pickup }) => pickup !== false), left = all(({ pickup }) => pickup === false)
  const still = all((entry) => !!entry.still), moves = all((entry) => !entry.still)
  const use = (next: Parameters<typeof withItemUse>[2]) => change(withItemUse(map, indexes, next))
  return <>
    {!(left && still) && <Button disabled={disabled} title="줍지 않고 지나가는 멈춘 그림으로" onClick={() => use({ pickup: false, still: true })}>장식으로 놓기</Button>}
    <span className="room-seg" role="group" aria-label="줍기">
      <button type="button" disabled={disabled} aria-pressed={gathered} onClick={() => { if (!gathered) use({ pickup: true }) }}>주울 수 있음</button>
      <button type="button" disabled={disabled} aria-pressed={left} onClick={() => { if (!left) use({ pickup: false }) }}>못 주움</button>
    </span>
    {(entries.some(({ asset }) => room.items?.[asset]?.layers) || !moves) && <span className="room-seg" role="group" aria-label="움직임">
      <button type="button" disabled={disabled} aria-pressed={moves} onClick={() => { if (!moves) use({ still: false }) }}>원본대로</button>
      <button type="button" disabled={disabled} aria-pressed={still} onClick={() => { if (!still) use({ still: true }) }}>정지 그림</button>
    </span>}
  </>
}

/** For a button that goes away or turns off once pressed: the bar takes the focus, so its shortcuts still work. */
const keepFocus = (button: HTMLElement) => button.closest<HTMLElement>('.room-popup')?.focus({ preventScroll: true })

function RoomNudge({ view, disabled, nudge }: {
  view: CameraView; disabled: boolean; nudge: (dx: number, dy: number) => void
}) {
  return <span className="room-nudge" role="group" aria-label="한 칸 옮기기">
    {steps[view === 'quarter' ? 'quarter' : 'flat'].map(([arrow, label, dx, dy]) =>
      <button key={label} type="button" aria-label={label} title={label} disabled={disabled} onClick={() => nudge(dx, dy)}>{arrow}</button>)}
  </span>
}

function PropBlockButtons({ map, room, props, disabled, set }: {
  map: RoomPlacement; room: RoomSnapshot; props: RoomPlacement['props']; disabled: boolean
  set: (patch: Pick<RoomPlacement['props'][number], 'blockBy'>) => void
}) {
  if (!props.length || !props.every(p => blocking(map, p))) return null
  const missing = props.some(p => !room.props[p.name]?.collision)
  const count = props.filter(p => p.blockBy).length
  return <div className="room-popup-row">
    <span className="room-seg" role="group" aria-label="막는 범위">
      <button type="button" disabled={disabled} aria-pressed={!count} onClick={() => set({ blockBy: undefined })}>칸으로 막기</button>
      <button type="button" disabled={disabled || missing} aria-pressed={count === props.length}
        onClick={() => set({ blockBy: 'collision' })}>그림의 영역으로 막기</button>
    </span>
    {missing && <span className="room-reason">충돌 영역이 없는 소품은 칸으로 막습니다</span>}
  </div>
}

export function RoomItemGroupFields({ map, room, group, disabled, change, remove, nudge }: {
  map: RoomPlacement; room: RoomSnapshot; group: RoomItem[]; disabled: boolean; change: (next: RoomPlacement) => void
  remove: () => void; nudge: (dx: number, dy: number) => void
}) {
  const indexes = group.flatMap(({ kind, index }) => kind === 'item' ? [index] : [])
  const props = new Set(group.flatMap(({ kind, index }) => kind === 'prop' ? [index] : []))
  const names = new Set(group.map(({ kind, index }) => kind === 'prop' ? map.props[index].name : map.items![index].asset))
  const kind = props.size ? 'prop' : 'item'
  const label = props.size && indexes.length ? `소품 ${props.size}개 · 아이템 ${indexes.length}개`
    : `${names.size === 1 ? roomAssetName(room, { kind, name: [...names][0] }) : props.size ? '소품' : '아이템'} ${group.length}개`
  const setProps = (patch: Pick<RoomPlacement['props'][number], 'noFootShadow' | 'facing' | 'blockBy'>) =>
    change({ ...map, props: map.props.map((p, i) => props.has(i) ? { ...p, ...patch } : p) })
  const selected = [...props].map(i => map.props[i])
  const left = selected.filter(p => p.facing === 'left').length
  const shadows = selected.filter(p => !p.noFootShadow).length
  return <>
    <div className="room-popup-row">
      <strong className="room-picked-name">{label}</strong>
      <RoomNudge view={map.view} disabled={disabled} nudge={nudge} />
      <Button disabled={disabled} onClick={remove}>모두 빼기</Button>
    </div>
    {!props.size && <div className="room-popup-row">
      <RoomItemUse map={map} room={room} indexes={indexes} disabled={disabled} change={change} />
    </div>}
    {!indexes.length && <div className="room-popup-row">
      <span>보는 쪽{left > 0 && left < props.size && ' 섞임'}</span>
      <span className="room-seg" role="group" aria-label="보는 쪽">
        <button type="button" disabled={disabled} aria-pressed={left === props.size} onClick={() => setProps({ facing: 'left' })}>왼쪽</button>
        <button type="button" disabled={disabled} aria-pressed={!left} onClick={() => setProps({ facing: undefined })}>오른쪽</button>
      </span>
      {map.footShadows && <>
        <span>발밑 그림자{shadows > 0 && shadows < props.size && ' 섞임'}</span>
        <span className="room-seg" role="group" aria-label="발밑 그림자">
          <button type="button" disabled={disabled} aria-pressed={shadows === props.size} onClick={() => setProps({ noFootShadow: undefined })}>켬</button>
          <button type="button" disabled={disabled} aria-pressed={!shadows} onClick={() => setProps({ noFootShadow: true })}>끔</button>
        </span>
      </>}
    </div>}
    {!indexes.length && <PropChanges map={map} room={room} indexes={props} disabled={disabled} change={change} />}
    {!indexes.length && <PropBlockButtons map={map} room={room} props={selected} disabled={disabled} set={setProps} />}
  </>
}

/** One step along the room's own axes: in a quarter view the arrows follow the diamond's edges. */
const steps = {
  quarter: [['↖', '왼쪽 위 칸으로', -1, 0], ['↗', '오른쪽 위 칸으로', 0, -1], ['↙', '왼쪽 아래 칸으로', 0, 1], ['↘', '오른쪽 아래 칸으로', 1, 0]],
  flat: [['←', '왼쪽 칸으로', -1, 0], ['↑', '위 칸으로', 0, -1], ['↓', '아래 칸으로', 0, 1], ['→', '오른쪽 칸으로', 1, 0]]
} as const

export function EffectZone({ x, y, view, radius, zoom, disabled, change }: {
  x: number; y: number; view: CameraView; radius: number; zoom: number; disabled: boolean; change: (radius: number) => void
}) {
  const drag = useRef<{ start: number; sign: number } | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const width = (preview ?? radius) * zoom * 2
  const height = view === 'side' ? 8 : view === 'quarter' ? width / 2 : width
  return <div className="room-effect-zone" style={{ left: x - width / 2, top: y - height / 2, width, height, borderRadius: view === 'side' ? 2 : '50%' }}>
    {[-1, 1].map(sign => <button type="button" key={sign} aria-label={sign < 0 ? '구역 왼쪽 끝' : '구역 오른쪽 끝'} disabled={disabled}
      style={{ left: sign < 0 ? 0 : '100%' }}
      onPointerDown={event => {
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { start: event.clientX, sign }
      }}
      onPointerMove={event => {
        if (!drag.current) return
        setPreview(Math.max(1, Math.round(radius + (event.clientX - drag.current.start) * drag.current.sign / zoom)))
      }}
      onPointerUp={() => { if (preview !== null && preview !== radius) change(preview) }}
      onLostPointerCapture={() => { drag.current = null; setPreview(null) }}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.stopPropagation()
        change(Math.max(1, radius + sign * (event.key === 'ArrowRight' ? 1 : -1)))
      }} />)}
  </div>
}

export function RoomItemFields({ onWaves, changePreview, onTalk, pickupEffect, map, room, item, frame, title, gameId, at, cell, offCentre, move, nudge, change, front, duplicate, remove, disabled, detail, onDetail, placedNote, flies, noAttack, onPlayer }: {
  onWaves: () => void
  changePreview?: ChangePreview
  onTalk: (open: boolean) => void
  pickupEffect: ReactNode
  map: RoomPlacement; room: RoomSnapshot; item: RoomItem; at?: Point; disabled: boolean
  frame: ReturnType<typeof import('../../../shared/maker/room').roomFrame>; title: string; gameId: string
  /** The cell it stands on, or null outside the room. */
  cell: Point | null
  /** How far it stands from the middle of its cell, when 칸 맞춤 was off. */
  offCentre: Point | null
  move: (at: Point) => void; nudge: (dx: number, dy: number) => void
  change: (next: RoomPlacement) => void; front: (next: boolean) => void; duplicate: () => void; remove: () => void
  /** What is seldom changed, unfolded under the bar. */
  detail: boolean; onDetail: (open: boolean) => void
  /** Said once, right after placing a character or item. */
  placedNote?: string
  /** 나는 적: it stays at the height it is placed at. */
  flies?: boolean
  noAttack?: boolean
  onPlayer: (from: string, to: string, everyRoom: boolean) => void
}) {
  const prop = item.kind === 'prop' ? map.props[item.index] : undefined
  const actor = item.kind === 'actor' ? map.actors[item.index] : undefined
  const pickup = item.kind === 'item' ? map.items?.[item.index] : undefined
  const replacements = pickup?.asset === STANDIN_ITEM ? Object.entries(room.items ?? {}).filter(([, entry]) => !entry.standin)
    .map(([value, entry]) => ({ value, label: entry.displayName ?? value, image: entry.image, display: entry.display })) : []
  const asset = actor && Object.hasOwn(room.actors, actor.asset) && room.actors[actor.asset]
  const foot = actor && asset && roomActorFoot(map, actor.asset, asset.anchor)
  const image = asset && asset.image
  const setProp = (patch: Partial<RoomPlacement['props'][number]>) => change({
    ...map, props: map.props.map((value, index) => index === item.index ? { ...value, ...patch } : value)
  })
  const setActor = (patch: Partial<RoomPlacement['actors'][number]>) => change({
    ...map, actors: map.actors.map((value, index) => index === item.index ? { ...value, ...patch } : value)
  })
  const [talkRequested, setTalkRequested] = useState(false)
  const talking = talkRequested && actor !== undefined && canTalk(actor.tag)
  const changeRole = (tag: string) => change({ ...map, actors: map.actors.map((value, index) =>
    index === item.index ? withActorTag(value, tag) : value) })
  useEffect(() => {
    if (!talking) return
    onTalk(true)
    return () => onTalk(false)
  }, [talking, onTalk])
  const [everyRoom, setEveryRoom] = useState(true)
  const players = actor?.tag === 'player'
    ? Object.keys(room.actors).filter((asset) => asset === actor.asset || (!room.actors[asset].standin && room.actors[asset].role === 'player')) : []
  const effect = item.kind === 'effect' ? map.effects?.[item.index] : undefined
  if (effect) {
    const set = (next: typeof effect) => change(setRoomEffect(map, item.index, next))
    const choices = map.props.flatMap((p, i) => (p.change ?? p.timedChange) ? [{
      value: String(p.order ?? i), label: `${roomAssetName(room, { kind: 'prop', name: p.name })} · 칸 (${p.x}, ${p.y})`
    }] : [])
    const { asset, at, order, repeat, front } = effect
    const common = { asset, at, order, repeat, front }
    return <div className="room-popup-row">
      <strong className="room-picked-name">{roomAssetName(room, { kind: 'effect', name: asset })}</strong>
      <span className="room-seg" role="group" aria-label="언제">
        <button type="button" disabled={disabled} aria-pressed={effect.when === 'always'} onClick={() => set({ ...common, when: 'always' })}>늘</button>
        <button type="button" disabled={disabled} aria-pressed={effect.when === 'near'} onClick={() => effect.when !== 'near' && set({ ...common, when: 'near', radius: map.tileSize * 2 })}>가까이 오면</button>
        <button type="button" disabled={disabled || !choices.length} aria-pressed={effect.when === 'prop'}
          title={choices.length ? undefined : '바뀌는 소품을 먼저 놓으세요'}
          onClick={() => effect.when !== 'prop' && set({ ...common, when: 'prop', prop: Number(choices[0].value) })}>소품이 바뀌면</button>
      </span>
      {effect.when === 'prop' && <>
        {!choices.some(p => p.value === String(effect.prop)) && <strong role="status">소품 없음</strong>}
        <RoomPicks label="바뀌는 소품" value={String(effect.prop)} disabled={disabled} picks={choices}
          onPick={value => set({ ...effect, prop: Number(value) })} />
      </>}
      {effect.when === 'near' && <StageValue label="구역 반경" value={effect.radius} text={`반경 ${effect.radius}px`} disabled={disabled}
        onChange={radius => set({ ...effect, radius: Math.max(1, Math.round(radius)) })} />}
      <span className="room-seg" role="group" aria-label="재생">
        {[true, false].map(loop => <button type="button" key={String(loop)} disabled={disabled}
          aria-pressed={loop === repeat} onClick={() => set({ ...effect, repeat: loop })}>{loop ? '반복' : '한 번'}</button>)}
      </span>
      <span className="room-seg" role="group" aria-label="자리">
        {(map.view === 'side' ? ['캐릭터 뒤', '캐릭터 앞'] : ['바닥', '깊이대로']).map((label, i) => <button type="button" key={label}
          disabled={disabled} aria-pressed={!!i === front} onClick={() => set({ ...effect, front: !!i })}>{label}</button>)}
      </span>
      <Button disabled={disabled} onClick={duplicate}>하나 더</Button>
      <Button disabled={disabled} onClick={remove}>빼기</Button>
    </div>
  }
  if (!prop && !actor && !pickup) return null
  const name = prop?.name ?? actor?.asset ?? pickup?.asset ?? ''
  const states = prop && room.props[prop.name]?.states
  const action = prop?.change ?? prop?.timedChange
  const drop = action?.drop
  const height = actor ? roomActorHeight(room, actor.asset, actor.scale) : null
  const left = (actor ?? prop)?.facing === 'left'
  // Only 「왼쪽」 is written; without a value a character or a prop looks as drawn.
  const look = (side: 'left' | 'right') => {
    const turned = <T extends { facing?: MapFacing }>({ facing: _facing, ...rest }: T) => side === 'left' ? { ...rest, facing: 'left' as const } : rest
    if (actor) change({ ...map, actors: map.actors.map((value, index) => index === item.index ? turned(value) : value) })
    if (prop) change({ ...map, props: map.props.map((value, index) => index === item.index ? turned(value) : value) })
  }
  const facing = <span className="room-seg" role="group" aria-label="보는 쪽">
    {(['left', 'right'] as const).map((side) => <button key={side} type="button" disabled={disabled}
      aria-pressed={left === (side === 'left')} onClick={() => look(side)}>{side === 'left' ? '왼쪽' : '오른쪽'}</button>)}
  </span>
  const travel = prop && <span className="room-seg" role="group" aria-label="통행">
    {(Object.keys(passes) as MapPass[]).filter((pass) => pass !== 'hazard' && (map.view === 'side' || pass !== 'platform'))
      .map((pass) => <button key={pass} type="button" disabled={disabled}
        aria-pressed={(prop.pass ?? (map.view === 'side' ? 'walk' : 'block')) === pass}
        onClick={() => setProp({ pass, standLine: pass === 'platform' ? prop.standLine : undefined, blockBy: pass === 'block' ? prop.blockBy : undefined })}>{passes[pass]}</button>)}
  </span>
  const talkButton = <Button aria-pressed={talkRequested} disabled={disabled} onClick={() => setTalkRequested(!talkRequested)}>말하기</Button>
  function talkHint(tag: string) {
    if (tag !== 'player') return <>「{roomActorTagName(tag)}」 역할로는 말할 수 없습니다. 자세히에서 역할을 「안 정함」으로 바꾸세요.</>
    if (!map.actors.some((other, index) => index !== item.index && other.tag === 'player')) {
      return <>주인공 시작이 한 곳뿐입니다. 「하나 더」로 대화 상대를 놓으세요.</>
    }
    return <>
      <span>이 인물만 대화 상대로 바꿉니다.</span>
      <Button disabled={disabled} onClick={() => changeRole('')}>주인공 시작을 풀고 말하기</Button>
      <Button onClick={() => setTalkRequested(false)}>취소</Button>
    </>
  }
  const another = <Button disabled={disabled} onClick={duplicate}>하나 더</Button>
  const lunge = actor?.lunge
  const bodyWidth = (mark?: RoomPlacement['actors'][number]) => {
    const bounds = mark && room.actors[mark.asset]?.visibleBounds
    return mark && bounds ? (bounds.right - bounds.left) * mark.scale : map.tileSize
  }
  const stopPx = Math.ceil((bodyWidth(actor) + bodyWidth(map.actors.find(mark => mark.tag === 'player'))) / 2)
  const attack = <Button className="room-lunge" aria-label="예고하고 덮치기" aria-pressed={!!lunge} disabled={disabled}
    title={asset && asset.standin ? '캐릭터로 바꿔도 덮치기를 유지합니다' : '끄면 캐릭터의 원래 공격을 씁니다'}
    onClick={() => setActor({ lunge: lunge ? undefined : { warnMs: 500, cells: 4, stopPx } })}>예고하고 덮치기</Button>
  const noLaunch = actor && isFighter(actor.tag) && <label title="날리기 공격이나 날아온 적에 맞아도 피해만 받습니다">
    <input type="checkbox" checked={!!actor.noLaunch} disabled={disabled}
      onChange={event => setActor({ noLaunch: event.currentTarget.checked ? true : undefined })} />날아가지 않음
  </label>
  const chase = actor && !flies && (isFighter(actor.tag) || actor.tag === 'spawn') && <>
    <label>쫓아오기 <select disabled={disabled} value={actor.trailCells ? 'trail' : 'direct'}
      onChange={event => setActor({ trailCells: event.target.value === 'trail' ? 1 : undefined })}>
      <option value="direct">주인공에게 바로</option>
      <option value="trail">지나온 길 따라</option>
    </select></label>
    {actor.trailCells && <>
      <StageValue label="줄 간격" value={actor.trailCells} text={`줄 간격 ${actor.trailCells}칸 · ${actor.trailCells * map.tileSize}px`} disabled={disabled}
        onChange={value => setActor({ trailCells: Math.max(0.25, Math.min(12, Math.round(value * 4) / 4)) })} />
      <span className="room-reason">{map.view === 'side' ? '멈추면 양쪽에서 다가옴' : '멈추면 에워쌈'}</span>
    </>}
  </>
  const attackValues = lunge && <>
    <label>돌진 순서 <select disabled={disabled} value={lunge.turnMs ? 'turn' : 'each'}
      onChange={event => setActor({ lunge: { ...lunge, turnMs: event.target.value === 'turn' ? 1140 : undefined } })}>
      <option value="each">각자 돌진</option>
      <option value="turn">가까운 한 마리씩</option>
    </select></label>
    {lunge.turnMs && <>
      <StageValue label="돌진 간격" value={lunge.turnMs} text={`다음 예고까지 ${lunge.turnMs}ms`} disabled={disabled}
        onChange={value => setActor({ lunge: { ...lunge, turnMs: Math.max(100, Math.min(60000, Math.round(value))) } })} />
      <span className="room-reason">같이 켠 적끼리 순서를 지킴 · 돌진이 끝난 뒤 다음 예고</span>
    </>}
    <StageValue label="예고 시간" value={lunge.warnMs} text={`예고 ${lunge.warnMs}ms`} disabled={disabled}
      onChange={value => setActor({ lunge: { ...lunge, warnMs: Math.max(100, Math.min(3000, Math.round(value))) } })} />
    <StageValue label="닿는 거리" value={lunge.cells} text={`닿는 거리 ${lunge.cells}칸`} disabled={disabled}
      onChange={value => setActor({ lunge: { ...lunge, cells: Math.max(1, Math.min(12, Math.round(value))) } })} />
    <StageValue label="멈추는 거리" value={lunge.stopPx ?? 0} text={`주인공 앞 ${lunge.stopPx ?? 0}px에서 멈춤`} disabled={disabled}
      onChange={value => setActor({ lunge: { ...lunge, stopPx: Math.max(0, Math.round(value)) } })} />
    <Button disabled={disabled || lunge.stopPx === stopPx}
      onClick={(event) => { keepFocus(event.currentTarget); setActor({ lunge: { ...lunge, stopPx } }) }}>몸 너비에 맞추기 · {stopPx}px</Button>
    {asset && (!!asset.idleChoices?.length || lunge.motion) && <label>덮칠 때 그림 <select disabled={disabled} value={lunge.motion ?? ''}
      onChange={event => setActor({ lunge: { ...lunge, motion: event.target.value || undefined } })}>
      <option value="">그대로</option>
      {asset.idleChoices?.map(name => <option key={name}>{name}</option>)}
      {lunge.motion && !asset.idleChoices?.includes(lunge.motion) && <option disabled value={lunge.motion}>{lunge.motion} · 없음</option>}
    </select></label>}
  </>
  if (actor && asset && asset.standin) {
    const hero = actor.tag === 'player'
    const speed = actor.override?.speed ?? FIGHTER_DEFAULTS.speed.enemy
    const picks = Object.entries(room.actors).filter(([, entry]) => !entry.standin &&
      (hero ? entry.role === 'player' : entry.role === 'enemy' || entry.role === 'boss' || !entry.role))
      .map(([value, entry]) => ({ value, label: entry.displayName ?? value, image: entry.image, display: entry.display }))
    return <>
      <div className="room-popup-row">
        <strong className="room-picked-name">{asset.displayName}</strong>
        {hero ? <StandinHero gameId={gameId} actor={asset} side={map.view === 'side'} disabled={disabled} /> : <>
          <StageValue label="적 빠르기" value={speed} text={`1초에 ${speed}px`} disabled={disabled}
            onChange={value => setActor({ override: { speed: Math.max(1, Math.min(600, Math.round(value))) } })} />
          <StageValue label="적 크기" value={actor.scale} text={`크기 ${formatGameScale(actor.scale)}`} disabled={disabled}
            onChange={value => setActor({ scale: Math.max(0.25, Math.min(4, value)) })} />
          {another}
        </>}
        {!!picks.length && <>바꾸기<RoomPicks label="캐릭터로 바꾸기" value={actor.asset} picks={picks} disabled={disabled}
          onPick={to => hero ? onPlayer(actor.asset, to, true) : setActor({ asset: to, scale: room.actors[to].gameScale ?? 1,
            tag: room.actors[to].role === 'boss' ? 'boss' : 'enemy' })} /></>}
        {talkButton}
        <Button disabled={disabled} onClick={remove}>빼기</Button>
      </div>
      {talkRequested && <span role="status">임시 인물은 캐릭터로 바꾼 뒤에 말할 수 있습니다.</span>}
      {!hero && <div className="room-popup-row">{attack}{chase}{attackValues}{noLaunch}</div>}
    </>
  }
  const titleText = roomAssetName(room, { kind: item.kind, name })
  const heading = <strong className="room-picked-name" title={titleText}>{titleText}</strong>
  const expand = <Button aria-expanded={detail} onClick={() => onDetail(!detail)}>자세히</Button>
  const actions = <>{another}<Button disabled={disabled} onClick={remove}>빼기</Button></>
  const own = actor && (isFighter(actor.tag) || actor.tag === 'spawn') ? actor.override : undefined
  const changed = [own?.hp !== undefined && '체력', own?.speed !== undefined && '빠르기', own?.sight !== undefined && '알아채는 거리'].filter(Boolean).join('·')
  const fights = actor?.tag === 'spawn' || !!lunge || actor?.tag === 'enemy' || actor?.tag === 'boss'
  return <>
    {pickup ? <div className="room-popup-row">
      {heading}
      <Button aria-pressed={pickup.role === 'key'} disabled={disabled} onClick={() => {
        const { role, pickup: _, ...entry } = pickup
        const next = role === 'key' ? entry : { ...entry, role: 'key' as const }
        change({ ...map, items: map.items?.map((value, index) => index === item.index ? next : value) })
      }}>열쇠</Button>
      {!!replacements.length && <>이 방의 임시 아이템 모두 바꾸기<RoomPicks label="아이템으로 바꾸기" value={STANDIN_ITEM} picks={replacements}
        disabled={disabled} onPick={asset => change(replaceStandinItem(map, asset))} /></>}
      <RoomItemUse map={map} room={room} indexes={[item.index]} disabled={disabled} change={change} />
      {actions}{expand}
    </div> : <div className="room-quick">
      <div className="room-popup-row">
        {heading}
        <span className="room-quick-tag">{actor ? roomActorTagName(actor.tag) : action?.seconds ? `${action.seconds}초 뒤` : '소품'}</span>
        {facing}
        {expand}
      </div>
      <div className="room-popup-row">
        {fights ? attack : actor ? talkButton : travel}
        {noAttack && !lunge && <span className="room-quick-alert" title="공격이 없어 쫓지 않음">공격 없음 · 안 쫓음</span>}
        {actions}
      </div>
      {prop?.pass === 'platform' && map.view === 'side' && room.props[prop.name] &&
        <StandLineControl map={map} prop={prop} room={room} disabled={disabled} set={standLine => change(withStandLine(map, item.index, room.props[prop.name], standLine))} />}
      {actor?.tag === 'spawn' && (actor.spawn
        ? map.waveWaitMs ? <Button disabled={disabled} onClick={onWaves}>무리 {actor.spawn.waveNos?.join(' · ')} 편집</Button>
        : <RoomSpawnLine spawn={actor.spawn} room={room} disabled={disabled} change={(spawn) => setActor(withSpawn(actor, spawn))} />
        : <Button disabled={disabled} onClick={() => setActor(withSpawn(actor, newSpawn(actor.asset)))}>이 적부터 차례로 나오게</Button>)}
    </div>}
    {placedNote && <span className="room-reason" role="status">{placedNote}</span>}
    {actor && talkRequested && !talking && (!fights || detail) && <div className="room-popup-row" role="status">{talkHint(actor.tag)}</div>}
    {pickup && pickup.pickup !== false && pickupEffect}
    {actor && canTalk(actor.tag) && asset && (!!asset.idleChoices?.length || actor.idleMotion) && <div className="room-popup-row">
      <label>가만히 있을 때 <select disabled={disabled} value={actor.idleMotion ?? ''} onChange={event => {
        const idleMotion = event.target.value
        const { idleMotion: _, ...rest } = actor
        change({ ...map, actors: map.actors.map((value, index) => index === item.index ? { ...rest, ...(idleMotion && { idleMotion }) } : value) })
      }}>
        <option value="">끔</option>
        {actor.idleMotion && !asset.idleChoices?.includes(actor.idleMotion) && <option disabled value={actor.idleMotion}>{actor.idleMotion} · 없음</option>}
        {asset.idleChoices?.map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div>}
    {actor && talking && <RoomTalk gameId={gameId} actor={actor} map={map} room={room} frame={frame} title={title}
      close={() => setTalkRequested(false)} disabled={disabled} change={(talk) => {
      const { talk: _, ...rest } = actor
      change({ ...map, actors: map.actors.map((value, index) => index === item.index ? { ...rest, ...(talk && { talk }) } : value) })
    }} />}
    {detail && <div className="room-picked-body">
      {actor && <>
        <h4>역할</h4>
        <ActorTag tag={actor.tag} disabled={disabled} onChange={tag => { setTalkRequested(false); changeRole(tag) }} />
        {players.length > 1 && <div className="room-popup-row">
          <RoomPicks label="주인공" value={actor.asset} disabled={disabled} onPick={(to) => onPlayer(actor.asset, to, everyRoom)}
            picks={players.map((value) => ({ value, label: roomAssetName(room, { kind: 'actor', name: value }), image: room.actors[value].image, display: room.actors[value].display }))} />
          <span className="room-seg" role="group" aria-label="주인공을 바꿀 방">
            {([[true, '모든 방'], [false, '이 방만']] as const).map(([value, label]) => <button key={label} type="button" disabled={disabled}
              aria-pressed={everyRoom === value} onClick={() => setEveryRoom(value)}>{label}</button>)}
          </span>
        </div>}
        <div className="room-popup-row">
          {canEndGame(actor.tag) && <Button aria-pressed={actorEndsGame(actor)} disabled={disabled} onClick={() => {
            const { end, ...rest } = actor
            change({ ...map, actors: map.actors.map((value, index) => index === item.index ? end ? rest : { ...rest, end: true as const } : value) })
          }}>쓰러뜨리면 게임 끝</Button>}
          {noLaunch}
          {lunge && <span className="room-reason">항상 쫓아옴</span>}
          {flies && <span className="room-reason">나는 적 · 놓은 높이에 머묾</span>}
          {fights && talkButton}
        </div>
      </>}
      {actor && changed && <div className="room-popup-row room-picked-reset">
        <h4>이 방에서 바꾼 값</h4>
        <Button className="room-own-reset" disabled={disabled} title="이 방에서 바꾼 값을 지우고 캐릭터 값을 씁니다" onClick={(event) => {
          keepFocus(event.currentTarget)
          const { override: _, ...rest } = actor
          change({ ...map, actors: map.actors.map((value, index) => index === item.index ? rest : value) })
        }}>{changed} 되돌리기</Button>
      </div>}
      {chase && <div className="room-popup-row">{chase}</div>}
      {lunge && <><h4>덮치기</h4><div className="room-popup-row">{attackValues}</div></>}
      {prop && <>
        {(blocking(map, prop) || !!states?.length || action) && <h4>통행과 모습</h4>}
        <PropBlockButtons map={map} room={room} props={[prop]} disabled={disabled} set={setProp} />
        <div className="room-popup-row">
          {!!states?.length && <PropChangeBar preview={room.props[prop.name]?.light ? changePreview : undefined} now={action} states={states} room={room} disabled={disabled} change={(next) => change(withPropChange(map, item.index, next))} />}
        </div>
        {action && <PropChanges map={map} room={room} indexes={new Set([item.index])} disabled={disabled} change={change} />}
        {action && drop && <dl className="room-picked-rows">
          <dt>안에 든 것</dt>
          <dd><Button aria-pressed={drop.role === 'key'} disabled={disabled}
            onClick={() => change(withPropChange(map, item.index, { ...action, drop: { asset: drop.asset, ...(drop.role !== 'key' && { role: 'key' as const }) } }))}>열쇠</Button></dd>
        </dl>}
      </>}
      {(prop || actor) && <>
        <h4>위치와 크기</h4>
        <div className="room-popup-row">
          {map.footShadows && <Button aria-pressed={!(prop ?? actor)?.noFootShadow} disabled={disabled}
            onClick={() => (prop ? setProp : setActor)({ noFootShadow: (prop ?? actor)?.noFootShadow ? undefined : true })}>발밑 그림자</Button>}
          {prop && map.view === 'side' && <Button aria-pressed={!!prop.front} disabled={disabled} onClick={() => front(!prop.front)}>캐릭터 앞에</Button>}
        </div>
      </>}
      <dl className="room-picked-rows">
        <dt>어디</dt>
        <dd className="room-picked-where">
          <strong>{cell ? `칸 (${cell.join(', ')})` : '방 밖'}</strong>
          <RoomNudge view={map.view} disabled={disabled || !cell} nudge={nudge} />
        </dd>
        {offCentre && <><dt /><dd className="room-tool-hint">칸 가운데에서 가로 {offCentre[0]}px · 세로 {offCentre[1]}px</dd></>}
        {actor && <>
          <dt>크기</dt>
          <dd>{height ? <><strong>키 {height.height}px</strong> <span className="room-tool-hint">{height.label.split(' · ')[1] ?? ''}</span></> : '그림 크기 읽기 실패'}</dd>
          <dt>배치 배율</dt>
          <dd><strong>{formatGameScale(actor.scale)}</strong> <span className="room-tool-hint">가져오기에서 정한 게임 배율</span></dd>
        </>}
        {prop && <>
          <dt>배치 배율</dt>
          <dd><StageValue label="배치 배율" value={prop.scale ?? 1} text={`${formatGameScale(prop.scale ?? 1)} · 이 방에서만`} disabled={disabled}
            onChange={(scale) => { if (scale > 0) setProp({ scale }) }} /></dd>
        </>}
      </dl>
      <details className="room-picked-fine">
        <summary>px로 맞추기</summary>
        <div className="room-fields">
          {at && <span className="room-choices">{(['X', 'Y'] as const).map((axis, index) => <StageValue key={axis} label={`발밑 ${axis}`} value={at[index]} text={`${axis} ${at[index]}px`} disabled={disabled}
            onChange={(value) => { if (Number.isInteger(value)) move(index === 0 ? [value, at[1]] : [at[0], value]) }} />)}</span>}
          {actor && image && foot && <>
            <span>발밑 다시 찍기</span>
            <div className="room-foot-editor">
              <canvas ref={(canvas) => {
                canvas?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
              }} aria-label="발밑 찍기 그림" width={image.width} height={image.height}
                onClick={(event) => {
                  if (disabled) return
                  const bounds = event.currentTarget.getBoundingClientRect()
                  const x = Math.round((event.clientX - bounds.left) * image.width / bounds.width)
                  const y = Math.round((event.clientY - bounds.top) * image.height / bounds.height)
                  change({ ...map, feet: { ...map.feet, [actor.asset]: [x, y] } })
                }} />
              <span className="room-foot" style={{ left: `${foot[0] / image.width * 100}%`, top: `${foot[1] / image.height * 100}%` }} />
            </div>
            <p>{foot.join(', ')} px</p>
          </>}
        </div>
      </details>
    </div>}
  </>
}

const actorTags = [
  ['', '안 정함'], ['player', '주인공 시작'], ['enemy', '적'], ['boss', '보스'], ['treasure', '보물'],
  ['spawn', '등장 위치'], ['prop', '소품'], ['item', '아이템']
] as const

export function roomActorTagName(tag: string): string {
  return actorTags.find(([id]) => id === tag)?.[1] ?? tag
}

function ActorTag({ tag, disabled, onChange }: { tag: string; disabled: boolean; onChange: (tag: string) => void }) {
  const builtin = actorTags.some(([id]) => id === tag)
  const [custom, setCustom] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (custom) input.current?.focus() }, [custom])
  const mode = custom || !builtin ? ':custom' : tag
  return <span className="room-role">
    <span className="room-choices" role="group" aria-label="역할">
      {actorTags.filter(([id]) => !['prop', 'item'].includes(id) || id === tag)
        .map(([id, label]) => <button key={id} type="button" disabled={disabled} aria-pressed={mode === id}
          onClick={() => { setCustom(false); if (id !== tag) onChange(id) }}>{label}</button>)}
      <button type="button" disabled={disabled} aria-pressed={mode === ':custom'} onClick={() => setCustom(true)}>직접 적기</button>
    </span>
    {mode === ':custom' && <input ref={input} aria-label="직접 적는 역할" placeholder="역할 이름" key={tag} defaultValue={builtin ? '' : tag} disabled={disabled}
      onBlur={(event) => {
        const next = event.currentTarget.value.trim()
        if (next !== tag && (next || !builtin)) onChange(next)
      }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />}
  </span>
}

const doorPictures = [
  ['frame', '닫힘', '닫힌 문틀'], ['openFrame', '열림', '열린 문틀'], ['lockedFrame', '잠김', '잠긴 문틀']
] as const

export function RoomExitFields({ exit, label, view, choices, props, condition, preview, disabled, position, flip, onId, onFrame, onNewProp }: {
  /** label: what the editor shows for this exit (「출구 1」), the placeholder while it keeps the name the editor gave. */
  exit: Pick<MapExit, 'id' | 'frame' | 'openFrame' | 'lockedFrame' | 'opens'>; label?: string; disabled: boolean
  /** The room's view, to put the frames that fit first and say when a picked one does not. */
  view?: CameraView
  choices: { frames: string[]; props: string[] }; props: RoomSnapshot['props']
  condition?: ReactNode
  preview?: { picture: RoomExitPicture; change: (picture: RoomExitPicture) => void }
  position?: { value: MapExit['framePosition']; change: (value: MapExit['framePosition']) => void }
  /** Mirrors every door picture (`frameFlip`), for a wall the editor cannot read. */
  flip?: { value: boolean; change: (value: boolean) => void }
  onId: (id: string) => void; onFrame: (key: RoomExitPicture, name: string) => void; onNewProp?: () => void
}) {
  // A name the editor gave (exit_1) stays out of the field, or leaving it would rename the exit to 「오른쪽 문」.
  const { id } = exit
  const shown = isEditorExitName(id) ? '' : id
  const hasChoices = choices.frames.length > 0 || choices.props.length > 0
  const picture = (name: string, kind?: string): RoomPick => {
    const label = props[name]?.displayName || name
    return { value: name, label, image: props[name]?.image, display: props[name]?.display, title: kind ? `${label} · ${kind}` : label }
  }
  const pictureNote = view ? exitPicturesNote(view, exit, props) : ''
  return <div className="room-fields">
    <label>출입구 이름 <input aria-label="출입구 이름" key={id} defaultValue={shown} placeholder={label} disabled={disabled}
      onBlur={(event) => { if (event.target.value.trim() !== shown) onId(event.target.value.trim()) }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
    {condition}
    <fieldset className="room-exit-pictures">
      <legend>문 그림</legend>
      {doorPictures.map(([key, state, label]) => {
        if (key === 'lockedFrame' && exit.opens !== 'key') return null
        const selected = exit[key] ?? ''
        const missing = selected && !choices.frames.includes(selected) && !choices.props.includes(selected)
        const active = preview?.picture === key
        const fits = view ? choices.frames.filter((name) => props[name]?.exitState && exitPictureFits(view, key, props[name])) : []
        const others = choices.frames.filter((name) => !fits.includes(name))
        return <div key={key} className="room-exit-picture">
          <button type="button" className="room-exit-state" aria-label={state} aria-pressed={preview ? active : undefined} disabled={disabled || !preview}
            title={active ? '미리 보는 중' : '방 그림에 이 모습 보이기'} onClick={() => preview?.change(key)}>{state}</button>
          <RoomPicks label={label} value={selected} disabled={disabled} picks={[{ value: '', label: '그림 없음' }, ...(missing ? [picture(selected)] : []),
            ...fits.map((name) => picture(name)), ...others.map((name) => picture(name, fits.length ? '다른 상태·시점 문틀' : '출입구 문틀')), ...choices.props.map((name) => picture(name, '한 칸 소품'))]}
            onPick={(name) => onFrame(key, name)} />
        </div>
      })}
    </fieldset>
    {/* The note keeps its place, two lines high, while pictures are picked (also with only plain props). */}
    {view && hasChoices && <p className="room-reason" role="status" style={{ minHeight: '2lh' }}>{pictureNote}</p>}
    {(position || flip) && <dl className="room-picked-rows">
      {position && <>
        <dt>그림 위치</dt>
        <dd><span className="room-seg" role="group" aria-label="그림 위치">
          <button type="button" disabled={disabled} aria-pressed={position.value === 'cell'} onClick={() => position.change('cell')}>칸에 맞춤</button>
          <button type="button" disabled={disabled} aria-pressed={position.value === undefined} onClick={() => position.change(undefined)}>예전 자리</button>
        </span></dd>
      </>}
      {flip && <>
        <dt>좌우</dt>
        <dd><span className="room-seg" role="group" aria-label="문 그림 좌우">
          <button type="button" disabled={disabled} aria-pressed={!flip.value} onClick={() => flip.change(false)}>그대로</button>
          <button type="button" disabled={disabled} aria-pressed={flip.value} onClick={() => flip.change(true)}>뒤집기</button>
        </span></dd>
      </>}
    </dl>}
    {onNewProp && <Button variant="text" disabled={disabled} onClick={onNewProp}>문틀 소품 가져오기</Button>}
  </div>
}

/** A placed prop the player can use to open an exit: its order (map.gd's number) and how the editor names it. */
export interface RoomSwitchChoice { order: number; label: string }

export function RoomExitLinkFields({ exit, rooms, disabled, change, openRoom }: {
  exit: MapExit; rooms: RoomLinkRoom[]; disabled: boolean; change: (patch: Partial<MapExit>) => void
  openRoom?: (room: RoomLinkRoom) => void
}) {
  // Choosing only the room saves too: the arrival exit can come later, even from an exit placed there afterwards.
  const destination = roomExitDestination(rooms, exit.link)
  // The arrival exit was removed there. The link stays as saved and leads nowhere until an exit is picked.
  const gone = roomExitArrivalGone(rooms, exit.link)
  const room = destination ?? gone
  // The linked room is not in the list (removed, old format). The link stays as saved and is shown as such.
  const missing = roomExitRoomMissing(rooms, exit.link) ? exit.link : undefined
  const missingTitle = missing && (missing.roomTitle ?? missing.room)

  return <div className="room-fields">
    <div className="room-pick-line"><span>이어지는 방</span>
      <RoomPicks label="이어지는 방" value={missing?.room ?? room?.name ?? ''} disabled={disabled} picks={[{ value: '', label: '잇지 않음' },
        ...(missing ? [{ value: missing.room, label: `${missingTitle} · 목록에 없음` }] : []), ...rooms.map(({ name, title }) => ({ value: name, label: title }))]}
        onPick={(value) => {
          const room = rooms.find(({ name }) => name === value)
          change({ link: room ? { room: room.name, roomTitle: room.title } : undefined })
        }} />
    </div>
    <div className="room-pick-line"><span>도착할 출입구</span>
      <RoomPicks label="도착할 출입구" value={gone ? '' : exit.link?.exit ?? ''} disabled={disabled || !room?.exits.length}
        picks={[{ value: '', label: gone ? '도착 문 사라짐' : room && !room.exits.length ? '놓인 출입구 없음' : '고르기 전' },
          ...(room?.exits ?? []).map((id, index) => ({ value: id, label: room!.exitNames[index] }))]}
        onPick={(value) => { if (room) change({ link: { room: room.name, roomTitle: room.title, ...(value && { exit: value }) } }) }} />
    </div>
    {missing && <p className="room-tool-hint">그 방을 읽을 수 없음 · 연결은 저장된 그대로 · 다른 방이나 잇지 않음 고르기</p>}
    {gone ? <p className="room-tool-hint">다시 고르기 전엔 이 출입구로 안 넘어감</p>
      : room && room.exits.length > 0 && !exit.link?.exit && <p className="room-tool-hint">도착 출입구 고르기 전 · 이 출입구로 안 넘어감</p>}
    {room && !room.exits.length && <p className="room-tool-hint">「{room.title}」에 출입구 없음
      {openRoom && <> · <Button variant="text" disabled={disabled} onClick={() => openRoom(room)}>그 방 열기</Button></>}</p>}
    <p className="room-tool-hint">빈 도착 출입구를 고르면 돌아오는 길도 이어짐</p>
  </div>
}

/** 「여기서 게임 끝」. A door that leads somewhere or gives something first shows what choosing it takes away. */
export function RoomExitEnd({ exit, rooms, items, disabled, change }: {
  exit: MapExit; rooms: RoomLinkRoom[]; items: RoomSnapshot['items']; disabled: boolean; change: (end: boolean) => void
}) {
  const [asking, setAsking] = useState(false)
  const on = endsGame(exit)
  const removes = endRemoves(exit, ({ room, roomTitle }) => rooms.find(({ name }) => name === room)?.title ?? roomTitle ?? room, (item) => items?.[item]?.displayName || item)
  return <>
    <Button aria-pressed={on} aria-expanded={!on && removes ? asking : undefined} disabled={disabled}
      onClick={() => { if (!on && removes) setAsking(!asking); else change(!on) }}>여기서 게임 끝</Button>
    {asking && !on && removes && <span className="room-end-ask" role="group" aria-label="게임 끝으로 정하기">
      <span className="room-reason" role="status">지워지는 것: {removes}</span>
      <Button disabled={disabled} onClick={() => { setAsking(false); change(true) }}>지우고 끝으로 정하기</Button>
      <Button onClick={() => setAsking(false)}>그대로 두기</Button>
    </span>}
  </>
}

/** What a door loses when the game ends at it, or ''. */
export function endRemoves(exit: Pick<MapExit, 'link' | 'moreLinks' | 'reward'>, room: (link: RoomExitLink) => string, item: (name: string) => string): string {
  const rooms = [...new Set(exitLinks(exit).map(room))].map((title) => `「${title}」`).join(', ')
  return [rooms && `${rooms} 방과 오가는 길`, exit.reward && `문 보상 ${item(exit.reward.asset)}`].filter(Boolean).join(', ')
}

export function RoomExitConditionFields({ exit, hasTask, switches, disabled, change }: {
  exit: MapExit; hasTask?: boolean; switches: RoomSwitchChoice[]; disabled: boolean; change: (patch: Partial<MapExit>) => void
}) {
  return <>
    <RoomPicks label="열리는 때" value={exit.opens ?? ''} disabled={disabled} picks={[{ value: '', label: '늘 열림' },
      // Every view fights in play since W62b (side rooms W59c).
      { value: 'enemy-clear', label: '적을 다 잡으면' }, ...(hasTask ? [{ value: 'task', label: '방 목표를 이루면' }] : []), { value: 'switch', label: '스위치를 누르면' }, { value: 'key', label: '열쇠' }]}
      onPick={(opens) => change(opens === 'switch' ? { opens, switch: exit.switch ?? (switches.length === 1 ? switches[0].order : undefined) }
        : { opens: opens === 'enemy-clear' || opens === 'key' || opens === 'task' ? opens : undefined, switch: undefined })} />
    {exit.opens === 'switch' && (switches.length ? <>
      <RoomPicks label="스위치" value={String(exit.switch ?? '')} disabled={disabled} picks={switches.map(({ order, label }) => ({ value: String(order), label }))}
        onPick={(order) => change({ switch: Number(order) })} />
      {exit.switch === undefined ? <p className="room-tool-hint">스위치 고르기 전 · 문이 열린 채 시작</p>
        : !switches.some(({ order }) => order === exit.switch) ? <p className="room-tool-hint">고른 스위치가 방에 없음</p>
        : <p className="room-tool-hint">소품 앞에서 ↑ 또는 Z로 열림</p>}
    </> : <p className="room-tool-hint">스위치로 쓸 소품 없음 · 문이 열린 채 시작 · 소품 먼저 놓기</p>)}
  </>
}
