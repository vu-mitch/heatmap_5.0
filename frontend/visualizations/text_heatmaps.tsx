import { group, scaleOrdinal, scaleSqrt, sort } from 'd3'
import { useMemo, useState } from 'react'
import { MarkdownText } from '../components/markdown_text.tsx'
import { ParentTopicLegend, parentTopicColor, parentTopicIndex, useParentTopics } from '../components/parent_topics.tsx'
import type { Cell } from '../components/cell_details.tsx'
import type { Data, Response, SentencePrediction } from '../lib/load_data.ts'
import { SentenceTooltip, type SentenceHover } from '../components/sentence_tooltip.tsx'
import { topicColor } from '../lib/topic_colors.ts'

const MIN_PREVIEW_FONT_SIZE = 4
const MAX_PREVIEW_FONT_SIZE = 7
const FULL_SIZE_PREVIEW_LENGTH = 900
const previewFontSize = scaleSqrt(
  [(MIN_PREVIEW_FONT_SIZE / MAX_PREVIEW_FONT_SIZE) ** 2, 1],
  [MIN_PREVIEW_FONT_SIZE, MAX_PREVIEW_FONT_SIZE],
).clamp(true)

type TopicDisplay = { label: string; color: string }
type ResponseHighlightProps = {
  response: Response
  highlightedTopics: ReadonlyMap<number, TopicDisplay>
  hoveredPrediction: SentencePrediction | undefined
  onHover: (hover: SentenceHover | null) => void
}

function HighlightedText({
  response, predictions, highlightedTopics, hoveredPrediction, onHover, miniature = false,
}: ResponseHighlightProps & { predictions: SentencePrediction[]; miniature?: boolean }) {
  const clearHover = () => onHover(null)

  return <MarkdownText text={response.response} ranges={predictions} inline={miniature}
    renderRange={(index, content, first) => {
      const prediction = predictions[index]
      const topic = highlightedTopics.get(prediction.topic)
      const Text = topic ? 'mark' : 'span'
      return (
        <Text style={topic ? {
          backgroundColor: `color-mix(in srgb, ${topic.color} 42%, white)`,
        } : undefined}
          tabIndex={!miniature && first ? 0 : undefined}
          aria-describedby={!miniature && hoveredPrediction === prediction ? 'sentence-probability-tooltip' : undefined}
          onPointerMove={(event) => onHover({ response, prediction, x: event.clientX, y: event.clientY })}
          onPointerLeave={clearHover}
          onFocus={miniature ? undefined : (event) => {
            const bounds = event.currentTarget.getBoundingClientRect()
            onHover({ response, prediction, x: bounds.left, y: bounds.bottom })
          }}
          onBlur={clearHover}
        >{content}</Text>
      )
    }} />
}

function ResponseCard(props: ResponseHighlightProps) {
  const { response, onHover } = props
  const predictions = useMemo(
    () => response.predictions?.filter(({ filtered }) => !filtered) ?? [],
    [response.predictions],
  )
  const fontSize = previewFontSize(FULL_SIZE_PREVIEW_LENGTH / Math.max(1, response.response.length))

  return (
    <details className="text-heatmap-card" onToggle={() => onHover(null)}>
      <summary aria-label={`Response ${response.id}`}>
        <strong>{response.id}</strong>
        <span className="text-heatmap-miniature" aria-hidden="true" style={{ fontSize }}>
          <HighlightedText {...props} predictions={predictions} miniature />
        </span>
      </summary>
      <div className="text-heatmap-expanded markdown-text">
        <HighlightedText {...props} predictions={predictions} />
      </div>
    </details>
  )
}

function visibleParentTopics(
  topics: ReadonlyMap<number, TopicDisplay>,
  hiddenParents: ReadonlySet<number>,
  allowedParents?: ReadonlySet<number>,
) {
  const visibleTopics = new Map<number, TopicDisplay>()
  for (const [id, topic] of topics) {
    const parent = parentTopicIndex(id)
    if (hiddenParents.has(parent) || (allowedParents && !allowedParents.has(parent))) continue
    visibleTopics.set(id, { ...topic, color: parentTopicColor(id) })
  }
  return visibleTopics
}

export function TextHeatmaps({ data, cells }: { data: Data; cells: Cell[] }) {
  const [scope, setScope] = useState('selected')
  const allTopics = scope === 'all'
  const chosenParentMode = scope === 'chosen-parents'
  const parentMode = scope === 'parent' || chosenParentMode
  const parents = useParentTopics()
  const [hiddenTopics, setHiddenTopics] = useState<Set<number>>(() => new Set())
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const { responsesByGroup, presentTopics } = useMemo(() => {
    const responseIndices = new Set(cells.map(({ responseIndex }) => responseIndex))
    const sortedIndices: number[] = sort(responseIndices)
    const responses = sortedIndices.map((index) => data.responses[index])
    return {
      responsesByGroup: group(responses, (response) => response.group),
      presentTopics: new Set(responses.flatMap(({ predictions }) => predictions?.map(({ topic }) => topic) ?? [])),
    }
  }, [cells, data.responses])
  const topics = useMemo(() => {
    const colorByTopic = scaleOrdinal(
      data.topics.map(({ id }) => id),
      data.topics.map((_, index) => topicColor(index)),
    )
    return new Map(data.topics.map(({ id, label }) => [id, { label, color: colorByTopic(id) }]))
  }, [data.topics])
  const selectedTopics = new Set(cells.map(({ topicIndex }) => data.topics[topicIndex].id))
  const chosenParents = new Set([...selectedTopics].map(parentTopicIndex))
  const legendTopics = [...topics].filter(([id]) => allTopics ? presentTopics.has(id) : selectedTopics.has(id))
  const highlightedTopics = parentMode
    ? visibleParentTopics(topics, parents.hidden, chosenParentMode ? chosenParents : undefined)
    : new Map(legendTopics.filter(([id]) => !hiddenTopics.has(id)))

  const toggleTopic = (id: number) => {
    setHover(null)
    setHiddenTopics((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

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
            <button type="button" aria-pressed={!hiddenTopics.has(id)} onClick={() => toggleTopic(id)}>
              <span aria-hidden="true" style={{ background: topic.color }} />{topic.label}
            </button>
          </li>
        ))}
      </ul>}
      {data.key_groups.map((groupLabel, groupIndex) => {
        const responses = responsesByGroup.get(groupIndex)
        if (!responses?.length) return null
        return (
          <section key={groupIndex} className="position-group">
            <h4>{groupLabel}</h4>
            <div className="text-heatmap-grid">
              {responses.map((response) => (
                <ResponseCard key={response.id} response={response} highlightedTopics={highlightedTopics}
                  hoveredPrediction={hover?.prediction} onHover={setHover} />
              ))}
            </div>
          </section>
        )
      })}
      {hover && <SentenceTooltip hover={hover} data={data} />}
    </section>
  )
}
