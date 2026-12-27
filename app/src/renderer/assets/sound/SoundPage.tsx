import { useEffect, useRef, useState, type ReactNode } from 'react'
import { soundSources, type SoundFile } from '../../../shared/sounds'
import { errorText, isEditableTarget } from '../../input'
import { Badge, Button, Card, Icon, Keycap, ReviewLayout, ScreenHeader, useScreenHelp, type ScreenHelp } from '../../ui'
import { useAssetRemoval } from '../removal/AssetRemoval'
import { SoundFiles } from './SoundFiles'
import { soundEdit, trimmedWave, type SoundStep } from './soundEdit'
import { soundWarnings } from './SoundParts'
import { useSoundAudio } from './useSoundAudio'
import { controlTarget, decisionKeyIgnored } from '../../ui/decisionKeys'
import '../asset-sheet.css'
import './sound.css'
import './sound-parts.css'

/** What the game does with a sound: workbench_play plays those of skills, cuts and rooms, and does not read 반복 재생. */
const GAME_NOTE = '게임에서는 스킬과 동작의 컷에 붙인 소리, 방에서 정한 음악·환경음·줍는 소리·성공 소리가 납니다. 반복 재생은 이 미리 보기에서만 적용됩니다.'

const HELP: ScreenHelp = { topic: 'start', items: [
  GAME_NOTE,
  '소리 파일을 더 끌어 넣으면 낼 때마다 다른 파일이 번갈아 납니다. 주황 손잡이를 위아래로 끌면 소리마다 달라지는 높낮이의 폭이 바뀝니다.',
  '새로 가져온 소리가 게임에서 들리지 않으면 Godot 에디터로 게임을 한 번 열어 가져오기를 마치세요.',
  '최대 크기는 0 dBFS에 가까울수록 큽니다. 앞 무음이 길면 소리가 늦게 들립니다.'
] }

