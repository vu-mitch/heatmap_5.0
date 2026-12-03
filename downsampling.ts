import * as d3 from 'd3'
import type { Data } from './load_data'

export type Method = 'random' | 'hierarchical' | 'kmedoids' | 'kcenter' | 'herding'
export type DistanceMetric = 'correlation' | 'euclidean'
export type MetricId = 'meanError' | 'coverage' | 'rank' | 'contrast' | 'spread'
export type Metrics = Record<MetricId, number | null>

export const METHODS: { id: Method; label: string; description: string }[] = [
  {
    id: 'random',
    label: 'Random',
    description: 'Uniform sample without replacement. The band shows the 10th to 90th percentile over repeated draws.',
  },
  {
    id: 'hierarchical',
    label: 'Dendrogram medoids',
    description: 'Cuts the within-group complete-linkage tree that orders the heatmap columns into k clusters and keeps each cluster medoid.',
  },
  {
    id: 'kmedoids',
    label: 'k-medoids (PAM)',
    description: 'Chooses k responses that minimize the total distance of every response to its nearest representative.',
  },
  {
    id: 'kcenter',
    label: 'k-center',
    description: 'Starts at the group medoid and repeatedly adds the response farthest from all chosen ones. Favors unusual responses.',
  },
  {
    id: 'herding',
    label: 'Mean matching',
    description: 'Greedily adds the response that brings the sample mean topic profile closest to the full group mean.',
  },
]

export const METRICS: { id: MetricId; label: string; description: string; better: 'higher' | 'lower' | 'one' }[] = [
  {
    id: 'meanError',
    label: 'Topic mean error',
    description: 'Mean absolute difference between full and downsampled mean probability per topic, averaged over groups.',
    better: 'lower',
  },
  {
    id: 'coverage',
    label: 'Topic coverage',
    description: 'Share of topics reaching the threshold somewhere in a group that still reach it in the sample.',
    better: 'higher',
  },
  {
    id: 'rank',
    label: 'Topic rank agreement',
    description: 'Spearman correlation between full and downsampled topic means within each group.',
    better: 'higher',
  },
  {
    id: 'contrast',
    label: 'Group contrast preserved',
    description: 'Pearson correlation of each group\'s deviation from the cross-group mean, full versus downsampled.',
    better: 'higher',
  },
  {
    id: 'spread',
    label: 'Spread retained',
    description: 'Mean pairwise distance among sampled responses divided by that of the full group. 1 keeps the original diversity.',
    better: 'one',
  },
]

export type GroupInfo = {
  group: number
  responses: number[]
  profiles: number[][]
  distances: number[][]
  merges: [number, number][]
  meanDistance: number
}

// counts[i] is how many group responses are closest to responses[i].
export type GroupSample = { group: number; responses: number[]; counts: number[] }

export type SampleOptions = { weighted: boolean; threshold: number }

function pearson(a: number[], b: number[]) {
  const meanA = d3.mean(a) ?? 0
  const meanB = d3.mean(b) ?? 0
  let covariance = 0
  let varianceA = 0
  let varianceB = 0
  for (let i = 0; i < a.length; i++) {
    covariance += (a[i] - meanA) * (b[i] - meanB)
    varianceA += (a[i] - meanA) ** 2
    varianceB += (b[i] - meanB) ** 2
  }
  return varianceA === 0 || varianceB === 0 ? NaN : covariance / Math.sqrt(varianceA * varianceB)
}

function ranks(values: number[]) {
  const order = d3.range(values.length).sort((a, b) => values[a] - values[b])
  const result = new Array<number>(values.length)
  for (let start = 0; start < order.length;) {
    let end = start
    while (end + 1 < order.length && values[order[end + 1]] === values[order[start]]) end++
    for (let i = start; i <= end; i++) result[order[i]] = (start + end) / 2
    start = end + 1
  }
  return result
}

