import type { BuyAgain, Marks, RatingKey, Ratings, Smoke } from '../data/types'

/** New smokes are scored on the 15-trait sheet from his review book. */
export const RUBRIC_VERSION = 3 as const

export interface RubricCategory {
  key: RatingKey
  label: string
  /** The points this section is worth out of 100. */
  weight: number
  /** Its weight in hundredths under the old 1 to 10 scales. */
  oldWeight: number
  covers: string
  anchors: { low: string; mid: string; high: string }
}

export const RUBRIC: RubricCategory[] = [
  {
    key: 'appearance',
    label: 'Presentation',
    weight: 15,
    oldWeight: 15,
    covers: 'Wrapper, band, firmness, oils',
    anchors: { low: 'Rough', mid: 'Average', high: 'Flawless' },
  },
  {
    key: 'smoking',
    label: 'Smoking character',
    weight: 23,
    oldWeight: 25,
    covers: 'Light, burn and ash, draw',
    anchors: { low: 'Fought it', mid: 'Decent', high: 'Effortless' },
  },
  {
    key: 'flavor',
    label: 'Flavor',
    weight: 26,
    oldWeight: 25,
    covers: 'Consistency, quantity, smoothness',
    anchors: { low: 'Harsh', mid: 'Pleasant', high: 'Stunning' },
  },
  {
    key: 'overall',
    label: 'Overall impression',
    weight: 36,
    oldWeight: 35,
    covers: 'Blend, progression, finish, speed, price',
    anchors: { low: 'No thanks', mid: 'Fine', high: 'Top shelf' },
  },
]

export interface Score {
  /** Exact score, 3 decimals. This is what gets stored. */
  exact: number
  /** Whole number for display, rounded half up. */
  shown: number
}

/**
 * The old formula, kept for smokes whose 1 to 10 score was put back on purpose:
 * score = 50 + 5 x sum(rating x weight), with weights in hundredths, to 3 decimals.
 * A smoke on the sheet takes its score from scoreFromMarks instead.
 */
export function computeScore(ratings: Ratings): Score | null {
  let n = 0
  for (const category of RUBRIC) {
    const rating = ratings[category.key]
    if (rating === null) return null
    // Whole hundredths of a point, so the sum has no float drift.
    n += Math.round(rating * 100) * category.oldWeight
  }
  const exact = Math.round((50 + n / 2000) * 1000) / 1000
  return { exact, shown: shownScore(exact) }
}

/** Rounds a stored exact score the same way computeScore does. */
export function shownScore(exact: number): number {
  return Math.floor(exact + 0.5 + 1e-9)
}

export type Verdict = 'Box-worthy' | 'Buy a few' | 'Worth a single' | 'Pass'

/** Uses the shown (rounded) score so the number and the label never disagree. */
export function verdictFor(shown: number): Verdict {
  if (shown >= 88) return 'Box-worthy'
  if (shown >= 86) return 'Buy a few'
  if (shown >= 84) return 'Worth a single'
  return 'Pass'
}

export const LEVEL_LABELS = ['Mild', 'Mild-Medium', 'Medium', 'Medium-Full', 'Full'] as const

export function levelLabel(level: number | null): string {
  return level ? (LEVEL_LABELS[level - 1] ?? '') : ''
}

export function emptyRatings(): Ratings {
  return { appearance: null, smoking: null, flavor: null, overall: null }
}

// ---------- The scoresheet ----------
//
// The 15 traits from his paper review book, in its four sections. Each is given points by
// tapping a number from 0 to its max, and the points add up to the score out of 100.

export interface SheetItem {
  key: string
  category: RatingKey
  label: string
  /** What to look at, in a few words. */
  ask: string
  /** The most points it can earn. */
  max: number
}

const trait = (
  key: string,
  category: RatingKey,
  label: string,
  max: number,
  ask: string,
): SheetItem => ({ key, category, label, ask, max })

