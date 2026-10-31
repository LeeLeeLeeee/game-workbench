/** Keyboard hint, e.g. <Keycap>Shift+R</Keycap>. */
export function Keycap({ children }: { children: string }) {
  return <kbd className="keycap">{children}</kbd>
}
