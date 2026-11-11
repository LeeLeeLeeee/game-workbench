import './palette-colors.css'

/** Read-only reference colors; asset colors have separate pixel-highlighting controls. */
export function PaletteColors({ colors }: { colors: readonly string[] }) {
  return (
    <ul className="palette-colors" aria-label="기준 팔레트 색상">
      {colors.map((hex) => (
        <li key={hex}>
          <span className="palette-color" style={{ background: hex }} aria-hidden="true" />
          <code>{hex}</code>
        </li>
      ))}
    </ul>
  )
}
