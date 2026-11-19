/**
 * A turning circle (2026-11-18): something is happening now, such as an agent at work or a file loading. It takes the
 * text colour and size, and the words beside it say what is happening (screen readers read those, not the circle).
 */
export function Spinner() {
  return <span className="spinner" aria-hidden="true" />
}
