import * as d3 from 'd3'
import { useMemo, useState } from 'react'
import type { Data } from './load_data'
import { parentTopicColor } from './parent_topics'
import { PositionalDiagram } from './positional_diagram'
import { topicColor } from './topic_colors'
import {
  benjaminiHochberg, END, fisherExact, matrixStates, parseTransitionKey, START, supportOf, transitionKey, transitionStats,
  transitionValue, type Normalization, type StateOrder, type TransitionStats,
} from './transitions'

const CELL = 15
const LEFT = 230
const TOP = 170
const LIST_SIZE = 15

type Comparison = 'none' | 'rest' | number
type Hover = { from: number; to: number; x: number; y: number }

const percent = d3.format('.0%')
const share = d3.format('.1%')
const pFormat = (p: number) => p < 0.001 ? '< 0.001' : `= ${d3.format('.3f')(p)}`

const NORMALIZATIONS: { id: Normalization; label: string; description: string }[] = [
  { id: 'responses', label: 'Share of responses', description: 'Share of responses in the condition that contain the transition at least once.' },
  { id: 'transitions', label: 'Share of transitions', description: 'Share of all transitions in the condition that are this transition.' },
  { id: 'conditional', label: 'Next-topic probability', description: 'Probability of moving to the column topic, given that the row topic just ended.' },
]

