import { ResponseSimilarity } from '../visualizations/response_similarity.tsx'
import { MarkdownText } from './markdown_text.tsx'
import { TopicSequences } from '../visualizations/topic_sequences.tsx'
import { TransitionMatrix } from '../visualizations/transition_matrix.tsx'
import topicExamples from '../../data/topic_examples.json'
import { rankTopicTerms } from '../lib/topic_terms.ts'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { color, type Data, type Response, type SentencePrediction } from '../lib/load_data.ts'
import { TopicFlow } from '../visualizations/topic_flow.tsx'
import { SentenceTooltip, type SentenceHover } from './sentence_tooltip.tsx'
import { PositionalDiagram } from '../visualizations/positional_diagram.tsx'
import { TextHeatmaps } from '../visualizations/text_heatmaps.tsx'
import { PARENT_TOPICS, parentTopicIndex, useParentTopics } from './parent_topics.tsx'
import { TopicOverview } from '../visualizations/topic_overview.tsx'

export type Cell = { topicIndex: number; responseIndex: number }

const formatProbability = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })

type CellView = 'cell' | 'response' | 'topic'
const responseDisplayOptions = [
  { value: 'text', label: 'Text', requiresPredictions: false },
  { value: 'heatmap', label: 'Text heatmap', requiresPredictions: true },
  { value: 'coverage', label: 'Topic coverage', requiresPredictions: false },
  { value: 'flow', label: 'Topic flow', requiresPredictions: true },
  { value: 'similarity', label: 'Similarity', requiresPredictions: false },
] as const
type ResponseDisplay = (typeof responseDisplayOptions)[number]['value']

// Render a dialog showing details about a cell, response, or topic, with a title and close button
function DetailsDialog({ title, titleId, wide, selection = false, onClose, children }: {
  title: string
  titleId: string
  wide: boolean
  selection?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const className = ['cell-dialog', selection && 'cell-selection-dialog', wide && 'cell-dialog-wide']
    .filter(Boolean).join(' ')

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog ref={dialog} className={className} aria-labelledby={titleId} onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}>
      <div className="cell-dialog-content">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="cell-dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

// Render a dialog showing details about a cell, response, or topic, with options to explore related topics and responses
export function CellDetails({ data, similarityData, cell, onCompareResponses, onClose }: {
  data: Data
  similarityData: Data
  cell: Cell
  onCompareResponses: (indices: number[]) => void
  onClose: () => void
}) {
  const [view, setView] = useState<CellView>('cell')
  const [responseDisplay, setResponseDisplay] = useState<ResponseDisplay>('text')
  const [openedCell, setOpenedCell] = useState<Cell | null>(null)
  const [topicExploration, setTopicExploration] = useState<{ index: number; returnTo: 'cell' | 'response' } | null>(null)
  const wideDialog = (view === 'response' && responseDisplay === 'flow') ||
    view === 'topic'
  const currentCell = openedCell ?? cell
  const { topicIndex, responseIndex } = currentCell
  const response = data.responses[responseIndex]
  const probability = data.values[topicIndex][responseIndex]
  const sentence = data.sentences?.[topicIndex][responseIndex]

  const exploredTopic = data.topics[topicExploration?.index ?? topicIndex]
  const title = view === 'topic'
    ? `Topic ${exploredTopic.id} · ${exploredTopic.label}`
    : `${response.id} × ${data.topics[topicIndex].label}`

  const openTopic = (index: number, returnTo: 'cell' | 'response') => {
    setTopicExploration({ index, returnTo })
    setView('topic')
  }

  const openTopicResponse = (topicIndex: number, responseIndex: number) => {
    setOpenedCell({ topicIndex, responseIndex })
    setTopicExploration(null)
    setResponseDisplay('text')
    setView('cell')
  }

  return (
    <DetailsDialog title={title} titleId="cell-dialog-title" wide={wideDialog} onClose={onClose}>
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
            <button type="button" className="cell-dialog-primary" onClick={() => openTopic(topicIndex, 'cell')}>Explore topic</button>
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
                const requestedDisplay = event.currentTarget.value
                const option = responseDisplayOptions.find(({ value }) => value === requestedDisplay)
                if (option) setResponseDisplay(option.value)
              }}
            >
              {responseDisplayOptions.map(({ value, label, requiresPredictions }) => (
                <option key={value} value={value} disabled={requiresPredictions && !response.predictions?.length}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <ResponseView data={data} similarityData={similarityData} cell={currentCell} display={responseDisplay}
            onCompareResponses={onCompareResponses} onOpenTopic={(index) => openTopic(index, 'response')} />
          <footer><button type="button" onClick={() => setView('cell')}>Back to cell</button></footer>
        </>
      )}
      {view === 'topic' && topicExploration && (
        <>
          <TopicOverview data={data} correlationData={similarityData} topicIndex={topicExploration.index}
            onOpenResponse={(index) => openTopicResponse(topicExploration.index, index)}
            onOpenTopic={(index) => openTopic(index, topicExploration.returnTo)} />
          <TopicPositionDiagram data={data} topicIndex={topicExploration.index} />
          <footer>
            <button type="button" onClick={() => {
              setView(topicExploration.returnTo)
              setTopicExploration(null)
            }}>{topicExploration.returnTo === 'cell' ? 'Back to cell' : 'Back to topic coverage'}</button>
          </footer>
        </>
      )}
    </DetailsDialog>
  )
}

