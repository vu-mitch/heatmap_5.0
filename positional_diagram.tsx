import { useState } from 'react'
import type { Cell } from './cell_details'
import type { Data } from './load_data'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip'

const topicPalette = ['#1682f5', '#f66b24', '#0eab88', '#8755ef', '#e83f81',
  '#009fc6', '#e6a000', '#5065ef', '#60a928', '#ef504a']

export function PositionalDiagram({ data, cells }: { data: Data; cells: Cell[] }) {
  const [allTopics, setAllTopics] = useState(false)
  const [[start, end], setRange] = useState<[number, number]>([0, 100])
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const ticks = [0, 25, 50, 75, 100].filter((tick) => tick >= start && tick <= end)
  const selectedTopics = new Set(cells.map(({ topicIndex }) => data.topics[topicIndex].id))
  const responses = [...new Set(cells.map(({ responseIndex }) => responseIndex))]
    .sort((a, b) => a - b)
    .map((index) => data.responses[index])
  const visibleResponses = responses.map((response) => {
    const predictions = response.predictions ?? []
    const segments = predictions.flatMap((prediction, index) => {
      const left = Math.max(start, index * 100 / predictions.length)
      const right = Math.min(end, (index + 1) * 100 / predictions.length)
      return right > left ? [{ prediction, index, width: (right - left) / (end - start) * 100 }] : []
    })
    return { ...response, segments }
  })
  const presentTopics = new Set(visibleResponses.flatMap(({ segments }) => segments.map(({ prediction }) => prediction.topic)))
  const topicColors = new Map(data.topics.map(({ id }, index) =>
    [id, topicPalette[index] ?? `hsl(${(index * 137.508) % 360} 82% 48%)`]))
  const labels = new Map(data.topics.map(({ id, label }) => [id, label]))
  const visibleTopics = allTopics ? presentTopics : selectedTopics
  const hasOtherTopics = [...presentTopics].some((id) => topicColors.has(id) && !visibleTopics.has(id))

  return (
    <section className="position-diagram" aria-label="Sentence position by response">
      <label className="cell-response-display">
        <span>Topic scope</span>
        <select value={allTopics ? 'all' : 'selected'} onChange={(event) => {
          setHover(null)
          setAllTopics(event.currentTarget.value === 'all')
        }}>
          <option value="selected">Selected topics only</option>
          <option value="all">All topics</option>
        </select>
      </label>
      <div className="position-range" role="group" aria-label="Position range">
        <span>Position range</span>
        <div className="position-range-track" style={{
          background: `linear-gradient(to right, #dce6f0 ${start}%, #1682f5 ${start}% ${end}%, #dce6f0 ${end}%)`,
        }}>
          <input type="range" min={0} max={100} step={25} value={start} aria-label="Range start"
            aria-valuetext={`${start}%`} onChange={(event) => {
              setHover(null)
              setRange([Math.min(event.currentTarget.valueAsNumber, end - 25), end])
            }} />
          <input type="range" min={0} max={100} step={25} value={end} aria-label="Range end"
            aria-valuetext={`${end}%`} onChange={(event) => {
              setHover(null)
              setRange([start, Math.max(event.currentTarget.valueAsNumber, start + 25)])
            }} />
        </div>
        <strong>{start}%–{end}%</strong>
      </div>
      <p>One row per selected response, one block per sentence. Stronger color shows higher probability.</p>
      <ul className="position-legend" aria-label="Topic colors">
        {data.topics.filter(({ id }) => visibleTopics.has(id)).map(({ id, label }) => (
          <li key={id}><span style={{ background: topicColors.get(id) }} />{label}</li>
        ))}
        {hasOtherTopics && <li><span className="position-other" />Other topics</li>}
        {presentTopics.has(-1) && <li><span className="position-unassigned" />Unassigned</li>}
      </ul>
      <div className="position-plot">
        <div className="position-row position-axis">
          <span>Response</span>
          <div>
            <span className="position-axis-title">Position in response</span>
            <div className="position-ticks">{(ticks.length === 2 ? [start, (start + end) / 2, end] : ticks)
              .map((tick) => <span key={tick}>{tick}%</span>)}</div>
          </div>
        </div>
        {data.key_groups.map((group, index) => {
          const groupResponses = visibleResponses.filter((response) => response.group === index)
          if (!groupResponses.length) return null
          return (
            <section key={group} aria-label={group} className="position-group">
              <h4>{group}</h4>
              {groupResponses.map((response) => (
                <div className="position-row" key={response.id}>
                  <strong>{response.id}</strong>
                  <div className="position-track">
                    {response.segments.length ? response.segments.map(({ prediction, index: sentenceIndex, width }) => {
                      const { topic, probability } = prediction
                      const hue = visibleTopics.has(topic) ? topicColors.get(topic) : undefined
                      return (
                        <span key={prediction.start} tabIndex={0}
                          className={topic === -1 ? 'position-unassigned' : 'position-other'}
                          style={{
                            flex: `0 0 ${width}%`,
                            background: hue ? `color-mix(in srgb, ${hue} ${40 + probability * 60}%, white)` : undefined,
                          }}
                          aria-label={`Sentence ${sentenceIndex + 1} · ${labels.get(topic) ?? 'Unassigned'}${topic === -1 ? '' : ` · p = ${probability}`}`}
                          aria-describedby={hover?.prediction === prediction ? 'sentence-probability-tooltip' : undefined}
                          onPointerMove={(event) => setHover({ prediction, x: event.clientX, y: event.clientY })}
                          onPointerLeave={() => setHover(null)}
                          onFocus={(event) => {
                            const bounds = event.currentTarget.getBoundingClientRect()
                            setHover({ prediction, x: bounds.left, y: bounds.bottom })
                          }}
                          onBlur={() => setHover(null)}
                        />
                      )
                    }) : <small>No sentence predictions</small>}
                  </div>
                </div>
              ))}
            </section>
          )
        })}
      </div>
      {hover && <SentenceTooltip hover={hover} topics={data.topics} />}
    </section>
  )
}
