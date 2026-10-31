import type { HTMLAttributes, ReactNode } from 'react'

interface CardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode
}

/**
 * Charcoal surface, radius 8px, padding 20px 24px, column with 16px gap. Override with style when an artboard differs.
 * A `section`: needs aria-label or aria-labelledby.
 */
export function Card({ className, children, ...rest }: CardProps) {
  return (
    <section className={className ? `card ${className}` : 'card'} {...rest}>
      {children}
    </section>
  )
}
