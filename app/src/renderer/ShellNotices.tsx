import { useEffect, useState } from 'react'
import { Button } from './ui'

export interface ShellNotice { id: string; text: string; role: 'alert' | 'status'; onClose: () => void }

/**
 * Rows between the top menu and the screen, so no button is ever under a notice. A row that comes or goes moves the whole screen, so while the
 * mouse is held (a room being dragged, a wall being painted) the rows stay as they are and change once it is let go.
 */
export function ShellNotices({ notices }: { notices: ShellNotice[] }) {
  const [held, setHeld] = useState(false)
  const [shown, setShown] = useState(notices)
  useEffect(() => { if (!held) setShown(notices) }, [held, notices])
  useEffect(() => {
    const hold = (): void => setHeld(true)
    // After the screen's own pointerup and click, which still read where things were.
    const release = (): void => { setTimeout(() => setHeld(false)) }
    // A native drag sends pointercancel as it starts and dragend when it is over.
    const ends = ['pointerup', 'dragend']
    window.addEventListener('pointerdown', hold, true)
    for (const end of ends) window.addEventListener(end, release, true)
    // The window's own: with capture it would hear every field that loses the focus.
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('pointerdown', hold, true)
      for (const end of ends) window.removeEventListener(end, release, true)
      window.removeEventListener('blur', release)
    }
  }, [])
  return shown.map(({ id, text, role, onClose }) => <p key={id} role={role} className="shell-notice">
    <span>{text}</span><Button variant="text" onClick={onClose}>닫기</Button></p>)
}
