import { flatRollup, group, index, interpolateBlues, interpolateRdBu, max, pairs, range, rollup, scaleBand, scaleDiverging, scaleSequential, sort } from 'd3'
import { useMemo, useState } from 'react'
import { ChartTooltip } from './chart_tooltip'
import type { Data, Topic } from './load_data'
import { PositionalDiagram } from './positional_diagram'
import { topicColor } from './topic_colors'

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
type RankedTransition = TopicPair & TransitionCount
type MatrixTopic = Topic & { color: string }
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
function describeTransition({ total, sentencesByResponse }: TransitionCount) {
  const responses = sentencesByResponse.size
  return `${total} ${total === 1 ? 'transition' : 'transitions'} in ${responses} ${responses === 1 ? 'response' : 'responses'}`
}

// Collect all transitions from the given responses, returning an array of transition occurrences
function collectTransitions(data: Data, responseIndices: number[]): TransitionOccurrence[] {
  const topicIds = new Set(data.topics.map(({ id }) => id))
  return [...new Set(responseIndices)].flatMap((responseIndex) => {
    const runs: { topic: number; first: number; last: number }[] = []
    data.responses[responseIndex].predictions?.forEach(({ topic, filtered }, index) => {
      if (filtered || topic === -1 || !topicIds.has(topic)) return
      const previous = runs.at(-1)
      if (previous?.topic === topic) previous.last = index
      else runs.push({ topic, first: index, last: index })
    })
    return pairs(runs, (from, to) => ({
      from: from.topic,
      to: to.topic,
      responseIndex,
      firstSentence: from.last,
      secondSentence: to.first,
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

// Build a view of transition matrix, filtering and sorting transitions based on minimum responses and comparison mode
function buildTransitionView(ranked: RankedTransition[], minimumResponses: number, comparison: PromptComparison | null) {
  const eligible = ranked.filter((transition) =>
    transition.sentencesByResponse.size >= minimumResponses &&
    (comparison?.mode !== 'shared' || compareCounts(transition, comparison).value > 0))
  const visible: RankedTransition[] = comparison
    ? sort(eligible, (transition: TransitionCount) => -Math.abs(compareCounts(transition, comparison).value))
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
function TransitionPlot({ topics, view, comparison, selected, onSelect }: {
  topics: MatrixTopic[]
  view: ReturnType<typeof buildTransitionView>
  comparison: PromptComparison | null
  selected: TopicPair | null
  onSelect: (pair: TopicPair) => void
}) {
  const [hovered, setHovered] = useState<HoveredTransition | null>(null)
  const { cells, extent } = view
  const squareSize = topics.length * CELL_SIZE
  const labelWidth = (max(topics, ({ label }) => label.length) ?? 0) * 6
  const left = Math.max(230, labelWidth + 12)
  const top = Math.max(170, labelWidth + 12)
  const axis = scaleBand<number>(topics.map(({ id }) => id), [0, squareSize])
  const differenceComparison = comparison?.mode === 'difference' ? comparison : null
  const color = differenceComparison
    ? scaleDiverging([extent || 1, 0, -(extent || 1)], interpolateRdBu)
    : scaleSequential([0, extent], interpolateBlues)
  const hoveredTransition = hovered ? cells.get(hovered.from)?.get(hovered.to) : undefined
  const activeAxes = hoveredTransition ? hovered : selected

  return (
    <>
      <div className="transition-legend" aria-label={comparison ? comparisonLabels[comparison.mode] : 'Transition counts'}>
        <span>{differenceComparison ? `+${extent} ${differenceComparison.second.label}` : '0'}</span>
        <span className="transition-legend-ramp" style={{
          background: `linear-gradient(to right, ${range(11)
            .map((step) => color(differenceComparison ? extent * (step / 5 - 1) : extent * step / 10)).join(', ')})`,
        }} />
        <span>{differenceComparison ? `+${extent} ${differenceComparison.first.label}`
          : `${extent} ${comparison ? 'shared ' : ''}${extent === 1 ? 'transition' : 'transitions'}`}</span>
      </div>
      <div className="transition-plot" tabIndex={0} role="region" aria-label="Scrollable transition matrix"
        onScroll={() => setHovered(null)}>
        <svg width={left + squareSize + top / 2} height={top + squareSize + 4}
          aria-label="Transition counts from row topics to column topics">
          {topics.map(({ id, label, color }) => {
            const position = axis(id) ?? 0
            return (
              <g key={id}>
                <text x={left - 8} y={top + position + CELL_SIZE / 2} dy="0.32em" textAnchor="end"
                  className={activeAxes?.from === id ? 'transition-active' : undefined}>{label}</text>
                <rect x={left - 5} y={top + position} width={3} height={CELL_SIZE - 1} fill={color} />
                <g transform={`translate(${left + position + CELL_SIZE / 2},${top - 8}) rotate(-${COLUMN_LABEL_ANGLE})`}>
                  <text dy="0.32em" className={activeAxes?.to === id ? 'transition-active' : undefined}>{label}</text>
                </g>
                <rect x={left + position} y={top - 5} width={CELL_SIZE - 1} height={3} fill={color} />
              </g>
            )
          })}
          {topics.map((from) => topics.map((to) => {
            const transition = cells.get(from.id)?.get(to.id)
            const x = left + (axis(to.id) ?? 0)
            const y = top + (axis(from.id) ?? 0)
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
          <small>{comparison ? 'Key prompt comparison' : 'Topic transition'}</small>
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
function TransitionRanking({ data, topics, transitions, comparison, active, onSelect }: {
  data: Data
  topics: MatrixTopic[]
  transitions: RankedTransition[]
  comparison: PromptComparison | null
  active: RankedTransition | undefined
  onSelect: (pair: TopicPair) => void
}) {
  const topicById = new Map(topics.map((topic) => [topic.id, topic]))
  const topTransitions = transitions.slice(0, RANKING_SIZE)
  const ranking = active && !topTransitions.includes(active) ? [active, ...topTransitions] : topTransitions

  return (
    <>
      <h3>{comparison ? comparisonLabels[comparison.mode] : 'Most frequent transitions'}</h3>
      <ol className="transition-ranking">
        {ranking.map((transition) => {
          const { from, to, sentencesByResponse } = transition
          const fromTopic = topicById.get(from)
          const toTopic = topicById.get(to)
          const expanded = transition === active
          return (
            <li key={`${from}:${to}`}>
              <button type="button" aria-expanded={expanded} onClick={() => onSelect({ from, to })}>
                <span className="topic-chain-steps">
                  <span className="topic-chain-block" style={{ borderLeftColor: fromTopic?.color }}>{fromTopic?.label}</span>
                  <span aria-hidden="true">→</span>
                  <span className="topic-chain-block" style={{ borderLeftColor: toTopic?.color }}>{toTopic?.label}</span>
                </span>
                <span>{comparison ? describeComparison(transition, comparison) : describeTransition(transition)}</span>
              </button>
              {expanded && (
                <section className="transition-matrix-detail" aria-label={`Responses containing ${fromTopic?.label} → ${toTopic?.label}`}>
                  <PositionalDiagram data={data} cells={[]} showProbability={false}
                    transition={{ responses: sentencesByResponse, topics: [from, to] }} />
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
  const scopedResponses = useMemo(
    () => scope === 'all' ? range(data.responses.length) : responseIndices,
    [data.responses.length, responseIndices, scope],
  )
  const responsesByPrompt: ReadonlyMap<number, number[]> = useMemo(
    () => group(scopedResponses, (index: number) => data.responses[index].group),
    [data.responses, scopedResponses],
  )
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
  const sliderMax = Math.max(MIN_SHARED_RESPONSES, includedResponses.length)
  const minimumResponses = Math.min(minimum, sliderMax)
  const matrix = useMemo(
    () => countTransitions(data, includedResponses),
    [data, includedResponses],
  )

  const view = buildTransitionView(matrix.ranked, minimumResponses, comparison)
  const active = selected ? view.cells.get(selected.from)?.get(selected.to) : undefined

  function selectPair(pair: TopicPair) {
    setSelected((current) => current?.from === pair.from && current.to === pair.to ? null : pair)
  }

  function changeScope(nextScope: ResponseScope) {
    setScope(nextScope)
    setSelected(null)
  }

  function changeFirstPrompt(index: number | null) {
    setFirstPrompt(index)
    if (index === null || index === secondPrompt) setSecondPrompt(null)
    setSelected(null)
  }

  function changeSecondPrompt(index: number | null) {
    setSecondPrompt(index)
    setSelected(null)
  }

  return (
    <section className="transition-matrix" aria-label="Topic transition matrix">
      <p>Rows show the topic a response leaves, and columns show the next topic.
        Consecutive assignments to the same topic form one run. Select a cell to see the matching responses.</p>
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
          <span>Minimum responses sharing a transition: {minimumResponses}</span>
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
          <TransitionPlot topics={matrix.topics} view={view}
            comparison={comparison} selected={active ?? null} onSelect={selectPair} />
          <TransitionRanking data={data} topics={matrix.topics} transitions={view.visible}
            comparison={comparison} active={active} onSelect={selectPair} />
        </>
      ) : <p>{comparison?.mode === 'shared'
        ? 'No transitions occur under both prompts and meet the minimum response count.'
        : 'No transitions meet the minimum response count.'}</p>}
    </section>
  )
}
