import * as d3 from 'd3'

export type Topic = { id: number; label: string }
export type SentencePrediction = { start: number; end: number; topic: number; probability: number; filtered?: boolean }
export type Response = { id: string; group: number; response: string; predictions?: SentencePrediction[] }
export type Data = {
  topics: Topic[]
  responses: Response[]
  key_groups: string[]
  values: number[][]
  sentences?: (string | null)[][]
  clustered_topic_indices: number[]
  topic_cluster_ids: number[]
  clustered_response_indices?: number[]
}

export function loadData(): Promise<Data> {
  const url = import.meta.env.MODE === 'pages'
    ? `${import.meta.env.BASE_URL}demo-data.json`
    : '/api/data'

  return fetch(url).then((response) => {
    if (!response.ok) {
      throw new Error(`Failed to load data: ${response.status}`)
    }
    return response.json() as Promise<Data>
  }).then((data) => {
    // Older API sessions can still serve four-digit response IDs.
    for (const response of data.responses) {
      response.id = response.id.replace(/^r0(\d{3})$/, 'r$1')
    }
    return data
  })
}

export const color = d3.scaleSequential(d3.interpolateBlues).domain([0, 1])

export const prob_format = d3.format('.2f')
