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
  return <section className="review-section mk-human-check" aria-label="사람이 볼 것 (선택)">
    <h2 className="side-panel-title">사람이 볼 것 (선택)</h2>
    {review.problem ? <p className="caption">사람이 볼 것을 읽을 수 없음: {review.problem}</p> : <>
      <p className="caption">답하지 않아도 확정할 수 있습니다. 이상함을 고르면 다시 요청의 고칠 점에 들어갑니다.</p>
      {review.stale && <p className="caption">이 목록을 쓴 뒤 그림이 바뀌었습니다</p>}
      <ul>{review.items.map(item => <li key={item.id}>
        <strong>{item.what}</strong>
        <p className="caption">{item.why}</p>
        {item.where.map((location, index) => {
          const id = `human-check/${item.id}/${index}`
          return <div key={id} className="mk-human-check-location">
            <span className="caption">{humanCheckLocation(location, { candidates })}</span>
            {'frames' in location
              ? onFrame && [...new Set(location.frames)].map(frame =>
                <Button key={frame} className="mk-human-check-frame" aria-label={`${frame}번 프레임 보기`} onClick={() => onFrame(frame)}>{frame}</Button>)
              : onBox && !review.stale && location.box && location.image === '04-touch/base.png' &&
                <Button pressed={locationSelected === id} onClick={() => onBox(id, location)}>위치 보기</Button>}
          </div>
        })}
        <div className="mk-human-check-actions">
          <Button pressed={choices[item.id] === 'ok'} onClick={() => onChoose(item.id, 'ok')}>괜찮음</Button>
          <Button pressed={choices[item.id] === 'odd'} onClick={() => onChoose(item.id, 'odd')}>이상함</Button>
          <span className="caption">{choices[item.id] === 'ok' ? '괜찮음으로 표시함'
            : choices[item.id] === 'odd' ? '이상함으로 표시함' : ''}</span>
        </div>
      </li>)}</ul>
    </>}
  </section>
}

export function HumanCheckRedoNote({ count }: { count: number }) {
  return <div className="mk-human-check-redo-note">
    <p className="caption" aria-hidden={count > 0}>이상함으로 표시한 항목 없음</p>
    <p className="caption" aria-hidden={count === 0}>이상함 {count}개가 다시 요청 이유에 함께 들어갑니다</p>
  </div>
}
