import { flatRollup, group, index, interpolateBlues, interpolateRdBu, max, pairs, range, rollup, scaleBand, scaleDiverging, scaleSequential, sort } from 'd3'
import { useMemo, useState } from 'react'
import { ChartTooltip } from '../components/chart_tooltip.tsx'
import type { Data } from '../lib/load_data.ts'
import { PositionalDiagram } from './positional_diagram.tsx'
import { collectTopicRuns, findSharedChains, type ResponseSequence, type TopicChain } from '../lib/topic_chains.ts'
import { topicColor } from '../lib/topic_colors.ts'

const CELL_SIZE = 15
const COLUMN_LABEL_ANGLE = 60
const RANKING_SIZE = 15
const MIN_SHARED_RESPONSES = 2
const comparisonLabels = {
  difference: 'Largest differences in transition counts',
  shared: 'Most shared transitions',
} as const

type ResponseScope = 'selected' | 'all'
type ComparisonMode = keyof typeof comparisonLabels
type TopicPair = { from: number; to: number }
type HoveredTransition = TopicPair & { label: string; x: number; y: number }
type TransitionOccurrence = TopicPair & { responseIndex: number; firstSentence: number; secondSentence: number }
type TransitionCount = {
  total: number
  countsByPrompt: ReadonlyMap<number, number>
  sentencesByResponse: Map<number, Set<number>>
}
type RankedTransition = TopicPair & TransitionCount & { chain?: number[] }
type MatrixTopic = { id: number; label: string; color: string }
type Prompt = { index: number; label: string }
type PromptComparison = { first: Prompt; second: Prompt; mode: ComparisonMode }

// Compare counts of a transition for two prompts, returning counts and value to use for coloring
function compareCounts(transition: TransitionCount, { first, second, mode }: PromptComparison) {
  const firstCount = transition.countsByPrompt.get(first.index) ?? 0
  const secondCount = transition.countsByPrompt.get(second.index) ?? 0
  const value = mode === 'shared' ? Math.min(firstCount, secondCount) : firstCount - secondCount
  return { firstCount, secondCount, value }
}

// Describe transition in terms of counts for two prompts and comparison mode
function describeComparison(transition: TransitionCount, comparison: PromptComparison) {
  const { first, second, mode } = comparison
  const { firstCount, secondCount, value } = compareCounts(transition, comparison)
  const measure = mode === 'shared' ? `Shared count: ${value}` : `Δ ${value > 0 ? '+' : ''}${value}`
  return `${first.label}: ${firstCount} · ${second.label}: ${secondCount} · ${measure}`
}

// Describe transition in terms of total count and number of responses
function describeTransition({ total, sentencesByResponse, chain }: RankedTransition) {
  const responses = sentencesByResponse.size
  if (chain) return `${total} ${total === 1 ? 'chain occurrence' : 'chain occurrences'} in ${responses} responses`
  return `${total} ${total === 1 ? 'transition' : 'transitions'} in ${responses} ${responses === 1 ? 'response' : 'responses'}`
}

// Collect all transitions from the given responses, returning an array of transition occurrences
function collectTransitions(data: Data, responseIndices: number[]): TransitionOccurrence[] {
  const topicIds = new Set(data.topics.map(({ id }) => id))
  return [...new Set(responseIndices)].flatMap((responseIndex) => {
    const runs = collectTopicRuns(data.responses[responseIndex].predictions, topicIds)
    return pairs(runs, (from, to) => ({
      from: from.topic,
      to: to.topic,
      responseIndex,
      firstSentence: from.lastSentence,
      secondSentence: to.firstSentence,
    }))
  })
}

