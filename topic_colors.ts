const topicPalette = ['#1682f5', '#f66b24', '#0eab88', '#8755ef', '#e83f81',
  '#009fc6', '#e6a000', '#5065ef', '#60a928', '#ef504a']

export function topicColor(index: number) {
  return topicPalette[index] ?? `hsl(${(index * 137.508) % 360} 82% 48%)`
}
