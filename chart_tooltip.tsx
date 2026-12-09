import type { ReactNode } from 'react'

export function ChartTooltip({ id, x, y, children }: {
  id?: string
  x: number
  y: number
  children: ReactNode
}) {
  const above = y > window.innerHeight / 2
  const availableHeight = above ? y - 20 : window.innerHeight - y - 24

  return (
    <div id={id} className="tooltip chart-tooltip" role="tooltip"
      style={{
        left: `clamp(8px, ${x + 12}px, 100vw - var(--tooltip-max-width) - 8px)`,
        top: y + (above ? -12 : 16),
        transform: above ? 'translateY(-100%)' : undefined,
        maxHeight: availableHeight,
      }}>
      {children}
    </div>
  )
}
