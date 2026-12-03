import { TopicSequences } from './topic_sequences'
import { useEffect, useRef, useState } from 'react'
import { color, type Data, type SentencePrediction } from './load_data'
import { TopicFlow } from './topic_flow'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip'
import { PositionalDiagram } from './positional_diagram'
import { TextHeatmaps } from './text_heatmaps'
import { TransitionMatrix } from './transition_matrix'
import { PARENT_TOPICS, parentTopicIndex, useParentTopics } from './parent_topics'

export type Cell = { topicIndex: number; responseIndex: number }

const formatProbability = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })

export function CellDetails({ data, cell, onClose }: { data: Data; cell: Cell; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<'cell' | 'response' | 'topic'>('cell')
  const [responseDisplay, setResponseDisplay] = useState<'text' | 'heatmap' | 'coverage' | 'flow'>('text')
  const [coverageTopic, setCoverageTopic] = useState<number | null>(null)
  const [matchDisplay, setMatchDisplay] = useState<'list' | 'groups'>('list')
  const wideDialog = (view === 'response' && responseDisplay === 'flow') ||
    (view === 'topic' && matchDisplay === 'groups')
  const { topicIndex, responseIndex } = cell
  const topic = data.topics[topicIndex]
  const response = data.responses[responseIndex]
  const probability = data.values[topicIndex][responseIndex]
  const sentence = data.sentences?.[topicIndex][responseIndex]

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={wideDialog ? 'cell-dialog cell-dialog-wide' : 'cell-dialog'}
      aria-labelledby="cell-dialog-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
    >
      <div className="cell-dialog-content">
        <header>
          <h2 id="cell-dialog-title">
            {view === 'topic' ? data.topics[coverageTopic ?? topicIndex].label : `${response.id} × ${topic.label}`}
          </h2>
          <button type="button" className="cell-dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </header>

        {view === 'cell' && (
          <>
            <section>
              <h3>Sentence</h3>
              <p>{sentence ?? 'No matching sentence for this topic and response.'}</p>
              <label className="cell-probability">
                <span>Probability <strong>{formatProbability.format(probability)}</strong></span>
                <meter min={0} max={1} value={probability} />
              </label>
            </section>
            <footer>
              <button type="button" onClick={() => setView('response')}>Explore response</button>
              <button type="button" className="cell-dialog-primary" onClick={() => setView('topic')}>Explore topic</button>
            </footer>
          </>
        )}
        {view === 'response' && (
          <>
            <label className="cell-response-display">
              <span>Display</span>
              <select
                value={responseDisplay}
                onChange={(event) => {
                  const display = event.currentTarget.value
                  if (display === 'text' || display === 'heatmap' || display === 'coverage' || display === 'flow') setResponseDisplay(display)
                }}
              >
                <option value="text">Text</option>
                <option value="heatmap" disabled={!response.predictions?.length}>Text heatmap</option>
                <option value="coverage">Topic coverage</option>
                <option value="flow" disabled={!response.predictions?.length}>Topic flow</option>
              </select>
            </label>
            {responseDisplay === 'coverage' ? (
              <TopicCoverage
                data={data}
                cell={cell}
                onOpenTopic={(index) => {
                  setCoverageTopic(index)
                  setView('topic')
                }}
              />
            ) : responseDisplay === 'flow' ? (
              <TopicFlow data={data} response={{ ...response, predictions: response.predictions?.filter(({ filtered }) => !filtered) }} />
            ) : <p className="cell-response-text">
              {response.predictions && response.predictions.length > 0 ? (
                <ResponseTextHeatmap
                  text={response.response}
                  predictions={response.predictions.filter(({ filtered }) => !filtered)}
                  topics={data.topics}
                  selectedTopic={topic.id}
                  selectedProbability={probability}
                  showHeatmap={responseDisplay === 'heatmap'}
                />
              ) : <HighlightedResponse text={response.response} sentence={sentence} />}
            </p>}
            <footer><button type="button" onClick={() => setView('cell')}>Back to cell</button></footer>
          </>
        )}
        {view === 'topic' && (
          <>
            <MatchesToolbar title="Matching responses" display={matchDisplay}
              onChange={(value) => setMatchDisplay(value === 'groups' ? 'groups' : 'list')} />
            <TopicMatches data={data} topicIndex={coverageTopic ?? topicIndex} grouped={matchDisplay === 'groups'} />
            <footer>
              <button type="button" onClick={() => {
                setView(coverageTopic === null ? 'cell' : 'response')
                setCoverageTopic(null)
              }}>{coverageTopic === null ? 'Back to cell' : 'Back to topic coverage'}</button>
            </footer>
          </>
        )}
      </div>
    </dialog>
  )
}

