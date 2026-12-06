import { describe, expect, it } from 'vitest'
import { newCigar, newSmoke, withSmokeDefaults } from '../src/data/factories'
import type { Marks, Smoke } from '../src/data/types'
import {
  buyAgainFromScore,
  categoryRating,
  computeScore,
  convertToBook,
  emptyRatings,
  RUBRIC,
  ratingsFromMarks,
  restoreOldScore,
  SHEET,
  scoreFromMarks,
  scoreOf,
  sectionPoints,
  sheetItems,
  sheetProgress,
  shownScore,
} from '../src/domain/scoring'
import { standing } from '../src/domain/standing'

/** Every trait given its full points. */
const full = (): Marks => Object.fromEntries(SHEET.map((item) => [item.key, item.max]))

/** The filled-in example page from his review book. */
const BOOK_EXAMPLE: Marks = {
  wrapper: 5,
  band: 2,
  firmness: 3,
  oils: 3,
  light: 5,
  burn: 8,
  draw: 7,
  consistency: 9,
  quantity: 8,
  smooth: 6,
  blend: 10,
  progression: 7,
  finish: 6,
  speed: 5,
  price: 5,
}

describe('the scoresheet', () => {
  it('has the 15 traits of the book in four sections worth 15, 23, 26, and 36', () => {
    expect(SHEET).toHaveLength(15)
    expect(new Set(SHEET.map((item) => item.key)).size).toBe(15)
    expect(SHEET.reduce((sum, item) => sum + item.max, 0)).toBe(100)
    const worth = (key: (typeof RUBRIC)[number]['key']) =>
      sheetItems(key).reduce((sum, item) => sum + item.max, 0)
    expect(RUBRIC.map((category) => worth(category.key))).toEqual([15, 23, 26, 36])
    expect(RUBRIC.map((category) => category.weight)).toEqual([15, 23, 26, 36])
    expect(Object.fromEntries(SHEET.map((item) => [item.key, item.max]))).toEqual({
      wrapper: 5,
      band: 4,
      firmness: 3,
      oils: 3,
      light: 5,
      burn: 10,
      draw: 8,
      consistency: 9,
      quantity: 9,
      smooth: 8,
      blend: 12,
      progression: 8,
      finish: 6,
      speed: 5,
      price: 5,
    })
  })

  it('adds the points up, and has no score until all 15 are in', () => {
    expect(scoreFromMarks(full())).toEqual({ exact: 100, shown: 100 })
    expect(scoreFromMarks(Object.fromEntries(SHEET.map((item) => [item.key, 0])))).toEqual({
      exact: 0,
      shown: 0,
    })
    const { price: _price, ...missingOne } = full()
    expect(scoreFromMarks(missingOne)).toBeNull()
    expect(scoreFromMarks({})).toBeNull()
  })

  it('scores the example page in the book at 89', () => {
    expect(scoreFromMarks(BOOK_EXAMPLE)?.shown).toBe(89)
    expect(sectionPoints('appearance', BOOK_EXAMPLE)).toEqual({
      earned: 13,
      max: 15,
      complete: true,
    })
    expect(sectionPoints('smoking', BOOK_EXAMPLE).earned).toBe(20)
    expect(sectionPoints('flavor', BOOK_EXAMPLE).earned).toBe(23)
    expect(sectionPoints('overall', BOOK_EXAMPLE).earned).toBe(33)
  })

  it('gives each section a share out of 10 once it is complete', () => {
    expect(categoryRating('smoking', { light: 5, burn: 10 })).toBeNull()
    expect(categoryRating('smoking', { light: 5, burn: 10, draw: 8 })).toBe(10)
    expect(categoryRating('appearance', BOOK_EXAMPLE)).toBe(8.67)
    const kept = ratingsFromMarks({ ...emptyRatings(), flavor: 7 }, { light: 5, burn: 10, draw: 8 })
    expect(kept).toEqual({ appearance: null, smoking: 10, flavor: 7, overall: null })
  })

  it('never counts more than a trait can earn', () => {
    expect(scoreFromMarks({ ...full(), band: 40 })?.shown).toBe(100)
  })

  it('counts what is answered', () => {
    expect(sheetProgress({ wrapper: 0, draw: 3 })).toEqual({ done: 2, total: 15 })
  })

  it('reads buy again off the verdict', () => {
    expect([83, 84, 85, 86, 87, 88, 100].map(buyAgainFromScore)).toEqual([
      'no',
      'single',
      'single',
      'few',
      'few',
      'box',
      'box',
    ])
  })

  it('scores a smoke off the sheet when it is on it, and by the old formula when it is not', () => {
    const ratings = { appearance: 7, smoking: 7, flavor: 7, overall: 7 }
    expect(scoreOf({ rubricVersion: 3, marks: BOOK_EXAMPLE, ratings })?.shown).toBe(89)
    expect(scoreOf({ rubricVersion: 1, marks: {}, ratings })?.shown).toBe(85)
  })

  it('opens a smoke saved before the sheet existed with its score untouched', () => {
    const { marks: _marks, ...saved } = newSmoke('c1', {
      status: 'complete',
      ratings: { appearance: 7, smoking: 7, flavor: 7, overall: 7 },
      score: 85,
      rubricVersion: 1,
    })
    const opened = withSmokeDefaults(saved as Smoke)
    expect(opened.marks).toEqual({})
    expect(opened.score).toBe(85)
    expect(opened.rubricVersion).toBe(1)
    expect(opened.ratings.flavor).toBe(7)
  })
})

