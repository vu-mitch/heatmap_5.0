import { MarkdownText } from '../components/markdown_text.tsx'
import { PARENT_TOPICS, parentTopicIndex } from '../components/parent_topics.tsx'
import * as d3 from 'd3'
import { useEffect, useMemo, useRef, useState } from 'react'
import { drawCanvas } from './canvas.ts'
import { orderResponses, ResponseOrderOptions, SortTopicSelect, usesSortTopic } from '../components/response_order.tsx'
import { CellDetails, SelectionDetails, type Cell } from '../components/cell_details.tsx'
import { color, prob_format, type Data } from '../lib/load_data.ts'

const LEFT = 255
const TOP = 28 // Leave room for group titles above the first row.
const RIGHT = 70
const CELL_WIDTH = 8
const ROW_HEIGHT = 16
const GAP = 6
const LABEL_FONT = '11px system-ui, sans-serif'
const EMPHASIZED_LABEL_FONT = `700 ${LABEL_FONT}`
type HeatmapView = 'responses' | 'topic-local' | 'topic-global' | 'group-local' | 'group-global'

function meanProbability(values: Data['values'], topics: number[], responses: number[]) {
  let total = 0
  let count = 0
  for (const topic of topics) {
    for (const response of responses) {
      const value = values[topic][response]
      if (!Number.isFinite(value)) continue
      total += value
      count++
    }
  }
  const totalCells = topics.length * responses.length
  return { mean: totalCells ? total / totalCells : NaN, count, totalCells }
}

function meanLabel(mean: number) {
  const label = prob_format(mean)
  if (mean < 1 && label === '1.00') return '<1.00'
  if (mean > 0 && label === '0.00') return '>0.00'
  return label
}

// Pixel offsets with an extra gap at each group or cluster boundary.
function offsets(items: number[], size: number, block: (item: number) => number) {
  let shift = 0
  return items.map((item, i) => {
    if (i > 0 && block(item) !== block(items[i - 1])) shift += GAP
    return i * size + shift
  })
}

// Gaps between cells make the starting offsets uneven.
const indexAt = (positions: number[], position: number) =>
  Math.max(0, d3.bisectRight(positions, position) - 1)

