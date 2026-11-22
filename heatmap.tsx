// Topic labels beside each row of probabilities.
import * as d3 from 'd3'
import { useEffect, useMemo, useRef, useState } from 'react'
import { drawCanvas } from './canvas'
import { orderResponses, ResponseOrderOptions, SortTopicSelect, usesSortTopic } from './response_order'
import { CellDetails, SelectionDetails, type Cell } from './cell_details'
import { color, prob_format, type Data } from './load_data'

const LEFT = 255
const TOP = 28 // Leave room for group titles above the first row.
const RIGHT = 70
const ROW = 16
const GAP = 6
const PARENT_TOPICS = [
  { label: 'What language models are', ids: [10, 14, 16, 17, 24, 26, 28] },
  { label: 'Model families, architectures, and evolution', ids: [0, 1, 2, 9, 15, 25, 32] },
  { label: 'Training and learning language patterns', ids: [3, 5, 8, 30] },
  { label: 'Sequence prediction and text generation', ids: [6, 7, 12, 13, 23] },
  { label: 'Language processing tasks and applications', ids: [11, 18, 19, 20, 21, 22, 27, 29, 33, 34] },
  { label: 'Writing assistance and conversation', ids: [4, 31, 35] },
  { label: 'Uncategorized', ids: [] },
]
const parentByTopicId = new Map(PARENT_TOPICS.flatMap(({ ids }, parent) => ids.map((id) => [id, parent] as const)))

// Pixel offsets with an extra gap at each group or cluster boundary.
function offsets(items: number[], size: number, block: (item: number) => number) {
  let shift = 0
  return items.map((item, i) => {
    if (i > 0 && block(item) !== block(items[i - 1])) shift += GAP
    return i * size + shift
  })
}

