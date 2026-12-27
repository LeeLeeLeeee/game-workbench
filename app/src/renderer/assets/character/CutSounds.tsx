import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { GAME_CUT_GAIN, footfalls, type MotionSound } from '../../../shared/motionSounds'
import { Button, Icon } from '../../ui'
import { soundEdit, type SoundStep } from '../sound/soundEdit'
import { SoundFiles } from '../sound/SoundFiles'
import { SoundWave, VolumeBar, useSoundDrop } from '../sound/SoundParts'
import '../sound/sound-parts.css'
import { MotionThumb, type Art } from './characterArt'
import { soundMotion, type CutSoundsState } from './useCutSounds'
import { drag } from './pointer'
import { NEW_VOLUME, placeCutSound } from './placeCutSound'
import './cut-sounds.css'

/** The cuts of one motion with the sounds they make, and the game's sounds to put on them. */
export function CutSounds({ gameId, cuts, art, note, skill, onReplay, onSay, onProblem, onHeight }: {
  gameId: string; cuts: CutSoundsState; art: Art; note: (step: SoundStep) => void
  /** Set when a skill plays this motion too: its sounds are the skill's. */
  skill?: () => void
  /** Shows the motion once more; none for a walk, which goes on by itself. */
  onReplay?: () => void
  onSay: (text: string) => void; onProblem: (text: string) => void
  /** How much of the stage the panel covers. */
  onHeight: (height: number) => void
}) {
  const { audio, motions, sounds } = cuts
  const [asked, setPicked] = useState<string | null>(null)
  /** A sound just brought in is picked before the list has it. */
  const chosen = sounds.find(({ id }) => id === asked)?.sound, picked = chosen?.id ?? null
  const [carried, setCarried] = useState<string | null>(null)
  const panel = useRef<HTMLDivElement>(null), ghost = useRef<HTMLDivElement>(null)
  const shown = motions.find(({ name }) => name === art.motion.name) ?? art.motion
  const motion = soundMotion(motions, shown), count = shown.sheet.frameCount
  const placed = motion.sounds ?? []
  const steps = shown.strides ? footfalls(art.soles, shown.strides) : []
  const edit = soundEdit(gameId, note, onProblem)
  const nameOf = (id: string): string => sounds.find((entry) => entry.id === id)?.sound?.name ?? '없는 소리'
  const at = (cut: number): MotionSound | undefined => placed.find((entry) => entry.cut === cut)
  const waveOf = (id: string): number[] | undefined => audio.items.get(id)?.analysis?.waveform

  useLayoutEffect(() => {
    const node = panel.current
    if (!node) return
    const observer = new ResizeObserver(() => onHeight(node.offsetHeight))
    observer.observe(node)
    return () => { observer.disconnect(); onHeight(0) }
  }, [])

  const hear = (id: string, volume = 100): void => {
    cuts.setOn(true)
    audio.play(id, volume, 1, false)
  }
  const make = async (files: Parameters<typeof edit.make>[0]): Promise<void> => {
    const id = await edit.make(files)
    if (id === null) return
    setPicked(id)
    onSay(files && files.length > 1 ? `파일 ${files.length}개를 소리 하나로 넣었습니다 · 컷에 놓으세요` : '소리를 넣었습니다 · 컷에 놓으세요')
  }
  const wrong = (): void => onSay('WAV나 OGG 파일만 넣을 수 있습니다')
  const { over, handlers } = useSoundDrop((files) => void make(files), wrong)

  const put = (cut: number, id: string, target?: MotionSound, from?: MotionSound): void => {
    const next = placeCutSound(placed, cut, id, target, from)
    if (next === placed) return onSay('이 컷에 이미 놓은 소리입니다')
    cuts.save(motion.name, next)
    if (!cuts.on) onSay('놓았습니다 · 「소리 꺼짐」을 누르면 들립니다')
  }
  const take = (here: MotionSound): void => cuts.save(motion.name, placed.filter((entry) => entry !== here))
  const carry = (event: ReactPointerEvent, id: string, click: () => void, from?: MotionSound): void => {
    let hot: Element | null = null
    const slotAt = ({ clientX, clientY }: PointerEvent): Element | null => document.elementsFromPoint(clientX, clientY).map((node) => node.closest('.cs-cuts [data-slot], .cs-cuts [data-cut]')).find((node) => node !== null) ?? null
    drag(event, {
      click,
      move: (_dx, _dy, pointer) => {
        setCarried(id)
        if (ghost.current) { ghost.current.style.left = `${pointer.clientX}px`; ghost.current.style.top = `${pointer.clientY}px` }
        const next = slotAt(pointer)
        if (next === hot) return
        hot?.removeAttribute('data-hot')
        next?.setAttribute('data-hot', '')
        hot = next
      },
      end: (pointer, cancelled) => {
        const slot = slotAt(pointer)
        hot?.removeAttribute('data-hot')
        setCarried(null)
        if (cancelled) return
        if (!(slot instanceof HTMLElement)) {
          if (from) take(from)
          return
        }
        const cut = Number(slot.closest<HTMLElement>('[data-cut]')?.dataset.cut)
        if (slot.dataset.slot === undefined && placed.filter((entry) => entry.cut === cut).length > 1) return onSay('바꿀 소리 위에 놓으세요')
        const target = slot.dataset.slot === undefined ? at(cut) : placed[Number(slot.dataset.slot)]
        put(cut, id, target, from)
      }
    })
  }
  const pressSlot = (cut: number, here?: MotionSound): void => {
    if (picked !== null && here?.sound !== picked) put(cut, picked, here)
    else if (here) hear(here.sound, here.volume * GAME_CUT_GAIN)
    else onSay('소리를 끌어 놓거나, 소리를 누른 뒤 컷을 누르세요')
  }
  const pick = (id: string): void => { setPicked(id); hear(id) }
  const bare = steps.filter((cut) => !at(cut)), spread = picked ?? steps.map((cut) => at(cut)?.sound).find((id) => id !== undefined)

  return <div ref={panel} className="cs-cuts" role="group" aria-label={`${shown.name} 소리 놓기`}>
    {chosen && <div className="cs-cuts-files"><SoundFiles key={chosen.id} id={chosen.id} audio={audio} onHear={() => cuts.setOn(true)} onWrong={wrong}
      onPitch={(pitch) => void edit.pitch(chosen, pitch)} onAdd={(files) => void edit.add(chosen, files)} onRemove={(file) => void edit.remove(chosen, file)}>
      <span className="cs-cuts-gap" /><Button onClick={() => setPicked(null)}>접기</Button></SoundFiles></div>}
    <div className="cs-cuts-tray" data-over={over || undefined} {...handlers}>
      <h3>소리</h3>
      <div>{sounds.map(({ id, sound }) => sound && <button key={id} type="button" className="cs-sound" data-picked={picked === id || undefined} aria-pressed={picked === id} title={`${sound.name} · 끌어서 컷에 놓기`}
        onPointerDown={(event) => carry(event, id, () => pick(id))} onClick={(event) => { if (event.detail === 0) pick(id) }}>
        <SoundWave waveform={waveOf(id)} width={42} height={24} /><span><b>{sound.name}</b><small>{sound.more ? `${sound.more.length + 1}개 번갈아` : '파일 1개'}</small></span></button>)}
        <button type="button" className="cs-sound-add" onClick={() => void make(null)}>소리 파일을 끌어 넣거나 눌러서 고르세요</button></div>
    </div>
    <div className="cs-cuts-main">
      <h3>{shown.name} · 소리 놓기<span className="cs-cuts-gap" />
        {bare.length > 0 && spread !== undefined && <Button onClick={() => { cuts.save(motion.name, [...placed, ...bare.map((cut) => ({ cut, sound: spread, volume: NEW_VOLUME }))]) }}>발 딛는 컷 {bare.map((cut) => cut + 1).join(', ')}에 놓기</Button>}
        {onReplay && <Button icon={<Icon name="play" />} onClick={onReplay}>동작 보기</Button>}
        <Button onClick={() => cuts.open(null)}>소리 놓기 끝</Button></h3>
      {skill && <p>이 동작을 스킬로 쓸 때 나는 소리는 스킬에 붙입니다. <Button variant="text" onClick={skill}>스킬 열기</Button></p>}
      <div className="cs-cuts-row">{Array.from({ length: count }, (_, cut) => {
        const entries = placed.filter(entry => entry.cut === cut), step = steps.includes(cut)
        return <div key={cut} className="cs-cut-cell" data-cut={cut} data-step={step || undefined} data-full={entries.length > 0 || undefined}>
          <small>{cut + 1}</small><MotionThumb art={art} cut={cut} width={64} height={56} />
          {(entries.length ? entries : [undefined]).map(here => {
            const name = here && nameOf(here.sound), label = `컷 ${cut + 1}${entries.length > 1 ? `, ${name}` : ''}`
            return <div key={here?.sound ?? 'empty'} className="cs-wave" data-slot={here ? placed.indexOf(here) : -1}>
              <button type="button" className="cs-slot" aria-label={`컷 ${cut + 1}${name ? `, ${name}` : step ? ', 발 딛는 컷' : ', 비어 있음'}`} title={name}
                onPointerDown={(event) => { if (here) carry(event, here.sound, () => pressSlot(cut, here), here); else drag(event, { click: () => pressSlot(cut) }) }}
                onClick={(event) => { if (event.detail === 0) pressSlot(cut, here) }}
                onKeyDown={(event) => { if (here && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); take(here) } }}>
                {here ? <><SoundWave waveform={waveOf(here.sound)} width={48} height={20} /><span>{name}</span></> : step ? '발 딛음' : ''}</button>
              {here && <><button type="button" className="cs-cut-out" aria-label={`${label} 소리 빼기`} title="소리 빼기" onClick={() => take(here)}>×</button>
                <VolumeBar label={`${label} 음량`} value={here.volume} onValue={(volume) => cuts.save(motion.name, placed.map((entry) => entry === here ? { ...entry, volume } : entry))} /></>}
            </div>
          })}
          {entries.length === 1 && <button type="button" className="cs-together" data-slot={-1} aria-label={`컷 ${cut + 1} 함께 울리기`}
            onClick={() => pressSlot(cut)}>＋ 함께 울리기</button>}
        </div>
      })}</div>
    </div>
    <div ref={ghost} className="cs-ghost cs-sound-ghost" hidden={carried === null}>{carried !== null && <><SoundWave waveform={waveOf(carried)} width={42} height={20} />{nameOf(carried)}</>}</div>
  </div>
}
