import { type RadarGroup, radarPoint, radarPolygon } from '../domain/radar'

export interface RadarSeries {
  key: string
  /** Named in the legend and for screen readers. */
  label: string
  shares: number[]
  tone: 'score' | 'accent' | 'ready'
}

interface Props {
  /** One label per spoke. An empty string draws the spoke without a name. */
  axes: string[]
  /** Names for runs of spokes, set at the middle of each run. */
  groups?: RadarGroup[]
  series: RadarSeries[]
  /** What the chart shows, for screen readers. */
  label: string
}

const W = 340
const H = 270
const CX = W / 2
const CY = H / 2
const R = 86
const RINGS = [1 / 3, 2 / 3, 1]

/** A radar chart drawn by hand in SVG: rings, spokes, and one lit shape per series. */
export function Radar({ axes, groups = [], series, label }: Props) {
  const count = axes.length
  if (count < 3) return null
  const full = axes.map(() => 1)
  const labels = [
    ...axes.flatMap((text, index) => (text ? [{ text, at: index }] : [])),
    ...groups.map((group) => ({ text: group.label, at: group.from + (group.count - 1) / 2 })),
  ]
  return (
    <figure className="radar">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {RINGS.map((ring) => (
          <polygon
            key={ring}
            className="radar-ring"
            points={radarPolygon(
              full.map(() => ring),
              R,
              CX,
              CY,
            )}
          />
        ))}
        {axes.map((_, index) => {
          const end = radarPoint(index, count, 1, R, CX, CY)
          const edge = groups.some((group) => group.from === index)
          return (
            <line
              // biome-ignore lint/suspicious/noArrayIndexKey: spokes are fixed and have no other identity
              key={index}
              className={edge ? 'radar-spoke is-edge' : 'radar-spoke'}
              x1={CX}
              y1={CY}
              x2={end.x.toFixed(1)}
              y2={end.y.toFixed(1)}
            />
          )
        })}
        {series.map((item) => (
          <polygon
            key={item.key}
            className="radar-area"
            data-tone={item.tone}
            points={radarPolygon(item.shares, R, CX, CY)}
          />
        ))}
        {labels.map((item) => {
          const point = radarPoint(item.at, count, 1, R + 14, CX, CY)
          const side = point.x - CX
          const anchor = Math.abs(side) < 12 ? 'middle' : side > 0 ? 'start' : 'end'
          const drop = point.y > CY + 12 ? 10 : point.y < CY - 12 ? -2 : 4
          return (
            <text
              key={item.text}
              className="radar-label"
              x={point.x.toFixed(1)}
              y={(point.y + drop).toFixed(1)}
              textAnchor={anchor}
            >
              {item.text}
            </text>
          )
        })}
      </svg>
      {series.length > 1 && (
        <figcaption className="radar-legend">
          {series.map((item) => (
            <span key={item.key} className="radar-key">
              <span className="radar-swatch" data-tone={item.tone} aria-hidden="true" />
              {item.label}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  )
}
