import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { useStore } from '../data/store'
import { type Command, matchCommands, stepIndex } from '../domain/commands'
import { cigarTitle } from '../domain/format'
import { searchCigars } from '../domain/search'
import { NAV_ITEMS } from './Nav'
import { Sheet } from './Sheet'

const OPEN_EVENT = 'cigar-journal:command-bar'

/** Open the command bar from anywhere, such as the button in the sidebar. */
export function openCommandBar(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

const COMMANDS: (Command & { note: string })[] = [
  { key: 'log', label: 'Log a smoke', href: '/log', words: 'new add start', note: 'Action' },
  ...NAV_ITEMS.map((item) => ({
    key: item.href,
    label: item.label,
    href: item.href,
    words: 'go open tab',
    note: 'Screen',
  })),
]

const MAX_CIGARS = 8

function Results({ onGo }: { onGo: (href: string) => void }) {
  const state = useStore()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  // The sheet opens a moment after this is drawn, and would put focus on its Close button.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])

  const rows = useMemo(() => {
    const commands = matchCommands(COMMANDS, query)
    const cigars =
      query.trim().length < 2
        ? []
        : searchCigars(state.cigars.values(), query)
            .slice(0, MAX_CIGARS)
            .map((cigar) => ({
              key: cigar.id,
              label: cigarTitle(cigar),
              href: `/cigars/${cigar.id}`,
              note: cigar.brand || 'Cigar',
            }))
    return [...commands, ...cigars]
  }, [query, state.cigars])

  const at = Math.min(active, Math.max(0, rows.length - 1))

  return (
    <div className="command">
      <label className="search command-search">
        <Search size={20} strokeWidth={1.5} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          className="input"
          placeholder="A screen or a cigar"
          aria-label="Jump to a screen or a cigar"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              setActive(stepIndex(at, event.key === 'ArrowDown' ? 1 : -1, rows.length))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              const row = rows[at]
              if (row) onGo(row.href)
            }
          }}
        />
      </label>
      {rows.length === 0 ? (
        <p className="muted">Nothing by that name.</p>
      ) : (
        <ul className="command-list">
          {rows.map((row, index) => (
            <li key={row.key}>
              <button
                type="button"
                className="command-row"
                data-active={index === at ? 'true' : undefined}
                onClick={() => onGo(row.href)}
                onPointerMove={() => setActive(index)}
              >
                <span className="command-label">{row.label}</span>
                <span className="command-note">{row.note}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * The command bar: Cmd+K or Ctrl+K on the laptop. Jump to any screen, find a cigar, or
 * start a log, without leaving the keyboard. It reads the store only while it is open.
 */
export function CommandBar() {
  const [open, setOpen] = useState(false)
  const [, navigate] = useLocation()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        // Another sheet is up: leave it alone.
        if (!open && document.querySelector('dialog[open]')) return
        event.preventDefault()
        setOpen((was) => !was)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [open])

  return (
    <Sheet open={open} title="Jump to" onClose={() => setOpen(false)}>
      {open && (
        <Results
          onGo={(href) => {
            setOpen(false)
            navigate(href)
          }}
        />
      )}
    </Sheet>
  )
}
