// Reading project.godot. Code that writes it finds its own place, since it keeps every other byte.

const header = /^\s*\[([^\]]+)\]\s*(?:;.*)?$/

/** Lines of one `[section]`, trimmed; none without it. */
export function projectSection(project: string, section: string): string[] {
  const lines: string[] = []
  let inside = false
  for (const line of project.split(/\r?\n/)) {
    const name = header.exec(line)?.[1]
    if (name !== undefined) inside = name === section
    else if (inside) lines.push(line.trim())
  }
  return lines
}

/** A setting as project.godot writes it, quotes included and a comment after it left out, or null without one. */
export function projectValue(project: string, section: string, key: string): string | null {
  for (const line of projectSection(project, section)) {
    const at = line.indexOf('=')
    if (at < 0 || line.slice(0, at).trim() !== key) continue
    return /^\s*("(?:[^"\\]|\\.)*"|[^;]*?)\s*(?:;.*)?$/.exec(line.slice(at + 1))?.[1] ?? line.slice(at + 1).trim()
  }
  return null
}
