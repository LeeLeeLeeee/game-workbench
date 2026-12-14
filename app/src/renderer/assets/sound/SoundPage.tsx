import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SoundFile } from '../../../shared/sounds'
import { errorText, isEditableTarget } from '../../input'
import { Badge, Button, Card, Icon, Keycap, ReviewLayout, ScreenHeader, useScreenHelp, type ScreenHelp } from '../../ui'
import { useSoundAudio } from './useSoundAudio'
import { controlTarget, decisionKeyIgnored } from '../../ui/decisionKeys'
import '../asset-sheet.css'
import './sound.css'

/**
 * What the game does with a sound (gaps.md G-037): workbench_play plays a skill's sounds when the game uses the skill;
 * nothing plays a sound on its own, and 반복 재생 is not read by the game.
 */
const GAME_NOTE = '게임과 연결한 스킬을 쓰면 붙인 소리가 납니다. 반복 재생은 이 미리 보기에서만 적용됩니다.'

const HELP: ScreenHelp = { topic: 'start', items: [
  GAME_NOTE,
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
  const audio = useSoundAudio(gameId, [id])
  const item = audio.items.get(id)
  const sound = item?.detail?.sound ?? null
  const analysis = item?.analysis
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
  // A reload (the file changed, or saved here) stops the sound at once and decodes it again. From its start the play mark
  // is off and play waits for the new sound; the old one is never played again (V1 re-review P2-2).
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
    if (audio.play(id, 100, 1, loop)) setPlayingSince(performance.now())
  }
  const stop = (): void => { audio.stop(); setPlayingSince(null) }
  const buffer = item?.buffer ?? null
  useEffect(() => { setPlayingSince(null) }, [buffer, reloading])
  const since = reloading ? null : playingSince
  const duration = (analysis?.durationMs ?? 0) / 1000
  const position = usePosition(since, duration, loop, () => setPlayingSince(null))
  const warnings = analysis ? [analysis.silent ? '무음' : '', analysis.late ? '앞 무음 김' : '', analysis.hot ? '소리 왜곡 가능' : ''].filter(Boolean) : []
  const format = sound?.file.endsWith('.ogg') ? 'OGG' : 'WAV'
  const facts = analysis ? [
    ['길이', `${duration.toFixed(2)}초`],
    ['형식', `${format} · ${analysis.sampleRate.toLocaleString()} Hz · ${analysis.channels}채널`],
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
          {/* No "?" in this panel over a skill sheet: the dBFS reading keeps its note here (V1 review P3-3). */}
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
  return soundSheet({ title: sound?.name ?? '소리', meta: `소리 · ${format}${analysis ? ` · ${duration.toFixed(2)}초` : ''}`, onBack,
    state: { word: !analysis ? (item?.problem ?? '분석 중') : warnings[0] ?? '문제 없음', more: warnings.slice(1) },
    changed: sound !== null && (name !== sound.name || loop !== sound.loop), notice, godotImportRequired, openEditor: () => void openEditor(),
    save: { disabled: saving || !sound || !name.trim() || (name === sound.name && loop === sound.loop), run: () => void save() },
    wave, facts,
    play: { canPlay: Boolean(item?.buffer) && !reloading, playing: since !== null, isPlaying: () => audio.isPlaying(), position, duration, loop, onPlay: play, onStop: stop, onLoop: (on) => { stop(); setLoop(on) } },
    name: sound ? { value: name, onChange: setName } : null, problem: item?.problem ?? null })
}

/**
 * 소리 한 장 (Sound-Sheet.dc.html): the same 화면 머리 as the other registered assets with 저장 as its 주 버튼, the
 * waveform on the stage, play in the 읽는 줄, and the file's numbers and its name in the side panel. No 목록 칸: one file.
 */
function soundSheet({ title, meta, onBack, state, changed, notice, godotImportRequired, openEditor, save, wave, facts, play, name, problem }: {
  title: string; meta: string; onBack?: () => void
  state: { word: string; more: string[] }; changed: boolean; notice: string; godotImportRequired: boolean; openEditor: () => void
  save: { disabled: boolean; run: () => void }
  wave: ReactNode; facts: string[][]
  play: { canPlay: boolean; playing: boolean; isPlaying: () => boolean; position: number; duration: number; loop: boolean; onPlay: () => void; onStop: () => void; onLoop: (on: boolean) => void }
  name: { value: string; onChange: (value: string) => void } | null
  problem: string | null
}): ReactNode {
  const rest = [...state.more, changed ? '저장할 변경 있음' : notice === '저장됨' ? notice : ''].filter(Boolean).join(' · ')
  const head = <ScreenHeader back={onBack ? { label: '에셋', onClick: onBack } : undefined} title={title} meta={meta} status={{ word: state.word, rest }}
    primary={<Button variant="primary" disabled={save.disabled} onClick={save.run}>저장</Button>} />
  const side = <div className="review-side as-side">
    <section aria-label="소리 파일" className="review-section">
      <div className="as-section-head"><h2 className="side-panel-title">소리 파일</h2></div>
      {facts.map(([term, value]) => <p key={term} className="review-row as-fact"><b>{term}</b><span>{value}</span></p>)}
    </section>
    {name && <label className="as-field sound-name">이름<input className="input" aria-label="소리 이름" maxLength={40} value={name.value} onChange={(event) => name.onChange(event.target.value)} /></label>}
  </div>
  return <ReviewLayout rootLabel="소리 상세" label="소리" head={head} view={<b className="view-title">파형</b>}
    stage={<div className="sound-stage">{wave ?? <p className="secondary">{problem ?? '분석 중'}</p>}</div>}
    read={<>
      <Button className="as-play" aria-label="재생" pressed={play.playing} disabled={!play.canPlay} icon={<Icon name="play" size={14} />} onClick={play.onPlay}>재생<Keycap hidden>Space</Keycap></Button>
      <Button onClick={play.onStop}>멈추기</Button>
      <b>{play.position.toFixed(2)} / {play.duration.toFixed(2)}초</b>
      <span className="read-gap" />
      <label className="animation-check"><input type="checkbox" checked={play.loop} onChange={(event) => play.onLoop(event.target.checked)} />반복 재생</label>
    </>}
    side={side} notice={godotImportRequired || (notice && notice !== '저장됨') ? <>
      {godotImportRequired && <div className="sound-actions"><span role="status">Godot 소리 가져오기 필요</span><Button onClick={openEditor}>Godot 편집기 열기</Button></div>}
      {notice && notice !== '저장됨' && <p>{notice}</p>}
    </> : undefined} overlay={<SoundSheetKeys play={play} save={save} />} />
}

/**
 * The sound screen's "?" sentences and keys; renders nothing. Space plays, or stops what is really sounding (V1 review
 * P2-4); Enter is 저장 when it is on (V1 review P2-8). A focused control keeps both keys for itself.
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
