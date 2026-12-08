import { MarkdownText } from './markdown_text'
import { useMemo, useState } from 'react'
import { color, type Data, type Response } from './load_data'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip'

export function TopicFlow({ data, response }: { data: Data; response: Response }) {
  const [selected, setSelected] = useState(0)
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const predictions = response.predictions ?? []
  const averagePositions = useMemo(() => {
    const totals = new Map<number, { sum: number; count: number }>()
    for (const { predictions = [] } of data.responses) {
      predictions.forEach(({ topic }, index) => {
        const total = totals.get(topic) ?? { sum: 0, count: 0 }
        total.sum += (index + 0.5) / predictions.length
        total.count += 1
        totals.set(topic, total)
      })
    }
    return new Map([...totals].map(([id, { sum, count }]) => [id, sum / count]))
  }, [data.responses])

  if (!predictions.length) return <p>No sentence predictions for this response.</p>

  const label = (id: number) => data.topics.find((topic) => topic.id === id)?.label ?? 'Unassigned'
  const topics = [...new Set(predictions.map(({ topic }) => topic))].sort((a, b) =>
    Number(a === -1) - Number(b === -1) ||
    (averagePositions.get(a) ?? 0) - (averagePositions.get(b) ?? 0))
  const labels = topics.map(label)
  const left = Math.max(178, ...labels.map((name) => name.length * 7 + 28))
  const step = 36
  const right = left + predictions.length * step
  const rowY = (index: number) => 16 + index * 28
  const x = (index: number) => left + (index + 0.5) * step
  const probabilityTop = rowY(topics.length - 1) + 68
  const baseline = probabilityTop + 90
  const active = predictions[selected]

  return (
    <section className="topic-flow" aria-labelledby="topic-flow-title">
      <h3 id="topic-flow-title">Sentence-by-sentence topic flow</h3>
      <p>Dot size and bar height show probability. Topics are ordered by their average relative position across responses.</p>
      <div className="topic-flow-scroll" tabIndex={0} aria-label="Scrollable topic flow chart">
        <svg width={right + 18} height={baseline + 58} viewBox={`0 0 ${right + 18} ${baseline + 58}`}
          style={{ minWidth: Math.min(right + 18, left + Math.max(12, predictions.length) * 28) }}
          aria-label="Topic and probability by sentence">
          {labels.map((name, index) => (
            <g key={topics[index]}>
              <text x={left - 12} y={rowY(index)} textAnchor="end" dominantBaseline="middle">{name}</text>
              <line x1={left} x2={right} y1={rowY(index)} y2={rowY(index)} />
            </g>
          ))}
          <polyline fill="none" stroke={color(0.7)} points={predictions.map(({ topic }, index) => `${x(index)},${rowY(topics.indexOf(topic))}`).join(' ')} />
          <text x={left} y={probabilityTop - 23} fontWeight="600">Probability</text>
          {[1, 0.5, 0].map((tick) => {
            const y = baseline - tick * 90
            return <g key={tick}>
              <text x={left - 12} y={y} textAnchor="end" dominantBaseline="middle">{tick.toFixed(2)}</text>
              <line x1={left} x2={right} y1={y} y2={y} />
            </g>
          })}
          {predictions.map((prediction, index) => {
            const { topic, probability } = prediction
            const assigned = topic !== -1
            const caption = `Sentence ${index + 1}: ${label(topic)}${assigned ? `, probability ${probability.toFixed(2)}` : ''}`
            return (
              <g key={index} className="topic-flow-sentence" data-assigned={assigned} data-selected={selected === index}>
                <circle cx={x(index)} cy={rowY(topics.indexOf(topic))} r={assigned ? 3 + 6 * Math.sqrt(probability) : 5}
                  fill={assigned ? color(probability) : '#798491'} />
                {assigned && <rect x={x(index) - 9} y={baseline - probability * 90} width={18} height={probability * 90} fill={color(probability)} />}
                <text x={x(index)} y={baseline + 20} textAnchor="middle">{index + 1}</text>
                <rect className="topic-flow-hit" fill="transparent" x={x(index) - step / 2 + 1} y={1} width={step - 2} height={baseline + 25}
                  tabIndex={0} role="button" aria-label={caption} aria-pressed={selected === index}
                  aria-describedby={hover?.prediction === prediction ? 'sentence-probability-tooltip' : undefined}
                  onPointerEnter={(event) => setHover({ response, prediction, x: event.clientX, y: event.clientY })}
                  onPointerMove={(event) => setHover({ response, prediction, x: event.clientX, y: event.clientY })}
                  onPointerLeave={() => setHover(null)}
                  onFocus={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect()
                    setHover({ response, prediction, x: bounds.left, y: bounds.top })
                  }}
                  onBlur={() => setHover(null)}
                  onClick={() => setSelected(index)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelected(index)
                    }
                  }} />
              </g>
            )
          })}
          <text x={(left + right) / 2} y={baseline + 47} textAnchor="middle">Sentence in response</text>
        </svg>
      </div>
      {hover && <SentenceTooltip hover={hover} data={data} />}
      <div className="topic-flow-detail" aria-live="polite">
        <strong>Sentence {selected + 1} · {label(active.topic)}{active.topic !== -1 && ` · ${active.probability.toFixed(2)} probability`}</strong>
        <div className="markdown-text"><MarkdownText text={response.response.slice(active.start, active.end)} /></div>
      </div>
    </section>
  )
}
