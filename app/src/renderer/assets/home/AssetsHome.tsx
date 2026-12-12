import { GameCodeHandoff } from '../GameCodeHandoff'
import { useEffect, useMemo, useState } from 'react'
import { aixelSendNumber } from '../../../shared/aixelImport'
import { ASSET_KINDS, type ReadyAssetKind } from '../../../shared/maker/kinds'
import { MAKE_OVERVIEW_STATES, type AssetOverview, type MakeOverviewRow, type RegisteredOverviewRow } from '../../../shared/overview'
import type { SpriteSheet } from '../../../shared/types'
import type { SoundEntry } from '../../../shared/sounds'
import { errorText } from '../../input'
import { Button, HelpSlot, ScreenHeader, Spinner, useScreenHelp, type ScreenHelp } from '../../ui'
import { AixelImportButton, AixelPaletteNotice, AixelRecoveryNotice, useAixelNotices } from '../aixel/entry'
import { MigrationScreen } from '../aixel/MigrationScreen'
import { FrameCanvas, fitScale, useSheetBitmap } from '../sprite'
import './home.css'

const SECTIONS = ['내 차례', '작업 중', '실행 기다림', '문제 있음', '작성 중', 'aixel로 옮김'] as const
/** Kind filters of Assets.dc.html: 재질 and 타일셋 share one. */
const FILTERS: readonly { id: string; label: string; kinds: readonly ReadyAssetKind[] }[] = [
  { id: 'character', label: '캐릭터', kinds: ['character'] },
  { id: 'item', label: '아이템', kinds: ['item'] },
  { id: 'prop', label: '소품', kinds: ['prop'] },
  { id: 'surface', label: '재질·타일셋', kinds: ['material', 'tileset'] },
  { id: 'wall', label: '벽 세트', kinds: ['wall'] },
  { id: 'map', label: '방', kinds: ['map'] }
]
const HELP: ScreenHelp = { items: ['같은 에셋은 한 번만 보입니다.'], topic: 'make' }
const HELP_WITH_MIGRATION: ScreenHelp = {
  ...HELP, items: [...HELP.items, '방 외에 아직 옮기지 않은 제작 작업은 「더 보기」 → 「aixel 일괄 이전」에 있습니다.']
}
/**
 * 3-12: 「aixel 일괄 이전」 shows only when something is left to move: a made asset not yet moved, or a registered one
 * aixel does not manage (the survey reads every registered folder, made here or by hand). Rooms stay in game-workbench.
 */
export function hasMigrationWork(makes: readonly Pick<MakeOverviewRow, 'state' | 'kind'>[], registered: readonly Pick<RegisteredOverviewRow, 'aixelManaged' | 'kind'>[]): boolean {
  return makes.some((row) => row.state !== 'moved' && row.kind !== 'map') || registered.some((row) => !row.aixelManaged && row.kind !== 'map')
}
const kindLabel = (kind: ReadyAssetKind | null): string => ASSET_KINDS.find((k) => k.id === kind)?.label ?? '종류 모름'

/** The list's search, kind chip and last opened card, kept by the 에셋 menu: going back finds them as they were. */
export interface ListMemory { query: string; filter: string; card: string | null }

/** The overview, read again when made assets, registered assets or agent runs change (not on every activity line). */
export function useAssetOverview(gameId: string): { overview: AssetOverview | null; error: string | null } {
  const [overview, setOverview] = useState<AssetOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let timer: number | undefined
    let loading = false
    let again = false
    const fetch = (): void => {
      if (loading) { again = true; return }
      loading = true
      window.wb.assetOverview(gameId).then((next) => { if (alive) { setOverview(next); setError(null) } }, (e: unknown) => { if (alive) setError(errorText(e)) }).finally(() => {
        loading = false
        if (again && alive) { again = false; load() }
      })
    }
    const load = (): void => { window.clearTimeout(timer); timer = window.setTimeout(fetch, 150) }
    load()
    const states = new Map<string, string>()
    const offs = [
      window.wb.onChanged((e) => { if ((e.gameId === gameId || e.gameId === null) && ['maker', 'assets', 'settings', 'games'].includes(e.scope)) load() }),
      window.wb.onAgentRun((run) => {
        if (run.target.gameId !== gameId || states.get(run.key) === run.state) return
        states.set(run.key, run.state)
        load()
      })
    ]
    window.addEventListener('focus', load)
    return () => {
      alive = false
      window.clearTimeout(timer)
      window.removeEventListener('focus', load)
      offs.forEach((off) => off())
    }
  }, [gameId])
  return { overview, error }
}