/** The play position of a sound started now: seconds since the start, back to 0 when it ends (or wrapping with 반복). */
function usePosition(playing: number | null, duration: number, loop: boolean, onEnd: () => void): number {
  const [at, setAt] = useState(0)
  const end = useRef(onEnd)
  end.current = onEnd
  useEffect(() => {
    if (playing === null || duration <= 0) { setAt(0); return }
    let frame = 0
    const tick = (): void => {
      const t = (performance.now() - playing) / 1000
      if (!loop && t >= duration) { setAt(0); end.current(); return }
      setAt(loop ? t % duration : t)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, duration, loop])
  return at
}

export function SoundPage({ gameId, id, onBack, embedded = false, godotImportRequired = false }: {
  gameId: string; id: string; onBack?: () => void; godotImportRequired?: boolean
  /** Inside a floating panel (스킬의 붙인 소리 › 소리 보기, 2026-11-17): no 화면 머리; the panel's bar names the sound. */
  embedded?: boolean
}) {
  const audio = useSoundAudio(gameId, [id], 'original')
  const removal = useAssetRemoval()
  const item = audio.items.get(id)
  const sound = item?.detail?.sound ?? null
  /** The file on show, of a sound that has several. */
  const [chosen, setChosen] = useState(0)
  const takes = item?.takes ?? [], file = Math.min(chosen, Math.max(0, takes.length - 1))
  const analysis = takes[file]?.analysis ?? item?.analysis
  const rate = (takes[file] ?? item)?.rate
  const [steps, setSteps] = useState<{ past: SoundStep[]; future: SoundStep[] }>({ past: [], future: [] })
  const [name, setName] = useState('')
  const [loop, setLoop] = useState(false)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  /** When the sound started (performance.now), null while stopped. */
  const [playingSince, setPlayingSince] = useState<number | null>(null)
  const saved = useRef<SoundFile | null>(null)
  useEffect(() => {
    if (!sound) return
    const previous = saved.current
    saved.current = sound
    setName((value) => !previous || previous.id !== sound.id || value === previous.name ? sound.name : value)
    setLoop((value) => !previous || previous.id !== sound.id || value === previous.loop ? sound.loop : value)
  }, [sound])
  const save = async (): Promise<void> => {
    if (!sound) return
    setSaving(true)
    try {
      const result = await window.wb.saveSound(gameId, { ...sound, name, loop })
      setNotice(result.ok ? '저장됨' : result.message)
    } catch (error) { setNotice(errorText(error)) } finally { setSaving(false) }
  }
  const edit = soundEdit(gameId, (step) => setSteps(({ past }) => ({ past: [...past, step], future: [] })), setNotice)
  const undo = (): void => {
    const step = steps.past.at(-1)
    if (!step) return
    setSteps(({ past, future }) => ({ past: past.slice(0, -1), future: [...future, step] }))
    step.back()
  }
  const redo = (): void => {
    const step = steps.future.at(-1)
    if (!step) return
    setSteps(({ past, future }) => ({ past: [...past, step], future: future.slice(0, -1) }))
    step.forth()
  }
  // A reload (the file changed, or saved here) stops the sound at once and decodes it again. From its start the play mark
  // is off and play waits for the new sound; the old one is never played again.
  const openEditor = async (): Promise<void> => {
    setNotice('')
    try {
      const result = await window.wb.openGodotEditor(gameId)
      if (!result.ok) setNotice(result.message)
    } catch (error) { setNotice(errorText(error)) }
  }
  const reloading = audio.loading
  const play = (): void => {
    if (audio.loading) return
    audio.unlock(); audio.stop()
    if (audio.play(id, 100, 1, loop, file)) setPlayingSince(performance.now())
  }
  const stop = (): void => { audio.stop(); setPlayingSince(null) }
  const trim = async (): Promise<void> => {
    if (!sound || !analysis || !takes[file]) return
    stop()
    setSaving(true)
    setNotice('')
    try {
      const wav = trimmedWave(takes[file].buffer, analysis.leadingMs)
      await edit.add(sound, [wav], soundSources(sound)[file])
    } catch (error) { setNotice(errorText(error)) } finally { setSaving(false) }
  }
  const buffer = item?.buffer ?? null
  useEffect(() => { setPlayingSince(null) }, [buffer, reloading])
  const since = reloading ? null : playingSince
  const duration = (analysis?.durationMs ?? 0) / 1000
  const position = usePosition(since, duration, loop, () => setPlayingSince(null))
  const warnings = analysis ? soundWarnings(analysis) : []
  const format = sound && soundSources(sound)[file]?.endsWith('.ogg') ? 'OGG' : 'WAV'
  const facts = analysis ? [
    ['길이', `${duration.toFixed(2)}초`],
    ['형식', [format, rate ? `${rate.toLocaleString()} Hz` : '', `${analysis.channels}채널`].filter(Boolean).join(' · ')],
    ['앞 무음', `${Math.round(analysis.leadingMs)} ms`],
    ['최대 크기', analysis.peakDb === null ? '무음' : `${analysis.peakDb.toFixed(1)} dBFS`]
  ] : []
  const wave = analysis && <svg className="sound-wave" viewBox="0 0 512 100" preserveAspectRatio="none" role="img" aria-label="소리 파형">
    <line x1="0" y1="50" x2="512" y2="50" />
    {analysis.waveform.map((peak, index) => <line key={index} x1={(index + 0.5) * 512 / analysis.waveform.length} x2={(index + 0.5) * 512 / analysis.waveform.length} y1={50 - peak * 48} y2={50 + peak * 48} />)}
    {since !== null && duration > 0 && <line className="sound-at" x1={position / duration * 512} x2={position / duration * 512} y1="0" y2="100" />}
  </svg>

  if (embedded) {
    return <section className="sound-page" aria-label="소리 상세">
      <Card aria-label="소리 정보">
        {audio.loading && <p role="status">분석 중</p>}
        {item?.problem && <p role="alert">{item.problem}</p>}
        {analysis && <>
          {wave}
          {/* No "?" in this panel over a skill sheet: the dBFS reading keeps its note here. */}
          <dl className="sound-facts">{facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}{term === '최대 크기' && analysis.peakDb !== null ? ' (0에 가까울수록 큼)' : ''}</dd></div>)}</dl>
          <div className="sound-notices">{warnings.length ? warnings.map((text) => <Badge key={text} tier="attention" text={text} />) : <Badge tier="done" text="문제 없음" />}</div>
        </>}
        <div className="sound-actions"><Button disabled={!item?.buffer || reloading} onClick={play}>재생</Button><Button onClick={stop}>멈추기</Button></div>
        {sound && <>
          <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="소리 이름" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="fx-check"><input type="checkbox" checked={loop} onChange={(event) => { stop(); setLoop(event.target.checked) }} />반복 재생</label>
          <p className="caption">반복 재생은 미리 보기에만 적용됩니다.</p>
          <Button disabled={saving || !name.trim()} onClick={() => void save()}>저장</Button>
        </>}
        {notice && <p className="caption" role="status">{notice}</p>}
      </Card>
    </section>
  }
  const trimmed = steps.past.some((step) => step.trimmed && sound && soundSources(sound).includes(step.trimmed))
  return soundSheet({ title: sound?.name ?? '소리', meta: `소리 · ${format}${analysis ? ` · ${duration.toFixed(2)}초` : ''}`, onBack,
    onRemove: removal && onBack ? () => removal({ type: 'sound', id }, onBack) : undefined,
    state: { word: !analysis ? (item?.problem ?? '분석 중') : warnings[0] ?? '문제 없음', more: warnings.slice(1) },
    changed: sound !== null && (name !== sound.name || loop !== sound.loop), notice, godotImportRequired: godotImportRequired || trimmed, openEditor: () => void openEditor(),
    save: { disabled: saving || !sound || !name.trim() || (name === sound.name && loop === sound.loop), run: () => void save() },
    trim: analysis && !analysis.silent && Math.round(analysis.leadingMs) > 0 && <>
      <Button disabled={saving || reloading} onClick={() => void trim()}>앞 무음 자르기</Button>
      <p className="secondary">원본은 남기고 자른 WAV를 씁니다.</p>
    </>,
    wave, facts, steps: { undo: steps.past.length ? undo : undefined, redo: steps.future.length ? redo : undefined },
    files: sound && takes.length > 0 ? <SoundFiles id={id} audio={audio} disabled={saving || reloading} picked={takes.length > 1 ? file : undefined} onHear={(next) => { setPlayingSince(null); if (next !== null) setChosen(next) }}
      onPitch={(pitch) => void edit.pitch(sound, pitch)} onAdd={(files) => void edit.add(sound, files)} onRemove={(index) => void edit.remove(sound, index)} onWrong={() => setNotice('WAV나 OGG 파일만 넣을 수 있습니다')}>{wave}</SoundFiles> : null,
    play: { canPlay: Boolean(item?.buffer) && !reloading, playing: since !== null, isPlaying: () => audio.isPlaying(), position, duration, loop, onPlay: play, onStop: stop, onLoop: (on) => { stop(); setLoop(on) } },
    name: sound ? { value: name, onChange: setName } : null, problem: item?.problem ?? null })
}

