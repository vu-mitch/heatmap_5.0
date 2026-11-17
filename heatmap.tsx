// Topic labels and parent colors beside each row of probabilities.
import * as d3 from 'd3'
import { useEffect, useMemo, useRef } from 'react'
import { drawCanvas } from './canvas'
import { color, parentColor, groupColor, type Data } from './load_data'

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

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const topics = data.values.length
  const responses = data.values[0].length
  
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
    if (!canvas) return

    // column blocks for group titles
    const items = columns.map((response, j) => {
      return {
        j: j,
        group: data.responses[response].group,
      }
    })

    const groups = d3.groups(items, item => item.group)

    // [
    // [0, [{ j: 0, group: 0 }, /* ... */ { j: 29, group: 0 }]],
    // [1, [{ j: 30, group: 1 }, /* ... */ { j: 59, group: 1 }]],
    // ] 

    drawCanvas(canvas, LEFT + plotWidth + RIGHT, TOP + plotHeight + 10, (context) => {
      context.font = '11px system-ui, sans-serif'
      context.textAlign = 'right'
      context.textBaseline = 'middle'
      context.fillStyle = '#212529' //

      rows.forEach((topic, i) => {
        const rowY = TOP + y[i]
        context.fillStyle = '#212529'
        context.fillText(data.topics[topic].label, LEFT - 12, rowY + ROW / 2)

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

    })
  }, [data, rows, columns, x, y, CELL, plotWidth])

  return <canvas ref={canvasRef} role="img" aria-label="Heatmap of topic probabilities" />
}
