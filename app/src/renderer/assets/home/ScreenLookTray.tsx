import { useState } from 'react'
import { BASIC_FONT, FONT_TERMS, GAME_FONTS, gameFont } from '../../../shared/gameFonts'
import type { GameScreen } from '../../../shared/gameScreen'
import { UI_PARTS, UI_SLOTS, uiSlots, type UiPart, type UiSet, type UiSlot } from '../../../shared/screenUi'
import { Button } from '../../ui/Button'
import { fontFamily, setName, UiPiece, type UiChoices } from './screenLook'

const SLOT_LABELS: Record<UiSlot, string> = { enemy: '적 막대', health: '체력', boss: '보스 막대', minimap: '미니맵', talk: '대사', end: '끝 화면', again: '처음부터 다시 단추', bubble: '말풍선', pointer: '고른 단추 표시', heart: '하트' }
export const PART_LABELS: Record<UiPart, string> = { bar: '막대', window: '창', dialog: '대화 상자', button: '단추', bubble: '말풍선', pointer: '고른 단추 표시', heart: '하트' }
const CARD_SIZE: Record<UiPart, [number, number]> = { bar: [60, 14], window: [48, 30], dialog: [60, 30], button: [48, 20], bubble: [48, 24], pointer: [12, 12], heart: [14, 14] }

const versionOf = (set: UiSet): number => set.aixel?.exportVersion ?? 0
/** A set sent from aixel after the one this game has. */
const isNewer = (set: UiSet, sets: readonly UiSet[]): boolean => set.folder === null && sets.some((other) =>
  other.folder !== null && other.aixel?.assetId === set.aixel?.assetId && set.aixel !== undefined && versionOf(other) < versionOf(set))

