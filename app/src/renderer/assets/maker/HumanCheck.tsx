import { humanCheckLocation, type HumanCheckChoices, type HumanCheckLocation, type HumanCheckView } from '../../../shared/humanCheck'
import { Button } from '../../ui'
import './maker.css'

export function HumanCheck({ review, choices, onChoose, onFrame, onBox, locationSelected, candidates }: {
  review: HumanCheckView
  choices: HumanCheckChoices
  onChoose: (id: string, choice: 'ok' | 'odd') => void
  onFrame?: (frame: number) => void
  onBox?: (id: string, location: Extract<HumanCheckLocation, { image: string }>) => void
  locationSelected?: string
  candidates?: readonly string[]
}) {
  return <section className="review-section mk-human-check" aria-label="확인 항목 · 선택">
    <h2 className="side-panel-title">확인 항목 · 선택</h2>
    {review.problem ? <p className="caption">확인 항목 읽기 실패 · {review.problem}</p> : <>
      {review.stale && <p className="caption">그림 변경됨</p>}
      <ul>{review.items.map(item => <li key={item.id}>
        <strong>{item.what}</strong>
        <p className="caption">{item.why}</p>
        {item.where.map((location, index) => {
          const id = `human-check/${item.id}/${index}`
          return <div key={id} className="mk-human-check-location">
            <span className="caption">{humanCheckLocation(location, { candidates })}</span>
            {'frames' in location
              ? onFrame && [...new Set(location.frames)].map(frame =>
                <Button style={{ minHeight: 36 }} key={frame} className="mk-human-check-frame" aria-label={`${frame}번 프레임 보기`} onClick={() => onFrame(frame)}>{frame}</Button>)
              : onBox && !review.stale && location.box && location.image === '04-touch/base.png' &&
                <Button style={{ minHeight: 36 }} pressed={locationSelected === id} onClick={() => onBox(id, location)}>위치 보기<span aria-hidden="true" style={{ visibility: locationSelected === id ? 'visible' : 'hidden', whiteSpace: 'nowrap' }}> · 고름</span></Button>}
          </div>
        })}
        <div className="mk-human-check-actions">
          <Button style={{ minHeight: 36 }} pressed={choices[item.id] === 'ok'} onClick={() => onChoose(item.id, 'ok')}>괜찮음<span aria-hidden="true" style={{ visibility: choices[item.id] === 'ok' ? 'visible' : 'hidden', whiteSpace: 'nowrap' }}> · 고름</span></Button>
          <Button style={{ minHeight: 36 }} pressed={choices[item.id] === 'odd'} onClick={() => onChoose(item.id, 'odd')}>이상함<span aria-hidden="true" style={{ visibility: choices[item.id] === 'odd' ? 'visible' : 'hidden', whiteSpace: 'nowrap' }}> · 고름</span></Button>
        </div>
      </li>)}</ul>
    </>}
  </section>
}

export function HumanCheckRedoNote({ count }: { count: number }) {
  return <div className="mk-human-check-redo-note">
    <p className="caption">다시 요청에 보낼 이상함 {count}개</p>
  </div>
}
