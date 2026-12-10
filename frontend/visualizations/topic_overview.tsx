import { group, intersection, scaleBand, scaleLinear, schemeDark2, schemeTableau10, sort } from 'd3'
import { useMemo } from 'react'
import topicDefinitions from '../../data/topic_definitions.json'
import { prob_format, type Data } from '../lib/load_data.ts'
import { PARENT_TOPICS, parentTopicIndex } from '../components/parent_topics.tsx'
import { pearson } from './response_similarity.tsx'

const APPEARANCE_THRESHOLD = 0.5
const TOPICS_PER_DIRECTION = 5
const APPEARANCE_WIDTH = 1000
const APPEARANCE_BASELINE = 92

// Render chart showing where the topic appears across responses and prompt groups, with bars for probabilities above threshold
function TopicAppearance({ data, topicIndex, onOpenResponse }: {
  data: Data
  topicIndex: number
  onOpenResponse: (responseIndex: number) => void
}) {
  const responses = data.responses.map((response, index) => ({
    ...response,
    index,
    probability: data.values[topicIndex][index],
  }))
  const responsesByGroup = group(responses, (response) => response.group)
  const groups = data.key_groups.map((label, index) => ({ label, index }))
  const groupX = scaleBand<number>(groups.map(({ index }) => index), [0, APPEARANCE_WIDTH]).paddingInner(0.06)
  const probabilityY = scaleLinear([0, 1], [APPEARANCE_BASELINE, 4]).clamp(true)
  const appearanceCount = responses.filter(({ probability }) => probability >= APPEARANCE_THRESHOLD).length
  const hasBars = responses.some(({ probability }) => Number.isFinite(probability) && probability > 0)

  return (
    <section className="topic-overview-chart" aria-labelledby="topic-appearance-title">
      <h3 id="topic-appearance-title">Where does the topic appear?</h3>
      <p>p ≥ {APPEARANCE_THRESHOLD} in {appearanceCount} of {responses.length} responses.{' '}
        {hasBars ? 'Click a bar to open that response.' : 'No responses have a positive probability in this view.'}
      </p>
      <div className="topic-appearance-scroll">
        <svg viewBox={`0 0 ${APPEARANCE_WIDTH} 118`} aria-label="Topic probability by response and prompt group">
          <line className="topic-appearance-baseline" x1={0} x2={APPEARANCE_WIDTH}
            y1={APPEARANCE_BASELINE} y2={APPEARANCE_BASELINE} />
          {groups.map(({ label, index }) => {
            const items = responsesByGroup.get(index) ?? []
            const responseX = scaleBand<number>(items.map((item) => item.index), [0, groupX.bandwidth()]).paddingInner(0.2)
            const fill = schemeTableau10[index % schemeTableau10.length]

            return (
              <g key={index} transform={`translate(${groupX(index) ?? 0}, 0)`}>
                <text x={groupX.bandwidth() / 2} y={APPEARANCE_BASELINE + 19} textAnchor="middle">{label}</text>
                {items.map(({ id, index: responseIndex, probability }) => {
                  if (!Number.isFinite(probability) || probability <= 0) return null
                  const y = Math.min(probabilityY(probability), APPEARANCE_BASELINE - 1)
                  const caption = `${id} · ${label} · p = ${prob_format(probability)}`

                  return (
                    <rect key={responseIndex} className="topic-appearance-bar" role="button" tabIndex={0}
                      x={responseX(responseIndex)} y={y} width={responseX.bandwidth()}
                      height={APPEARANCE_BASELINE - y} fill={fill} aria-label={caption}
                      onClick={() => onOpenResponse(responseIndex)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        onOpenResponse(responseIndex)
                      }}>
                      <title>{caption}</title>
                    </rect>
                  )
                })}
              </g>
            )
          })}
        </svg>
      </div>
    </section>
  )
}

type TopicCorrelation = { label: string; index: number; score: number | null }

type ClusterComparison = {
  id: number
  members: TopicCorrelation[]
  topPositiveIndices: ReadonlySet<number>
}

// Compare given topic to all other topics, returning top positive and negative correlations and cluster information
function compareTopics(data: Data, topicIndex: number) {
  const profile = data.values[topicIndex]
  const peers = data.topics.flatMap(({ label }, index) => index === topicIndex
    ? []
    : [{ label, index, score: pearson(profile, data.values[index]) }])
  const ranked: TopicCorrelation[] = sort(peers, ({ score }) => score === null ? Infinity : -score)
  const positive = ranked.filter(({ score }) => score !== null && score > 0).slice(0, TOPICS_PER_DIRECTION)
  const negative = ranked.filter(({ score }) => score !== null && score < 0).slice(-TOPICS_PER_DIRECTION).reverse()
  const clusterId = data.topic_cluster_ids?.[topicIndex]
  if (clusterId === undefined) return { positive, negative, cluster: null }

  const peersByCluster = group(ranked, ({ index }) => data.topic_cluster_ids[index])
  const members = peersByCluster.get(clusterId) ?? []
  const cluster: ClusterComparison = {
    id: clusterId,
    members,
    topPositiveIndices: intersection(members.map(({ index }) => index), positive.map(({ index }) => index)),
  }
  return { positive, negative, cluster }
}

const CORRELATION_TRACK_WIDTH = 100
const CORRELATION_TRACK_HEIGHT = 16
const correlationX = scaleLinear([-1, 1], [0, CORRELATION_TRACK_WIDTH])
const correlationCenter = correlationX(0)