describe('where a smoke stands', () => {
  const padron = newCigar({ id: 'p1', brand: 'Padron', line: '1964', wrapperType: 'Habano' })
  const padron2 = newCigar({ id: 'p2', brand: 'Padron', line: '2000', wrapperType: 'Habano' })
  const oliva = newCigar({ id: 'o1', brand: 'Oliva', line: 'Serie V', wrapperType: 'Habano' })
  const cigars = new Map([padron, padron2, oliva].map((cigar) => [cigar.id, cigar]))
  const smoke = (cigarId: string, score: number | null, day: number, fields: Partial<Smoke> = {}) =>
    newSmoke(cigarId, {
      status: 'complete',
      score,
      smokedAt: `2026-10-${String(day).padStart(2, '0')}T20:00:00.000Z`,
      ...fields,
    })

  it('says nothing without a score and marks the first one', () => {
    expect(standing(smoke('p1', null, 1), [], cigars)).toEqual([])
    expect(standing(smoke('p1', 90, 1), [], cigars)).toEqual(['Your first scored smoke'])
  })

  it('ranks it and compares brand, wrapper, and the last time', () => {
    const others = [
      smoke('p1', 88, 1),
      smoke('p2', 86, 2),
      smoke('o1', 93, 3),
      smoke('o1', 84, 4, { status: 'draft' }),
      smoke('o1', null, 5),
    ]
    expect(standing(smoke('p1', 91, 10), others, cigars)).toEqual([
      '#2 of 4 smokes',
      'Best Padron you have logged',
      '2 over your Habano average',
      '3 better than the last time you smoked it',
    ])
    expect(standing(smoke('p2', 87, 10), others, cigars)).toEqual([
      '#3 of 4 smokes',
      'Right at your Padron average',
      '2 under your Habano average',
      '1 better than the last time you smoked it',
    ])
  })

  it('calls out a new best', () => {
    const others = [smoke('p1', 88, 1), smoke('o1', 90, 2)]
    expect(standing(smoke('o1', 95, 9), others, cigars)[0]).toBe('Your best yet, #1 of 3 smokes')
  })
})

