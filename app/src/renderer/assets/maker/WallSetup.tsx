import type { WallSettings } from '../../../shared/maker/wall'

export function WallFields({ wall, onChange }: { wall: WallSettings; onChange: (wall: WallSettings) => void }) {
  return <div className="na-row">
    <label className="na-field"><span className="na-label">벽 높이</span>
      <select className="input" value={wall.height} onChange={(e) => onChange({ ...wall, height: Number(e.target.value) })}>
        {[1, 2, 3, 4].map((height) => <option value={height} key={height}>{height}칸</option>)}
      </select>
    </label>
    <label className="na-field"><span className="na-label">벽 조각</span>
      <select className="input" value={wall.layout} onChange={(e) => onChange({ ...wall, layout: e.target.value === '10' ? 10 : 6 })}>
        <option value={6}>6장</option><option value={10}>10장</option>
      </select>
    </label>
  </div>
}
