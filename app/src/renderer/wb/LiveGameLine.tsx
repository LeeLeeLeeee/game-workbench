import type { LiveGameOf, LiveGameView } from '../../shared/liveGameView'
import { useWorkbenchQuery } from './useWorkbenchQuery'
import './live-game-line.css'

const clock = (iso: string): string => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })

function words({ state, at, failed, damage }: LiveGameView): [string, string] {
  const changed = damage && damage.game !== damage.now ? damage : null
  if (state === 'failed') return ['켜 둔 게임이 새 값을 읽지 못했습니다.', `${failed[0].name} · ${failed[0].why}${failed.length > 1 ? ` 이런 파일이 ${failed.length - 1}개 더 있습니다.` : ''} 앞의 값${damage ? `(피해 ${damage.game})` : ''}으로 계속하고 있습니다.`]
  if (state === 'reopen') return ['켜 둔 게임은 아직 앞의 그림입니다.', '그림이 바뀌었습니다. 게임을 다시 켜면 보입니다.']
  if (state === 'old') return [changed ? `켜 둔 게임은 아직 피해 ${changed.game}입니다.` : '켜 둔 게임은 아직 앞의 값입니다.', `게임에서 「이 방 처음부터」(F5)를 누르면 새 값${changed ? `(피해 ${changed.now})` : ''}을 읽습니다.`]
  return ['켜 둔 게임도 같은 값입니다.', `${clock(at)}에 읽었습니다.`]
}

/** Which values the game window this app opened plays with. Nothing while none is open. */
export function LiveGameLine({ gameId, of }: { gameId: string; of: LiveGameOf }) {
  const { data } = useWorkbenchQuery((wb) => wb.liveGame(gameId, of), [gameId, JSON.stringify(of)], { gameId, scopes: ['liveGame', 'effects', 'characterSettings', 'assets'] })
  if (!data) return null
  const [first, rest] = words(data)
  return <p className="live-game-line" data-state={data.state} role="status"><i aria-hidden="true" /><b>{first}</b> <span>{rest}</span></p>
}
