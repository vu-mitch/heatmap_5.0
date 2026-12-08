import type { ElementContent, Root, RootContent } from 'hast'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { wordPattern } from './topic_terms'

type Range = { start: number; end: number }
const inlineTags = new Set(['a', 'br', 'code', 'del', 'em', 'img', 'span', 'strong', 'sup'])

export function MarkdownText({ text, ranges = [], renderRange, terms, inline = false }: {
  text: string
  ranges?: readonly Range[]
  renderRange?: (index: number, content: ReactNode, first: boolean) => ReactNode
  terms?: ReadonlySet<string>
  inline?: boolean
}) {
  function decorate() {
    return (root: Root) => {
      const seen = new Set<number>()

      function highlightTerms(value: string): ElementContent[] {
        if (!terms?.size) return [{ type: 'text', value }]
        return value.split(wordPattern).map((part, index) =>
          index % 2 && terms.has(part.toLowerCase())
            ? { type: 'element', tagName: 'mark', properties: { className: ['cell-term-highlight'] },
                children: [{ type: 'text', value: part }] }
            : { type: 'text', value: part })
      }

      function decorateNode(node: ElementContent): ElementContent[] {
        if (node.type === 'element') {
          node.children = node.children.flatMap(decorateNode)
          if (inline && (!inlineTags.has(node.tagName) || node.tagName === 'a')) {
            node.tagName = 'span'
            node.properties = {}
            node.children.push({ type: 'text', value: ' ' })
          }
          return [node]
        }
        if (node.type !== 'text') return [node]
        const start = node.position?.start.offset
        const end = node.position?.end.offset
        if (!renderRange || start === undefined || end === undefined) return highlightTerms(node.value)

        // Markdown entities, escapes and indentation can change the displayed length.
        const exactOffset = text.slice(start, end).indexOf(node.value)
        const offset = exactOffset < 0 ? start : start + exactOffset
        const result: ElementContent[] = []
        let cursor = 0
        ranges.forEach((range, index) => {
          if (range.end <= start || range.start >= end) return
          const left = Math.max(cursor, range.start - offset)
          const right = range.end >= end ? node.value.length : Math.min(node.value.length, range.end - offset)
          if (right <= left) return
          if (left > cursor) result.push(...highlightTerms(node.value.slice(cursor, left)))
          result.push({
            type: 'element', tagName: 'span',
            properties: { dataRangeIndex: index, dataRangeFirst: seen.has(index) ? 'no' : 'yes' },
            children: highlightTerms(node.value.slice(left, right)),
          })
          seen.add(index)
          cursor = right
        })
        if (cursor < node.value.length) result.push(...highlightTerms(node.value.slice(cursor)))
        return result
      }

      root.children = root.children.flatMap<RootContent>((node) =>
        node.type === 'doctype' ? [node] : decorateNode(node))
    }
  }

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
