import { cloneElement, isValidElement, type ReactElement } from 'react'

export type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
export type Instance = { slots: Slot[]; alive: boolean }
export type Element = ReactElement<Record<string, unknown>>

interface DraftHooks {
  cursor: number
  active: Instance | null
  instances: Map<string, Instance>
  effects: (() => void)[]
  dirty: boolean
}

export function elements(root: unknown): Element[] {
  if (Array.isArray(root)) return root.flatMap((child: unknown) => elements(child))
  // 화면 머리 (ScreenHeader, mocked as <header>) holds its buttons in props (2026-11-25).
  return isValidElement<Record<string, unknown>>(root) ? [root, ...elements(root.props.children), ...elements(root.props.actions), ...elements(root.props.primary)] : []
}
export function textOf(root: unknown): string {
  if (Array.isArray(root)) return root.map(textOf).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(root.props.children)
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}

export function createDraftHarness(renderRoot: () => ReactElement, expand: ReadonlySet<unknown>, hooks: DraftHooks) {
  let tree: unknown

  function render(): void {
    const live = new Set<string>()
    const walk = (node: unknown, path: string): unknown => {
      if (Array.isArray(node)) return node.map((child, i) => walk(child, `${path}/${isValidElement(child) ? child.key ?? i : i}`))
      if (!isValidElement<Record<string, unknown>>(node)) return node
      if (expand.has(node.type)) {
        const key = `${path}/${typeof node.type === 'function' ? node.type.name : String(node.type)}/${node.key ?? ''}`
        live.add(key)
        let instance = hooks.instances.get(key)
        if (!instance) { instance = { slots: [], alive: true }; hooks.instances.set(key, instance) }
        hooks.active = instance; hooks.cursor = 0
        return walk((node.type as (props: Record<string, unknown>) => unknown)(node.props), `${key}/render`)
      }
      return cloneElement(node, {}, walk(node.props.children, `${path}/children`) as never)
    }
    for (let n = 0; n < 10; n++) {
      hooks.dirty = false; live.clear()
      tree = walk(renderRoot(), 'root')
      for (const [key, instance] of hooks.instances) {
        if (live.has(key)) continue
        instance.alive = false; for (const state of instance.slots) state.cleanup?.(); hooks.instances.delete(key)
      }
      for (const effect of hooks.effects.splice(0)) effect()
      if (!hooks.dirty) return
    }
    throw new Error('render did not settle')
  }
  function unmount(): void {
    for (const instance of hooks.instances.values()) {
      instance.alive = false; for (const state of instance.slots) state.cleanup?.()
    }
    hooks.instances.clear()
  }

  function button(label: string): Element {
    const found = elements(tree).find((node) => node.type === 'button' && (node.props['aria-label'] === label || textOf(node) === label))
    if (!found) throw new Error(`missing button ${label}`)
    return found
  }
  function click(label: string): void { (button(label).props.onClick as () => void)(); render() }
  function change(node: Element, value: string): void {
    const input = { value, selectionEnd: value.length }
    const onChange = node.props.onChange as (event: { target: typeof input; currentTarget: typeof input }) => void
    onChange({ target: input, currentTarget: input })
    render()
  }
  function labeled(label: string, root: unknown = tree): Element {
    const nodes = elements(root)
    const direct = nodes.find((node) => node.props['aria-label'] === label && ['input', 'textarea', 'select'].includes(String(node.type)))
    if (direct) return direct
    const target = nodes.find((node) => node.type === 'label' && textOf(node).startsWith(label))
    const found = target?.props.htmlFor ? nodes.find((node) => node.props.id === target.props.htmlFor) : elements(target).find((node) => ['input', 'textarea', 'select'].includes(String(node.type)))
    if (!found) throw new Error(`missing field ${label}`)
    return found
  }
  function keepList(): Element {
    const field = elements(tree).find((node) => 'checksColor' in node.props)
    if (!field) throw new Error('missing 꼭 남길 것')
    return field
  }
  function setKeep(text: string): void {
    const update = keepList().props.onChange as (items: { text: string; color: string }[]) => void
    update([{ text, color: '#000000' }])
    render()
  }
  function keptText(): string | undefined {
    return (keepList().props.items as { text: string }[])[0]?.text
  }
  const drain = async (): Promise<void> => { for (let n = 0; n < 25; n++) { await Promise.resolve(); render() } }

  return { get tree() { return tree }, render, unmount, button, click, change, labeled, drain, setKeep, keptText }
}
