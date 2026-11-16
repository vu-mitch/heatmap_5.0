import * as d3 from 'd3'

export type Data = {
  values: number[][]
}

export function loadData(): Promise<Data> {
  return fetch('/api/data').then((response) => {
    if (!response.ok) {
      throw new Error(`Failed to load data: ${response.status}`)
    }
    return response.json()
  })
}

export const color = d3.scaleSequential(d3.interpolateBlues).domain([0, 1])
