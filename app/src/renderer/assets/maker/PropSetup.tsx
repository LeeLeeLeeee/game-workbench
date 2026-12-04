import { useId, useState } from 'react'
import type { CharacterSizeReference } from '../../../shared/contracts/maker'
import { type CameraView } from '../../../shared/maker/kinds'
import { isPropSettings, propCanvas, propDiamond, type PropSettings } from '../../../shared/maker/prop'
import { imageRequestTooLarge } from '../../../shared/maker/requests'

export function PropGuide({ prop, camera, characters = [], image, ground }: {
  prop: PropSettings; camera: CameraView; characters?: CharacterSizeReference[]; image?: string; ground?: number
}) {
  const id = useId()
  const [name, setName] = useState('')
  const registered = characters.find((character) => character.name === name) ?? characters[0]
  const valid = isPropSettings(prop)
  const [width, height] = valid ? propCanvas(prop) : [0, 0]
  const quarter = (prop.view ?? camera) === 'quarter'
  const groundY = ground ?? height
  const characterX = width + prop.tileSize / 2
  const characterY = groundY - (registered?.height ?? 0)
  const top = Math.min(0, characterY)
  const right = registered ? characterX + registered.width : width
  return <div className="mk-prop-preview">
    {!image && valid && imageRequestTooLarge({ cols: width, rows: height }) && <p role="alert" className="mk-message">한 번에 만들 수 있는 크기를 넘었습니다. 칸 수나 위로 솟는 높이를 줄이세요.</p>}
    {!image && <p>한 칸 {prop.tileSize}px · 그림 {valid ? `${width}×${height}px` : '—'}</p>}
    {valid && <svg role="img" aria-label={image ? '등록 캐릭터와 프롭 크기 비교' : '차지하는 칸과 바닥선'}
      viewBox={`-1 ${top - 1} ${right + 2} ${height - top + 2}`} width={240} height={image ? 100 : 240}>
      {image ? <image href={image} width={width} height={height} /> : <>
        <defs><pattern id={`${id}-grid`} width={prop.tileSize} height={prop.tileSize} patternUnits="userSpaceOnUse"><path d={`M${prop.tileSize} 0H0V${prop.tileSize}`} fill="none" stroke="#8495a7" strokeWidth={0.25} /></pattern></defs>
        <rect width={width} height={height} fill="#fafafa" stroke="#888" />
        {quarter ? <polygon points={propDiamond(prop).map((p) => p.join(',')).join(' ')} fill="#dbeafe" /> : <rect y={prop.heightAllowance * prop.tileSize} width={width} height={height - prop.heightAllowance * prop.tileSize} fill="#dbeafe" />}
        <rect width={width} height={height} fill={`url(#${id}-grid)`} />
        {quarter && <polygon points={propDiamond(prop).map((p) => p.join(',')).join(' ')} fill="none" stroke="#2a6fdb" strokeWidth={0.5} />}
      </>}
      {registered && <image href={registered.image} x={characterX} y={characterY} width={registered.width} height={registered.height} />}
      <path d={`M0 ${groundY}H${right}`} stroke="#d02020" strokeWidth={0.5} />
    </svg>}
    {registered ? <label className="caption">비교할 등록 캐릭터{' '}
      <select className="input" value={registered.name} onChange={(e) => setName(e.target.value)}>
        {characters.map((character) => <option key={character.name} value={character.name}>{character.title} · {character.height}px</option>)}
      </select>
    </label> : <p className="caption">비교할 등록 캐릭터가 없습니다.</p>}
    {!image && <p className="caption">파란 부분은 차지하는 칸, 빨간 선은 바닥입니다.</p>}
  </div>
}
