import { useEffect, useMemo, useRef, useState } from 'react'
import { MAX_SOUND_FILES, type DroppedSound } from '../../../shared/sounds'
import { errorText } from '../../input'
import { Button, FloatingPanel, Spinner } from '../../ui'
import { TeamHandoff } from '../../ui/TeamHandoff'
import { useMinutesSince } from '../../ui/useAgentRun'
import { SoundWave, soundWarnings, useSoundDrop } from './SoundParts'
import { addTakes, changeMaking, dropTakes, generateTakes, useSoundMaking, type Take } from './soundMaking'
import { MAX_SECONDS, MAX_TAKES, SOUND_KINDS, soundRequestProblem, soundRequestText, withKind, type SoundRequest } from '../../../shared/soundRequest'
import { arrowKeys, drag, StageNumber } from '../character/pointer'
import { SoundAudio } from './useSoundAudio'
import './sound-parts.css'
import './sound-maker.css'

const dataUrl = ({ bytes }: DroppedSound): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(new Blob([new Uint8Array(bytes)]))
})

/** The takes decoded in the window; nothing is in the game yet. */
function useTakeAudio(takes: readonly Take[]): SoundAudio {
  const [, redraw] = useState(0)
  const audio = useMemo(() => new SoundAudio(() => redraw((n) => n + 1)), [])
  useEffect(() => { audio.activate(); return () => audio.dispose() }, [audio])
  useEffect(() => {
    void audio.load(takes.map(({ id }) => id), async (id) => {
      const { file } = takes.find((take) => take.id === id)!
      const url = await dataUrl(file)
      return { id, dir: '', sound: { version: 1, id, name: file.name, file: file.name, loop: false }, audio: url, audios: [url], problem: null }
    })
  }, [audio, takes])
  return audio
}

const LEAST_SECONDS = 0.1
/** A click and a song share the bar, so it grows by times, not by seconds. */
const along = (seconds: number): number => Math.log(seconds / LEAST_SECONDS) / Math.log(MAX_SECONDS / LEAST_SECONDS)
const tidy = (seconds: number): number => Math.max(LEAST_SECONDS, Math.min(MAX_SECONDS, seconds < 10 ? Math.round(seconds * 10) / 10 : Math.round(seconds)))

/** How long the sound is: the bar's end is pulled, or the number typed. */
function SoundLength({ seconds, disabled, onSeconds }: { seconds: number; disabled: boolean; onSeconds: (seconds: number) => void }) {
  const [pulled, setPulled] = useState<number | null>(null)
  const shown = pulled ?? seconds, at = `${Math.max(0, Math.min(1, along(shown))) * 100}%`
  return <fieldset className="snd-length" disabled={disabled}><legend>길이</legend>
    <div className="snd-length-bar"><i style={{ width: at }} />
      {[1, 10, 60].map((mark) => <small key={mark} style={{ left: `${along(mark) * 100}%` }}>{mark}초</small>)}
      <button type="button" className="ss-knob" style={{ left: at, top: '50%' }} title="좌우로 끌기" aria-label={`길이 ${shown}초`} onPointerDown={(event) => {
        const width = event.currentTarget.parentElement?.offsetWidth ?? 1
        let next = seconds
        drag(event, { move: (dx) => { next = tidy(LEAST_SECONDS * (MAX_SECONDS / LEAST_SECONDS) ** Math.max(0, Math.min(1, along(seconds) + dx / width))); setPulled(next) }, end: (_at, cancelled) => { setPulled(null); if (!cancelled && next !== seconds) onSeconds(next) } })
      }} onKeyDown={arrowKeys((dx, dy) => onSeconds(tidy(seconds + (dx || -dy) * (seconds < 10 ? 0.1 : 1))))} /></div>
    <StageNumber text={`${shown}초`} value={seconds} label="길이 초" onValue={(value) => onSeconds(Math.max(LEAST_SECONDS, Math.min(MAX_SECONDS, Math.round(value * 10) / 10)))} />
  </fieldset>
}

/** 「소리 만들기」 in the 화면 머리, which also says what goes on while its window is closed. */
export function SoundMakerButton({ gameId, open, onClick }: { gameId: string; open: boolean; onClick: () => void }) {
  const { since, takes, problem } = useSoundMaking(gameId)
  const state = since !== null ? ' · 만드는 중' : problem ? ' · 실패' : takes.length ? ` · 받은 소리 ${takes.length}개` : ''
  return <Button pressed={open} onClick={onClick}>소리 만들기{!open && state}</Button>
}

