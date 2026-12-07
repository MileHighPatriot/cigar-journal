import type { Smoke } from '../data/types'
import { pointsFor, RUBRIC, SHEET } from './scoring'
import { effectiveTags, TAG_FAMILIES, tagFamily } from './tags'

export interface RadarPoint {
  x: number
  y: number
}

/** Where a value sits on spoke `index` of `count`. Spoke 0 points up and they run clockwise. */
export function radarPoint(
  index: number,
  count: number,
  share: number,
  radius: number,
  cx: number,
  cy: number,
): RadarPoint {
  const angle = (index / count) * Math.PI * 2
  const reach = Math.min(1, Math.max(0, share)) * radius
  return { x: cx + Math.sin(angle) * reach, y: cy - Math.cos(angle) * reach }
}

/** The `points` of a polygon through every spoke, to one decimal. */
export function radarPolygon(shares: number[], radius: number, cx: number, cy: number): string {
  return shares
    .map((share, index) => {
      const point = radarPoint(index, shares.length, share, radius, cx, cy)
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`
    })
    .join(' ')
}

export interface RadarGroup {
  label: string
  /** First spoke of the group, and how many it covers. */
  from: number
  count: number
}

/** Short section names for the edge of a chart. */
export const SECTION_SHORT: Record<string, string> = {
  appearance: 'Presentation',
  smoking: 'Smoking',
  flavor: 'Flavor',
  overall: 'Overall',
}

export interface SmokeRadar {
  /** One label per spoke. Empty when the groups carry the names. */
  axes: string[]
  groups: RadarGroup[]
  shares: number[]
}

/**
 * A smoke's shape. On the scoresheet: one spoke per trait, as the share of its points,
 * grouped by section. Scored the old way: one spoke per section. Null when nothing is scored.
 */
export function smokeRadar(smoke: Smoke): SmokeRadar | null {
  if (smoke.rubricVersion === 3 && Object.keys(smoke.marks).length > 0) {
    const groups = RUBRIC.map((category) => ({
      label: SECTION_SHORT[category.key] ?? category.label,
      from: SHEET.findIndex((item) => item.category === category.key),
      count: SHEET.filter((item) => item.category === category.key).length,
    }))
    return {
      axes: SHEET.map(() => ''),
      groups,
      shares: SHEET.map((item) => (pointsFor(item, smoke.marks) ?? 0) / item.max),
    }
  }
  return sectionRadar(smoke.ratings)
}

/** Four spokes from the section ratings (each out of 10). Null when none is rated. */
export function sectionRadar(ratings: Record<string, number | null>): SmokeRadar | null {
  if (RUBRIC.every((category) => ratings[category.key] == null)) return null
  return {
    axes: RUBRIC.map((category) => SECTION_SHORT[category.key] ?? category.label),
    groups: [],
    shares: RUBRIC.map((category) => (ratings[category.key] ?? 0) / 10),
  }
}

export interface FamilyCount {
  key: string
  label: string
  count: number
}

/** How often each flavor family shows up across smokes, most first. Off notes and his own tags are left out. */
export function familyCounts(smokes: Iterable<Smoke>, limit = 8): FamilyCount[] {
  const counts = new Map<string, number>()
  for (const smoke of smokes) {
    for (const tag of effectiveTags(smoke)) {
      const family = tagFamily(tag)
      if (family === 'off' || family === 'custom') continue
      counts.set(family, (counts.get(family) ?? 0) + 1)
    }
  }
  const top = TAG_FAMILIES.flatMap((family) => {
    const count = counts.get(family.key) ?? 0
    return count > 0 ? [{ key: family.key, label: family.label, count }] : []
  })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit)
  // Around the wheel in the families' own order, so neighbors stay neighbors.
  const order = new Map(TAG_FAMILIES.map((family, index) => [family.key, index]))
  return top.sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0))
}
