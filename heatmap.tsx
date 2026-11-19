// Topic labels and parent colors beside each row of probabilities.
import * as d3 from 'd3'
import { useEffect, useMemo, useRef, useState } from 'react'
import { drawCanvas } from './canvas'
import { CellDetails, type Cell } from './cell_details'
import { color, prob_format, parentColor, type Data } from './load_data'

const LEFT = 255
const TOP = 28 // Leave room for group titles above the first row.
const RIGHT = 70
const ROW = 16
const GAP = 6

// Pixel offsets of consecutive items, with an extra gap wherever the block (group/parent) changes.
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
  const [selectedCell, setSelectedCell] = useState<Cell | null>(null)
  // filter option
  const [selectedGroups, setSelectedGroups] = useState<number[]>([])
  
  const CELL = 8
  const [topicOrder, setTopicOrder] = useState('id')
  const [responseOrder, setResponseOrder] = useState('original')
  const showClusters = topicOrder === 'cluster'
  const rows = useMemo(
    () => showClusters ? data.clustered_topic_indices : data.topics.map((_, index) => index),
    [data, showClusters],
  )
  const columns = useMemo(() => {
    const clusteredOrder = responseOrder === 'cluster'
      ? data.clustered_response_indices
      : undefined
    const order = clusteredOrder ?? d3.sort(d3.range(data.responses.length), (index) => data.responses[index].group)
    return order.filter((index) => selectedGroups.length === 0 || selectedGroups.includes(data.responses[index].group))
  }, [data, responseOrder, selectedGroups])
  
  const x = offsets(columns, CELL, (response) => data.responses[response].group)
  const y = offsets(rows, ROW, (topic) => showClusters ? data.topics[topic].parent : 0)
  const plotWidth = (x.at(-1) ?? -CELL) + CELL
  const plotHeight = (y.at(-1) ?? -ROW) + ROW

  useEffect(() => {
    const canvas = canvasRef.current
    const tip = tipRef.current
    if (canvas === null || tip === null) return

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
    function draw(active?: { i: number; col_idx: number }) {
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
        context.fillText(data.topics[topic].label, LEFT - 12, rowY + ROW / 2)
        
        if (showClusters) {
          context.fillStyle = parentColor(data.topics[topic].parent)
          context.fillRect(LEFT - 8, rowY, 4, ROW - 1)
        }

        columns.forEach((response, col_idx) => {
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(LEFT + x[col_idx], rowY, CELL, ROW - 1)
        })
      })
      
      // group titles above the heatmap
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

  function cellAt(event: MouseEvent) {
    if (canvas === null) return null
    const bounds = canvas.getBoundingClientRect()
    const scaleX = (LEFT + plotWidth + RIGHT) / bounds.width
    const scaleY = (TOP + plotHeight + 10) / bounds.height
    // pointer position relative to the heatmap (not the canvas)
    const px = (event.clientX - bounds.left) * scaleX - LEFT
    const py = (event.clientY - bounds.top) * scaleY - TOP
    // find the row and col indices of the hovered cell
    const row_idx = indexAt(y, py)
    const col_idx = indexAt(x, px)
    // check if the pointer is actually inside the hovered cell
    if (!(px >= 0 && py >= 0 && px < plotWidth && py < plotHeight && px < x[col_idx] + CELL && py < y[row_idx] + ROW - 1)) {
      return null
    }
    return { row_idx, col_idx, topicIndex: rows[row_idx], responseIndex: columns[col_idx] }
  }

  function openCell(event: MouseEvent) {
    const cell = cellAt(event)
    if (cell === null) return
    hideHover()
    setSelectedCell({ topicIndex: cell.topicIndex, responseIndex: cell.responseIndex })
  }

  function showHover(event: PointerEvent) {
    const tip = tipRef.current
    if (tip === null) return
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
  canvas.addEventListener('pointermove', showHover)
  canvas.addEventListener('pointerleave', hideHover)
  canvas.addEventListener('click', openCell)
  
  return () => {
    resolutionQuery.removeEventListener('change', handleResolutionChange)
    window.removeEventListener('resize', handleResolutionChange)
    canvas.removeEventListener('pointermove', showHover)
    canvas.removeEventListener('pointerleave', hideHover)
    canvas.removeEventListener('click', openCell)
  }

  }, [data, rows, columns, x, y, CELL, plotWidth, plotHeight, showClusters])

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
            <option value="cluster">Hierarchical clustering</option>
            <option value="metric">Topic metric (high to low)</option>
          </select>
        </label>
        <label>
          <span id="response-order-label">Response order</span>
          <select
            aria-labelledby="response-order-label"
            value={data.clustered_response_indices ? responseOrder : 'original'}
            onChange={(event) => setResponseOrder(event.currentTarget.value)}
          >
            <option value="original">Original</option>
            <option value="cluster" disabled={!data.clustered_response_indices}>
              {data.clustered_response_indices ? 'Clustered within group' : 'Clustered within group (unavailable)'}
            </option>
          </select>
        </label>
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
      <div className="heatmap">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Interactive heatmap with topic labels, groups and means"
        />
        <div ref={tipRef} className="tooltip" />
      </div>
      {selectedCell && <CellDetails data={data} cell={selectedCell} onClose={() => setSelectedCell(null)} />}
    </>
  )
}
