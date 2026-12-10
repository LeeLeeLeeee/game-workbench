import { useState } from 'react'
import type { RequestMotion } from '../AssetsTab'
import type { CharacterRow, CharacterView } from '../../../shared/types'
import { newSkill, STYLE_HINT, STYLE_LABEL, TEMPLATES, type EffectFile, type EffectStyle } from '../../../shared/playAssets'
import { Button, HelpSlot, ScreenHeader, SidePanel, useScreenHelp, type ScreenHelp } from '../../ui'
import { FrameCanvas, fitScale, useSheetBitmap } from '../sprite'
import { defaultHitFrame, defaultMotion } from '../../gym/effects'
import { EffectThumb } from './EffectThumb'
import { DELIVERY_KINDS, DELIVERY_WORDS } from '../../skills/skillRange'
import { useCharacters } from '../../skills/AttemptStage'
import { useCombatView } from '../../gym/combatPlayback'
import { SkillNewStage } from './SkillNewStage'
import { deliveryOf, type Delivery } from '../../../shared/arena'
import type { CombatSettings } from '../../../shared/combat'
import { SkillDeliveryFields } from './SkillFields'
import './play.css'

// 종류가 9개라 카드 격자 대신 칩 줄 + 고른 종류의 설명 칸 하나(design.md E5, 1-6 "긴 선택지는 접습니다").
type NewEffectStyle = Exclude<EffectStyle, 'stroke'>
const STYLES: NewEffectStyle[] = ['ring', 'dust', 'sparks', 'trail', 'slash', 'lines', 'orb', 'streak', 'sheet']

/** What the screen's captions said (Skill-New.dc.html keeps names, choices and the state). */
const SKILL_HELP: ScreenHelp = { topic: 'skill', items: [
  '공격 방식을 먼저 고릅니다. 고른 방식에 맞는 시험 배치가 열립니다.',
  '스킬 하나는 캐릭터의 동작 하나로 하는 공격 한 번입니다. 게임에 넣은 캐릭터의 동작에 붙입니다.',
  '스킬 만들기를 누르면 바로 파일이 만들어지고 스킬 화면이 열립니다. 값은 그 화면에서 고치는 대로 저장됩니다.'] }
const EFFECT_HELP: ScreenHelp = { topic: 'skill', items: [
  '시작 모양을 고르고 이펙트 만들기를 누르면 바로 만들어져 이펙트 화면이 열립니다.',
  '그림 AI는 쓰지 않고, 모양은 숫자로 조절합니다.'] }
/** 만든 뒤 · 보기 4개: the skill screen's views, in the order they are used. */
const AFTER: readonly [string, string][] = [['앱에서 미리 보기', '타격 시점·연출'], ['공격 범위', '상자 그리기'], ['Godot 검사', '맞는지 확인'], ['맵에서 싸워 보기', '여러 대상']]

function draftEffect(style: NewEffectStyle, name: string): EffectFile {
  const head = { version: 1 as const, id: 'new', name: name.trim() || STYLE_LABEL[style], description: '' }
  if (style === 'sheet') return { ...head, style, sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: false, anchor: { x: 16, y: 16 } } }
  return { ...head, ...TEMPLATES[style] }
}