function distance(a: number[], b: number[], metric: DistanceMetric) {
  switch (metric) {
    case 'euclidean':
      return Math.hypot(...a.map((value, i) => value - b[i]))
    case 'correlation': {
      // Matches backend.py: constant profiles count as uncorrelated.
      const value = 1 - pearson(a, b)
      return Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : 1
    }
    default: {
      const unhandled: never = metric
      throw new Error(`Unknown distance metric ${unhandled}`)
    }
  }
}

function completeLinkageMerges(distances: number[][]) {
  const n = distances.length
  const linkage = distances.map((row) => [...row])
  const active = new Array<boolean>(n).fill(true)
  const merges: [number, number][] = []
  for (let step = 0; step < n - 1; step++) {
    let best: [number, number] = [-1, -1]
    let bestDistance = Infinity
    for (let a = 0; a < n; a++) {
      if (!active[a]) continue
      for (let b = a + 1; b < n; b++) {
        if (active[b] && linkage[a][b] < bestDistance) {
          bestDistance = linkage[a][b]
          best = [a, b]
        }
      }
    }
    const [keep, drop] = best
    for (let other = 0; other < n; other++) {
      linkage[keep][other] = linkage[other][keep] = Math.max(linkage[keep][other], linkage[drop][other])
    }
    active[drop] = false
    merges.push(best)
  }
  return merges
}

function clustersAt(merges: [number, number][], n: number, k: number) {
  const parent = d3.range(n)
  const find = (item: number): number => parent[item] === item ? item : (parent[item] = find(parent[item]))
  for (const [keep, drop] of merges.slice(0, n - k)) parent[find(drop)] = find(keep)
  return [...d3.group(d3.range(n), find).values()]
}

function medoid(members: number[], distances: number[][]) {
  return d3.least(members, (candidate) => d3.sum(members, (other) => distances[candidate][other]))!
}

function nearestCounts(selected: number[], distances: number[][]) {
  const counts = new Array<number>(selected.length).fill(0)
  for (let item = 0; item < distances.length; item++) {
    counts[d3.minIndex(selected, (chosen) => distances[item][chosen])]++
  }
  return counts
}

function totalCost(selected: number[], distances: number[][]) {
  return d3.sum(distances, (row) => d3.min(selected, (chosen) => row[chosen])!)
}

function kMedoids(distances: number[][], k: number) {
  const n = distances.length
  const selected = [medoid(d3.range(n), distances)]
  while (selected.length < k) {
    const candidates = d3.range(n).filter((item) => !selected.includes(item))
    selected.push(d3.least(candidates, (candidate) => totalCost([...selected, candidate], distances))!)
  }
  let cost = totalCost(selected, distances)
  for (let iteration = 0; iteration < 100; iteration++) {
    let bestSwap: [number, number] | undefined
    let bestCost = cost
    for (let slot = 0; slot < selected.length; slot++) {
      for (let candidate = 0; candidate < n; candidate++) {
        if (selected.includes(candidate)) continue
        const swapped = selected.map((item, index) => index === slot ? candidate : item)
        const swappedCost = totalCost(swapped, distances)
        if (swappedCost < bestCost - 1e-12) {
          bestCost = swappedCost
          bestSwap = [slot, candidate]
        }
      }
    }
    if (!bestSwap) break
    selected[bestSwap[0]] = bestSwap[1]
    cost = bestCost
  }
  return selected
}

function kCenter(distances: number[][], k: number) {
  const n = distances.length
  const selected = [medoid(d3.range(n), distances)]
  while (selected.length < k) {
    const candidates = d3.range(n).filter((item) => !selected.includes(item))
    selected.push(d3.greatest(candidates, (candidate) => d3.min(selected, (chosen) => distances[candidate][chosen])!)!)
  }
  return selected
}

