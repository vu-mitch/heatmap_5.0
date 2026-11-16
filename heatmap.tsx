// Stufe 1: jede Wahrscheinlichkeit ist ein Rechteck.
import { useEffect, useRef } from 'react'
import { drawCanvas } from './canvas'
import { color, type Data } from './load_data'

const CELL = 8
const ROW = 16

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const topics = data.values.length
  const responses = data.values[0].length
  // console.log('Heatmap', {data, topics, responses })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    drawCanvas(canvas, responses * CELL, topics * ROW, (context) => {
      for (let topic = 0; topic < topics; topic++) {
        for (let response = 0; response < responses; response++) {
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(response * CELL, topic * ROW, CELL, ROW - 1)
        }
      }
    })
  }, [data, topics, responses])

  return <canvas ref={canvasRef} role="img" aria-label="Heatmap of topic probabilities" />
}
