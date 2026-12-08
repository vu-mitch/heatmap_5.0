import { MarkdownText } from './markdown_text'
import { PARENT_TOPICS, parentTopicIndex } from './parent_topics'
// Topic labels beside each row of probabilities.
import * as d3 from 'd3'
import { useEffect, useMemo, useRef, useState } from 'react'
import { drawCanvas } from './canvas'
import { orderResponses, ResponseOrderOptions, SortTopicSelect, usesSortTopic } from './response_order'
import { CellDetails, SelectionDetails, type Cell } from './cell_details'
import { color, prob_format, type Data } from './load_data'

const LEFT = 255
const TOP = 28 // Leave room for group titles above the first row.
const RIGHT = 70
const ROW = 16
const GAP = 6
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

// find index of last starting position that is <= position, or 0 if negative
// necessary since we deal with blocks
const indexAt = (positions: number[], position: number) =>
  Math.max(0, d3.bisectRight(positions, position) - 1)

export function Heatmap({ data }: { data: Data }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const tipHeadingRef = useRef<HTMLDivElement>(null)
  const [tooltipSentence, setTooltipSentence] = useState<string | null>(null)
  const selectionRef = useRef(new Map<string, Cell>())
  const selectParentRowsRef = useRef<((parent: number, additive: boolean) => void) | null>(null)
  const [selectedCell, setSelectedCell] = useState<Cell | null>(null)
  const [selectionDetails, setSelectionDetails] = useState<{ cells: Cell[]; compareResponses?: boolean } | null>(null)
  // filter option
  const [selectedGroups, setSelectedGroups] = useState<number[]>([])
  const [[minProbability, maxProbability], setProbabilityRange] = useState<[number, number]>([0, 1])
  const evaluationData = useMemo(() => {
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
  }, [data, minProbability, maxProbability])
  
  const CELL = 8
  const [topicOrder, setTopicOrder] = useState('id')
  const [sortTopicsByMean, setSortTopicsByMean] = useState(false)
  const [heatmapView, setHeatmapView] = useState<HeatmapView>('responses')
  const [responseOrder, setResponseOrder] = useState('original')
  const [selectedSortTopic, setSortTopic] = useState<number | null>(null)
  const sortTopic = selectedSortTopic ?? 0
  const highlightedSortTopic = usesSortTopic(responseOrder) ? sortTopic : selectedSortTopic
  const showClusters = topicOrder === 'cluster'
  const showParents = topicOrder === 'parent'
  const parentIds = useMemo(() => data.topics.map(({ id }) =>
    parentTopicIndex(id)), [data.topics])
  const rowGroups = showParents ? parentIds : showClusters ? data.topic_cluster_ids : undefined
  const columns = useMemo(() => {
    const clusteredOrder = responseOrder === 'cluster'
      ? data.clustered_response_indices
      : undefined
    const order = clusteredOrder ?? orderResponses(data, d3.range(data.responses.length), responseOrder, sortTopic)
    return order.filter((index) => selectedGroups.length === 0 || selectedGroups.includes(data.responses[index].group))
  }, [data, responseOrder, selectedGroups, sortTopic])
  const isGlobal = heatmapView.endsWith('-global')
  const groupTopics = heatmapView.startsWith('group-')
  const groupName = showParents ? 'Parent topic' : 'Cluster'
  const allResponses = useMemo(() => d3.range(data.responses.length), [data.responses.length])
  const rows = useMemo(() => {
    const indices = showClusters ? data.clustered_topic_indices : d3.range(data.topics.length)
    const ordered = showParents ? d3.sort(indices, (index) => parentIds[index]) : indices
    const blocks = rowGroups ? d3.groups(ordered, (index) => rowGroups[index]).map(([, block]) => block) : [ordered]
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
  
  const x = offsets(columns, CELL, (response) => data.responses[response].group)
  const y = offsets(rows, ROW, (topic) => rowGroups?.[topic] ?? 0)
  const plotWidth = (x.at(-1) ?? -CELL) + CELL
  const plotHeight = (y.at(-1) ?? -ROW) + ROW

  useEffect(() => {
    const canvas = canvasRef.current
    const tip = tipRef.current
    const tipHeading = tipHeadingRef.current
    if (canvas === null || tip === null || tipHeading === null) return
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

    // column blocks for group titles
    // filter: columns already filtered by selectedGroups    
    // items: [0, [{ col_idx: 0, group: 0 }, /* ... */ { col_idx: 29, group: 0 }]],
    const items = columns.map((response, col_idx) => {
      return {
        col_idx: col_idx,
        group: data.responses[response].group,
      }
    })
    const groups = d3.groups(items, item => item.group)
    const groupLabels = new Map<number, { center: number; width: number }>()
    const showMeans = heatmapView !== 'responses'
    const topicBlocks = groupTopics && rowGroups
      ? d3.groups(d3.range(rows.length), (index) => rowGroups[rows[index]]).map(([, indices]) => indices)
      : rows.map((_, index) => [index])
    const promptBlocks = isGlobal
      ? [{ label: 'All prompt groups', indices: d3.range(columns.length), responses: allResponses }]
      : groups.map(([group, members]) => ({
        label: data.key_groups[group],
        indices: members.map(({ col_idx }) => col_idx),
        responses: members.map(({ col_idx }) => columns[col_idx]),
      }))
    const meanTiles = showMeans && columns.length ? topicBlocks.flatMap((indices) => {
      const topic = rows[indices[0]]
      const group = rowGroups?.[topic]
      const label = groupTopics && group !== undefined
        ? showParents ? PARENT_TOPICS[group].label : `Cluster ${group + 1}`
        : data.topics[topic].label
      const top = y[indices[0]]
      const height = y[indices[indices.length - 1]] + ROW - 1 - top
      const topics = indices.map((index) => rows[index])
      return promptBlocks.map(({ label: prompt, indices, responses }) => {
        const left = x[indices[0]]
        const width = x[indices[indices.length - 1]] + CELL - left
        return { label, prompt, top, height, left, width,
          ...meanProbability(evaluationData.values, topics, responses) }
      })
    }) : []
    type MeanTile = (typeof meanTiles)[number]

    // allow drawing with an optional hovered cell
    function draw(active?: { i: number; col_idx: number }, preview?: { left: number; top: number; right: number; bottom: number }, activeMean?: MeanTile) {
      const canv = canvasRef.current
      if (canv === null) return

    drawCanvas(canv, LEFT + plotWidth + RIGHT, TOP + plotHeight + 10, (context) => {
      context.font = '11px system-ui, sans-serif'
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
          context.fillRect(0, rowY, LEFT - 10, ROW - 1)
        }
        context.fillStyle = '#212529'
        context.font = !showMeans && topic === highlightedSortTopic ? '700 11px system-ui, sans-serif' : '11px system-ui, sans-serif'
        context.fillText(data.topics[topic].label, LEFT - 12, rowY + ROW / 2)

        if (rowGroups) {
          context.fillStyle = d3.schemeDark2[rowGroups[topic]]
          context.fillRect(LEFT - 8, rowY, 4, ROW - 1)
        }

        if (showMeans) return
        columns.forEach((response, col_idx) => {
          if (!isIncluded({ topicIndex: topic, responseIndex: response })) return
          context.fillStyle = color(data.values[topic][response])
          context.fillRect(LEFT + x[col_idx], rowY, CELL, ROW - 1)
          if (selection.has(cellKey({ topicIndex: topic, responseIndex: response }))) {
            context.fillStyle = '#ffeb0080'
            context.fillRect(LEFT + x[col_idx], rowY, CELL, ROW - 1)
            context.strokeStyle = '#dbad00'
            context.lineWidth = 0.5
            context.strokeRect(LEFT + x[col_idx] + 0.5, rowY + 0.5, CELL - 1, ROW - 2)
          }
        })
      })

      meanTiles.forEach((tile) => {
        const { left, top, width, height, mean } = tile
        context.fillStyle = color(mean)
        context.fillRect(LEFT + left, TOP + top, width, height)
        const label = meanLabel(mean)
        context.font = '11px system-ui, sans-serif'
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
      
      // group titles above the heatmap
      context.font = '11px system-ui, sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.fillStyle = '#000'

      groups.forEach(([group, members]) => {
        const center = (x[members[0].col_idx] + x[members[members.length - 1].col_idx] + CELL) / 2
        
        const label = data.key_groups[group]
        const fullySelected = !showMeans && isGroupSelected(members.map(({ col_idx }) => columns[col_idx]))
        context.font = fullySelected ? '700 11px system-ui, sans-serif' : '11px system-ui, sans-serif'
        groupLabels.set(group, { center, width: context.measureText(label).width })
        context.fillText(label, LEFT + center, TOP - 8)
      })
      
      if (active) {
        const cellX = LEFT + x[active.col_idx]
        const cellY = TOP + y[active.i]
        context.strokeStyle = '#212529'
        context.lineWidth = 1
        context.strokeRect(LEFT, cellY, plotWidth, ROW - 1)
        context.strokeRect(cellX, TOP, CELL, plotHeight)
        context.lineWidth = 2.5
        context.strokeRect(cellX, cellY, CELL, ROW - 1)
      }
      if (preview) {
        const { left, top, right, bottom } = preview
        context.fillStyle = '#ffeb0040'
        context.strokeStyle = '#dbad00'
        context.strokeRect(LEFT + left, TOP + top, right - left, bottom - top)
      }
    })
  }
  // draw initial heatmap without any hovered cell
  draw()
  tip.style.display = 'none'

  function hideHover() {
    draw()
    const tip = tipRef.current
    if (tip !== null) tip.style.display = 'none'
  }

  function pointerPosition(event: MouseEvent) {
    if (!canvas) throw new Error('Heatmap canvas is unavailable')
    const bounds = canvas.getBoundingClientRect()
    const scaleX = (LEFT + plotWidth + RIGHT) / bounds.width
    const scaleY = (TOP + plotHeight + 10) / bounds.height
    // pointer position relative to the heatmap (not the canvas)
    const px = (event.clientX - bounds.left) * scaleX - LEFT
    const py = (event.clientY - bounds.top) * scaleY - TOP
    return { px, py }
  }

  function highlightCells(topicIndices: number[], responseIndices: number[], additive: boolean) {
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

  function highlightTopicRow(event: MouseEvent) {
    if (showMeans) return
    const { px, py } = pointerPosition(event)
    if (event.button !== 0 || px >= 0 || py < 0 || py >= plotHeight) return
    const row = indexAt(y, py)
    if (py < y[row] + ROW - 1) highlightCells([rows[row]], columns, event.metaKey || event.ctrlKey)
  }

  function highlightKeyGroup(event: MouseEvent) {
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

  function cellAt(event: PointerEvent) {
    const { px, py } = pointerPosition(event)
    // find the row and col indices of the hovered cell
    const row_idx = indexAt(y, py)
    const col_idx = indexAt(x, px)
    // check if the pointer is actually inside the hovered cell
    if (!(px >= 0 && py >= 0 && px < plotWidth && py < plotHeight && px < x[col_idx] + CELL && py < y[row_idx] + ROW - 1)) {
      return null
    }
    const cell = { row_idx, col_idx, topicIndex: rows[row_idx], responseIndex: columns[col_idx] }
    return isIncluded(cell) ? cell : null
  }

  function selectionBounds(start: Point, end: Point) {
    const px = Math.max(0, Math.min(plotWidth, end.px))
    const py = Math.max(0, Math.min(plotHeight, end.py))
    return {
      left: Math.min(start.px, px), right: Math.max(start.px, px),
      top: Math.min(start.py, py), bottom: Math.max(start.py, py),
    }
  }

  function startSelection(event: PointerEvent) {
    if (showMeans) return
    if (event.button !== 0 || drag) return
    const position = pointerPosition(event)
    if (position.px < 0 && position.py >= 0 && position.py < plotHeight) {
      const row = indexAt(y, position.py)
      if (position.py < y[row] + ROW - 1) setSortTopic(rows[row])
      return
    }
    if (position.px < 0 || position.py < 0 || position.px >= plotWidth || position.py >= plotHeight) return
    drag = {
      pointerId: event.pointerId, start: position, moved: false,
      additive: event.metaKey || event.ctrlKey,
    }
    canvas?.setPointerCapture(event.pointerId)
  }

  function finishSelection(event: PointerEvent) {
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
    const selectedColumns = columns.filter((_, index) => x[index] <= right && x[index] + CELL > left)
    const selectedRows = rows.filter((_, index) => y[index] <= bottom && y[index] + ROW - 1 > top)
    highlightCells(selectedRows, selectedColumns, additive)
  }

  function cancelSelection(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return
    drag = undefined
    hideHover()
  }

  function clearSelection(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    if (document.querySelector('dialog[open]')) return
    drag = undefined
    selection.clear()
    hideHover()
  }

  function setTooltipContent(tipHeading: HTMLDivElement, label: string, context: string, value: string, details?: string | null) {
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

  function showHover(event: PointerEvent) {
    const tip = tipRef.current
    if (tip === null) return
    if (showMeans) {
      const { px, py } = pointerPosition(event)
      const tile = meanTiles.find(({ left, top, width, height }) =>
        px >= left && px < left + width && py >= top && py < top + height)
      if (!tile) {
        hideHover()
        return
      }
      draw(undefined, undefined, tile)
      tip.style.display = 'block'
      tip.style.left = `${LEFT + px}px`
      tip.style.top = `${TOP + py + 16}px`
      tip.style.transform = px > plotWidth / 2 ? 'translateX(-100%)' : 'none'
      setTooltipContent(tipHeading!, tile.label, tile.prompt, `Mean ${tile.mean}`,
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

    const { row_idx, col_idx, topicIndex, responseIndex } = cell
    const topic = data.topics[topicIndex]
    const response = data.responses[responseIndex]
    const sentence = data.sentences?.[topicIndex][responseIndex]
    // redraws the heatmap and outlines the hovered cell
    draw({ i: row_idx, col_idx })

    // puts the tooltip on the left or right depending 
    // on which half of the plot the cell is
    const flip = x[col_idx] > plotWidth / 2
    tip.style.display = 'block'
    tip.style.left = `${LEFT + x[col_idx] + (flip ? -10 : CELL + 10)}px`
    tip.style.top = `${TOP + y[row_idx] + ROW + 6}px`
    tip.style.transform = flip ? 'translateX(-100%)' : 'none'

    setTooltipContent(tipHeading!, topic.label, `${response.id} · ${data.key_groups[response.group]}`,
      `Probability ${prob_format(data.values[topicIndex][responseIndex])}`, sentence)
  }

  // redraw the heatmap when the device pixel ratio changes (e.g. zooming in/out)
  // magnifying page vs pinching on trackpad lol
  function currentResolution() {
    return window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
  }

  let resolutionQuery = currentResolution()

  function handleResolutionChange() {
    const nextResolution = currentResolution()
    if (nextResolution.media === resolutionQuery.media) return

    // Watch the new ratio so subsequent zoom changes also trigger a redraw.
    resolutionQuery.removeEventListener('change', handleResolutionChange)
    resolutionQuery = nextResolution
    resolutionQuery.addEventListener('change', handleResolutionChange)
    hideHover()
  }

  resolutionQuery.addEventListener('change', handleResolutionChange)
  window.addEventListener('resize', handleResolutionChange)
  selectParentRowsRef.current = (parent, additive) => {
    highlightCells(rows.filter((topic) => parentIds[topic] === parent), columns, additive)
  }
  window.addEventListener('keydown', clearSelection)
  canvas.addEventListener('pointermove', showHover)
  canvas.addEventListener('pointerleave', hideHover)
  canvas.addEventListener('pointerdown', startSelection)
  canvas.addEventListener('pointerup', finishSelection)
  canvas.addEventListener('dblclick', highlightTopicRow)
  canvas.addEventListener('click', highlightKeyGroup)
  canvas.addEventListener('lostpointercapture', cancelSelection)
  
  return () => {
    resolutionQuery.removeEventListener('change', handleResolutionChange)
    window.removeEventListener('resize', handleResolutionChange)
    selectParentRowsRef.current = null
    window.removeEventListener('keydown', clearSelection)
    canvas.removeEventListener('pointermove', showHover)
    canvas.removeEventListener('pointerleave', hideHover)
    canvas.removeEventListener('pointerdown', startSelection)
    canvas.removeEventListener('pointerup', finishSelection)
    canvas.removeEventListener('dblclick', highlightTopicRow)
    canvas.removeEventListener('click', highlightKeyGroup)
    canvas.removeEventListener('lostpointercapture', cancelSelection)
  }

  }, [data, evaluationData, rows, columns, x, y, CELL, plotWidth, plotHeight, rowGroups, parentIds, highlightedSortTopic, heatmapView, groupTopics, isGlobal, allResponses, showParents])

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