function meanMatching(profiles: number[][], k: number) {
  const topics = profiles[0].length
  const target = d3.range(topics).map((topic) => d3.mean(profiles, (profile) => profile[topic])!)
  const selected: number[] = []
  const sum = new Array<number>(topics).fill(0)
  while (selected.length < k) {
    const size = selected.length + 1
    const candidates = d3.range(profiles.length).filter((item) => !selected.includes(item))
    const next = d3.least(candidates, (candidate) =>
      d3.sum(target, (value, topic) => (value - (sum[topic] + profiles[candidate][topic]) / size) ** 2))!
    selected.push(next)
    profiles[next].forEach((value, topic) => { sum[topic] += value })
  }
  return selected
}

export function prepareGroups(data: Data, metric: DistanceMetric): GroupInfo[] {
  return d3.groups(d3.range(data.responses.length), (index) => data.responses[index].group)
    .sort(([a], [b]) => a - b)
    .map(([group, responses]) => {
      const profiles = responses.map((response) => data.topics.map((_, topic) => data.values[topic][response]))
      const distances = profiles.map((a) => profiles.map((b) => distance(a, b, metric)))
      const pairs = d3.cross(d3.range(responses.length), d3.range(responses.length)).filter(([a, b]) => a < b)
      return {
        group,
        responses,
        profiles,
        distances,
        merges: completeLinkageMerges(distances),
        meanDistance: d3.mean(pairs, ([a, b]) => distances[a][b]) ?? 0,
      }
    })
}

function sampleGroup(info: GroupInfo, method: Method, k: number, random: () => number) {
  const n = info.responses.length
  const size = Math.min(k, n)
  switch (method) {
    case 'random': {
      const selected = d3.shuffler(random)(d3.range(n)).slice(0, size)
      return { selected, counts: nearestCounts(selected, info.distances) }
    }
    case 'hierarchical': {
      const clusters = clustersAt(info.merges, n, size)
      return { selected: clusters.map((members) => medoid(members, info.distances)), counts: clusters.map((members) => members.length) }
    }
    case 'kmedoids': {
      const selected = kMedoids(info.distances, size)
      return { selected, counts: nearestCounts(selected, info.distances) }
    }
    case 'kcenter': {
      const selected = kCenter(info.distances, size)
      return { selected, counts: nearestCounts(selected, info.distances) }
    }
    case 'herding': {
      const selected = meanMatching(info.profiles, size)
      return { selected, counts: nearestCounts(selected, info.distances) }
    }
    default: {
      const unhandled: never = method
      throw new Error(`Unknown downsampling method ${unhandled}`)
    }
  }
}

// Mean matching and random draws estimate the mean with equal weights by construction.
export function usesClusterWeights(method: Method) {
  return method === 'hierarchical' || method === 'kmedoids' || method === 'kcenter'
}

export function downsample(groups: GroupInfo[], method: Method, k: number, seed: number): GroupSample[] {
  return groups.map((info) => {
    const { selected, counts } = sampleGroup(info, method, k, d3.randomLcg(seed * 7919 + info.group * 104729 + k))
    return { group: info.group, responses: selected.map((local) => info.responses[local]), counts }
  })
}

export function sampleWeights(sample: GroupSample, method: Method, weighted: boolean) {
  return weighted && usesClusterWeights(method) ? sample.counts : sample.counts.map(() => 1)
}

function groupMean(data: Data, responses: number[], weights: number[]) {
  const total = d3.sum(weights)
  return data.topics.map((_, topic) => d3.sum(responses, (response, i) => data.values[topic][response] * weights[i]) / total)
}

