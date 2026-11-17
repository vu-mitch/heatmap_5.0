// Topic labels and parent colors beside each row of probabilities.
import { useEffect, useRef } from 'react'
import { drawCanvas } from './canvas'
import { color, parentColor, type Data } from './load_data'

const LEFT = 255
const TOP = 8
const CELL = 8
const ROW = 16

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const topics = data.values.length
  const responses = data.values[0].length

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    drawCanvas(canvas, LEFT + responses * CELL, TOP + topics * ROW, (context) => {
      context.font = '11px system-ui, sans-serif'
      context.textAlign = 'right'
      context.textBaseline = 'middle'
      // context.fillStyle = '#212529' //

      for (let topic = 0; topic < topics; topic++) {
        const y = topic * ROW + TOP // 8, 24, 40, 56, ...
        context.fillStyle = '#212529'
        context.fillText(data.topics[topic].label, LEFT - 12, y + ROW / 2) // 16, 32, 48, 64, ...
        
        //context.fillStyle = parentColor(data.topics[topic].parent)
        //context.fillRect(LEFT - 8, y, 4, ROW - 1)
        
        // heatmap cells
        for (let response = 0; response < responses; response++) {
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(LEFT + response * CELL, y, CELL, ROW - 1)
        }
      }
    })
  }, [data, topics, responses])

  return <canvas ref={canvasRef} role="img" aria-label="Heatmap of topic probabilities" />
}
