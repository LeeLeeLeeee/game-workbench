import { expect, it } from 'vitest'
import { roomTurnLabel } from '../../src/renderer/assets/maker/RoomEditor'

// W99 g3 B15: 방 그림·높이를 고치는 동안 돌려 보던 방이 0°로 보이면, 임시라는 것과 돌아갈 방향을 글자로 둔다.
it('W99 g3: the turn line says a turned room shows 0° only while 방 그림 is edited, and the turn it goes back to', () => {
  expect(roomTurnLabel(1, 1, null)).toBe('방향 90°')
  expect(roomTurnLabel(0, 1, '방 그림')).toBe('방향 0° · 방 그림 편집 중 · 다른 도구에서 90°')
  expect(roomTurnLabel(0, 0, '높이')).toBe('방향 0°')
})
