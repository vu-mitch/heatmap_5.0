import { rollup, select } from 'd3'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PositionalDiagram } from './positional_diagram'
import type { Data } from './load_data'
import { topicColor } from './topic_colors'

type TopicRun = { topic: number; firstSentence: number; lastSentence: number }
type ResponseSequence = { responseIndex: number; runs: TopicRun[] }
type TopicChain = { topics: number[]; startsByResponse: Map<number, number[]> }

function collectTopicRuns(predictions: Data['responses'][number]['predictions']): TopicRun[] {
  const runs: TopicRun[] = []
  predictions?.forEach(({ topic }, sentenceIndex) => {
    if (topic === -1) return
    const previous = runs.at(-1)
    if (previous?.topic === topic) previous.lastSentence = sentenceIndex
    else runs.push({ topic, firstSentence: sentenceIndex, lastSentence: sentenceIndex })
  })
  return runs
}

function findSharedChains(sequences: ResponseSequence[]) {
  const chains = new Map<string, TopicChain>()

  for (const { responseIndex, runs } of sequences) {
    for (let start = 0; start < runs.length - 1; start++) {
      let key = String(runs[start].topic)
      for (let end = start + 1; end < runs.length; end++) {
        key += `:${runs[end].topic}`
        let chain = chains.get(key)
        if (!chain) {
          chain = {
            topics: runs.slice(start, end + 1).map(({ topic }) => topic),
            startsByResponse: new Map(),
          }
          chains.set(key, chain)
        }
        const starts = chain.startsByResponse.get(responseIndex)
        if (starts) starts.push(start)
        else chain.startsByResponse.set(responseIndex, [start])
      }
    }
  }

  return [...chains]
    .filter(([, chain]) => chain.startsByResponse.size >= 2)
    .sort(([firstKey, first], [secondKey, second]) =>
      second.startsByResponse.size - first.startsByResponse.size ||
      second.topics.length - first.topics.length ||
      firstKey.localeCompare(secondKey))
}

function highlightChainBoundaries(chain: TopicChain, sequences: ResponseSequence[]) {
  const highlights = new Map<number, Set<number>>()
  for (const { responseIndex, runs } of sequences) {
    const starts = chain.startsByResponse.get(responseIndex)
    if (!starts) continue

    const sentences = new Set<number>()
    for (const start of starts) {
      for (let step = start + 1; step < start + chain.topics.length; step++) {
        sentences.add(runs[step - 1].lastSentence)
        sentences.add(runs[step].firstSentence)
      }
    }
    highlights.set(responseIndex, sentences)
  }
  return highlights
}

function TopicChainSteps({ topics, labels, colors }: {
  topics: number[]
  labels: ReadonlyMap<number, string>
  colors: ReadonlyMap<number, string>
}) {
  const stepsRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (!stepsRef.current) return

    select(stepsRef.current).selectAll<HTMLSpanElement, number>('span.topic-chain-step')
      .data(topics)
      .join((enter) => {
        const step = enter.append('span').attr('class', 'topic-chain-step')
        step.filter((_, index) => index > 0)
          .append('span')
          .attr('aria-hidden', 'true')
          .text('→')
        step.append('span').attr('class', 'topic-chain-block')
        return step
      })
      .select('span.topic-chain-block')
      .style('border-left-color', (topic) => colors.get(topic) ?? '')
      .text((topic) => labels.get(topic) ?? `Topic ${topic}`)
  }, [topics, labels, colors])

  return <span className="topic-chain-steps" ref={stepsRef} />
}

export function TopicSequences({ data, responseIndices }: { data: Data; responseIndices: number[] }) {
  const [excluded, setExcluded] = useState<number[]>([])
  const [selectedLength, setSelectedLength] = useState<number | null>(null)
  const [selectedResponseCount, setSelectedResponseCount] = useState<number | null>(null)
  const [selectedChain, setSelectedChain] = useState('')
  const { labels, colors } = useMemo(() => ({
    labels: new Map(data.topics.map(({ id, label }) => [id, label])),
    colors: new Map(data.topics.map(({ id }, index) => [id, topicColor(index)])),
  }), [data.topics])
  const excludedResponses = useMemo(() => new Set(excluded), [excluded])
  const sequences = useMemo(() => responseIndices
    .filter((responseIndex) => !excludedResponses.has(responseIndex))
    .map((responseIndex) => ({
      responseIndex,
      runs: collectTopicRuns(data.responses[responseIndex].predictions),
    })), [data.responses, excludedResponses, responseIndices])

  const sharedChains = useMemo(() => findSharedChains(sequences), [sequences])
  const countsByLength = useMemo(
    () => rollup(sharedChains, (chains) => chains.length, ([, chain]) => chain.topics.length),
    [sharedChains],
  )
  const lengths = [...countsByLength].sort(([first], [second]) => first - second)
  const chainsAtLength = sharedChains.filter(([, chain]) => chain.topics.length === selectedLength)
  const countsByResponseCount = rollup(
    chainsAtLength,
    (chains) => chains.length,
    ([, chain]) => chain.startsByResponse.size,
  )
  const activeLength = selectedLength !== null && countsByLength.has(selectedLength) ? selectedLength : ''
  const activeResponseCount = selectedResponseCount !== null && countsByResponseCount.has(selectedResponseCount)
    ? selectedResponseCount
    : ''
  const visibleChains = chainsAtLength.filter(([, chain]) => chain.startsByResponse.size === activeResponseCount)
  const activeChain = visibleChains.find(([key]) => key === selectedChain)?.[1]
  const highlights = activeChain ? highlightChainBoundaries(activeChain, sequences) : undefined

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
              <input type="checkbox" checked={!excludedResponses.has(index)} onChange={(event) => {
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
            <select disabled={activeLength === ''} value={activeResponseCount} onChange={(event) => {
              setSelectedResponseCount(Number(event.currentTarget.value) || null)
              setSelectedChain('')
            }}>
              <option value="">Choose an exact count</option>
              {[...countsByResponseCount].map(([responses, chains]) => (
                <option key={responses} value={responses}>{responses} responses · {chains} {chains === 1 ? 'chain' : 'chains'}</option>
              ))}
            </select>
          </label>
        </div>
        {visibleChains.length ? (
          <ul className="topic-transition-list">
            {visibleChains.map(([key, { topics, startsByResponse }]) => (
              <li key={key}>
                <details open={selectedChain === key}>
                  <summary onClick={(event) => {
                    event.preventDefault()
                    setSelectedChain((current) => current === key ? '' : key)
                  }}>
                    <TopicChainSteps topics={topics} labels={labels} colors={colors} />
                    <strong>{startsByResponse.size} of {sequences.length} responses</strong>
                  </summary>
                  {selectedChain === key && highlights && <PositionalDiagram data={data} cells={[]}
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
