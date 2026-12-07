import { useState } from 'react'
import { markSmoke } from '../data/store'
import type { RatingKey, Smoke } from '../data/types'
import { formatRating } from '../domain/format'
import { pointsFor, RUBRIC, sectionPoints, sheetItems } from '../domain/scoring'
import { haptic } from './haptic'

interface Props {
  smoke: Smoke
  /** Which parts of the sheet to show. The full log grades each part when it happens. */
  categories?: RatingKey[]
}

/**
 * The scoresheet: the 15 traits from his review book, each given points by tapping a
 * number from 0 to its max. Every tap saves at once.
 */
export function ScoreSheet({ smoke, categories }: Props) {
  const shown = RUBRIC.filter((category) => !categories || categories.includes(category.key))
  // A smoke kept on the old 1 to 10 scales keeps that score. The sheet only opens for it
  // when asked, so a stray tap can never change a score already in the journal.
  const [regrading, setRegrading] = useState(false)
  const scoredOldWay =
    smoke.rubricVersion === 1 && smoke.score !== null && Object.keys(smoke.marks).length === 0
  if (scoredOldWay && !regrading) {
    return (
      <div className="marksheet">
        <section className="marksheet-part">
          {shown.map((category) => (
            <div key={category.key} className="marksheet-head">
              <h2 className="eyebrow">{category.label}</h2>
              <span className="marksheet-rating num">
                {formatRating(smoke.ratings[category.key])} of 10
              </span>
            </div>
          ))}
          <p className="muted marksheet-note">
            Scored on the old 1 to 10 scales. That score stays unless you grade it again.
          </p>
          <button type="button" className="btn btn-quiet" onClick={() => setRegrading(true)}>
            Grade it again on the scoresheet
          </button>
        </section>
      </div>
    )
  }
  return (
    <div className="marksheet">
      {shown.map((category) => {
        const section = sectionPoints(category.key, smoke.marks)
        return (
          <section key={category.key} className="marksheet-part">
            <div className="marksheet-head">
              <h2 className="eyebrow">{category.label}</h2>
              <span className="marksheet-rating num" aria-live="polite">
                {section.earned} of {section.max}
              </span>
            </div>
            {sheetItems(category.key).map((item) => {
              const picked = pointsFor(item, smoke.marks)
              return (
                <fieldset key={item.key} className="scale mark">
                  <legend className="scale-legend">
                    <span className="scale-label">
                      {item.label} <span className="mark-max num">of {item.max}</span>
                    </span>
                    <span className="scale-covers">{item.ask}</span>
                  </legend>
                  <div className="mark-levels" role="radiogroup" aria-label={item.label}>
                    {Array.from({ length: item.max + 1 }, (_, points) => (
                      <button
                        // biome-ignore lint/suspicious/noArrayIndexKey: the chips are the numbers 0 to max
                        key={points}
                        type="button"
                        className="chip mark-level num"
                        role="radio"
                        aria-checked={picked === points}
                        aria-label={`${points} of ${item.max}`}
                        onClick={() => {
                          // The save goes first, in the same tick as the tap.
                          void markSmoke(smoke.id, item.key, points)
                          haptic()
                        }}
                      >
                        {points}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