/**
 * 에셋 (Assets.dc.html): every asset as one card, made ones by 할 일's state (내 차례 · 작업 중 · 실행 기다림 · 문제 있음 · 작성 중) and the
 * ones already in the game. A made asset opens as one page; a registered one opens its player.
 */
export function AssetsHome({ gameId, onMake, onDraft, onRegistered, onSound, onOpenSettings, memory, onAixelImport }: {
  gameId: string; onMake: (char: string) => void; onDraft: (char: string) => void
  onRegistered: (name: string) => void; onSound?: (id: string, godotImportRequired?: boolean) => void; onOpenSettings: (tab?: 'assetFolder') => void; memory?: ListMemory
  onAixelImport?: (focus: string | null) => void
}) {
  const { overview, error } = useAssetOverview(gameId)
  const toMove = hasMigrationWork(overview?.makes ?? [], overview?.registered ?? [])
  useScreenHelp(toMove ? HELP_WITH_MIGRATION : HELP)
  const [own] = useState<ListMemory>({ query: '', filter: 'all', card: null })
  const saved = memory ?? own
  const [query, setQueryState] = useState(saved.query)
  const [filter, setFilterState] = useState(saved.filter)
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)
  const setQuery = (value: string): void => { saved.query = value; setQueryState(value) }
  const setFilter = (value: string): void => { saved.filter = value; setFilterState(value) }
  const unknown = filter === 'unknown'
  const kinds = FILTERS.find((f) => f.id === filter)?.kinds ?? null
  const search = query.trim().toLocaleLowerCase()
  const matches = (kind: ReadyAssetKind | null, ...names: string[]): boolean =>
    filter !== 'sound' && (unknown ? kind === null : kinds === null || (kind !== null && kinds.includes(kind))) && names.join(' ').toLocaleLowerCase().includes(search)
  // Back from a card: the focus returns to it.
  useEffect(() => {
    if (overview === null || saved.card === null) return
    document.querySelector<HTMLElement>(`.assets-home [data-card="${CSS.escape(saved.card)}"]`)?.focus()
  }, [overview === null])
  const open = (card: string, go: () => void): void => { saved.card = card; go() }
  const makes = useMemo(() => overview?.makes ?? [], [overview])
  const registered = useMemo(() => overview?.registered ?? [], [overview])
  const sounds = overview?.sounds ?? []
  const visibleSounds = sounds.filter((row) => (filter === 'all' || filter === 'sound') && `${row.sound?.name ?? ''} ${row.id}`.toLocaleLowerCase().includes(search))
  const all: { kind: ReadyAssetKind | null }[] = [...makes, ...registered]
  const visibleMakes = makes.filter((row) => matches(row.kind, row.title, row.char))
  const visibleRegistered = registered.filter((row) => matches(row.kind, row.title, row.name))
  const count = (ids: readonly ReadyAssetKind[] | null): number => all.filter((row) => ids === null || (row.kind !== null && ids.includes(row.kind))).length + (ids === null ? sounds.length : 0)
  const unknownCount = all.filter((row) => row.kind === null).length
  const importSound = async (): Promise<void> => {
    setImporting(true)
    try {
      const result = await window.wb.importSound(gameId)
      if (result.ok) open(`sound:${result.id}`, () => onSound?.(result.id, result.godotImportRequired))
      else if (!result.canceled) setNotice(result.message)
    } catch (error) { setNotice(errorText(error)) } finally { setImporting(false) }
  }

  // After the list's own hooks: tests that seed hook slots by order keep their places.
  const { notices: aixel, dismissRecovery } = useAixelNotices(gameId)
  const [migration, setMigration] = useState(false)
  if (migration) return <MigrationScreen key={gameId} gameId={gameId} onBack={() => setMigration(false)} />
  const aixelNew = new Map(aixel?.newVersions.map((entry) => [entry.asset, entry.latestVersion]))
  if (overview === null) return <main className="assets-home placeholder" role="status">{error ?? <><Spinner />에셋을 불러오는 중…</>}</main>

  return <main className="assets-home" aria-label="에셋 목록">
    <ScreenHeader title="에셋" meta={`${count(null)}개`}
      more={toMove ? [{ label: 'aixel 일괄 이전', onSelect: () => setMigration(true) }] : undefined}
      actions={<><GameCodeHandoff key={gameId} gameId={gameId} /><Button disabled={importing} onClick={() => void importSound()}>소리 가져오기</Button></>}
      primary={onAixelImport && <AixelImportButton notices={aixel} onOpen={() => onAixelImport(null)} primary />} />
    <div className="workspace"><div className="ah-body">
    <div className="ah-controls">
      <label className="ah-search">이름 검색<input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <div role="group" aria-label="종류" className="ah-filters">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>전체 {count(null)}</button>
        {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} {count(f.kinds)}</button>)}
        <button type="button" aria-pressed={filter === 'sound'} onClick={() => setFilter('sound')}>소리 {sounds.length}</button>
        {unknownCount > 0 && <button type="button" aria-pressed={unknown} title="spec.json을 읽을 수 없어 종류를 모르는 에셋" onClick={() => setFilter('unknown')}>종류 모름 {unknownCount}</button>}
      </div>
    </div>
    {error && <p role="alert" className="caption">{error}</p>}
    {notice && <p role="alert" className="caption">{notice}</p>}
    {overview.characterDir !== null && !overview.dirExists && <div className="ah-notice" role="status"><p>설정한 에셋 폴더를 찾을 수 없습니다. 폴더 위치를 확인하세요.</p><Button onClick={() => onOpenSettings('assetFolder')}>에셋 폴더 설정</Button></div>}
    <AixelRecoveryNotice recovered={aixel?.recovered} rolledBack={aixel?.rolledBack} onDismiss={dismissRecovery} />
    <AixelPaletteNotice gameId={gameId} notice={aixel?.palette} onDone={setNotice} />
    <div className="ah-scroll">
      {SECTIONS.map((section) => {
        const rows = visibleMakes.filter((row) => MAKE_OVERVIEW_STATES.find((s) => s.id === row.state)?.section === section)
        if (rows.length === 0) return null
        return <section key={section} aria-label={section} className="ah-section">
          <h2 className="ah-section-head">{section} <span>{rows.length}</span></h2>
          <div className="ah-cards">{rows.map((row) => <MakeCard key={row.char} gameId={gameId} row={row} onOpen={() => open(`make:${row.char}`, () => row.state === 'draft' && row.kind === 'map' ? onDraft(row.char) : onMake(row.char))} />)}</div>
        </section>
      })}
      {visibleRegistered.length + visibleSounds.length > 0 && <section aria-label="게임에 들어간 것" className="ah-section">
        <h2 className="ah-section-head">게임에 들어간 것 <span>{visibleRegistered.length + visibleSounds.length}</span></h2>
        <div className="ah-cards">{visibleRegistered.map((row) => <RegisteredCard key={row.name} gameId={gameId} row={row} aixel={aixelNew.get(row.name)} onOpen={() => open(`registered:${row.name}`, () => onRegistered(row.name))} />)}
          {visibleSounds.map((row) => <SoundCard key={row.id} row={row} onOpen={() => open(`sound:${row.id}`, () => onSound?.(row.id))} />)}</div>
      </section>}
      {visibleMakes.length + visibleRegistered.length + visibleSounds.length === 0 && <div className="ah-empty">
        <p>{count(null) === 0 ? '아직 에셋이 없습니다.' : '조건에 맞는 에셋이 없습니다.'}</p>
        {count(null) > 0 && <Button variant="text" onClick={() => { setQuery(''); setFilter('all') }}>필터 초기화</Button>}
      </div>}
      {overview.migrationWarnings?.map(({ id, reason }) => <p key={id} role="status" className="caption">{reason} ({id})</p>)}
    </div>
    </div><HelpSlot /></div>
  </main>
}

