import { useEffect, useRef, useState } from 'react'
import type { SoundFile } from '../../../shared/sounds'
import { errorText } from '../../input'
import { Badge, Button, Card, Icon } from '../../ui'
import { useSoundAudio } from './useSoundAudio'
import './sound.css'

export function SoundPage({ gameId, id, onBack, embedded = false }: {
  gameId: string; id: string; onBack?: () => void
  /** Inside a floating panel (스킬의 붙인 소리 › 소리 보기, 2026-11-17): no 에셋 목록 or title; the panel's bar names the sound. */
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
      setNotice(result.ok ? '저장했습니다' : result.message)
    } catch (error) { setNotice(errorText(error)) } finally { setSaving(false) }
  }
  const warnings = analysis ? [analysis.silent ? '소리가 없습니다' : '', analysis.late ? '앞부분이 조용합니다' : '', analysis.hot ? '소리가 찌그러질 수 있습니다' : ''].filter(Boolean) : []
  const Root = embedded ? 'section' : 'main'
  return <Root className={embedded ? 'sound-page' : 'detail-col sound-page'} aria-label="소리 상세">
    {!embedded && <>
      <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onBack}>에셋</Button>
      <h1 className="h-sheet">{sound?.name ?? id}</h1>
    </>}
    <Card aria-label="소리 정보">
      {audio.loading && <p role="status">분석 중</p>}
      {item?.problem && <p role="alert">{item.problem}</p>}
      {analysis && <>
        <svg className="sound-wave" viewBox="0 0 512 100" role="img" aria-label="소리 파형">
          <line x1="0" y1="50" x2="512" y2="50" />
          {analysis.waveform.map((peak, index) => <line key={index} x1={(index + 0.5) * 512 / analysis.waveform.length} x2={(index + 0.5) * 512 / analysis.waveform.length} y1={50 - peak * 48} y2={50 + peak * 48} />)}
        </svg>
        <dl className="sound-facts">
          <div><dt>길이</dt><dd>{(analysis.durationMs / 1000).toFixed(2)}초</dd></div>
          <div><dt>형식</dt><dd>{sound?.file.endsWith('.ogg') ? 'OGG' : 'WAV'} · {analysis.sampleRate.toLocaleString()} Hz · {analysis.channels}채널</dd></div>
          <div><dt>앞 무음</dt><dd>{Math.round(analysis.leadingMs)} ms</dd></div>
          <div><dt>최대 크기</dt><dd>{analysis.peakDb === null ? '소리가 없습니다' : `${analysis.peakDb.toFixed(1)} dBFS (0에 가까울수록 큼)`}</dd></div>
        </dl>
        <div className="sound-notices">{warnings.length ? warnings.map((text) => <Badge key={text} tier="attention" text={text} />) : <Badge tier="done" text="문제 없음" />}</div>
      </>}
      <div className="sound-actions"><Button disabled={!item?.buffer} onClick={() => { audio.unlock(); audio.stop(); audio.play(id, 100, 1, loop) }}>재생</Button><Button onClick={() => audio.stop()}>멈춤</Button></div>
      {sound && <>
        <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="소리 이름" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="fx-check"><input type="checkbox" checked={loop} onChange={(event) => { audio.stop(); setLoop(event.target.checked) }} />반복 재생</label>
        <Button disabled={saving || !name.trim()} onClick={() => void save()}>저장</Button>
      </>}
      {notice && <p className="caption" role="status">{notice}</p>}
      <p className="caption">게임에서 소리를 트는 기능은 아직 없습니다. 지금은 앱에서 듣고 보관만 합니다.</p>
    </Card>
  </Root>
}
