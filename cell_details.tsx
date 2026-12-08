import { ResponseSimilarity } from './response_similarity'
import { MarkdownText } from './markdown_text'
import { TopicSequences } from './topic_sequences'
import topicExamples from './data/topic_examples.json'
import { rankTopicTerms } from './topic_terms'
import { useEffect, useMemo, useRef, useState } from 'react'
import { color, type Data, type Response, type SentencePrediction } from './load_data'
import { TopicFlow } from './topic_flow'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip'
import { PositionalDiagram } from './positional_diagram'
import { TextHeatmaps } from './text_heatmaps'
import { PARENT_TOPICS, parentTopicIndex, useParentTopics } from './parent_topics'

export type Cell = { topicIndex: number; responseIndex: number }

const formatProbability = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })

export function CellDetails({ data, similarityData, cell, onCompareResponses, onClose }: { data: Data; similarityData: Data; cell: Cell; onCompareResponses: (indices: number[]) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<'cell' | 'response' | 'topic'>('cell')
  const [responseDisplay, setResponseDisplay] = useState<'text' | 'heatmap' | 'coverage' | 'flow' | 'similarity'>('text')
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
              {sentence ? <div className="markdown-text"><MarkdownText text={sentence} /></div>
                : <p>No matching sentence for this topic and response.</p>}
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
                  if (display === 'text' || display === 'heatmap' || display === 'coverage' || display === 'flow' || display === 'similarity') setResponseDisplay(display)
                }}
              >
                <option value="text">Text</option>
                <option value="heatmap" disabled={!response.predictions?.length}>Text heatmap</option>
                <option value="coverage">Topic coverage</option>
                <option value="similarity">Similarity</option>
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
            ) : responseDisplay === 'similarity' ? (
              <ResponseSimilarity data={similarityData} responseIndex={responseIndex} onCompare={onCompareResponses} />
            ) : responseDisplay === 'flow' ? (
              <TopicFlow key={response.id} data={data} response={{ ...response, predictions: response.predictions?.filter(({ filtered }) => !filtered) }} />
            ) : <div className="cell-response-text markdown-text">
              {response.predictions && response.predictions.length > 0 ? (
                <ResponseTextHeatmap
                  key={response.id}
                  response={response}
                  predictions={response.predictions.filter(({ filtered }) => !filtered)}
                  data={data}
                  selectedTopic={topic.id}
                  selectedProbability={probability}
                  showHeatmap={responseDisplay === 'heatmap'}
                />
              ) : <HighlightedResponse text={response.response} sentence={sentence} />}
            </div>}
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

function ResponseTextHeatmap({ response, predictions, data, selectedTopic, selectedProbability, showHeatmap }: {
  response: Response
  predictions: SentencePrediction[]
  data: Data
  selectedTopic: number
  selectedProbability: number
  showHeatmap: boolean
}) {
  const [hover, setHover] = useState<SentenceHover | null>(null)
  const text = response.response
  const selected = predictions.find(({ topic, probability }) =>
    topic === selectedTopic && probability === selectedProbability)
  if (!showHeatmap) return <HighlightedResponse text={text} range={selected} />

  return (
    <>
      <MarkdownText text={text} ranges={predictions} renderRange={(index, content, first) => {
        const prediction = predictions[index]
        const { topic, probability } = prediction
        const assigned = topic !== -1
        const Sentence = assigned ? 'mark' : 'span'
        return (
          <Sentence
            className={prediction === selected ? 'cell-sentence-score cell-sentence-selected' : assigned ? 'cell-sentence-score' : undefined}
            style={assigned ? { backgroundColor: color(probability), color: probability > 0.4 ? '#fff' : '#000' } : undefined}
            tabIndex={first ? 0 : undefined}
            aria-describedby={hover?.prediction === prediction ? 'sentence-probability-tooltip' : undefined}
            onPointerMove={(event) => setHover({ response, prediction, x: event.clientX, y: event.clientY })}
            onPointerLeave={() => setHover(null)}
            onFocus={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect()
              setHover({ response, prediction, x: bounds.left, y: bounds.bottom })
            }}
            onBlur={() => setHover(null)}
          >{content}</Sentence>
        )
      }} />
      {hover && <SentenceTooltip hover={hover} data={data} />}
    </>
  )
}

function HighlightedResponse({ text, sentence, range }: {
  text: string; sentence?: string | null; range?: { start: number; end: number }
}) {
  if (!range && sentence?.trim()) {
    const pattern = sentence.trim().split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+')
    const match = new RegExp(pattern, 'u').exec(text)
    if (match) range = { start: match.index, end: match.index + match[0].length }
  }

  return <MarkdownText text={text} ranges={range ? [range] : []}
    renderRange={(_, content) => <mark className="cell-response-highlight">{content}</mark>} />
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
          const mean = probabilities.reduce((sum, value) => sum + value, 0) / groupResponses.length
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
type SelectionDisplay = 'groups' | 'position' | 'text-heatmaps' | 'topic-sequences'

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
          if (value === 'position' || value === 'text-heatmaps' || value === 'topic-sequences' || value === 'groups' || value === 'list') onChange(value)
        }}>
          {!selection && <option value="list">List view</option>}
          <option value="groups">Table view</option>
          {selection && <option value="position">Positional diagram</option>}
          {selection && <option value="text-heatmaps">Text heatmaps</option>}
          {selection && <option value="topic-sequences">Topic transitions</option>}
        </select>
      </label>
    </div>
  )
}

