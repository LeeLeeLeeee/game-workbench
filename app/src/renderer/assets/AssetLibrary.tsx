import { useState, type ReactNode } from 'react'
import type { BadgeView, CharacterRow, EffectEntry, MakeListState, PlayAssetList, SkillEntry, SpriteSheet } from '../../shared/types'
import { skillEffectIds, STYLE_LABEL } from '../../shared/playAssets'
import { skillEffectsSummary } from '../skills/skillRange'
import { FrameCanvas, fitScale, useSheetBitmap } from './sprite'
import { EffectThumb } from './play/EffectThumb'
import { Badge, Button, HelpSlot, Icon, ScreenHeader, useScreenHelp, type MoreItem, type ScreenHelp } from '../ui'
import './asset-library.css'

const STATES: readonly { id: MakeListState; label: string }[] = [
  // Not an agent that stopped: a file that cannot be read, or an effect or sound it uses that is missing.
  { id: 'attention', label: '문제 있음' },
  { id: 'ready', label: '문제 없음' }
]

/** Effects and paths are made in aixel and sent to the game (M33, M35c); this list shows and attaches them. */
const EFFECTS_IN_AIXEL = '이펙트와 경로는 aixel에서 만들어 보냅니다.'

/** The list's sentences, moved off the screen into "?" (ux-redesign U0). */
const HELP: ScreenHelp = {
  items: ['타격 시점과 연출을 정하고 시험합니다.', '스킬은 캐릭터 동작에 이펙트와 연출을 붙인 것입니다.', '스킬 화면이나 ‘자유 실험’에서 재생해 봅니다.',
    // The 목록 view's table sentences (Skill-List.dc.html moves them here).
    '목록 보기의 스킬 표: 준비/판정/회복, 닿는 거리, 다음 공격까지, 초당 피해는 앱이 계산합니다. 피해와 재사용 칸은 눌러 바로 고치면 저장됩니다. 줄을 누르면 스킬 화면이 열립니다.',
    '이름 옆에 ‘옛 형식’이 붙은 스킬(v1)은 여기서 고칠 수 없습니다. 스킬 화면에서 새 형식으로 옮기면(방식이 없으면 방식을 고르면) 고칠 수 있습니다.'],
  topic: 'skill'
}

interface Props {
  /** 새 스킬. Effects and paths are made in aixel. */
  onNew: () => void
  /** 자유 실험, a hit-feel trial on any registered actors without a skill file. */
  onFree?: () => void
  notice: string | null
  skillNotice?: ReactNode
  more?: readonly MoreItem[]
  onOpenAssetFolder: () => void
  /** Effect and skill assets (assets/effects, assets/skills); separate from the image-making kinds. */
  plays: PlayAssetList | null
  characters: CharacterRow[]
  onEffect: (id: string) => void
  onSkill: (id: string, focusGameName?: boolean) => void
  /**
   * S5: in the 목록 view the skill group is this table (computed and directly edited columns) instead of rows;
   * `grouped` is the 보기 줄's 캐릭터별로 묶기.
   */
  skillTable?: (skills: SkillEntry[], grouped: boolean) => ReactNode
}

function readableAssetName(name: string | undefined): string {
  const label = name?.trim() ?? ''
  return /^[a-z0-9_-]+$/i.test(label) ? '' : label
}