/** 새 에셋 → 이펙트/스킬: creates the file right away (a new ID), then opens its editor. */
export function PlayNew({ gameId, kind, characters, onCreated, onClose, onRequestMotion }: {
  gameId: string; kind: 'effect' | 'skill'; characters: CharacterRow[]; onCreated: (id: string) => void; onClose: () => void; onRequestMotion: RequestMotion
}) {
  const [style, setStyle] = useState<NewEffectStyle>('ring')
  const [name, setName] = useState('')
  const [chosenCharacter, setCharacter] = useState('')
  const [chosenMotion, setMotion] = useState('')
  const [delivery, setDelivery] = useState<Delivery['kind'] | ''>('')
  const [combatOverride, setCombatOverride] = useState<CombatSettings | null>(null)
  const [problem, setProblem] = useState('')
  const character = characters.find((row) => row.name === chosenCharacter)?.name ?? characters[0]?.name ?? ''
  const targetRow = characters.find((row) => row.name !== character) ?? characters[0]
  const targetName = targetRow?.name ?? ''
  const names = kind === 'skill' ? [character, ...(delivery && targetName !== character ? [targetName] : [])] : []
  const views = useCharacters(gameId, names)
  const combatView = useCombatView(gameId)
  const view = views[character] ?? null
  const targetView = views[targetName]
  const fallbackMotion = (actor: CharacterView | null | undefined, role: 'attacker' | 'target'): string => actor
    ? defaultMotion({ name: actor.name, kind: 'character', motions: actor.motions.map((m) => ({ name: m.name, frameCount: m.sheet.frameCount })) }, role) : ''
  const motion = chosenMotion || fallbackMotion(view, 'attacker')
  const picked = view?.motions.find((m) => m.name === motion)
  const targetMotion = fallbackMotion(targetView, 'target')
  const target = targetView?.motions.find((m) => m.name === targetMotion) ?? null
  const baseDraft = picked && delivery ? newSkill('new', name.trim() || `${view?.displayName ?? character} ${motion}`.slice(0, 40),
    character, motion, picked.sheet.frameCount, defaultHitFrame(picked.sheet.frameCount, picked.frameIntents), delivery, combatView) : null
  const draft = baseDraft && combatOverride ? { ...baseDraft, combat: combatOverride } : baseDraft
  const way = draft && deliveryOf(draft)

  const create = async (): Promise<void> => {
    setProblem('')
    if (kind === 'effect') {
      const result = await window.wb.createEffect(gameId, draftEffect(style, name))
      if (result.ok) onCreated(result.id); else setProblem(result.message)
      return
    }
    if (!picked) { setProblem('캐릭터와 동작을 고르세요. 스킬은 게임에 넣은 캐릭터의 동작에 붙입니다.'); return }
    if (!draft) { setProblem('공격 방식을 고르세요.'); return }
    const result = await window.wb.createSkill(gameId, draft)
    if (result.ok) onCreated(result.id); else setProblem(result.message)
  }

  const skill = kind === 'skill'
  const blocker = skill && characters.length === 0 ? '캐릭터를 먼저 게임에 넣기' : skill && !delivery ? '공격 방식 고르기' : null
  const make = skill ? '스킬 만들기' : '이펙트 만들기'
  useScreenHelp(skill ? SKILL_HELP : EFFECT_HELP)
  const form = <div className="pa-new">
    {skill ? <>
      <h2 className="pa-step"><span>1</span>공격 방식</h2>
      <div className="pa-ways" role="radiogroup" aria-label="공격 방식">
        {DELIVERY_KINDS.map((kind) => <button key={kind} type="button" role="radio" aria-checked={delivery === kind} className="pa-way" onClick={() => {
          if (delivery === kind) return
          setCombatOverride(null)
          setDelivery(kind)
        }}>
          <b>{DELIVERY_WORDS[kind].name}</b><span className="caption">{DELIVERY_WORDS[kind].hint}</span></button>)}
      </div>
      {draft?.combat && delivery !== 'melee' && <div className="pa-trio">
        <SkillDeliveryFields key={delivery} combat={draft.combat} onChange={setCombatOverride} />
      </div>}
      <h2 className="pa-step"><span>2</span>캐릭터 · 동작 · 이름</h2>
      <div className="pa-trio pa-trio-name">
        <label className="xp-field"><span className="fx-lbl">캐릭터</span><select className="input" aria-label="새 스킬 캐릭터" value={character} onChange={(event) => { setCharacter(event.target.value); setMotion('') }}>
          {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
        <label className="xp-field"><span className="fx-lbl">동작</span><select className="input" aria-label="새 스킬 동작" value={motion} onChange={(event) => setMotion(event.target.value)}>
          {view && motion && !picked && <option value={motion}>{motion} (없음)</option>}
          {view?.motions.map((m) => <option key={m.name} value={m.name}>{m.name} · {m.sheet.frameCount}프레임</option>)}</select></label>
        <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="새 스킬 이름" maxLength={40} value={name}
          placeholder="예: 용암 슬라임 내려찍기" onChange={(event) => setName(event.target.value)} /></label>
      </div>
      {view && motion && !picked && <Button variant="text" onClick={() => onRequestMotion(view.name, motion)}>{motion} 동작 만드는 곳 보기</Button>}
      {characters.length === 0 && <p className="caption fx-problem">게임에 넣은 캐릭터가 없습니다 · ‘에셋’에서 캐릭터를 만들어 게임에 넣기</p>}
      {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
      <section className="pa-preview" aria-label="처음 열리는 시험 배치">
        <p className="pa-preview-bar">{delivery ? `처음 열리는 시험 배치 · ${DELIVERY_WORDS[delivery].layout}` : '처음 열리는 시험 배치 · 공격 방식을 고르면 나옴'}</p>
        {draft && way && picked
          ? <SkillNewStage skill={draft} delivery={way} attacker={picked} target={target} targetName={targetRow?.displayName ?? targetName} view={combatView} />
          : <div className="pa-preview-stage">{picked && <HitFrame view={view} motion={picked} />}</div>}
      </section>
    </> : <>
      <h2 className="pa-step"><span>1</span>시작 모양</h2>
      <div className="pa-kinds" role="radiogroup" aria-label="이펙트 시작 모양">
        {STYLES.map((item) => <button key={item} type="button" role="radio" aria-checked={style === item} className="pa-kind" onClick={() => setStyle(item)}>{STYLE_LABEL[item]}</button>)}
      </div>
      <div className="pa-kind-detail" aria-label="고른 모양">
        <span className="pa-template-thumb">{style === 'sheet' ? <span className="al-placeholder">PNG</span> : <EffectThumb key={style} effect={draftEffect(style, '')} sheet={null} size={58} />}</span>
        <span className="pa-kind-text"><b>{STYLE_LABEL[style]}</b><span className="caption">{STYLE_HINT[style]}</span></span>
      </div>
      <h2 className="pa-step"><span>2</span>이름</h2>
      <label className="xp-field pa-name"><span className="fx-lbl">이름</span><input className="input" aria-label="새 이펙트 이름" maxLength={40} value={name}
        placeholder={STYLE_LABEL[style]} onChange={(event) => setName(event.target.value)} /></label>
      {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
    </>}
  </div>
  return <main className="pa-new-screen" aria-label={skill ? '새 스킬' : '새 이펙트'}>
    <ScreenHeader back={{ label: '스킬·이펙트', onClick: onClose }} title={skill ? '새 스킬' : '새 이펙트'} meta={skill ? '스킬' : '이펙트'}
      status={{ word: '다음', rest: blocker ?? make }} actions={<Button onClick={onClose}>그만두기</Button>}
      primary={<Button variant="primary" disabled={skill && !delivery} onClick={() => void create()}>{make}</Button>} />
    <div className="pa-new-body">
      <div className="pa-new-form">{form}</div>
      {skill ? <SidePanel label="만든 뒤">
        <section className="review-section">
          <h2 className="side-panel-title review-row"><span>만든 뒤</span><span>보기 {AFTER.length}개</span></h2>
          <ol className="pa-after">{AFTER.map(([view, what], index) => <li key={view}><span className="pa-after-n">{index + 1}</span><b>{view}</b><span>{what}</span></li>)}</ol>
        </section>
      </SidePanel> : <HelpSlot />}
    </div>
  </main>
}

/** The chosen motion's hit frame (the frame the new skill hits on), as the first trial layout shows its attacker. */
function HitFrame({ view, motion }: { view: CharacterView | null; motion: NonNullable<CharacterView['motions']>[number] }) {
  const bitmap = useSheetBitmap(motion.sheet.image)
  const frame = defaultHitFrame(motion.sheet.frameCount, motion.frameIntents)
  return <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={frame} scale={fitScale(motion.sheet, 260)} label={`${view?.displayName ?? view?.name ?? ''} ${motion.name} ${frame + 1}번`} />
}
