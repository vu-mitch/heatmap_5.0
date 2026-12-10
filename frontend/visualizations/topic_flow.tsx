import { MarkdownText } from '../components/markdown_text.tsx'
import { line, mean, range, rollup, scaleBand, scaleLinear, scalePoint, scaleSqrt, select } from 'd3'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { color, type Data, type Response } from '../lib/load_data.ts'
import { SentenceTooltip, type SentenceHover } from '../components/sentence_tooltip.tsx'

type Prediction = NonNullable<Response['predictions']>[number]

const NO_PREDICTIONS: readonly Prediction[] = []
const SENTENCE_WIDTH = 36
const FIRST_TOPIC_Y = 16
const TOPIC_ROW_HEIGHT = 28
const PROBABILITY_HEIGHT = 90
const assignedRadius = scaleSqrt([0, 1], [3, 9])

function getAverageTopicPositions(responses: Data['responses']) {
  const positions = responses.flatMap(({ predictions = [] }) =>
    predictions.map(({ topic }, index) => ({ topic, position: (index + 0.5) / predictions.length })))
  return rollup(positions, (entries) => mean(entries, ({ position }) => position) ?? 0, ({ topic }) => topic)
}

function createLayout(
  predictions: readonly Prediction[],
  labels: ReadonlyMap<number, string>,
  averagePositions: ReadonlyMap<number, number>,
) {
  const label = (id: number) => labels.get(id) ?? 'Unassigned'
  const topics = [...new Set(predictions.map(({ topic }) => topic))].sort((a, b) =>
    Number(a === -1) - Number(b === -1) ||
    (averagePositions.get(a) ?? 0) - (averagePositions.get(b) ?? 0))
  const left = Math.max(178, ...topics.map((topic) => label(topic).length * 7 + 28))
  const right = left + predictions.length * SENTENCE_WIDTH
  const sentenceBand = scaleBand<number>(range(predictions.length), [left, right])
  const sentenceWidth = sentenceBand.bandwidth()
  const sentenceX = (index: number) => sentenceBand(index)! + sentenceWidth / 2
  const lastTopicY = FIRST_TOPIC_Y + (topics.length - 1) * TOPIC_ROW_HEIGHT
  const topicPosition = scalePoint<number>(topics, [FIRST_TOPIC_Y, lastTopicY])
  const topicY = (topic: number) => topicPosition(topic)!
  const probabilityTop = lastTopicY + 68
  const baseline = probabilityTop + PROBABILITY_HEIGHT
  const probabilityY = scaleLinear([0, 1], [baseline, probabilityTop])
  const topicPath = line<Prediction>()
    .x((_, index) => sentenceX(index))
    .y(({ topic }) => topicY(topic))

  return {
    baseline, label, left, probabilityTop, probabilityY, right, sentenceBand, sentenceWidth, sentenceX, topics, topicY,
    width: right + 18,
    height: baseline + 58,
    path: topicPath(predictions) ?? undefined,
  }
}

