export interface MapCompatibility {
  maps: number[]
  missing?: true
  problem?: string
}

export function mapCompatibilityWarning(version: unknown, compatibility: MapCompatibility): string | undefined {
  if ((version !== 2 && version !== 3) || compatibility.maps.includes(version)) return undefined
  const warning = '이 게임은 아직 앱의 방 형식을 읽지 않아 벽·빛·통행이 실제 게임에 나오지 않습니다'
  return compatibility.problem ? `${warning}. ${compatibility.problem}` : warning
}
