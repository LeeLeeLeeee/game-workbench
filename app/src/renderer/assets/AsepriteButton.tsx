import { useId, useState } from 'react'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'

export function AsepriteButton({ gameId, name, source, motion, label = 'Aseprite로 열기', note, describedBy }: {
  gameId: string; name: string; source: 'maker' | 'registered'; motion?: string; label?: string; note?: string
  /** The id of a note shown elsewhere (a header button keeps its note out of the one-line header). */
  describedBy?: string
}) {
  const noteId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.wb.openAssetInAseprite(gameId, name, source, motion)
      if (!result.ok) setError(result.message)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const exactFile = source === 'maker' && (motion === '04-touch' || motion === '06-parts')
  return <div className="aseprite-open">
    <Button disabled={busy} icon={busy ? <Spinner /> : undefined} onClick={() => void open()}
      aria-describedby={note ? noteId : describedBy}
      title={exactFile ? 'Aseprite 작업 파일을 엽니다.' : 'Aseprite 작업 파일을 엽니다. 작업 파일이 없으면 PNG를 엽니다.'}>{busy ? '여는 중…' : label}</Button>
    {note && <p id={noteId} className="caption">{note}</p>}
    {error && <p className="caption" role="alert">{error}</p>}
  </div>
}