// find index of last starting position that is <= position, or 0 if negative
// necessary since we deal with blocks
const indexAt = (positions: number[], position: number) =>
  Math.max(0, d3.bisectRight(positions, position) - 1)

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const selectionRef = useRef(new Map<string, Cell>())
  const [selectedCell, setSelectedCell] = useState<Cell | null>(null)
  const [selectedCells, setSelectedCells] = useState<Cell[] | null>(null)
  // filter option
  const [selectedGroups, setSelectedGroups] = useState<number[]>([])
  
  const CELL = 8
  const [topicOrder, setTopicOrder] = useState('id')
  const [responseOrder, setResponseOrder] = useState('original')
  const [selectedSortTopic, setSortTopic] = useState<number | null>(null)
  const sortTopic = selectedSortTopic ?? 0
  const highlightedSortTopic = usesSortTopic(responseOrder) ? sortTopic : selectedSortTopic
  const showClusters = topicOrder === 'cluster'
  const showParents = topicOrder === 'parent'
  const parentIds = useMemo(() => data.topics.map(({ id }) =>
    parentByTopicId.get(id) ?? PARENT_TOPICS.length - 1), [data.topics])
  const rows = useMemo(() => {
    if (showClusters) return data.clustered_topic_indices
    const indices = data.topics.map((_, index) => index)
    return showParents ? d3.sort(indices, (index) => parentIds[index]) : indices
  }, [data, parentIds, showClusters, showParents])
  const rowGroups = showParents ? parentIds : showClusters ? data.topic_cluster_ids : undefined
  const columns = useMemo(() => {
    const clusteredOrder = responseOrder === 'cluster'
      ? data.clustered_response_indices
      : undefined
    const order = clusteredOrder ?? orderResponses(data, d3.range(data.responses.length), responseOrder, sortTopic)
    return order.filter((index) => selectedGroups.length === 0 || selectedGroups.includes(data.responses[index].group))
  }, [data, responseOrder, selectedGroups, sortTopic])
  
  const x = offsets(columns, CELL, (response) => data.responses[response].group)
  const y = offsets(rows, ROW, (topic) => rowGroups?.[topic] ?? 0)
  const plotWidth = (x.at(-1) ?? -CELL) + CELL
  const plotHeight = (y.at(-1) ?? -ROW) + ROW

  useEffect(() => {
    const canvas = canvasRef.current
    const tip = tipRef.current
    if (canvas === null || tip === null) return
    type Point = { px: number; py: number }
    let drag: { pointerId: number; start: Point; moved: boolean; additive: boolean } | undefined
    const selection = selectionRef.current
    const cellKey = ({ topicIndex, responseIndex }: Cell) => `${topicIndex}:${responseIndex}`

    // column blocks for group titles
    // filter: columns already filtered by selectedGroups    
    // items: [0, [{ col_idx: 0, group: 0 }, /* ... */ { col_idx: 29, group: 0 }]],
    const items = columns.map((response, col_idx) => {
      return {
        col_idx: col_idx,
        group: data.responses[response].group,
      }
    })
    const groups = d3.groups(items, item => item.group)

    // allow drawing with an optional hovered cell
    function draw(active?: { i: number; col_idx: number }, preview?: { left: number; top: number; right: number; bottom: number }) {
      const canv = canvasRef.current
      if (canv === null) return

    drawCanvas(canv, LEFT + plotWidth + RIGHT, TOP + plotHeight + 10, (context) => {
      context.font = '11px system-ui, sans-serif'
      context.textAlign = 'right'
      context.textBaseline = 'middle'
      context.fillStyle = '#212529' 

      rows.forEach((topic, i) => {
        const rowY = TOP + y[i]
        context.fillStyle = '#212529'
        context.font = topic === highlightedSortTopic ? '700 11px system-ui, sans-serif' : '11px system-ui, sans-serif'
        context.fillText(data.topics[topic].label, LEFT - 12, rowY + ROW / 2)

        if (rowGroups) {
          context.fillStyle = d3.schemeDark2[rowGroups[topic]]
          context.fillRect(LEFT - 8, rowY, 4, ROW - 1)
        }

        columns.forEach((response, col_idx) => {
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(LEFT + x[col_idx], rowY, CELL, ROW - 1)
          if (selection.has(cellKey({ topicIndex: topic, responseIndex: response }))) {
            context.fillStyle = '#ffeb0080'
            context.fillRect(LEFT + x[col_idx], rowY, CELL, ROW - 1)
            context.strokeStyle = '#dbad00'
            context.lineWidth = 0.5
            context.strokeRect(LEFT + x[col_idx] + 0.5, rowY + 0.5, CELL - 1, ROW - 2)
          }
        })
      })
      
      // group titles above the heatmap
      context.font = '11px system-ui, sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.fillStyle = '#000'

      groups.forEach(([group, members]) => {
        const center = (x[members[0].col_idx] + x[members[members.length - 1].col_idx] + CELL) / 2
        
        context.fillText(data.key_groups[group], LEFT + center, TOP - 8)
      })
      
      if (active) {
        const cellX = LEFT + x[active.col_idx]
        const cellY = TOP + y[active.i]
        context.strokeStyle = '#212529'
        context.lineWidth = 1
        context.strokeRect(LEFT, cellY, plotWidth, ROW - 1)
        context.strokeRect(cellX, TOP, CELL, plotHeight)
        context.lineWidth = 2.5
        context.strokeRect(cellX, cellY, CELL, ROW - 1)
      }
      if (preview) {
        const { left, top, right, bottom } = preview
        context.fillStyle = '#ffeb0040'
        context.strokeStyle = '#dbad00'
        context.fillRect(LEFT + left, TOP + top, right - left, bottom - top)
        context.strokeRect(LEFT + left, TOP + top, right - left, bottom - top)
      }
    })
  }
  // draw initial heatmap without any hovered cell
  draw()
  tip.style.display = 'none'

  function hideHover() {
    draw()
    const tip = tipRef.current
    if (tip !== null) tip.style.display = 'none'
  }

  function pointerPosition(event: PointerEvent) {
    if (!canvas) throw new Error('Heatmap canvas is unavailable')
    const bounds = canvas.getBoundingClientRect()
    const scaleX = (LEFT + plotWidth + RIGHT) / bounds.width
    const scaleY = (TOP + plotHeight + 10) / bounds.height
    // pointer position relative to the heatmap (not the canvas)
    const px = (event.clientX - bounds.left) * scaleX - LEFT
    const py = (event.clientY - bounds.top) * scaleY - TOP
    return { px, py }
  }

  function cellAt(event: PointerEvent) {
    const { px, py } = pointerPosition(event)
    // find the row and col indices of the hovered cell
    const row_idx = indexAt(y, py)
    const col_idx = indexAt(x, px)
    // check if the pointer is actually inside the hovered cell
    if (!(px >= 0 && py >= 0 && px < plotWidth && py < plotHeight && px < x[col_idx] + CELL && py < y[row_idx] + ROW - 1)) {
      return null
    }
    return { row_idx, col_idx, topicIndex: rows[row_idx], responseIndex: columns[col_idx] }
  }

  function selectionBounds(start: Point, end: Point) {
    const px = Math.max(0, Math.min(plotWidth, end.px))
    const py = Math.max(0, Math.min(plotHeight, end.py))
    return {
      left: Math.min(start.px, px), right: Math.max(start.px, px),
      top: Math.min(start.py, py), bottom: Math.max(start.py, py),
    }
  }

  function startSelection(event: PointerEvent) {
    if (event.button !== 0 || drag) return
    const position = pointerPosition(event)
    if (position.px < 0 && position.py >= 0 && position.py < plotHeight) {
      const row = indexAt(y, position.py)
      if (position.py < y[row] + ROW - 1) setSortTopic(rows[row])
      return
    }
    if (!cellAt(event)) return
    drag = {
      pointerId: event.pointerId, start: position, moved: false,
      additive: event.metaKey || event.ctrlKey,
    }
    canvas?.setPointerCapture(event.pointerId)
  }

  function finishSelection(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return
    const { start, moved, additive } = drag
    drag = undefined
    if (!moved) {
      const cell = cellAt(event)
      if (cell) {
        const { topicIndex, responseIndex } = cell
        if (additive) {
          const key = cellKey(cell)
          if (!selection.delete(key)) selection.set(key, { topicIndex, responseIndex })
        } else if (selection.has(cellKey(cell))) {
          const visibleColumns = new Set(columns)
          setSelectedCells([...selection.values()].filter((item) => visibleColumns.has(item.responseIndex)))
        } else if (selection.size) {
          selection.clear()
        } else {
          setSelectedCell({ topicIndex, responseIndex })
        }
      }
      hideHover()
      return
    }

    const { left, right, top, bottom } = selectionBounds(start, pointerPosition(event))
    const selectedColumns = columns.filter((_, index) => x[index] <= right && x[index] + CELL > left)
    const selectedRows = rows.filter((_, index) => y[index] <= bottom && y[index] + ROW - 1 > top)
    if (!additive) selection.clear()
    for (const topicIndex of selectedRows) {
      for (const responseIndex of selectedColumns) {
        const cell = { topicIndex, responseIndex }
        selection.set(cellKey(cell), cell)
      }
    }
    hideHover()
  }

  function cancelSelection(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return
    drag = undefined
    hideHover()
  }

  function clearSelection(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    if (document.querySelector('dialog[open]')) return
    drag = undefined
    selection.clear()
    hideHover()
  }

  function showHover(event: PointerEvent) {
    const tip = tipRef.current
    if (tip === null) return
    if (drag) {
      if (drag.pointerId !== event.pointerId) return
      const end = pointerPosition(event)
      drag.moved ||= Math.hypot(end.px - drag.start.px, end.py - drag.start.py) >= 3
      if (drag.moved) {
        tip.style.display = 'none'
        draw(undefined, selectionBounds(drag.start, end))
      }
      return
    }
    const cell = cellAt(event)
    if (cell === null) {
      hideHover()
      return
    }

    const { row_idx, col_idx, topicIndex, responseIndex } = cell
    const topic = data.topics[topicIndex]
    const response = data.responses[responseIndex]
    const sentence = data.sentences?.[topicIndex][responseIndex]
    // redraws the heatmap and outlines the hovered cell
    draw({ i: row_idx, col_idx })

    // puts the tooltip on the left or right depending 
    // on which half of the plot the cell is
    const flip = x[col_idx] > plotWidth / 2
    tip.style.display = 'block'
    tip.style.left = `${LEFT + x[col_idx] + (flip ? -10 : CELL + 10)}px`
    tip.style.top = `${TOP + y[row_idx] + ROW + 6}px`
    tip.style.transform = flip ? 'translateX(-100%)' : 'none'

    tip.replaceChildren(
      ...[
        `${topic.id} · ${topic.label}`,
        `${response.id} · ${data.key_groups[response.group]}`,
        `p = ${prob_format(data.values[topicIndex][responseIndex])}`,
        ...(sentence ? [sentence] : []),
      ].map((line) => {
        const element = document.createElement('div')
        element.textContent = line
        return element
      }),
    )
  }

  // redraw the heatmap when the device pixel ratio changes (e.g. zooming in/out)
  // magnifying page vs pinching on trackpad lol
  function currentResolution() {
    return window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
  }

  let resolutionQuery = currentResolution()

  function handleResolutionChange() {
    const nextResolution = currentResolution()
    if (nextResolution.media === resolutionQuery.media) return

    // Watch the new ratio so subsequent zoom changes also trigger a redraw.
    resolutionQuery.removeEventListener('change', handleResolutionChange)
    resolutionQuery = nextResolution
    resolutionQuery.addEventListener('change', handleResolutionChange)
    hideHover()
  }

  resolutionQuery.addEventListener('change', handleResolutionChange)
  window.addEventListener('resize', handleResolutionChange)
  window.addEventListener('keydown', clearSelection)
  canvas.addEventListener('pointermove', showHover)
  canvas.addEventListener('pointerleave', hideHover)
  canvas.addEventListener('pointerdown', startSelection)
  canvas.addEventListener('pointerup', finishSelection)
  canvas.addEventListener('lostpointercapture', cancelSelection)
  
  return () => {
    resolutionQuery.removeEventListener('change', handleResolutionChange)
    window.removeEventListener('resize', handleResolutionChange)
    window.removeEventListener('keydown', clearSelection)
    canvas.removeEventListener('pointermove', showHover)
    canvas.removeEventListener('pointerleave', hideHover)
    canvas.removeEventListener('pointerdown', startSelection)
    canvas.removeEventListener('pointerup', finishSelection)
    canvas.removeEventListener('lostpointercapture', cancelSelection)
  }

  }, [data, rows, columns, x, y, CELL, plotWidth, plotHeight, rowGroups, highlightedSortTopic])

  return (
    <>
      <div className="heatmap-controls">
        <label>
          <span id="topic-order-label">Topic order</span>
          <select
            aria-labelledby="topic-order-label"
            value={topicOrder}
            onChange={(event) => setTopicOrder(event.currentTarget.value)}
          >
            <option value="id">Topic ID</option>
            <option value="parent">Parent topics</option>
            <option value="cluster">Global hierarchical clustering</option>
            <option value="metric">Topic metric (high to low)</option>
          </select>
        </label>
        <label>
          <span id="response-order-label">Response order</span>
          <select
            aria-labelledby="response-order-label"
            className="response-order-menu"
            value={responseOrder}
            onChange={(event) => setResponseOrder(event.currentTarget.value)}
          >
            <option value="original">Response ID</option>
            <option value="cluster" disabled={!data.clustered_response_indices}>
              {data.clustered_response_indices ? 'Hier. cluster within group' : 'Hier. cluster within group (unavailable)'}
            </option>
            <ResponseOrderOptions hasPredictions={data.responses.some((response) => response.predictions?.length)} />
          </select>
        </label>
        {usesSortTopic(responseOrder) && <SortTopicSelect value={sortTopic} onChange={setSortTopic}
          topics={data.topics.map(({ label }, index) => ({ index, label }))} />}
        <div className="prompt-groups">
          <span id="prompt-groups-label">Prompt groups</span>
          <details>
            <summary aria-labelledby="prompt-groups-label prompt-groups-selection">
              <span id="prompt-groups-selection">
                {selectedGroups.length === 0 ? 'All' : `${selectedGroups.length} selected`}
              </span>
            </summary>
            <div className="prompt-groups-options">
              {data.key_groups.map((group, index) => (
                <label key={index}>
                  <input
                    type="checkbox"
                    checked={selectedGroups.includes(index)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked
                      setSelectedGroups((current) => checked
                        ? [...current, index]
                        : current.filter((selected) => selected !== index))
                    }}
                  />
                  {group}
                </label>
              ))}
              <button type="button" disabled={selectedGroups.length === 0} onClick={() => setSelectedGroups([])}>
                Clear selection
              </button>
            </div>
          </details>
        </div>
      </div>
      {showParents && (
        <ul className="position-legend" aria-label="Parent topic colors">
          {PARENT_TOPICS.map(({ label }, index) => parentIds.includes(index) && (
            <li key={label}><span aria-hidden="true" style={{ background: d3.schemeDark2[index] }} />{label}</li>
          ))}
        </ul>
      )}
      <div className="heatmap">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Heatmap. Drag to select cells. Hold Command or Ctrl to add to the selection. Click a selected cell to open selected sentences."
        />
        <div ref={tipRef} className="tooltip" />
      </div>
      {selectedCell && <CellDetails data={data} cell={selectedCell} onClose={() => setSelectedCell(null)} />}
      {selectedCells && <SelectionDetails data={data} cells={selectedCells} onClose={() => setSelectedCells(null)} />}
    </>
  )
}
