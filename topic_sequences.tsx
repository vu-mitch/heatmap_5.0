 import { useState } from 'react'
import { PositionalDiagram } from './positional_diagram'
import type { Data } from './load_data'
import { topicColor } from './topic_colors'

export function TopicSequences({ data, responseIndices }: { data: Data; responseIndices: number[] }) {
  const [excluded, setExcluded] = useState<number[]>([])
  const [selectedLength, setSelectedLength] = useState<number | null>(null)
  const [selectedResponseCount, setSelectedResponseCount] = useState<number | null>(null)
  const [selectedChain, setSelectedChain] = useState('')
  const labels = new Map(data.topics.map(({ id, label }) => [id, label]))
  const colors = new Map(data.topics.map(({ id }, index) => [id, topicColor(index)]))
  const label = (id: number) => labels.get(id) ?? `Topic ${id}`
  const sequences = responseIndices.filter((index) => !excluded.includes(index)).map((index) => {
    const runs: { topic: number; first: number; last: number }[] = []
    data.responses[index].predictions?.forEach(({ topic }, sentence) => {
      if (topic === -1) return
      const previous = runs.at(-1)
      if (previous?.topic === topic) previous.last = sentence
      else runs.push({ topic, first: sentence, last: sentence })
    })
    return { index, runs }
  })
  const chains = new Map<string, { topics: number[]; occurrences: Map<number, number[]> }>()
  for (const { index, runs } of sequences) {
    for (let start = 0; start < runs.length - 1; start++) {
      let key = String(runs[start].topic)
      for (let end = start + 1; end < runs.length; end++) {
        key += `:${runs[end].topic}`
        let chain = chains.get(key)
        if (!chain) {
          chain = { topics: runs.slice(start, end + 1).map(({ topic }) => topic), occurrences: new Map() }
          chains.set(key, chain)
        }
        const starts = chain.occurrences.get(index) ?? []
        starts.push(start)
        chain.occurrences.set(index, starts)
      }
    }
  }
  const ranked = [...chains].filter(([, chain]) => chain.occurrences.size >= 2)
    .sort(([keyA, a], [keyB, b]) => b.occurrences.size - a.occurrences.size ||
      b.topics.length - a.topics.length || keyA.localeCompare(keyB))
  const countsByLength = new Map<number, number>()
  for (const [, { topics }] of ranked) {
    const length = topics.length
    countsByLength.set(length, (countsByLength.get(length) ?? 0) + 1)
  }
  const lengths = [...countsByLength].sort(([a], [b]) => a - b)
  const chainsAtLength = ranked.filter(([, { topics }]) => topics.length === selectedLength)
  const countsBySupport = new Map<number, number>()
  for (const [, { occurrences }] of chainsAtLength) {
    const count = occurrences.size
    countsBySupport.set(count, (countsBySupport.get(count) ?? 0) + 1)
  }
  const activeLength = selectedLength !== null && countsByLength.has(selectedLength) ? selectedLength : ''
  const activeSupport = selectedResponseCount !== null && countsBySupport.has(selectedResponseCount) ? selectedResponseCount : ''
  const visibleChains = chainsAtLength.filter(([, { occurrences }]) => occurrences.size === activeSupport)
  const active = visibleChains.find(([key]) => key === selectedChain)?.[1]
  const highlights = new Map<number, Set<number>>()
  if (active) {
    for (const { index, runs } of sequences) {
      const starts = active.occurrences.get(index)
      if (!starts) continue
      const sentences = new Set<number>()
      for (const start of starts) {
        for (let step = start + 1; step < start + active.topics.length; step++) {
          sentences.add(runs[step - 1].last)
          sentences.add(runs[step].first)
        }
      }
      highlights.set(index, sentences)
    }
  }
  const responseLabel = (index: number) => {
    const { id, group } = data.responses[index]
    return [id, data.key_groups[group]].filter(Boolean).join(' · ')
  }

  return (
    <section className="topic-sequences">
      <details>
        <summary>Responses ({sequences.length} of {responseIndices.length} selected)</summary>
        <div className="topic-sequence-picker">
          <div>
            <button type="button" onClick={() => setExcluded([])}>Select all</button>{' '}
            <button type="button" onClick={() => setExcluded(responseIndices)}>Clear selection</button>
          </div>
          {responseIndices.map((index) => (
            <label key={index}>
              <input type="checkbox" checked={!excluded.includes(index)} onChange={(event) => {
                const checked = event.currentTarget.checked
                setExcluded((current) => checked ? current.filter((item) => item !== index) : [...current, index])
              }} /> {responseLabel(index)}
            </label>
          ))}
        </div>
      </details>
      <h3>Shared topic chains</h3>
      {lengths.length ? <>
        <p>Each chain contains successive assigned topics and appears in at least two selected responses.</p>
        <div className="topic-chain-filters">
          <label>
            <span>Topics per chain</span>
            <select value={activeLength} onChange={(event) => {
              setSelectedLength(Number(event.currentTarget.value) || null)
              setSelectedResponseCount(null)
              setSelectedChain('')
            }}>
              <option value="">Choose a chain length</option>
              {lengths.map(([length, count]) => (
                <option key={length} value={length}>{length} topics · {count} {count === 1 ? 'chain' : 'chains'}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Responses sharing the chain</span>
            <select disabled={activeLength === ''} value={activeSupport} onChange={(event) => {
              setSelectedResponseCount(Number(event.currentTarget.value) || null)
              setSelectedChain('')
            }}>
              <option value="">Choose an exact count</option>
              {[...countsBySupport].map(([responses, chains]) => (
                <option key={responses} value={responses}>{responses} responses · {chains} {chains === 1 ? 'chain' : 'chains'}</option>
              ))}
            </select>
          </label>
        </div>
        {visibleChains.length ? (
          <ul className="topic-transition-list">
            {visibleChains.map(([key, { topics, occurrences }]) => (
              <li key={key}>
                <details open={selectedChain === key}>
                  <summary onClick={(event) => {
                    event.preventDefault()
                    setSelectedChain(selectedChain === key ? '' : key)
                  }}>
                    <span className="topic-chain-steps">
                      {topics.map((id, index) => (
                        <span className="topic-chain-step" key={index}>
                          {index > 0 && <span aria-hidden="true">→</span>}
                          <span className="topic-chain-block" style={{ borderLeftColor: colors.get(id) }}>
                            {label(id)}
                          </span>
                        </span>
                      ))}
                    </span>
                    <strong>{occurrences.size} of {sequences.length} responses</strong>
                  </summary>
                  {selectedChain === key && <PositionalDiagram data={data} cells={[]}
                    transition={{ responses: highlights, topics: [...new Set(topics)] }} />}
                </details>
              </li>
            ))}
          </ul>
        ) : <p>{activeLength === '' ? 'Choose a chain length to see the available response counts.' : 'Choose a response count to see the matching chains.'}</p>}
      </> : <p>No chain of successive assigned topics is shared by at least two selected responses.</p>}
    </section>
  )
}
