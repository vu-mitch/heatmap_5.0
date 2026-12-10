import { mean, schemeTableau10 } from 'd3'
import { useMemo, useState } from 'react'
import { prob_format, type Data } from '../lib/load_data.ts'

const MAX_SIMILAR_RESPONSES = 6

export function pearson(first: number[], second: number[]) {
  if (first.every((value) => value === first[0]) || second.every((value) => value === second[0])) return null

  const firstMean = mean(first)!
  const secondMean = mean(second)!
  let covariance = 0
  let firstVariance = 0
  let secondVariance = 0
  first.forEach((value, index) => {
    const firstDeviation = value - firstMean
    const secondDeviation = second[index] - secondMean
    covariance += firstDeviation * secondDeviation
    firstVariance += firstDeviation * firstDeviation
    secondVariance += secondDeviation * secondDeviation
  })

  if (!firstVariance || !secondVariance) return null
  const correlation = covariance / Math.sqrt(firstVariance * secondVariance)
  return Math.max(-1, Math.min(1, correlation))
}

function summarizeSimilarity(data: Data, responseIndex: number) {
  const { group } = data.responses[responseIndex]
  const probabilityProfile = (index: number) => data.values.map((row) => row[index])
  const profile = probabilityProfile(responseIndex)
  const groupIndices = data.responses.flatMap((response, index) => response.group === group ? [index] : [])
  const groupProfile = data.values.map((row) => mean(groupIndices, (index) => row[index])!)

  const similarResponses = data.responses.flatMap((response, index) => {
    if (index === responseIndex) return []
    const score = pearson(profile, probabilityProfile(index))
    return score === null ? [] : [{ response, index, score }]
  }).sort((first, second) => second.score - first.score)

  return {
    groupLabel: data.key_groups[group],
    typicality: pearson(profile, groupProfile),
    similarResponses: similarResponses.slice(0, MAX_SIMILAR_RESPONSES),
  }
}

function SimilarityBar({ score, group }: { score: number; group: number }) {
  const midpoint = 50
  return (
    <span className="response-similarity-track" aria-hidden="true">
      <span style={{
        left: `${midpoint + Math.min(0, score) * midpoint}%`,
        width: `${Math.abs(score) * midpoint}%`,
        backgroundColor: schemeTableau10[group % schemeTableau10.length],
      }} />
    </span>
  )
}

export function ResponseSimilarity({ data, responseIndex, onCompare }: {
  data: Data; responseIndex: number; onCompare: (indices: number[]) => void
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  const { groupLabel, typicality, similarResponses } = useMemo(
    () => summarizeSimilarity(data, responseIndex),
    [data, responseIndex],
  )

  const toggleResponse = (index: number) => {
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(index)) next.add(index)
      return next
    })
  }

  return (
    <section className="response-similarity">
      <h3>Which responses are most similar?</h3>
      <p>Similarity to the mean profile of {groupLabel} <strong>{typicality === null ? 'n/a' : `r = ${prob_format(typicality)}`}</strong></p>
      <p>Pearson correlation across topic probabilities, on a scale from −1 to +1.</p>
      {similarResponses.length ? (
        <ul>
          {similarResponses.map(({ response, index, score }) => (
            <li key={response.id}>
              <button type="button" aria-pressed={selected.has(index)} onClick={() => toggleResponse(index)}>
                <span>{response.id} · {data.key_groups[response.group]}</span>
                <SimilarityBar score={score} group={response.group} />
                <strong>r = {prob_format(score)}</strong>
              </button>
            </li>
          ))}
        </ul>
      ) : <p>No responses have a defined correlation with this response.</p>}
      <button type="button" className="cell-dialog-primary response-similarity-compare"
        disabled={selected.size === 0} onClick={() => onCompare([responseIndex, ...selected])}>
        Compare responses
      </button>
    </section>
  )
}
