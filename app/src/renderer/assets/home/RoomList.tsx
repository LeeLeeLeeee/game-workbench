import { useEffect, useId, useState, type FormEvent } from 'react'
import type { MakerActionResult, NewAssetDefaults } from '../../../shared/contracts/maker'
import { CAMERA_VIEWS } from '../../../shared/maker/kinds'
import { isRoomSize, mapAssetChoices, mapSizeProblem, MAP_ASSET_FIELDS, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import type { RoomPlayCheck } from '../../../shared/maker/roomChecks'
import { roomNameSuggestion, type AssetOverview, type MakeOverviewState, type RoomOverview } from '../../../shared/overview'
import { errorText } from '../../input'
import { Button, ScreenHeader, Spinner, useScreenHelp, type ScreenHelp } from '../../ui'
import { useAssetOverview, useThumb } from './AssetsHome'
import { assetId, suggestId, type RoomFormSeed } from './NewAsset'
import { useSessionSlot } from '../../wb/SessionMemoryContext'
import './rooms.css'

const filters = ['내 차례', '작업 중', '문제', '할 일 없음'] as const
type Filter = typeof filters[number]
const stateFilter: Record<MakeOverviewState, Filter> = {
  draft: '내 차례', review: '내 차례', idle: '내 차례', running: '작업 중', queued: '작업 중', stopped: '문제', moved: '할 일 없음',
}
const stageName = (stage: string | null): string => {
  if (stage === '디자인') return '방 콘셉트'
  if (stage === '픽셀 그림' || stage === '지형 칸') return '칸 색상표'
  // A finished make now carries 완성 from agentTarget.ts (W66 T4-e); no stage is a request not started yet.
  return stage ?? '방 콘셉트'
}
const viewName = (view: MapSettings['view']): string => CAMERA_VIEWS.find((item) => item.id === view)?.label ?? view
const checkWords = (check: RoomPlayCheck | null): string => !check?.tried && !check?.sceneOpenedAt ? '아직 안 해 봄'
  : check.tried?.result === 'ok' ? '직접 해 봄, 문제 없음'
    : check.tried?.result === 'problem' ? `문제 있음${check.tried.note ? ` · ${check.tried.note}` : ''}` : '장면만 열었음'
/** 「Godot에서 확인한 판」: the version in the game when it is not the last one tried (W60d), else the last one tried. */
export const labelForRoom = (room?: RoomOverview): string => {
  const check = room?.check
  const inGame = room?.inGame
  // W65d: a version saved after the one in the game.
  if (inGame && room?.latest !== undefined && room.latest > inGame.version) {
    return `게임 ${inGame.version}판 · 저장 ${room.latest}판${check?.version === room.latest ? ` · ${checkWords(check)}` : ''}`
  }
  if (inGame && inGame.version !== check?.version) return `게임 ${inGame.version}판 · ${checkWords(inGame.check)}`
  return check ? `${check.version}판 · ${checkWords(check)}` : '아직 없음'
}

export interface RoomRow {
  name: string
  title: string
  stage: string
  state: Filter
  note: string
  room?: RoomOverview
  registered: boolean
  draft?: boolean
  version: string
}

export function roomsOf(overview: AssetOverview): RoomRow[] {
  // W65d: a draft is a request still being written, not a room at its concept stage.
  const makes = overview.makes.filter((row) => row.kind === 'map').map((row): RoomRow => ({
    name: row.char, title: row.title, stage: row.state === 'draft' ? '요청 작성 중' : stageName(row.stage), state: stateFilter[row.state],
    note: row.state === 'draft' ? '요청 전' : row.task, room: row.room, draft: row.state === 'draft', registered: false, version: row.updatedAt,
  }))
  const registered = overview.registered.filter((row) => row.kind === 'map').map((row): RoomRow => {
    const tryout = row.room?.check?.tried
    const latest = row.room?.latest
    const notInGame = latest !== undefined && row.room?.inGame && latest > row.room.inGame.version ? latest : undefined
    const [state, note]: [Filter, string] = tryout?.result === 'problem' ? ['문제', 'Godot 확인 · 문제 있음']
      : row.reviews > 0 ? ['내 차례', `확인할 것 ${row.reviews}개`]
      : notInGame !== undefined ? ['내 차례', `방 판 ${notInGame} · 게임 반영 전`]
      : row.working > 0 ? ['작업 중', `진행 중인 작업 ${row.working}개`]
      : ['할 일 없음', '게임에 넣음']
    return {
      name: row.name, title: row.title, stage: '방 편집기', state, note,
      room: row.room, registered: true, version: row.detail,
    }
  })
  return [...makes, ...registered]
}

function RoomEntry({ gameId, row, onOpen }: { gameId: string; row: RoomRow; onOpen: () => void }) {
  const thumb = useThumb(gameId, row.registered ? 'registered' : 'make', row.name, row.version)
  const setup = row.room?.setup
  const start = row.room?.start
  return <li>
    <button type="button" className="room-list-row" onClick={onOpen}>
      <span className="room-list-identity">
        <span className="room-list-thumb">{thumb && <img src={thumb.image} alt="" />}</span>
        <span><strong>{row.title}</strong><span className="caption">{start && (start.tried ? `시작 방(${start.tried}판 해 보기 장면) · ` : '시작 방 · ')}{setup ? `${viewName(setup.view)} · ${setup.size.join('×')}칸` : '시점·크기 미기록'}</span></span>
      </span>
      <span>{row.stage}</span>
      <span><span className="room-list-chip" data-state={row.state}>{row.state}</span><span className="caption">{row.note}</span></span>
      <span className="caption">{row.draft ? '방 열기' : labelForRoom(row.room)}</span>
    </button>
  </li>
}

function requireOk(result: MakerActionResult): void {
  if (!result.ok) throw new Error(result.problems.map(({ message }) => message).join(' '))
}

type QuickRoomDraft = {
  title: string
  typedWidth: string | null
  typedHeight: string | null
  description: string
  picked: Pick<MapSettings, 'wallSets' | 'props'> & { tilesets: string[] | null }
  created?: string
}

export function useQuickRoomDrafts() {
  return useSessionSlot('quick-room-drafts', () => new Map<string, QuickRoomDraft>())
}

function RoomQuickCreate({ gameId, overview, onOpen, onAdvanced, onPickPalette, onImport }: {
  overview: AssetOverview | null
  gameId: string; onOpen: (name: string, notice?: string) => void; onAdvanced: (seed: RoomFormSeed, draft?: string) => void
  onPickPalette?: () => void; onImport: () => void
}) {
  const [data, setData] = useState<{ defaults: NewAssetDefaults; assets: MapAssets } | null>(null)
  const drafts = useQuickRoomDrafts()
  const [draft, setDraft] = useState<QuickRoomDraft>(() => drafts.get(gameId) ?? {
    title: '', typedWidth: null, typedHeight: null, description: '', picked: { tilesets: null, wallSets: [], props: [] },
  })
  const { title, typedWidth, typedHeight, description, picked, created } = draft
  function update(fields: Partial<QuickRoomDraft>): void {
    const next = { ...(drafts.get(gameId) ?? draft), ...fields }
    drafts.set(gameId, next)
    setDraft(next)
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blockedId = useId()
  useEffect(() => {
    let alive = true
    let read = 0
    const load = (): void => {
      const request = ++read
      void Promise.all([window.wb.makerDefaults(gameId), window.wb.makerMapAssets(gameId)]).then(([defaults, assets]) => {
        if (alive && request === read) setData({ defaults, assets })
      }, (reason: unknown) => {
        if (alive && request === read) { setData(null); setError(errorText(reason)) }
      })
    }
    load()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && (event.scope === 'settings' || event.scope === 'assets')) load()
    })
    return () => { alive = false; off() }
  }, [gameId])
  const defaults = data?.defaults
  const width = typedWidth ?? String(defaults?.roomSize?.[0] ?? 32)
  const height = typedHeight ?? String(defaults?.roomSize?.[1] ?? 24)
  const setup: MapSettings | null = defaults ? {
    view: defaults.view, tileSize: defaults.tileSize, size: [Number(width), Number(height)], description: description.trim(),
    tilesets: [], props: [],
  } : null
  const choices = data && setup ? mapAssetChoices(data.assets, setup) : null
  const used: Pick<MapSettings, 'tilesets' | 'wallSets' | 'props'> = {
    ...picked, tilesets: picked.tilesets ?? (choices?.tilesets.length === 1 ? [choices.tilesets[0].name] : [])
  }
  const sameName = overview ? roomNameSuggestion(title, overview, created) : null
  const nameProblem = !title.trim() ? '이름 필요' : sameName ? '같은 방 이름' : null
  const descriptionMissing = description.trim() === ''
  const widthInvalid = !isRoomSize([Number(width), 8])
  const heightInvalid = !isRoomSize([8, Number(height)])
  const sizeProblem = setup && mapSizeProblem(setup)
  const paletteMissing = defaults !== undefined && (!defaults.palette || defaults.palette.colors.length < 2)
  const blocked = !setup || nameProblem !== null || descriptionMissing || widthInvalid || heightInvalid || sizeProblem !== null || paletteMissing
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (busy || blocked || !setup || !choices || !defaults?.palette) return
    setBusy(true)
    setError(null)
    try {
      const initial = assetId(title)
      const previous = created ? await window.wb.makerGet(gameId, created) : null
      const reusable = previous && !previous.job.sent && !previous.job.started ? previous.char : undefined
      if (created && !reusable) update({ created: undefined })
      const ids = await window.wb.makerDefaults(gameId)
      const taken = new Set([...(ids.assetIds?.drafts ?? []), ...(ids.assetIds?.registered.map((asset) => asset.name) ?? [])].map((name) => name.toLowerCase()))
      const name = reusable ?? (taken.has(initial.toLowerCase()) ? suggestId(initial, taken) : initial)
      const selected = (key: typeof MAP_ASSET_FIELDS[number]['key']): string[] => choices[key]
        .filter((asset) => used[key]?.includes(asset.name)).map((asset) => asset.name)
      const map = { ...setup, tilesets: selected('tilesets'), wallSets: selected('wallSets'), props: selected('props') }
      if (reusable) requireOk(await window.wb.makerSaveSetup(gameId, name, { kind: 'map', map }))
      else {
        requireOk(await window.wb.makerCreate(gameId, name, { kind: 'map', map }))
        update({ created: name })
      }
      requireOk(await window.wb.makerRename(gameId, name, title.trim()))
      const { file, colors } = defaults.palette
      requireOk(await window.wb.makerSaveCriteria(gameId, name, { description: map.description, palette: { file, colors }, artStyle: defaults.artStyle }))
      const sent = await window.wb.makerSend(gameId, name)
      requireOk(sent)
      drafts.delete(gameId)
      onOpen(name, sent.ok && sent.autoRun?.state === 'failed' ? `요청 저장됨 · 실행 실패 · ${sent.autoRun.message}` : undefined)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  return <form className="room-list-panel" onSubmit={(event) => void submit(event)}>
    <h2>새 방 만들기</h2>
    <label>방 이름<input className="input" value={title} maxLength={80} aria-invalid={nameProblem !== null}
      aria-describedby={`${blockedId}-name`} onChange={(event) => update({ title: event.target.value })} /></label>
    <p id={`${blockedId}-name`} className="caption" style={{ minHeight: '1lh', margin: 0 }}>{nameProblem}{sameName && <> · 「{sameName}」 <Button variant="text" disabled={busy} onClick={() => update({ title: sameName })}>이 이름 쓰기</Button></>}</p>
    <fieldset><legend>크기{setup && ` · ${viewName(setup.view)}`}</legend><div className="room-list-size">
      <label>가로<input className="input" type="number" min={8} max={128} value={width} aria-invalid={widthInvalid}
        aria-describedby={`${blockedId}-size`} onChange={(event) => update({ typedWidth: event.target.value })} /></label>
      <label>세로<input className="input" type="number" min={8} max={128} value={height} aria-invalid={heightInvalid}
        aria-describedby={`${blockedId}-size`} onChange={(event) => update({ typedHeight: event.target.value })} /></label>
    </div><p id={`${blockedId}-size`} className="caption" style={{ minHeight: '1lh', margin: 0 }}>{widthInvalid || heightInvalid ? '8–128칸 필요' : sizeProblem}</p></fieldset>
    <label>어떤 방인가요?<textarea className="input" rows={3} maxLength={2000} value={description} aria-invalid={descriptionMissing}
      aria-describedby={`${blockedId}-description`} onChange={(event) => update({ description: event.target.value })} /></label>
    <p id={`${blockedId}-description`} className="caption" style={{ minHeight: '1lh', margin: 0 }}>{descriptionMissing && '설명 필요'}</p>
    {choices && setup && <div className="room-list-materials">
      {choices.tilesets.length === 0 && <p className="caption">{viewName(setup.view)} {setup.tileSize}px 0개 · 없으면 색 블록 바닥</p>}
      <Button variant="text" onClick={() => {
        if (picked.tilesets === null && used.tilesets.length) update({ picked: used })
        onImport()
      }}>aixel에서 가져오기</Button>
    </div>}
    {choices && MAP_ASSET_FIELDS.some(({ key }) => choices[key].length > 0) && <details>
      <summary>쓸 재료 · {MAP_ASSET_FIELDS.reduce((count, { key }) => count + choices[key].length, 0)}개</summary>
      {choices && MAP_ASSET_FIELDS.map(({ key, label }) => choices[key].length > 0 && <div key={key} className="room-list-materials">
        {choices[key].map((asset) => {
          const added = used[key]?.includes(asset.name) ?? false
          const installed = 'installed' in asset && asset.installed
          return <button key={asset.name} type="button" className="room-list-choice" aria-pressed={added} onClick={() => {
            const names = used[key] ?? []
            update({ picked: { ...picked, [key]: added ? names.filter((name) => name !== asset.name) : [...names, asset.name] } })
          }}>{key === 'props' ? '소품' : label} · {asset.displayName} · <span>{added ? '씀' : installed ? '설치됨 · 이 방에서 사용 안 함' : '안 씀'}</span></button>
        })}
      </div>)}
    </details>}
    {error && <p role="alert" className="room-list-problem">{error}</p>}
    {!setup && !error && <p role="status" className="caption">게임 설정 읽는 중</p>}
    <div className="room-list-actions">
      <Button type="submit" variant="primary" disabled={busy || blocked}>{busy ? '요청 저장 중…' : '방 콘셉트 요청하기'}</Button>
      {paletteMissing && <div>
        <p id={`${blockedId}-palette`} className="caption">팔레트 없음</p>
        {onPickPalette && <Button disabled={busy} onClick={onPickPalette}>팔레트 고르기</Button>}
      </div>}
      <Button variant="text" disabled={busy} aria-describedby={paletteMissing ? `${blockedId}-palette` : undefined} onClick={() => onAdvanced({ title, description, setup: { size: [Number(width), Number(height)], ...used } }, created)}>자세히 정하기</Button>
    </div>
  </form>
}

