export const TOPICS = [
  { id: 'start', label: '화면 둘러보기' },
  { id: 'make', label: '그림 만들기' },
  { id: 'room', label: '방 연결 안내' },
  { id: 'motion', label: '동작 확인·추가' },
  { id: 'skill', label: '이펙트와 스킬' },
  { id: 'gym', label: '타격감 다듬기' },
  { id: 'ai', label: 'AI와 연결하기' },
  { id: 'help', label: '막혔을 때' }
] as const
export type TopicId = (typeof TOPICS)[number]['id']
