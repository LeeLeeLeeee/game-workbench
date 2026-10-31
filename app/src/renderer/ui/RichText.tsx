import type { RichText as RichTextValue } from '../../shared/types'

/** Renders a view-model RichText; mono parts use the monospace stack. */
export function RichText({ value }: { value: RichTextValue }) {
  return (
    <>
      {value.map((part, i) =>
        part.mono ? (
          <span key={i} className="mono">
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  )
}
