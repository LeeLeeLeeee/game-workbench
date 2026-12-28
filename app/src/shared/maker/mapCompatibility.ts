export const ROOM_LOADER_FEATURES = ['pictures', 'groundMotion', 'roomGoal', 'roomArrival', 'goalTime', 'task', 'waves', 'roomEffects', 'roomSound', 'threadSound', 'propLayers', 'propLight', 'timedProps', 'quarterFloor'] as const
export type RoomLoaderFeature = typeof ROOM_LOADER_FEATURES[number]

export interface MapCompatibility {
  ownRoomLoader?: { features: RoomLoaderFeature[] }
  maps: number[]
  missing?: true
  problem?: string
  /** The game has the app's add-on, whose room loader opens rooms (facing included) without game code. */
  roomLoader?: true
}

export function mapCompatibilityWarning(version: unknown, compatibility: MapCompatibility): string | undefined {
  if ((version !== 2 && version !== 3) || compatibility.maps.includes(version)) return undefined
  // With no marker, a game holding the app's add-on opens rooms with it, as registration already assumes.
  if (compatibility.missing && compatibility.roomLoader) return undefined
  const warning = '이 게임은 아직 앱의 방 형식을 읽지 않아 벽·빛·통행이 실제 게임에 나오지 않습니다'
  return compatibility.problem ? `${warning}. ${compatibility.problem}` : warning
}
