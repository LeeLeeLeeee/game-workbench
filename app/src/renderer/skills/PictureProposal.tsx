import { useEffect, useMemo, useRef, useState } from 'react'
import { attackBoxes } from '../../shared/play/combatPrimitives'
import { MAX_BOX, type CombatBox, type CombatView, type SkillFile } from '../../shared/play/types'
import { attackBoxToFeet, drawnAtBodyHeight } from '../../shared/playAssets'
import { angles, centeredBand, forwardBox, horizontal, pickedBox, strikePictures, strikeReach, type StrikePicture, type WeaponPick } from '../../shared/strikePicture'
import { cutReader, type Art, type CharacterArt } from '../assets/character/characterArt'
import { AgentBoxButton } from './AgentBoxProposal'
import './picture-proposal.css'

const labels = { e: '오른쪽', w: '왼쪽', s: '앞', n: '뒤', se: '오른앞', sw: '왼앞', ne: '오른뒤', nw: '왼뒤' }
const range = (box: CombatBox) => box.x + '∼' + (box.x + box.width) + 'px'

function Picture({ art, picture, cut, zoom, current, next, pick, choose }: {
  art: CharacterArt; picture: StrikePicture; cut: number; zoom: number; current: CombatBox; next?: CombatBox
  pick?: WeaponPick; choose: (point: WeaponPick) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { dir, motion, tip } = picture
  const frame = art.all.get(motion.name)
  const { frameWidth: width, frameHeight: height } = motion.sheet
  const scale = art.scale * zoom
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !frame) return
    ctx.clearRect(0, 0, 544, 636)
    ctx.imageSmoothingEnabled = motion.sheet.display === 'smooth'
    ctx.drawImage(frame.bitmap, cut * width, 0, width, height, 272 - width * scale, 356 - frame.feet * scale * 2, width * scale * 2, height * scale * 2)
  }, [frame, cut, width, height, scale, motion])
  const point = pick?.dir === dir ? pick : undefined
  const center = tip && { x: (tip.left + tip.right) / 2, y: (tip.top + tip.bottom) / 2 }
  const mark = point ?? center
  const box = (value: CombatBox, kind: string) => <rect className={kind} x={value.x * zoom} y={value.y * zoom}
    width={value.width * zoom} height={value.height * zoom} />
  const position = mark ? Math.round(mark.x) : 0
  return <article>
    <header><b>{labels[dir]}</b>{horizontal(dir) && tip && <small>이 그림에서 거리를 쟀어요</small>}</header>
    <div className="sp-image" onClick={event => {
      const rect = event.currentTarget.getBoundingClientRect()
      const x = ((event.clientX - rect.left) / rect.width * 272 - 136) / zoom
      const y = ((event.clientY - rect.top) / rect.height * 318 - 178) / zoom
      choose({ dir, x, y })
    }}>
      <canvas ref={canvas} width="544" height="636" />
      <svg viewBox="0 0 272 318" aria-hidden="true">
        <g transform="translate(136 178)">
          <path d="M-136 0H136M0 -178V140" stroke="#ffffff26" />
          <g transform={'rotate(' + angles[dir] + ')'}>{next && box(next, 'sp-next')}{box(current, 'sp-now')}</g>
          <path d="M-6 0H6M0 -6V6" stroke="white" strokeWidth="2" />
          {mark && <circle cx={mark.x * zoom} cy={mark.y * zoom} r={point ? 7 : 4} stroke="#fff" strokeWidth="2" fill="#c87612" />}
        </g>
      </svg>
    </div>
    <footer>{mark ? '발에서 ' + (position < 0 ? '왼쪽 ' : '오른쪽 ') + Math.abs(position) + 'px' : '무기를 눌러 선택'}</footer>
  </article>
}

interface Props {
  art: CharacterArt | null; attack: Art | null; skill: SkillFile; view: CombatView; selected?: string | null
  close: () => void; agent: () => void; apply: (id: string, box: CombatBox) => void
}

