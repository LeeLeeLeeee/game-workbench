import { useEffect, useState } from 'react'
import { formatBytes } from '../../shared/cleanup'
import type { GameExportApproval, GameExportPhase, GameExportState } from '../../shared/gameExport'
import { exportModels, exportRoomChoices, exportRooms, type ExportRooms } from '../../shared/overview'
import { errorText } from '../input'
import { Button } from '../ui'

const progressText: Record<GameExportPhase, string> = {
  checking: '설정 확인 중…',
  choosing: '저장 위치 선택 중…',
  exporting: '내보내는 중…',
  finishing: '실행 파일 확인 중…',
  stopping: '중단 중…'
}
const jsonWarning = '내보낸 게임에서 방이 빠질 수 있습니다. Godot macOS 내보내기 프리셋의 포함 필터에 *.json을 넣으세요.'

/** `onOpenRoom`: opens a room's editor, offered beside a room whose newest saved version is not in the game, or a character with a 모형. */
export function GameExport({ gameId, active, onOpenRoom }: { gameId: string; active: boolean; onOpenRoom: (name: string, registered: boolean) => void }) {
  const [result, setResult] = useState<GameExportState>()
  const [rooms, setRooms] = useState<(ExportRooms & { choices: ReturnType<typeof exportRoomChoices> }) | null>(null)
  const [models, setModels] = useState<ReturnType<typeof exportModels>>([])
  const [review, setReview] = useState<GameExportApproval | null>(null)
  const [actionError, setActionError] = useState('')
  const phase = result?.kind === 'running' ? result.phase : null

  useEffect(() => {
    let current = true
    let receivedUpdate = false
    const unsubscribe = window.wb.onGameExportChanged((event) => {
      if (event.gameId !== gameId) return
      receivedUpdate = true
      setResult(event.state)
    })
    void window.wb.getGameExportState(gameId).then((state) => {
      if (current && !receivedUpdate) setResult(state)
    }).catch((error) => {
      if (!current || receivedUpdate) return
      setResult(null)
      setActionError(errorText(error))
    })
    return () => { current = false; unsubscribe() }
  }, [gameId])

  useEffect(() => {
    let current = true
    if (!active) return
    setRooms(null)
    setModels([])
    // The list is only a note before exporting: when it cannot be read, the note is left out.
    Promise.resolve().then(() => window.wb.assetOverview(gameId)).then((overview) => { if (current) { setRooms({ ...exportRooms(overview), choices: exportRoomChoices(overview) }); setModels(exportModels(overview)) } }, () => undefined)
    return () => { current = false }
  }, [gameId, active])

  function openRoom(name: string) {
    const choice = rooms?.choices.find((row) => row.name === name)
    if (choice) onOpenRoom(name, choice.registered)
  }

  async function start(approval?: GameExportApproval) {
    setActionError('')
    setReview(null)
    try {
      const response = await window.wb.exportGame(gameId, approval)
      if (response.kind === 'review') setReview(response.approval)
    } catch (error) {
      setActionError(errorText(error))
    }
  }

  async function stop() {
    setActionError('')
    try {
      await window.wb.cancelGameExport(gameId)
    } catch (error) {
      setActionError(errorText(error))
    }
  }

  async function openEditor() {
    setActionError('')
    try {
      const opened = await window.wb.openGodotEditor(gameId)
      if (!opened.ok) setActionError(opened.message)
    } catch (error) {
      setActionError(errorText(error))
    }
  }

  return <section className="field wide" aria-label="게임 내보내기">
    <p className="field-help">대상 · macOS 실행 파일</p>
    {rooms && <p className="field-help">
      {rooms.start ? `시작 방 ${rooms.start.title}${rooms.start.tried !== undefined ? `(${rooms.start.tried}판 해 보기 장면)` : ''}` : '시작 방을 정하지 않았습니다'}
      {` · 게임에 든 방 ${rooms.count}개`}
    </p>}
    {rooms && rooms.count > 0 && <label>시작 방을 정하려면 방 편집에서 지정하세요.
      <select className="input" aria-label="편집할 방" value="" onChange={(event) => openRoom(event.target.value)}>
        <option value="" disabled>편집할 방 고르기</option>
        {rooms.choices.map(({ name, title }) => <option key={name} value={name}>{title} · {name}</option>)}
      </select>
    </label>}
    {rooms?.behind.map((room) => <p key={room.name} className="field-help">
      「{room.title}」 · 내보낼 판 {room.inGame}판 · 저장한 판 {room.latest}판
      <Button variant="text" onClick={() => openRoom(room.name)}>저장한 {room.latest}판 열기</Button>
    </p>)}
    {rooms?.standins.map((room) => <p key={room.name} className="field-help">
      「{room.title}」에 임시로 둔 캐릭터나 아이템이 남음
      <Button variant="text" onClick={() => openRoom(room.name)}>방 열기</Button>
    </p>)}
    {models.map(({ name, title, motions }) => <p key={name} className="field-help export-model">
      모형이 남은 동작 {motions.length}개 · {title} {motions.join(', ')}
      <Button onClick={() => onOpenRoom(name, true)}>보러 가기</Button>
    </p>)}
    <div className="path-row">
      <Button onClick={() => void start()} disabled={result === undefined || phase !== null || review !== null}>{models.length ? '모형인 채로 내보내기' : '게임 내보내기'}</Button>
      {phase && <Button onClick={() => void stop()} disabled={phase === 'stopping'}>그만두기</Button>}
    </div>
    {phase && <p role="status" className="field-help">{progressText[phase]}</p>}
    {result?.kind === 'stopped' && <p role="status" className="field-help">중단됨</p>}
    {review && <>
      {review.enableEtc2 && <p className="field-help" role="status">계속하면 게임의 ETC2 ASTC 텍스처 가져오기가 켜집니다.</p>}
      {review.withoutJson && <p className="field-help">{jsonWarning}</p>}
      <div className="path-row">
        <Button onClick={() => void start(review)}>{review.enableEtc2 ? '설정을 켜고 계속' : '이대로 내보내기'}</Button>
        <Button onClick={() => setReview(null)}>취소</Button>
      </div>
    </>}
    {result?.kind === 'editor' && <>
      <p role="status" className="field-help">{result.message}</p>
      {result.withoutJson && <p className="field-help">{jsonWarning}</p>}
      <div><Button onClick={() => void openEditor()}>Godot 편집기 열기</Button></div>
    </>}
    {result?.kind === 'error' && <>
      <p role="alert" className="field-help">{result.message}</p>
      {result.details && <details className="field-help">
        <summary>오류 자세히</summary>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{result.details}</pre>
      </details>}
    </>}
    {result?.kind === 'done' && <>
      <p role="status" className="field-help">내보내기 완료 · {formatBytes(result.bytes)}<br />{result.path}</p>
      <div><Button onClick={() => void window.wb.revealInFinder(gameId, result.path).catch((error) => setActionError(errorText(error)))}>폴더 열기</Button></div>
    </>}
    {actionError && <p role="alert" className="field-help">{actionError}</p>}
  </section>
}