// Render a bar showing the correlation score for a topic, with color indicating positive or negative correlation
function CorrelationBar({ topic, onOpenTopic, topPositive = false }: {
  topic: TopicCorrelation
  onOpenTopic: (index: number) => void
  topPositive?: boolean
}) {
  const { label, index, score } = topic
  const end = correlationX(score ?? 0)
  const scoreLabel = score === null ? 'n/a' : prob_format(score)

  return (
    <button type="button" onClick={() => onOpenTopic(index)}
      aria-label={`${label}, Pearson r ${scoreLabel}${topPositive ? ', shown in top positive correlations' : ''}`}>
      <span className="topic-correlation-label">
        {label}{topPositive && <span className="topic-cluster-overlap">Top positive</span>}
      </span>
      <svg className="topic-correlation-track" aria-hidden="true" focusable="false" preserveAspectRatio="none"
        viewBox={`0 0 ${CORRELATION_TRACK_WIDTH} ${CORRELATION_TRACK_HEIGHT}`}>
        {score !== null && score !== 0 &&
          <rect className={score > 0 ? 'topic-correlation-positive' : 'topic-correlation-negative'}
            x={Math.min(end, correlationCenter)} width={Math.abs(end - correlationCenter)} height={CORRELATION_TRACK_HEIGHT} />}
      </svg>
      <span className="topic-correlation-score">{scoreLabel}</span>
    </button>
  )
}

// Render list of topics with their correlation scores, separated into positive and negative correlations
function TopicCorrelations({ positive, negative, onOpenTopic }: {
  positive: TopicCorrelation[]
  negative: TopicCorrelation[]
  onOpenTopic: (index: number) => void
}) {
  return (
    <section className="topic-overview-chart" aria-labelledby="topic-correlations-title">
      <h3 id="topic-correlations-title">Which topics behave alike or opposite?</h3>
      <p>Pearson r measures how topic probabilities vary together across all responses. Click a topic to explore it.</p>
      {positive.length || negative.length ? (
        <ul className="topic-correlation-list">
          {[...positive, ...negative].map((topic, rowIndex) => (
            <li key={topic.index} className={positive.length > 0 && rowIndex === positive.length
              ? 'topic-correlation-negative-start' : undefined}>
              <CorrelationBar topic={topic} onOpenTopic={onOpenTopic} />
            </li>
          ))}
        </ul>
      ) : <p>No other topics have a nonzero, defined correlation with this topic.</p>}
    </section>
  )
}

// Render information about global cluster assignment for topic, including other topics in same cluster
function TopicGlobalCluster({ cluster, positiveCount, onOpenTopic }: {
  cluster: ClusterComparison
  positiveCount: number
  onOpenTopic: (index: number) => void
}) {
  const { id, members, topPositiveIndices } = cluster
  const topicCount = members.length + 1

  return (
    <section className="topic-overview-chart" aria-labelledby="topic-global-cluster-title">
      <h3 id="topic-global-cluster-title">Global cluster assignment</h3>
      <p>
        <strong className="topic-cluster-label">
          <span aria-hidden="true" style={{ backgroundColor: schemeDark2[id] }} />
          Cluster {id + 1}
        </strong>
        {' · '}{topicCount} {topicCount === 1 ? 'topic' : 'topics'} including the current topic.
        {positiveCount > 0 && ` ${topPositiveIndices.size} of the ${positiveCount} positive correlations shown above are in this cluster.`}
      </p>
      {members.length ? (
        <ul className="topic-correlation-list">
          {members.map((topic) => (
            <li key={topic.index}>
              <CorrelationBar topic={topic} topPositive={topPositiveIndices.has(topic.index)} onOpenTopic={onOpenTopic} />
            </li>
          ))}
        </ul>
      ) : <p>There are no other topics in this cluster.</p>}
    </section>
  )
}

// Render overview of a topic, including parent category, appearance chart, correlations, and cluster information
export function TopicOverview({ data, correlationData, topicIndex, onOpenResponse, onOpenTopic }: {
  data: Data
  correlationData: Data
  topicIndex: number
  onOpenResponse: (responseIndex: number) => void
  onOpenTopic: (topicIndex: number) => void
}) {
  const topicId = data.topics[topicIndex].id
  const definition = (topicDefinitions as Record<string, { definition: string }>)[topicId]?.definition
  const parentIndex = parentTopicIndex(topicId)
  const parent = PARENT_TOPICS[parentIndex]
  const siblingCount = data.topics.filter(({ id }, index) => index !== topicIndex && parentTopicIndex(id) === parentIndex).length
  const { positive, negative, cluster } = useMemo(
    () => compareTopics(correlationData, topicIndex),
    [correlationData, topicIndex],
  )

  return (
    <div className="topic-overview">
      <p className="topic-overview-parent" title={`${siblingCount} other topics in this category`}>
        Parent: {parent.label}{siblingCount > 0 && ` +${siblingCount}`}
      </p>
      {definition && <p>{definition}</p>}
      <TopicAppearance data={data} topicIndex={topicIndex} onOpenResponse={onOpenResponse} />
      <TopicCorrelations positive={positive} negative={negative} onOpenTopic={onOpenTopic} />
      {cluster && <TopicGlobalCluster cluster={cluster} positiveCount={positive.length} onOpenTopic={onOpenTopic} />}
    </div>
  )
}