function filterProbabilities(data: Data, minProbability: number, maxProbability: number): Data {
  if (minProbability === 0 && maxProbability === 1) return data
  const inRange = (value: number) => value >= minProbability && value <= maxProbability
  const values = data.values.map((row) => row.map((value) => inRange(value) ? value : NaN))
  const topicIndices = new Map(data.topics.map(({ id }, index) => [id, index]))
  return {
    ...data,
    values,
    sentences: data.sentences?.map((row, topic) =>
      row.map((sentence, response) => Number.isFinite(values[topic][response]) ? sentence : null)),
    responses: data.responses.map((response, index) => ({
      ...response,
      predictions: response.predictions?.map((prediction) => {
        const topicIndex = topicIndices.get(prediction.topic)
        return topicIndex !== undefined && !Number.isFinite(values[topicIndex][index])
          ? { ...prediction, topic: -1, probability: 0, filtered: true }
          : prediction
      }),
    })),
  }
}

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const tipHeadingRef = useRef<HTMLDivElement>(null)

  const [tooltipSentence, setTooltipSentence] = useState<string | null>(null)
  const [selectedCell, setSelectedCell] = useState<Cell | null>(null)
  const [selectionDetails, setSelectionDetails] = useState<{ cells: Cell[]; compareResponses?: boolean } | null>(null)
  const [[minProbability, maxProbability], setProbabilityRange] = useState<[number, number]>([0, 1])
  const [selectedGroups, setSelectedGroups] = useState<number[]>([])
  const [topicOrder, setTopicOrder] = useState('id')
  const [sortTopicsByMean, setSortTopicsByMean] = useState(false)
  const [heatmapView, setHeatmapView] = useState<HeatmapView>('responses')
  const [responseOrder, setResponseOrder] = useState('original')
  const [selectedSortTopic, setSortTopic] = useState<number | null>(null)
  const allResponses = useMemo(() => d3.range(data.responses.length), [data.responses.length])

  const selectionRef = useRef(new Map<string, Cell>())
  const selectParentRowsRef = useRef<((parent: number, additive: boolean) => void) | null>(null)

  const evaluationData = useMemo(
    () => filterProbabilities(data, minProbability, maxProbability),
    [data, minProbability, maxProbability],
  )
  const parentIds = useMemo(() => data.topics.map(({ id }) =>
    parentTopicIndex(id)), [data.topics])

  const sortTopic = selectedSortTopic ?? 0
  const highlightedSortTopic = usesSortTopic(responseOrder) ? sortTopic : selectedSortTopic

  const showClusters = topicOrder === 'cluster'
  const showParents = topicOrder === 'parent'

  // columns are response indices in the order they should be displayed, optionally filtered by selected prompt groups
  const columns = useMemo<number[]>(() => {
    const clusteredOrder = responseOrder === 'cluster'
      ? data.clustered_response_indices
      : undefined
    const order = clusteredOrder ?? orderResponses(data, d3.range(data.responses.length), responseOrder, sortTopic)
    return order.filter((index) => selectedGroups.length === 0 || selectedGroups.includes(data.responses[index].group))
  }, [data, responseOrder, selectedGroups, sortTopic])

  // rowGroups are topic indices grouped by their parent topic or cluster
  const rowGroups = showParents ? parentIds : showClusters ? data.topic_cluster_ids : undefined

  const isGlobal = heatmapView.endsWith('-global')
  const groupTopics = heatmapView.startsWith('group-')
  const groupName = showParents ? 'Parent topic' : 'Cluster'

  // rows are topic indices in the order they should be displayed, optionally sorted by mean probability
  const rows = useMemo<number[]>(() => {
    const indices = showClusters ? data.clustered_topic_indices : d3.range(data.topics.length)
    const ordered = showParents ? d3.sort(indices, (index) => parentIds[index]) : indices
    const blocks = rowGroups ? Array.from(d3.group(ordered, (index) => rowGroups[index]).values()) : [ordered]
    if (!sortTopicsByMean) return blocks.flat()
    const responses = isGlobal ? allResponses : columns
    return blocks.flatMap((block) => d3.sort(block, (index) => {
      const { mean } = meanProbability(evaluationData.values, [index], responses)
      return Number.isFinite(mean) ? -mean : Infinity
    }))
  }, [data, showClusters, showParents, parentIds, rowGroups, sortTopicsByMean, isGlobal, allResponses, columns, evaluationData])

  const views: { value: HeatmapView; label: string }[] = [
    { value: 'responses', label: 'Individual responses' },
    { value: 'topic-local', label: 'Topic mean by prompt group' },
    { value: 'topic-global', label: 'Topic mean across all prompt groups' },
  ]
  if (rowGroups) views.push(
    { value: 'group-local', label: `${groupName} mean by prompt group` },
    { value: 'group-global', label: `${groupName} mean across all prompt groups` },
  )
  const viewIndex = views.findIndex(({ value }) => value === heatmapView)

  const x = offsets(columns, CELL_WIDTH, (response) => data.responses[response].group)
  const y = offsets(rows, ROW_HEIGHT, (topic) => rowGroups?.[topic] ?? 0)
  const plotWidth = (x.at(-1) ?? -CELL_WIDTH) + CELL_WIDTH
  const plotHeight = (y.at(-1) ?? -ROW_HEIGHT) + ROW_HEIGHT

  useEffect(() => {
    if (!canvasRef.current || !tipRef.current || !tipHeadingRef.current) return
    const canvas = canvasRef.current
    const tip = tipRef.current
    const tipHeading = tipHeadingRef.current
    type Point = { px: number; py: number }
    let drag: { pointerId: number; start: Point; moved: boolean; additive: boolean } | undefined
    const selection = selectionRef.current
    const cellKey = ({ topicIndex, responseIndex }: Cell) => `${topicIndex}:${responseIndex}`
    const isIncluded = ({ topicIndex, responseIndex }: Cell) =>
      Number.isFinite(evaluationData.values[topicIndex][responseIndex])
    for (const [key, cell] of selection) {
      if (!isIncluded(cell)) selection.delete(key)
    }
    const isGroupSelected = (responseIndices: number[]) => {
      let hasIncludedCell = false
      for (const responseIndex of responseIndices) {
        for (const topicIndex of rows) {
          const cell = { topicIndex, responseIndex }
          if (!isIncluded(cell)) continue
          if (!selection.has(cellKey(cell))) return false
          hasIncludedCell = true
        }
      }
      return hasIncludedCell
    }

    const groups = d3.groups(d3.range(columns.length), (index) => data.responses[columns[index]].group)
    const groupLabels = new Map<number, { center: number; width: number }>()
    const showMeans = heatmapView !== 'responses'
    // topicBlocks are arrays of row indices grouped by their parent topic or cluster
    const topicBlocks = groupTopics && rowGroups
      ? d3.groups(d3.range(rows.length), (index) => rowGroups[rows[index]]).map(([, indices]) => indices)
      : rows.map((_, index) => [index])

      const promptBlocks = isGlobal
      ? [{ label: 'All prompt groups', indices: d3.range(columns.length), responses: allResponses }]
      : groups.map(([group, members]) => ({
        label: data.key_groups[group],
        indices: members,
        responses: members.map((index) => columns[index]),
      }))
    // meanTiles are the rectangles representing the mean probabilities for each topic block and prompt group
    const meanTiles = showMeans && columns.length ? topicBlocks.flatMap((indices) => {
      const topic = rows[indices[0]]
      const group = rowGroups?.[topic]
      const label = groupTopics && group !== undefined
        ? showParents ? PARENT_TOPICS[group].label : `Cluster ${group + 1}`
        : data.topics[topic].label
      const top = y[indices[0]]
      const height = y[indices[indices.length - 1]] + ROW_HEIGHT - 1 - top
      const topics = indices.map((index) => rows[index])

      return promptBlocks.map(({ label: prompt, indices, responses }) => {
        const left = x[indices[0]]
        const width = x[indices[indices.length - 1]] + CELL_WIDTH - left
        return { label, prompt, top, height, left, width,
          ...meanProbability(evaluationData.values, topics, responses) }
      })
    }) : []
    type MeanTile = (typeof meanTiles)[number]

    type PlotCell = { rowIndex: number; columnIndex: number }
    type SelectionBounds = { left: number; top: number; right: number; bottom: number }

    const drawRows = (context: CanvasRenderingContext2D) => {
      context.font = LABEL_FONT
      context.textAlign = 'right'
      context.textBaseline = 'middle'
      context.fillStyle = '#212529'

      const selectedTopics = new Set<number>()
      if (showMeans && selection.size) {
        const visibleColumns = new Set(columns)
        for (const { topicIndex, responseIndex } of selection.values()) {
          if (visibleColumns.has(responseIndex)) selectedTopics.add(topicIndex)
        }
      }

      rows.forEach((topic, i) => {
        const rowY = TOP + y[i]
        if (selectedTopics.has(topic)) {
          context.fillStyle = '#ffeb0080'
          context.fillRect(0, rowY, LEFT - 10, ROW_HEIGHT - 1)
        }
        context.fillStyle = '#212529'
        context.font = !showMeans && topic === highlightedSortTopic ? EMPHASIZED_LABEL_FONT : LABEL_FONT
        context.fillText(data.topics[topic].label, LEFT - 12, rowY + ROW_HEIGHT / 2)

        if (rowGroups) {
          context.fillStyle = d3.schemeDark2[rowGroups[topic]]
          context.fillRect(LEFT - 8, rowY, 4, ROW_HEIGHT - 1)
        }

        if (showMeans) return
        columns.forEach((response, columnIndex) => {
          if (!isIncluded({ topicIndex: topic, responseIndex: response })) return
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(LEFT + x[columnIndex], rowY, CELL_WIDTH, ROW_HEIGHT - 1)
          if (selection.has(cellKey({ topicIndex: topic, responseIndex: response }))) {
            context.fillStyle = '#ffeb0080'
            context.fillRect(LEFT + x[columnIndex], rowY, CELL_WIDTH, ROW_HEIGHT - 1)
            context.strokeStyle = '#dbad00'
            context.lineWidth = 0.5
            context.strokeRect(LEFT + x[columnIndex] + 0.5, rowY + 0.5, CELL_WIDTH - 1, ROW_HEIGHT - 2)
          }
        })
      })
    }

    const drawMeans = (context: CanvasRenderingContext2D, activeMean?: MeanTile) => {
      meanTiles.forEach((tile) => {
        const { left, top, width, height, mean } = tile
        context.fillStyle = color(mean)
        context.fillRect(LEFT + left, TOP + top, width, height)
        const label = meanLabel(mean)
        context.font = LABEL_FONT
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillStyle = mean >= 0.6 ? '#fff' : '#212529'
        if (width >= context.measureText(label).width + 4) {
          context.fillText(label, LEFT + left + width / 2, TOP + top + height / 2)
        }
      })
      if (activeMean) {
        context.strokeStyle = '#212529'
        context.lineWidth = 1
        context.strokeRect(LEFT + activeMean.left + 0.5, TOP + activeMean.top + 0.5, activeMean.width - 1, activeMean.height - 1)
      }
    }

    const drawGroupLabels = (context: CanvasRenderingContext2D) => {
      context.font = LABEL_FONT
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.fillStyle = '#000'

      groups.forEach(([group, members]) => {
        const center = (x[members[0]] + x[members[members.length - 1]] + CELL_WIDTH) / 2

        const label = data.key_groups[group]
        const fullySelected = !showMeans && isGroupSelected(members.map((index) => columns[index]))
        context.font = fullySelected ? EMPHASIZED_LABEL_FONT : LABEL_FONT
        groupLabels.set(group, { center, width: context.measureText(label).width })
        context.fillText(label, LEFT + center, TOP - 8)
      })
    }

    const draw = (active?: PlotCell, preview?: SelectionBounds, activeMean?: MeanTile) => {
      drawCanvas(canvas, LEFT + plotWidth + RIGHT, TOP + plotHeight + 10, (context) => {
        drawRows(context)
        drawMeans(context, activeMean)
        drawGroupLabels(context)
        if (active) {
          const cellX = LEFT + x[active.columnIndex]
          const cellY = TOP + y[active.rowIndex]
          context.strokeStyle = '#212529'
          context.lineWidth = 1
          context.strokeRect(LEFT, cellY, plotWidth, ROW_HEIGHT - 1)
          context.strokeRect(cellX, TOP, CELL_WIDTH, plotHeight)
          context.lineWidth = 2.5
          context.strokeRect(cellX, cellY, CELL_WIDTH, ROW_HEIGHT - 1)
        }
        if (preview) {
          const { left, top, right, bottom } = preview
          context.fillStyle = '#ffeb0040'
          context.strokeStyle = '#dbad00'
          context.strokeRect(LEFT + left, TOP + top, right - left, bottom - top)
        }
      })
    }

    draw()
    tip.style.display = 'none'

    const hideHover = () => {
      draw()
      tip.style.display = 'none'
    }

    const pointerPosition = (event: MouseEvent) => {
      const bounds = canvas.getBoundingClientRect()
      const scaleX = (LEFT + plotWidth + RIGHT) / bounds.width
      const scaleY = (TOP + plotHeight + 10) / bounds.height
      // pointer position relative to the heatmap (not the canvas)
      const px = (event.clientX - bounds.left) * scaleX - LEFT
      const py = (event.clientY - bounds.top) * scaleY - TOP
      return { px, py }
    }

    const highlightCells = (topicIndices: number[], responseIndices: number[], additive: boolean): void => {
      if (!topicIndices.length || !responseIndices.length) return
      if (!additive) selection.clear()
      for (const topicIndex of topicIndices) {
        for (const responseIndex of responseIndices) {
          const cell = { topicIndex, responseIndex }
          if (isIncluded(cell)) selection.set(cellKey(cell), cell)
        }
      }
      hideHover()
    }

    const highlightTopicRow = (event: MouseEvent): void => {
      if (showMeans) return
      const { px, py } = pointerPosition(event)
      if (event.button !== 0 || px >= 0 || py < 0 || py >= plotHeight) return
      const row = indexAt(y, py)
      if (py < y[row] + ROW_HEIGHT - 1) highlightCells([rows[row]], columns, event.metaKey || event.ctrlKey)
    }

    const highlightKeyGroup = (event: MouseEvent): void => {
      if (showMeans) return
      const { px, py } = pointerPosition(event)
      if (event.button !== 0 || py < -23 || py > -4) return
      const group = [...groupLabels].filter(([, { center, width }]) => Math.abs(px - center) <= width / 2 + 4)
        .sort(([, a], [, b]) => Math.abs(px - a.center) - Math.abs(px - b.center))[0]?.[0]
      if (group === undefined) return
      const groupColumns = columns.filter((index) => data.responses[index].group === group)
      const fullySelected = isGroupSelected(groupColumns)
      if (fullySelected) {
        for (const responseIndex of groupColumns) {
          for (const topicIndex of rows) {
            selection.delete(cellKey({ topicIndex, responseIndex }))
          }
        }
        hideHover()
        return
      }
      highlightCells(rows, groupColumns, event.metaKey || event.ctrlKey)
    }

    const cellAt = (event: PointerEvent) => {
      const { px, py } = pointerPosition(event)
      // find the row and col indices of the hovered cell
      const rowIndex = indexAt(y, py)
      const columnIndex = indexAt(x, px)
      // check if the pointer is actually inside the hovered cell
      if (!(px >= 0 && py >= 0 && px < plotWidth && py < plotHeight && px < x[columnIndex] + CELL_WIDTH && py < y[rowIndex] + ROW_HEIGHT - 1)) {
        return null
      }
      const cell = { rowIndex, columnIndex, topicIndex: rows[rowIndex], responseIndex: columns[columnIndex] }
      return isIncluded(cell) ? cell : null
    }

    const selectionBounds = (start: Point, end: Point) => {
      const px = Math.max(0, Math.min(plotWidth, end.px))
      const py = Math.max(0, Math.min(plotHeight, end.py))
      return {
        left: Math.min(start.px, px), right: Math.max(start.px, px),
        top: Math.min(start.py, py), bottom: Math.max(start.py, py),
      }
    }

    const startSelection = (event: PointerEvent) => {
      if (showMeans) return
      if (event.button !== 0 || drag) return
      const position = pointerPosition(event)
      if (position.px < 0 && position.py >= 0 && position.py < plotHeight) {
        const row = indexAt(y, position.py)
        if (position.py < y[row] + ROW_HEIGHT - 1) setSortTopic(rows[row])
        return
      }
      if (position.px < 0 || position.py < 0 || position.px >= plotWidth || position.py >= plotHeight) return
      drag = {
        pointerId: event.pointerId, start: position, moved: false,
        additive: event.metaKey || event.ctrlKey,
      }
      canvas.setPointerCapture(event.pointerId)
    }

    const finishSelection = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return
      const { start, moved, additive } = drag
      drag = undefined
      if (!moved) {
        const cell = cellAt(event)
        if (cell) {
          const { topicIndex, responseIndex } = cell
          if (additive) {
            const key = cellKey(cell)
            if (!selection.delete(key)) selection.set(key, { topicIndex, responseIndex })
          } else if (selection.has(cellKey(cell))) {
            const visibleColumns = new Set(columns)
            setSelectionDetails({ cells: [...selection.values()].filter((item) => visibleColumns.has(item.responseIndex)) })
          } else if (selection.size) {
            selection.clear()
          } else {
            setSelectedCell({ topicIndex, responseIndex })
          }
        }
        hideHover()
        return
      }

      const { left, right, top, bottom } = selectionBounds(start, pointerPosition(event))
      const selectedColumns = columns.filter((_, index) => x[index] <= right && x[index] + CELL_WIDTH > left)
      const selectedRows = rows.filter((_, index) => y[index] <= bottom && y[index] + ROW_HEIGHT - 1 > top)
      highlightCells(selectedRows, selectedColumns, additive)
    }

    const cancelSelection = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return
      drag = undefined
      hideHover()
    }

    const clearSelection = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('dialog[open]')) return
      drag = undefined
      selection.clear()
      hideHover()
    }

    const setTooltipContent = (label: string, context: string, value: string, details?: string | null) => {
      const heading = document.createElement('strong')
      heading.textContent = label
      const subtitle = document.createElement('small')
      subtitle.textContent = context
      const metric = document.createElement('span')
      metric.className = 'tooltip-value'
      metric.textContent = value
      tipHeading.replaceChildren(heading, subtitle, metric)
      setTooltipSentence(details || null)
    }

    const positionTooltip = (left: number, top: number, flip: boolean) => {
      tip.style.display = 'block'
      tip.style.left = `${left}px`
      tip.style.top = `${top}px`
      tip.style.transform = flip ? 'translateX(-100%)' : 'none'
    }

    const showHover = (event: PointerEvent) => {
      if (showMeans) {
        const { px, py } = pointerPosition(event)
        const tile = meanTiles.find(({ left, top, width, height }) =>
          px >= left && px < left + width && py >= top && py < top + height)
        if (!tile) {
          hideHover()
          return
        }
        draw(undefined, undefined, tile)
        positionTooltip(LEFT + px, TOP + py + 16, px > plotWidth / 2)
        setTooltipContent(tile.label, tile.prompt, `Mean ${tile.mean}`,
          `${tile.count} of ${tile.totalCells} cells in range`)
        return
      }
      if (drag) {
        if (drag.pointerId !== event.pointerId) return
        const end = pointerPosition(event)
        drag.moved ||= Math.hypot(end.px - drag.start.px, end.py - drag.start.py) >= 3
        if (drag.moved) {
          tip.style.display = 'none'
          draw(undefined, selectionBounds(drag.start, end))
        }
        return
      }
      const cell = cellAt(event)
      if (cell === null) {
        hideHover()
        return
      }

      const { rowIndex, columnIndex, topicIndex, responseIndex } = cell
      const topic = data.topics[topicIndex]
      const response = data.responses[responseIndex]
      const sentence = data.sentences?.[topicIndex][responseIndex]
      // redraws the heatmap and outlines the hovered cell
      draw({ rowIndex, columnIndex })

      const flip = x[columnIndex] > plotWidth / 2
      positionTooltip(
        LEFT + x[columnIndex] + (flip ? -10 : CELL_WIDTH + 10),
        TOP + y[rowIndex] + ROW_HEIGHT + 6,
        flip,
      )

      setTooltipContent(topic.label, `${response.id} · ${data.key_groups[response.group]}`,
        `Probability ${prob_format(data.values[topicIndex][responseIndex])}`, sentence)
    }

    // Redraw the canvas when the device pixel ratio changes.
    const currentResolution = () => {
      return window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    }

    let resolutionQuery = currentResolution()

    const handleResolutionChange = () => {
      const nextResolution = currentResolution()
      if (nextResolution.media === resolutionQuery.media) return

      // Watch the new ratio so subsequent zoom changes also trigger a redraw.
      resolutionQuery.removeEventListener('change', handleResolutionChange)
      resolutionQuery = nextResolution
      resolutionQuery.addEventListener('change', handleResolutionChange)
      hideHover()
    }

    const listeners = new AbortController()
    const listenerOptions = { signal: listeners.signal }
    resolutionQuery.addEventListener('change', handleResolutionChange)
    window.addEventListener('resize', handleResolutionChange, listenerOptions)
    selectParentRowsRef.current = (parent, additive) => {
      highlightCells(rows.filter((topic) => parentIds[topic] === parent), columns, additive)
    }
    window.addEventListener('keydown', clearSelection, listenerOptions)
    canvas.addEventListener('pointermove', showHover, listenerOptions)
    canvas.addEventListener('pointerleave', hideHover, listenerOptions)
    canvas.addEventListener('pointerdown', startSelection, listenerOptions)
    canvas.addEventListener('pointerup', finishSelection, listenerOptions)
    canvas.addEventListener('dblclick', highlightTopicRow, listenerOptions)
    canvas.addEventListener('click', highlightKeyGroup, listenerOptions)
    canvas.addEventListener('lostpointercapture', cancelSelection, listenerOptions)

    return () => {
      listeners.abort()
      resolutionQuery.removeEventListener('change', handleResolutionChange)

      selectParentRowsRef.current = null

    }

  }, [data, evaluationData, rows, columns, x, y, plotWidth, plotHeight, rowGroups, parentIds, highlightedSortTopic, heatmapView, groupTopics, isGlobal, allResponses, showParents])

  return (
    <>
      <div className="heatmap-controls">
        <label>
          <span id="topic-order-label">Topic order</span>
          <select
            aria-labelledby="topic-order-label"
            value={topicOrder}
            onChange={(event) => {
              const order = event.currentTarget.value
              setTopicOrder(order)
              if (order === 'id') {
                if (heatmapView === 'group-local') setHeatmapView('topic-local')
                if (heatmapView === 'group-global') setHeatmapView('topic-global')
              }
            }}
          >
            <option value="id">Topic ID</option>
            <option value="parent">Parent topics</option>
            <option value="cluster">Global hierarchical clustering</option>
          </select>
        </label>
        <label>
          <span>Topic sort</span>
          <select disabled={groupTopics} value={sortTopicsByMean ? 'mean' : 'default'}
            onChange={(event) => setSortTopicsByMean(event.currentTarget.value === 'mean')}>
            <option value="default">Default order</option>
            <option value="mean">Mean probability (high to low)</option>
          </select>
        </label>
        <label>
          <span id="response-order-label">Response order</span>
          <select
            aria-labelledby="response-order-label"
            className="response-order-menu"
            value={responseOrder}
            onChange={(event) => setResponseOrder(event.currentTarget.value)}
          >
            <option value="original">Response ID</option>
            <option value="cluster" disabled={!data.clustered_response_indices}>
              {data.clustered_response_indices ? 'Hier. cluster within group' : 'Hier. cluster within group (unavailable)'}
            </option>
            <ResponseOrderOptions hasPredictions={data.responses.some((response) => response.predictions?.length)} />
          </select>
        </label>
        {usesSortTopic(responseOrder) && <SortTopicSelect value={sortTopic} onChange={setSortTopic}
          topics={data.topics.map(({ label }, index) => ({ index, label }))} />}
        <div className="prompt-groups">
          <span id="prompt-groups-label">Prompt groups</span>
          <details>
            <summary aria-labelledby="prompt-groups-label prompt-groups-selection">
              <span id="prompt-groups-selection">
                {selectedGroups.length === 0 ? 'All' : `${selectedGroups.length} selected`}
              </span>
            </summary>
            <div className="prompt-groups-options">
              {data.key_groups.map((group, index) => (
                <label key={index}>
                  <input
                    type="checkbox"
                    checked={selectedGroups.includes(index)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked
                      setSelectedGroups((current) => checked
                        ? [...current, index]
                        : current.filter((selected) => selected !== index))
                    }}
                  />
                  {group}
                </label>
              ))}
              <button type="button" disabled={selectedGroups.length === 0} onClick={() => setSelectedGroups([])}>
                Clear selection
              </button>
            </div>
          </details>
        </div>
      </div>
      <div className="heatmap-slider-controls">
        <label className="heatmap-view-control">
          <span>Heatmap view</span>
          <input className="heatmap-view-slider" type="range" min={0} max={views.length - 1} step={1}
            value={viewIndex} aria-label="Heatmap view" aria-valuetext={views[viewIndex].label}
            onChange={(event) => {
              setHeatmapView(views[event.currentTarget.valueAsNumber].value)
              setSelectedCell(null)
              setSelectionDetails(null)
            }} />
          <output>{views[viewIndex].label}</output>
        </label>
        <div className="position-range" role="group" aria-label="Heatmap probability range">
          <span>Probability range</span>
          <div className="position-range-track" style={{
            background: `linear-gradient(to right, #dce6f0 ${minProbability * 100}%, #1682f5 ${minProbability * 100}% ${maxProbability * 100}%, #dce6f0 ${maxProbability * 100}%)`,
          }}>
            <input type="range" min={0} max={1} step={0.01} value={minProbability} aria-label="Minimum probability"
              onChange={(event) => setProbabilityRange([Math.min(event.currentTarget.valueAsNumber, maxProbability), maxProbability])} />
            <input type="range" min={0} max={1} step={0.01} value={maxProbability} aria-label="Maximum probability"
              onChange={(event) => setProbabilityRange([minProbability, Math.max(event.currentTarget.valueAsNumber, minProbability)])} />
          </div>
          <strong>{minProbability.toFixed(2)}–{maxProbability.toFixed(2)}</strong>
        </div>
      </div>
      {showParents && (
        <ul className="position-legend heatmap-parent-legend" aria-label="Select parent topic rows">
          {PARENT_TOPICS.map(({ label }, index) => parentIds.includes(index) && (
            <li key={label}>
              <button type="button" disabled={columns.length === 0}
                onClick={(event) => selectParentRowsRef.current?.(index, event.metaKey || event.ctrlKey)}>
                <span aria-hidden="true" style={{ background: d3.schemeDark2[index] }} />{label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="heatmap">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={heatmapView === 'responses'
            ? 'Heatmap. Drag to select cells, double-click a topic label to select its row, or click a key group label to select its block. Hold Command or Ctrl to add to the selection. Click a selected cell to open selected sentences.'
            : `Heatmap. ${views[viewIndex].label}`}
        />
        <div ref={tipRef} className="tooltip canvas-tooltip" role="tooltip">
          <div ref={tipHeadingRef} className="canvas-tooltip-heading" />
          {tooltipSentence && <div className="tooltip-text markdown-text"><MarkdownText text={tooltipSentence} /></div>}
        </div>
      </div>
      {selectedCell && (
        <CellDetails data={evaluationData} similarityData={data} cell={selectedCell} onClose={() => setSelectedCell(null)}
          onCompareResponses={(indices) => {
            const cells = indices.flatMap((responseIndex) => data.topics.map((_, topicIndex) => ({ topicIndex, responseIndex })))
            setSelectedCell(null)
            setSelectionDetails({ cells, compareResponses: true })
          }} />
      )}
      {selectionDetails && (
        <SelectionDetails data={selectionDetails.compareResponses ? data : evaluationData} cells={selectionDetails.cells}
          onClose={() => setSelectionDetails(null)} />
      )}
    </>
  )
}