function ResponseTextHeatmap({ text, predictions, topics, selectedTopic, selectedProbability, showHeatmap }: {
  text: string
  predictions: SentencePrediction[]
  topics: Data['topics']
  selectedTopic: number
  selectedProbability: number
  showHeatmap: boolean
}) {
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const selected = predictions.find(({ topic, probability }) =>
    topic === selectedTopic && probability === selectedProbability)
  if (!showHeatmap) {
    if (!selected) return text
    return (
      <>
        {text.slice(0, selected.start)}
        <mark className="cell-response-highlight">{text.slice(selected.start, selected.end)}</mark>
        {text.slice(selected.end)}
      </>
    )
  }

  return (
    <>
      {predictions.map((prediction, index) => {
        const { start, end, topic, probability } = prediction
        const assigned = topic !== -1
        const Sentence = assigned ? 'mark' : 'span'
        return (
          <span key={start}>
            {text.slice(predictions[index - 1]?.end ?? 0, start)}
            <Sentence
              className={prediction === selected ? 'cell-sentence-score cell-sentence-selected' : assigned ? 'cell-sentence-score' : undefined}
              style={assigned ? { backgroundColor: color(probability), color: probability > 0.4 ? '#fff' : '#000' } : undefined}
              tabIndex={0}
              aria-describedby={hover?.prediction === prediction ? 'sentence-probability-tooltip' : undefined}
              onPointerEnter={(event) => setHover({ prediction, x: event.clientX, y: event.clientY })}
              onPointerMove={(event) => setHover({ prediction, x: event.clientX, y: event.clientY })}
              onPointerLeave={() => setHover(null)}
              onFocus={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect()
                setHover({ prediction, x: bounds.left, y: bounds.bottom })
              }}
              onBlur={() => setHover(null)}
            >
              {text.slice(start, end)}
            </Sentence>
          </span>
        )
      })}
      {text.slice(predictions.at(-1)?.end ?? 0)}
      {hover && <SentenceTooltip hover={hover} topics={topics} />}
    </>
  )
}

function HighlightedResponse({ text, sentence }: { text: string; sentence?: string | null }) {
  if (!sentence?.trim()) return text

  // Match the modeled sentence while preserving whitespace in the original response.
  const pattern = sentence.trim().split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  const match = new RegExp(pattern, 'u').exec(text)
  if (!match) return text

  return (
    <>
      {text.slice(0, match.index)}
      <mark className="cell-response-highlight">{match[0]}</mark>
      {text.slice(match.index + match[0].length)}
    </>
  )
}

