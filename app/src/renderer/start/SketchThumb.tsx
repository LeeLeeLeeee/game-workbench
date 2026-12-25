import type { PlannedSketch } from '../../shared/openRequest'

/** The plan's drawing of a room, as it was drawn. */
export function SketchThumb({ sketch: { size, blocks } }: { sketch: PlannedSketch }) {
  return <svg className="sketch-thumb" viewBox={`0 0 ${size[0]} ${size[1]}`} role="img" aria-label={`기획의 방 그림, 도형 ${blocks.length}개`}>
    {blocks.map(([x, y, width, height], index) => <rect key={index} x={x} y={y} width={width} height={height} />)}
  </svg>
}