export function PictureProposal({ art, attack, skill, view, selected, close, agent, apply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const boxes = attackBoxes(skill)
  const initial = boxes.find(b => b.id === selected) ?? boxes.find(b => b.from <= skill.hitFrame && b.to >= skill.hitFrame) ?? boxes[0]
  const [id, setId] = useState(initial?.id)
  const [head, setHead] = useState(false)
  const [pick, setPick] = useState<WeaponPick & { prior?: CombatBox }>()
  const [manual, setManual] = useState<CombatBox>()
  const entry = boxes.find(b => b.id === id) ?? initial
  const cut = entry ? Math.max(entry.from, Math.min(entry.to, skill.hitFrame)) : skill.hitFrame
  const top = view === 'top'
  const heightLabel = top ? '폭' : '높이'
  const fields = [['x', '앞으로'], ['y', top ? '옆으로' : '아래로'], ['width', '길이'], ['height', heightLabel]] as const
  const pictures = useMemo(() => art && attack ? strikePictures(art.view, attack.motion, cut, cutReader(art), false, !top) : [], [art, attack, cut, top])
  const saved = entry?.box ?? skill.hitbox
  const current = top && drawnAtBodyHeight(saved) ? attackBoxToFeet(saved) : saved
  const measured = strikeReach(pictures)
  const reach = measured ?? { start: Math.max(2, current.x + Math.round(current.width / 2)), end: current.x + current.width }
  const tip = pictures[0]?.tip
  const band = top && !head ? centeredBand(current) : !top && tip ? { ...current, y: Math.max(-MAX_BOX, Math.floor(tip.top)), height: Math.min(MAX_BOX, Math.ceil(tip.bottom) - Math.floor(tip.top)) } : current
  const base = forwardBox(band, reach, head)
  const proposal = pick ? pickedBox(top && !head ? pick.prior ?? base : current, reach, pick, top, head) : base
  const next = manual && top && drawnAtBodyHeight(manual) ? attackBoxToFeet(manual) : manual ?? proposal
  const needsPick = !measured && !pick && !manual
  const distance = Math.max(current.x + current.width, reach.end, 1)
  const zoom = Math.min(126 / distance, ...pictures.map(({ motion }) =>
    Math.min(264 / motion.sheet.frameWidth, 176 / Math.max(1, art?.all.get(motion.name)?.feet ?? motion.sheet.frameHeight)) / (art?.scale ?? 1)))
  const available = entry && pictures.length && art && (!top || current.turn !== false)
  const reset = () => { setPick(undefined); setManual(undefined) }
  return <dialog className="sp-dialog" ref={dialog} onCancel={close} aria-label="그림에 맞춘 상자" onKeyDown={event => event.stopPropagation()}>
    <header className="sp-title">
      <div><h2>그림에 맞춘 상자</h2>{art?.view.displayName ?? skill.character} · {skill.motion} · 타격 {cut + 1}컷</div>
      {boxes.length > 1 && <select aria-label="때리는 상자" value={entry.id} onChange={event => { setId(event.target.value); reset() }}>
        {boxes.map((b, i) => <option key={b.id} value={b.id}>상자 {i + 1} · {b.from + 1}∼{b.to + 1}컷</option>)}
      </select>}
      <div className="sp-key"><span>＋ 발</span><span>현재 상자</span><span>제안 상자</span></div>
    </header>
    {available ? <>
      <div className="sp-guide">{needsPick ? '때릴 곳을 찾지 못했어요. 그림에서 주먹이나 무기를 눌러 주세요.' : '점이 무기를 벗어났다면 그림에서 무기를 누르세요.'}</div>
      <div className="sp-pictures">
        {pictures.map(picture => <Picture key={picture.dir} {...{ art, picture, cut, zoom, current, pick }} next={needsPick ? undefined : next}
          choose={point => { setManual(undefined); setPick({ ...point, prior: top && !head ? proposal : undefined }) }} />)}
      </div>
      <div className="sp-options">
        <div role="group" aria-label="맞는 범위">{['몸 앞부터', '무기 머리만'].map((label, i) =>
          <button key={label} aria-pressed={head === !!i && !manual} onClick={() => { setManual(undefined); setHead(!!i) }}>{label}</button>)}</div>
        {(pick || manual) && <button onClick={reset}>다시 찾기</button>}
        <span>{range(current)} · {heightLabel} {current.height}px{!needsPick && <>　→　<strong>{range(next)} · {heightLabel} {next.height}px</strong></>}</span>
      </div>
      <div className="sp-hint">{pick && !horizontal(pick.dir) ? head ? '좌우 위치만 맞췄습니다.' : '몸을 중심으로 짚은 곳까지 덮습니다.' : ''}
        {top && pictures.length > 1 && ' 한 상자를 네 방향으로 돌려 씁니다.'}</div>
      <details key={[id, head, pick?.dir, pick?.x, pick?.y].join()}><summary>숫자로 조정</summary>
        {fields.map(([key, label]) => <label key={key}>{label}
          <input type="number" min={key === 'x' || key === 'y' ? -MAX_BOX : 1} max={MAX_BOX} defaultValue={proposal[key]}
            onBlur={event => { event.target.value = String((manual ?? proposal)[key]) }}
            onChange={event => { if (event.target.validity.valid && event.target.value) setManual({ ...(manual ?? proposal), [key]: event.target.valueAsNumber }) }} />px</label>)}
      </details>
    </> : <p>{current.turn === false ? '방향에 따라 돌지 않는 상자입니다.' : '선택한 컷에 비교할 그림이나 상자가 없습니다.'}</p>}
    <footer className="sp-actions">
      <AgentBoxButton outsideAttackSpan={false} onPick={() => { close(); agent() }} />
      <button className="sp-cancel" onClick={close}>취소</button>
      {!!available && <button className="sp-apply" disabled={needsPick} onClick={() => { apply(entry.id, next); close() }}>이 상자 적용</button>}
    </footer>
  </dialog>
}