/**
 * 소리 한 장 (Sound-Sheet.dc.html): the same 화면 머리 as the other registered assets with 저장 as its 주 버튼, the
 * waveform on the stage, play in the 읽는 줄, and the file's numbers and its name in the side panel. No 목록 칸: one file.
 */
function soundSheet({ title, meta, onBack, onRemove, state, changed, notice, godotImportRequired, openEditor, save, wave, facts, trim, files, steps, play, name, problem }: {
  title: string; meta: string; onBack?: () => void; onRemove?: () => void
  state: { word: string; more: string[] }; changed: boolean; notice: string; godotImportRequired: boolean; openEditor: () => void
  save: { disabled: boolean; run: () => void }
  wave: ReactNode; facts: string[][]; trim: ReactNode; files: ReactNode
  /** The files and their pitch, back and forth; the name and 반복 are kept with 저장. */
  steps: { undo?: () => void; redo?: () => void }
  play: { canPlay: boolean; playing: boolean; isPlaying: () => boolean; position: number; duration: number; loop: boolean; onPlay: () => void; onStop: () => void; onLoop: (on: boolean) => void }
  name: { value: string; onChange: (value: string) => void } | null
  problem: string | null
}): ReactNode {
  const rest = [...state.more, changed ? '저장할 변경 있음' : notice === '저장됨' ? notice : ''].filter(Boolean).join(' · ')
  const head = <ScreenHeader back={onBack ? { label: '에셋', onClick: onBack } : undefined} title={title} meta={meta} status={{ word: state.word, rest }}
    more={onRemove && [{ label: '게임에서 빼기', onSelect: onRemove }]}
    primary={<Button variant="primary" disabled={save.disabled} onClick={save.run}>저장</Button>} />
  const side = <div className="review-side as-side">
    <section aria-label="소리 파일" className="review-section">
      <div className="as-section-head"><h2 className="side-panel-title">소리 파일</h2></div>
      {facts.map(([term, value]) => <p key={term} className="review-row as-fact"><b>{term}</b><span>{value}</span></p>)}
      {trim}
    </section>
    {name && <label className="as-field sound-name">이름<input className="input" aria-label="소리 이름" maxLength={40} value={name.value} onChange={(event) => name.onChange(event.target.value)} /></label>}
  </div>
  return <ReviewLayout rootLabel="소리 상세" label="소리" head={head} view={<b className="view-title">파형</b>}
    stage={<div className="sound-stage">{files ?? wave ?? <p className="secondary">{problem ?? '분석 중'}</p>}</div>}
    read={<>
      <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기" disabled={!steps.undo} onClick={steps.undo} />
      <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기" disabled={!steps.redo} onClick={steps.redo} />
      <Button className="as-play" aria-label="재생" pressed={play.playing} disabled={!play.canPlay} icon={<Icon name="play" size={14} />} onClick={play.onPlay}>재생<Keycap hidden>Space</Keycap></Button>
      <Button onClick={play.onStop}>멈추기</Button>
      <b>{play.position.toFixed(2)} / {play.duration.toFixed(2)}초</b>
      <span className="read-gap" />
      <label className="fx-check"><input type="checkbox" checked={play.loop} onChange={(event) => play.onLoop(event.target.checked)} />반복 재생</label>
    </>}
    side={side} notice={godotImportRequired || (notice && notice !== '저장됨') ? <>
      {godotImportRequired && <div className="sound-actions"><span role="status">Godot 소리 가져오기 필요</span><Button onClick={openEditor}>Godot 편집기 열기</Button></div>}
      {notice && notice !== '저장됨' && <p>{notice}</p>}
    </> : undefined} overlay={<SoundSheetKeys play={play} save={save} />} />
}

/**
 * The sound screen's "?" sentences and keys; renders nothing. Space plays, or stops what is really sounding (V1 review
 * P2-4); Enter is 저장 when it is on. A focused control keeps both keys for itself.
 */
function SoundSheetKeys({ play, save }: { play: { canPlay: boolean; isPlaying: () => boolean; onPlay: () => void; onStop: () => void }; save: { disabled: boolean; run: () => void } }) {
  useScreenHelp(HELP)
  const keys = useRef({ play, save })
  keys.current = { play, save }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter') {
        if (decisionKeyIgnored(e) || keys.current.save.disabled) return
        e.preventDefault()
        keys.current.save.run()
        return
      }
      // 재생 is the player's own: Space there plays or stops (2차 V1 decision) instead of pressing it.
      const own = e.target instanceof Element && e.target.closest('.as-play') !== null
      if (e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || isEditableTarget(e.target) || (controlTarget(e.target) && !own)) return
      if (document.querySelector('section.help') !== null) return
      const now = keys.current.play
      if (!now.canPlay) return
      e.preventDefault()
      if (now.isPlaying()) now.onStop()
      else now.onPlay()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return null
}