// Count transitions from the given responses, returning topics and ranked transitions
function countTransitions(data: Data, responseIndices: number[]) {
  const occurrences = collectTransitions(data, responseIndices)
  const counts: [number, number, TransitionCount][] = flatRollup(
    occurrences,
    (matches: TransitionOccurrence[]) => ({
      total: matches.length,
      countsByPrompt: rollup(
        matches,
        (entries) => entries.length,
        ({ responseIndex }: TransitionOccurrence) => data.responses[responseIndex].group,
      ),
      sentencesByResponse: rollup(
        matches,
        (entries: TransitionOccurrence[]) => new Set(entries.flatMap(({ firstSentence, secondSentence }) => [firstSentence, secondSentence])),
        ({ responseIndex }: TransitionOccurrence) => responseIndex,
      ),
    }),
    ({ from }: TransitionOccurrence) => from,
    ({ to }: TransitionOccurrence) => to,
  )
  const activeTopics = new Set(occurrences.flatMap(({ from, to }) => [from, to]))
  const topicIndices = new Set([...(data.clustered_topic_indices ?? []), ...data.topics.keys()])
  const topics: MatrixTopic[] = [...topicIndices].flatMap((index) => {
    const topic = data.topics[index]
    return topic && activeTopics.has(topic.id) ? [{ ...topic, color: topicColor(index) }] : []
  })
  const ranked: RankedTransition[] = sort(
    counts.map(([from, to, count]) => ({ from, to, ...count })),
    ({ total }) => -total,
    ({ from }) => from,
    ({ to }) => to,
  )
  return { topics, ranked }
}

function countChainTransitions(data: Data, chains: [string, TopicChain][], sequences: ResponseSequence[]) {
  const topicById = new Map(data.topics.map(({ id, label }, index) => [id, { id, label, color: topicColor(index) }]))
  const runsByResponse = new Map(sequences.map(({ responseIndex, runs }) => [responseIndex, runs]))
  const rowsByPrefix = new Map<string, MatrixTopic>()
  const destinationIds = new Set<number>()
  const ranked: RankedTransition[] = chains.map(([, { topics, startsByResponse }]) => {
    const prefix = topics.slice(0, -1)
    const prefixKey = prefix.join(':')
    const to = topics[topics.length - 1]
    let row = rowsByPrefix.get(prefixKey)
    if (!row) {
      row = {
        id: rowsByPrefix.size,
        label: prefix.map((id) => topicById.get(id)?.label ?? `Topic ${id}`).join(' → '),
        color: topicById.get(prefix[prefix.length - 1])?.color ?? '',
      }
      rowsByPrefix.set(prefixKey, row)
    }
    destinationIds.add(to)

    let total = 0
    const countsByPrompt = new Map<number, number>()
    const sentencesByResponse = new Map<number, Set<number>>()
    for (const [responseIndex, starts] of startsByResponse) {
      const prompt = data.responses[responseIndex].group
      total += starts.length
      countsByPrompt.set(prompt, (countsByPrompt.get(prompt) ?? 0) + starts.length)
      const runs = runsByResponse.get(responseIndex)!
      const sentences = new Set<number>()
      for (const start of starts) {
        for (let step = start + 1; step < start + topics.length; step++) {
          sentences.add(runs[step - 1].lastSentence)
          sentences.add(runs[step].firstSentence)
        }
      }
      sentencesByResponse.set(responseIndex, sentences)
    }
    return { from: row.id, to, chain: topics, total, countsByPrompt, sentencesByResponse }
  })

  return {
    rows: [...rowsByPrefix.values()],
    columns: [...topicById.values()].filter(({ id }) => destinationIds.has(id)),
    ranked: sort(ranked, ({ total }) => -total),
  }
}

// Build a view of transition matrix, filtering and sorting transitions based on minimum responses and comparison mode
function buildTransitionView(ranked: RankedTransition[], minimumResponses: number, comparison: PromptComparison | null) {
  const eligible = ranked.filter((transition) =>
    transition.sentencesByResponse.size >= minimumResponses &&
    (comparison?.mode !== 'shared' || compareCounts(transition, comparison).value > 0))
  const visible: RankedTransition[] = comparison
    ? sort(eligible, (transition: RankedTransition) => -Math.abs(compareCounts(transition, comparison).value))
    : eligible
  const extent = comparison
    ? max(visible, (transition: TransitionCount) => Math.abs(compareCounts(transition, comparison).value)) ?? 0
    : visible[0]?.total ?? 0
  const cells: ReadonlyMap<number, ReadonlyMap<number, RankedTransition>> = index(
    visible,
    ({ from }: RankedTransition) => from,
    ({ to }: RankedTransition) => to,
  )

  return { visible, cells, extent }
}