describe('bringing older scores onto the sheet', () => {
  const old = (ratings: [number, number, number, number], fields: Partial<Smoke> = {}) => {
    const [appearance, smoking, flavor, overall] = ratings
    const all = { appearance, smoking, flavor, overall }
    return newSmoke('c1', {
      status: 'complete',
      ratings: all,
      score: computeScore(all)?.exact ?? null,
      rubricVersion: 1,
      ...fields,
    })
  }
  /** A smoke as the ten-item sheet saved it: answers stored as positions. */
  const tenItem = (marks: Marks, score: number, fields: Partial<Smoke> = {}) =>
    newSmoke('c1', {
      status: 'complete',
      marks,
      ratings: { appearance: 8, smoking: 7.5, flavor: 8, overall: 8.38 },
      score,
      rubricVersion: 2,
      ...fields,
    })
  const inRange = (marks: Marks) =>
    SHEET.every((item) => {
      const points = marks[item.key]
      return points !== undefined && Number.isInteger(points) && points >= 0 && points <= item.max
    })

  it('keeps the score a smoke shows, across the whole range of the old scales', () => {
    for (let a = 1; a <= 10; a += 1.5) {
      for (let s = 1; s <= 10; s += 1.5) {
        for (let f = 1; f <= 10; f += 1.5) {
          for (let o = 1; o <= 10; o += 0.5) {
            const smoke = old([a, s, f, o])
            const patch = convertToBook(smoke)
            const marks = patch?.marks ?? {}
            expect(inRange(marks)).toBe(true)
            expect(scoreFromMarks(marks)?.shown).toBe(shownScore(smoke.score ?? 0))
            expect(patch?.score).toBe(shownScore(smoke.score ?? 0))
          }
        }
      }
    }
  })

  it('keeps the old 1 to 10 numbers so they can be put back', () => {
    const smoke = old([8, 7, 9, 8.5])
    const patch = convertToBook(smoke)
    expect(patch?.rubricVersion).toBe(3)
    expect(patch?.score).toBe(91)
    expect(patch?.oldRatings).toEqual(smoke.ratings)
    expect(patch?.oldScore).toBe(90.875)
    expect(patch?.ratings?.flavor).toBe(categoryRating('flavor', patch?.marks ?? {}))
  })

  it('reads a ten-item sheet answer by answer and keeps its score', () => {
    const marks = {
      wrapper: 4,
      build: 1,
      draw: 4,
      burn: 1,
      smoke: 3,
      richness: 3,
      complexity: 2,
      smooth: 3,
      finish: 2,
      call: 4,
    }
    const smoke = tenItem(marks, 88.4, { oldScore: 90, oldRatings: emptyRatings() })
    const patch = convertToBook(smoke)
    const points = patch?.marks ?? {}
    expect(inRange(points)).toBe(true)
    expect(patch?.score).toBe(88)
    expect(scoreFromMarks(points)?.shown).toBe(88)
    // A flawless wrapper and an ideal draw read as full points. A poor burn reads low.
    expect(points.wrapper).toBe(5)
    expect(points.draw).toBe(8)
    expect(points.burn).toBeLessThan(10)
    // The 1 to 10 originals from the first conversion are not overwritten.
    expect(patch?.oldScore).toBe(90)
    expect(Object.keys(points)).not.toContain('call')
  })

  it('keeps the score for every set of ten-item answers it is given', () => {
    const levels = [5, 4, 5, 5, 4, 5, 4, 5, 4, 6]
    const keys = [
      'wrapper',
      'build',
      'draw',
      'burn',
      'smoke',
      'richness',
      'complexity',
      'smooth',
      'finish',
      'call',
    ]
    for (let seed = 0; seed < 300; seed++) {
      const marks: Marks = {}
      keys.forEach((key, i) => {
        marks[key] = (seed * (i + 3) + i * 7) % (levels[i] ?? 1)
      })
      const score = 55 + ((seed * 37) % 46)
      const patch = convertToBook(tenItem(marks, score))
      expect(inRange(patch?.marks ?? {})).toBe(true)
      expect(scoreFromMarks(patch?.marks ?? {})?.shown).toBe(score)
    }
  })

  it('clears a ten-item sheet that was only half filled in', () => {
    const draft = newSmoke('c1', { status: 'draft', marks: { draw: 2 }, rubricVersion: 2 })
    expect(convertToBook(draft)).toEqual({ marks: {}, rubricVersion: 3, ratings: emptyRatings() })
  })

  it('leaves alone one on the sheet, one never scored, one deleted, and one put back', () => {
    expect(convertToBook(newSmoke('c1', { rubricVersion: 1 }))).toBeNull()
    expect(convertToBook(newSmoke('c1'))).toBeNull()
    expect(convertToBook(old([7, 7, 7, 7], { scoreKept: true }))).toBeNull()
    expect(convertToBook(old([7, 7, 7, 7], { deletedAt: '2026-12-01T00:00:00.000Z' }))).toBeNull()
    const smoke = old([7, 7, 7, 7])
    const converted = { ...smoke, ...convertToBook(smoke) }
    expect(convertToBook(converted)).toBeNull()
  })

  it('goes back to exactly the old score, and stays there', () => {
    const smoke = old([8, 7, 9, 8.5])
    const converted = { ...smoke, ...convertToBook(smoke) }
    const back = { ...converted, ...restoreOldScore(converted) }
    expect(back.ratings).toEqual(smoke.ratings)
    expect(back.score).toBe(smoke.score)
    expect(back.marks).toEqual({})
    expect(back.rubricVersion).toBe(1)
    expect(convertToBook(back)).toBeNull()
    expect(restoreOldScore(smoke)).toBeNull()
  })
})