export function evaluate(data: Data, groups: GroupInfo[], samples: GroupSample[], method: Method, options: SampleOptions): Metrics {
  const fullMeans = groups.map((info) => groupMean(data, info.responses, info.responses.map(() => 1)))
  const sampleMeans = samples.map((sample) => groupMean(data, sample.responses, sampleWeights(sample, method, options.weighted)))

  const meanError = d3.mean(groups, (_, g) => d3.mean(fullMeans[g], (value, topic) => Math.abs(value - sampleMeans[g][topic])))!

  const coverage = d3.mean(groups, (info, g) => {
    const reaches = (responses: number[], topic: number) => responses.some((response) => data.values[topic][response] >= options.threshold)
    const present = data.topics.map((_, topic) => topic).filter((topic) => reaches(info.responses, topic))
    if (present.length === 0) return 1
    return present.filter((topic) => reaches(samples[g].responses, topic)).length / present.length
  })!

  const rank = d3.mean(groups, (_, g) => {
    const topics = fullMeans[g].map((_, topic) => topic).filter((topic) => fullMeans[g][topic] > 0)
    if (topics.length < 2) return undefined
    const value = pearson(ranks(topics.map((topic) => fullMeans[g][topic])), ranks(topics.map((topic) => sampleMeans[g][topic])))
    return Number.isFinite(value) ? value : 0
  }) ?? null

  const deviations = (means: number[][]) => means.flatMap((row) =>
    row.map((value, topic) => value - d3.mean(means, (other) => other[topic])!))
  const contrastValue = groups.length > 1 ? pearson(deviations(fullMeans), deviations(sampleMeans)) : NaN
  const contrast = Number.isFinite(contrastValue) ? contrastValue : null

  const spread = d3.mean(groups, (info, g) => {
    const local = samples[g].responses.map((response) => info.responses.indexOf(response))
    if (local.length < 2 || info.meanDistance === 0) return undefined
    const pairs = d3.cross(local, local).filter(([a, b]) => a < b)
    return d3.mean(pairs, ([a, b]) => info.distances[a][b])! / info.meanDistance
  }) ?? null

  return { meanError, coverage, rank, contrast, spread }
}

export function maxSampleSize(groups: GroupInfo[]) {
  return d3.min(groups, (info) => info.responses.length) ?? 1
}

// draws[method][k - 1][run] holds one downsampled version of every group.
export type Draws = Record<Method, GroupSample[][][]>

export function drawSamples(groups: GroupInfo[], runs: number, seed: number): Draws {
  const ks = d3.range(1, maxSampleSize(groups) + 1)
  const draws = {} as Draws
  for (const { id: method } of METHODS) {
    const count = method === 'random' ? runs : 1
    draws[method] = ks.map((k) => d3.range(count).map((run) => downsample(groups, method, k, seed + run)))
  }
  return draws
}

export type CurvePoint = { k: number; mean: number | null; low: number | null; high: number | null }
export type Curves = Record<Method, Record<MetricId, CurvePoint[]>>

export function computeCurves(data: Data, groups: GroupInfo[], draws: Draws, options: SampleOptions): Curves {
  const curves = {} as Curves
  for (const { id: method } of METHODS) {
    const results = draws[method].map((runs) => runs.map((samples) => evaluate(data, groups, samples, method, options)))
    curves[method] = {} as Record<MetricId, CurvePoint[]>
    for (const { id: metric } of METRICS) {
      curves[method][metric] = results.map((runs, i) => {
        const values = runs.map((result) => result[metric]).filter((value): value is number => value !== null)
        const k = i + 1
        if (values.length === 0) return { k, mean: null, low: null, high: null }
        return {
          k,
          mean: d3.mean(values)!,
          low: values.length > 1 ? d3.quantile(values, 0.1)! : null,
          high: values.length > 1 ? d3.quantile(values, 0.9)! : null,
        }
      })
    }
  }
  return curves
}

export function fullGroupMeans(data: Data, groups: GroupInfo[]) {
  return groups.map((info) => groupMean(data, info.responses, info.responses.map(() => 1)))
}

export function sampleGroupMeans(data: Data, samples: GroupSample[], method: Method, weighted: boolean) {
  return samples.map((sample) => groupMean(data, sample.responses, sampleWeights(sample, method, weighted)))
}