export function TransitionMatrix({ data, responseIndices }: { data: Data; responseIndices: number[] }) {
  const presentGroups = useMemo(() => [...new Set(responseIndices.map((index) => data.responses[index].group))].sort((a, b) => a - b),
    [data, responseIndices])
  const [groupA, setGroupA] = useState(presentGroups[0] ?? 0)
  const [comparison, setComparison] = useState<Comparison>(presentGroups[1] ?? 'none')
  const [normalization, setNormalization] = useState<Normalization>('responses')
  const [order, setOrder] = useState<StateOrder>('cluster')
  const [boundaries, setBoundaries] = useState(true)
  const [minSupport, setMinSupport] = useState(2)
  const [selected, setSelected] = useState<string | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)

  const labels = useMemo(() => new Map(data.topics.map(({ id, label }) => [id, label])), [data])
  const colors = useMemo(() => new Map(data.topics.map(({ id }, index) => [id, topicColor(index)])), [data])
  const stateLabel = (id: number) => id === START ? 'Start of response' : id === END ? 'End of response' : labels.get(id) ?? `Topic ${id}`
  const stateColor = (id: number) => id === START || id === END ? '#868e96' : order === 'parent' ? parentTopicColor(id) : colors.get(id)!

  const responsesA = useMemo(() => responseIndices.filter((index) => data.responses[index].group === groupA),
    [data, responseIndices, groupA])
  const responsesB = useMemo(() => comparison === 'none' ? [] : responseIndices.filter((index) => comparison === 'rest'
    ? data.responses[index].group !== groupA
    : data.responses[index].group === comparison), [data, responseIndices, groupA, comparison])
  const comparing = responsesB.length > 0
  const labelA = data.key_groups[groupA]
  const labelB = comparison === 'rest' ? 'all other selected groups' : comparison === 'none' ? '' : data.key_groups[comparison]

  const statsA = useMemo(() => transitionStats(data, responsesA, boundaries), [data, responsesA, boundaries])
  const statsB = useMemo(() => comparing ? transitionStats(data, responsesB, boundaries) : undefined,
    [data, responsesB, boundaries, comparing])
  const { rows, columns } = useMemo(() => matrixStates(data, statsB ? [statsA, statsB] : [statsA], order),
    [data, statsA, statsB, order])

  const value = (stats: TransitionStats | undefined, key: string) => stats ? transitionValue(stats, key, normalization) : 0
  const visibleKeys = useMemo(() => [...new Set([...statsA.cells.keys(), ...(statsB?.cells.keys() ?? [])])]
    .filter((key) => supportOf(statsA, key) + supportOf(statsB, key) >= minSupport), [statsA, statsB, minSupport])
  const visible = new Set(visibleKeys)
  const cellValue = (key: string) => comparing ? value(statsA, key) - value(statsB, key) : value(statsA, key)
  const extent = d3.max(visibleKeys, (key) => Math.abs(cellValue(key))) || 1
  const scale = comparing
    ? d3.scaleDiverging(d3.interpolateRdBu).domain([extent, 0, -extent])
    : d3.scaleSequential(d3.interpolateBlues).domain([0, extent])

  const tests = useMemo(() => {
    if (!statsB) return new Map<string, { p: number; q: number }>()
    const p = visibleKeys.map((key) => fisherExact(supportOf(statsA, key), statsA.responses, supportOf(statsB, key), statsB.responses))
    const q = benjaminiHochberg(p)
    return new Map(visibleKeys.map((key, i) => [key, { p: p[i], q: q[i] }]))
  }, [statsA, statsB, visibleKeys])

  const ranked = d3.sort(visibleKeys, (key) => comparing ? -Math.abs(cellValue(key)) : -cellValue(key), (key) => key).slice(0, LIST_SIZE)
  const selectedKey = selected && visible.has(selected) ? selected : null
  const highlights = useMemo(() => {
    if (!selectedKey) return null
    const responses = new Map<number, Set<number>>()
    for (const stats of statsB ? [statsA, statsB] : [statsA]) {
      for (const [response, sentences] of stats.cells.get(selectedKey)?.sentences ?? []) responses.set(response, sentences)
    }
    return { responses, topics: parseTransitionKey(selectedKey).filter((id) => id !== START && id !== END) }
  }, [selectedKey, statsA, statsB])

  const width = LEFT + columns.length * CELL + TOP
  const height = TOP + rows.length * CELL + 4
  const otherGroups = presentGroups.filter((group) => group !== groupA)
  const normalizationInfo = NORMALIZATIONS.find(({ id }) => id === normalization)!
  const describe = (stats: TransitionStats | undefined, key: string) => {
    const count = supportOf(stats, key)
    return `${normalization === 'responses' ? percent(value(stats, key)) : share(value(stats, key))} · ${count} of ${stats?.responses ?? 0} responses`
  }

  const transitionSteps = (key: string) => (
    <span className="topic-chain-steps">
      {parseTransitionKey(key).map((id, index) => (
        <span className="topic-chain-step" key={index}>
          {index > 0 && <span aria-hidden="true">→</span>}
          <span className="topic-chain-block" style={{ borderLeftColor: stateColor(id) }}>{stateLabel(id)}</span>
        </span>
      ))}
    </span>
  )

  return (
    <section className="transition-matrix">
      <p>
        Rows are the topic a response leaves, columns the topic it moves to. Consecutive sentences with the same topic count as one
        block, so the diagonal stays empty. Click a cell or a list entry to see the responses containing that transition.
      </p>
      <div className="topic-chain-filters">
        <label>
          <span>Condition A</span>
          <select value={groupA} onChange={(event) => {
            const group = Number(event.currentTarget.value)
            setGroupA(group)
            if (comparison === group) setComparison(presentGroups.find((other) => other !== group) ?? 'none')
          }}>
            {presentGroups.map((group) => <option key={group} value={group}>{data.key_groups[group]}</option>)}
          </select>
        </label>
        <label>
          <span>Compare with</span>
          <select value={String(comparison)} onChange={(event) => {
            const { value } = event.currentTarget
            setComparison(value === 'none' || value === 'rest' ? value : Number(value))
          }}>
            <option value="none">No comparison</option>
            {otherGroups.map((group) => <option key={group} value={group}>{data.key_groups[group]}</option>)}
            <option value="rest" disabled={otherGroups.length < 2}>All other selected groups</option>
          </select>
        </label>
        <label>
          <span>Cell value</span>
          <select value={normalization} onChange={(event) => setNormalization(event.currentTarget.value as Normalization)}>
            {NORMALIZATIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>
          <span>Topic order</span>
          <select value={order} onChange={(event) => setOrder(event.currentTarget.value as StateOrder)}>
            <option value="cluster">Global hierarchical clustering</option>
            <option value="parent">Parent topics</option>
            <option value="id">Topic ID</option>
          </select>
        </label>
        <label>
          <span>Minimum responses: {minSupport}</span>
          <input type="range" min={1} max={10} value={minSupport} onChange={(event) => setMinSupport(event.currentTarget.valueAsNumber)} />
        </label>
        <label className="transition-checkbox">
          <input type="checkbox" checked={boundaries} onChange={(event) => setBoundaries(event.currentTarget.checked)} />
          <span>Include start and end of response</span>
        </label>
      </div>
      <p className="transition-note">
        {normalizationInfo.description}{' '}
        {comparing
          ? <>Red cells are more frequent in <strong>{labelA}</strong> ({responsesA.length} responses), blue cells in <strong>{labelB}</strong> ({responsesB.length} responses).</>
          : <>Showing <strong>{labelA}</strong> ({responsesA.length} responses).</>}
      </p>
      <div className="transition-legend" aria-hidden="true">
        <span>{comparing ? `+${share(extent)} ${labelA}` : '0'}</span>
        <span className="transition-legend-ramp" style={{
          background: `linear-gradient(to right, ${d3.range(0, 1.01, 0.1).map((t) => scale(comparing ? extent - t * 2 * extent : t * extent)).join(', ')})`,
        }} />
        <span>{comparing ? `+${share(extent)} ${labelB}` : share(extent)}</span>
      </div>
      {rows.length === 0 ? <p>No transitions between assigned topics in the selected responses.</p> : (
        <div className="transition-plot">
          <svg width={width} height={height} role="img" aria-label="Topic transition matrix" onPointerLeave={() => setHover(null)}>
            {rows.map((from, i) => (
              <text key={from} x={LEFT - 8} y={TOP + i * CELL + CELL / 2} dy="0.32em" textAnchor="end"
                className={hover?.from === from || (selectedKey && parseTransitionKey(selectedKey)[0] === from) ? 'transition-active' : undefined}>
                {stateLabel(from)}
              </text>
            ))}
            {rows.map((from, i) => <rect key={from} x={LEFT - 5} y={TOP + i * CELL} width={3} height={CELL - 1} fill={stateColor(from)} />)}
            {columns.map((to, j) => (
              <g key={to} transform={`translate(${LEFT + j * CELL + CELL / 2},${TOP - 8}) rotate(-60)`}>
                <text dy="0.32em" className={hover?.to === to || (selectedKey && parseTransitionKey(selectedKey)[1] === to) ? 'transition-active' : undefined}>
                  {stateLabel(to)}
                </text>
              </g>
            ))}
            {columns.map((to, j) => <rect key={to} x={LEFT + j * CELL} y={TOP - 5} width={CELL - 1} height={3} fill={stateColor(to)} />)}
            {rows.map((from, i) => columns.map((to, j) => {
              const key = transitionKey(from, to)
              const empty = from === to || !visible.has(key)
              return (
                <rect key={key} x={LEFT + j * CELL} y={TOP + i * CELL} width={CELL - 1} height={CELL - 1}
                  fill={empty ? '#f8f9fa' : scale(cellValue(key))}
                  stroke={key === selectedKey ? '#212529' : hover?.from === from && hover.to === to ? '#495057' : 'none'}
                  strokeWidth={key === selectedKey ? 2 : 1}
                  className={empty ? undefined : 'transition-cell'}
                  onPointerEnter={(event) => empty ? setHover(null) : setHover({ from, to, x: event.clientX, y: event.clientY })}
                  onClick={() => { if (!empty) setSelected(key === selectedKey ? null : key) }} />
              )
            }))}
          </svg>
          {hover && (() => {
            const key = transitionKey(hover.from, hover.to)
            const test = tests.get(key)
            return (
              <div className="transition-tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
                <div><strong>{stateLabel(hover.from)}</strong> → <strong>{stateLabel(hover.to)}</strong></div>
                <div>{labelA}: {describe(statsA, key)}</div>
                {comparing && <div>{labelB}: {describe(statsB, key)}</div>}
                {test && <div>Fisher's exact p {pFormat(test.p)}, FDR-adjusted q {pFormat(test.q)}</div>}
              </div>
            )
          })()}
        </div>
      )}
      <h3>{comparing ? `Transitions that differ most between ${labelA} and ${labelB}` : `Most frequent transitions in ${labelA}`}</h3>
      {comparing && (
        <p className="transition-note">
          p compares how many responses contain the transition (Fisher's exact test); q corrects for testing all {visibleKeys.length} shown
          transitions (Benjamini–Hochberg).
        </p>
      )}
      <ol className="transition-ranking">
        {ranked.map((key) => {
          const test = tests.get(key)
          const difference = value(statsA, key) - value(statsB, key)
          return (
            <li key={key}>
              <button type="button" aria-pressed={key === selectedKey} onClick={() => setSelected(key === selectedKey ? null : key)}>
                {transitionSteps(key)}
                <span className="transition-values">
                  <span>{labelA}: {describe(statsA, key)}</span>
                  {comparing && <span>{labelB}: {describe(statsB, key)}</span>}
                  {comparing && <span style={{ color: difference > 0 ? '#c92a2a' : '#1864ab' }}>Δ {difference > 0 ? '+' : ''}{share(difference)}</span>}
                  {test && <span className={test.q < 0.05 ? 'transition-significant' : undefined}>q {pFormat(test.q)}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {selectedKey && highlights && <>
        <h3>Responses containing {stateLabel(parseTransitionKey(selectedKey)[0])} → {stateLabel(parseTransitionKey(selectedKey)[1])}</h3>
        <PositionalDiagram key={selectedKey} data={data} cells={[]} transition={highlights} />
      </>}
    </section>
  )
}