/** 방 목록's "?" (W66 A4-6): where a new room starts and where one being made goes on. */
const ROOM_LIST_HELP: ScreenHelp = { topic: 'room', items: [
  '「자세히 정하기」에서 팔레트와 방 배치 낙서를 정할 수 있습니다.',
  '게임에 넣은 방은 누르면 방 편집기가 열립니다. 고친 뒤 판으로 저장하고 다시 게임에 넣습니다.'
] }

export function RoomList({ gameId, onOpen, onAdvanced, onPickPalette, onImport, onBack, onCreate }: {
  onCreate: () => void; onBack?: () => void
  gameId: string; onOpen: (row: Pick<RoomRow, 'name' | 'registered' | 'draft'>, notice?: string) => void; onAdvanced: (seed: RoomFormSeed, draft?: string) => void; onPickPalette?: () => void; onImport: () => void
}) {
  const { overview, error } = useAssetOverview(gameId)
  useScreenHelp(ROOM_LIST_HELP)
  const filtersByGame = useSessionSlot('room-list-filters', () => new Map<string, Filter | null>())
  const [filter, selectFilter] = useState(filtersByGame.get(gameId) ?? null)
  function setFilter(next: Filter | null): void {
    filtersByGame.set(gameId, next)
    selectFilter(next)
  }
  if (onBack) return <div className="room-list">
    <ScreenHeader title="새 방" back={{ label: '방 목록', onClick: onBack }} />
    <div className="room-list-new">
      {error && <p role="alert">{error}</p>}
      <RoomQuickCreate gameId={gameId} overview={overview} onOpen={(name, notice) => onOpen({ name, registered: false }, notice)} onAdvanced={onAdvanced} onPickPalette={onPickPalette} onImport={onImport} />
    </div>
  </div>
  const rooms = overview ? roomsOf(overview) : []
  const visible = filter ? rooms.filter((room) => room.state === filter) : rooms
  const imported = overview ? [...overview.registered, ...overview.makes.filter((row) => row.inGame)] : []
  return <div className="room-list">
    <ScreenHeader title="방 목록" />
    <div className="room-list-body">
      <section aria-label="이 게임의 방" className="room-list-rooms">
        <div className="ah-filters" role="group" aria-label="상태로 걸러 보기">
          <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>전체 {rooms.length}<span aria-hidden="true" style={{ visibility: filter === null ? undefined : 'hidden' }}> · 고름</span></button>
          {filters.map((state) => <button type="button" key={state} aria-pressed={filter === state} onClick={() => setFilter(state)}>{state} {rooms.filter((room) => room.state === state).length}<span aria-hidden="true" style={{ visibility: filter === state ? undefined : 'hidden' }}> · 고름</span></button>)}
        </div>
        {error && <p role="alert">{error}</p>}
        {!overview && !error && <p role="status"><Spinner /> 불러오는 중…</p>}
        {overview && <><div className="room-list-columns" aria-hidden="true"><span>방</span><span>작업</span><span>상태</span><span>Godot에서 확인한 판</span></div>
          <ul className="room-list-entries">{visible.map((row) => <RoomEntry key={row.name} gameId={gameId} row={row} onOpen={() => onOpen(row)} />)}</ul>
          {visible.length === 0 && <p className="caption">{filter ? '해당 상태의 방 없음' : '방 없음'}</p>}</>}
      </section>
      <aside className="room-list-aside">
        <Button variant="primary" onClick={onCreate}>새 방 만들기</Button>
        {overview && <section className="room-list-panel">
          <h2>이 게임에 가져온 것</h2>
          <dl>{([{ kind: 'map', label: '방' }, { kind: 'tileset', label: '타일셋' }, { kind: 'material', label: '재질' }, { kind: 'wall', label: '벽 세트' }, { kind: 'prop', label: '소품' }] as const).map(({ kind, label }) =>
            <div key={kind}><dt>{label}</dt><dd>{imported.filter((asset) => asset.kind === kind).length}개</dd></div>)}</dl>
        </section>}
      </aside>
    </div>
  </div>
}