/** 스킬·이펙트 › 목록: the effect and skill assets with search, kind and state filters, as cards or rows. */
export function AssetLibrary({ onNew, notice, onOpenAssetFolder, plays, characters, onEffect, onSkill, onFree, skillTable, skillNotice, more }: Props) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [state, setState] = useState('all')
  const [view, setView] = useState<'cards' | 'list'>('cards')
  const [grouped, setGrouped] = useState(true)
  useScreenHelp(HELP)
  const search = query.trim().toLocaleLowerCase()
  const playState = (entry: EffectEntry | SkillEntry): MakeListState => entry.problem || ('missing' in entry && (entry.missing.length || entry.missingSounds?.length)) ? 'attention' : 'ready'
  const playMatch = (entryKind: 'effect' | 'skill', name: string, entry: EffectEntry | SkillEntry): boolean =>
    name.toLocaleLowerCase().includes(search) && (kind === 'all' || kind === entryKind) && (state === 'all' || state === playState(entry))
  const visibleEffects = (plays?.effects ?? []).filter((entry) => playMatch('effect', `${entry.id} ${entry.effect?.name ?? ''}`, entry))
  const visibleSkills = (plays?.skills ?? []).filter((entry) => playMatch('skill', `${entry.id} ${entry.skill?.name ?? ''}`, entry))
  const effects = new Map(plays?.effects.map((entry) => [entry.id, entry]))
  const characterById = new Map(characters.map((row) => [row.name, row]))
  const all = [...(plays?.effects ?? []), ...(plays?.skills ?? [])]
  const count = visibleEffects.length + visibleSkills.length
  const total = all.length
  const filtered = search !== '' || kind !== 'all' || state !== 'all'
  const clear = (): void => { setQuery(''); setKind('all'); setState('all') }

  return (
    <main aria-label="스킬·이펙트 목록" className="asset-library">
      <ScreenHeader title="스킬·이펙트" meta={plays ? `스킬 ${plays.skills.length} · 이펙트 ${plays.effects.length}` : undefined}
        actions={<>{onFree && <Button variant="text" onClick={onFree}>자유 실험</Button>}
          <span className="caption">{EFFECTS_IN_AIXEL}</span></>}
        more={more} primary={<Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={onNew}>새 스킬</Button>} />
      <div className="al-workspace">
      <aside className="al-sidebar" aria-label="작업별 에셋">
        <button type="button" className="side-row" aria-current={state === 'all' ? 'true' : undefined} onClick={() => setState('all')}>전체 <span>{total}</span></button>
        {STATES.map((item) => <button key={item.id} type="button" className="side-row" aria-current={state === item.id ? 'true' : undefined} onClick={() => setState(item.id)}>
          {item.label}<span>{all.filter((entry) => playState(entry) === item.id).length}</span>
        </button>)}
      </aside>
      <section className="al-main">
      {/* 보기 줄 (Skill-List.dc.html): search, kind, 캐릭터별로 묶기 (목록), then the count and 카드 / 목록. */}
      <div className="al-controls view-bar">
        <input className="input al-search" type="search" aria-label="에셋 검색" placeholder="이름 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="al-filters">
          <select className="input" aria-label="에셋 종류" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="all">모든 종류</option>
            <option value="effect">이펙트</option><option value="skill">스킬</option>
          </select>
        </div>
        {view === 'list' && skillTable && <label className="fx-check al-group-check"><input type="checkbox" checked={grouped} onChange={(event) => setGrouped(event.target.checked)} />캐릭터별로 묶기</label>}
        <div className="al-toolbar">
          <span className="caption" role="status">{filtered ? `${count} / ${total}개` : `${total}개`}</span>
          <div className="al-view" role="group" aria-label="에셋 표시 방식">
            <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>카드</button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>목록</button>
          </div>
        </div>
      </div>
      {notice && <div className="al-notice" role="status"><p>{notice}</p><Button onClick={onOpenAssetFolder}>게임 설정에서 에셋 폴더 정하기</Button></div>}
      {skillNotice}
      <div className={`al-scroll al-${view}`}>
        {visibleSkills.length > 0 && <>
          <h3 className="al-group">스킬 <span>{visibleSkills.length}</span></h3>
          {view === 'list' && skillTable ? skillTable(visibleSkills, grouped) : <div className="al-items">
            {visibleSkills.map((entry) => {
              // A card without a problem has no badge: its kind is already on it.
              const badge: BadgeView | null = entry.problem ? { text: '읽기 오류', tier: 'attention' } : entry.missing.length ? { text: '붙인 이펙트 파일 없음', tier: 'attention' } : entry.missingSounds?.length ? { text: '소리 파일이 없습니다', tier: 'attention' } : null
              const thumb = entry.skill && skillEffectIds(entry.skill).map((id) => effects.get(id)).find((item) => item?.effect)
              const actor = entry.skill && characterById.get(entry.skill.character)
              const sheet = actor?.thumb
              const names = entry.gameNames?.join(', ')
              const character = actor ? actor.displayName?.trim() || readableAssetName(actor.name) : '캐릭터 없음'
              const subject = [character, readableAssetName(entry.skill?.motion)].filter(Boolean).join(' ')
              const description = entry.skill?.description?.trim() || subject
              const subtitle = entry.skill
                ? [`이펙트 ${skillEffectsSummary(entry.skill, (id) => effects.get(id)?.effect?.name)}`, description].filter(Boolean).join(' · ')
                : entry.problem ?? ''
              const card = <PlayCard key={entry.id} name={entry.skill?.name ?? entry.id} kindLabel="스킬" badge={badge} onSelect={() => onSkill(entry.id)}
                subtitle={subtitle}
                gameNames={names}
                thumb={thumb?.effect ? <EffectThumb effect={thumb.effect} sheet={thumb.sheetImage} layerImages={thumb.layerImages} />
                  : sheet ? <SkillCharacterThumb sheet={sheet} /> : <span className="al-placeholder"><Icon name="play" size={18} /></span>} />
              return names ? card : <div key={entry.id} className="al-card-with-action">{card}
                <button type="button" className="al-subtitle" onClick={() => onSkill(entry.id, true)}>게임 코드에서 부르는 이름 없음</button>
              </div>
            })}
          </div>}
        </>}
        {visibleEffects.length > 0 && <>
          <h3 className="al-group">이펙트 <span>{visibleEffects.length}</span></h3>
          {view === 'list' ? <div className="al-rows">
            {visibleEffects.map((entry) => <EffectRow key={entry.id} entry={entry} onSelect={() => onEffect(entry.id)} />)}
          </div> : <div className="al-items">
            {visibleEffects.map((entry) => <PlayCard key={entry.id} name={entry.effect?.name ?? entry.id} kindLabel={effectKind(entry)}
              badge={entry.problem ? { text: entry.effect ? '확인 필요' : '읽기 오류', tier: 'attention' } : entry.usedBy.length ? { text: `스킬 ${entry.usedBy.length}개 사용`, tier: 'done' } : null}
              subtitle={[entry.aixelManaged && 'aixel에서 관리', entry.problem ?? (entry.effect?.description || entry.id)].filter(Boolean).join(' · ')} onSelect={() => onEffect(entry.id)}
              thumb={entry.effect ? <EffectThumb effect={entry.effect} sheet={entry.sheetImage} layerImages={entry.layerImages} /> : <span className="al-placeholder">!</span>} />)}
          </div>}
        </>}
        {count === 0 && <div className="al-empty">
          <p>{filtered ? '조건에 맞는 스킬·이펙트가 없습니다.' : '아직 스킬·이펙트가 없습니다.'}</p>
          {!filtered && <p className="caption">새 스킬을 만드세요. {EFFECTS_IN_AIXEL}</p>}
          {filtered && <Button variant="text" onClick={clear}>조건 지우기</Button>}
        </div>}
      </div>
      </section>
      <HelpSlot />
      </div>
    </main>
  )
}

