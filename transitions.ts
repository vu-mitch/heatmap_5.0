import * as d3 from 'd3'
import type { Data } from './load_data'
import { parentTopicIndex } from './parent_topics'

// Pseudo topics for the opening and closing of a response; -1 is already "unassigned".
export const START = -2
export const END = -3

export type Normalization = 'responses' | 'transitions' | 'conditional'
export type StateOrder = 'cluster' | 'parent' | 'id'

export type Transition = { from: number; to: number; fromSentence: number | null; toSentence: number | null }

export type TransitionCell = { count: number; sentences: Map<number, Set<number>> }

export type TransitionStats = {
  responses: number
  transitions: number
  outgoing: Map<number, number>
  cells: Map<string, TransitionCell>
}

export const transitionKey = (from: number, to: number) => `${from}:${to}`

export function parseTransitionKey(key: string): [number, number] {
  const [from, to] = key.split(':').map(Number)
  return [from, to]
}

// Consecutive sentences with the same topic form one run, so a topic never transitions to itself.
export function responseTransitions(data: Data, index: number, boundaries: boolean): Transition[] {
  const runs: { topic: number; first: number; last: number }[] = []
  data.responses[index].predictions?.forEach(({ topic, filtered }, sentence) => {
    if (topic === -1 || filtered) return
    const previous = runs.at(-1)
    if (previous?.topic === topic) previous.last = sentence
    else runs.push({ topic, first: sentence, last: sentence })
  })
  const transitions = d3.pairs(runs, (a, b) => ({ from: a.topic, to: b.topic, fromSentence: a.last, toSentence: b.first }))
  if (!boundaries || runs.length === 0) return transitions
  const first = runs[0]
  const last = runs[runs.length - 1]
  return [
    { from: START, to: first.topic, fromSentence: null, toSentence: first.first },
    ...transitions,
    { from: last.topic, to: END, fromSentence: last.last, toSentence: null },
  ]
}

export function transitionStats(data: Data, responses: number[], boundaries: boolean): TransitionStats {
  const stats: TransitionStats = { responses: responses.length, transitions: 0, outgoing: new Map(), cells: new Map() }
  for (const response of responses) {
    for (const { from, to, fromSentence, toSentence } of responseTransitions(data, response, boundaries)) {
      const key = transitionKey(from, to)
      const cell = stats.cells.get(key) ?? { count: 0, sentences: new Map() }
      cell.count++
      const sentences = cell.sentences.get(response) ?? new Set<number>()
      if (fromSentence !== null) sentences.add(fromSentence)
      if (toSentence !== null) sentences.add(toSentence)
      cell.sentences.set(response, sentences)
      stats.cells.set(key, cell)
      stats.outgoing.set(from, (stats.outgoing.get(from) ?? 0) + 1)
      stats.transitions++
    }
  }
  return stats
}

export function supportOf(stats: TransitionStats | undefined, key: string) {
  return stats?.cells.get(key)?.sentences.size ?? 0
}

export function transitionValue(stats: TransitionStats, key: string, normalization: Normalization) {
  const cell = stats.cells.get(key)
  if (!cell) return 0
  switch (normalization) {
    case 'responses':
      return stats.responses ? cell.sentences.size / stats.responses : 0
    case 'transitions':
      return stats.transitions ? cell.count / stats.transitions : 0
    case 'conditional': {
      const outgoing = stats.outgoing.get(parseTransitionKey(key)[0]) ?? 0
      return outgoing ? cell.count / outgoing : 0
    }
    default: {
      const unhandled: never = normalization
      throw new Error(`Unknown normalization ${unhandled}`)
    }
  }
}

const logFactorials = [0]
function logFactorial(n: number) {
  for (let i = logFactorials.length; i <= n; i++) logFactorials[i] = logFactorials[i - 1] + Math.log(i)
  return logFactorials[n]
}

const logChoose = (n: number, k: number) => logFactorial(n) - logFactorial(k) - logFactorial(n - k)

// Two-sided Fisher's exact test on [[a, nA - a], [b, nB - b]].
export function fisherExact(a: number, nA: number, b: number, nB: number) {
  const k = a + b
  const total = logChoose(nA + nB, k)
  const probability = (x: number) => Math.exp(logChoose(nA, x) + logChoose(nB, k - x) - total)
  const observed = probability(a)
  let p = 0
  for (let x = Math.max(0, k - nB); x <= Math.min(k, nA); x++) {
    const value = probability(x)
    if (value <= observed * (1 + 1e-7)) p += value
  }
  return Math.min(1, p)
}

export function benjaminiHochberg(pValues: number[]) {
  const order = d3.range(pValues.length).sort((a, b) => pValues[b] - pValues[a])
  const adjusted = new Array<number>(pValues.length)
  let running = 1
  order.forEach((index, rank) => {
    running = Math.min(running, pValues[index] * pValues.length / (pValues.length - rank))
    adjusted[index] = running
  })
  return adjusted
}

export function matrixStates(data: Data, stats: TransitionStats[], order: StateOrder) {
  const present = new Set(stats.flatMap(({ cells }) => [...cells.keys()].flatMap(parseTransitionKey)))
  const topicIndices = data.topics.map((_, index) => index)
  const ordered = order === 'cluster' ? data.clustered_topic_indices
    : order === 'parent' ? d3.sort(topicIndices, (index) => parentTopicIndex(data.topics[index].id), (index) => index)
    : topicIndices
  const topics = ordered.map((index) => data.topics[index].id).filter((id) => present.has(id))
  return {
    rows: [...(present.has(START) ? [START] : []), ...topics],
    columns: [...topics, ...(present.has(END) ? [END] : [])],
  }
}
