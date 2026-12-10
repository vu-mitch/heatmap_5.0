import type { ElementContent, Root, RootContent, Text } from 'hast'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { wordPattern } from '../lib/topic_terms.ts'

type SourceRange = { start: number; end: number }
type MarkdownTextProps = {
  text: string
  ranges?: readonly SourceRange[]
  renderRange?: (index: number, content: ReactNode, first: boolean) => ReactNode
  terms?: ReadonlySet<string>
  inline?: boolean
}

const previewInlineTags = new Set(['br', 'code', 'del', 'em', 'img', 'span', 'strong', 'sup'])

function highlightTerms(value: string, terms?: ReadonlySet<string>): ElementContent[] {
  if (!terms?.size) return [{ type: 'text', value }]
  return value.split(wordPattern).map((part, index) => {
    const text: Text = { type: 'text', value: part }
    return index % 2 && terms.has(part.toLowerCase())
      ? { type: 'element', tagName: 'mark', properties: { className: ['cell-term-highlight'] }, children: [text] }
      : text
  })
}

function decorateMarkdown(
  root: Root,
  { text, ranges = [], renderRange, terms, inline = false }: MarkdownTextProps,
) {
  const seenRanges = new Set<number>()

  const decorateText = ({ value, position }: Text): ElementContent[] => {
    const start = position?.start.offset
    const end = position?.end.offset
    if (!renderRange || start === undefined || end === undefined) return highlightTerms(value, terms)

    // Markdown entities, escapes and indentation can change the displayed length.
    const exactOffset = text.slice(start, end).indexOf(value)
    const sourceOffset = exactOffset < 0 ? start : start + exactOffset
    const fragments: ElementContent[] = []
    let cursor = 0

    ranges.forEach((range, index) => {
      if (range.end <= start || range.start >= end) return
      const left = Math.max(cursor, range.start - sourceOffset)
      const right = range.end >= end ? value.length : Math.min(value.length, range.end - sourceOffset)
      if (right <= left) return

      if (left > cursor) fragments.push(...highlightTerms(value.slice(cursor, left), terms))
      fragments.push({
        type: 'element',
        tagName: 'span',
        properties: { dataRangeIndex: index, dataRangeFirst: seenRanges.has(index) ? 'no' : 'yes' },
        children: highlightTerms(value.slice(left, right), terms),
      })
      seenRanges.add(index)
      cursor = right
    })

    if (cursor < value.length) fragments.push(...highlightTerms(value.slice(cursor), terms))
    return fragments
  }

  const decorateNode = (node: ElementContent): ElementContent[] => {
    if (node.type === 'text') return decorateText(node)
    if (node.type === 'element') {
      node.children = node.children.flatMap(decorateNode)
      if (inline && !previewInlineTags.has(node.tagName)) {
        node.tagName = 'span'
        node.properties = {}
        node.children.push({ type: 'text', value: ' ' })
      }
    }
    return [node]
  }

  root.children = root.children.flatMap<RootContent>((node) =>
    node.type === 'doctype' ? [node] : decorateNode(node))
}

export function MarkdownText(props: MarkdownTextProps) {
  const { text, renderRange } = props
  const decorate = () => (root: Root) => decorateMarkdown(root, props)

  return (
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[decorate]} skipHtml components={{
      span({ node, children }) {
        const index = node?.properties.dataRangeIndex
        return typeof index === 'number' && renderRange
          ? renderRange(index, children, node?.properties.dataRangeFirst === 'yes')
          : <span>{children}</span>
      },
    }}>{text}</Markdown>
  )
}