// Render the view for a response, which can be a text heatmap, topic coverage, 
// similarity, or topic flow, depending on the selected display option
function ResponseView({ data, similarityData, cell, display, onCompareResponses, onOpenTopic }: {
  data: Data
  similarityData: Data
  cell: Cell
  display: ResponseDisplay
  onCompareResponses: (indices: number[]) => void
  onOpenTopic: (index: number) => void
}) {
  const { topicIndex, responseIndex } = cell
  const response = data.responses[responseIndex]

  if (display === 'coverage') return <TopicCoverage data={data} cell={cell} onOpenTopic={onOpenTopic} />
  if (display === 'similarity') {
    return <ResponseSimilarity data={similarityData} responseIndex={responseIndex} onCompare={onCompareResponses} />
  }

  const predictions = response.predictions?.filter(({ filtered }) => !filtered)
  if (display === 'flow') return <TopicFlow key={response.id} data={data} response={{ ...response, predictions }} />

  return (
    <div className="cell-response-text markdown-text">
      {response.predictions?.length ? (
        <ResponseTextHeatmap
          key={response.id}
          response={response}
          predictions={predictions ?? []}
          data={data}
          selectedTopic={data.topics[topicIndex].id}
          selectedProbability={data.values[topicIndex][responseIndex]}
          showHeatmap={display === 'heatmap'}
        />
      ) : <HighlightedResponse text={response.response} sentence={data.sentences?.[topicIndex][responseIndex]} />}
    </div>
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

const selectionDisplayOptions = [
  { value: 'groups', label: 'Table view' },
  { value: 'text-heatmaps', label: 'Text heatmaps' },
  { value: 'position', label: 'Positional diagram' },
  { value: 'topic-sequences', label: 'Topic transitions' },
  { value: 'transition-matrix', label: 'Transition matrix' },
] as const
type SelectionDisplay = (typeof selectionDisplayOptions)[number]['value']


function SelectionToolbar({ title, display, onChange }: {
  title: string; display: SelectionDisplay
  onChange: (value: SelectionDisplay) => void
}) {
  return (
    <div className="cell-matches-toolbar">
      <h3>{title}</h3>
      <label className="cell-response-display">
        <span>Display</span>
        <select value={display} onChange={(event) => {
          const value = event.currentTarget.value
          const option = selectionDisplayOptions.find((option) => option.value === value)
          if (option) onChange(option.value)
        }}>
          {selectionDisplayOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
  )
}

export function SelectionDetails({ data, cells, onClose }: { data: Data; cells: Cell[]; onClose: () => void }) {
  const [display, setDisplay] = useState<SelectionDisplay>('groups')
  const [activeTerms, setActiveTerms] = useState<ReadonlySet<string>>(() => new Set())
  const updateTerm = (word: string, selected: boolean) => {
    setActiveTerms((current) => {
      if (current.has(word) === selected) return current
      const next = new Set(current)
      if (selected) next.add(word)
      else next.delete(word)
      return next
    })
  }
  const responseIndices = [...new Set(cells.map(({ responseIndex }) => responseIndex))]
  const selectedGroups = new Set(responseIndices.map((index) => data.responses[index].group))
  const matches = cells
    .map((cell) => sentenceMatch(data, cell))
    .filter(({ sentence }) => Boolean(sentence))

  return (
    <DetailsDialog title="Heatmap selection" titleId="selection-dialog-title" wide selection onClose={onClose}>
      <SelectionToolbar title={display === 'groups' ? `Selected sentences (${matches.length})`
        : display === 'position' ? 'Where are the topics located in the response structure?'
        : display === 'topic-sequences' ? 'Which topics appear in the same order across responses?'
        : display === 'transition-matrix' ? 'How often does one topic lead to another?'
        : 'Response comparison'}
        display={display} onChange={setDisplay} />
      {display === 'groups' && cells.length > 0 && <RepresentativeSentences
        data={data} cells={cells} activeTerms={activeTerms} onTermChange={updateTerm}
        onClearTerms={() => setActiveTerms(new Set())} />}
      {display === 'position' ? <>
        <p>Compare where topics appear across selected responses, from the opening sentences to the conclusion.</p>
        <PositionalDiagram data={data} cells={cells} />
      </>
        : display === 'text-heatmaps' ? <TextHeatmaps data={data} cells={cells} />
        : display === 'topic-sequences' ? <TopicSequences data={data} responseIndices={responseIndices} />
        : display === 'transition-matrix' ? <TransitionMatrix data={data} responseIndices={responseIndices} />
        : selectedGroups.size ? <MatchResults data={data} matches={matches} selectedGroups={selectedGroups} activeTerms={activeTerms} />
        : <p>No matching sentences in the selected cells.</p>}
    </DetailsDialog>
  )
}

// Render a list of representative sentences for selected topics, along with a word cloud of TF-IDF terms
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
      <summary>Representative sentences &amp; TF-IDF terms</summary>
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
    responseIndex,
    value: data.values[topicIndex][responseIndex],
    sentence: data.sentences?.[topicIndex][responseIndex],
  }
}

// Render diagram showing where the topic appears across responses, with lines for each response and markers for sentences above threshold
function TopicPositionDiagram({ data, topicIndex }: { data: Data; topicIndex: number }) {
  const cells = data.responses.flatMap((_, responseIndex) => {
    const cell = { topicIndex, responseIndex }
    const { value, sentence } = sentenceMatch(data, cell)
    return value > 0 || sentence ? [cell] : []
  })

  return (
    <section className="topic-overview-chart" aria-labelledby="topic-position-title">
      <h3 id="topic-position-title">Where does the topic appear within responses?</h3>
      {cells.length > 0
        ? <PositionalDiagram key={topicIndex} data={data} cells={cells} />
        : <p>No matching responses for this topic.</p>}
    </section>
  )
}

type SentenceMatch = ReturnType<typeof sentenceMatch>

// Render list of matching sentences for a topic, optionally grouped by topic, with probability and sentence text
function MatchList({ data, matches, showTopics, activeTerms }: {
  data: Data
  matches: SentenceMatch[]
  showTopics: boolean
  activeTerms?: ReadonlySet<string>
}) {
  if (showTopics) {
    const matchesByTopic = new Map<number, SentenceMatch[]>()
    for (const match of matches) {
      const topicMatches = matchesByTopic.get(match.topicIndex)
      if (topicMatches) topicMatches.push(match)
      else matchesByTopic.set(match.topicIndex, [match])
    }

    return [...matchesByTopic].map(([topicIndex, topicMatches]) => (
      <section key={topicIndex} className="cell-selection-topic">
        <h4>{data.topics[topicIndex].label}</h4>
        <MatchList data={data} matches={topicMatches} showTopics={false} activeTerms={activeTerms} />
      </section>
    ))
  }

  return (
    <ul className="cell-topic-matches">
      {matches.map(({ value, responseIndex, sentence, topicIndex }) => {
        const { id } = data.responses[responseIndex]
        return (
          <li key={`${topicIndex}-${id}`}>
            <div className="cell-match-meta">
              <strong>{id}</strong>{' '}
              <span className="cell-match-probability">p = {formatProbability.format(value)}</span>
            </div>
            {sentence && <div className="markdown-text"><MarkdownText text={sentence} terms={activeTerms} /></div>}
          </li>
        )
      })}
    </ul>
  )
}

// Render table of matching sentences for selected key groups, with filters for key groups, topics, and parent topics
function MatchResults({ data, matches, selectedGroups, activeTerms }: {
  data: Data; matches: SentenceMatch[]
  selectedGroups: ReadonlySet<number>
  activeTerms?: ReadonlySet<string>
}) {
  const [hiddenGroups, setHiddenGroups] = useState<number[]>([])
  const [hiddenTopics, setHiddenTopics] = useState<number[]>([])
  const parents = useParentTopics()
  const ordered = [...matches].sort((a, b) => b.value - a.value)

  const availableGroups = data.key_groups
    .map((key, group) => ({ key, group }))
    .filter(({ group }) => selectedGroups.has(group))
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
      {availableTopics.length > 0 && (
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
      {availableParents.length > 0 && (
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
              const items = visibleMatches.filter(({ responseIndex }) => data.responses[responseIndex].group === group)
              return <td key={key}>{items.length
                ? <MatchList data={data} matches={items} showTopics activeTerms={activeTerms} />
                : <p>No matches</p>}</td>
            })}</tr>
          </tbody>
        </table>
      </div>
      )}
    </>
  )
}
