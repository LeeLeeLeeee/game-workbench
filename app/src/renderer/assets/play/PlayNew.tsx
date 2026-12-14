import { useState } from 'react'
import type { RequestMotion } from '../AssetsTab'
import type { CharacterRow, CharacterView } from '../../../shared/types'
import { newSkill } from '../../../shared/playAssets'
import { MOTION_USE_LABEL, motionUse } from '../../../shared/motionUse'
import { Button, ScreenHeader, useScreenHelp, type ScreenHelp } from '../../ui'
import { FrameCanvas, fitScale, useSheetBitmap } from '../sprite'
import { defaultHitFrame, defaultMotion } from '../../gym/effects'
import { DELIVERY_KINDS, DELIVERY_WORDS } from '../../skills/skillRange'
import { useCharacters } from '../../skills/AttemptStage'
import { useCombatView } from '../../gym/combatPlayback'
import { SkillNewStage } from './SkillNewStage'
import { deliveryOf, type Delivery } from '../../../shared/arena'
import type { CombatSettings } from '../../../shared/combat'
import { SkillDeliveryFields } from './SkillFields'
import { errorText } from '../../input'
import './play.css'

function motionLabel(name: string): string {
  const use = motionUse(name)
  return use ? MOTION_USE_LABEL[use] : name
}

/** What the screen's captions said (Skill-New.dc.html keeps names, choices and the state). */
const SKILL_HELP: ScreenHelp = { topic: 'skill', items: [
  '공격 방식을 먼저 고릅니다. 고른 방식에 맞는 시험 배치가 열립니다.',
  '스킬 하나는 캐릭터의 동작 하나로 하는 공격 한 번입니다. 게임에 넣은 캐릭터의 동작에 붙입니다.',
  '스킬 만들기를 누르면 바로 파일이 만들어지고 스킬 화면이 열립니다. 값은 그 화면에서 고치는 대로 저장됩니다.'] }
/** 새 스킬: creates the file right away (a new ID), then opens its editor. Effects are made in aixel (M35c). */
export function PlayNew({ gameId, characters, onCreated, onClose, onRequestMotion }: {
  gameId: string; characters: CharacterRow[]; onCreated: (id: string) => void; onClose: () => void; onRequestMotion: RequestMotion
}) {
  const [name, setName] = useState('')
  const [chosenCharacter, setCharacter] = useState('')
  const [chosenMotion, setMotion] = useState('')
  const [delivery, setDelivery] = useState<Delivery['kind'] | ''>('')
  const [combatOverride, setCombatOverride] = useState<CombatSettings | null>(null)
  const [problem, setProblem] = useState('')
  const [creating, setCreating] = useState(false)
  const character = characters.find((row) => row.name === chosenCharacter)?.name ?? characters[0]?.name ?? ''
  const targetRow = characters.find((row) => row.name !== character) ?? characters[0]
  const targetName = targetRow?.name ?? ''
  const names = [character, ...(delivery && targetName !== character ? [targetName] : [])]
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
    if (!draft || creating) return
    setProblem('')
    setCreating(true)
    try {
      const result = await window.wb.createSkill(gameId, draft)
      if (result.ok) onCreated(result.id)
      else setProblem(result.message)
    } catch (error) { setProblem(errorText(error)) } finally { setCreating(false) }
  }

  const status = creating ? '만드는 중' : !character ? '등록한 캐릭터 없음' : !view ? (views[character] === null ? '캐릭터 읽기 실패' : '동작 읽는 중')
    : !picked ? '동작 없음' : !delivery ? '공격 방식 선택 필요' : '만들 준비 됨'
  useScreenHelp(SKILL_HELP)
  const form = <div className="pa-new">
      <h2 className="pa-step">공격 방식</h2>
      <div className="pa-ways" role="radiogroup" aria-label="공격 방식">
        {DELIVERY_KINDS.map((kind) => <button key={kind} type="button" role="radio" aria-checked={delivery === kind} className="pa-way" onClick={() => {
          if (delivery === kind) return
          setCombatOverride(null)
          setDelivery(kind)
        }}>
          <b>{DELIVERY_WORDS[kind].name}<span className="pa-way-picked" aria-hidden="true"> · 고름</span></b>
          <span className="caption">{DELIVERY_WORDS[kind].hint}</span>
        </button>)}
      </div>
      <h2 className="pa-step">캐릭터 · 동작 · 이름</h2>
      <div className="pa-trio pa-trio-name">
        <label className="xp-field"><span className="fx-lbl">캐릭터</span><select className="input" aria-label="새 스킬 캐릭터" disabled={!characters.length} value={character} onChange={(event) => { setCharacter(event.target.value); setMotion('') }}>
          {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
        <label className="xp-field"><span className="fx-lbl">동작</span><select className="input" aria-label="새 스킬 동작" disabled={!view?.motions.length} value={motion} onChange={(event) => setMotion(event.target.value)}>
          {!picked && <option value={motion}>동작 없음</option>}
          {view?.motions.map((m) => <option key={m.name} value={m.name}>{motionLabel(m.name)} · {m.sheet.frameCount}컷</option>)}</select></label>
        <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="새 스킬 이름" maxLength={40} value={name}
          placeholder="예: 용암 슬라임 내려찍기" onChange={(event) => setName(event.target.value)} /></label>
      </div>
      {view && motion && !picked && <Button variant="text" onClick={() => onRequestMotion(view.name, motion)}>{motionLabel(motion)} 동작 만드는 곳 보기</Button>}
      <div className="pa-trio pa-new-delivery">
        {draft?.combat && delivery !== 'melee' && <SkillDeliveryFields key={delivery} combat={draft.combat} onChange={setCombatOverride} />}
      </div>
      {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
      <section className="pa-preview" aria-label="처음 열리는 시험 배치">
        <p className="pa-preview-bar">{delivery ? `처음 열리는 시험 배치 · ${DELIVERY_WORDS[delivery].layout}` : '처음 열리는 시험 배치'}</p>
        {draft && way && picked
          ? <SkillNewStage skill={draft} delivery={way} attacker={picked} target={target} targetName={targetRow?.displayName ?? targetName} view={combatView} />
          : <div className="pa-preview-stage">{picked && <HitFrame view={view} motion={picked} />}</div>}
      </section>
  </div>
  return <main className="pa-new-screen" aria-label="새 스킬">
    <ScreenHeader back={{ label: '스킬·이펙트', onClick: onClose }} title="새 스킬" status={{ word: status, rest: character ? undefined : '에셋에서 캐릭터를 게임에 넣으세요.' }} actions={<Button disabled={creating} onClick={onClose}>그만두기</Button>}
      primary={<Button variant="primary" disabled={!draft || creating} onClick={() => void create()}>스킬 만들기</Button>} />
    <div className="pa-new-body">
      <div className="pa-new-form">{form}</div>
    </div>
  </main>
}

/** The chosen motion's hit frame (the frame the new skill hits on), as the first trial layout shows its attacker. */
function HitFrame({ view, motion }: { view: CharacterView | null; motion: NonNullable<CharacterView['motions']>[number] }) {
  const bitmap = useSheetBitmap(motion.sheet.image)
  const frame = defaultHitFrame(motion.sheet.frameCount, motion.frameIntents)
  return <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={frame} scale={fitScale(motion.sheet, 260)} label={`${view?.displayName ?? view?.name ?? ''} ${motionLabel(motion.name)} ${frame + 1}번`} />
}
