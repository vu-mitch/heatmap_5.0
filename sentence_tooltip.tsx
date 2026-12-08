import { MarkdownText } from './markdown_text'
import { prob_format, type Data, type Response, type SentencePrediction } from './load_data'

export type SentenceHover = { response: Response; prediction: SentencePrediction; x: number; y: number }

export function SentenceTooltip({ hover, data }: { hover: SentenceHover; data: Data }) {
  const { prediction, response } = hover
  const sentence = response.response.slice(prediction.start, prediction.end).trim()
  const above = hover.y > window.innerHeight / 2
  const availableHeight = above ? hover.y - 20 : window.innerHeight - hover.y - 24
  return (
    <div
      id="sentence-probability-tooltip"
      className="tooltip sentence-probability-tooltip"
      role="tooltip"
      style={{
        left: `clamp(8px, ${hover.x + 12}px, 100vw - var(--tooltip-max-width) - 8px)`,
        top: hover.y + (above ? -12 : 16),
        transform: above ? 'translateY(-100%)' : undefined,
        maxHeight: availableHeight,
      }}
    >
      <strong>{data.topics.find((topic) => topic.id === prediction.topic)?.label ?? 'Unassigned'}</strong>
      <small>{response.id} · {data.key_groups[response.group]}</small>
      {prediction.topic !== -1 && (
        <span className="tooltip-value">Probability {prob_format(prediction.probability)}</span>
      )}
      {sentence && <div className="tooltip-text markdown-text"><MarkdownText text={sentence} /></div>}
    </div>
  )
}