function TopicCoverage({ data, cell, onOpenTopic }: { data: Data; cell: Cell; onOpenTopic: (index: number) => void }) {
  const group = data.responses[cell.responseIndex].group
  const groupResponses = data.responses.flatMap((response, index) => response.group === group ? [index] : [])
  const topics = data.topics
    .map((topic, index) => ({ topic, index, probability: data.values[index][cell.responseIndex] }))
    .filter(({ index, probability }) => probability > 0 || index === cell.topicIndex)
    .sort((a, b) => b.probability - a.probability)

  return (
    <section className="topic-coverage" aria-labelledby="topic-coverage-title">
      <h3 id="topic-coverage-title">Which topics does the response cover?</h3>
      <p>Ticks show the mean for {data.key_groups[group]}. Select a topic to open it.</p>
      <ul>
        {topics.map(({ topic, index, probability }) => {
          const probabilities = groupResponses.map((response) => data.values[index][response]).filter(Number.isFinite)
          const mean = probabilities.reduce((sum, value) => sum + value, 0) / probabilities.length
          return (
            <li key={topic.id}>
              <button
                type="button"
                className={index === cell.topicIndex ? 'topic-coverage-selected' : undefined}
                onClick={() => onOpenTopic(index)}
                aria-label={`${topic.label}, probability ${probability.toFixed(2)}, group mean ${mean.toFixed(2)}`}
              >
                <span className="topic-coverage-label">{topic.label}</span>
                <span className="topic-coverage-track" aria-hidden="true">
                  <span className="topic-coverage-fill" style={{ width: `${probability * 100}%` }} />
                  <span className="topic-coverage-mean" style={{ left: `${mean * 100}%` }} />
                </span>
                <span className="topic-coverage-value">{probability.toFixed(2)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type MatchDisplay = 'list' | 'groups'
type SelectionDisplay = 'groups' | 'position' | 'text-heatmaps' | 'topic-sequences' | 'transition-matrix'

function MatchesToolbar({ title, display, onChange, selection = false }: {
  title: string; display: MatchDisplay | SelectionDisplay
  onChange: (value: MatchDisplay | SelectionDisplay) => void; selection?: boolean
}) {
  return (
    <div className="cell-matches-toolbar">
      <h3>{title}</h3>
      <label className="cell-response-display">
        <span>Display</span>
        <select value={display} onChange={(event) => {
          const value = event.currentTarget.value
          if (value === 'position' || value === 'text-heatmaps' || value === 'topic-sequences' || value === 'transition-matrix'
            || value === 'groups' || value === 'list') onChange(value)
        }}>
          {!selection && <option value="list">List view</option>}
          <option value="groups">Table view</option>
          {selection && <option value="position">Positional diagram</option>}
          {selection && <option value="text-heatmaps">Text heatmaps</option>}
          {selection && <option value="topic-sequences">Topic transitions</option>}
          {selection && <option value="transition-matrix">Transition matrix</option>}
        </select>
      </label>
    </div>
  )
}

export function SelectionDetails({ data, cells, onClose }: { data: Data; cells: Cell[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [display, setDisplay] = useState<SelectionDisplay>('groups')
  const selectedGroups = new Set(cells.map(({ responseIndex }) => data.responses[responseIndex].group))
  const matches = cells
    .map((cell) => sentenceMatch(data, cell))
    .filter(({ sentence }) => Boolean(sentence))

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog ref={dialog} className="cell-dialog cell-selection-dialog cell-dialog-wide"
      aria-labelledby="selection-dialog-title" onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}>
      <div className="cell-dialog-content">
        <header>
          <h2 id="selection-dialog-title">Heatmap selection</h2>
          <button type="button" className="cell-dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <MatchesToolbar title={display === 'groups' ? `Selected sentences (${matches.length})`
          : display === 'position' ? 'Where are the topics located in the response structure?'
          : display === 'topic-sequences' ? 'Which topics appear in the same order across responses?'
          : display === 'transition-matrix' ? 'Which topic transitions characterize a condition?'
          : 'Response comparison'}
          display={display} selection onChange={(value) => {
            if (value !== 'list') setDisplay(value)
          }} />
        {display === 'position' ? <>
          <p>Compare where topics appear across selected responses, from the opening sentences to the conclusion.</p>
          <PositionalDiagram data={data} cells={cells} />
        </>
          : display === 'text-heatmaps' ? <TextHeatmaps data={data} cells={cells} />
          : display === 'topic-sequences' ? <TopicSequences data={data} responseIndices={[...new Set(cells.map(({ responseIndex }) => responseIndex))]} />
          : display === 'transition-matrix' ? <TransitionMatrix data={data} responseIndices={[...new Set(cells.map(({ responseIndex }) => responseIndex))]} />
          : selectedGroups.size ? <MatchResults data={data} matches={matches} grouped showTopics selectedGroups={selectedGroups} />
          : <p>No matching sentences in the selected cells.</p>}
      </div>
    </dialog>
  )
}

function sentenceMatch(data: Data, { topicIndex, responseIndex }: Cell) {
  return {
    topicIndex,
    index: responseIndex,
    value: data.values[topicIndex][responseIndex],
    sentence: data.sentences?.[topicIndex][responseIndex],
  }
}

function TopicMatches({ data, topicIndex, grouped }: { data: Data; topicIndex: number; grouped: boolean }) {
  const matches = data.responses
    .map((_, responseIndex) => sentenceMatch(data, { topicIndex, responseIndex }))
    .filter(({ value, sentence }) => value > 0 || sentence)

  if (matches.length === 0) return <p>No matching responses for this topic.</p>
  return <MatchResults data={data} matches={matches} grouped={grouped} />
}

function MatchResults({ data, matches, grouped, showTopics = false, selectedGroups }: {
  data: Data; matches: ReturnType<typeof sentenceMatch>[]; grouped: boolean; showTopics?: boolean
  selectedGroups?: ReadonlySet<number>
}) {
  const [hiddenGroups, setHiddenGroups] = useState<number[]>([])
  const [hiddenTopics, setHiddenTopics] = useState<number[]>([])
  const parents = useParentTopics()
  const ordered = [...matches].sort((a, b) => b.value - a.value)

  const renderList = (items: typeof matches) => (
    <ul className="cell-topic-matches">
      {items.map(({ value, index, sentence, topicIndex }) => (
        <li key={`${topicIndex}-${data.responses[index].id}`}>
          <div className="cell-match-meta">
            <strong>{data.responses[index].id}</strong>{' '}
            <span className="cell-match-probability">p = {formatProbability.format(value)}</span>
          </div>
          {sentence && <p>{showTopics ? sentence.split(/\*\*([^*]+)\*\*/g).map((part, index) =>
            index % 2 ? <strong key={index}>{part}</strong> : part) : sentence}</p>}
        </li>
      ))}
    </ul>
  )
  const renderMatches = (items: typeof matches) => {
    if (!showTopics) return renderList(items)
    const byTopic = new Map<number, typeof matches>()
    for (const match of items) {
      const topicMatches = byTopic.get(match.topicIndex) ?? []
      topicMatches.push(match)
      byTopic.set(match.topicIndex, topicMatches)
    }
    return [...byTopic].map(([topicIndex, topicMatches]) => (
      <section key={topicIndex} className="cell-selection-topic">
        <h4>{data.topics[topicIndex].label}</h4>
        {renderList(topicMatches)}
      </section>
    ))
  }
  if (!grouped) return renderMatches(ordered)

  const availableGroups = data.key_groups
    .map((key, group) => ({ key, group }))
    .filter(({ group }) => !selectedGroups || selectedGroups.has(group))
  const groups = availableGroups.filter(({ group }) => !hiddenGroups.includes(group))
  const availableTopics = [...new Set(matches.map(({ topicIndex }) => topicIndex))]
    .sort((a, b) => data.topics[a].label.localeCompare(data.topics[b].label))
  const parentForTopic = (index: number) => parentTopicIndex(data.topics[index].id)
  const availableParents = [...new Set(availableTopics.map(parentForTopic))].sort((a, b) => a - b)
  const visibleMatches = ordered.filter(({ topicIndex }) =>
    !hiddenTopics.includes(topicIndex) && !parents.hidden.has(parentForTopic(topicIndex)))

  return (
    <>
      <details className="cell-match-filter">
        <summary>Filter <span>{groups.length} of {availableGroups.length} columns</span></summary>
        <div className="cell-match-filter-options" role="group" aria-label="Key group columns">
          {availableGroups.map(({ key, group }) => (
            <label key={key}>
              <input type="checkbox" checked={!hiddenGroups.includes(group)} onChange={(event) => {
                const checked = event.currentTarget.checked
                setHiddenGroups((current) => checked
                  ? current.filter((index) => index !== group)
                  : [...current, group])
              }} />
              {key}
            </label>
          ))}
        </div>
      </details>
      {showTopics && availableTopics.length > 0 && (
        <details className="cell-match-filter">
          <summary>Topic filter <span>{availableTopics.length - hiddenTopics.length} of {availableTopics.length} topics</span></summary>
          <div className="cell-match-filter-options" role="group" aria-label="Topics to show">
            {availableTopics.map((index) => (
              <label key={index}>
                <input type="checkbox" checked={!hiddenTopics.includes(index)} onChange={(event) => {
                  const checked = event.currentTarget.checked
                  setHiddenTopics((current) => checked
                    ? current.filter((topic) => topic !== index)
                    : [...current, index])
                }} />
                {data.topics[index].label}
              </label>
            ))}
          </div>
          <div className="cell-match-filter-options">
            <button type="button" onClick={() => setHiddenTopics([])}>Select all topics</button>
            <button type="button" onClick={() => setHiddenTopics(availableTopics)}>Clear topic selection</button>
          </div>
        </details>
      )}
      {showTopics && availableParents.length > 0 && (
        <details className="cell-match-filter">
          <summary>Parent topics <span>{availableParents.filter((parent) => !parents.hidden.has(parent)).length} of {availableParents.length} categories</span></summary>
          <div className="cell-match-filter-options" role="group" aria-label="Parent topics to show">
            {availableParents.map((parent) => (
              <label key={parent}>
                <input type="checkbox" checked={!parents.hidden.has(parent)} onChange={() => parents.toggle(parent)} />
                {PARENT_TOPICS[parent].label}
              </label>
            ))}
          </div>
        </details>
      )}
      {groups.length === 0 ? <p>Select a key group to show its column.</p>
        : availableTopics.length > 0 && !visibleMatches.length ? <p>No sentences match the topic filters.</p> : (
      <div className="cell-match-groups" tabIndex={0} role="region" aria-label="Matching responses by key group">
      <table aria-label="Matching responses by key group">
        <thead>
          <tr>{groups.map(({ key }) => <th key={key} scope="col">{key}</th>)}</tr>
        </thead>
        <tbody>
          <tr>{groups.map(({ key, group }) => {
            const items = visibleMatches.filter(({ index }) => data.responses[index].group === group)
            return <td key={key}>{items.length ? renderMatches(items) : <p>No matches</p>}</td>
          })}</tr>
        </tbody>
      </table>
      </div>
      )}
    </>
  )
}