export function SelectionDetails({ data, cells, onClose }: { data: Data; cells: Cell[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [display, setDisplay] = useState<SelectionDisplay>('groups')
  const [activeTerms, setActiveTerms] = useState<ReadonlySet<string>>(() => new Set())
  function updateTerm(word: string, selected: boolean) {
    setActiveTerms((current) => {
      if (current.has(word) === selected) return current
      const next = new Set(current)
      if (selected) next.add(word)
      else next.delete(word)
      return next
    })
  }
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
          : 'Response comparison'}
          display={display} selection onChange={(value) => {
            if (value === 'list') return
            setDisplay(value)
          }} />
        {display === 'groups' && cells.length > 0 && <RepresentativeSentences
          data={data} cells={cells} activeTerms={activeTerms} onTermChange={updateTerm}
          onClearTerms={() => setActiveTerms(new Set())} />}
        {display === 'position' ? <>
          <p>Compare where topics appear across selected responses, from the opening sentences to the conclusion.</p>
          <PositionalDiagram data={data} cells={cells} />
        </>
          : display === 'text-heatmaps' ? <TextHeatmaps data={data} cells={cells} />
          : display === 'topic-sequences' ? <TopicSequences data={data} responseIndices={[...new Set(cells.map(({ responseIndex }) => responseIndex))]} />
          : selectedGroups.size ? <MatchResults data={data} matches={matches} grouped showTopics selectedGroups={selectedGroups} activeTerms={activeTerms} />
          : <p>No matching sentences in the selected cells.</p>}
      </div>
    </dialog>
  )
}

function RepresentativeSentences({ data, cells, activeTerms, onTermChange, onClearTerms }: {
  data: Data; cells: Cell[]; activeTerms: ReadonlySet<string>
  onTermChange: (word: string, selected: boolean) => void; onClearTerms: () => void
}) {
  const selectedTopics = new Set(cells.map(({ topicIndex }) => topicIndex))
  const topics = data.topics.filter((_, index) => selectedTopics.has(index))
    .sort((a, b) => a.label.localeCompare(b.label))
  const [selectedId, setSelectedId] = useState(topics[0].id)
  const topic = topics.find(({ id }) => id === selectedId) ?? topics[0]
  const examplesByTopic: Partial<Record<string, string[]>> = topicExamples
  const examples = examplesByTopic[topic.id]
  const termsByTopic = useMemo(() => rankTopicTerms(data), [data])
  const terms = termsByTopic.get(topic.id) ?? []
  const highestScore = terms[0]?.score ?? 0
  const lowestScore = terms.at(-1)?.score ?? 0
  const scoreRange = highestScore - lowestScore

  return (
    <details className="cell-match-filter cell-representative-sentences">
      <summary>Representative sentences &amp; TD-IDF terms</summary>
      <label className="cell-response-display">
        <span>Topic</span>
        <select value={topic.id} onChange={(event) => {
          setSelectedId(Number(event.currentTarget.value))
        }}>
          {topics.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {(terms.length > 0 || activeTerms.size > 0) && (
        <div className="cell-topic-terms" role="group" aria-label="TF-IDF word cloud">
          <div className="cell-topic-terms-header">
            <strong>TF-IDF terms of these sentences</strong>
            <span>Click to select. Double-click to remove.</span>
            {activeTerms.size > 0 && (
              <button type="button" onClick={onClearTerms}>Clear highlights ({activeTerms.size})</button>
            )}
          </div>
          <div className="cell-topic-word-cloud">
            {terms.map(({ word, score }) => {
              const weight = scoreRange ? (score - lowestScore) / scoreRange : 0.5
              const selected = activeTerms.has(word)
              return (
                <button type="button" key={word} aria-pressed={selected}
                  style={{ fontSize: `${1 + weight * 1.5}rem` }}
                  onClick={(event) => onTermChange(word, event.detail === 0 ? !selected : true)}
                  onDoubleClick={() => onTermChange(word, false)}>
                  {word}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div key={topic.id} className="cell-representative-list" tabIndex={0} role="region"
        aria-label={`Representative sentences for ${topic.label}`}>
        {examples?.length ? (
          <ol>
            {examples.map((sentence, index) => <li key={index}><div className="markdown-text"><MarkdownText text={sentence} /></div></li>)}
          </ol>
        ) : <p>No representative sentences available for this topic.</p>}
      </div>
    </details>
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

function MatchResults({ data, matches, grouped, showTopics = false, selectedGroups, activeTerms }: {
  data: Data; matches: ReturnType<typeof sentenceMatch>[]; grouped: boolean; showTopics?: boolean
  selectedGroups?: ReadonlySet<number>
  activeTerms?: ReadonlySet<string>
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
          {sentence && <div className="markdown-text"><MarkdownText text={sentence} terms={activeTerms} /></div>}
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
