// 연출 조각마다 다른 값 칸 (WP-3.2): 조각 종류 → 그 칸을 그리는 컴포넌트. SkillTrack의 고른 것 칸이 종류로 찾아 그린다.
import type { FC, ReactNode } from 'react'
import { ATTACH_LABEL, type EffectAttach } from '../../shared/playAssets'
import type { Feedback, FeedbackKind } from '../../shared/skillFeedback'
import { NumberInput } from '../gym/NumberInput'

const ATTACH = Object.keys(ATTACH_LABEL) as EffectAttach[]

type FeedbackOf<K extends FeedbackKind> = Extract<Feedback, { kind: K }>

export interface FeedbackEditorProps<K extends FeedbackKind> {
  piece: FeedbackOf<K>
  /** Read only (another side shown, or the old v1 form). */
  off: boolean
  /** Effects and sounds that can be picked. */
  options: { effects: { id: string; name: string }[]; sounds: { id: string; name: string }[] }
  set: (patch: Partial<FeedbackOf<K>>) => void
  field: (label: string, control: ReactNode) => ReactNode
}

const EffectEditor: FC<FeedbackEditorProps<'effect'>> = ({ piece, off, options, set, field }) => <>
  {field('이펙트', <select className="input" value={piece.effect} disabled={off} onChange={(e) => set({ effect: e.target.value })}>
    {!options.effects.some((item) => item.id === piece.effect) && <option value={piece.effect}>{piece.effect} (없음)</option>}
    {options.effects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>)}
  {field('붙는 곳', <select className="input" value={piece.attach} disabled={off} onChange={(e) => set({ attach: e.target.value as EffectAttach })}>
    {ATTACH.map((attach) => <option key={attach} value={attach}>{ATTACH_LABEL[attach]}</option>)}</select>)}
</>

const SoundEditor: FC<FeedbackEditorProps<'sound'>> = ({ piece, off, options, set, field }) => <>
  {field('소리', <select className="input" value={piece.sound} disabled={off} onChange={(e) => set({ sound: e.target.value })}>
    {!options.sounds.some((item) => item.id === piece.sound) && <option value={piece.sound}>{piece.sound} (없음)</option>}
    {options.sounds.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>)}
  {field('크기', <NumberInput value={piece.volume} min={0} max={100} label="소리 크기" disabled={off} onCommit={(volume) => set({ volume })} />)}
</>

const HitstopEditor: FC<FeedbackEditorProps<'hitstop'>> = ({ piece, off, set, field }) => <>
  {field('멈추는 쪽', <select className="input" value={piece.target} disabled={off} onChange={(e) => set({ target: e.target.value as 'both' })}>
    <option value="both">둘 다</option><option value="attacker">공격자</option><option value="target">피격자</option></select>)}
  {field('길이 ms', <NumberInput value={piece.ms} min={0} max={1000} label="타격 정지 길이 ms" disabled={off} onCommit={(ms) => set({ ms })} />)}
</>

const ShakeEditor: FC<FeedbackEditorProps<'shake'>> = ({ piece, off, set, field }) => <>
  {field('크기 px', <NumberInput value={piece.amount} min={0} max={32} label="흔들림 크기 px" disabled={off} onCommit={(amount) => set({ amount })} />)}
  {field('길이 ms', <NumberInput value={piece.ms} min={0} max={2000} label="흔들림 길이 ms" disabled={off} onCommit={(ms) => set({ ms })} />)}
</>

const FlashEditor: FC<FeedbackEditorProps<'flash'>> = ({ piece, off, set, field }) => <>
  {field('번쩍이는 쪽', <select className="input" value={piece.target} disabled={off} onChange={(e) => set({ target: e.target.value as 'target' })}>
    <option value="target">피격자</option><option value="attacker">공격자</option></select>)}
  {field('색', <input type="color" className="tr-color" value={piece.color} disabled={off} aria-label="번쩍임 색" onChange={(e) => set({ color: e.target.value })} />)}
  {field('길이 ms', <NumberInput value={piece.ms} min={0} max={2000} label="번쩍임 길이 ms" disabled={off} onCommit={(ms) => set({ ms })} />)}
</>

export const FEEDBACK_EDITORS: { [K in FeedbackKind]: FC<FeedbackEditorProps<K>> } = {
  effect: EffectEditor,
  sound: SoundEditor,
  hitstop: HitstopEditor,
  shake: ShakeEditor,
  flash: FlashEditor
}

/** The editor for `piece`'s kind. */
export function FeedbackEditor(props: FeedbackEditorProps<FeedbackKind> & { piece: Feedback }) {
  // FEEDBACK_EDITORS is keyed by kind, so the editor found takes this piece's own kind; TypeScript cannot follow that link.
  const Editor = FEEDBACK_EDITORS[props.piece.kind] as unknown as FC<FeedbackEditorProps<FeedbackKind>>
  return <Editor {...props} />
}
