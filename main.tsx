import { createRoot } from 'react-dom/client'
import { loadData } from './load_data'
import { Heatmap } from './heatmap'

const root = createRoot(document.getElementById('root')!)

loadData()
  .then((data) => root.render(<Heatmap data={data} />))
  .catch(console.error)