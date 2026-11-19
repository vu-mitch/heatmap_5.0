import * as d3 from 'd3'

export type Topic = { id: number; label: string; parent: number }
export type Response = { id: string; group: number ; response: string}
export type Data = {
  topics: Topic[]
  responses: Response[]
  key_groups: string[]
  values: number[][]
  sentences?: (string | null)[][]
  clustered_topic_indices: number[]
  clustered_response_indices?: number[]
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

export const prob_format = d3.format('.2f')