function TopicFlowMarks({ response, predictions, layout, activeIndex, hoveredPrediction, onHover, onSelect }: {
  response: Response
  predictions: readonly Prediction[]
  layout: ReturnType<typeof createLayout>
  activeIndex: number
  hoveredPrediction: Prediction | undefined
  onHover: (hover: SentenceHover | null) => void
  onSelect: (index: number) => void
}) {
  const sentencesRef = useRef<SVGGElement>(null)

  useLayoutEffect(() => {
    if (!sentencesRef.current) return
    const { baseline, label, probabilityY, sentenceBand, sentenceWidth, sentenceX, topicY } = layout

    const marks = select(sentencesRef.current)
      .selectAll<SVGGElement, Prediction>('g.topic-flow-sentence')
      .data(predictions)
      .join((enter) => {
        const mark = enter.append('g').attr('class', 'topic-flow-sentence')
        mark.append('circle')
        mark.append('rect').attr('class', 'topic-flow-bar')
        mark.append('text').attr('text-anchor', 'middle')
        mark.append('rect')
          .attr('class', 'topic-flow-hit')
          .attr('fill', 'transparent')
          .attr('tabindex', 0)
          .attr('role', 'button')
        return mark
      })
      .attr('data-assigned', ({ topic }) => String(topic !== -1))

    marks.select('circle')
      .attr('cx', (_, index) => sentenceX(index))
      .attr('cy', ({ topic }) => topicY(topic))
      .attr('r', ({ topic, probability }) => topic === -1 ? 5 : assignedRadius(probability))
      .attr('fill', ({ topic, probability }) => topic === -1 ? '#798491' : color(probability))

    marks.select('rect.topic-flow-bar')
      .attr('display', ({ topic }) => topic === -1 ? 'none' : null)
      .attr('x', (_, index) => sentenceX(index) - 9)
      .attr('y', ({ probability }) => probabilityY(probability))
      .attr('width', 18)
      .attr('height', ({ probability }) => baseline - probabilityY(probability))
      .attr('fill', ({ probability }) => color(probability))

    marks.select('text')
      .attr('x', (_, index) => sentenceX(index))
      .attr('y', baseline + 20)
      .text((_, index) => index + 1)

    marks.select<SVGRectElement>('rect.topic-flow-hit').each(function (prediction, index) {
      const { topic, probability } = prediction
      const caption = `Sentence ${index + 1}: ${label(topic)}${topic !== -1 ? `, probability ${probability.toFixed(2)}` : ''}`

      select(this)
        .attr('x', sentenceBand(index)! + 1)
        .attr('y', 1)
        .attr('width', sentenceWidth - 2)
        .attr('height', baseline + 25)
        .attr('aria-label', caption)
        .on('pointerenter pointermove', (event: PointerEvent) => {
          onHover({ response, prediction, x: event.clientX, y: event.clientY })
        })
        .on('pointerleave blur', () => onHover(null))
        .on('focus', function () {
          const bounds = this.getBoundingClientRect()
          onHover({ response, prediction, x: bounds.left, y: bounds.top })
        })
        .on('click', () => onSelect(index))
        .on('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onSelect(index)
          }
        })
    })
  }, [layout, onHover, onSelect, predictions, response])

  useLayoutEffect(() => {
    if (!sentencesRef.current) return

    const marks = select(sentencesRef.current).selectAll<SVGGElement, Prediction>('g.topic-flow-sentence')
    marks.attr('data-selected', (_, index) => String(index === activeIndex))
    marks.select('rect.topic-flow-hit')
      .attr('aria-pressed', (_, index) => String(index === activeIndex))
      .attr('aria-describedby', (prediction) => hoveredPrediction === prediction ? 'sentence-probability-tooltip' : null)
  }, [activeIndex, hoveredPrediction, layout, predictions])

  return <g ref={sentencesRef} />
}

export function TopicFlow({ data, response }: { data: Data; response: Response }) {
  const [selected, setSelected] = useState(0)
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const predictions = response.predictions ?? NO_PREDICTIONS
  const labels = useMemo(() => new Map(data.topics.map(({ id, label }) => [id, label])), [data.topics])
  const averagePositions = useMemo(() => getAverageTopicPositions(data.responses), [data.responses])
  const layout = useMemo(
    () => createLayout(predictions, labels, averagePositions),
    [predictions, labels, averagePositions],
  )
  const { baseline, height, label, left, path, probabilityTop, probabilityY, right, topics, topicY, width } = layout
  const activeIndex = predictions[selected] ? selected : 0
  const active = predictions[activeIndex]

  if (!active) return <p>No sentence predictions for this response.</p>

  return (
    <section className="topic-flow" aria-labelledby="topic-flow-title">
      <h3 id="topic-flow-title">Sentence-by-sentence topic flow</h3>
      <p>Dot size and bar height show probability. Topics are ordered by their average relative position across responses.</p>
      <div className="topic-flow-scroll" tabIndex={0} aria-label="Scrollable topic flow chart">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}
          style={{ minWidth: Math.min(width, left + Math.max(12, predictions.length) * 28) }}
          aria-label="Topic and probability by sentence">
          {topics.map((topic) => (
            <g key={topic}>
              <text x={left - 12} y={topicY(topic)} textAnchor="end" dominantBaseline="middle">{label(topic)}</text>
              <line x1={left} x2={right} y1={topicY(topic)} y2={topicY(topic)} />
            </g>
          ))}
          <path className="topic-flow-path" d={path} stroke={color(0.7)} />
          <text x={left} y={probabilityTop - 23} fontWeight="600">Probability</text>
          {[1, 0.5, 0].map((tick) => {
            const y = probabilityY(tick)
            return <g key={tick}>
              <text x={left - 12} y={y} textAnchor="end" dominantBaseline="middle">{tick.toFixed(2)}</text>
              <line x1={left} x2={right} y1={y} y2={y} />
            </g>
          })}
          <TopicFlowMarks
            response={response}
            predictions={predictions}
            layout={layout}
            activeIndex={activeIndex}
            hoveredPrediction={hover?.prediction}
            onHover={setHover}
            onSelect={setSelected}
          />
          <text x={(left + right) / 2} y={baseline + 47} textAnchor="middle">Sentence in response</text>
        </svg>
      </div>
      {hover && <SentenceTooltip hover={hover} data={data} />}
      <div className="topic-flow-detail" aria-live="polite">
        <strong>Sentence {activeIndex + 1} · {label(active.topic)}{active.topic !== -1 && ` · ${active.probability.toFixed(2)} probability`}</strong>
        <div className="markdown-text"><MarkdownText text={response.response.slice(active.start, active.end)} /></div>
      </div>
    </section>
  )
}
