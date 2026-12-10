import { createRoot } from 'react-dom/client'
import { loadData } from './lib/load_data.ts'
import { Heatmap } from './visualizations/heatmap.tsx'

const root = createRoot(document.getElementById('root')!)

loadData()
  .then((data) => root.render(<Heatmap data={data} />))
  .catch(console.error)