/**
 * 소리 만들기: asks Codex and its Sound plugin (or copies the request for one), then hears the files it made, and puts
 * the chosen ones in the game.
 */
export function SoundMaker({ gameId, onClose, onRegistered }: { gameId: string; onClose: () => void; onRegistered: (id: string) => void }) {
  const { request, takes, since, notice: partial, problem: failure } = useSoundMaking(gameId)
  const making = since !== null, minutes = useMinutesSince(since, making)
  const [picked, setPicked] = useState<readonly string[]>([])
  const [name, setName] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const audio = useTakeAudio(takes)
  const setRequest = (next: SoundRequest): void => { changeMaking(gameId, { request: next }); setCopied('') }

  const several = request.kind === 'effect'
  const kind = SOUND_KINDS.find(({ id }) => id === request.kind)!
  const problem = soundRequestProblem(request)
  const text = problem ? '' : soundRequestText(request)
  const chosen = takes.filter(({ id }) => picked.includes(id)).slice(0, several ? MAX_SOUND_FILES : 1)
  const shownName = name ?? (request.description.trim().split('\n')[0].slice(0, 40) || chosen[0]?.file.name.replace(/\.[^.]+$/, '').slice(0, 40) || '')

  const add = (files: DroppedSound[]): void => {
    if (takes.length + files.length > MAX_SOUND_FILES) { setNotice(`한 번에 ${MAX_SOUND_FILES}개까지 비교할 수 있습니다`); return }
    setNotice('')
    addTakes(gameId, files)
  }
  // New files are read together with the others, which stops what sounds.
  useEffect(() => setPlaying(null), [takes])
  const wrong = (): void => setNotice('WAV나 OGG 파일만 넣을 수 있습니다')
  const { over, handlers } = useSoundDrop(add, wrong)
  const stop = (): void => { audio.stop(); setPlaying(null) }
  // Music and ambience are heard as the game plays them: over and over, so the seam is heard too.
  const hear = (id: string): void => {
    audio.stop()
    audio.unlock()
    setPlaying(audio.play(id, 100, 1, !several, 0) ? id : null)
  }
  useEffect(() => {
    if (playing === null || !audio.isPlaying() || !several) return
    const timer = window.setTimeout(() => setPlaying(null), audio.items.get(playing)?.analysis?.durationMs ?? 0)
    return () => window.clearTimeout(timer)
  }, [audio, playing, several])
  const copy = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(text); setCopied('복사했습니다. Sound 플러그인이 있는 Codex에 붙여 넣으세요.') }
    catch { setCopied('복사하지 못했습니다. 아래 글을 직접 복사하세요.') }
  }
  const register = async (): Promise<void> => {
    stop()
    setSaving(true)
    setNotice('')
    try {
      const result = await window.wb.importSoundFiles(gameId, chosen.map(({ file }) => file))
      if (!result.ok) { setNotice(result.message); return }
      // The files are in the game now: its own screen opens even when the name was not kept, and can be saved there.
      await window.wb.getSound(gameId, result.id)
        .then(({ sound }) => sound && window.wb.saveSound(gameId, { ...sound, name: shownName.trim(), loop: !several })).catch(() => undefined)
      dropTakes(gameId, chosen.map(({ id }) => id))
      onRegistered(result.id)
    } catch (error) { setNotice(errorText(error)) } finally { setSaving(false) }
  }

  return <FloatingPanel id="sound-maker" title="소리 만들기" onClose={onClose} size={{ width: 600, height: 760, y: 124 }} minWidth={420} isolateKeys autoFocus>
    <section className="snd-make" aria-label="만들 소리">
      <h2 className="side-panel-title">1. 소리 만들기</h2>
      <div role="group" aria-label="소리 종류" className="snd-make-row">
        {SOUND_KINDS.map(({ id, label }) => <Button key={id} variant="segment" disabled={making} pressed={request.kind === id} onClick={() => { stop(); setRequest(withKind(request, id)) }}>{label}</Button>)}
      </div>
      <label className="snd-make-field">어떤 소리인가요?
        <textarea className="input" disabled={making} rows={3} maxLength={1000} placeholder={`예: ${kind.example}`} value={request.description} onChange={(event) => setRequest({ ...request, description: event.target.value })} />
      </label>
      <div className="snd-make-row">
        <SoundLength seconds={Number(request.seconds) || LEAST_SECONDS} disabled={making} onSeconds={(seconds) => setRequest({ ...request, seconds: String(seconds) })} />
        <div className="snd-make-field">개수<div role="group" aria-label="개수" className="snd-takes">
          {Array.from({ length: MAX_TAKES }, (_, index) => index + 1).map((count) => <button key={count} type="button" disabled={making} data-on={count <= request.takes || undefined} aria-pressed={count === request.takes}
            aria-label={`${count}개`} title={`${count}개 만들기`} onClick={() => setRequest({ ...request, takes: count })}>{count === request.takes && count}</button>)}
        </div></div>
      </div>
      <div className="snd-make-row">
        <Button disabled={making || problem !== null} disabledReason={making ? null : problem} icon={making ? <Spinner /> : undefined} onClick={() => void generateTakes(gameId)}>{making ? '만드는 중' : 'Codex로 생성'}</Button>
        <Button disabled={problem !== null} onClick={() => void copy()}>요청 복사</Button>
      </div>
      {making
        ? <p role="status" className="caption">Codex가 {kind.label} {request.takes}개를 만드는 중 · {minutes < 1 ? '1분 미만' : `${minutes}분째`}. 이 창을 닫거나 다른 화면에 가도 계속 만듭니다. 앱은 끄지 마세요.</p>
        : <p className="caption">Codex CLI와 Sound 플러그인이 필요합니다. 생성을 누르면 설명과 종류·길이·개수를 Codex에 보내고, Codex 사용량이 듭니다. Workbench가 만든 WAV를 다운로드 폴더의 workbench-sounds에 저장합니다.</p>}
      {partial && <p role="status" className="caption">{partial}</p>}
      {failure && <p role="alert" className="caption">만들지 못했습니다 · {failure}</p>}
      {copied && <p role="status" className="caption">{copied}</p>}
      {text && <>
        <details><summary>요청 글 보기</summary><textarea className="input snd-make-text" aria-label="요청 글" readOnly rows={12} value={text} /></details>
        <TeamHandoff key={text} prompt={text} />
      </>}
    </section>
    <section className="snd-make" aria-label="받은 파일" data-over={over || undefined} {...handlers}>
      <h2 className="side-panel-title">2. 받은 파일 듣고 고르기</h2>
      <p className="caption">{several ? '여러 개를 고르면 소리 하나로 등록되고, 날 때마다 번갈아 납니다.' : '하나를 고르세요. 이어지는 곳도 들리도록 반복해서 재생합니다.'}</p>
      {takes.map(({ id, file }) => {
        const item = audio.items.get(id), analysis = item?.analysis, on = playing === id
        const facts = analysis ? [`${(analysis.durationMs / 1000).toFixed(2)}초`, ...soundWarnings(analysis)].join(' · ') : item?.problem ?? '읽는 중'
        return <div key={id} className="snd-take" role="group" aria-label={file.name}>
          <label><input type={several ? 'checkbox' : 'radio'} name="sound-take" disabled={!analysis} checked={chosen.some((take) => take.id === id)}
            onChange={(event) => setPicked(!several ? [id] : event.target.checked ? [...picked, id] : picked.filter((other) => other !== id))} />
            <SoundWave waveform={analysis?.waveform} width={96} height={28} />
            <span><b>{file.name}</b><small className="caption">{facts}</small></span></label>
          <Button disabled={!item?.buffer || audio.loading} onClick={() => { if (on) stop(); else hear(id) }}>{on ? '멈추기' : '듣기'}</Button>
          <Button variant="text" aria-label={`${file.name} 목록에서 빼기`} onClick={() => { stop(); dropTakes(gameId, [id]); setPicked(picked.filter((other) => other !== id)) }}>빼기</Button>
        </div>
      })}
      <input ref={input} type="file" hidden multiple accept=".wav,.ogg" aria-label="받은 소리 파일" onChange={(event) => {
        const files = [...event.target.files ?? []]
        event.target.value = ''
        void Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))).then(add, (error: unknown) => setNotice(errorText(error)))
      }} />
      <button type="button" className="snd-add" onClick={() => input.current?.click()}>WAV·OGG 파일을 끌어 넣거나 눌러서 고르세요</button>
      {chosen.length > 0 && <div className="snd-make-row">
        <label className="snd-make-field snd-make-name">이름<input className="input" maxLength={40} value={shownName} onChange={(event) => setName(event.target.value)} /></label>
        <Button variant="primary" disabled={saving || !shownName.trim()} onClick={() => void register()}>{chosen.length > 1 ? `${chosen.length}개를 소리 하나로 등록` : '게임에 등록'}</Button>
      </div>}
      {notice && <p role="alert" className="caption">{notice}</p>}
    </section>
  </FloatingPanel>
}
