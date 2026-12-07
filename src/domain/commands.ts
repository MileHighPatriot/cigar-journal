import { fold } from './format'

export interface Command {
  key: string
  label: string
  /** Where it goes. */
  href: string
  /** Other words that should find it. */
  words?: string
}

/**
 * The commands a query finds. Every word typed must appear in the label or its extra words.
 * A label that starts with the query comes first. An empty query returns them all, in order.
 */
export function matchCommands<T extends Command>(commands: T[], query: string): T[] {
  const typed = fold(query).trim()
  const words = typed.split(/\s+/).filter(Boolean)
  if (words.length === 0) return commands
  const found = commands.filter((command) => {
    const haystack = fold(`${command.label} ${command.words ?? ''}`)
    return words.every((word) => haystack.includes(word))
  })
  const leads = (command: T) => (fold(command.label).startsWith(typed) ? 0 : 1)
  return found
    .map((command, index) => ({ command, index }))
    .sort((a, b) => leads(a.command) - leads(b.command) || a.index - b.index)
    .map((entry) => entry.command)
}

/** Step the highlighted row up or down a list, wrapping at the ends. */
export function stepIndex(current: number, by: 1 | -1, length: number): number {
  if (length === 0) return 0
  return (current + by + length) % length
}
