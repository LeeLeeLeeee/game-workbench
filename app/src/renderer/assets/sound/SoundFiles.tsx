import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Icon } from '../../ui'
import type { DroppedSound } from '../../../shared/sounds'
import { PitchLane, SoundWave, useSoundDrop, type SoundPlay } from './SoundParts'
import type { SoundAudio } from './useSoundAudio'

const TEN = 10
/** Between two of the ten: a run's own steps, or as long as the sound when it is longer. */
const APART = { least: 280, most: 1200 }
const FLASH_MS = 160

/** The files of one sound: heard one by one, taken out, added to, and how far their pitch may go. */
export function SoundFiles({ id, audio, disabled, picked, onHear, onPitch, onAdd, onRemove, onWrong, children }: {
  id: string; audio: SoundAudio; disabled?: boolean
  /** The file shown beside the strip, when there is such a place. */
  picked?: number
  /** Before anything sounds. */
  onHear?: (file: number | null) => void
  onPitch: (pitch: number) => void
  /** `null`: chosen in the file window. */
  onAdd: (files: DroppedSound[] | null) => void
  onRemove: (file: number) => void
  onWrong: () => void
  children?: ReactNode
}) {
  const item = audio.items.get(id), files = item?.takes ?? [], sound = item?.detail?.sound
  const [plays, setPlays] = useState<SoundPlay[]>([])
  const [flash, setFlash] = useState<number | null>(null)
  const ten = useRef(0)
  const { over, handlers } = useSoundDrop(onAdd, onWrong)
  const endTen = (): void => { window.clearInterval(ten.current); ten.current = 0 }
  useEffect(() => {
    let timer = 0
    setPlays([])
    const off = audio.listen((heard, play) => {
      if (heard !== id) return
      setPlays((all) => [...all.slice(1 - TEN), play])
      setFlash(play.file)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setFlash(null), FLASH_MS)
    })
    return () => { off(); endTen(); window.clearTimeout(timer) }
  }, [audio, id])
  const hear = (file: number): void => {
    endTen()
    audio.stop()
    audio.unlock()
    onHear?.(file)
    audio.play(id, 100, 1, false, file)
  }
  const hearTen = (): void => {
    endTen()
    audio.stop()
    audio.unlock()
    onHear?.(null)
    setPlays([])
    const longest = Math.max(0, ...files.map(({ analysis }) => analysis.durationMs))
    let left = TEN
    const next = (): void => {
      audio.play(id, 100, 1, false)
      if (--left === 0) endTen()
    }
    ten.current = window.setInterval(next, Math.max(APART.least, Math.min(APART.most, longest)))
    next()
  }
  return <div className="snd-files" role="group" aria-label={`${sound?.name ?? '소리'} 파일`} data-over={over || undefined} {...handlers}>
    {files.map(({ analysis }, file) => <span key={file} className="snd-file" data-flash={flash === file || undefined} data-picked={picked === file || undefined}>
      <button type="button" aria-label={`파일 ${file + 1} 듣기`} onClick={() => hear(file)}>{file + 1}<SoundWave waveform={analysis.waveform} width={63} height={24} /><Icon name="play" size={14} /></button>
      {files.length > 1 && <button type="button" className="snd-out" aria-label={`파일 ${file + 1} 빼기`} title="이 파일 빼기" disabled={disabled} onClick={() => onRemove(file)}>×</button>}
    </span>)}
    <button type="button" className="snd-add" disabled={disabled} title="파일을 끌어 놓거나 눌러서 고르기" onClick={() => onAdd(null)}>＋ 파일 더하기</button>
    <PitchLane pitch={sound?.pitch ?? 0} plays={plays} disabled={disabled || !sound} onPitch={onPitch} />
    <Button icon={<Icon name="play" />} disabled={!files.length} onClick={hearTen}>이어서 10번 듣기</Button>
    {children}
  </div>
}