export const SHEET: SheetItem[] = [
  trait('wrapper', 'appearance', 'Wrapper', 5, 'Clean leaf, good color, no cracks'),
  trait('band', 'appearance', 'Band', 4, 'The design and the paper'),
  trait('firmness', 'appearance', 'Firmness', 3, 'Firm all the way down, no soft spots'),
  trait('oils', 'appearance', 'Oils', 3, 'Some sheen on the wrapper, not dry'),
  trait('light', 'smoking', 'Light', 5, 'How easily it took the flame'),
  trait('burn', 'smoking', 'Burn and ash', 10, 'An even line, no canoeing'),
  trait('draw', 'smoking', 'Draw', 8, 'Not too loose, not too tight'),
  trait('consistency', 'flavor', 'Consistency', 9, 'Full and good from first puff to last'),
  trait('quantity', 'flavor', 'Flavor quantity', 9, 'How much flavor it gave'),
  trait('smooth', 'flavor', 'Smoothness', 8, 'No bite, tartness, or bitterness'),
  trait('blend', 'overall', 'Quality of blend', 12, 'How much you liked what you tasted'),
  trait('progression', 'overall', 'Flavor progression', 8, 'It changed, or held, the way you like'),
  trait('finish', 'overall', 'Finish', 6, 'The taste it left behind'),
  trait('speed', 'overall', 'Speed of burn', 5, 'Slow and steady, not gone too soon'),
  trait('price', 'overall', 'Price', 5, 'What you got for what you paid'),
]

export function sheetItems(category: RatingKey): SheetItem[] {
  return SHEET.filter((item) => item.category === category)
}

/** The points given to a trait, or undefined when it has not been answered. */
export function pointsFor(item: SheetItem, marks: Marks): number | undefined {
  const points = marks[item.key]
  if (points === undefined) return undefined
  return Math.min(item.max, Math.max(0, points))
}

/** A section's points so far, how many it can earn, and whether every trait is answered. */
export function sectionPoints(
  category: RatingKey,
  marks: Marks,
): { earned: number; max: number; complete: boolean } {
  let earned = 0
  let max = 0
  let complete = true
  for (const item of sheetItems(category)) {
    const points = pointsFor(item, marks)
    max += item.max
    if (points === undefined) complete = false
    else earned += points
  }
  return { earned, max, complete }
}

/** A section's share out of 10, or null until every trait in it is answered. */
export function categoryRating(category: RatingKey, marks: Marks): number | null {
  const { earned, max, complete } = sectionPoints(category, marks)
  if (!complete || max === 0) return null
  return Math.round((earned / max) * 1000) / 100
}

/**
 * The ratings after the sheet is filled in. A section with every trait answered takes its
 * rating from the sheet. One that is only partly answered keeps the rating it had.
 */
export function ratingsFromMarks(current: Ratings, marks: Marks): Ratings {
  const next = { ...current }
  for (const category of RUBRIC) {
    const rating = categoryRating(category.key, marks)
    if (rating !== null) next[category.key] = rating
  }
  return next
}

export function sheetProgress(marks: Marks): { done: number; total: number } {
  return {
    done: SHEET.filter((item) => marks[item.key] !== undefined).length,
    total: SHEET.length,
  }
}

/** The score off the sheet: the points added up, or null until all 15 are answered. */
export function scoreFromMarks(marks: Marks): Score | null {
  let sum = 0
  for (const item of SHEET) {
    const points = pointsFor(item, marks)
    if (points === undefined) return null
    sum += points
  }
  return { exact: sum, shown: sum }
}

/** The score a smoke shows: off the sheet when it is on the sheet, else the old formula. */
export function scoreOf(smoke: Pick<Smoke, 'rubricVersion' | 'marks' | 'ratings'>): Score | null {
  return smoke.rubricVersion === 3 ? scoreFromMarks(smoke.marks) : computeScore(smoke.ratings)
}

/** The verdict already says whether to buy it again. */
export function buyAgainFromScore(shown: number): BuyAgain {
  if (shown >= 88) return 'box'
  if (shown >= 86) return 'few'
  if (shown >= 84) return 'single'
  return 'no'
}

// ---------- Bringing older scores onto the sheet ----------

/** The ten-item sheet used from 2026-11-11: each answer's share of its item, worst to best. */
const TEN_ITEM_LEVELS: Record<string, number[]> = {
  wrapper: [0, 28, 50, 72, 100],
  build: [15, 48, 74, 100],
  draw: [0, 28, 52, 74, 100],
  burn: [0, 28, 52, 74, 100],
  smoke: [20, 50, 74, 100],
  richness: [0, 28, 52, 74, 100],
  complexity: [22, 50, 76, 100],
  smooth: [0, 30, 54, 76, 100],
  finish: [10, 45, 74, 100],
  call: [0, 30, 50, 65, 82, 100],
}

/**
 * Which old answers speak for each trait, with weights. A trait the ten-item sheet never
 * asked has none here and takes the average of its old section.
 */
