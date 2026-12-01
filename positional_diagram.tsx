import { ParentTopicLegend, parentTopicColor, parentTopicIndex, useParentTopics } from './parent_topics'
import { useState } from 'react'
import type { Cell } from './cell_details'
import type { Data } from './load_data'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip'
import { topicColor } from './topic_colors'
import { orderResponses, ResponseOrderOptions, SortTopicSelect, usesSortTopic } from './response_order'

export function PositionalDiagram({ data, cells, transition }: 
  {
  data: Data; cells: Cell[]
  transition?: { responses: ReadonlyMap<number, ReadonlySet<number>>; topics: number[] }
  }) {
  const [scope, setScope] = useState('selected')
  const [responseOrder, setResponseOrder] = useState('original')
  const [sortTopic, setSortTopic] = useState(cells[0]?.topicIndex ?? 0)
  const [topicOverrides, setTopicOverrides] = useState<Map<number, boolean>>(() => new Map())
  const [[start, end], setRange] = useState<[number, number]>([0, 100])
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const parents = useParentTopics()

  const allTopics = scope === 'all'
  const chosenParentMode = scope === 'chosen-parents'
  const parentMode = scope === 'parent' || chosenParentMode

  const ticks = [0, 25, 50, 75, 100].filter((tick) => tick >= start && tick <= end) 
  // 
  const selectedTopics = new Set(transition?.topics ?? cells.map(({ topicIndex }) => data.topics[topicIndex].id))
  const chosenParents = new Set([...selectedTopics].map(parentTopicIndex))
  const indices = transition ? [...transition.responses.keys()] : [...new Set(cells.map((cell) => cell.responseIndex))]

  const responses = orderResponses(data, indices, responseOrder, sortTopic)
    .map((index) => ({ ...data.responses[index], highlighted: transition?.responses.get(index) }))

  const visibleResponses = responses.map((response) => {
    const predictions = response.predictions ?? []
    // Filter predictions to only include those that are within the selected range
    // if start = 0 and end = 100: [ { prediction: p0, index: 0, width: 25 }, { prediction: p1, index: 1, width: 25 },
    // { prediction: p2, index: 2, width: 25 }, { prediction: p3, index: 3, width: 25 },
    const segments = predictions.flatMap((prediction, index) => {
      const left = Math.max(start, index * 100 / predictions.length)
      const right = Math.min(end, (index + 1) * 100 / predictions.length)
      return right > left ? [{ prediction, index, width: (right - left) / (end - start) * 100 }] : []
    })
    return { ...response, segments }
  })

  const presentTopics = new Set(visibleResponses.flatMap(({ segments }) => segments.map(({ prediction }) => prediction.topic)))
  const topicColors = new Map(data.topics.map(({ id }, index) => [id, topicColor(index)]))
  const labels = new Map(data.topics.map(({ id, label }) => [id, label]))

  const inScope = (id: number) => id === -1 || allTopics || selectedTopics.has(id)
  const isVisible = (id: number) => topicOverrides.get(id) ?? inScope(id)

  const legendTopics = data.topics.filter(({ id }) =>
    selectedTopics.has(id) || (presentTopics.has(id) && (allTopics || topicOverrides.has(id))))
  
  if (presentTopics.has(-1)) legendTopics.push({ id: -1, label: 'Unassigned' })
  const hasOtherTopics = [...presentTopics].some((id) => !inScope(id) && !topicOverrides.has(id))

  function toggleTopic(id: number) {
    setHover(null)
    setTopicOverrides((current) => {
      const next = new Map(current)
      next.set(id, !(current.get(id) ?? inScope(id)))
      return next
    })
  }

  return (
    <section className="position-diagram" aria-label="Sentence position by response">
      {!transition && <><div className="position-order-controls">
        <label className="cell-response-display">
          <span>Response order</span>
          <select className="response-order-menu" value={responseOrder} onChange={(event) => {
            setHover(null)
            setResponseOrder(event.currentTarget.value)
          }}>
            <option value="original">Response ID</option>
            <ResponseOrderOptions hasPredictions={responses.some((response) => response.predictions?.length)} />
          </select>
        </label>
        <label className="cell-response-display">
          <span>Topic scope</span>
          <select value={scope} onChange={(event) => {
            setHover(null)
            setScope(event.currentTarget.value)
          }}>
            <option value="selected">Selected topics</option>
            <option value="chosen-parents">Selected parent topics</option>
            <option value="all">All topics</option>
          <option value="parent">All parent topics</option>
          </select>
        </label>
        {usesSortTopic(responseOrder) && <SortTopicSelect value={sortTopic} onChange={(index) => {
          setHover(null)
          setSortTopic(index)
        }} topics={data.topics.map(({ label }, index) => ({ index, label }))} />}
      </div>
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
      </>}
      {!transition && <p>One row per selected response, one block per sentence. Stronger color shows higher probability.</p>}
      {!transition && (parentMode ? <ParentTopicLegend topics={chosenParentMode ? selectedTopics : presentTopics} hidden={parents.hidden} onToggle={(parent) => {
        setHover(null)
        parents.toggle(parent)
      }} /> : <ul className="position-legend" aria-label="Topic colors">
        {legendTopics.map(({ id, label }) => (
          <li key={id}>
            <button type="button" aria-pressed={isVisible(id)} onClick={() => toggleTopic(id)}>
              <span aria-hidden="true" className={id === -1 ? 'position-unassigned' : undefined}
                style={{ background: topicColors.get(id) }} />{label}
            </button>
          </li>
        ))}
        {hasOtherTopics && <li><span className="position-other" />Other topics</li>}
      </ul>)}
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
                    {response.segments.length === 0 && <small>No sentence predictions</small>}
                    {response.segments.map(({ prediction, index: sentenceIndex, width }) => {
                      const flex = `0 0 ${width}%`
                      if (prediction.filtered) {
                        return <span key={prediction.start} style={{ flex }} />
                      }

                      const { topic, probability } = prediction
                      const parent = parentMode && topic !== -1 ? parentTopicIndex(topic) : null
                      const outsideScope = chosenParentMode && parent !== null && !chosenParents.has(parent)
                      const hidden = parent === null ? topicOverrides.get(topic) === false : parents.hidden.has(parent)

                      let visible: boolean

                      if (transition) {
                        visible = response.highlighted?.has(sentenceIndex) ?? false
                      } else if (parent === null) {
                        visible = isVisible(topic)
                      } else {
                        visible = !outsideScope && !hidden
                      }

                      const hue = visible ? (parent === null ? topicColors.get(topic) : parentTopicColor(topic)) : undefined
                      const sentence = response.response.slice(prediction.start, prediction.end).trim()

                      function showPointerTooltip(event: React.PointerEvent<HTMLButtonElement>) {
                        setHover({
                          prediction,
                          sentence,
                          x: event.clientX,
                          y: event.clientY,
                        })
                      }

                      return (
                        <button key={prediction.start} type="button" aria-pressed={transition ? undefined : visible} aria-disabled={outsideScope || undefined}
                          className={hidden ? 'position-hidden' : topic === -1 ? 'position-unassigned' : 'position-other'}
                          style={{
                            flex,
                            background: hue ? `color-mix(in srgb, ${hue} ${40 + probability * 60}%, white)` : undefined,
                          }}
                          aria-label={`Sentence ${sentenceIndex + 1} · ${labels.get(topic) ?? 'Unassigned'}${topic === -1 ? '' : ` · p = ${probability}`}`}
                          aria-describedby={hover?.prediction === prediction ? 'sentence-probability-tooltip' : undefined}
                          onClick={() => {
                            if (transition || outsideScope) return
                            if (parent === null) toggleTopic(topic)
                            else {
                              setHover(null)
                              parents.toggle(parent)
                            }
                          }}
                          onPointerEnter={showPointerTooltip}
                          onPointerMove={showPointerTooltip}
                          onPointerLeave={() => setHover(null)}
                          onFocus={(event) => {
                            const bounds = event.currentTarget.getBoundingClientRect()
                            setHover({ prediction, sentence, x: bounds.left, y: bounds.bottom })
                          }}
                          onBlur={() => setHover(null)}
                        />
                      )
                    })}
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
