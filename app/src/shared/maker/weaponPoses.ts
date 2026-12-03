import { WEAPON_POSES, WEAPON_POSE_ANGLES, type WeaponPoint } from '../weapon'

export function weaponPoseReferences(size: number, rgba: Uint8Array, grip: WeaponPoint) {
  let length = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rgba[(y * size + x) * 4 + 3] === 255) length = Math.max(length, Math.hypot(x - grip[0], y - grip[1]))
    }
  }
  if (length === 0) throw new Error('아이콘에서 무기 길이를 읽을 수 없습니다.')
  const directions = WEAPON_POSES.map(pose => {
    const angle = WEAPON_POSE_ANGLES[pose] * Math.PI / 180
    return { pose, x: Math.cos(angle), y: -Math.sin(angle) }
  })
  const limit = (size - 1) / Math.max(...directions.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]))
  if (length > limit) {
    throw new Error(`세운 자세에서 무기 길이가 약 ${limit.toFixed(1)}px을 넘어 칸에 들어가지 않습니다. 아이콘 크기를 키우거나 무기를 짧게 그리세요.`)
  }
  return directions.map(({ pose, x, y }) => {
    const dx = x * length
    const dy = y * length
    const start: WeaponPoint = [(size - 1 - dx) / 2, (size - 1 - dy) / 2]
    const end: WeaponPoint = [start[0] + dx, start[1] + dy]
    return { pose, start, end }
  })
}
