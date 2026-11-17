import * as d3 from 'd3'

export type Topic = { id: number; label: string; parent: number }
export type Data = {
  topics: Topic[]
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
export const parentColor = (parent: number) => d3.schemeDark2[parent % 8]
