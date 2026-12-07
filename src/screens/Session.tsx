import { ArrowLeft, Flame, Minus, Play, Square, Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { FlowLayout } from '../components/FlowLayout'
import { haptic } from '../components/haptic'
import { nowIso } from '../data/repository'
import { patchSmoke, useStore } from '../data/store'
import type { Smoke } from '../data/types'
import { cigarTitle } from '../domain/format'
import { sessionReturnPath, sessionState } from '../domain/session'
import { elapsedMs, formatElapsed, minutesFor } from '../domain/timer'

/**
 * Keeps the screen on while the timer runs and this screen is showing. The lock is let go
 * when the page is hidden (the browser does that anyway) and asked for again on return.
 */
function useScreenAwake(wanted: boolean): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!wanted || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let gone = false
    const ask = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const got = await navigator.wakeLock.request('screen')
        if (gone) {
          void got.release()
          return
        }
        lock = got
        setHeld(true)
        got.addEventListener('release', () => setHeld(false))
      } catch {
        // Low battery or a browser that says no: the timer still counts from the saved start.
        setHeld(false)
      }
    }
    void ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
      setHeld(false)
    }
  }, [wanted])
  return held
}

function Tally({
  label,
  value,
  icon,
  onChange,
}: {
  label: string
  value: number
  icon: React.ReactNode
  onChange: (value: number) => void
}) {
  return (
    <div className="tally">
      <button
        type="button"
        className="tally-add"
        aria-label={`Add one: ${label}, now ${value}`}
        onClick={() => {
          onChange(value + 1)
          haptic()
        }}
      >
        {icon}
        <span className="tally-value num" aria-hidden="true">
          {value}
        </span>
        <span className="tally-label">{label}</span>
      </button>
      <button
        type="button"
        className="btn btn-quiet tally-less"
        aria-label={`Take one off: ${label}`}
        disabled={value <= 0}
        onClick={() => {
          onChange(Math.max(0, value - 1))
          haptic()
        }}
      >
        <Minus size={20} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  )
}

function Live({ smoke }: { smoke: Smoke }) {
  const { id } = smoke
  const state = sessionState(smoke)
  const awake = useScreenAwake(state === 'running')
  const [, setTick] = useState(0)

  useEffect(() => {
    if (state !== 'running') return
    const timer = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [state])

  // Each of these saves in the same tick as the tap. Only the start time is stored, so the
  // count is right after a reload, a locked phone, or a closed app.
  function start() {
    void patchSmoke(id, { timerStartedAt: nowIso(), timerStoppedAt: null, durationMin: null })
    haptic()
  }
  function stop() {
    if (!smoke.timerStartedAt) return
    const stoppedAt = nowIso()
    void patchSmoke(id, {
      timerStoppedAt: stoppedAt,
      durationMin: minutesFor(elapsedMs(smoke.timerStartedAt, stoppedAt)),
    })
    haptic()
  }
  function resume() {
    void patchSmoke(id, { timerStoppedAt: null, durationMin: null })
    haptic()
  }

  const clock = smoke.timerStartedAt
    ? formatElapsed(elapsedMs(smoke.timerStartedAt, smoke.timerStoppedAt))
    : '0:00'
  const status =
    state === 'running'
      ? 'Smoking now'
      : state === 'done'
        ? `Finished. ${smoke.durationMin ?? 0} min saved.`
        : 'Ready when you light up'

  return (
    <div className="session" data-state={state}>
      <div className="card session-clock">
        <span className="session-time num" role="timer" aria-label={`Time smoking ${clock}`}>
          {clock}
        </span>
        <span className="session-status">{status}</span>
        {state === 'running' && (
          <span className="muted session-note">
            {awake
              ? 'The screen stays on while this is open.'
              : 'Your phone may dim. The timer keeps counting.'}
          </span>
        )}
      </div>

      <div className="session-tallies">
        <Tally
          label="Relights"
          value={smoke.relights}
          icon={<Flame size={24} strokeWidth={1.5} aria-hidden="true" />}
          onChange={(relights) => void patchSmoke(id, { relights })}
        />
        <Tally
          label="Touch-ups"
          value={smoke.touchUps}
          icon={<Wrench size={24} strokeWidth={1.5} aria-hidden="true" />}
          onChange={(touchUps) => void patchSmoke(id, { touchUps })}
        />
      </div>

      <div className="session-run">
        {state === 'running' ? (
          <button type="button" className="btn btn-primary btn-block session-main" onClick={stop}>
            <Square size={20} strokeWidth={1.5} aria-hidden="true" />
            Stop the timer
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-block session-main" onClick={start}>
            <Play size={20} strokeWidth={1.5} aria-hidden="true" />
            {state === 'done' ? 'Start over' : 'Start the timer'}
          </button>
        )}
        {state === 'done' && (
          <button type="button" className="btn btn-quiet btn-block" onClick={resume}>
            Keep counting from where it stopped
          </button>
        )}
      </div>
    </div>
  )
}

/** Session mode: a live screen for the smoke itself. A big clock, and one tap for a relight or a touch-up. */
export function Session({ id }: { id: string }) {
  const state = useStore()
  const smoke = state.smokes.get(id)
  if (!smoke || smoke.deletedAt) {
    return (
      <div className="page">
        <h1>That smoke is gone</h1>
        <Link href="/journal" className="btn btn-quiet">
          Open the journal
        </Link>
      </div>
    )
  }
  const cigar = state.cigars.get(smoke.cigarId)
  const back = sessionReturnPath(smoke)
  return (
    <FlowLayout
      lead={
        <Link href={back} className="icon-btn" aria-label="Back to the log">
          <ArrowLeft size={24} strokeWidth={1.5} aria-hidden="true" />
        </Link>
      }
      title={
        <>
          <span className="band-brand">{cigar?.brand}</span>
          <span className="flow-cigar">{cigar ? cigarTitle(cigar) : 'Unknown cigar'}</span>
        </>
      }
      actions={
        <Link href={back} className="btn btn-quiet btn-block">
          {smoke.status === 'draft' ? 'Back to the log' : 'Back to the smoke'}
        </Link>
      }
    >
      <Live smoke={smoke} />
    </FlowLayout>
  )
}
