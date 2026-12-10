import { sort } from 'd3'
import type { Data } from '../lib/load_data.ts'

export function usesSortTopic(order: string) {
  return order === 'probability' || order === 'first-occurrence'
}

function responseSortKey(data: Data, order: string, topicIndex: number): (responseIndex: number) => number {
  switch (order) {
    case 'probability': {
      const probabilities = data.values[topicIndex]
      return (responseIndex) => -(probabilities?.[responseIndex] ?? 0)
    }
    case 'coverage':
      return (responseIndex) => {
        const predictions = data.responses[responseIndex].predictions ?? []
        const assignedTopics = new Set<number>()
        for (const { topic } of predictions) {
          if (topic !== -1) assignedTopics.add(topic)
        }
        return -assignedTopics.size
      }
    case 'first-occurrence': {
      const topicId = data.topics[topicIndex]?.id
      return (responseIndex) => {
        const predictions = data.responses[responseIndex].predictions ?? []
        const firstSentence = predictions.findIndex(({ topic }) => topic === topicId)
        return firstSentence === -1 ? Infinity : firstSentence / predictions.length
      }
    }
    default:
      return () => 0
  }
}

export function orderResponses(data: Data, indices: number[], order: string, topicIndex: number): number[] {
  return sort(
    indices,
    (responseIndex) => data.responses[responseIndex].group,
    responseSortKey(data, order, topicIndex),
    (responseIndex) => responseIndex,
  )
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
