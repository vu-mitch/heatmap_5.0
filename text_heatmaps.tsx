import { ParentTopicLegend, parentTopicColor, parentTopicIndex, useParentTopics } from './parent_topics'
import { useState } from 'react'
import type { Cell } from './cell_details'
import type { Data, Response } from './load_data'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip'
import { topicColor } from './topic_colors'

function HighlightedText({ response, topics, hover, setHover, miniature = false }: {
  response: Response; topics: ReadonlyMap<number, { label: string; color: string }>
  hover: SentenceHover | null; setHover: (value: SentenceHover | null) => void; miniature?: boolean
}) {
  const predictions = response.predictions?.filter(({ filtered }) => !filtered) ?? []
  return (
    <>
      {predictions.map((prediction, index) => {
        const { start, end, topic } = prediction
        const label = topics.get(topic)
        const sentence = response.response.slice(start, end)
        const Text = label ? 'mark' : 'span'
        return (
          <span key={start}>
            {response.response.slice(predictions[index - 1]?.end ?? 0, start)}
            <Text style={label ? {
              backgroundColor: `color-mix(in srgb, ${label.color} 42%, white)`,
            } : undefined}
              tabIndex={miniature ? undefined : 0}
              aria-describedby={!miniature && hover?.prediction === prediction ? 'sentence-probability-tooltip' : undefined}
              onPointerMove={(event) => setHover({ prediction, x: event.clientX, y: event.clientY })}
              onPointerLeave={() => setHover(null)}
              onFocus={miniature ? undefined : (event) => {
                const bounds = event.currentTarget.getBoundingClientRect()
                setHover({ prediction, x: bounds.left, y: bounds.bottom })
              }}
              onBlur={() => setHover(null)}
            >{sentence}</Text>
          </span>
        )
      })}
      {response.response.slice(predictions.at(-1)?.end ?? 0)}
    </>
  )
}

export function TextHeatmaps({ data, cells }: { data: Data; cells: Cell[] }) {
  const [scope, setScope] = useState('selected')
  const allTopics = scope === 'all'
  const chosenParentMode = scope === 'chosen-parents'
  const parentMode = scope === 'parent' || chosenParentMode
  const parents = useParentTopics()
  const [hiddenTopics, setHiddenTopics] = useState<Set<number>>(() => new Set())
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const responses = [...new Set(cells.map(({ responseIndex }) => responseIndex))]
    .sort((a, b) => a - b)
    .map((index) => data.responses[index])
  const topics = new Map(data.topics.map(({ id, label }, index) => [id, { label, color: topicColor(index) }]))
  const presentTopics = new Set(responses.flatMap(({ predictions }) => predictions?.map(({ topic }) => topic) ?? []))
  const selectedTopics = new Set(cells.map(({ topicIndex }) => data.topics[topicIndex].id))
  const chosenParents = new Set([...selectedTopics].map(parentTopicIndex))
  const legendTopics = [...topics].filter(([id]) => allTopics ? presentTopics.has(id) : selectedTopics.has(id))
  const highlightedTopics = new Map(parentMode
    ? [...topics].filter(([id]) => {
      const parent = parentTopicIndex(id)
      return (!chosenParentMode || chosenParents.has(parent)) && !parents.hidden.has(parent)
    })
      .map(([id, topic]) => [id, { ...topic, color: parentTopicColor(id) }] as const)
    : legendTopics.filter(([id]) => !hiddenTopics.has(id)))

  return (
    <section aria-label="Text heatmaps">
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
      {parentMode ? <ParentTopicLegend topics={chosenParentMode ? selectedTopics : presentTopics} hidden={parents.hidden} onToggle={(parent) => {
        setHover(null)
        parents.toggle(parent)
      }} /> : <ul className="position-legend" aria-label="Topic colors">
        {legendTopics.map(([id, topic]) => (
          <li key={id}>
            <button type="button" aria-pressed={!hiddenTopics.has(id)} onClick={() => {
              setHover(null)
              setHiddenTopics((current) => {
                const next = new Set(current)
                if (!next.delete(id)) next.add(id)
                return next
              })
            }}>
              <span aria-hidden="true" style={{ background: topic.color }} />{topic.label}
            </button>
          </li>
        ))}
      </ul>}
      {data.key_groups.map((group, groupIndex) => {
        const items = responses.filter((response) => response.group === groupIndex)
        if (!items.length) return null
        return (
          <section key={group} className="position-group">
            <h4>{group}</h4>
            <div className="text-heatmap-grid">
              {items.map((response) => (
                <details key={response.id} className="text-heatmap-card" onToggle={() => setHover(null)}>
                  <summary aria-label={`Response ${response.id}`}>
                    <strong>{response.id}</strong>
                    <span className="text-heatmap-miniature" aria-hidden="true"
                      style={{ fontSize: Math.max(4, Math.min(7, 7 * Math.sqrt(900 / Math.max(1, response.response.length)))) }}>
                      <HighlightedText response={response} topics={highlightedTopics} hover={hover} setHover={setHover} miniature />
                    </span>
                  </summary>
                  <p className="text-heatmap-expanded">
                    <HighlightedText response={response} topics={highlightedTopics} hover={hover} setHover={setHover} />
                  </p>
                </details>
              ))}
            </div>
          </section>
        )
      })}
      {hover && <SentenceTooltip hover={hover} topics={data.topics} />}
    </section>
  )
}
