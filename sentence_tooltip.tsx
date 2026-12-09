import { ChartTooltip } from './chart_tooltip'
import { MarkdownText } from './markdown_text'
import { prob_format, type Data, type Response, type SentencePrediction } from './load_data'

export type SentenceHover = { response: Response; prediction: SentencePrediction; x: number; y: number }

export function SentenceTooltip({ hover, data, showProbability = true }: {
  hover: SentenceHover
  data: Data
  showProbability?: boolean
}) {
  const { prediction, response } = hover
  const sentence = response.response.slice(prediction.start, prediction.end).trim()
  return (
    <ChartTooltip id="sentence-probability-tooltip" x={hover.x} y={hover.y}>
      <strong>{data.topics.find((topic) => topic.id === prediction.topic)?.label ?? 'Unassigned'}</strong>
      <small>{response.id} · {data.key_groups[response.group]}</small>
      {showProbability && prediction.topic !== -1 && (
        <span className="tooltip-value">Probability {prob_format(prediction.probability)}</span>
      )}
      {sentence && <div className="tooltip-text markdown-text"><MarkdownText text={sentence} /></div>}
    </ChartTooltip>
  )
}
