import { useEffect, useRef, useState } from 'react'
import { type Data } from './load_data'

export type Cell = { topicIndex: number; responseIndex: number }

const formatProbability = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })

export function CellDetails({ data, cell, onClose }: { data: Data; cell: Cell; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<'cell' | 'response' | 'topic'>('cell')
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
      className="cell-dialog"
      aria-labelledby="cell-dialog-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
    >
      <div className="cell-dialog-content">
        <header>
          <h2 id="cell-dialog-title">
            {view === 'cell' && <>{response.id} × {topic.label}</>}
            {view === 'response' && <>Response {response.id}</>}
            {view === 'topic' && <>{topic.label}</>}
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
            <p className="cell-response-text">{response.response}</p>
            <footer><button type="button" onClick={() => setView('cell')}>Back to cell</button></footer>
          </>
        )}
        {view === 'topic' && (
          <>
            <h3>Matching responses</h3>
            <TopicMatches data={data} topicIndex={topicIndex} />
            <footer><button type="button" onClick={() => setView('cell')}>Back to cell</button></footer>
          </>
        )}
      </div>
    </dialog>
  )
}

function TopicMatches({ data, topicIndex }: { data: Data; topicIndex: number }) {
  const matches = data.values[topicIndex]
    .map((value, index) => ({ value, index, sentence: data.sentences?.[topicIndex][index] }))
    .filter(({ value, sentence }) => value > 0 || sentence)
    .sort((a, b) => b.value - a.value)

  if (matches.length === 0) return <p>No matching responses for this topic.</p>

  return (
    <ul className="cell-topic-matches">
      {matches.map(({ value, index, sentence }) => (
        <li key={data.responses[index].id}>
          <strong>{data.responses[index].id}</strong> · {formatProbability.format(value)}
          {sentence && <p>{sentence}</p>}
        </li>
      ))}
    </ul>
  )
}
