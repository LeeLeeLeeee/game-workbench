import { useEffect, useState } from 'react'
import { formatBytes } from '../../shared/cleanup'
import type { GameExportApproval, GameExportPhase, GameExportState } from '../../shared/gameExport'
import { exportRooms, type ExportRooms } from '../../shared/overview'
import { errorText } from '../input'
import { Button } from '../ui'

const progressText: Record<GameExportPhase, string> = {
  checking: 'Godot과 내보내기 설정을 확인하는 중…',
  choosing: '실행 파일을 저장할 곳을 고르세요.',
  exporting: 'Godot이 macOS 실행 파일을 만드는 중…',
  finishing: '실행 파일의 크기를 확인하는 중…',
  stopping: '내보내기를 그만두는 중…'
}
const jsonWarning = 'macOS 프리셋의 포함 필터에 *.json이 없습니다. 이대로 내보내면 방이 그려지지 않을 수 있습니다.'

/** `onOpenRoom`: opens a room's editor, offered beside a room whose newest saved version is not in the game (W65d). */
export function GameExport({ gameId, onOpenRoom }: { gameId: string; onOpenRoom?: (name: string) => void }) {
  const [result, setResult] = useState<GameExportState>()
  const [rooms, setRooms] = useState<ExportRooms | null>(null)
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
    // The list is only a note before exporting: when it cannot be read, the note is left out.
    Promise.resolve().then(() => window.wb.assetOverview(gameId)).then((overview) => { if (current) setRooms(exportRooms(overview)) }, () => undefined)
    return () => { current = false }
  }, [gameId])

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

  return <section className="field wide" aria-label="실행 파일로 내보내기">
    {rooms && <p className="field-help">
      {rooms.start ? `시작 방 ${rooms.start.title}${rooms.start.tried !== undefined ? `(${rooms.start.tried}판 해 보기 장면)` : ''}` : '시작 방을 정하지 않았습니다'}
      {` · 게임에 든 방 ${rooms.count}개`}
    </p>}
    {rooms?.behind.map((room) => <p key={room.name} className="field-help">
      「{room.title}」 · 게임 {room.inGame}판을 내보냅니다 · 저장한 {room.latest}판은 아직 게임에 없습니다
      {onOpenRoom && <> <Button variant="text" onClick={() => onOpenRoom(room.name)}>저장한 {room.latest}판 열기</Button></>}
    </p>)}
    <div className="path-row">
      <Button onClick={() => void start()} disabled={result === undefined || phase !== null || review !== null}>실행 파일로 내보내기</Button>
      {phase && <Button onClick={() => void stop()} disabled={phase === 'stopping'}>그만두기</Button>}
    </div>
    {phase && <p role="status" className="field-help">{progressText[phase]}</p>}
    {result?.kind === 'stopped' && <p role="status" className="field-help">그만뒀습니다</p>}
    {review && <>
      {review.enableEtc2 && <p className="field-help" role="status">이 게임은 ETC2 ASTC 텍스처 가져오기가 꺼져 있습니다. 프로젝트 설정을 켜고 계속할까요?</p>}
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
        <summary>Godot 오류 기록 보기</summary>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{result.details}</pre>
      </details>}
    </>}
    {result?.kind === 'done' && <>
      <p role="status" className="field-help">내보냈습니다 · {formatBytes(result.bytes)}<br />{result.path}</p>
      <div><Button onClick={() => void window.wb.revealInFinder(gameId, result.path).catch((error) => setActionError(errorText(error)))}>폴더 열기</Button></div>
    </>}
    {actionError && <p role="alert" className="field-help">{actionError}</p>}
  </section>
}
