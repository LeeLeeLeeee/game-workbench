import { useState, type ReactNode } from 'react'
import type { BadgeView, CharacterRow, EffectEntry, MakeListRow, MakeListState, PlayAssetList, SkillEntry, SpriteSheet } from '../../shared/types'
import { STYLE_LABEL } from '../../shared/playAssets'
import { EffectThumb } from './play/EffectThumb'
import { ASSET_KINDS, type ReadyAssetKind } from '../../shared/maker/kinds'
import { Badge, Button, Icon } from '../ui'
import { FrameCanvas, fitScale, useSheetBitmap } from './sprite'
import './asset-library.css'

const STATES: readonly { id: MakeListState; label: string }[] = [
  { id: 'review', label: '내 확인 차례' },
  { id: 'active', label: '제작 중' },
  { id: 'draft', label: '작성 중' },
  { id: 'attention', label: '수정·오류' },
  { id: 'ready', label: '완성·등록' }
]

interface Props {
  gameName: string
  characters: CharacterRow[]
  makes: MakeListRow[]
  selected: string | null
  maker: { char: string | null } | null
  onCharacter: (name: string) => void
  onMake: (char: string) => void
  onNew: () => void
  notice: string | null
  onOpenSettings: () => void
  /** Effect and skill assets (assets/effects, assets/skills); separate from the image-making kinds. */
  plays: PlayAssetList | null
  currentPlay: string | null
  onEffect: (id: string) => void
  onSkill: (id: string) => void
}

