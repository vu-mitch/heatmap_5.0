import { useState } from 'react'
import { mean, schemeTableau10 } from 'd3'
import { prob_format, type Data } from './load_data'

export function pearson(a: number[], b: number[]) {
  if (a.every((value) => value === a[0]) || b.every((value) => value === b[0])) return null
  const meanA = mean(a)!
  const meanB = mean(b)!
  let covariance = 0
  let varianceA = 0
  let varianceB = 0
  a.forEach((value, i) => {
    const x = value - meanA
    const y = b[i] - meanB
    covariance += x * y
    varianceA += x * x
    varianceB += y * y
  })
  return varianceA && varianceB ? Math.max(-1, Math.min(1, covariance / Math.sqrt(varianceA * varianceB))) : null
}

export function ResponseSimilarity({ data, responseIndex, onCompare }: {
  data: Data; responseIndex: number; onCompare: (indices: number[]) => void
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  const { group } = data.responses[responseIndex]
  const profile = data.values.map((row) => row[responseIndex])
  const groupIndices = data.responses.flatMap((response, index) => response.group === group ? [index] : [])
  const groupProfile = data.values.map((row) => mean(groupIndices, (index) => row[index])!)
  const typicality = pearson(profile, groupProfile)
  const similar = data.responses.flatMap((response, index) => {
    if (index === responseIndex) return []
    const score = pearson(profile, data.values.map((row) => row[index]))
    return score === null ? [] : [{ response, index, score }]
  }).sort((a, b) => b.score - a.score).slice(0, 6)

  return (
    <section className="response-similarity">
      <h3>Which responses are most similar?</h3>
      <p>Similarity to the mean profile of {data.key_groups[group]} <strong>{typicality === null ? 'n/a' : `r = ${prob_format(typicality)}`}</strong></p>
      <p>Pearson correlation across topic probabilities, on a scale from −1 to +1.</p>
      {similar.length ? (
        <ul>
          {similar.map(({ response, index, score }) => (
            <li key={response.id}>
              <button type="button" aria-pressed={selected.has(index)} onClick={() => {
                setSelected((current) => {
                  const next = new Set(current)
                  if (!next.delete(index)) next.add(index)
                  return next
                })
              }}>
                <span>{response.id} · {data.key_groups[response.group]}</span>
                <span className="response-similarity-track" aria-hidden="true">
                  <span style={{
                    left: `${50 + Math.min(0, score) * 50}%`,
                    width: `${Math.abs(score) * 50}%`,
                    backgroundColor: schemeTableau10[response.group % schemeTableau10.length],
                  }} />
                </span>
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
