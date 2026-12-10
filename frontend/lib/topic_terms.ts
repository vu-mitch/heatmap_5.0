import type { Data } from './load_data.ts'

export const wordPattern = /([\p{L}\p{M}\p{N}_]+)/gu
const containsLetter = /\p{L}/u
const MIN_TERM_LENGTH = 2
const MAX_TERMS_PER_TOPIC = 10

const stopWords = new Set((
  'about after again all also am an and any are as at be because been before being between both but by ' +
  'can could did do does doing down during each for from further had has have having he her here him his ' +
  'how i if in into is it its just like may me might more most much my no nor not now of off on once only ' +
  'or other our out over own same she should so some such than that the their them then there these they ' +
  'this those through to too under until up use used using very was we were what when where which while ' +
  'who why will with would you your'
).split(' '))

type TopicTerm = { word: string; score: number }

function countTerms(sentences: NonNullable<Data['sentences']>[number]) {
  const termCounts = new Map<string, number>()

  for (const sentence of sentences) {
    if (!sentence) continue
    for (const [word] of sentence.toLowerCase().matchAll(wordPattern)) {
      if (word.length < MIN_TERM_LENGTH || !containsLetter.test(word) || stopWords.has(word)) continue
      termCounts.set(word, (termCounts.get(word) ?? 0) + 1)
    }
  }

  return termCounts
}

export function rankTopicTerms(data: Data): Map<number, TopicTerm[]> {
  // Each topic row is one document. Only rows with eligible terms enter the IDF calculation.
  const documents = data.topics.map(({ id }, index) => ({
    id,
    termCounts: countTerms(data.sentences?.[index] ?? []),
  }))
  const documentsPerTerm = new Map<string, number>()
  let documentCount = 0

  for (const { termCounts } of documents) {
    if (!termCounts.size) continue
    documentCount++
    for (const word of termCounts.keys()) {
      documentsPerTerm.set(word, (documentsPerTerm.get(word) ?? 0) + 1)
    }
  }

  return new Map(documents.map(({ id, termCounts }) => {
    const ranked = Array.from(termCounts, ([word, count]) => {
      const documentFrequency = documentsPerTerm.get(word)!
      const inverseDocumentFrequency = Math.log((1 + documentCount) / (1 + documentFrequency)) + 1
      return { word, score: count * inverseDocumentFrequency }
    })
    ranked.sort((first, second) => second.score - first.score || first.word.localeCompare(second.word))
    return [id, ranked.slice(0, MAX_TERMS_PER_TOPIC)]
  }))
}
