// Topic labels and parent colors beside each row of probabilities.
import * as d3 from 'd3'
import { useEffect, useMemo, useRef } from 'react'
import { drawCanvas } from './canvas'
import { color, prob_format, parentColor, groupColor, type Data } from './load_data'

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

const indexAt = (positions: number[], position: number) =>
  Math.max(0, d3.bisectRight(positions, position) - 1)

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  
  const CELL = 8
  const rows = data.topics.map((_, topic_idx) => topic_idx)
  const columns = data.responses.map((_, response_idx) => response_idx)
  
  const x = offsets(columns, CELL, (response) => data.responses[response].group)
    // Parent blocks stay closed. The full app passes the parent id here only in cluster order.
  const y = rows.map((_, index) => index * ROW) // no extra gaps
  const plotWidth = x[x.length - 1] + CELL 
  const plotHeight = y[y.length - 1] + ROW 

  useEffect(() => {
    const canvas = canvasRef.current
    const tip = tipRef.current
    if (canvas === null || tip === null) return

    // column blocks for group titles
    // [0, [{ j: 0, group: 0 }, /* ... */ { j: 29, group: 0 }]],
    const items = columns.map((response, j) => {
      return {
        j: j,
        group: data.responses[response].group,
      }
    })
    const groups = d3.groups(items, item => item.group)

    // allow drawing with an optional hovered cell
    function draw(active?: { i: number; j: number }) {
      const canvas_target = canvasRef.current
      if (canvas_target === null) return

    drawCanvas(canvas_target, LEFT + plotWidth + RIGHT, TOP + plotHeight + 10, (context) => {
      context.font = '11px system-ui, sans-serif'
      context.textAlign = 'right'
      context.textBaseline = 'middle'
      context.fillStyle = '#212529' //

      rows.forEach((topic, i) => {
        const rowY = TOP + y[i]
        context.fillStyle = '#212529'
        context.fillText(data.topics[topic].label, LEFT - 12, rowY + ROW / 2)
        
        // rectangles for clustering parent colors
        // context.fillStyle = parentColor(data.topics[topic].parent)
        // context.fillRect(LEFT - 8, rowY, 4, ROW - 1)

        columns.forEach((response, j) => {
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(LEFT + x[j], rowY, CELL, ROW - 1)
        })
      })
    
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.font = '600 11px system-ui, sans-serif'

      groups.forEach(([group, members]) => {
        const center = (x[members[0].j] + x[members[members.length - 1].j] + CELL) / 2
        
        context.fillStyle = groupColor(group)
        context.fillText(data.groups[group], LEFT + center, TOP - 8)
      })
      
      if (active) {
        const cellX = LEFT + x[active.j]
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

  draw()
  tip.style.display = 'none'

  function hideHover() {
    draw()
    const tip = tipRef.current
    if (tip !== null) tip.style.display = 'none'
  }

  function showHover(event: PointerEvent) {
    const target = canvasRef.current
    const tip = tipRef.current
    if (target === null || tip === null) return

    const bounds = target.getBoundingClientRect()
    const scaleX = (LEFT + plotWidth + RIGHT) / bounds.width
    const scaleY = (TOP + plotHeight + 10) / bounds.height
    const px = (event.clientX - bounds.left) * scaleX - LEFT
    const py = (event.clientY - bounds.top) * scaleY - TOP
    const i = indexAt(y, py)
    const j = indexAt(x, px)
    // The pointer can sit in a gap between groups, which belongs to no cell.
    if (!(px >= 0 && py >= 0 && px < x[j] + CELL && py < y[i] + ROW)) {
      hideHover()
      return
    }

    const topic = data.topics[rows[i]]
    const response = data.responses[columns[j]]
    draw({ i, j })

    const flip = x[j] > plotWidth / 2
    tip.style.display = 'block'
    tip.style.left = `${LEFT + x[j] + (flip ? -10 : CELL + 10)}px`
    tip.style.top = `${TOP + y[i] + ROW + 6}px`
    tip.style.transform = flip ? 'translateX(-100%)' : 'none'
    tip.replaceChildren(
      ...[
        `${topic.id} · ${topic.label}`,
        `${response.id} · ${data.groups[response.group]}`,
        `p = ${prob_format(data.values[rows[i]][columns[j]])}`,
      ].map((line) => {
        const element = document.createElement('div')
        element.textContent = line
        return element
      }),
    )
  }

  canvas.addEventListener('pointermove', showHover)
  canvas.addEventListener('pointerleave', hideHover)
  
  return () => {
    canvas.removeEventListener('pointermove', showHover)
    canvas.removeEventListener('pointerleave', hideHover)
  }

  }, [data, rows, columns, x, y, CELL, plotWidth])

  return (
    <div className="heatmap">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Interactive heatmap with topic labels, groups and means"
      />
      <div ref={tipRef} className="tooltip" />
    </div>
  )
}