import { useEffect, useState } from 'react'
import type { CharacterRow, CharacterView } from '../../../shared/types'
import { newSkill, STYLE_LABEL, TEMPLATES, type EffectFile, type EffectStyle } from '../../../shared/playAssets'
import { Button, Icon } from '../../ui'
import { defaultHitFrame } from '../../gym/effects'
import { EffectThumb } from './EffectThumb'
import './play.css'

const STYLES: EffectStyle[] = ['ring', 'dust', 'sparks', 'trail', 'sheet']
const EXAMPLE: Record<EffectStyle, string> = { ring: '타격 지점의 퍼지는 고리', dust: '착지·밀림 때 바닥에서 이는 먼지', sparks: '접촉점에서 튀는 반짝임·파편', trail: '빠르게 움직이는 캐릭터 뒤의 잔상', sheet: '직접 그린 PNG 프레임 시트' }

function draftEffect(style: EffectStyle, name: string): EffectFile {
  const head = { version: 1 as const, id: 'new', name: name.trim() || STYLE_LABEL[style], description: '' }
  if (style === 'sheet') return { ...head, style, sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: false, anchor: { x: 16, y: 16 } } }
  return { ...head, ...TEMPLATES[style] }
}

/** 새 에셋 → 이펙트/스킬: creates the file right away (a new ID), then opens its editor. */
export function PlayNew({ gameId, kind, characters, onCreated, onClose }: {
  gameId: string; kind: 'effect' | 'skill'; characters: CharacterRow[]; onCreated: (id: string) => void; onClose: () => void
}) {
  const [style, setStyle] = useState<EffectStyle>('ring')
  const [name, setName] = useState('')
  const [character, setCharacter] = useState(characters[0]?.name ?? '')
  const [view, setView] = useState<CharacterView | null>(null)
  const [motion, setMotion] = useState('')
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (kind !== 'skill' || !character) return
    let alive = true
    void window.wb.getCharacter(gameId, character).then((next) => {
      if (!alive) return
      setView(next)
      setMotion(next?.motions.find((m) => m.name === 'attack')?.name ?? next?.motions.find((m) => m.sheet.frameCount > 1)?.name ?? next?.motions[0]?.name ?? '')
    })
    return () => { alive = false }
  }, [gameId, kind, character])

  const create = async (): Promise<void> => {
    setProblem('')
    if (kind === 'effect') {
      const result = await window.wb.createEffect(gameId, draftEffect(style, name))
      if (result.ok) onCreated(result.id); else setProblem(result.message)
      return
    }
    const m = view?.motions.find((item) => item.name === motion)
    if (!m) { setProblem('캐릭터와 동작을 고르세요. 스킬은 게임에 넣은 캐릭터의 동작에 붙입니다.'); return }
    const result = await window.wb.createSkill(gameId, newSkill('new', name.trim() || `${view?.displayName ?? character} ${motion}`.slice(0, 40), character, motion, m.sheet.frameCount, defaultHitFrame(m.sheet.frameCount, m.frameIntents)))
    if (result.ok) onCreated(result.id); else setProblem(result.message)
  }

  return <main className="detail-col pa-page" aria-label={kind === 'effect' ? '새 이펙트' : '새 스킬'}>
    <div className="pa-head">
      <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트 목록</Button>
      <div className="pa-title"><div className="eyebrow">새 에셋</div><h1 className="h-section">{kind === 'effect' ? '새 이펙트' : '새 스킬'}</h1></div>
    </div>
    <div className="pa-new">
      {kind === 'effect' ? <>
        <p className="caption">시작 모양을 고르고 ‘이펙트 만들기’를 누르면 바로 만들어져 이펙트 화면이 열립니다. 그림 AI는 쓰지 않고, 모양은 숫자로 조절합니다.</p>
        <div className="pa-templates" role="radiogroup" aria-label="이펙트 시작 모양">
          {STYLES.map((item) => <button key={item} type="button" role="radio" aria-checked={style === item} className="pa-template" onClick={() => setStyle(item)}>
            <span className="pa-template-thumb">{item === 'sheet' ? <span className="al-placeholder">PNG</span> : <EffectThumb effect={draftEffect(item, '')} sheet={null} size={58} />}</span>
            <b>{STYLE_LABEL[item]}</b><span className="caption">{EXAMPLE[item]}</span></button>)}
        </div>
      </> : <>
        <p className="caption">스킬 하나는 캐릭터의 동작 하나로 하는 공격 한 번입니다. 만든 뒤 맞는 프레임, 붙일 이펙트, 연출 값을 정합니다.</p>
        <div className="pa-trio">
          <label className="xp-field"><span className="fx-lbl">캐릭터</span><select className="input" aria-label="새 스킬 캐릭터" value={character} onChange={(event) => setCharacter(event.target.value)}>
            {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
          <label className="xp-field"><span className="fx-lbl">동작</span><select className="input" aria-label="새 스킬 동작" value={motion} onChange={(event) => setMotion(event.target.value)}>
            {view?.motions.map((m) => <option key={m.name} value={m.name}>{m.name} · {m.sheet.frameCount}프레임</option>)}</select></label>
        </div>
        {characters.length === 0 && <p className="caption fx-problem">게임에 넣은 캐릭터가 없습니다. ‘에셋’에서 캐릭터를 만들어 게임에 넣은 뒤 다시 오세요.</p>}
      </>}
      <label className="xp-field pa-name"><span className="fx-lbl">이름</span><input className="input" aria-label={kind === 'effect' ? '새 이펙트 이름' : '새 스킬 이름'} maxLength={40} value={name}
        placeholder={kind === 'effect' ? STYLE_LABEL[style] : '예: 용암 슬라임 내려찍기'} onChange={(event) => setName(event.target.value)} /></label>
      {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
      <div className="xp-actions"><Button variant="primary" onClick={() => void create()}>{kind === 'effect' ? '이펙트 만들기' : '스킬 만들기'}</Button><Button onClick={onClose}>그만두기</Button></div>
    </div>
  </main>
}
