import { useEffect, useRef, useState } from 'react'
import { formatBytes } from '../../shared/cleanup'
import type { GameExportApproval, GameExportProgress, GameExportResult } from '../../shared/gameExport'
import { errorText } from '../input'
import { Button } from '../ui'

const progressText: Record<GameExportProgress['phase'] | 'checking', string> = {
  checking: 'Godot과 내보내기 설정을 확인하는 중…',
  choosing: '실행 파일을 저장할 곳을 고르세요.',
  exporting: 'Godot이 macOS 실행 파일을 만드는 중…',
  finishing: '실행 파일의 크기를 확인하는 중…'
}
const jsonWarning = 'macOS 프리셋의 포함 필터에 *.json이 없습니다. 이대로 내보내면 방이 그려지지 않을 수 있습니다.'

export function GameExport({ gameId }: { gameId: string }) {
  const [phase, setPhase] = useState<GameExportProgress['phase'] | 'checking' | null>(null)
  const [result, setResult] = useState<GameExportResult | null>(null)
  const [actionError, setActionError] = useState('')
  const active = useRef(false)

  useEffect(() => window.wb.onGameExportProgress((event) => {
    if (active.current && event.gameId === gameId) setPhase(event.phase)
  }), [gameId])

  async function start(approval?: GameExportApproval) {
    if (active.current) return
    active.current = true
    setActionError('')
    setResult(null)
    setPhase('checking')
    try {
      setResult(await window.wb.exportGame(gameId, approval))
    } catch (error) {
      setResult({ kind: 'error', message: errorText(error) })
    } finally {
      active.current = false
      setPhase(null)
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
    <div><Button onClick={() => void start()} disabled={phase !== null || result?.kind === 'review'}>실행 파일로 내보내기</Button></div>
    {phase && <p role="status" className="field-help">{progressText[phase]}</p>}
    {result?.kind === 'review' && <>
      {result.approval.enableEtc2 && <p className="field-help" role="status">이 게임은 ETC2 ASTC 텍스처 가져오기가 꺼져 있습니다. 프로젝트 설정을 켜고 계속할까요?</p>}
      {result.approval.withoutJson && <p className="field-help">{jsonWarning}</p>}
      <div className="path-row">
        <Button onClick={() => void start(result.approval)}>{result.approval.enableEtc2 ? '설정을 켜고 계속' : '이대로 내보내기'}</Button>
        <Button onClick={() => setResult(null)}>취소</Button>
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
