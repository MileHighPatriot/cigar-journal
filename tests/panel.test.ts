import { describe, expect, it } from 'vitest'
import { newCigar, newSmoke } from '../src/data/factories'
import { matchCommands, stepIndex } from '../src/domain/commands'
import {
  familyCounts,
  radarPoint,
  radarPolygon,
  sectionRadar,
  smokeRadar,
} from '../src/domain/radar'
import { SHEET } from '../src/domain/scoring'
import { sessionReturnPath, sessionState } from '../src/domain/session'

describe('radar geometry', () => {
  it('points spoke 0 up and runs clockwise', () => {
    expect(radarPoint(0, 4, 1, 100, 200, 200)).toEqual({ x: 200, y: 100 })
    const right = radarPoint(1, 4, 1, 100, 200, 200)
    expect(right.x).toBeCloseTo(300)
    expect(right.y).toBeCloseTo(200)
    const down = radarPoint(2, 4, 0.5, 100, 200, 200)
    expect(down.x).toBeCloseTo(200)
    expect(down.y).toBeCloseTo(250)
  })

  it('keeps a value inside the chart', () => {
    expect(radarPoint(0, 4, 3, 100, 0, 0).y).toBe(-100)
    expect(radarPoint(0, 4, -1, 100, 0, 0)).toEqual({ x: 0, y: 0 })
  })

  it('writes one point per spoke', () => {
    expect(radarPolygon([1, 1, 1, 1], 10, 50, 50)).toBe('50.0,40.0 60.0,50.0 50.0,60.0 40.0,50.0')
  })
})

describe("a smoke's shape", () => {
  const cigar = newCigar({ brand: 'A', line: 'B' })

  it('has a spoke per trait on the scoresheet, grouped by section', () => {
    const smoke = newSmoke(cigar.id, {
      rubricVersion: 3,
      marks: Object.fromEntries(SHEET.map((item) => [item.key, item.max])),
    })
    smoke.marks.burn = 5
    const shape = smokeRadar(smoke)
    expect(shape?.shares).toHaveLength(15)
    expect(shape?.shares[SHEET.findIndex((item) => item.key === 'burn')]).toBe(0.5)
    expect(shape?.shares.filter((share) => share === 1)).toHaveLength(14)
    expect(shape?.groups.map((group) => [group.from, group.count])).toEqual([
      [0, 4],
      [4, 3],
      [7, 3],
      [10, 5],
    ])
  })

  it('falls back to the four sections, and is empty when nothing is scored', () => {
    const old = newSmoke(cigar.id, {
      rubricVersion: 1,
      ratings: { appearance: 8, smoking: 7, flavor: 9, overall: 5 },
    })
    expect(smokeRadar(old)?.shares).toEqual([0.8, 0.7, 0.9, 0.5])
    expect(smokeRadar(newSmoke(cigar.id))).toBeNull()
    expect(
      sectionRadar({ appearance: null, smoking: null, flavor: null, overall: null }),
    ).toBeNull()
  })

  it('counts flavor families, leaving off notes out', () => {
    const a = newSmoke(cigar.id, { quickTags: ['cedar', 'oak', 'ammonia'] })
    const b = newSmoke(cigar.id, { quickTags: ['cedar', 'black pepper'] })
    const families = familyCounts([a, b])
    expect(families.find((family) => family.key === 'wood')?.count).toBe(3)
    expect(families.find((family) => family.key === 'pepper')?.count).toBe(1)
    expect(families.some((family) => family.key === 'off')).toBe(false)
  })
})

describe('session mode', () => {
  it('reads where the timer stands from the saved times', () => {
    expect(sessionState({ timerStartedAt: null, timerStoppedAt: null })).toBe('idle')
    expect(sessionState({ timerStartedAt: '2026-12-06T20:00:00.000Z', timerStoppedAt: null })).toBe(
      'running',
    )
    expect(
      sessionState({
        timerStartedAt: '2026-12-06T20:00:00.000Z',
        timerStoppedAt: '2026-12-06T21:00:00.000Z',
      }),
    ).toBe('done')
  })

  it('goes back to the step the log was on', () => {
    const base = { id: 's1', status: 'draft', mode: 'full', draftStep: 'full/smoke' } as const
    expect(sessionReturnPath(base)).toBe('/log/s1/full/smoke')
    expect(sessionReturnPath({ ...base, mode: 'quick', draftStep: null })).toBe('/log/s1/scores')
    expect(sessionReturnPath({ ...base, status: 'complete' })).toBe('/smokes/s1')
  })
})

describe('the command bar', () => {
  const commands = [
    { key: 'log', label: 'Log a smoke', href: '/log', words: 'new add' },
    { key: 'j', label: 'Journal', href: '/journal' },
    { key: 'l', label: 'Lounge', href: '/lounge' },
    { key: 's', label: 'Stats', href: '/stats' },
  ]

  it('returns everything for an empty query', () => {
    expect(matchCommands(commands, '  ')).toEqual(commands)
  })

  it('needs every word, in the label or the extra words', () => {
    expect(matchCommands(commands, 'new').map((c) => c.key)).toEqual(['log'])
    expect(matchCommands(commands, 'LOG smoke').map((c) => c.key)).toEqual(['log'])
    expect(matchCommands(commands, 'zzz')).toEqual([])
  })

  it('puts a label that starts with the query first', () => {
    expect(matchCommands(commands, 'lo').map((c) => c.key)).toEqual(['log', 'l'])
    expect(matchCommands(commands, 'lou').map((c) => c.key)).toEqual(['l'])
  })

  it('steps through the rows and wraps', () => {
    expect(stepIndex(0, -1, 4)).toBe(3)
    expect(stepIndex(3, 1, 4)).toBe(0)
    expect(stepIndex(0, 1, 0)).toBe(0)
  })
})
