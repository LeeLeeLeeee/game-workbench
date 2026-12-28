import { useEffect, useRef, useState } from 'react'
import { MAX_SPAWNS } from '../../../shared/maker/map'
import type { RoomPlacement, RoomSnapshot } from '../../../shared/maker/room'
import { roomAssetName, RoomThumb } from './RoomThumb'
import { setWaves, stopWaves, waveCells, waveSpots } from './waveEdit'
import './room-waves.css'

function NumberField({ label, value, step, change }: {
  label: string; value: number; step: number; change: (value: number) => void
}) {
  return <input aria-label={label} type="number" defaultValue={value} key={value} min={0} max={9999} step={step}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
    onBlur={({ currentTarget: field }) => {
      if (!field.value || !field.validity.valid) field.value = String(value)
      else if (value !== field.valueAsNumber) change(field.valueAsNumber)
    }} />
}

export function RoomWaveGrid({ map, room, wave, select, disabled, update, arrival }: {
  map: RoomPlacement; room: RoomSnapshot; wave: number; select: (wave: number | null) => void
  disabled: boolean; update: (map: RoomPlacement) => void; arrival: () => void
}) {
  const [notice, notify] = useState('')
  const [picked, pick] = useState<number | null>(null)
  const spots = waveSpots(map)
  const waits = map.waveWaitMs!.slice()
  const rows = waveCells(spots, waits)
  const selected = picked === null ? '' : rows[picked]?.[wave - 1]
  const counts = waits.map((_, i) => rows.filter(row => row[i]).length)
  const limit = spots[0].spawn.nextWhenLeft
  const current = useRef<HTMLTableCellElement>(null)
  useEffect(() => { void current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [wave, waits.length])
  const player = map.actors.find(a => a.tag === 'player')
  function save(column: number, left = limit) {
    if (rows.some(row => !row.some(Boolean))) return notify('각 자리에 한 마리는 남겨 주세요. 자리는 「놓기」에서 뺄 수 있어요.')
    if (rows.some(row => row.filter(Boolean).length > MAX_SPAWNS)) return notify('한 자리에 최대 30마리예요. 「놓기」에서 자리를 더 놓으세요.')
    notify('')
    pick(null)
    update(setWaves(map, waits, rows, left))
    select(column)
  }
  function add(copy: boolean) {
    waits.splice(wave, 0, copy ? waits[wave - 1] : 300)
    for (const row of rows) row.splice(wave, 0, copy ? row[wave - 1] : '')
    save(wave + 1)
  }
  function remove() {
    waits.splice(wave - 1, 1)
    for (const row of rows) row.splice(wave - 1, 1)
    save(Math.min(wave, waits.length))
  }
  return <fieldset disabled={disabled} className="room-wave-grid">
    <nav><button onClick={() => select(null)}>쓰러뜨리기 · 시간</button><strong>다음 무리</strong>
      <button onClick={arrival}>도착하기</button><small>방의 목표</small></nav>
    <div>
      <button title="무리를 나누기 전의 줄과 간격으로 돌아갑니다" onClick={() => { update(stopWaves(map)); select(null) }}>위치마다</button>
      <button aria-pressed="true">무리로 나누기</button>
      <select aria-label="다음 무리 조건" value={limit === undefined ? 'time' : 'left'}
        onChange={e => update(setWaves(map, waits, rows, e.target.value === 'left' ? 0 : undefined))}>
        <option value="left">남은 적이</option><option value="time">직전 등장부터</option>
      </select>
      {limit !== undefined && <><NumberField label="남은 적 수" step={1} value={limit} change={n => save(wave, n)} />마리 이하일 때</>} 쉬었다가 등장
    </div>
    <section>
      <table><thead><tr><th>등장 위치</th>
        {counts.map((count, i) => <th key={i} ref={wave === i + 1 ? current : undefined} data-current={wave === i + 1}>
          <button onClick={() => { pick(null); select(i + 1) }}>무리 {i + 1}<small>{count}마리</small></button></th>)}
      </tr></thead><tbody>
      {spots.map(({ order, at, spawn, asset }, r) => {
        const dx = at[0] - (player?.at[0] ?? 0), dy = at[1] - (player?.at[1] ?? 0)
        const side = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? '오른쪽' : '왼쪽' : dy > 0 ? '아래' : '위'
        return <tr key={order}><th title={at.join(', ')}><b>{r + 1}</b>{player ? side : '위치'}<small>{spawn.list.length}마리</small></th>
          {rows[r].map((name, i) => {
            const actor = room.actors[name]
            const title = roomAssetName(room, { kind: 'actor', name: name || asset }) + (name ? ' 고르기' : ' 넣기')
            return <td key={i} data-current={wave === i + 1}>
              <button type="button" aria-pressed={wave === i + 1 && picked === r} draggable={!!name} title={title} aria-label={`${r + 1}번 무리 ${i + 1} ${title}`}
                onDragStart={e => e.dataTransfer.setData('application/x-room-wave', `${r}:${i}`)}
                onDragOver={e => e.preventDefault()} onDrop={e => {
                  e.preventDefault()
                  const [from, col] = e.dataTransfer.getData('application/x-room-wave').split(':').map(Number)
                  if (from !== r) return notify('같은 자리의 다른 무리로 끌어 옮기세요.')
                  if (col === i || !rows[r][col]) return
                  rows[r][i] = rows[r][col]
                  rows[r][col] = name
                  save(i + 1)
                }} onClick={() => {
                  if (!name) {
                    rows[r][i] = asset
                    save(i + 1)
                  } else select(i + 1)
                  pick(r)
                }}>
                {actor?.image ? <RoomThumb image={actor.image} display={actor.display} size={44} bounds={actor.visibleBounds} /> : name || <span>＋</span>}
              </button>
            </td>
          })}
        </tr>
      })}
      </tbody><tfoot><tr><th>쉬는 시간 (초)</th>{waits.map((ms, i) => <td key={i} data-current={wave === i + 1}>
        <NumberField label={`무리 ${i + 1} 쉬는 시간 (초)`} value={ms / 1000} step={0.05} change={n => { waits[i] = Math.round(n * 1000); save(i + 1) }} />
      </td>)}</tr></tfoot></table>
    </section>
    <div><button onClick={() => add(false)}>＋ 무리 추가</button>
      <button onClick={() => add(true)}>무리 {wave} 복제</button>
      <button disabled={waits.length === 1} onClick={remove}>무리 {wave} 빼기</button>
      <small>{waits.length}무리 · 모두 {counts.reduce((a, b) => a + b, 0)}마리</small>
    </div>
    {picked !== null && selected && <div>
      <b>{picked + 1}</b>무리 {wave}
      <select aria-label="적 종류" value={selected} onChange={e => {
        rows[picked][wave - 1] = e.target.value
        save(wave)
        pick(picked)
      }}>
        {Object.keys(room.actors).filter(name => name === selected || (!room.actors[name].standin && !['portrait', 'player'].includes(room.actors[name].role ?? '')))
          .map(name => <option key={name} value={name}>{roomAssetName(room, { kind: 'actor', name })}</option>)}
      </select>
      <button onClick={() => { rows[picked][wave - 1] = ''; save(wave) }}>빼기</button>
    </div>}
    {(notice || !selected || counts.includes(0)) && <p role="status">{notice || (counts.includes(0) ? '빈 무리는 쉬는 시간도 건너뜁니다.' : '같은 줄에서 끌어 옮기세요. 그림을 고르면 종류를 바꾸거나 뺄 수 있어요.')}</p>}
    <p>한 자리에 한 마리씩 나와요. 더 필요하면 「놓기」에서 자리를 더 놓으세요.</p>
  </fieldset>
}