/** The drawn parts of one UI set, to put on the screen, and the pixel fonts. */
export function ScreenLookTray({ layout, choices, set, disabled, tooBig, pointer, onSet, onOpenSets, onAll, onPart, onEnemy, onFont }: {
  layout: GameScreen; choices: UiChoices; set: UiSet | undefined; disabled: boolean; tooBig: boolean
  pointer: (part: UiPart) => Pick<React.DOMAttributes<HTMLButtonElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'>
  onSet: (key: string) => void; onOpenSets: () => void; onAll: (set: UiSet, font?: string) => void; onPart: (part: UiPart) => void; onEnemy: (set?: UiSet) => void; onFont: (id: string | undefined) => void
}) {
  const [open, setOpen] = useState<'sets' | 'fonts' | null>(null)
  const bare = !layout.ui && !layout.font
  const font = gameFont(layout.font?.id)
  const mixed = new Set(Object.values(layout.ui ?? {}).map(use => use.set)).size > 1
  // As dressAll in GameScreenEditor.tsx: an enemy bar only where one is in use, and the hearts of another set go.
  const changes = (target: UiSet) => uiSlots.filter(slot => layout.ui?.[slot]?.set !== setName(target) &&
    (slot === 'enemy' ? layout.ui?.enemy && target.parts.bar : slot === 'heart' && layout.ui?.heart || UI_SLOTS[slot].some(part => target.parts[part])))
  const apply = (target: UiSet) => {
    onSet(target.key)
    onAll(target, bare ? BASIC_FONT : undefined)
    setOpen(null)
  }
  // Keeps the button that opened it from taking the press as leaving.
  const leave = (event: React.FocusEvent<HTMLDivElement>) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(null) }
  return <div className="gs-look" onBlur={leave}>
    {set && bare && <Button variant="segment" className="gs-to-dots" disabled={disabled} onClick={() => apply(set)}>{set.display === 'smooth' ? '한 벌 입히기' : '도트로 바꾸기'}</Button>}
    {set && <>
      <div className="gs-look-parts" aria-label="UI 그림">
        {UI_PARTS.filter((part) => set.parts[part]).map((part) => <button key={part} type="button" className="gs-card gs-ui-card" aria-label={`${PART_LABELS[part]} 그림 놓기`}
          disabled={disabled} {...pointer(part)} onClick={(event) => { if (event.detail === 0) onPart(part) }}>
          <UiPiece used={{ set, part }} art={choices.art} size={CARD_SIZE[part]} share={0.7} /><b>{PART_LABELS[part]}</b></button>)}
      </div>
      <div className="gs-icon-picker">
        <Button variant="segment" disabled={disabled} aria-expanded={open === 'sets'} onClick={() => { if (open !== 'sets') onOpenSets(); setOpen(open === 'sets' ? null : 'sets') }}><small>UI 한 벌</small><span>{set.name}</span> ▾</Button>
        {open === 'sets' && <div className="gs-icon-options" aria-label="UI 한 벌">{choices.sets.map(entry => {
          const replaced = mixed ? changes(entry).filter(slot => layout.ui?.[slot]) : []
          return <div key={entry.key} className="gs-set-row">
            <Button variant="segment" className="gs-set" aria-pressed={entry.key === set.key} onClick={() => apply(entry)}>
              {UI_PARTS.filter((part) => entry.parts[part]).slice(0, 2).map((part) =>
                <UiPiece key={part} used={{ set: entry, part }} art={choices.art} size={[40, part === 'bar' ? 12 : 22]} share={0.7} />)}
              <span>{entry.name}{entry.aixel ? ` · ${entry.aixel.exportVersion}판` : ''}{isNewer(entry, choices.sets) && <em>새 묶음</em>}</span>
              {replaced.length > 0 && <small>바뀔 그림 · {replaced.map(slot => SLOT_LABELS[slot]).join(', ')}</small>}
            </Button>
            <Button variant="segment" aria-label={entry.name + ' 그림만 보기'} onClick={() => { onSet(entry.key); setOpen(null) }}>그림만 보기</Button>
          </div>
        })}</div>}
      </div>
      {set.parts.bar && !set.display && <Button className="gs-enemy" variant="segment" disabled={disabled} aria-pressed={layout.ui?.enemy?.set === setName(set)}
        onClick={() => onEnemy(layout.ui?.enemy?.set === setName(set) ? undefined : set)}>적의 막대에도 쓰기</Button>}
      {!bare && changes(set).length > 0 && <Button variant="segment" disabled={disabled}
        onClick={() => mixed ? setOpen('sets') : apply(set)}>{mixed ? '바뀔 그림 보기' : '모두 이 그림으로'}</Button>}
    </>}
    <div className="gs-icon-picker">
      <Button variant="segment" disabled={disabled} aria-expanded={open === 'fonts'} aria-label={`글꼴 ${font?.name ?? '처음 글꼴'}`} onClick={() => setOpen(open === 'fonts' ? null : 'fonts')}>
        <small>글꼴</small><span style={font && { fontFamily: fontFamily(font), fontSize: font.px }}>가 {font?.name ?? '처음 글꼴'}</span> ▾</Button>
      {open === 'fonts' && <div className="gs-icon-options gs-fonts" aria-label="글꼴 고르기">
        <Button variant="segment" aria-pressed={!layout.font} onClick={() => { onFont(undefined); setOpen(null) }}>처음 글꼴</Button>
        {GAME_FONTS.map((entry) => <Button key={entry.id} variant="segment" className="gs-font" aria-label={entry.name} aria-pressed={font === entry} onClick={() => { onFont(entry.id); setOpen(null) }}>
          <span className="gs-font-sample" style={{ fontFamily: fontFamily(entry), fontSize: entry.px * 2 }}>노을 폐허 −12</span>
          <span><b>{entry.name}</b> · {entry.px}px</span><small>{entry.origin}</small></Button>)}
        <p>{FONT_TERMS}</p>
      </div>}
    </div>
    {tooBig && <p className="gs-too-big" role="note">글자가 커서 넘칩니다. 갈무리11을 권합니다.</p>}
    {choices.problems.map((problem) => <p key={problem} className="gs-too-big">{problem}</p>)}
  </div>
}