// Render a transition matrix plot with topics, colored cells, and tooltips for hovered transitions
function TransitionPlot({ rows, columns, view, comparison, selected, onSelect }: {
  rows: MatrixTopic[]
  columns: MatrixTopic[]
  view: ReturnType<typeof buildTransitionView>
  comparison: PromptComparison | null
  selected: TopicPair | null
  onSelect: (pair: TopicPair) => void
}) {
  const [hovered, setHovered] = useState<HoveredTransition | null>(null)
  const { cells, extent } = view
  const width = columns.length * CELL_SIZE
  const height = rows.length * CELL_SIZE
  const left = Math.max(230, (max(rows, ({ label }) => label.length) ?? 0) * 6 + 12)
  const top = Math.max(170, (max(columns, ({ label }) => label.length) ?? 0) * 6 + 12)
  const rowAxis = scaleBand<number>(rows.map(({ id }) => id), [0, height])
  const columnAxis = scaleBand<number>(columns.map(({ id }) => id), [0, width])
  const differenceComparison = comparison?.mode === 'difference' ? comparison : null
  const color = differenceComparison
    ? scaleDiverging([extent || 1, 0, -(extent || 1)], interpolateRdBu)
    : scaleSequential([0, extent], interpolateBlues)
  const hoveredTransition = hovered ? cells.get(hovered.from)?.get(hovered.to) : undefined
  const activeAxes = hoveredTransition ? hovered : selected
  const isChainView = view.visible.some(({ chain }) => chain)
  const unit = isChainView ? 'chain occurrence' : 'transition'

  return (
    <>
      <div className="transition-legend" aria-label={comparison ? comparisonLabels[comparison.mode] : 'Transition counts'}>
        <span>{differenceComparison ? `+${extent} ${differenceComparison.second.label}` : '0'}</span>
        <span className="transition-legend-ramp" style={{
          background: `linear-gradient(to right, ${range(11)
            .map((step) => color(differenceComparison ? extent * (step / 5 - 1) : extent * step / 10)).join(', ')})`,
        }} />
        <span>{differenceComparison ? `+${extent} ${differenceComparison.first.label}`
          : `${extent} ${comparison ? 'shared ' : ''}${unit}${extent === 1 ? '' : 's'}`}</span>
      </div>
      <div className="transition-plot" tabIndex={0} role="region" aria-label="Scrollable transition matrix"
        onScroll={() => setHovered(null)}>
        <svg width={left + width + top / 2} height={top + height + 4}
          aria-label="Transition counts by starting sequence and final topic">
          {rows.map(({ id, label, color }) => {
            const position = rowAxis(id) ?? 0
            return (
              <g key={id}>
                <text x={left - 8} y={top + position + CELL_SIZE / 2} dy="0.32em" textAnchor="end"
                  className={activeAxes?.from === id ? 'transition-active' : undefined}>{label}</text>
                <rect x={left - 5} y={top + position} width={3} height={CELL_SIZE - 1} fill={color} />
              </g>
            )
          })}
          {columns.map(({ id, label, color }) => {
            const position = columnAxis(id) ?? 0
            return (
              <g key={id}>
                <g transform={`translate(${left + position + CELL_SIZE / 2},${top - 8}) rotate(-${COLUMN_LABEL_ANGLE})`}>
                  <text dy="0.32em" className={activeAxes?.to === id ? 'transition-active' : undefined}>{label}</text>
                </g>
                <rect x={left + position} y={top - 5} width={CELL_SIZE - 1} height={3} fill={color} />
              </g>
            )
          })}
          {rows.map((from) => columns.map((to) => {
            const transition = cells.get(from.id)?.get(to.id)
            const x = left + (columnAxis(to.id) ?? 0)
            const y = top + (rowAxis(from.id) ?? 0)
            const key = `${from.id}:${to.id}`

            if (!transition) {
              return <rect key={key} x={x} y={y} width={CELL_SIZE - 1} height={CELL_SIZE - 1}
                fill="#f1f3f5" aria-hidden="true" />
            }

            const pair = { from: from.id, to: to.id }
            const active = selected?.from === from.id && selected.to === to.id
            const value = comparison ? compareCounts(transition, comparison).value : transition.total
            const summary = comparison ? describeComparison(transition, comparison) : describeTransition(transition)
            const label = `${from.label} → ${to.label}`
            return (
              <rect key={key} className="transition-cell" x={x} y={y} width={CELL_SIZE - 1} height={CELL_SIZE - 1}
                fill={differenceComparison && value === 0 ? '#dce3e9' : color(value)}
                role="button" tabIndex={0} aria-label={`${label}: ${summary}`} aria-pressed={active}
                onPointerMove={(event) => setHovered({ ...pair, label, x: event.clientX, y: event.clientY })}
                onPointerLeave={() => setHovered(null)}
                onFocus={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect()
                  setHovered({ ...pair, label, x: bounds.left, y: bounds.bottom })
                }}
                onBlur={() => setHovered(null)}
                onClick={() => onSelect(pair)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  onSelect(pair)
                }} />
            )
          }))}
        </svg>
      </div>
      {hovered && hoveredTransition && (
        <ChartTooltip x={hovered.x} y={hovered.y}>
          <strong>{hovered.label}</strong>
          <small>{comparison ? 'Key prompt comparison' : isChainView ? 'Topic chain' : 'Topic transition'}</small>
          <span className="tooltip-value">
            {comparison ? describeComparison(hoveredTransition, comparison) : describeTransition(hoveredTransition)}
          </span>
          {comparison && <div className="tooltip-text">{describeTransition(hoveredTransition)} across both prompts</div>}
        </ChartTooltip>
      )}
    </>
  )
}

