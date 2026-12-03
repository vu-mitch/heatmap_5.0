import * as d3 from 'd3'
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { drawCanvas } from './canvas'
import {
  computeCurves, drawSamples, fullGroupMeans, maxSampleSize, METHODS, METRICS, prepareGroups, sampleGroupMeans, sampleWeights,
  usesClusterWeights,
  type CurvePoint, type Curves, type DistanceMetric, type GroupInfo, type GroupSample, type Method, type MetricId,
} from './downsampling'
import { color, prob_format, type Data } from './load_data'

const LEFT = 255
const TOP = 28
const ROW = 14
const CELL = 6
const GAP = 10
const MEAN_CELL = 22

const methodColor = d3.scaleOrdinal<Method, string>()
  .domain(METHODS.map(({ id }) => id))
  .range(d3.schemeTableau10)

const difference = d3.scaleDiverging(d3.interpolateRdBu).domain([-0.5, 0, 0.5])
const metricFormat = d3.format('.3f')

function format(point: CurvePoint | undefined) {
  if (!point || point.mean === null) return '–'
  if (point.low === null || point.high === null) return metricFormat(point.mean)
  return `${metricFormat(point.mean)} (${metricFormat(point.low)}–${metricFormat(point.high)})`
}

function yDomain(metric: MetricId, curves: Curves): [number, number] {
  const values = METHODS.flatMap(({ id }) => curves[id][metric])
    .flatMap(({ mean, low, high }) => [mean, low, high])
    .filter((value): value is number => value !== null)
  const [min = 0, max = 1] = d3.extent(values)
  switch (metric) {
    case 'meanError': return [0, max * 1.05 || 0.01]
    case 'coverage': return [0, 1]
    case 'rank':
    case 'contrast': return [Math.min(0, min), 1]
    case 'spread': return [0, Math.max(1.2, max * 1.05)]
    default: {
      const unhandled: never = metric
      throw new Error(`Unknown metric ${unhandled}`)
    }
  }
}

function MetricChart({ metric, curves, k, maxK, method, onSelectK }: {
  metric: (typeof METRICS)[number]
  curves: Curves
  k: number
  maxK: number
  method: Method
  onSelectK: (k: number) => void
}) {
  const width = 320
  const height = 190
  const margin = { top: 10, right: 12, bottom: 30, left: 42 }
  const x = d3.scaleLinear([1, maxK], [margin.left, width - margin.right])
  const y = d3.scaleLinear(yDomain(metric.id, curves), [height - margin.bottom, margin.top])
  const line = d3.line<CurvePoint>().defined((point) => point.mean !== null).x((point) => x(point.k)).y((point) => y(point.mean!))
  const band = d3.area<CurvePoint>().defined((point) => point.low !== null && point.high !== null)
    .x((point) => x(point.k)).y0((point) => y(point.low!)).y1((point) => y(point.high!))
  const pickK = (event: ReactPointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const position = (event.clientX - bounds.left) * (width / bounds.width)
    onSelectK(Math.max(1, Math.min(maxK, Math.round(x.invert(position)))))
  }
  const better = metric.better === 'lower' ? 'lower is better' : metric.better === 'higher' ? 'higher is better' : '1 is the original'

  return (
    <figure className="downsampling-chart">
      <figcaption>
        <strong>{metric.label}</strong> <span>{better}</span>
        <p>{metric.description}</p>
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img"
        aria-label={`${metric.label} by sample size. Click to choose the sample size.`}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); pickK(event) }}
        onPointerMove={(event) => { if (event.buttons === 1) pickK(event) }}>
        {y.ticks(4).map((tick) => (
          <g key={tick} transform={`translate(0,${y(tick)})`}>
            <line x1={margin.left} x2={width - margin.right} stroke="#edf0f2" />
            <text x={margin.left - 6} dy="0.32em" textAnchor="end">{d3.format('~g')(tick)}</text>
          </g>
        ))}
        {metric.id === 'spread' && <line x1={margin.left} x2={width - margin.right} y1={y(1)} y2={y(1)} stroke="#868e96" strokeDasharray="3 3" />}
        {x.ticks(Math.min(6, maxK)).filter(Number.isInteger).map((tick) => (
          <text key={tick} x={x(tick)} y={height - margin.bottom + 14} textAnchor="middle">{tick}</text>
        ))}
        <text x={(margin.left + width - margin.right) / 2} y={height - 4} textAnchor="middle" className="downsampling-axis-title">
          responses kept per group (k)
        </text>
        <path d={band(curves.random[metric.id]) ?? undefined} fill={methodColor('random')} opacity={0.18} />
        {METHODS.map(({ id }) => (
          <path key={id} d={line(curves[id][metric.id]) ?? undefined} fill="none" stroke={methodColor(id)}
            strokeWidth={id === method ? 2.75 : 1.5} strokeDasharray={id === 'random' ? '4 3' : undefined}
            opacity={id === method ? 1 : 0.75} />
        ))}
        <line x1={x(k)} x2={x(k)} y1={margin.top} y2={height - margin.bottom} stroke="#212529" />
      </svg>
    </figure>
  )
}

