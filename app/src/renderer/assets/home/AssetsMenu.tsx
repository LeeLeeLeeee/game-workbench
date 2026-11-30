import { AssetsTab, type AssetLocation } from '../AssetsTab'
import { AssetPage } from './AssetPage'
import { AssetsHome, type ListMemory } from './AssetsHome'
import { NewAsset, type NewAssetSeed } from './NewAsset'
import type { DoorFrameRequest } from '../maker/RoomEditor'
import { SoundPage } from '../sound/SoundPage'

type DoorFrameContext = DoorFrameRequest & { registered: boolean }

/** Where 에셋 is: the list, 새 에셋 (or a draft), one made asset, or a registered asset's player. */
export type AssetsRoute =
  | { view: 'home' }
  | { view: 'new'; draft: string | null; seed?: NewAssetSeed; doorFrame?: DoorFrameContext }
  /** `notice`: what 새 에셋 has to say on arrival (e.g. why the agent did not start). */
  | { view: 'make'; char: string; notice?: string | null; doorFrame?: DoorFrameContext; initialRoomTool?: 'exit' }
  | { view: 'registered'; name: string; location: AssetLocation | null; completion?: 'migration'; doorFrame?: DoorFrameContext; initialRoomTool?: 'exit' }
  | { view: 'sound'; id: string }

/** 에셋 (2026-11-14): 에셋 목록 → 에셋 한 장 · 새 에셋 · 등록 에셋. */
export function AssetsMenu({ gameId, route, onRoute, onGym, onOpenSettings, memory }: {
  gameId: string; route: AssetsRoute; onRoute: (route: AssetsRoute) => void
  /** The list's search, filter and last card (kept by App across these screens). */
  memory: ListMemory
  /** `palette`: the settings window opens on its 게임 팔레트 tab (PaletteCard's 게임 팔레트 설정). */
  onGym: (location: AssetLocation) => void; onOpenSettings: (tab?: 'palette') => void
}) {
  const home = (): void => onRoute({ view: 'home' })
  const doorFrame = 'doorFrame' in route ? route.doorFrame : undefined
  const backLabel = doorFrame ? '방 편집으로 돌아가기' : undefined
  const back = doorFrame ? () => onRoute(doorFrame.registered
    ? { view: 'registered', name: doorFrame.room, location: null, initialRoomTool: 'exit' }
    : { view: 'make', char: doorFrame.room, initialRoomTool: 'exit' }) : home
  const newProp = (request: DoorFrameRequest): void => onRoute({ view: 'new', draft: null,
    doorFrame: { ...request, registered: route.view === 'registered' && route.name === request.room } })
  if (route.view === 'sound') return <SoundPage key={route.id} gameId={gameId} id={route.id} onBack={home} />
  if (route.view === 'new') return <NewAsset gameId={gameId} draft={route.draft} seed={route.seed} initialKind={doorFrame ? 'prop' : undefined} doorFrame={doorFrame} backLabel={backLabel} onBack={back} onOpen={(char, notice) => onRoute({ view: 'make', char, notice, doorFrame })} />
  if (route.view === 'make') return <AssetPage key={route.char} gameId={gameId} char={route.char} notice={route.notice ?? null} onBack={back} backLabel={backLabel} onDeleted={back} initialRoomTool={route.initialRoomTool} onNewProp={newProp} onOpenMaterial={(char) => onRoute({ view: 'make', char })} onOpenSettings={onOpenSettings}
    onEdit={() => onRoute({ view: 'new', draft: route.char, doorFrame })} onRegistered={(name, completion) => onRoute({ view: 'registered', name, location: null, completion, doorFrame })} />
  if (route.view === 'registered') return <AssetsTab gameId={gameId} initialCharacter={route.name} initialLocation={route.location} registrationMigrated={route.completion === 'migration'}
    onGym={onGym} onOpenSettings={onOpenSettings} onLibrary={back} backLabel={backLabel} initialRoomTool={route.initialRoomTool} onNewProp={newProp} onMake={(char) => onRoute({ view: 'make', char, doorFrame })} onNew={(seed) => onRoute({ view: 'new', draft: null, seed })} />
  return <AssetsHome gameId={gameId} onNew={() => onRoute({ view: 'new', draft: null })} onMake={(char) => onRoute({ view: 'make', char })}
    onDraft={(char) => onRoute({ view: 'new', draft: char })} onRegistered={(name) => onRoute({ view: 'registered', name, location: null })} onSound={(id) => onRoute({ view: 'sound', id })} onOpenSettings={onOpenSettings} memory={memory} />
}
