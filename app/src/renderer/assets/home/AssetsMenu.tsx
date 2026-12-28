import { AssetsTab, type AssetLocation, type RequestMotion } from '../AssetsTab'
import { GameMapScreen } from './GameMapScreen'
import { GameScreenEditor } from './GameScreenEditor'
import { NewRoom, useQuickRoomDrafts } from './RoomList'
import { AssetPage } from './AssetPage'
import { AssetsHome, type ListMemory } from './AssetsHome'
import { NewAsset, type NewAssetLeaveGuard, type RoomFormSeed } from './NewAsset'
import type { UiSet } from '../../../shared/screenUi'
import type { InitialRoomTool, RoomAssetRequest } from '../maker/RoomEditor'
import { SoundPage } from '../sound/SoundPage'
import { MigrationScreen } from '../aixel/MigrationScreen'
import { AixelImport } from '../aixel/AixelImport'

type RoomAssetContext = RoomAssetRequest & { registered: boolean }

/** Where 에셋 is: the list, 새 에셋 (or a draft), one made asset, or a registered asset's player. */
export type AssetsRoute =
  | { view: 'home' }
  /** 게임 지도, on a room and its door. */
  | { view: 'rooms'; at?: { room: string; door?: string } }
  /** 게임 검사, which is its own menu: the app opens it. */
  | { view: 'check' }
  | { view: 'game-screen'; roomList: true; ui?: UiSet['aixel'] }
  | { view: 'new-room'; roomList: true }
  | { view: 'new'; draft: string | null; alternative?: string; roomSeed?: RoomFormSeed; fromRoom?: RoomAssetContext; roomList?: true }
  /** `notice`: what 새 에셋 has to say on arrival (e.g. why the agent did not start). */
  | { view: 'make'; char: string; fromTodo?: true; fromCheck?: true; notice?: string | null; fromRoom?: RoomAssetContext; initialRoomTool?: InitialRoomTool; roomList?: true }
  /** `newSkill`: opens the motions for a new skill once; the stage clears it. `unused`: only those without a skill or a state. */
  | { view: 'registered'; name: string; newSkill?: { current: boolean; unused?: true }; location: AssetLocation | null; completion?: 'migration'; fromCheck?: true; fromRoom?: RoomAssetContext; initialRoomTool?: InitialRoomTool; roomList?: true }
  | { view: 'migration'; returnTo: AssetsRoute }
  | { view: 'sound'; id: string; godotImportRequired?: boolean }
  /** aixel에서 가져오기: `returnTo` is the screen it was opened from. */
  | { view: 'aixel-import'; focus: string | null; requestedVersion?: number; library?: string; returnTo: AssetsRoute; fromLabel: string; backLabel: string }

/** W99 g3 (s2-F10): where 「aixel에서 가져오기」 goes back to: a registered asset keeps the motion, cut and side tab it showed. */
export function importReturn(route: AssetsRoute, at: AssetLocation | undefined): AssetsRoute {
  return at && route.view === 'registered' ? { ...route, name: at.name, location: at } : route
}

