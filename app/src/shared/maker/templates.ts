// Identifiers and names of templates recorded in old character drafts.
const TEMPLATE_CARDS = [
  { id: 'human', label: '사람' },
  { id: 'small', label: '소인' },
  { id: 'giant', label: '거인' },
  { id: 'quadruped', label: '네발 동물' },
  { id: 'spider', label: '거미' },
  { id: 'limbless', label: '팔다리 없음' },
  { id: 'empty', label: '빈 뼈대' },
] as const

export type TemplateId = (typeof TEMPLATE_CARDS)[number]['id']

export const TEMPLATE_IDS: readonly TemplateId[] = TEMPLATE_CARDS.map((t) => t.id)

export function templateById(id: string): (typeof TEMPLATE_CARDS)[number] | null {
  return TEMPLATE_CARDS.find((t) => t.id === id) ?? null
}
