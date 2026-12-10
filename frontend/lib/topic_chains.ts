import type { Data } from './load_data.ts'

type TopicRun = { topic: number; firstSentence: number; lastSentence: number }
export type ResponseSequence = { responseIndex: number; runs: TopicRun[] }
export type TopicChain = { topics: number[]; startsByResponse: Map<number, number[]> }

export function collectTopicRuns(
  predictions: Data['responses'][number]['predictions'],
  topicIds?: ReadonlySet<number>,
): TopicRun[] {
  const runs: TopicRun[] = []
  predictions?.forEach(({ topic, filtered }, sentenceIndex) => {
    if (topic === -1 || (topicIds && (filtered || !topicIds.has(topic)))) return
    const previous = runs.at(-1)
    if (previous?.topic === topic) previous.lastSentence = sentenceIndex
    else runs.push({ topic, firstSentence: sentenceIndex, lastSentence: sentenceIndex })
  })
  return runs
}

export function findSharedChains(sequences: ResponseSequence[]) {
  const chains = new Map<string, TopicChain>()

  for (const { responseIndex, runs } of sequences) {
    for (let start = 0; start < runs.length - 1; start++) {
      let key = String(runs[start].topic)
      for (let end = start + 1; end < runs.length; end++) {
        key += `:${runs[end].topic}`
        let chain = chains.get(key)
        if (!chain) {
          chain = {
            topics: runs.slice(start, end + 1).map(({ topic }) => topic),
            startsByResponse: new Map(),
          }
          chains.set(key, chain)
        }
        const starts = chain.startsByResponse.get(responseIndex)
        if (starts) starts.push(start)
        else chain.startsByResponse.set(responseIndex, [start])
      }
    }
  }

  return [...chains]
    .filter(([, chain]) => chain.startsByResponse.size >= 2)
    .sort(([firstKey, first], [secondKey, second]) =>
      second.startsByResponse.size - first.startsByResponse.size ||
      second.topics.length - first.topics.length ||
      firstKey.localeCompare(secondKey))
}
