import { ParentTopicLegend, parentTopicColor, parentTopicIndex, useParentTopics } from '../components/parent_topics.tsx'
import { group, scaleLinear, select } from 'd3'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Cell } from '../components/cell_details.tsx'
import type { Data } from '../lib/load_data.ts'
import { SentenceTooltip, type SentenceHover } from '../components/sentence_tooltip.tsx'
import { topicColor } from '../lib/topic_colors.ts'
import { orderResponses, ResponseOrderOptions, SortTopicSelect, usesSortTopic } from '../components/response_order.tsx'

export function PositionalDiagram({ data, cells, transition, showProbability = true }:
  {
  data: Data; cells: Cell[]
  showProbability?: boolean
  transition?: { responses: ReadonlyMap<number, ReadonlySet<number>>; topics: number[] }
  }) {
  const [scope, setScope] = useState('selected')
  const [responseOrder, setResponseOrder] = useState('original')
  const [sortTopic, setSortTopic] = useState(cells[0]?.topicIndex ?? 0)
  const [topicOverrides, setTopicOverrides] = useState<Map<number, boolean>>(() => new Map())
  const [[start, end], setRange] = useState<[number, number]>([0, 100])
  const [hover, setHover] = useState<SentenceHover | null>(null)
  
  const parents = useParentTopics()
  const ticksRef = useRef<HTMLDivElement>(null)
  const groupsRef = useRef<HTMLDivElement>(null)

  const allTopics = scope === 'all'
  const chosenParentMode = scope === 'chosen-parents'
  const parentMode = scope === 'parent' || chosenParentMode

  const position = scaleLinear([start, end], [0, 100]).clamp(true)
  const ticks = [0, 25, 50, 75, 100].filter((tick) => tick >= start && tick <= end)
  if (ticks.length === 2) ticks.splice(1, 0, (start + end) / 2)
  const selectedTopics = new Set(transition?.topics ?? cells.map(({ topicIndex }) => data.topics[topicIndex].id))
  const chosenParents = new Set([...selectedTopics].map(parentTopicIndex))
  const indices = transition ? [...transition.responses.keys()] : [...new Set(cells.map((cell) => cell.responseIndex))]

  const responses = orderResponses(data, indices, responseOrder, sortTopic)
    .map((index) => ({ ...data.responses[index], highlighted: transition?.responses.get(index) }))

  const visibleResponses = responses.map((response) => {
    const predictions = response.predictions ?? []
    const segments = predictions.flatMap((prediction, index) => {
      const left = position(index * 100 / predictions.length)
      const right = position((index + 1) * 100 / predictions.length)
      return right > left ? [{ prediction, index, width: right - left }] : []
    })
    return { ...response, segments }
  })

  const presentTopics = new Set(visibleResponses.flatMap(({ segments }) => segments.map(({ prediction }) => prediction.topic)))
  const topicColors = new Map(data.topics.map(({ id }, index) => [id, topicColor(index)]))
  const labels = new Map(data.topics.map(({ id, label }) => [id, label]))

  const inScope = (id: number) => id === -1 || allTopics || selectedTopics.has(id)
  const isVisible = (id: number) => topicOverrides.get(id) ?? inScope(id)

  const legendTopics = data.topics.filter(({ id }) =>
    selectedTopics.has(id) || (presentTopics.has(id) && (allTopics || topicOverrides.has(id))))
  
  if (presentTopics.has(-1)) legendTopics.push({ id: -1, label: 'Unassigned' })
  const hasOtherTopics = [...presentTopics].some((id) => !inScope(id) && !topicOverrides.has(id))

  const toggleTopic = (id: number) => {
    setHover(null)
    setTopicOverrides((current) => {
      const next = new Map(current)
      next.set(id, !(current.get(id) ?? inScope(id)))
      return next
    })
  }

  useLayoutEffect(() => {
    if (!ticksRef.current || !groupsRef.current) return

    select(ticksRef.current).selectAll<HTMLSpanElement, number>('span')
      .data(ticks, (tick) => tick)
      .join('span')
      .text((tick) => `${tick}%`)

    const responsesByGroup = group(visibleResponses, (response) => response.group)
    const groups = data.key_groups.flatMap((label, index) => {
      const rows = responsesByGroup.get(index)
      return rows?.length ? [{ index, label, rows }] : []
    })

    const sections = select(groupsRef.current).selectAll<HTMLElement, (typeof groups)[number]>('section')
      .data(groups, ({ index }) => index)
      .join((enter) => {
        const section = enter.append('section').attr('class', 'position-group')
        section.append('h4')
        return section
      })
      .attr('aria-label', ({ label }) => label)

    sections.select('h4').text(({ label }) => label)

    type Response = (typeof visibleResponses)[number]
    type Segment = Response['segments'][number]

    const rows = sections.selectAll<HTMLDivElement, Response>('div.position-row')
      .data(({ rows }) => rows, ({ id }) => id)
      .join((enter) => {
        const row = enter.append('div').attr('class', 'position-row')
        row.append('strong')
        row.append('div').attr('class', 'position-track')
        return row
      })

    rows.select('strong').text(({ id }) => id)
    rows.select<HTMLDivElement>('div.position-track').each(function (response) {
      const track = select(this)
      track.selectAll('small')
        .data(response.segments.length ? [] : ['No sentence predictions'])
        .join('small')
        .text((message) => message)

      const segments = track.selectAll<HTMLButtonElement | HTMLSpanElement, Segment>('.position-segment')
        .data(response.segments, ({ prediction, index }) => `${index}:${Boolean(prediction.filtered)}`)
        .join((enter) => enter.append(({ prediction }) =>
          prediction.filtered ? document.createElement('span') : document.createElement('button'),
        ).attr('class', 'position-segment'))
        .style('flex', ({ width }) => `0 0 ${width}%`)

      segments.filter<HTMLButtonElement>('button').each(function ({ prediction, index }) {
        const { topic, probability } = prediction
        const parent = parentMode && topic !== -1 ? parentTopicIndex(topic) : null
        const outsideScope = chosenParentMode && parent !== null && !chosenParents.has(parent)
        const hidden = parent === null ? topicOverrides.get(topic) === false : parents.hidden.has(parent)
        const visible = transition
          ? response.highlighted?.has(index) ?? false
          : parent === null ? isVisible(topic) : !outsideScope && !hidden
        const hue = visible ? (parent === null ? topicColors.get(topic) : parentTopicColor(topic)) : undefined
        const appearance = hidden ? 'position-hidden' : topic === -1 ? 'position-unassigned' : 'position-other'

        const showPointerTooltip = (event: PointerEvent) => {
          setHover({ response, prediction, x: event.clientX, y: event.clientY })
        }

        select(this)
          .attr('type', 'button')
          .attr('class', `position-segment ${appearance}`)
          .attr('aria-pressed', transition ? null : String(visible))
          .attr('aria-disabled', outsideScope ? 'true' : null)
          .attr('aria-label', `Sentence ${index + 1} · ${labels.get(topic) ?? 'Unassigned'}${showProbability && topic !== -1 ? ` · p = ${probability}` : ''}`)
          .attr('aria-describedby', hover?.prediction === prediction ? 'sentence-probability-tooltip' : null)
          .style('background', hue ? `color-mix(in srgb, ${hue} ${showProbability ? 40 + probability * 60 : 70}%, white)` : '')
          .on('click', () => {
            if (transition || outsideScope) return
            if (parent === null) toggleTopic(topic)
            else {
              setHover(null)
              parents.toggle(parent)
            }
          })
          .on('pointerenter pointermove', showPointerTooltip)
          .on('pointerleave blur', () => setHover(null))
          .on('focus', function () {
            const bounds = this.getBoundingClientRect()
            setHover({ response, prediction, x: bounds.left, y: bounds.bottom })
          })
      })
    })
  })

  return (
    <section className="position-diagram" aria-label="Sentence position by response">
      {!transition && <><div className="position-order-controls">
        <label className="cell-response-display">
          <span>Response order</span>
          <select className="response-order-menu" value={responseOrder} onChange={(event) => {
            setHover(null)
            setResponseOrder(event.currentTarget.value)
          }}>
            <option value="original">Response ID</option>
            <ResponseOrderOptions hasPredictions={responses.some((response) => response.predictions?.length)} />
          </select>
        </label>
        <label className="cell-response-display">
          <span>Topic scope</span>
          <select value={scope} onChange={(event) => {
            setHover(null)
            setScope(event.currentTarget.value)
          }}>
            <option value="selected">Selected topics</option>
            <option value="chosen-parents">Selected parent topics</option>
            <option value="all">All topics</option>
          <option value="parent">All parent topics</option>
          </select>
        </label>
        {usesSortTopic(responseOrder) && <SortTopicSelect value={sortTopic} onChange={(index) => {
          setHover(null)
          setSortTopic(index)
        }} topics={data.topics.map(({ label }, index) => ({ index, label }))} />}
      </div>
      <div className="position-range" role="group" aria-label="Position range">
        <span>Position range</span>
        <div className="position-range-track" style={{
          background: `linear-gradient(to right, #dce6f0 ${start}%, #1682f5 ${start}% ${end}%, #dce6f0 ${end}%)`,
        }}>
          <input type="range" min={0} max={100} step={25} value={start} aria-label="Range start"
            aria-valuetext={`${start}%`} onChange={(event) => {
              setHover(null)
              setRange([Math.min(event.currentTarget.valueAsNumber, end - 25), end])
            }} />
          <input type="range" min={0} max={100} step={25} value={end} aria-label="Range end"
            aria-valuetext={`${end}%`} onChange={(event) => {
              setHover(null)
              setRange([start, Math.max(event.currentTarget.valueAsNumber, start + 25)])
            }} />
        </div>
        <strong>{start}%–{end}%</strong>
      </div>
      </>}
      {!transition && <p>One row per selected response, one block per sentence.
        {showProbability && ' Stronger color shows higher probability.'}
      </p>}
      {!transition && (parentMode ? <ParentTopicLegend topics={chosenParentMode ? selectedTopics : presentTopics} hidden={parents.hidden} onToggle={(parent) => {
        setHover(null)
        parents.toggle(parent)
      }} /> : <ul className="position-legend" aria-label="Topic colors">
        {legendTopics.map(({ id, label }) => (
          <li key={id}>
            <button type="button" aria-pressed={isVisible(id)} onClick={() => toggleTopic(id)}>
              <span aria-hidden="true" className={id === -1 ? 'position-unassigned' : undefined}
                style={{ background: topicColors.get(id) }} />{label}
            </button>
          </li>
        ))}
        {hasOtherTopics && <li><span className="position-other" />Other topics</li>}
      </ul>)}
      <div className="position-plot">
        <div className="position-row position-axis">
          <span>Response</span>
          <div>
            <span className="position-axis-title">Position in response</span>
            <div className="position-ticks" ref={ticksRef} />
          </div>
        </div>
        <div ref={groupsRef} />
      </div>
      {hover && <SentenceTooltip hover={hover} data={data} showProbability={showProbability} />}
    </section>
  )
}
