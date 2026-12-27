import { useEffect, useState } from 'react'
import { AixelOpenButton } from '../../aixel/entry'

import type { RoomPropForm } from '../../../../shared/aixelOpen'

type Idea = { name: string; size: string; request: string; form: RoomPropForm }

function isIdea(value: unknown): value is Idea {
  if (!value || typeof value !== 'object') return false
  return 'name' in value && typeof value.name === 'string' &&
    'size' in value && typeof value.size === 'string' &&
    'request' in value && typeof value.request === 'string' && 'form' in value && !!value.form && typeof value.form === 'object'
}

export function RoomPropIdeas({ gameId, room, label }: { gameId: string; room: string; label: string }) {
  const [ideas, setIdeas] = useState<Idea[]>([])
  useEffect(() => {
    void window.wb.makerJson(gameId, room, '05-map/prop-ideas.json').then(data => {
      if (Array.isArray(data)) setIdeas(data.filter(isIdea))
    })
  }, [gameId, room])
  return <section className="review-fold">
    <strong>이 방에 어울리는 소품</strong>
    <p className="caption">비어 있는 곳에 어울리는 소품입니다. 이름을 눌러 요청을 살펴보세요. aixel에서 만든 뒤 게임에 가져와 방에 놓을 수 있습니다.</p>
    {ideas.map(({ name, size, request, form }) => <details key={name} className="review-fold">
      <summary>{name} · {size} 소품</summary>
      <p>{request}</p>
      <AixelOpenButton gameId={gameId} target={{ screen: 'new-prop', room: label, name, request, form }} label="aixel에서 만들기" />
    </details>)}
  </section>
}
