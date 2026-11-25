/** Keyboard hint, e.g. <Keycap>Shift+R</Keycap>. `hidden`: shown, but left out of the accessible name (a button's shortcut). */
export function Keycap({ children, hidden = false }: { children: string; hidden?: boolean }) {
  return <kbd className="keycap" aria-hidden={hidden || undefined}>{children}</kbd>
}