function SoundCard({ row, onOpen }: { row: SoundEntry; onOpen: () => void }) {
  return <button type="button" className="ah-card" data-state="registered" data-card={`sound:${row.id}`} onClick={onOpen}>
    <span className="ah-thumb" aria-hidden="true"><span className="ah-placeholder">소리</span></span>
    <span className="ah-name">{row.sound?.name ?? row.id}</span>
    <span className="ah-meta caption">소리{row.sound ? ` · ${row.sound.file.endsWith('.ogg') ? 'OGG' : 'WAV'}` : ''}{row.sound?.loop ? ' · 반복 재생' : ''}</span>
    {row.problem && <span className="ah-task caption">{row.problem}</span>}
  </button>
}

/** A card picture read on its own (64 px), so the list itself reads no images. */
export function useThumb(gameId: string, source: 'make' | 'registered', name: string, version: string): SpriteSheet | null {
  const [thumb, setThumb] = useState<SpriteSheet | null>(null)
  useEffect(() => {
    let alive = true
    window.wb.assetThumb(gameId, source, name).then((next) => { if (alive) setThumb(next) }, () => undefined)
    return () => { alive = false }
  }, [gameId, source, name, version])
  return thumb
}

function Thumb({ sheet, label }: { sheet: SpriteSheet | null; label: string }) {
  const bitmap = useSheetBitmap(sheet?.image ?? null)
  return <span className="ah-thumb" aria-hidden="true">{sheet ? <FrameCanvas bitmap={bitmap} sheet={sheet} frame={0} scale={fitScale(sheet, 116)} /> : <span className="ah-placeholder">{label.slice(0, 1)}</span>}</span>
}