const FROM_TEN_ITEMS: Record<string, [string, number][]> = {
  wrapper: [['wrapper', 1]],
  firmness: [['build', 1]],
  oils: [['wrapper', 1]],
  burn: [
    ['burn', 2],
    ['smoke', 1],
  ],
  draw: [['draw', 1]],
  quantity: [['richness', 1]],
  smooth: [['smooth', 1]],
  blend: [['call', 1]],
  progression: [['complexity', 1]],
  finish: [['finish', 1]],
  price: [['call', 1]],
}

/** Traits that sat under a different section on the 1 to 10 scales. */
const OLD_SECTION: Record<string, RatingKey> = {
  progression: 'flavor',
  finish: 'flavor',
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** How good a trait was, 0 to 1, as far as the old score can say. */
function shareFromOld(item: SheetItem, smoke: Smoke, onTenItems: boolean): number {
  const sources = onTenItems ? FROM_TEN_ITEMS[item.key] : undefined
  if (sources) {
    let sum = 0
    let weight = 0
    for (const [key, w] of sources) {
      const index = smoke.marks[key]
      const share = index === undefined ? undefined : TEN_ITEM_LEVELS[key]?.[index]
      if (share === undefined) continue
      sum += share * w
      weight += 100 * w
    }
    if (weight > 0) return sum / weight
  }
  // On the ten-item sheet a rating ran 1 to 10 as well, so both old kinds read the same.
  const rating = smoke.ratings[OLD_SECTION[item.key] ?? item.category]
  if (rating !== null) return clamp01((rating - 1) / 9)
  return clamp01(((smoke.score ?? 50) - 50) / 50)
}

/**
 * What to save to bring a smoke onto the 15-trait sheet, or null when it should be left
 * alone: already on it, deleted, or its old score put back on purpose.
 *
 * A scored smoke keeps the score it shows. The points are spread over the traits the way
 * its old answers point, then nudged by ones until they add up to that score. A smoke
 * that was still being graded has its half-filled old sheet cleared.
 */
export function convertToBook(smoke: Smoke): Partial<Smoke> | null {
  if (smoke.rubricVersion === 3 || smoke.scoreKept || smoke.deletedAt) return null
  const hasMarks = Object.keys(smoke.marks).length > 0
  if (smoke.score === null) {
    if (smoke.rubricVersion === 1 && !hasMarks) return null
    return {
      marks: {},
      rubricVersion: 3,
      ratings: smoke.rubricVersion === 2 ? emptyRatings() : smoke.ratings,
    }
  }
  const onTenItems = smoke.rubricVersion === 2 && hasMarks
  const target = Math.min(100, Math.max(0, shownScore(smoke.score)))
  // The old scale ran from 50 up, so a trait at its worst still earned half.
  const raw = SHEET.map((item) => item.max * (0.5 + 0.5 * shareFromOld(item, smoke, onTenItems)))
  const points = raw.map((value, i) => Math.min(SHEET[i]?.max ?? 0, Math.round(value)))
  let sum = points.reduce((total, value) => total + value, 0)
  while (sum !== target) {
    const step = sum < target ? 1 : -1
    let pick = -1
    let best = Number.NEGATIVE_INFINITY
    for (let i = 0; i < points.length; i++) {
      const now = points[i] ?? 0
      const next = now + step
      if (next < 0 || next > (SHEET[i]?.max ?? 0)) continue
      // The trait whose rounding sits furthest from where the old score put it moves first.
      const pull = step * ((raw[i] ?? 0) - now)
      if (pull > best) {
        best = pull
        pick = i
      }
    }
    if (pick < 0) break
    points[pick] = (points[pick] ?? 0) + step
    sum += step
  }
  const marks: Marks = Object.fromEntries(SHEET.map((item, i) => [item.key, points[i] ?? 0]))
  const fromOldScales = smoke.rubricVersion === 1
  return {
    marks,
    ratings: ratingsFromMarks(emptyRatings(), marks),
    score: sum,
    rubricVersion: 3,
    // The 1 to 10 originals stay on the record, so Settings can put them back.
    oldRatings: fromOldScales ? { ...smoke.ratings } : smoke.oldRatings,
    oldScore: fromOldScales ? smoke.score : smoke.oldScore,
  }
}

/** Puts a converted smoke back exactly as it was scored, and marks it to stay that way. */
export function restoreOldScore(smoke: Smoke): Partial<Smoke> | null {
  if (!smoke.oldRatings || smoke.oldScore === null) return null
  return {
    marks: {},
    ratings: { ...smoke.oldRatings },
    score: smoke.oldScore,
    rubricVersion: 1,
    oldRatings: null,
    oldScore: null,
    scoreKept: true,
  }
}
