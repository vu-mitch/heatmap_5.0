import type { Data } from './load_data'

export const wordPattern = /([\p{L}\p{M}\p{N}_]+)/gu

const stopWords = new Set((
  'about after again all also am an and any are as at be because been before being between both but by ' +
  'can could did do does doing down during each for from further had has have having he her here him his ' +
  'how i if in into is it its just like may me might more most much my no nor not now of off on once only ' +
  'or other our out over own same she should so some such than that the their them then there these they ' +
  'this those through to too under until up use used using very was we were what when where which while ' +
  'who why will with would you your'
).split(' '))

type TopicTerm = { word: string; score: number }

export function rankTopicTerms(data: Data): Map<number, TopicTerm[]> {
  const documentFrequency = new Map<string, number>()
  // Treat all matching sentences in a topic row as one TF-IDF document.
  const documents = data.topics.map((topic, index) => {
    const frequencies = new Map<string, number>()
    for (const sentence of data.sentences?.[index] ?? []) {
      if (!sentence) continue
      for (const [word] of sentence.toLowerCase().matchAll(wordPattern)) {
        if (word.length < 2 || !/\p{L}/u.test(word) || stopWords.has(word)) continue
        frequencies.set(word, (frequencies.get(word) ?? 0) + 1)
      }
    }
    for (const word of frequencies.keys()) {
      documentFrequency.set(word, (documentFrequency.get(word) ?? 0) + 1)
    }
    return { id: topic.id, frequencies }
  })
  const documentCount = documents.filter(({ frequencies }) => frequencies.size > 0).length

  return new Map(documents.map(({ id, frequencies }) => {
    const ranked = [...frequencies].map(([word, count]) => ({
      word,
      score: count * (Math.log((1 + documentCount) / (1 + documentFrequency.get(word)!)) + 1),
    }))
    ranked.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word))
    return [id, ranked.slice(0, 10)]
  }))
}