function MetricsTable({ curves, k, method, onSelectMethod }: {
  curves: Curves; k: number; method: Method; onSelectMethod: (method: Method) => void
}) {
  const best = new Map(METRICS.map(({ id, better }) => {
    const score = (candidate: Method) => {
      const value = curves[candidate][id][k - 1]?.mean
      if (value === null || value === undefined) return NaN
      return better === 'lower' ? value : better === 'higher' ? -value : Math.abs(value - 1)
    }
    return [id, d3.least(METHODS.map(({ id: candidate }) => candidate), score)] as const
  }))
  return (
    <div className="downsampling-table">
      <table>
        <thead>
          <tr>
            <th>Method at k = {k}</th>
            {METRICS.map(({ id, label }) => <th key={id}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {METHODS.map(({ id, label, description }) => (
            <tr key={id} className={id === method ? 'downsampling-selected' : undefined}>
              <th>
                <button type="button" onClick={() => onSelectMethod(id)} title={description}>
                  <span aria-hidden="true" style={{ background: methodColor(id) }} />{label}
                </button>
              </th>
              {METRICS.map(({ id: metric }) => (
                <td key={metric} className={best.get(metric) === id ? 'downsampling-best' : undefined}>
                  {format(curves[id][metric][k - 1])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

type Column = { response: number; group: number; left: number; width: number; weight: number }

function layoutColumns(groups: GroupInfo[], samples: GroupSample[] | undefined, method: Method, weighted: boolean) {
  const columns: Column[] = []
  let left = 0
  groups.forEach((info, g) => {
    const blockWidth = info.responses.length * CELL
    if (samples) {
      const sample = samples[g]
      const weights = sampleWeights(sample, method, weighted)
      const total = d3.sum(weights)
      let offset = left
      sample.responses.forEach((response, i) => {
        const width = blockWidth * weights[i] / total
        columns.push({ response, group: info.group, left: offset, width, weight: sample.counts[i] })
        offset += width
      })
    } else {
      info.responses.forEach((response, i) => {
        columns.push({ response, group: info.group, left: left + i * CELL, width: CELL, weight: 1 })
      })
    }
    left += blockWidth + GAP
  })
  return { columns, width: left - GAP }
}

function ResponseHeatmap({ data, groups, rows, samples, selected, method, weighted, caption }: {
  data: Data
  groups: GroupInfo[]
  rows: number[]
  samples?: GroupSample[]
  selected?: Set<number>
  method: Method
  weighted: boolean
  caption: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const { columns, width } = useMemo(() => layoutColumns(groups, samples, method, weighted), [groups, samples, method, weighted])
  const height = rows.length * ROW
  const totalWidth = LEFT + width + 12
  const totalHeight = TOP + height + (selected ? 10 : 4)

  useEffect(() => {
    const canvas = canvasRef.current
    const tip = tipRef.current
    if (!canvas || !tip) return
    drawCanvas(canvas, totalWidth, totalHeight, (context) => {
      context.font = '11px system-ui, sans-serif'
      context.textBaseline = 'middle'
      context.textAlign = 'right'
      context.fillStyle = '#212529'
      rows.forEach((topic, i) => context.fillText(data.topics[topic].label, LEFT - 10, TOP + i * ROW + ROW / 2))
      for (const column of columns) {
        rows.forEach((topic, i) => {
          context.fillStyle = color(data.values[topic][column.response])
          context.fillRect(LEFT + column.left, TOP + i * ROW, Math.max(1, column.width - (samples ? 1 : 0)), ROW - 1)
        })
        if (selected?.has(column.response)) {
          context.fillStyle = '#e8590c'
          context.fillRect(LEFT + column.left, TOP + height + 3, column.width, 5)
        }
      }
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.fillStyle = '#000'
      for (const [group, members] of d3.group(columns, (column) => column.group)) {
        const first = members[0]
        const last = members[members.length - 1]
        context.fillText(data.key_groups[group], LEFT + (first.left + last.left + last.width) / 2, TOP - 8)
      }
    })
    tip.style.display = 'none'

    const lefts = columns.map((column) => column.left)
    function hover(event: PointerEvent) {
      if (!canvas || !tip) return
      const bounds = canvas.getBoundingClientRect()
      const px = (event.clientX - bounds.left) * (totalWidth / bounds.width) - LEFT
      const py = (event.clientY - bounds.top) * (totalHeight / bounds.height) - TOP
      const column = columns[Math.max(0, d3.bisectRight(lefts, px) - 1)]
      const row = Math.floor(py / ROW)
      if (!column || px < column.left || px >= column.left + column.width || row < 0 || row >= rows.length) {
        tip.style.display = 'none'
        return
      }
      const topic = rows[row]
      const response = data.responses[column.response]
      const lines = [
        `${data.topics[topic].id} · ${data.topics[topic].label}`,
        `${response.id} · ${data.key_groups[response.group]}`,
        `p = ${prob_format(data.values[topic][column.response])}`,
        ...(samples ? [`closest representative for ${column.weight} of ${groups.find((info) => info.group === column.group)!.responses.length} responses`] : []),
      ]
      tip.replaceChildren(...lines.map((line) => {
        const element = document.createElement('div')
        element.textContent = line
        return element
      }))
      const flip = column.left > width / 2
      tip.style.display = 'block'
      tip.style.left = `${LEFT + column.left + (flip ? -8 : column.width + 8)}px`
      tip.style.top = `${TOP + row * ROW + ROW + 4}px`
      tip.style.transform = flip ? 'translateX(-100%)' : 'none'
    }
    function hide() { if (tip) tip.style.display = 'none' }
    canvas.addEventListener('pointermove', hover)
    canvas.addEventListener('pointerleave', hide)
    return () => {
      canvas.removeEventListener('pointermove', hover)
      canvas.removeEventListener('pointerleave', hide)
    }
  }, [data, groups, rows, columns, samples, selected, width, height, totalWidth, totalHeight])

  return (
    <figure className="downsampling-heatmap">
      <figcaption>{caption}</figcaption>
      <div className="heatmap">
        <canvas ref={canvasRef} role="img" aria-label={caption} />
        <div ref={tipRef} className="tooltip" />
      </div>
    </figure>
  )
}

function MeanComparison({ data, rows, groups, full, sampled }: {
  data: Data; rows: number[]; groups: GroupInfo[]; full: number[][]; sampled: number[][]
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const top = 96
    const blockWidth = groups.length * MEAN_CELL
    const blocks = [
      { title: 'Full mean', value: (g: number, topic: number) => full[g][topic], scale: color },
      { title: 'Downsampled mean', value: (g: number, topic: number) => sampled[g][topic], scale: color },
      { title: 'Difference', value: (g: number, topic: number) => sampled[g][topic] - full[g][topic], scale: difference },
    ]
    const width = LEFT + blocks.length * (blockWidth + 48) + 16
    const height = top + rows.length * ROW + 6
    drawCanvas(canvas, width, height, (context) => {
      context.font = '11px system-ui, sans-serif'
      context.textBaseline = 'middle'
      context.textAlign = 'right'
      context.fillStyle = '#212529'
      rows.forEach((topic, i) => context.fillText(data.topics[topic].label, LEFT - 10, top + i * ROW + ROW / 2))
      blocks.forEach((block, b) => {
        const left = LEFT + b * (blockWidth + 48)
        context.textAlign = 'center'
        context.fillStyle = '#212529'
        context.font = '600 12px system-ui, sans-serif'
        context.fillText(block.title, left + blockWidth / 2, 12)
        context.font = '11px system-ui, sans-serif'
        groups.forEach((info, g) => {
          context.save()
          context.translate(left + g * MEAN_CELL + MEAN_CELL / 2 + 3, top - 6)
          context.rotate(-Math.PI / 3)
          context.textAlign = 'left'
          context.fillStyle = '#212529'
          context.fillText(data.key_groups[info.group], 0, 0)
          context.restore()
          rows.forEach((topic, i) => {
            context.fillStyle = block.scale(block.value(g, topic))
            context.fillRect(left + g * MEAN_CELL, top + i * ROW, MEAN_CELL - 1, ROW - 1)
          })
        })
      })
    })
  }, [data, rows, groups, full, sampled])

  return (
    <figure className="downsampling-heatmap">
      <figcaption>
        Collapsed view: mean probability per topic and group. In the difference, red means the sample underestimates a topic and blue
        means it overestimates it.
      </figcaption>
      <canvas ref={canvasRef} role="img" aria-label="Full and downsampled topic means per group and their difference" />
    </figure>
  )
}

export function DownsamplingExplorer({ data }: { data: Data }) {
  const [distanceMetric, setDistanceMetric] = useState<DistanceMetric>('correlation')
  const [method, setMethod] = useState<Method>('hierarchical')
  const [weighted, setWeighted] = useState(true)
  const [threshold, setThreshold] = useState(0.5)
  const [runs, setRuns] = useState(50)
  const [seed, setSeed] = useState(1)

  const groups = useMemo(() => prepareGroups(data, distanceMetric), [data, distanceMetric])
  const maxK = maxSampleSize(groups)
  const [requestedK, setK] = useState(5)
  const k = Math.min(requestedK, maxK)
  const draws = useMemo(() => drawSamples(groups, runs, seed), [groups, runs, seed])
  const curves = useMemo(() => computeCurves(data, groups, draws, { weighted, threshold }), [data, groups, draws, weighted, threshold])
  const rows = data.clustered_topic_indices
  const samples = draws[method][k - 1][0]
  const selected = useMemo(() => new Set(samples.flatMap((sample) => sample.responses)), [samples])
  const full = useMemo(() => fullGroupMeans(data, groups), [data, groups])
  const sampled = useMemo(() => sampleGroupMeans(data, samples, method, weighted), [data, samples, method, weighted])
  const methodInfo = METHODS.find(({ id }) => id === method)!

  return (
    <main className="downsampling">
      <header>
        <h1>Downsampling explorer</h1>
        <p>
          Keeps k of the {maxK} responses in every prompt group and measures how much of the topic distribution survives. Each curve is one
          method across all k; click a chart to choose k and a row in the table to preview that method.
        </p>
      </header>
      <div className="heatmap-controls">
        <label>
          <span id="distance-label">Response distance</span>
          <select aria-labelledby="distance-label" value={distanceMetric}
            onChange={(event) => setDistanceMetric(event.currentTarget.value as DistanceMetric)}>
            <option value="correlation">Correlation (as in the heatmap clustering)</option>
            <option value="euclidean">Euclidean</option>
          </select>
        </label>
        <label>
          <span>Responses per group (k): {k}</span>
          <input type="range" min={1} max={maxK} value={k} onChange={(event) => setK(event.currentTarget.valueAsNumber)} />
        </label>
        <label>
          <span>Coverage threshold: {threshold.toFixed(2)}</span>
          <input type="range" min={0.05} max={1} step={0.05} value={threshold}
            onChange={(event) => setThreshold(event.currentTarget.valueAsNumber)} />
        </label>
        <label>
          <span>Random draws: {runs}</span>
          <input type="range" min={5} max={200} step={5} value={runs} onChange={(event) => setRuns(event.currentTarget.valueAsNumber)} />
        </label>
        <label>
          <span>Random seed</span>
          <input type="number" min={1} value={seed} onChange={(event) => setSeed(Math.max(1, event.currentTarget.valueAsNumber || 1))} />
        </label>
        <label className="downsampling-checkbox">
          <input type="checkbox" checked={weighted} onChange={(event) => setWeighted(event.currentTarget.checked)} />
          <span>Weight representatives by cluster size</span>
        </label>
      </div>
      <section className="downsampling-charts">
        {METRICS.map((metric) => (
          <MetricChart key={metric.id} metric={metric} curves={curves} k={k} maxK={maxK} method={method} onSelectK={setK} />
        ))}
      </section>
      <MetricsTable curves={curves} k={k} method={method} onSelectMethod={setMethod} />
      <section className="downsampling-preview">
        <h2>
          <span aria-hidden="true" style={{ background: methodColor(method) }} />
          {methodInfo.label}, k = {k}
        </h2>
        <p>
          {methodInfo.description}
          {method === 'random' && ' The preview shows the first draw.'}
          {weighted && usesClusterWeights(method) && ' Column widths are proportional to the number of responses each representative stands for.'}
        </p>
        <ResponseHeatmap data={data} groups={groups} rows={rows} samples={samples} method={method} weighted={weighted}
          caption={`Downsampled heatmap: ${k} of ${maxK} responses per group`} />
        <ResponseHeatmap data={data} groups={groups} rows={rows} selected={selected} method={method} weighted={weighted}
          caption="Full heatmap. Orange marks below a column show the kept responses." />
        <MeanComparison data={data} rows={rows} groups={groups} full={full} sampled={sampled} />
      </section>
    </main>
  )
}