function SkillCharacterThumb({ sheet }: { sheet: SpriteSheet }) {
  const bitmap = useSheetBitmap(sheet.image)
  return <FrameCanvas bitmap={bitmap} sheet={sheet} frame={0} scale={fitScale(sheet, 116)} />
}

function PlayCard({ name, kindLabel, subtitle, badge, thumb, onSelect, gameNames }: {
  name: string; kindLabel: string; subtitle: string; badge: BadgeView | null; thumb: ReactNode; onSelect: () => void; gameNames?: string
}) {
  return (
    <button type="button" className="al-card" title={`${name} · ${kindLabel} · ${subtitle}`} onClick={onSelect}>
      <span className="al-thumb al-thumb-dark" aria-hidden="true">{thumb}</span>
      <span className="al-name">{name}</span>
      <span className="al-kind">{kindLabel}</span>
      <span className="al-status">{badge && <Badge {...badge} />}</span>
      <span className="al-subtitle">{subtitle}</span>
      {gameNames && <span className="al-subtitle" title={gameNames}>게임: {gameNames}</span>}
    </button>
  )
}

function effectKind({ effect }: EffectEntry): string {
  if (!effect) return '이펙트'
  return effect.style === 'sheet' && effect.pathSource ? '경로 칼 베기' : STYLE_LABEL[effect.style]
}

/**
 * An effect in the 목록 view (Skill-List.dc.html): one 44px row with a small still, its name, kind, description and how
 * many skills use it; a problem takes the place of the count, in words.
 */
function EffectRow({ entry, onSelect }: { entry: EffectEntry; onSelect: () => void }) {
  const name = entry.effect?.name ?? entry.id
  const kind = effectKind(entry)
  const subtitle = [entry.aixelManaged && 'aixel에서 관리', entry.problem ?? (entry.effect?.description || entry.id)].filter(Boolean).join(' · ')
  const state = entry.problem ? (entry.effect ? '확인 필요' : '읽기 오류') : entry.usedBy.length ? `스킬 ${entry.usedBy.length}개` : ''
  return <button type="button" className="al-row" title={`${name} · ${kind} · ${subtitle}`} onClick={onSelect}>
    <span className="al-row-thumb" aria-hidden="true">{entry.effect ? <EffectThumb effect={entry.effect} sheet={entry.sheetImage} layerImages={entry.layerImages} size={58} /> : '!'}</span>
    <span className="al-row-name">{name}</span>
    <span className="al-row-kind">{kind}</span>
    <span className="al-row-sub">{subtitle}</span>
    <span className="al-row-state" data-problem={entry.problem ? true : undefined}>{state}</span>
  </button>
}
