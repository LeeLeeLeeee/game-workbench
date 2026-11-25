import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { useId } from 'react'
import { Keycap } from './Keycap'

export type ButtonVariant = 'primary' | 'ghost' | 'icon' | 'segment' | 'text'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** React 19 passes `ref` as a prop; it reaches the <button> through `rest`. */
  ref?: Ref<HTMLButtonElement>
  /** primary = the one white CTA per screen; ghost = pearl outline; icon = 32px circle (needs aria-label);
   *  segment = borderless toggle (4배/6배); text = plain row-like button (게임 추가, 새 항목). */
  variant?: ButtonVariant
  /** Leading 16–18px icon. */
  icon?: ReactNode
  /** Keycap shown before the label, e.g. `R`, `Shift+R`, `G`. */
  keycap?: string
  /** Keycap after the label (ux-redesign: `게임에 넣기 Enter`, `다시 요청 R`); kept out of the button's name, given as its shortcut. */
  keycapAfter?: string
  /** Ghost with white 13px label (the main action inside a card, e.g. 좋음 / 수정 필요 in the asset judgment card). */
  bright?: boolean
  /** Toggle state → aria-pressed; pressed buttons get the graphite fill. */
  pressed?: boolean
  /** When disabled, the 12px caption under the button saying when it turns on (plan rule). */
  disabledReason?: string | null
}

/** Pill button matching Main/Gym/Status artboards. */
export function Button({
  variant = 'ghost',
  icon,
  keycap,
  keycapAfter,
  bright,
  pressed,
  disabledReason,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const reasonId = useId()
  const showReason = Boolean(disabled && disabledReason)
  const classes = ['btn', `btn-${variant}`]
  if (keycap) classes.push('has-key')
  if (bright) classes.push('bright')
  if (className) classes.push(className)

  const button = (
    <button
      type={type}
      className={classes.join(' ')}
      disabled={disabled}
      aria-pressed={pressed}
      aria-describedby={showReason ? reasonId : undefined}
      aria-keyshortcuts={keycapAfter}
      {...rest}
    >
      {keycap && <Keycap>{keycap}</Keycap>}
      {icon}
      {children}
      {keycapAfter && <Keycap hidden>{keycapAfter}</Keycap>}
    </button>
  )
  if (!showReason) return button
  return (
    <span className="btn-wrap">
      {button}
      <span id={reasonId} className="caption">
        {disabledReason}
      </span>
    </span>
  )
}
