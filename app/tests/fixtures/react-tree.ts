import { isValidElement, type ReactElement } from 'react'

export type Element = ReactElement<Record<string, unknown>>
/** What to walk into below an element; its children unless a test shows more of it. */
type Inside = (element: Element) => unknown
const children: Inside = (element) => element.props.children

/** Every element a component returned, in order, without rendering the components inside. */
export function elements(root: unknown, inside: Inside = children): Element[] {
  if (Array.isArray(root)) return root.flatMap((child: unknown) => elements(child, inside))
  return isValidElement<Record<string, unknown>>(root) ? [root, ...elements(inside(root), inside)] : []
}

export function textOf(root: unknown, inside: Inside = children): string {
  if (Array.isArray(root)) return root.map((child: unknown) => textOf(child, inside)).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(inside(root), inside)
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}
