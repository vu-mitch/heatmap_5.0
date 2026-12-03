import { createRoot } from 'react-dom/client'
import { DownsamplingExplorer } from './downsampling_explorer'
import { loadData } from './load_data'

const root = createRoot(document.getElementById('root')!)

loadData()
  .then((data) => root.render(<DownsamplingExplorer data={data} />))
  .catch(console.error)
