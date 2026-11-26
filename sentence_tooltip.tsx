import { color, type Data, type SentencePrediction } from './load_data'

export type SentenceHover = { prediction: SentencePrediction; sentence?: string; x: number; y: number }

export function SentenceTooltip({ hover, topics }: { hover: SentenceHover; topics: Data['topics'] }) {
  const above = hover.y > (hover.sentence ? window.innerHeight / 2 : window.innerHeight - 140)
  const availableHeight = above ? hover.y - 20 : window.innerHeight - hover.y - 24
  return (
    <span
      id="sentence-probability-tooltip"
      className="sentence-probability-tooltip"
      role="tooltip"
      style={{
        left: `clamp(8px, ${hover.x + 12}px, 100vw - var(--tooltip-width) - 8px)`,
        top: hover.y + (above ? -12 : 16),
        transform: above ? 'translateY(-100%)' : undefined,
        maxHeight: hover.sentence ? availableHeight : undefined,
        overflow: hover.sentence ? 'auto' : undefined,
      }}
    >
      <strong>{topics.find((topic) => topic.id === hover.prediction.topic)?.label ?? 'Unassigned'}</strong>
      {hover.prediction.topic !== -1 && (
        <>
          <span className="sentence-tooltip-value">
            <span>Probability</span>
            <span>{hover.prediction.probability}</span>
          </span>
          <span className="sentence-tooltip-track" aria-hidden="true">
            <span style={{ width: `${hover.prediction.probability * 100}%`, backgroundColor: color(hover.prediction.probability) }} />
          </span>
        </>
      )}
      {hover.sentence && <span className="sentence-tooltip-text">{hover.sentence}</span>}
    </span>
  )
}
