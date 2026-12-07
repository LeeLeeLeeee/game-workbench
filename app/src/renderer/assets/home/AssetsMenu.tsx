import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import { AssetsTab, type AssetLocation } from '../AssetsTab'
import { RoomList } from './RoomList'
import { AssetPage } from './AssetPage'
import { AssetsHome, type ListMemory } from './AssetsHome'
import { NewAsset, type NewAssetLeaveGuard, type NewAssetSeed } from './NewAsset'
import type { RoomAssetRequest } from '../maker/RoomEditor'
import { SoundPage } from '../sound/SoundPage'

type RoomAssetContext = RoomAssetRequest & { registered: boolean }

/** Where 에셋 is: the list, 새 에셋 (or a draft), one made asset, or a registered asset's player. */
export type AssetsRoute =
  | { view: 'home' | 'rooms' }
  | { view: 'new'; draft: string | null; seed?: NewAssetSeed; alternative?: { name: string; kind: ReadyAssetKind }; fromRoom?: RoomAssetContext; roomList?: true }
  /** `notice`: what 새 에셋 has to say on arrival (e.g. why the agent did not start). */
  | { view: 'make'; char: string; notice?: string | null; fromRoom?: RoomAssetContext; initialRoomTool?: RoomAssetRequest['tool']; roomList?: true }
  | { view: 'registered'; name: string; location: AssetLocation | null; requestMotion?: string; completion?: 'migration'; fromRoom?: RoomAssetContext; initialRoomTool?: RoomAssetRequest['tool']; roomList?: true }
  | { view: 'sound'; id: string; godotImportRequired?: boolean }

/** 에셋 (2026-11-14): 에셋 목록 → 에셋 한 장 · 새 에셋 · 등록 에셋. */
export function AssetsMenu({ gameId, route, onRoute, onRequestOpened, onGym, onOpenSettings, memory, leaveGuard }: {
  leaveGuard?: NewAssetLeaveGuard
  gameId: string; route: AssetsRoute; onRoute: (route: AssetsRoute) => void; onRequestOpened: () => void
  /** The list's search, filter and last card (kept by App across these screens). */
  memory: ListMemory
  /** `palette`: the settings window opens on its 게임 팔레트 tab (PaletteCard's 게임 팔레트 설정). */
  onGym: (location: AssetLocation) => void; onOpenSettings: (tab?: 'palette') => void
}) {
  const home = (): void => onRoute({ view: 'home' })
  const rooms = (): void => onRoute({ view: 'rooms' })
  const roomList = 'roomList' in route ? route.roomList : undefined
  const fromRoom = 'fromRoom' in route ? route.fromRoom : undefined
  const doorFrame = fromRoom?.tool === 'exit' ? fromRoom : undefined
  const initialKind = fromRoom?.tool === 'wall' ? 'wall' : doorFrame ? 'prop' : roomList ? 'map' : undefined
  const backLabel = fromRoom ? '방 편집으로 돌아가기' : roomList ? '방 목록' : undefined
  const back = fromRoom ? () => onRoute(fromRoom.registered
    ? { view: 'registered', name: fromRoom.room, location: null, initialRoomTool: fromRoom.tool, roomList }
    : { view: 'make', char: fromRoom.room, initialRoomTool: fromRoom.tool, roomList }) : roomList ? rooms : home
  const newRoomAsset = (request: RoomAssetRequest): void => onRoute({ view: 'new', draft: null,
    roomList, fromRoom: { ...request, registered: route.view === 'registered' && route.name === request.room } })
  const openMaterial = (name: string, registered?: boolean): void => onRoute(registered
    ? { view: 'registered', name, location: null } : { view: 'make', char: name })
  if (route.view === 'rooms') return <RoomList key={gameId} gameId={gameId}
    onOpen={(row, notice) => onRoute(row.registered ? { view: 'registered', name: row.name, location: null, roomList: true }
      : row.draft ? { view: 'new', draft: row.name, roomList: true } : { view: 'make', char: row.name, notice, roomList: true })}
    onAdvanced={(draft) => onRoute({ view: 'new', draft: draft ?? null, roomList: true })} />
  if (route.view === 'sound') return <SoundPage key={route.id} gameId={gameId} id={route.id} godotImportRequired={route.godotImportRequired} onBack={home} />
  if (route.view === 'new') {
    const alternative = route.alternative
    return <NewAsset gameId={gameId} draft={route.draft} seed={route.seed} alternative={alternative} initialKind={initialKind}
      leaveGuard={leaveGuard} doorFrame={alternative ? undefined : doorFrame} backLabel={alternative ? '기존 에셋으로 돌아가기' : backLabel}
      onBack={alternative ? () => onRoute({ view: 'make', char: alternative.name, fromRoom, roomList }) : back}
      onOpen={(char, notice) => onRoute({ view: 'make', char, notice, fromRoom, roomList })} />
  }
  if (route.view === 'make') return <AssetPage key={route.char} gameId={gameId} char={route.char} notice={route.notice ?? null} onBack={back} backLabel={backLabel} onDeleted={back} initialRoomTool={route.initialRoomTool} onNewRoomAsset={newRoomAsset} onOpenMaterial={openMaterial} onOpenSettings={onOpenSettings}
    onNewAssetName={(kind) => onRoute({ view: 'new', draft: null, alternative: { name: route.char, kind }, fromRoom, roomList })}
    onEdit={() => onRoute({ view: 'new', draft: route.char, fromRoom, roomList })} onRegistered={(name, completion) => onRoute({ view: 'registered', name, location: null, completion, fromRoom, roomList })} />
  if (route.view === 'registered') return <AssetsTab gameId={gameId} initialCharacter={route.name} initialLocation={route.location} initialRequestMotion={route.requestMotion} onRequestOpened={onRequestOpened} registrationMigrated={route.completion === 'migration'}
    onGym={onGym} onOpenSettings={onOpenSettings} onLibrary={back} backLabel={backLabel} initialRoomTool={route.initialRoomTool} onNewRoomAsset={newRoomAsset} onMake={(char, registered) => registered ? openMaterial(char, true) : onRoute({ view: 'make', char, fromRoom, roomList })} onNew={(seed) => onRoute({ view: 'new', draft: null, seed })} />
  return <AssetsHome gameId={gameId} onNew={() => onRoute({ view: 'new', draft: null })} onMake={(char) => onRoute({ view: 'make', char })}
    onDraft={(char) => onRoute({ view: 'new', draft: char })} onRegistered={(name) => onRoute({ view: 'registered', name, location: null })} onSound={(id, godotImportRequired) => onRoute({ view: 'sound', id, godotImportRequired })} onOpenSettings={onOpenSettings} memory={memory} />
}
