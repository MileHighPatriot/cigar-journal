import type { Smoke } from '../data/types'

export type SessionState = 'idle' | 'running' | 'done'

/** Where the timer stands: never started, counting, or stopped. */
export function sessionState(
  smoke: Pick<Smoke, 'timerStartedAt' | 'timerStoppedAt'>,
): SessionState {
  if (smoke.timerStartedAt === null) return 'idle'
  return smoke.timerStoppedAt === null ? 'running' : 'done'
}

/** The screen to return to from the session: the step the log was on, or the smoke's page. */
export function sessionReturnPath(
  smoke: Pick<Smoke, 'id' | 'status' | 'mode' | 'draftStep'>,
): string {
  if (smoke.status !== 'draft') return `/smokes/${smoke.id}`
  if (smoke.draftStep) return `/log/${smoke.id}/${smoke.draftStep}`
  return smoke.mode === 'quick' ? `/log/${smoke.id}/scores` : `/log/${smoke.id}/full/smoke`
}
