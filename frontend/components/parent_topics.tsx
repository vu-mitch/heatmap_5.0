import { schemeDark2 } from 'd3'
import { useState } from 'react'


// GPT SOL 6.2 categorization
export const PARENT_TOPICS = [
  { label: 'What language models are', ids: [10, 14, 16, 17, 24, 26, 28] },
  { label: 'Model families, architectures, and evolution', ids: [0, 1, 2, 9, 15, 25, 32] },
  { label: 'Training and learning language patterns', ids: [3, 5, 8, 30] },
  { label: 'Sequence prediction and text generation', ids: [6, 7, 12, 13, 23] },
  { label: 'Language processing tasks and applications', ids: [11, 18, 19, 20, 21, 22, 27, 29, 33, 34] },
  { label: 'Writing assistance and conversation', ids: [4, 31, 35] },
  { label: 'Uncategorized', ids: [] },
]
const parentByTopicId = new Map(PARENT_TOPICS.flatMap(({ ids }, parent) => ids.map((id) => [id, parent] as const)))

export function parentTopicIndex(id: number) {
  return parentByTopicId.get(id) ?? PARENT_TOPICS.length - 1
}

export function useParentTopics() {
  const [hidden, setHidden] = useState<Set<number>>(() => new Set())
  const toggle = (parent: number) => {
    setHidden((current) => {
      const next = new Set(current)
      if (!next.delete(parent)) next.add(parent)
      return next
    })
  }
  return { hidden, toggle }
}

export function ParentTopicLegend({ topics, hidden, onToggle }: {
  topics: ReadonlySet<number>; hidden: ReadonlySet<number>; onToggle: (parent: number) => void
}) {
  const parents = new Set([...topics].filter((id) => id !== -1).map(parentTopicIndex))
  return <ul className="position-legend" aria-label="Parent topic colors">
    {PARENT_TOPICS.map(({ label }, index) => parents.has(index) && (
      <li key={label}>
        <button type="button" aria-pressed={!hidden.has(index)} onClick={() => onToggle(index)}>
          <span aria-hidden="true" style={{ background: schemeDark2[index] }} />{label}
        </button>
      </li>
    ))}
  </ul>
}

export const parentTopicColor = (id: number) => schemeDark2[parentTopicIndex(id)]