// Render a ranking of transitions with buttons to select and expand details for each transition
function TransitionRanking({ data, transitions, comparison, active, onSelect }: {
  data: Data
  transitions: RankedTransition[]
  comparison: PromptComparison | null
  active: RankedTransition | undefined
  onSelect: (pair: TopicPair) => void
}) {
  const topicById = new Map(data.topics.map(({ id, label }, index) => [id, { label, color: topicColor(index) }]))
  const topTransitions = transitions.slice(0, RANKING_SIZE)
  const ranking = active && !topTransitions.includes(active) ? [active, ...topTransitions] : topTransitions

  return (
    <>
      <h3>{comparison ? comparisonLabels[comparison.mode]
        : transitions.some(({ chain }) => chain) ? 'Most frequent chains' : 'Most frequent transitions'}</h3>
      <ol className="transition-ranking">
        {ranking.map((transition) => {
          const { from, to, sentencesByResponse } = transition
          const chain = transition.chain ?? [from, to]
          const labels = chain.map((id) => topicById.get(id)?.label ?? `Topic ${id}`)
          const expanded = transition === active
          return (
            <li key={`${from}:${to}`}>
              <button type="button" aria-expanded={expanded} onClick={() => onSelect({ from, to })}>
                <span className="topic-chain-steps">
                  {chain.map((id, step) => (
                    <span className="topic-chain-step" key={step}>
                      {step > 0 && <span aria-hidden="true">→</span>}
                      <span className="topic-chain-block" style={{ borderLeftColor: topicById.get(id)?.color }}>
                        {labels[step]}
                      </span>
                    </span>
                  ))}
                </span>
                <span>{comparison ? describeComparison(transition, comparison) : describeTransition(transition)}</span>
              </button>
              {expanded && (
                <section className="transition-matrix-detail" aria-label={`Responses containing ${labels.join(' → ')}`}>
                  <PositionalDiagram data={data} cells={[]} showProbability={false}
                    transition={{ responses: sentencesByResponse, topics: [...new Set(chain)] }} />
                </section>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}

// Render a transition matrix with filters for response scope, key prompts, comparison mode, and minimum responses
export function TransitionMatrix({ data, responseIndices }: { data: Data; responseIndices: number[] }) {
  const [scope, setScope] = useState<ResponseScope>('selected')
  const [firstPrompt, setFirstPrompt] = useState<number | null>(null)
  const [secondPrompt, setSecondPrompt] = useState<number | null>(null)
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('difference')

  const [minimum, setMinimum] = useState(MIN_SHARED_RESPONSES)
  const [selected, setSelected] = useState<TopicPair | null>(null)

  const [chainLength, setChainLength] = useState('')
  const [chainResponseCount, setChainResponseCount] = useState('')
  const [chainKey, setChainKey] = useState('')

  const scopedResponses = useMemo(
    () => scope === 'all' ? range(data.responses.length) : responseIndices,
    [data.responses.length, responseIndices, scope],
  )
  const responsesByPrompt: ReadonlyMap<number, number[]> = useMemo(
    () => group(scopedResponses, (index: number) => data.responses[index].group),
    [data.responses, scopedResponses],
  )
  // Find the first and second prompts for comparison, and determine the included responses based on the selected prompts
  const prompts = data.key_groups.flatMap((label, index) => responsesByPrompt.has(index) ? [{ index, label }] : [])
  const first = prompts.find(({ index }) => index === firstPrompt)
  const second = prompts.find(({ index }) => index === secondPrompt && index !== first?.index)
  const comparison = first && second ? { first, second, mode: comparisonMode } : null
  const firstIndex = first?.index
  const secondIndex = comparison?.second.index
  const includedResponses = useMemo(() => {
    if (firstIndex === undefined) return scopedResponses
    const firstResponses = responsesByPrompt.get(firstIndex) ?? []
    return secondIndex === undefined ? firstResponses : [...firstResponses, ...(responsesByPrompt.get(secondIndex) ?? [])]
  }, [firstIndex, secondIndex, responsesByPrompt, scopedResponses])

  // Compute sequences of topic runs for the included responses, find shared chains, and group them by length and response count
  const sequences = useMemo(() => {
    const topicIds = new Set(data.topics.map(({ id }) => id))
    return [...new Set(includedResponses)].map((responseIndex) => ({
      responseIndex,
      runs: collectTopicRuns(data.responses[responseIndex].predictions, topicIds),
    }))
  }, [data.responses, data.topics, includedResponses])
  const sharedChains = useMemo(() => findSharedChains(sequences), [sequences])
  const chainsByLength = useMemo(() => group(sharedChains, ([, chain]) => chain.topics.length), [sharedChains])

  const chainLengths = [...chainsByLength.keys()].sort((first, second) => first - second)
  const activeChainLength = chainsByLength.has(Number(chainLength)) ? chainLength : ''
  const chainsByResponseCount = group(
    chainsByLength.get(Number(activeChainLength)) ?? [],
    ([, chain]) => chain.startsByResponse.size,
  )
  // Determine the active chain response count and find matching chains based on the selected chain length and response count
  const activeChainResponseCount = chainsByResponseCount.has(Number(chainResponseCount)) ? chainResponseCount : ''
  const matchingChains = (activeChainResponseCount
    ? chainsByResponseCount.get(Number(activeChainResponseCount))
    : chainsByLength.get(Number(activeChainLength))) ?? []
  const activeChain = matchingChains.find(([key]) => key === chainKey)?.[1]

  const matrix = useMemo(() => {
    if (!activeChainLength) {
      const { topics, ranked } = countTransitions(data, includedResponses)
      return { rows: topics, columns: topics, ranked }
    }

    const chains = (chainsByLength.get(Number(activeChainLength)) ?? []).filter(([key, chain]) =>
      (!activeChainResponseCount || chain.startsByResponse.size === Number(activeChainResponseCount)) &&
      (!activeChain || key === chainKey))
    return countChainTransitions(data, chains, sequences)
  }, [data, includedResponses, activeChainLength, activeChainResponseCount, activeChain, chainKey, chainsByLength, sequences])

  const topicLabels = new Map(data.topics.map(({ id, label }) => [id, label]))
  const sliderMax = Math.max(MIN_SHARED_RESPONSES, Number(activeChainResponseCount) || includedResponses.length)
  const minimumResponses = Math.min(minimum, sliderMax)
  const view = buildTransitionView(matrix.ranked, minimumResponses, comparison)
  const active = selected ? view.cells.get(selected.from)?.get(selected.to) : undefined

  const selectPair = (pair: TopicPair) => {
    setSelected((current) => current?.from === pair.from && current.to === pair.to ? null : pair)
  }

  const changeChainLength = (length: string) => {
    setChainLength(length)
    setChainResponseCount('')
    setChainKey('')
    setSelected(null)
  }

  const changeScope = (nextScope: ResponseScope) => {
    setScope(nextScope)
    changeChainLength('')
  }

  const changeFirstPrompt = (index: number | null) => {
    setFirstPrompt(index)
    if (index === null || index === secondPrompt) setSecondPrompt(null)
    changeChainLength('')
  }

  const changeSecondPrompt = (index: number | null) => {
    setSecondPrompt(index)
    changeChainLength('')
  }

  return (
    <section className="transition-matrix" aria-label="Topic transition matrix">
      <p>{activeChainLength
        ? 'Rows show the start of a chain, and columns show its final topic. Select a cell to see responses containing the full chain.'
        : 'Rows show the topic a response leaves, and columns show the next topic. Select a cell to see the matching responses.'}
        {' '}Consecutive assignments to the same topic form one run.</p>
      <div className="topic-chain-filters">
        <label>
          <span>Responses</span>
          <select value={scope} onChange={(event) => changeScope(event.currentTarget.value === 'all' ? 'all' : 'selected')}>
            <option value="selected">Selected responses ({responseIndices.length})</option>
            <option value="all">All responses ({data.responses.length})</option>
          </select>
        </label>
        <label>
          <span>Key prompt</span>
          <select value={first?.index ?? ''} onChange={(event) => {
            const value = event.currentTarget.value
            changeFirstPrompt(value === '' ? null : Number(value))
          }}>
            <option value="">All key prompts</option>
            {prompts.map(({ index, label }) => <option key={index} value={index}>{label}</option>)}
          </select>
        </label>
        <label>
          <span>Compare with</span>
          <select value={comparison?.second.index ?? ''} disabled={!first || prompts.length < 2}
            onChange={(event) => {
              const value = event.currentTarget.value
              changeSecondPrompt(value === '' ? null : Number(value))
            }}>
            <option value="">No comparison</option>
            {prompts.filter(({ index }) => index !== first?.index)
              .map(({ index, label }) => <option key={index} value={index}>{label}</option>)}
          </select>
        </label>
        {comparison && (
          <label>
            <span>Comparison view</span>
            <select value={comparisonMode} onChange={(event) => {
              setComparisonMode(event.currentTarget.value === 'shared' ? 'shared' : 'difference')
              setSelected(null)
            }}>
              <option value="difference">{comparisonLabels.difference}</option>
              <option value="shared">{comparisonLabels.shared}</option>
            </select>
          </label>
        )}
        <label>
          <span>Topics per chain</span>
          <select value={activeChainLength} disabled={!chainLengths.length}
            onChange={(event) => changeChainLength(event.currentTarget.value)}>
            <option value="">{chainLengths.length ? 'Pairwise transitions' : 'No shared chains'}</option>
            {chainLengths.map((length) => (
              <option key={length} value={length}>{length} topics</option>
            ))}
          </select>
        </label>
        <label>
          <span>Responses sharing the chain</span>
          <select value={activeChainResponseCount} disabled={!activeChainLength} onChange={(event) => {
            setChainResponseCount(event.currentTarget.value)
            setChainKey('')
            setSelected(null)
          }}>
            <option value="">Any shared response count</option>
            {[...chainsByResponseCount.keys()].map((count) => (
              <option key={count} value={count}>{count} responses</option>
            ))}
          </select>
        </label>
        <label>
          <span>Shared topic chain</span>
          <select value={activeChain ? chainKey : ''} disabled={!matchingChains.length} onChange={(event) => {
            setChainKey(event.currentTarget.value)
            setSelected(null)
          }}>
            <option value="">All matching chains</option>
            {matchingChains.map(([key, { topics }]) => (
              <option key={key} value={key}>{topics.map((id) => topicLabels.get(id) ?? `Topic ${id}`).join(' → ')}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Minimum responses sharing {activeChainLength ? 'a chain' : 'a transition'}: {minimumResponses}</span>
          <input type="range" min={MIN_SHARED_RESPONSES} max={sliderMax} step={1} value={minimumResponses}
            disabled={sliderMax === MIN_SHARED_RESPONSES}
            onChange={(event) => setMinimum(event.currentTarget.valueAsNumber)} />
        </label>
      </div>
      {view.visible.length ? (
        <>
          {comparison && <p>
            Comparing {comparison.first.label} ({responsesByPrompt.get(comparison.first.index)?.length} responses)
            {' with '}{comparison.second.label} ({responsesByPrompt.get(comparison.second.index)?.length} responses).
            {' '}{comparison.mode === 'shared'
              ? 'The shared count is the smaller of the two raw counts. Only transitions found under both prompts appear.'
              : 'Colors show the raw count difference.'}
            {' '}The slider counts distinct responses across both prompts.
          </p>}
          <TransitionPlot key={`${activeChainLength}:${activeChainResponseCount}:${chainKey}`}
            rows={matrix.rows} columns={matrix.columns} view={view}
            comparison={comparison} selected={active ?? null} onSelect={selectPair} />
          <TransitionRanking data={data} transitions={view.visible}
            comparison={comparison} active={active} onSelect={selectPair} />
        </>
      ) : <p>{comparison?.mode === 'shared'
        ? 'No transitions occur under both prompts and meet the minimum response count.'
        : 'No transitions meet the minimum response count.'}</p>}
    </section>
  )
}
