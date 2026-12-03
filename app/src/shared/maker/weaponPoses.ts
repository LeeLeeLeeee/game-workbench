import { WEAPON_POSES, WEAPON_POSE_ANGLES, type WeaponPoint } from '../weapon'

export function weaponPoseReferences(size: number, rgba: Uint8Array, grip: WeaponPoint) {
  let length = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rgba[(y * size + x) * 4 + 3] === 255) length = Math.max(length, Math.hypot(x - grip[0], y - grip[1]))
    }
  }
  if (length === 0) throw new Error('아이콘에서 무기 길이를 읽을 수 없습니다.')
  return WEAPON_POSES.map(pose => {
    const angle = WEAPON_POSE_ANGLES[pose] * Math.PI / 180
    const dx = Math.cos(angle) * length
    const dy = -Math.sin(angle) * length
    if (Math.max(Math.abs(dx), Math.abs(dy)) > size - 1) {
      throw new Error('아이콘의 잡는 점에서 끝까지의 길이가 자세 칸보다 깁니다. 잡는 점을 다시 확인하세요.')
    }
    const start: WeaponPoint = [(size - 1 - dx) / 2, (size - 1 - dy) / 2]
    const end: WeaponPoint = [start[0] + dx, start[1] + dy]
    return { pose, start, end }
  })
}
