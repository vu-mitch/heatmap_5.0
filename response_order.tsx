import { sort } from 'd3'
import type { Data } from './load_data'

export function usesSortTopic(order: string) {
  return order === 'probability' || order === 'first-occurrence'
}

export function orderResponses(data: Data, indices: number[], order: string, topicIndex: number) {
  const topicId = data.topics[topicIndex]?.id
  const scores = new Map(indices.map((index) => {
    const predictions = data.responses[index].predictions ?? []
    let score = 0
    if (order === 'probability') score = -(data.values[topicIndex]?.[index] ?? 0)
    if (order === 'coverage') score = -new Set(predictions.map(({ topic }) => topic).filter((id) => id !== -1)).size
    if (order === 'first-occurrence') {
      const first = predictions.findIndex(({ topic }) => topic === topicId)
      score = first < 0 ? Infinity : first / predictions.length
    }
    return [index, score] as const
  }))
  return sort(indices, (index) => data.responses[index].group, (index) => scores.get(index)!, (index) => index)
}

export function ResponseOrderOptions({ hasPredictions }: { hasPredictions: boolean }) {
  return <>
    <option value="probability">Selected topic probability (highest first)</option>
    <option value="first-occurrence" disabled={!hasPredictions}>
      First occurrence of selected topic<span className="response-order-line"> in response</span>
    </option>
    <option value="coverage" disabled={!hasPredictions}>Most topics first</option>
  </>
}

export function SortTopicSelect({ topics, value, onChange }: {
  topics: { index: number; label: string }[]; value: number; onChange: (index: number) => void
}) {
  return <label className="cell-response-display">
    <span>Sort topic</span>
    <select value={value} onChange={(event) => onChange(Number(event.currentTarget.value))}>
      {topics.map(({ index, label }) => <option key={index} value={index}>{label}</option>)}
    </select>
  </label>
}