/** 에셋 (2026-11-14): 에셋 목록 → 에셋 한 장 · 새 에셋 · 등록 에셋. */
export function AssetsMenu({ gameId, route, onRoute, onGym, onOpenSettings, onSkills, onOpenSkill, onRequestMotion, memory, leaveGuard, onRoomShown, onBackToTodo, onBackToExport, onImportBusy }: {
  leaveGuard?: NewAssetLeaveGuard
  /** A registered room opened outside the room list (the app reopened on it). */
  onRoomShown?: () => void
  onBackToTodo?: () => void
  onBackToExport?: () => void
  onImportBusy?: (busy: boolean) => void
  gameId: string; route: AssetsRoute; onRoute: (route: AssetsRoute) => void
  /** The list's search, filter and last card (kept by App across these screens). */
  memory: ListMemory
  /** `palette`: the settings window opens on its 게임 팔레트 tab (PaletteCard's 게임 팔레트 설정). */
  onGym: (location: AssetLocation) => void; onOpenSettings: (tab?: 'palette' | 'assetFolder') => void; onSkills?: () => void
  /** A skill opened from a character's stage. */
  onOpenSkill?: (id: string, character: string) => void
  onRequestMotion?: RequestMotion
}) {
  const quickRoomDrafts = useQuickRoomDrafts()
  const home = (): void => onRoute({ view: 'home' })
  const rooms = (): void => onRoute({ view: 'rooms' })
  const roomList = 'roomList' in route ? route.roomList : undefined
  const fromRoom = 'fromRoom' in route ? route.fromRoom : undefined
  const fromTodo = route.view === 'make' && route.fromTodo && onBackToTodo
  const fromCheck = 'fromCheck' in route && route.fromCheck
  const backLabel = onBackToExport ? '내보내기로 돌아가기' : fromTodo ? '할 일로 돌아가기' : fromCheck ? '게임 검사' : fromRoom ? '방 편집으로 돌아가기' : roomList ? '게임 지도' : undefined
  const back = onBackToExport || fromTodo || (fromCheck ? () => onRoute({ view: 'check' }) : fromRoom ? () => onRoute(fromRoom.registered
    ? { view: 'registered', name: fromRoom.room, location: null, initialRoomTool: fromRoom.tool, roomList }
    : { view: 'make', char: fromRoom.room, initialRoomTool: fromRoom.tool, roomList }) : roomList ? rooms : home)
  const newRoomAsset = (request: RoomAssetRequest): void => {
    const returnTo = route.view === 'registered' || route.view === 'make' ? { ...route, initialRoomTool: request.tool } : route
    onRoute({ view: 'aixel-import', focus: null, returnTo, backLabel: '방 편집으로 돌아가기',
      fromLabel: request.tool === 'wall' ? '벽 세트를 aixel에서 만들어 가져오세요.' : '문틀 소품을 aixel에서 만들어 가져오세요.' })
  }
  // `initialRoomTool`: a room opened from another room's exit opens on its 출구 tool.
  const openMaterial = (name: string, registered?: boolean, initialRoomTool?: RoomAssetRequest['tool']): void => onRoute(registered
    ? { view: 'registered', name, location: null, initialRoomTool } : { view: 'make', char: name, initialRoomTool })
  const aixelImport = (focus: string | null, fromLabel: string, backTo: string, at?: AssetLocation): void =>
    onRoute({ view: 'aixel-import', focus, returnTo: importReturn(route, at), fromLabel, backLabel: backTo })
  const openRoom = (row: { name: string; registered: boolean; draft?: boolean }, notice?: string, initialRoomTool?: InitialRoomTool): void => onRoute(row.registered ? { view: 'registered', name: row.name, location: null, roomList: true, initialRoomTool }
    : row.draft ? { view: 'new', draft: row.name, roomList: true } : { view: 'make', char: row.name, notice, roomList: true, initialRoomTool })
  if (route.view === 'rooms') return <GameMapScreen key={gameId} gameId={gameId} startAt={route.at} onOpen={openRoom} onCreate={() => onRoute({ view: 'new-room', roomList: true })}
    onCharacter={(name) => onRoute({ view: 'registered', name, location: null, roomList: true })}
    onGameScreen={() => onRoute({ view: 'game-screen', roomList: true })} />
  if (route.view === 'game-screen') return <GameScreenEditor initialUi={route.ui} key={gameId} gameId={gameId} onBack={rooms} onOpen={openRoom} />
  if (route.view === 'new-room') return <NewRoom key={gameId} gameId={gameId} onPickPalette={() => onOpenSettings('palette')} onBack={rooms}
    onImport={() => aixelImport(null, '방에 쓸 재료를 가져오세요.', '새 방으로 돌아가기')}
    onOpen={openRoom}
    onAdvanced={(roomSeed, draft) => onRoute({ view: 'new', draft: draft ?? null, roomSeed, roomList: true })} />
  if (route.view === 'aixel-import') return <AixelImport key={gameId} gameId={gameId} focus={route.focus} requestedVersion={route.requestedVersion} library={route.library} onBusy={onImportBusy} onRooms={onBackToExport ? undefined : rooms} onSkills={onSkills}
    onNewSkill={onBackToExport ? undefined : name => onRoute({ view: 'registered', name, location: null, newSkill: { current: true, unused: true } })}
    onGameScreen={ui => onRoute({ view: 'game-screen', roomList: true, ui })}
    onBackground={(room, background) => openRoom({ name: room.name, registered: room.inGame }, undefined, { background })}
    from={{ label: route.fromLabel, back: route.backLabel, onBack: () => onRoute(route.returnTo) }} />
  const openMigration = (): void => onRoute({ view: 'migration', returnTo: route })
  if (route.view === 'migration') return <MigrationScreen key={gameId} gameId={gameId} onBack={() => onRoute(route.returnTo)} />
  if (route.view === 'sound') return <SoundPage key={route.id} gameId={gameId} id={route.id} godotImportRequired={route.godotImportRequired} onBack={home} />
  if (route.view === 'new') {
    const alternative = route.alternative
    return <NewAsset gameId={gameId} draft={route.draft} alternative={alternative} roomSeed={route.roomSeed}
      leaveGuard={leaveGuard} onPickPalette={() => onOpenSettings('palette')} backLabel={alternative ? '기존 에셋으로 돌아가기' : backLabel}
      onBack={alternative ? () => onRoute({ view: 'make', char: alternative, fromRoom, roomList }) : back}
      onOpen={(char, notice) => {
        if (quickRoomDrafts.get(gameId)?.created === char) quickRoomDrafts.delete(gameId)
        onRoute({ view: 'make', char, notice, fromRoom, roomList })
      }} />
  }
  if (route.view === 'make') return <AssetPage key={route.char} gameId={gameId} char={route.char} notice={route.notice ?? null} onBack={back} backLabel={backLabel} onDeleted={back} initialRoomTool={route.initialRoomTool} onNewRoomAsset={newRoomAsset} onOpenMaterial={openMaterial} onOpenSettings={onOpenSettings} onMigration={openMigration}
    onAixelImport={(focus, title) => aixelImport(focus, '제작 화면에서 열었습니다', `「${title}」 제작 화면으로 돌아가기`)}
    onNewAssetName={() => onRoute({ view: 'new', draft: null, alternative: route.char, fromRoom, roomList })}
    onEdit={() => onRoute({ view: 'new', draft: route.char, fromRoom, roomList })} onRegistered={(name, completion) => onRoute({ view: 'registered', name, location: null, completion, fromRoom, roomList })} />
  if (route.view === 'registered') return <AssetsTab key={route.name} gameId={gameId} rememberSelection={!onBackToExport} initialCharacter={route.name} newSkill={route.newSkill} initialLocation={route.location} registrationMigrated={route.completion === 'migration'}
    onGym={onGym} onOpenSettings={onOpenSettings} onLibrary={back} backLabel={backLabel} initialRoomTool={route.initialRoomTool} onNewRoomAsset={newRoomAsset} onMake={(char, registered, initialRoomTool) => registered ? openMaterial(char, true, initialRoomTool) : onRoute({ view: 'make', char, fromRoom, roomList, initialRoomTool })}
    onMigration={openMigration} onShowCharacter={(name) => onRoute({ ...route, name, location: null })} onOpenSkill={onOpenSkill} onRequestMotion={onRequestMotion} onAixelImport={(focus, at) => aixelImport(focus, '등록 화면에서 열었습니다', '에셋으로 돌아가기', at)} onRoomShown={roomList ? undefined : onRoomShown} />
  return <AssetsHome gameId={gameId} onMake={(char) => onRoute({ view: 'make', char })}
    onDraft={(char) => onRoute({ view: 'new', draft: char })} onRegistered={(name) => onRoute({ view: 'registered', name, location: null })} onSound={(id, godotImportRequired) => onRoute({ view: 'sound', id, godotImportRequired })} onOpenSettings={onOpenSettings} onMigration={openMigration} memory={memory}
    onAixelImport={(focus) => aixelImport(focus, '에셋 목록에서 열었습니다', '에셋 목록으로 돌아가기')} />
}