function MakeCard({ gameId, row, onOpen }: { gameId: string; row: MakeOverviewRow; onOpen: () => void }) {
  const thumb = useThumb(gameId, 'make', row.char, row.updatedAt)
  const state = MAKE_OVERVIEW_STATES.find((s) => s.id === row.state)!
  const kind = kindLabel(row.kind)
  return <button type="button" className="ah-card" data-state={row.state} data-card={`make:${row.char}`} title={`${row.title} · ${row.task}`} onClick={onOpen}>
    <Thumb sheet={thumb} label={kind} />
    <span className="ah-name">{row.title}</span>
    <span className="ah-meta"><span className="caption">{row.stage ? `${kind} · ${row.stage}` : kind}</span>
      <b className="ah-state">{row.state === 'running' && <Spinner />}{state.label}</b></span>
    <span className="ah-task caption">{row.task}</span>
    {row.inGame && !row.registeredRoom && <span className="ah-task caption">게임에 같은 이름의 에셋이 있습니다</span>}
  </button>
}

function RegisteredCard({ gameId, row, aixel, onOpen }: { gameId: string; row: RegisteredOverviewRow; aixel?: number; onOpen: () => void }) {
  const thumb = useThumb(gameId, 'registered', row.name, '')
  const kind = kindLabel(row.kind)
  return <button type="button" className="ah-card" data-state="registered" data-card={`registered:${row.name}`} title={`${row.title} · ${kind} · ${row.detail}`} onClick={onOpen}>
    <Thumb sheet={thumb} label={kind} />
    <span className="ah-name">{row.title}</span>
    <span className="ah-meta"><span className="caption">{kind} · {row.detail}</span>{row.reviews > 0 && <b className="ah-state">새 동작 확인 {row.reviews}</b>}
      {aixel !== undefined && <b className="ah-state">aixel {aixelSendNumber(aixel)}</b>}
      {row.working > 0 && <b className="ah-state"><Spinner />새 동작 만드는 중{row.working > 1 ? ` ${row.working}` : ''}</b>}</span>
    {row.rigLabel && <span className="ah-task caption">{row.rigLabel}</span>}
    {row.aixelManaged && <span className="ah-task caption">aixel에서 관리</span>}
    {row.kind === 'map' && row.made && <span className="ah-task caption">작업 파일 있음</span>}
  </button>
}