export function AssetLibrary({ gameName, characters, makes, selected, maker, onCharacter, onMake, onNew, notice, onOpenSettings, plays, currentPlay, onEffect, onSkill }: Props) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [state, setState] = useState('all')
  const [view, setView] = useState<'cards' | 'list'>('cards')
  const search = query.trim().toLocaleLowerCase()
  const matches = (name: string, assetKind: ReadyAssetKind, assetState: MakeListState): boolean =>
    name.toLocaleLowerCase().includes(search) && (kind === 'all' || kind === assetKind) && (state === 'all' || state === assetState)
  const visibleCharacters = characters.filter((row) => matches(`${row.name} ${row.displayName ?? ''}`, row.kind, 'ready'))
  const priority: Record<MakeListState, number> = { review: 0, attention: 1, active: 2, draft: 3, ready: 4 }
  const visibleMakes = makes.filter((row) => matches(`${row.displayName ?? ''} ${row.char}`, row.kind, row.state)).sort((a, b) => priority[a.state] - priority[b.state])
  const playState = (entry: EffectEntry | SkillEntry): MakeListState => entry.problem || ('missing' in entry && entry.missing.length) ? 'attention' : 'ready'
  const playMatch = (entryKind: 'effect' | 'skill', name: string, entry: EffectEntry | SkillEntry): boolean =>
    name.toLocaleLowerCase().includes(search) && (kind === 'all' || kind === entryKind) && (state === 'all' || state === playState(entry))
  const visibleEffects = (plays?.effects ?? []).filter((entry) => playMatch('effect', `${entry.id} ${entry.effect?.name ?? ''}`, entry))
  const visibleSkills = (plays?.skills ?? []).filter((entry) => playMatch('skill', `${entry.id} ${entry.skill?.name ?? ''}`, entry))
  const playCount = (plays?.effects.length ?? 0) + (plays?.skills.length ?? 0)
  const count = visibleCharacters.length + visibleMakes.length + visibleEffects.length + visibleSkills.length
  const total = characters.length + makes.length + playCount
  const filtered = search !== '' || kind !== 'all' || state !== 'all'
  const clear = (): void => { setQuery(''); setKind('all'); setState('all') }

  return (
    <main aria-label="캐릭터 목록" className="asset-library">
      <aside className="al-sidebar" aria-label="작업별 에셋">
        <div className="eyebrow">라이브러리</div>
        <button type="button" className="side-row" aria-current={state === 'all' ? 'true' : undefined} onClick={() => setState('all')}>전체 에셋 <span>{total}</span></button>
        {STATES.map((item) => <button key={item.id} type="button" className="side-row" aria-current={state === item.id ? 'true' : undefined} onClick={() => setState(item.id)}>
          {item.label}<span>{item.id === 'ready' ? characters.length + makes.filter((row) => row.state === 'ready').length + [...(plays?.effects ?? []), ...(plays?.skills ?? [])].filter((entry) => playState(entry) === 'ready').length
            : makes.filter((row) => row.state === item.id).length + (item.id === 'attention' ? [...(plays?.effects ?? []), ...(plays?.skills ?? [])].filter((entry) => playState(entry) === 'attention').length : 0)}</span>
        </button>)}
        <div className="al-sidebar-note caption">그림을 고르면 작업 공간이 열립니다.<br />제작 중인 에셋은 이어서 작업할 수 있습니다.</div>
      </aside>
      <section className="al-main">
      <header className="al-page-head"><div><div className="eyebrow">{gameName}</div><h1 className="h-page">에셋 라이브러리</h1><p className="caption">만들고, 움직이고, 게임에서 확인하기</p></div>
        <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={onNew}>새 에셋</Button>
      </header>
      <div className="al-controls">
        <input className="input al-search" type="search" aria-label="에셋 검색" placeholder="이름 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="al-filters">
          <select className="input" aria-label="에셋 종류" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="all">모든 종류</option>
            <optgroup label="그림 에셋">{ASSET_KINDS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>
            <optgroup label="움직임 연출"><option value="effect">이펙트</option><option value="skill">스킬</option></optgroup>
          </select>
          <select className="input" aria-label="에셋 상태" value={state} onChange={(event) => setState(event.target.value)}>
            <option value="all">모든 상태</option>
            {STATES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>
        <div className="al-toolbar">
          <span className="caption" role="status">{filtered ? `${count} / ${total}개` : `${total}개`}</span>
          <div className="al-view" role="group" aria-label="에셋 표시 방식">
            <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>카드</button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>목록</button>
          </div>
        </div>
      </div>
      {notice && <div className="al-notice" role="status"><p>{notice}</p><Button onClick={onOpenSettings}>에셋 경로 설정</Button></div>}
      <div className={`al-scroll al-${view}`}>
        {visibleMakes.length > 0 && <>
          <h3 className="al-group">제작 에셋 <span>{visibleMakes.length}</span></h3>
          <div className="al-items">
            {visibleMakes.map((row) => <AssetCard key={row.char} name={row.displayName ?? row.char} kind={row.kind} kindLabel={row.templateLabel} subtitle={row.sub} badge={row.badge} thumb={row.thumb} current={maker?.char === row.char} onSelect={() => onMake(row.char)} />)}
          </div>
        </>}
        {visibleCharacters.length > 0 && <>
          <h3 className="al-group">등록 에셋 <span>{visibleCharacters.length}</span></h3>
          <div className="al-items">
            {visibleCharacters.map((row) => <AssetCard key={row.name} name={row.displayName ?? row.name} kind={row.kind} subtitle="등록된 에셋" badge={row.badge} thumb={row.thumb} current={maker === null && selected === row.name} onSelect={() => onCharacter(row.name)} />)}
          </div>
        </>}
        {visibleSkills.length > 0 && <>
          <h3 className="al-group">스킬 <span>{visibleSkills.length}</span></h3>
          <div className="al-items">
            {visibleSkills.map((entry) => {
              const row = characters.find((item) => item.name === entry.skill?.character)
              const badge: BadgeView = entry.problem ? { text: '읽기 오류', tier: 'attention' } : entry.missing.length ? { text: '없는 이펙트', tier: 'attention' } : { text: '스킬', tier: 'done' }
              return <PlayCard key={entry.id} name={entry.skill?.name ?? entry.id} kindLabel="스킬" badge={badge} current={currentPlay === `skill:${entry.id}`} onSelect={() => onSkill(entry.id)}
                subtitle={entry.skill ? `${row?.displayName ?? entry.skill.character} ${entry.skill.motion} · 이펙트 ${entry.skill.effects.length}개` : entry.problem ?? ''}
                thumb={row?.thumb ? <CharacterThumb sheet={row.thumb} /> : <span className="al-placeholder">스</span>} />
            })}
          </div>
        </>}
        {visibleEffects.length > 0 && <>
          <h3 className="al-group">이펙트 <span>{visibleEffects.length}</span></h3>
          <div className="al-items">
            {visibleEffects.map((entry) => <PlayCard key={entry.id} name={entry.effect?.name ?? entry.id} kindLabel={entry.effect ? STYLE_LABEL[entry.effect.style] : '이펙트'}
              badge={entry.problem ? { text: entry.effect ? '확인 필요' : '읽기 오류', tier: 'attention' } : { text: entry.usedBy.length ? `스킬 ${entry.usedBy.length}개 사용` : '이펙트', tier: 'done' }}
              subtitle={entry.problem ?? (entry.effect?.description || entry.id)} current={currentPlay === `effect:${entry.id}`} onSelect={() => onEffect(entry.id)}
              thumb={entry.effect ? <EffectThumb effect={entry.effect} sheet={entry.sheetImage} /> : <span className="al-placeholder">!</span>} />)}
          </div>
        </>}
        {count === 0 && <div className="al-empty">
          <p>{filtered ? '조건에 맞는 에셋이 없습니다.' : '아직 에셋이 없습니다.'}</p>
          {!filtered && <p className="caption">새 에셋을 만들거나, 설정에서 기존 에셋 폴더를 연결하세요.</p>}
          {filtered && <Button variant="text" onClick={clear}>필터 초기화</Button>}
        </div>}
      </div>
      </section>
    </main>
  )
}

function AssetCard({ name, kind, kindLabel, subtitle, badge, thumb, current, onSelect }: {
  name: string; kind: ReadyAssetKind; kindLabel?: string; subtitle: string; badge: BadgeView; thumb: SpriteSheet | null; current: boolean; onSelect: () => void
}) {
  const bitmap = useSheetBitmap(thumb?.image ?? null)
  const label = ASSET_KINDS.find((item) => item.id === kind)?.label ?? kind
  return (
    <button type="button" className="al-card" aria-current={current ? 'true' : undefined} title={`${name} · ${label} · ${subtitle}`} onClick={onSelect}>
      <span className="al-thumb" aria-hidden="true">{thumb ? <FrameCanvas bitmap={bitmap} sheet={thumb} frame={0} scale={fitScale(thumb, 116)} /> : <span className="al-placeholder">{label.slice(0, 1)}</span>}</span>
      <span className="al-name">{name}</span>
      <span className="al-kind">{kindLabel ?? label}</span>
      <span className="al-status"><Badge {...badge} /></span>
      <span className="al-subtitle">{subtitle}</span>
    </button>
  )
}

function PlayCard({ name, kindLabel, subtitle, badge, thumb, current, onSelect }: {
  name: string; kindLabel: string; subtitle: string; badge: BadgeView; thumb: ReactNode; current: boolean; onSelect: () => void
}) {
  return (
    <button type="button" className="al-card" aria-current={current ? 'true' : undefined} title={`${name} · ${kindLabel} · ${subtitle}`} onClick={onSelect}>
      <span className="al-thumb al-thumb-dark" aria-hidden="true">{thumb}</span>
      <span className="al-name">{name}</span>
      <span className="al-kind">{kindLabel}</span>
      <span className="al-status"><Badge {...badge} /></span>
      <span className="al-subtitle">{subtitle}</span>
    </button>
  )
}

function CharacterThumb({ sheet }: { sheet: SpriteSheet }) {
  const bitmap = useSheetBitmap(sheet.image)
  return <FrameCanvas bitmap={bitmap} sheet={sheet} frame={0} scale={fitScale(sheet, 116)} />
}
